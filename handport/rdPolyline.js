// RD polyline (original class `He`): the closed 3D path that motion-type-2 particles ride.
// A preload state machine, one step per compute(t) call (i.e. per frame):
//   -1 → 0   start benchmarks
//    0       run Gray-Scott steps: 12800·(0.7·scale)·progressionRat (1 if rat ≤ 0), batches of 20,
//            until done or 0.8 ms of performance.now() elapse in this frame
//    1       250 steps of a 100×100 "tracer" particle sim that climbs the RD B-gradient on the
//            sphere (budget 10 ms)
//    2       read back tracer positions (w = B) → keep points with B > .1
//    3       greedy nearest-neighbour ordering (Date.now() budget 10 ms per frame)
//    4       simplify: average runs of points closer than min(5·scale, 50)
//    5       close the loop and resample to `numVerts` equally spaced vertices
//    6       debug THREE.Line (added only in rddebug)
//    7 → 8   done (isDone() becomes true one frame after reaching 7)
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
import { glsl, lib, uvFromPolar } from '../src/shaders/index.js';
import { GPUComputationRenderer } from './gpgpu.js';
import { ReactionDiffusionPass } from './reactionDiffusion.js';
import { mapRange, benchmarkFrom, benchmarkTo } from './util.js';
import { features } from './features.js';
const THREE = window.THREE;

const TRACER_W = 100, TRACER_H = 100;

function seedShader(rd) {
	return glsl('rd/seedMain', {
		FORMATION_NUM: rd.startFormationNum,
		FORMATION_RAD: rd.startFormationRad.toPrecision(5),
		CIRCLE_RAD: rd.startCircleRad.toPrecision(5),
		DRAW_CENTER: rd.startFormationDrawCenter,
	});
}

