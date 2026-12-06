// Render layers. Original: Un = points (fn at L1980), qn = line web segments (L2061),
// An/Fn/Mn/Ln = composite material/scene/camera/mesh, Bn = offscreen density target,
// Xn/Gn = debug grid of sim textures (KeyD).
//
// Pipeline per frame: points + segments are drawn ADDITIVELY into Bn (float-ish density buffer:
// r = colour-slot-0 density, g = slot-1 density, b = per-particle phase), then a full-screen
// quad maps (r,g,b) → palette {bg,c1,c2} with hue/sat wobble and film grain (post/composite).
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
import { glsl, lib } from '../src/shaders/index.js';
import { MULTI, patchComposite } from './multi.js';
const THREE = window.THREE;

/** 1.5M point sprites reading the sim textures by gl_VertexID */
export function createPoints(simW, simH, numParticles) {
	const geo = new THREE.BufferGeometry();
	// EFF2c: points.vert positions everything by gl_VertexID and never reads `position`; three only needs the attribute for the
	// draw count and for frustum culling. 1 byte per vertex (1.5 MB) instead of vec3 float32 (18 MB VBO). The culling sphere is set
	// to exactly what three computed from the all-zero vec3 data (centre 0, radius 0), so culling decides the same as before.
	geo.setAttribute('position', new THREE.BufferAttribute(new Uint8Array(numParticles), 1));
	geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 0);
	geo.boundingBox = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0));
	const tex = new THREE.Texture();
	const uniforms = THREE.UniformsUtils.merge([THREE.ShaderLib.phong.uniforms,
		{ offset: new THREE.Vector3() }, { sphereRadius: { value: 200 } }, { diffuse: { value: new THREE.Color(16777215) } },
		{ time: { value: 0 } }, { scale: { value: 1 } }, { pixR: { value: 1 } }, { nX: { value: simW } }, { nY: { value: simH } },
		{ posTargetTex: { type: tex } }, { posTex: { type: tex } }, { accTex: { type: tex } }, { velTex: { type: tex } }, { colorTex: { type: tex } },
		{ alpha: 1 }]);
	let vert = glsl('render/points.vert', { CNOISE: lib.CNOISE, FBM: lib.FBM, HASH12: lib.HASH12, UV_FROM_INDEX: lib.UV_FROM_INDEX,
		TEXTURE2D_AT_INDEX: lib.TEXTURE2D_AT_INDEX, NX: simW.toPrecision(5), NY: simH.toPrecision(5) });
	// EFF: drop the dead fetches. vAcc/vVel are written but never read by the fragment shader; posTex was fetched twice for the
	// same uv. One posTex fetch feeds both vPosTarget and vPos (same texel, same bits). Each anchor must match once.
	for (const [a, b] of [['vPosTarget = texture2D(posTex, uv);\nvPos = texture2D(posTex, uv).xyz;', 'vPosTarget = texture2D(posTex, uv);\nvPos = vPosTarget.xyz;'],
		['vAcc = texture2D(accTex, uv).xyz;', 'vAcc = vec3(0.0);'], ['vVel = texture2D(velTex, uv).xyz;', 'vVel = vec3(0.0);'],
		// EFF2d: a point whose final color.a is <= 0 is discarded for EVERY fragment by the fragment shader (points.fog.inc:
		// `if (a <= 0.0 || color.a <= .0) discard;`, color.a is a flat varying → same value in all its fragments). So it writes no
		// colour and no depth today. Put it outside the clip volume (w = 1, x = 2: outside [-1,1]) so it is not rasterised at all.
		// This is the last statement of main(); the test is the same float the fragment shader compares.
		['color.a *= h < alpha ? 1.0 : 0.0;\n}', 'color.a *= h < alpha ? 1.0 : 0.0;\nif (color.a <= .0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; }\n}']]) {
		if (vert.split(a).length !== 2) throw new Error('points.vert eff anchor: ' + a.slice(0, 40)); vert = vert.replace(a, b); }
	let frag = THREE.ShaderLib.points.fragmentShader;
	frag = frag.replace('#include <common>', glsl('render/points.common.inc', { CNOISE: lib.CNOISE, HASH12: lib.HASH12 }));
	frag = frag.replace('#include <fog_fragment>', glsl('render/points.fog.inc'));
	const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: vert, side: THREE.DoubleSide, wireframe: false, fragmentShader: frag,
		lights: true, fog: true, name: 'custom-material', depthWrite: true, depthTest: true, transparent: true, blending: THREE.AdditiveBlending });
	new THREE.PointsMaterial({ color: 16777215, size: .1 }); // unused (verbatim)
	return new THREE.Points(geo, mat);
}

