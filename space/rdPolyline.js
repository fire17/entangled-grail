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
// ?diag=1 only: probe the tracer readback (phone crash 2026-12-06, Adreno 750: empty polyline → TypeError in state 5)
const DIAG = new URLSearchParams(location.search).get('diag') === '1';
/** Deterministic fallback point set when the tracer readback yields no usable points: an even golden-angle (Fibonacci) sphere at
 *  the tracer's radius (200). The usual nearest-neighbour ordering + simplify then build the path from it, so it wanders over the
 *  sphere instead of the visible latitude bands a regular spiral gives. Pure math (no RNG): the iteration's random streams stay untouched. */
function fallbackSpiral(THREE, n = 2000, r = 200) {
	const out = [], ga = Math.PI * (3 - Math.sqrt(5));
	for (let k = 0; k < n; k++) { const y = 1 - 2 * (k + .5) / n, rr = Math.sqrt(1 - y * y), ph = ga * k;
		out.push(new THREE.Vector3(r * rr * Math.cos(ph), r * y, r * rr * Math.sin(ph))); }
	return out;
}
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
	#fx; #fy; #fz; #fid; #nAlive = 0; #cx = 0; #cy = 0; #cz = 0; // EFF3a flat ordering state
	#retried = false; #fallback = false; #diag = ''; // empty-readback guard + ?diag=1 probe text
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
	/** cap (FPS governor, null = original budgets): { rdBatches (null = no cap), tracerSteps, orderMs } per frame. Same steps → same polyline. */
	compute(time, cap = null) {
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
				for (let nb = 0; this.#rdSteps < rdStepsTotal && spent < .8 && !(cap && cap.rdBatches != null && nb >= cap.rdBatches); nb++) {
					const batch = rdStepsTotal <= 1 ? 1 : 20;
					for (let k = 0; k < batch; k++) { this.#rd.render(); this.#rdSteps++; }
					const now = performance.now();
					spent += now - t; t = now;
				}
				if (this.#rdSteps >= rdStepsTotal) { this.#state = 1; benchmarkTo('RD'); benchmarkFrom('particle sim'); }
			} else if (1 == this.#state) {
				let t = performance.now(), spent = 0;
				for (let ns = 0; this.#tracerStep < 250 && spent < 10 && !(cap && ns >= cap.tracerSteps); ns++) {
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
				if (DIAG) this.#probe(rt, px, rdStepsTotal);
				// GUARD (always on, acts ONLY when the readback produced no point: on working devices this code path is untouched).
				// The original then pushed `undefined` in state 3, simplify returned [], and state 5 threw (bundle L1266, same weakness).
				if (0 == this.#rawPoints.length) {
					if (!this.#retried) { benchmarkTo('copy pixels'); return this.#retryTracer('tracer readback gave 0 points', time); }
					this.#useFallback('tracer readback gave 0 points twice');
				}
				benchmarkTo('copy pixels'); benchmarkFrom('reorder');
				this.#polyline = [];
				this.#state = 3;
			} else if (3 == this.#state) {
				let cur;
				// EFF3a: identical result to the original splice loop (CPU-verified: same output order on random, tied, duplicate and
				// far-apart inputs, and on real tracer dumps 250/253/58: tools/nn-order-equiv.mjs, nn-real.mjs). Flat copies of the same
				// coordinates (Vector3 holds JS doubles; so do these Float64Arrays) + each point's index, kept CONTIGUOUS in original order;
				// removing one shifts the tail left (copyWithin) = exactly what splice did. So the scan, the strict `<`, best = 1e7 and
				// bestK = 0 are unchanged. Distance = Math.sqrt(dx*dx + dy*dy + dz*dz), dx = p - cur: the same expression and order as
				// Vector3.clone().sub(cur).length(). The polyline receives the same Vector3 objects as before.
				// Built on the first ordering frame (polyline empty), so a crash-fix fallback that replaces #rawPoints is flattened too.
				if (0 == this.#polyline.length) { const n = this.#rawPoints.length; this.#fx = new Float64Array(n); this.#fy = new Float64Array(n); this.#fz = new Float64Array(n); this.#fid = new Int32Array(n); this.#nAlive = n;
					for (let k = 0; k < n; k++) { const v = this.#rawPoints[k]; this.#fx[k] = v.x; this.#fy[k] = v.y; this.#fz[k] = v.z; this.#fid[k] = k; } }
				const fx = this.#fx, fy = this.#fy, fz = this.#fz, fid = this.#fid;
				const remove = k => { const n = this.#nAlive; fx.copyWithin(k, k + 1, n); fy.copyWithin(k, k + 1, n); fz.copyWithin(k, k + 1, n); fid.copyWithin(k, k + 1, n); this.#nAlive = n - 1; };
				if (0 == this.#polyline.length) { cur = this.#rawPoints[fid[0]]; this.#cx = fx[0]; this.#cy = fy[0]; this.#cz = fz[0]; remove(0); this.#polyline.push(cur); }
				else cur = this.#polyline[this.#polyline.length - 1];
				Math.ceil(mapRange(this.#nAlive, 3e3, 0, 20, 250, true)); // unused
				let t = Date.now(), spent = 0;
				for (const lim = cap ? cap.orderMs : 10; this.#nAlive > 0 && spent < lim;) {
					const cx = this.#cx, cy = this.#cy, cz = this.#cz, n = this.#nAlive;
					let best = 1e7, bestK = 0;
					for (let k = 0; k < n; k++) {
						const dx = fx[k] - cx, dy = fy[k] - cy, dz = fz[k] - cz, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
						if (d < best) { best = d; bestK = k; }
					}
					cur = this.#rawPoints[fid[bestK]]; this.#cx = fx[bestK]; this.#cy = fy[bestK]; this.#cz = fz[bestK];
					remove(bestK);
					this.#polyline.push(cur);
					const now = Date.now();
					spent += now - t; t = now;
				}
				if (0 == this.#nAlive) { this.#rawPoints = []; benchmarkTo('reorder'); this.#state = 4; }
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
				if (DIAG) this.#diagLine(`simplify: ${out.length} vertices from ${this.#polyline.length} ordered points (tol ${tol})`);
				// GUARD: simplify only emits a vertex when a point lies farther than `tol` from the current anchor. Zero/one raw point, or
				// many points all within `tol` of the first (a tracer collapsed to one spot) give [] → state 5 threw; one vertex gives a
				// degenerate line. So: fewer than 2 vertices → retry the tracer once, then the deterministic fallback path.
				if (out.length < 2 && !this.#fallback) {
					const why = `simplify produced ${out.length} vertices from ${this.#polyline.length} ordered points`;
					if (!this.#retried) return this.#retryTracer(why, time);
					this.#useFallback(why + ' (after a retry)'); this.#state = 3; return this.#afterCompute(time);
				}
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
			this.#afterCompute(time);
			return;
		}
		this.#frame++;
	}
	/** end of compute() (moved verbatim so the guard's early returns run it too): debug transforms + tracer points uniforms + frame */
	#afterCompute(time) {
		if (this.#debug) {
			if (this.#line) { this.#line.rotation.y = .5 * time; this.#line.position.x = 250; this.#line.position.y = 500; }
			if (this.#points) { this.#points.rotation.y = .5 * time; this.#points.position.x = 250; this.#points.position.y = 500; }
		}
		this.#points.material.uniforms.posTex = { value: this.#tracer.getCurrentRenderTarget(this.#xyzVar).texture };
		this.#points.material.uniforms.frame = { value: this.#frame };
		this.#frame++;
	}
	/** GUARD: run the tracer once more from step 0 (frame uniform restarts at 0 → polarPos re-seeds via its frame==0 branch) */
	#retryTracer(why, time) {
		this.#retried = true; this.#tracerStep = 0; this.#state = 1; this.#polyline = [];
		console.warn(`[rdPolyline] ${why}; retrying the tracer once`);
		this.#diagLine(`RETRY: ${why}`);
		benchmarkFrom('particle sim');
		return this.#afterCompute(time);
	}
	#diagLine(l) { this.#diag += (this.#diag ? '\n' : '') + l; }
	/** GUARD fallback: replace the (empty) tracer result with the deterministic spiral; ordering + simplify + redivide then run as usual */
	#useFallback(why) {
		this.#fallback = true;
		this.#rawPoints = fallbackSpiral(THREE); this.#polyline = [];
		console.warn(`[rdPolyline] ${why}; using the deterministic fallback path (${this.#rawPoints.length} points) so the orb can form`);
		this.#diagLine(`FALLBACK: ${why}`);
	}
	/** ?diag=1 only: what the tracer readback looked like (decides between 'field empty' and 'readback returns zeros') */
	#probe(rt, px, rdStepsTotal) {
		try {
			const gl = this.#renderer.getContext();
			let aMin = Infinity, aMax = -Infinity, nonFinite = 0, nonZero = 0;
			for (let k = 0; k < px.length; k++) { const v = px[k]; if (!Number.isFinite(v)) nonFinite++; else if (v !== 0) nonZero++; if ((k & 3) === 3 && Number.isFinite(v)) { if (v < aMin) aMin = v; if (v > aMax) aMax = v; } }
			// read format/type with the tracer target bound (three binds it inside readRenderTargetPixels; bind it again here)
			const prev = this.#renderer.getRenderTarget(); this.#renderer.setRenderTarget(rt);
			const fmt = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT), typ = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE);
			// 3x3 sample of the RD field (g channel drives the tracer) at the centre ± 1/4
			const rdRt = this.#rd.getPrevTarget(), rdW = rdRt.width, rdH = rdRt.height, s = new Float32Array(4), samp = [];
			for (const fy of [.25, .5, .75]) for (const fx of [.25, .5, .75]) { this.#renderer.readRenderTargetPixels(rdRt, Math.floor(fx * rdW), Math.floor(fy * rdH), 1, 1, s); samp.push(`${s[0].toFixed(3)}/${s[1].toFixed(3)}`); }
			this.#renderer.setRenderTarget(prev);
			// bounding box of the raw points (a collapsed tracer shows up as a tiny box with a full point count)
			const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
			for (const q of this.#rawPoints) { const c = [q.x, q.y, q.z]; for (let i = 0; i < 3; i++) { if (c[i] < lo[i]) lo[i] = c[i]; if (c[i] > hi[i]) hi[i] = c[i]; } }
			const bbox = this.#rawPoints.length ? ['x', 'y', 'z'].map((a, i) => `${a} ${lo[i].toFixed(2)}..${hi[i].toFixed(2)}`).join(' ') : 'n/a';
			// the float precision the shaders actually got
			const prec = sh => { const f = gl.getShaderPrecisionFormat(sh, gl.HIGH_FLOAT); return f ? `${f.rangeMin}/${f.rangeMax}/${f.precision}` : 'null'; };
			const name = v => ({ 0x1908: 'RGBA', 0x1907: 'RGB', 0x1401: 'UNSIGNED_BYTE', 0x1406: 'FLOAT', 0x140B: 'HALF_FLOAT', 0x8D61: 'HALF_FLOAT_OES' }[v] || '0x' + Number(v).toString(16));
			const line = `tracer readback${this.#retried ? ' (retry)' : ''}: points(a>.1) ${this.#rawPoints.length}/10000  nonzero ${nonZero}/${px.length}  nonfinite ${nonFinite}  alpha min ${aMin.toFixed(4)} max ${aMax.toFixed(4)}`
				+ `\n  rd ${this.#rdSteps}/${Math.round(rdStepsTotal)} scale ${this.#scale} progression ${this.#progression}  tracerStep ${this.#tracerStep}`
				+ `\n  target type ${rt.texture.type === THREE.FloatType ? 'Float32' : rt.texture.type}  read fmt/type ${name(fmt)}/${name(typ)}  glErr ${gl.getError()}`
				+ `\n  bbox ${bbox}`
				+ `\n  HIGH_FLOAT rangeMin/rangeMax/precision frag ${prec(gl.FRAGMENT_SHADER)} vert ${prec(gl.VERTEX_SHADER)}`
				+ `\n  RD r/g 3x3 ${samp.join(' ')}`;
			this.#diagLine(line); console.warn('[rdPolyline diag] ' + line);
		} catch (e) { this.#diagLine('probe error: ' + e.message); }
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
	/** read-only preload progress for the ?diag=1 overlay (no side effects) + the readback probe text + fallback flag */
	get progress() { return { state: this.#state, rdSteps: this.#rdSteps, tracerStep: this.#tracerStep,
		rawPoints: this.#state === 3 && this.#fx ? this.#nAlive : (this.#rawPoints ? this.#rawPoints.length : 0),   // = points still to order (EFF3a)
		polyline: this.#polyline ? this.#polyline.length : 0, fallback: this.#fallback, diag: this.#diag }; }
	getPolylineVertices() { return this.#polyline; }
	renderDebug() { this.#rd.renderToScreen(); }
	getPoints() { return this.#points; }
	getTexture() { return this.#rd.getTexture(); }
}