export class RDPolyline {
	#done = false; #state; #frame; #rdSteps; #scale; #progression; #renderer; #scene; #rd; #tracer; #initTex; #accVar; #velInitTex; #velVar;
	#posInitTex; #posVar; #xyzInitTex; #xyzVar; #points; #rawPoints; #polyline; #line; #loaded; #localStore; #numVerts; #id; #rdParams; #saveLocal;
	#tracerStep; #debug; #F;
	/** featureSet: optional — another iteration's features (live exact morph); default = this page's (original behaviour) */
	constructor(renderer, scene, id, rdParams, numVerts, useLocal = false, debug = false, featureSet = null) {
		this.#F = featureSet || features;
		this.#rdParams = rdParams; this.#scene = scene; this.#frame = 0; this.#rdSteps = 0; this.#tracerStep = 0; this.#renderer = renderer;
		this.#state = -1; this.#debug = debug; this.#id = id; this.#saveLocal = useLocal; this.#numVerts = numVerts;
		if (useLocal) this.#loaded = this.#loadLocal();
		if (!this.#loaded) { this.#initRD(); this.#initTracer(); this.#initDebugPoints(); }
	}
	#initRD() {
		this.#rd = new ReactionDiffusionPass(this.#renderer, 400, 400, seedShader(this.#F.rd), { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
		const m = new THREE.MeshBasicMaterial({ color: 16777215, side: THREE.DoubleSide, map: this.#rd.getTexture() });
		const plane = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), m);
		plane.position.x = 100; plane.position.y = 100;
		if (this.#debug) this.#scene.add(plane);
		this.#scale = this.#rdParams.scale;
		this.#progression = this.#rdParams.progressionRat;
		const p = this.#rd.parameters;
		p.setValue('scale', this.#scale);
		p.setValue('f', this.#F.rd.feedRate);
		p.setValue('k', this.#F.rd.killRate);
		p.setValue('biasX', this.#F.rd.biasX);   // undefined unless rd.type 4 → three skips the upload, stays 0
		p.setValue('biasY', this.#F.rd.biasY);
	}
	#initTracer() {
		const g = this.#tracer = new GPUComputationRenderer(TRACER_W, TRACER_H, this.#renderer);
		const UVP = uvFromPolar(this.#F.rd);
		this.#initTex = g.createTexture();
		this.#accVar = g.addVariable('texturePolarAcc', glsl('rdpoly/polarAcc.frag', { PI: lib.PI, HASH12: lib.HASH12, POLAR_TO_CARTESIAN: lib.POLAR_TO_CARTESIAN, CARTESIAN_TO_POLAR: lib.CARTESIAN_TO_POLAR, UV_FROM_POLAR: UVP }), this.#initTex);
		this.#accVar.material.uniforms.frame = { value: 0 };
		this.#accVar.material.uniforms.rdTex = { value: this.#rd.getTexture() };
		this.#velInitTex = g.createTexture();
		this.#velVar = g.addVariable('texturePolarVel', glsl('rdpoly/polarVel.frag', { PI: lib.PI, HASH12: lib.HASH12 }), this.#velInitTex);
		this.#velVar.material.uniforms.frame = { value: 0 };
		this.#posInitTex = g.createTexture();
		this.#posVar = g.addVariable('texturePolarPos', glsl('rdpoly/polarPos.frag', { PI: lib.PI, HASH12: lib.HASH12 }), this.#posInitTex);
		this.#posVar.material.uniforms.frame = { value: 0 };
		this.#posVar.material.uniforms.rdTex = { value: this.#rd.getTexture() };
		this.#xyzInitTex = g.createTexture();
		this.#xyzVar = g.addVariable('texturePosition', glsl('rdpoly/position.frag', { PI: lib.PI, CNOISE: lib.CNOISE, POLAR_TO_CARTESIAN: lib.POLAR_TO_CARTESIAN, CARTESIAN_TO_POLAR: lib.CARTESIAN_TO_POLAR, UV_FROM_POLAR: UVP }), this.#xyzInitTex);
		this.#xyzVar.material.uniforms.frame = { value: 0 };
		this.#xyzVar.material.uniforms.rdTex = { value: this.#rd.getTexture() };
		this.#xyzVar.material.uniforms.offset = { value: new THREE.Vector3() };
		this.#xyzVar.material.uniforms.scale = { value: 1 };
		g.setVariableDependencies(this.#accVar, [this.#posVar]);
		g.setVariableDependencies(this.#velVar, [this.#velVar, this.#accVar]);
		g.setVariableDependencies(this.#posVar, [this.#posVar, this.#velVar]);
		g.setVariableDependencies(this.#xyzVar, [this.#posVar]);
		const err = g.init();
		if (null !== err) console.error(err);
	}
	#initDebugPoints() {
		const geo = new THREE.BufferGeometry();
		const arr = [];
		for (let k = 0; k < 1e4; k++) arr.push(0, 0, 0);
		geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3));
		const tex = new THREE.Texture();
		const uniforms = THREE.UniformsUtils.merge([THREE.ShaderLib.phong.uniforms, { offset: new THREE.Vector3() }, { diffuse: { value: new THREE.Color(16777215) } },
			{ frame: { value: 0 } }, { scale: { value: 1 } }, { posTex: { type: tex } }, { accTex: { type: tex } }, { velTex: { type: tex } }]);
		const vert = glsl('rdpoly/debugPoints.vert', { ROTATION_MATRIX: lib.ROTATION_MATRIX, NX: TRACER_W.toPrecision(5), NY: TRACER_H.toPrecision(5) });
		let frag = THREE.ShaderLib.points.fragmentShader;
		frag = frag.replace('#include <common>', glsl('rdpoly/debugPoints.common.inc'));
		frag = frag.replace('#include <fog_fragment>', glsl('rdpoly/debugPoints.fog.inc'));
		const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: vert, side: THREE.DoubleSide, wireframe: false, fragmentShader: frag, lights: true, fog: true,
			name: 'custom-material', depthWrite: true, depthTest: true, transparent: true, blending: THREE.AdditiveBlending });
		this.#points = new THREE.Points(geo, mat);
		if (this.#debug) this.#scene.add(this.#points);
	}
	compute(time) {
		if (this.#loaded) {
			this.#polyline = [];
			this.#loaded.poly.forEach(p => { this.#polyline.push(new THREE.Vector3(p.x, p.y, p.z)); });
			this.#done = true;
		} else {
			let rdStepsTotal = 12800 * (this.#scale - .3 * this.#scale) * this.#progression;
			if (this.#progression <= 0) rdStepsTotal = 1;
			if (-1 == this.#state) { benchmarkFrom('total'); benchmarkFrom('RD'); this.#state = 0; }
			else if (0 == this.#state) {
				let t = performance.now(), spent = 0;
				for (; this.#rdSteps < rdStepsTotal && spent < .8;) {
					const batch = rdStepsTotal <= 1 ? 1 : 20;
					for (let k = 0; k < batch; k++) { this.#rd.render(); this.#rdSteps++; }
					const now = performance.now();
					spent += now - t; t = now;
				}
				if (this.#rdSteps >= rdStepsTotal) { this.#state = 1; benchmarkTo('RD'); benchmarkFrom('particle sim'); }
			} else if (1 == this.#state) {
				let t = performance.now(), spent = 0;
				for (; this.#tracerStep < 250 && spent < 10;) {
					this.#posVar.material.uniforms.frame = { value: this.#tracerStep };
					this.#velVar.material.uniforms.frame = { value: this.#tracerStep };
					this.#accVar.material.uniforms.frame = { value: this.#tracerStep };
					this.#xyzVar.material.uniforms.frame = { value: this.#tracerStep };
					this.#tracer.compute();
					this.#tracerStep++;
					const now = performance.now();
					spent += now - t; t = now;
				}
				if (this.#tracerStep >= 250) this.#state = 2;
			} else if (2 == this.#state) {
				benchmarkTo('particle sim'); benchmarkFrom('copy pixels');
				const N = 4e4, px = new Float32Array(N), rt = this.#tracer.getCurrentRenderTarget(this.#xyzVar);
				this.#renderer.readRenderTargetPixels(rt, 0, 0, TRACER_W, TRACER_H, px);
				this.#rawPoints = [];
				for (let k = 0; k < N; k += 4) if (px[k + 3] > .1) this.#rawPoints.push(new THREE.Vector3(px[k], px[k + 1], px[k + 2], px[k + 3]));
				benchmarkTo('copy pixels'); benchmarkFrom('reorder');
				this.#polyline = [];
				this.#state = 3;
			} else if (3 == this.#state) {
				let cur;
				if (0 == this.#polyline.length) { cur = this.#rawPoints[0]; this.#rawPoints.splice(0, 1); this.#polyline.push(cur); }
				else cur = this.#polyline[this.#polyline.length - 1];
				Math.ceil(mapRange(this.#rawPoints.length, 3e3, 0, 20, 250, true)); // unused
				let t = Date.now(), spent = 0;
				for (; this.#rawPoints.length > 0 && spent < 10;) {
					let best = 1e7, bestK = 0;
					for (let k = 0, n = this.#rawPoints.length; k < n; k++) {
						const d = this.#rawPoints[k].clone().sub(cur).length();
						if (d < best) { best = d; bestK = k; }
					}
					cur = this.#rawPoints[bestK];
					this.#rawPoints.splice(bestK, 1);
					this.#polyline.push(cur);
					const now = Date.now();
					spent += now - t; t = now;
				}
				if (0 == this.#rawPoints.length) { benchmarkTo('reorder'); this.#state = 4; }
			} else if (4 == this.#state) {
				benchmarkFrom('simplify');
				const out = [];
				let anchor = this.#polyline[0], tol = 5 * this.#scale;
				if (tol > 50) tol = 50;
				let run = [anchor];
				for (let k = 1; k < this.#polyline.length; k++) {
					const p = this.#polyline[k];
					if (p.clone().sub(anchor).length() < tol) run.push(p.clone());
					else {
						const avg = run[0];
						for (let j = 1; j < run.length; j++) avg.add(run[j]);   // NB mutates run[0] (the anchor itself for the first run)
						avg.divideScalar(run.length);
						run = [p]; anchor = p; out.push(avg);
					}
				}
				benchmarkTo('simplify');
				this.#polyline = out;
				this.#state = 5;
			} else if (5 == this.#state) {
				benchmarkFrom('redivide');
				this.#polyline.push(this.#polyline[0].clone().addScalar(1e-4));
				const origin = this.#polyline[0];
				let acc = 0;
				const cum = [];
				// NB: "cumulative length" is the running sum of distances to the FIRST vertex (verbatim)
				for (let k = 0; k < this.#polyline.length; k++) { acc += this.#polyline[k].clone().sub(origin).length(); cum.push(acc); }
				const n = this.#polyline.length, count = this.#numVerts, out = [], step = acc / (count - 1);
				for (let k = 0; k < count; k++) {
					let seg;
					const at = step * k;
					for (seg = 0; seg < n && !(at >= cum[seg] && at < cum[seg + 1]); seg++);
					if (seg > this.#polyline.length - 2) seg = this.#polyline.length - 2;
					const c0 = cum[seg], f = (at - c0) / (cum[seg + 1] - c0);
					out.push(this.#polyline[seg].clone().lerp(this.#polyline[seg + 1], f));
				}
				this.#polyline = out;
				benchmarkTo('redivide');
				this.#state = 6;
			} else if (6 == this.#state) {
				const geo = new THREE.BufferGeometry().setFromPoints(this.#polyline);
				this.#line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 16777215 }));
				if (this.#debug) this.#scene.add(this.#line);
				this.#state = 7;
			} else if (7 == this.#state) {
				if (!this.#done) { if (this.#saveLocal) this.#saveToLocal(); benchmarkTo('total'); this.#state = 8; }
				this.#done = true;
			}
			if (this.#debug) {
				if (this.#line) { this.#line.rotation.y = .5 * time; this.#line.position.x = 250; this.#line.position.y = 500; }
				if (this.#points) { this.#points.rotation.y = .5 * time; this.#points.position.x = 250; this.#points.position.y = 500; }
			}
			this.#points.material.uniforms.posTex = { value: this.#tracer.getCurrentRenderTarget(this.#xyzVar).texture };
			this.#points.material.uniforms.frame = { value: this.#frame };
		}
		this.#frame++;
	}
	#saveToLocal() {
		let s = localStorage.getItem('raPolylines');
		s = s ? JSON.parse(s) : {};
		s[this.#id] = { id: this.#id, poly: this.#polyline };
		localStorage.setItem('raPolylines', JSON.stringify(s));
	}
	#loadLocal() {
		const s = localStorage.getItem('raPolylines');
		if (!s) { console.log('no local version'); return false; }
		this.#localStore = JSON.parse(s);
		const mine = this.#localStore[this.#id];
		console.log('local lines', s);
		if (mine) { console.log('loaded local version with id: ' + this.#id); return mine; }
		console.log('no local version with right id');
	}
	isDone() { return this.#done; }
	getPolylineVertices() { return this.#polyline; }
	renderDebug() { this.#rd.renderToScreen(); }
	getPoints() { return this.#points; }
	getTexture() { return this.#rd.getTexture(); }
}