/** 7500 segments between particle i2 and i2+5 (skips long ones) — the thin straight-line web */
export function createLineSegments(simW, simH, posTex, velTex, colorTex) {
	const geo = new THREE.BufferGeometry();
	geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(15e3 * 3), 3)); // EFF: same zeros
	const mat = new THREE.ShaderMaterial({
		uniforms: { time: { value: 1 }, posTex: { value: posTex }, velTex: { value: velTex }, colorTex: { value: colorTex }, alpha: { value: 0 }, sphereRadius: { value: 200 } },
		vertexShader: glsl('render/lines.vert', { NX: simW.toPrecision(5), NY: simH.toPrecision(5) }),
		fragmentShader: glsl('render/lines.frag'),
		transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
	});
	return new THREE.LineSegments(geo, mat);
}

/** composite fragment shader text (n(e,n,t,a) in the original) */
export function compositeShader(pixelRatio, bgAlpha, preview, windowingDisabled = false) {
	const alphaLine = bgAlpha >= 1 ? '' : glsl('post/composite.alpha.inc', { BG_ALPHA: bgAlpha.toPrecision(5) });
	const text = glsl('post/composite.frag', {
		PIXEL_RATIO: pixelRatio.toPrecision(6),
		BRIGHTNESS: preview ? 2..toPrecision(5) : 1.4,
		MAX_BRIGHTNESS: preview ? 1.7.toPrecision(5) : 1.1,
		WINDOW_REGIONS: windowingDisabled ? glsl('post/composite.windowRegions.inc') : '',
		ALPHA_LINE: alphaLine,
	});
	return MULTI ? patchComposite(text) : text; // per-orb palettes (skipped while numOrbs = 0)
}

/** composite pass + offscreen target + debug grid */
export function createComposite(s, debugTextures) {
	const uniforms = THREE.UniformsUtils.merge([THREE.ShaderLib.basic.uniforms,
		{ time: { value: 0 } }, { width: { value: s.canvasW } }, { height: { value: s.canvasH } }, { noiseStrength: { value: 1 } },
		{ colors0: { value: s.ownColors } }, { colors1: { value: s.partnerColors } }, { unpairedShapes: { value: s.unpairedShapes } },
		{ unpairedColors: s.unpairedColors },                     // sic (no {value}) — replaced every frame
		{ numUnpaired: { value: s.numUnpaired } }, { offset: { value: new THREE.Vector3(0, 0, 0) } },
		{ innerSize: { value: new THREE.Vector2(window.innerWidth * s.canvasScale, window.innerHeight * s.canvasScale) } },
		{ instanceShape: { value: { value: [new THREE.Vector4(), new THREE.Vector4()] } } }, // sic
		{ instanceVis: { value: [0, 0] } }, { topWindow: { value: s.topWindow } }]);
	const material = new THREE.ShaderMaterial({ uniforms, vertexShader: THREE.ShaderLib.basic.vertexShader,
		fragmentShader: compositeShader(s.pixelRatio, s.bgAlpha, s.isPreview(), s.windowingDisabled), name: 'filter-material' });
	const scene = new THREE.Scene();
	scene.background = new THREE.Color(0, 0, 0);
	const camera = new THREE.OrthographicCamera(0, s.canvasW, 0, s.canvasH, -1e4, 1e4);
	camera.position.z = 1;
	const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
	mesh.scale.x = s.canvasW; mesh.scale.y = s.canvasH;
	scene.add(mesh);

	const debugScene = new THREE.Scene();
	debugScene.background = new THREE.Color(1, 0, 0);
	const debugGrid = new THREE.Object3D();
	const cw = 1 / 3, ch = .5;
	const target = new THREE.WebGLRenderTarget(s.canvasW * s.pixelRatio, s.canvasH * s.pixelRatio, { depthBuffer: true, format: THREE.RGBAFormat, colorSpace: THREE.LinearSRGBColorSpace });
	let k = 0;
	for (let row = 0; row < 2; row++) for (let col = 0; col < 3 && !(k >= debugTextures.length); col++) {
		const m = new THREE.Mesh(new THREE.PlaneGeometry(cw, ch), new THREE.MeshBasicMaterial());
		if (0 == k) m.material.color = new THREE.Color(15, 15, 15, 0); else if (1 == k) m.material.color = new THREE.Color(5, 5, 5, 0);
		m.position.x = -.5 * (1 - cw) + cw * col; m.position.y = .5 * (1 - ch) - ch * row;
		m.material.map = debugTextures[k];
		m.material.map.offset = new THREE.Vector2(1 / s.simSize * 2, 0);
		debugGrid.add(m); k++;
	}
	debugGrid.position.x = -.5; debugGrid.position.y = .5; debugGrid.scale.x = s.canvasW; debugGrid.scale.y = s.canvasH;
	debugScene.add(debugGrid);
	return { material, scene, camera, mesh, target, debugScene, debugGrid };
}
