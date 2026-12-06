// window.LHG — live control of the replica. NOTHING here changes behaviour until a value is set:
// hooks in main.js read S.overrides / S.onFrame (both empty by default), so an untouched replica
// stays bit-identical to the original (gate-tested). The API design notes are not part of this site.
//
//   LHG.list()                                  → [{path, kind, value, min?, max?, note?}]
//   LHG.get(path)                               → current value
//   LHG.set(path, value, {duration, easing})    → {ok, path, value, kind}; duration in FRAMES (sim frames,
//                                                 1/60 s under the fixed clock) → per-frame tween, colours in linear RGB
//   LHG.reset(path?)                            → drop an override (or all)
//   LHG.timeline({events:[{frame, set:{path:value}, duration?, easing?}]})  → frame-exact scheduling
//   LHG.frame, LHG.ready
// kinds: 'uniform' (live next frame, tweenable) · 'recompile' (positionTarget shader rebuilt; sim state kept,
//        so particles spring to the new targets) · 'reload' (iteration/chain: navigates, exact)
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
import { glsl } from '../src/shaders/index.js';
import { positionTargetShader, createMotionParams } from './sim.js';
import { buildLineWeb, packLineWeb, vec3Texture } from './lineWeb.js';
import { RDPolyline } from './rdPolyline.js';
import { createScheduler } from './scheduler.js';
import { featuresForIteration } from './features.js';
import { instanceIndex } from './platform.js';
import { specialisePositionTarget } from './spec.js';
const THREE = window.THREE;

const MOTION_KEYS = ['extraSin', 'speed', 'noiseScale', 'nIndexMultiplier1', 'nIndexMultiplier2', 'nRevolutions1', 'nRevolutions2',
	'curlSize0', 'curlStrength0', 'curlSize1', 'curlStrength1', 'blur', 'blurRatio', 'connectionTwists'];

// positionTarget literals that can be re-baked without touching the RNG: path → [placeholder, formatter]
const fmt5 = v => Number(v).toPrecision(5), fmt7 = v => Number(v).toPrecision(7), raw = v => String(v), bool = v => String(!!v);
const RECOMPILE = {
	'motion.type0': ['MOTION_TYPE_0', v => String(v | 0)],
	'motion.type1': ['MOTION_TYPE_1', v => String(v | 0)],
	'shell.outerProb0': ['OUTER_PROB_0', fmt5], 'shell.outerProb1': ['OUTER_PROB_1', fmt5],
	'shell.outerOffset0': ['OUTER_OFFSET_0', fmt5], 'shell.outerOffset1': ['OUTER_OFFSET_1', fmt5],
	'shell.outerNoiseOffset0': ['OUTER_NOISE_OFFSET_0', fmt5], 'shell.outerNoiseOffset1': ['OUTER_NOISE_OFFSET_1', fmt5],
	'shell.outerNoiseScale0': ['OUTER_NOISE_SCALE_0', fmt5], 'shell.outerNoiseScale1': ['OUTER_NOISE_SCALE_1', fmt5],
	'shell.contourVisibility0': ['CONTOUR_VISIBILITY_0', fmt7], 'shell.contourVisibility1': ['CONTOUR_VISIBILITY_1', fmt7],
	'shell.contourRadius0': ['CONTOUR_RADIUS_0', fmt7], 'shell.contourRadius1': ['CONTOUR_RADIUS_1', fmt7],
	'core.type': ['BABY_TWIN_TYPE', v => String(v | 0)],              // 0 sphere 1 icosa 2 cube 3 octa
	'core.scale': ['BABY_TWIN_SCALE', raw],
	'noise.bumpMapSize': ['BUMP_MAP_SIZE', fmt5],
	'noise.deformScale': ['DEFORM_NOISE_SCALE', v => String(1.5 * v)],
	'noise.deformCore': ['DEFORM_CORE_STRENGTH', fmt5], 'noise.deformMain': ['DEFORM_MAIN_STRENGTH', fmt5],
	'shape.icosaShell': ['MAIN_IS_ICOSA', bool],
	'rotation.y': ['ROTATION_SPEED_Y', fmt5], 'rotation.z': ['ROTATION_SPEED_Z', fmt5],
	'rotation.flip': ['FLIP_ROTATION', bool], 'rotation.coreZ': ['ROTATE_CORE_Z', bool],
	'rotation.diagram': ['ROTATION_SPEED_DIAGRAM', fmt5],
};

// Opt-in shader EXTENSION (per-orb + bridge control). Applied only once an ext path is first set, so an untouched
// page keeps the original shader text byte-for-byte. Each patch must match exactly once (asserted).
const EXT_PATCHES = [
	['uniform float diagramTotalLength;\n',
	 'uniform float diagramTotalLength;\nuniform float lhgOrbRadius[2];\nuniform float lhgOrbCurl[2];\nuniform float lhgBridgeAlpha;\nuniform float lhgBridgeWidth;\nuniform float lhgBridgeFlow;\nuniform float lhgBridgeFlowSpeed;\nuniform float lhgRotOffY;\nuniform float lhgRotOffZ;\nuniform float lhgCoreScale;\nuniform float lhgWalkPhase;\n'],
	// per-frame rotation offset (radians, added to the baked spin)
	['mat4 rotation = rotationMatrix(vec3(0.0, 1.0, 0.0), rot.y);',
	 'rot.y += lhgRotOffY;\nrot.z += lhgRotOffZ;\nmat4 rotation = rotationMatrix(vec3(0.0, 1.0, 0.0), rot.y);'],
	// motion-2 walker speed: PHASE ACCUMULATOR. The original computes rat = time·speed with time = seconds since local midnight
	// (~1e4–8e4 s), so scaling speed would re-phase every walker by hundreds of laps per frame (measured: the curtains vanish at
	// any walk.speed ≠ 1). Instead the CPU integrates lhgWalkPhase += (walk.speed − 1)·dt (seconds) and the walkers advance by
	// that extra time at their own speed: continuous at every multiplier, and exactly the original when walk.speed = 1 (phase 0).
	['float rat = (time * speed);',
	 'float rat = (time + lhgWalkPhase) * speed;'],
	// shell of orb `index` scales about its own centre
	['vec4 pos2 = pos;\nvec3 offset = vec3(c0.xy, 0.0);\npos.xyz += offset;',
	 'vec4 pos2 = pos;\nvec3 offset = vec3(c0.xy, 0.0);\npos.xyz *= lhgOrbRadius[index];\npos.xyz += offset;'],
	// core twin sits inside the PARTNER (index2): scale it with the partner orb
	['pos2.xyz *= toScale;\npos2.xyz += offset2;',
	 'pos2.xyz *= toScale * (isConnection ? 1.0 : lhgOrbRadius[index2] * lhgCoreScale);\npos2.xyz += offset2;'],
	// bridge brightness (vis is unpacked as alpha downstream; < 10 keeps the w packing valid)
	// anchor avoids the `instanceVis[...]` token (multi/ rewrites it): bridge brightness is applied on the next line instead
	['float speed = .2 + (sin(i) * .1);\nfloat rat = (1.0 + sin(time * speed + iRat * 234.0)) / 2.0;',
	 'float speed = .2 + (sin(i) * .1);\nfloat rat = (1.0 + sin(time * speed + iRat * 234.0)) / 2.0;\n' +
	 'float lhgF = fract(time * speed * lhgBridgeFlowSpeed + iRat * 37.0);\nfloat lhgDir = (lhgBridgeFlow >= 0.0) == (index == 0) ? lhgF : 1.0 - lhgF;\nrat = mix(rat, lhgDir, clamp(abs(lhgBridgeFlow), 0.0, 1.0));'],
	// bridge brightness, weighted by how far the particle is ALONG the tether: connection particles ping-pong between their own
	// orb (rat≈0, sitting on the orb body at full sphere size) and the partner (rat≈1). Scaling their vis everywhere also scaled
	// them where they overlap the orb body (and vis enlarges point size in points.vert) → the whole orb burned. sin(πrat) is 0 at
	// both ends and 1 mid-tether, so only the visible bridge brightens. Clamped < 10 to keep the w = vis + 10·index + 100·type packing.
	['float rat2 = pow(abs(rat - .5) * 2.0, 2.0 + (distanceRat * .5));',
	 'vis = min(9.9, vis * mix(1.0, lhgBridgeAlpha, sin(clamp(rat, 0.0, 1.0) * PI)));\nfloat rat2 = pow(abs(rat - .5) * 2.0, 2.0 + (distanceRat * .5));'],
	// bridge width
	['toScale *= thickness + (rat2 * (1.0 - thickness));',
	 'thickness *= lhgBridgeWidth;\ntoScale *= thickness + (rat2 * (1.0 - thickness));'],
];
// v8 per-LAYER control (layers react separately). layer = 0 shell · 1 outer layer (surrounding halo particles) ·
// 2 core twin · 3 bridge/tether · 4 line-web walkers (same numbering as the original's `type`). Each layer gets its own
// time phase (CPU-integrated → speed changes are continuous, no re-phasing) and radius factor; brightness is per layer in
// sim/color.frag (LAYER_COLOR_PATCH) to stay clear of multi/'s `pos.w = vis;` anchor.
EXT_PATCHES.push(
	['uniform float lhgWalkPhase;\n', 'uniform float lhgWalkPhase;\nuniform float lhgLayerPhase[5];\nuniform float lhgLayerRadius[5];\nuniform float lhgLayerSpin[5];\nuniform float lhgLayerSpinZ[5];\n'],
	['bool isConnection = isBabyTwin && sin(i * 0.1) > 0.0;',
	 'bool isConnection = isBabyTwin && sin(i * 0.1) > 0.0;\nint lhgLayer = isConnection ? 3 : (isBabyTwin ? 2 : (isOuterLayer ? 1 : 0));\nfloat lhgT = time + lhgLayerPhase[lhgLayer];'],
	['float nTime = time * speed;', 'float nTime = lhgT * speed;'],
	['yRot += time * hash12(uv) * .1;', 'yRot += lhgT * hash12(uv) * .1;'],
	['zRot += time * hash12(uv + 123.4) * .1;', 'zRot += lhgT * hash12(uv + 123.4) * .1;'],
	['float rat = (time + lhgWalkPhase) * speed;', 'float rat = (lhgT + lhgWalkPhase) * speed;'],
	['float n = cnoise(pos.xyz * nScale + vec3(0.0, 0.0, time * .01));', 'float n = cnoise(pos.xyz * nScale + vec3(0.0, 0.0, lhgT * .01));'],
	['float n2 = cnoise((pos.xyz + 123.45) * nScale + vec3(0.0, 0.0, time * .01));', 'float n2 = cnoise((pos.xyz + 123.45) * nScale + vec3(0.0, 0.0, lhgT * .01));'],
	['float add = (1.0 + cnoise(vec3(yRot * s, zRot * s, time * .1))) / 2.0;', 'float add = (1.0 + cnoise(vec3(yRot * s, zRot * s, lhgT * .1))) / 2.0;'],
	['radius += add * outerNoiseOffset;\n}\n', 'radius += add * outerNoiseOffset;\n}\nradius *= lhgLayerRadius[lhgLayer];\n'],
	['float rat = (1.0 + sin(time * speed + iRat * 234.0)) / 2.0;', 'float rat = (1.0 + sin(lhgT * speed + iRat * 234.0)) / 2.0;'],
	// layer 4 = line-web walkers: they are shell particles whose position the original's type-4 block rewrites from scratch with
	// plain `time` and `sphereRadius`, so the lhgLayer (0–3) hooks above never reach them. Give the block its own phase + radius.
	['time * lineSpeed', '(time + lhgLayerPhase[4]) * lineSpeed'],
	['pos *= sphereRadius;', 'pos *= sphereRadius * lhgLayerRadius[4];'],
	// per-layer SPIN (v9): the motion that reads as speed is the shared global spin rot.y = time·1.5·ROTATION_SPEED_Y (~.41 rad/s
	// on 250), which no other layer path touches. lhgLayerSpin[k] = CPU-integrated extra angle (rad, wrapped to 2π: continuous, exact
	// at 0). Web walkers are rotated by their own block (ROTATION_SPEED_DIAGRAM), so spin covers layers 0–3.
	['rot.y += lhgRotOffY;\n', 'rot.y += lhgRotOffY + lhgLayerSpin[lhgLayer];\n'],
	// per-layer spin about the VIEW axis (v9.1): a wheel turn in the screen plane, applied after the original rotation and before the
	// orb offset, so each layer turns about its own orb centre. Y-spin mostly slides the front face (where layers overlap); Z-spin
	// moves the halo ring outside the disc, where only the outer layer lives. Guarded: at 0 the original expression runs untouched.
	['pos *= rotation;\nvec4 pos2 = pos;', 'pos *= rotation;\nif (lhgLayerSpinZ[lhgLayer] != 0.0) pos *= rotationMatrix(vec3(0.0, 0.0, 1.0), lhgLayerSpinZ[lhgLayer]);\nvec4 pos2 = pos;'],
);
const LAYER_COLOR_PATCH = ['c.w = vis;', 'c.w = min(9.9, vis * lhgLayerAlpha[iType]);'];
const LAYERS = ['shell', 'outer', 'core', 'bridge', 'web'];
const SPIN_LAYERS = ['shell', 'outer', 'core', 'bridge']; // index = lhgLayer 0..3
const countOf = (h, n) => h.split(n).length - 1;
export function applyExt(src) {
	for (const [from, to] of EXT_PATCHES) { if (countOf(src, from) !== 1) throw new Error('ext patch anchor not unique: ' + from.slice(0, 40)); src = src.replace(from, to); }
	// per-orb curl: every use of curlStrength1 in motion-0 + preload
	return src.split(') * curlStrength1;').join(') * curlStrength1 * lhgOrbCurl[index];');
}

const EASE = {
	linear: t => t,
	inOutCubic: t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
	outCubic: t => 1 - Math.pow(1 - t, 3),
	inOutSine: t => -(Math.cos(Math.PI * t) - 1) / 2,
};
const toLin = c => (c <= .04045 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4));
const toSrgb = c => (c <= .0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - .055);
// OKLab (Björn Ottosson) — perceptual colour interpolation (no muddy/pink mid-tones)
function linToOklab([r, g, b]) {
	const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b),
		s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
	return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s];
}
function oklabToLin([L, a, b]) {
	const l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3;
	return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s];
}
const clamp01 = v => Math.min(1, Math.max(0, v));

export function installApi(ctx) {
	const { S, motionParams } = ctx;
	const [I0, I1] = S.inst;
	const baked = { ...positionTargetShader.vars };
	const pristine = { ...baked };
	// boot snapshot for a true reset (values only; GPU objects are restored by reference)
	const boot = (() => {
		const u = ctx.sim.vars.positionTarget.material.uniforms;
		const pick = ['rdTex', 'diagramTex', 'diagramNumLines', 'diagramMaxVerts', 'diagramIndexBinsTex', 'diagramIndexBinsTexSize', 'diagramNumIndexBins', 'diagramTotalLength'];
		const cu = ctx.comp.material.uniforms;
		return {
			uniforms: Object.fromEntries(pick.map(k => [k, u[k] && u[k].value])),
			colors0: cu.colors0.value.map(c => c.getHex()), colors1: cu.colors1.value.map(c => c.getHex()),
			motion: { ...motionParams.getValues() }, bodyBg: document.body.style.background,
			windowingDisabled: S.windowingDisabled, paused: S.paused,
			inst: S.inst.map(o => ({ id: o.id, shape: o.shape.clone(), visibilityTarget: o.visibilityTarget })),
		};
	})();
	const valueOf = {};      // recompile-kind values
	const sched = createScheduler({ applyNow: (p, v) => applyNow(p, v) });
	const tweens = sched.tweens; // path → tween (see scheduler.js)

	/** timeline/tween clock: the harness's virtual frame (window.__LHG.frame) if present, else the sim frame */
	const clockFrame = () => (window.__LHG && typeof window.__LHG.frame === 'number' ? window.__LHG.frame : S.frame);

	// ---------------- per-frame driver (installed only when something needs it) ----------------
	function ensureDriver() { if (!S.onFrame) S.onFrame = onFrame; }
	function onFrame() {
		const f = clockFrame();
		if (S.bootRdPolyTex === undefined && S.rdPolyTex && !S.morphedTo && !S.pendingMorph) { S.bootRdPolyTex = S.rdPolyTex; S.bootNumRdPolyVerts = S.numRdPolyVerts; }
		sched.step(f);              // tweens advance BEFORE events fire, new tweens take their first step this frame
		if (slew.size) stepSlew();   // rate-limited paths keep gliding toward their requested value
		if (S.ext) stepWalk(); // walk + per-layer phases (phases stay 0 while every speed is 1)
		if (S.pair) layoutPair();
		if (S.pendingMorph) stepExactMorph();
	}
	sched.onEvent(ev => {
		if (ev.scene) applyScene(ev.scene.set || ev.scene, { duration: ev.duration || 0, easing: ev.easing });
		for (const [p, v] of Object.entries(ev.set || {})) {
			const r = set(p, v, { duration: ev.duration || 0, easing: ev.easing });
			if (!r.ok) console.warn('LHG timeline', ev.frame, p, r.error);
		}
	});

	// ---------------- recompile (class C) ----------------
	function recompile() {
		const v = ctx.sim.vars.positionTarget;
		const vars = { ...baked };
		for (const [p, val] of Object.entries(valueOf)) { const [ph, f] = RECOMPILE[p]; vars[ph] = f(val); }
		const old = v.material.fragmentShader;
		let oldBody = glsl('sim/positionTarget.frag', S.ptVars || pristine);
		if (S.extCompiled) oldBody = applyExt(oldBody);
		oldBody = specialisePositionTarget(oldBody, S.ptVars || pristine, false);   // SPEC: the running text is the specialised one (identity without ?spec=1)
		const prefix = old.slice(0, old.length - oldBody.length);
		if (prefix + oldBody !== old) throw new Error('positionTarget prefix mismatch');
		let body = glsl('sim/positionTarget.frag', vars);
		if (S.ext) body = applyExt(body);
		body = specialisePositionTarget(body, vars);                               // SPEC: AFTER the ext patches (their anchors live in the blocks)
		v.material.fragmentShader = prefix + body;
		S.ptVars = vars;
		S.extCompiled = !!S.ext;
		v.material.needsUpdate = true;
	}

	// ---------------- shader extension state ----------------
	const EXT_DEFAULT = { 'orb0.radiusScale': 1, 'orb1.radiusScale': 1, 'orb0.curl': 1, 'orb1.curl': 1, 'bridge.alpha': 1, 'bridge.width': 1, 'bridge.flow': 0, 'bridge.flowSpeed': 1,
		'rotation.offsetY': 0, 'rotation.offsetZ': 0, 'core.scaleMul': 1, 'walk.speed': 1,
		...Object.fromEntries(LAYERS.flatMap(L => [[`layer.${L}.speed`, 1], [`layer.${L}.radius`, 1], [`layer.${L}.alpha`, 1]])),
		...Object.fromEntries(SPIN_LAYERS.flatMap(L => [[`layer.${L}.spin`, 0], [`layer.${L}.spinZ`, 0]])) };
	function enableExt() {
		if (S.ext) return;
		S.ext = { ...EXT_DEFAULT };
		const u = ctx.sim.vars.positionTarget.material.uniforms;
		u.lhgOrbRadius = { value: [1, 1] }; u.lhgOrbCurl = { value: [1, 1] };
		u.lhgBridgeAlpha = { value: 1 }; u.lhgBridgeWidth = { value: 1 }; u.lhgBridgeFlow = { value: 0 }; u.lhgBridgeFlowSpeed = { value: 1 };
		u.lhgRotOffY = { value: 0 }; u.lhgRotOffZ = { value: 0 }; u.lhgCoreScale = { value: 1 }; u.lhgWalkPhase = { value: 0 };
		u.lhgLayerPhase = { value: [0, 0, 0, 0, 0] }; u.lhgLayerRadius = { value: [1, 1, 1, 1, 1] }; u.lhgLayerSpin = { value: [0, 0, 0, 0, 0] }; u.lhgLayerSpinZ = { value: [0, 0, 0, 0, 0] };
		const cm = ctx.sim.vars.color.material;   // colour pass: per-layer brightness (vis also sets point size downstream)
		S.pristineColorFS = cm.fragmentShader;
		if (countOf(cm.fragmentShader, LAYER_COLOR_PATCH[0]) !== 1) throw new Error('color.frag anchor not unique');
		cm.uniforms.lhgLayerAlpha = { value: [1, 1, 1, 1, 1] };
		cm.fragmentShader = 'uniform float lhgLayerAlpha[5];\n' + cm.fragmentShader.replace(LAYER_COLOR_PATCH[0], LAYER_COLOR_PATCH[1]);
		cm.needsUpdate = true;
		recompile();
	}
	/** walk.speed → phase accumulator (seconds of extra walker travel), advanced by the sim-time delta of this frame */
	function stepWalk() {
		const t = S.time, dt = S.walkLastT === undefined ? 0 : Math.max(0, Math.min(.25, t - S.walkLastT));
		S.walkLastT = t;
		S.walkPhase = (S.walkPhase || 0) + (S.ext['walk.speed'] - 1) * dt;
		ctx.sim.vars.positionTarget.material.uniforms.lhgWalkPhase.value = S.walkPhase;
		const lp = S.layerPhase || (S.layerPhase = [0, 0, 0, 0, 0]);
		LAYERS.forEach((L, k) => { lp[k] += (S.ext[`layer.${L}.speed`] - 1) * dt; });
		ctx.sim.vars.positionTarget.material.uniforms.lhgLayerPhase.value = lp;
		const sp = S.layerSpin || (S.layerSpin = [0, 0, 0, 0, 0]);
		SPIN_LAYERS.forEach((L, k) => { sp[k] = (sp[k] + S.ext[`layer.${L}.spin`] * dt) % (2 * Math.PI); }); // rad/s → rad, wrapped (rotation is 2π-periodic)
		ctx.sim.vars.positionTarget.material.uniforms.lhgLayerSpin.value = sp;
		const sz = S.layerSpinZ || (S.layerSpinZ = [0, 0, 0, 0, 0]);
		SPIN_LAYERS.forEach((L, k) => { sz[k] = (sz[k] + S.ext[`layer.${L}.spinZ`] * dt) % (2 * Math.PI); });
		ctx.sim.vars.positionTarget.material.uniforms.lhgLayerSpinZ.value = sz;
	}
	function writeExt(path, v) {
		enableExt();
		S.ext[path] = v;
		const u = ctx.sim.vars.positionTarget.material.uniforms, e = S.ext;
		u.lhgOrbRadius.value = [e['orb0.radiusScale'], e['orb1.radiusScale']];
		u.lhgOrbCurl.value = [e['orb0.curl'], e['orb1.curl']];
		u.lhgBridgeAlpha.value = e['bridge.alpha']; u.lhgBridgeWidth.value = e['bridge.width'];
		u.lhgBridgeFlow.value = e['bridge.flow']; u.lhgBridgeFlowSpeed.value = e['bridge.flowSpeed'];
		u.lhgRotOffY.value = e['rotation.offsetY']; u.lhgRotOffZ.value = e['rotation.offsetZ']; u.lhgCoreScale.value = e['core.scaleMul']; // walk.speed is integrated per frame into lhgWalkPhase (stepWalk)
		u.lhgLayerRadius.value = LAYERS.map(L => e[`layer.${L}.radius`]);
		ctx.sim.vars.color.material.uniforms.lhgLayerAlpha.value = LAYERS.map(L => e[`layer.${L}.alpha`]);
	}

	// ---------------- single-canvas pair (both halves on this canvas) ----------------
	// Uses the original's own "windowing disabled" path: instanceShape[i] = rect in CSS px of this canvas,
	// instanceVis eased by the original loop (or tweened here). Orb centre = rect centre; orb radius comes
	// from the rect height exactly like a window of that height (default = this window's height).
	function enablePair(on) {
		if (on && !S.pair) {
			S.pair = { distance: 900, angle: 0, cx: window.innerWidth / 2, cy: window.innerHeight / 2, size: window.innerHeight, visTarget1: 1, x0: null, y0: null, x1: null, y1: null };
			S.windowingDisabled = true;           // stop syncing from the localStorage window registry
			I0.id = 0; I1.id = 1;
			I0.visibilityTarget = 1; I1.visibilityTarget = 1;
			ensureDriver(); layoutPair();
		} else if (on && S.pair && S.pair.closing) {
			// re-enabled while the partner is still fading out: cancel the close (543fc44 ignored this: S.pair was never cleared,
			// so every later "on" was a no-op until reload/reset)
			S.pair.closing = false; I1.id = 1; I1.visibilityTarget = 1; ensureDriver(); layoutPair();
		} else if (!on && S.pair) {
			I1.visibilityTarget = 0;
			S.pair.closing = true;
		}
	}
	function layoutPair() {
		const p = S.pair, half = p.distance / 2, ca = Math.cos(p.angle * Math.PI / 180), sa = Math.sin(p.angle * Math.PI / 180);
		const c0 = { x: p.x0 ?? p.cx - ca * half, y: p.y0 ?? p.cy - sa * half }, c1 = { x: p.x1 ?? p.cx + ca * half, y: p.y1 ?? p.cy + sa * half };
		const w = window.innerWidth, h = p.size;
		I0.shape = new THREE.Vector4(c0.x - w / 2, c0.y - h / 2, w, h);
		I1.shape = new THREE.Vector4(c1.x - w / 2, c1.y - h / 2, w, h);
		// partner fully faded → leave pair mode completely: restore the boot window bookkeeping (ids, shapes, visibility targets,
		// windowingDisabled) exactly as reset() does, so the single orb is driven by the original code path again
		if (p.closing && S.inst[1 - instanceIndex].visibility < .002) {
			S.pair = null;
			boot.inst.forEach((b0, i) => { S.inst[i].id = b0.id; S.inst[i].shape = b0.shape.clone(); S.inst[i].visibilityTarget = b0.visibilityTarget; });
			S.windowingDisabled = boot.windowingDisabled;
		}
	}

	// ---------------- value access ----------------
	const colorsOf = which => (which === 'own' ? ctx.comp.material.uniforms.colors0 : ctx.comp.material.uniforms.colors1).value;
	const SLOT = { bg: 0, c1: 1, c2: 2 };
	function normPath(path) {
		let m = path.match(/^palette\.colors([01])\[(\d)\]$/); if (m) return `palette.${m[1] === '0' ? 'own' : 'partner'}.${['bg', 'c1', 'c2'][+m[2]]}`;
		if (path === 'background') return 'palette.own.bg';
		if (path === 'noiseStrength') return 'grain';
		if (path === 'time.paused') return 'paused';
		m = path.match(/^instanceVis\[(\d)\]$/); if (m) return `orb${m[1]}.vis`;
		return path;
	}
	function current(path) {
		let m = path.match(/^palette\.(own|partner)\.(bg|c1|c2)$/);
		if (m) return colorsOf(m[1])[SLOT[m[2]]];
		if (path.startsWith('motion.') && MOTION_KEYS.includes(path.slice(7))) return motionParams.getValues()[path.slice(7)];
		switch (path) {
			case 'radius': return S.lastRadius ?? 215;
			case 'radius.scale': return S.overrides.radiusScale ?? 1;
			case 'grain': return S.overrides.grain ?? .8;
			case 'alpha': return S.overrides.alpha ?? (S.isPreLoading ? .25 : 1); // the fade-in TARGET, not the current ramp value (a panel built mid-fade read .01)
			case 'time.speed': return S.overrides.timeSpeed ?? 1;
			case 'time.offset': return S.overrides.timeOffset ?? 0;
			case 'paused': return S.paused;
			case 'pair.enabled': return S.pair && !S.pair.closing ? 1 : 0;
			case 'pair.sameOwner': return S.isSameOwner;
		}
		m = path.match(/^pair\.(distance|angle|size|cx|cy)$/); if (m) return S.pair ? S.pair[m[1]] : undefined;
		m = path.match(/^orb([01])\.(x|y)$/);
		if (m) { const sh = S.inst[+m[1]].shape; return m[2] === 'x' ? sh.x + .5 * sh.z : sh.y + .5 * sh.w; }
		m = path.match(/^orb([01])\.vis$/); if (m) return S.inst[+m[1]].visibility;
		if (path in EXT_DEFAULT) return S.ext ? S.ext[path] : EXT_DEFAULT[path];
		if (RECOMPILE[path]) return valueOf[path] ?? baked[RECOMPILE[path][0]];
		return undefined;
	}
	function setTimeHook() {
		const sp = S.overrides.timeSpeed ?? 1, off = S.overrides.timeOffset ?? 0;
		if (sp === 1 && off === 0) { delete S.overrides.time; delete S.timeBase; S.timeOffsetApplied = 0; return; } // back to the raw clock: nothing applied
		// time(t) = t0 + (t - t0)·speed + offset, re-anchored on every change so speed changes don't jump
		const prev = S.overrides.time, now = S.lastRawTime ?? 0, cur = prev ? prev(now) : now;
		// capture the offset step NOW: the closure used to read S.timeOffsetApplied after the next line had set it to `off`,
		// so (off − applied) was always 0 and time.offset never moved the clock
		const delta = off - (S.timeOffsetApplied ?? 0);
		S.overrides.time = t => cur + (t - now) * sp + delta;
		S.timeOffsetApplied = off;
	}
	function setRadiusHook() {
		const v = S.overrides.radiusValue, k = S.overrides.radiusScale ?? 1;
		if (v === undefined && k === 1) delete S.overrides.radius;
		else S.overrides.radius = r => (v ?? r) * k;
	}
	/**
	 * Curtain-preserving limits (measured; LHG.limits is editable, {unclamped:true} bypasses):
	 * the particle spring (v=(v+.01(u−x))·.9 ≈ 1 Hz low-pass) cannot follow fast target motion, so the filament curtains smear
	 * into a plain rim. `max` clamps the value; `rate` (units per second of the frame clock, 60 frames) slews it.
	 */
	const LIMITS = { 'walk.speed': { max: 4, min: 0 }, ...Object.fromEntries(['shell', 'outer', 'core', 'bridge', 'web'].map(L => [`layer.${L}.speed`, { max: 4, min: 0 }])), ...Object.fromEntries(SPIN_LAYERS.flatMap(L => [[`layer.${L}.spin`, { max: 1, min: -1 }], [`layer.${L}.spinZ`, { max: 1, min: -1 }]])), 'time.speed': { min: .1, max: 10 }, 'rotation.offsetY': { rate: .6 }, 'rotation.offsetZ': { rate: .6 }, 'time.offset': { rate: 1.0 } };
	const slew = new Map(); // path → target (followed in onFrame)
	let lastApplied = {};
	const UNCLAMP_ALL = new URLSearchParams(location.search).get('lhg_unclamp') === '1'; // testing only: lifts every limit
	function limited(path, value, unclamped) {
		const L = LIMITS[path]; if (!L || unclamped || UNCLAMP_ALL || typeof value !== 'number') return value;
		if (L.max !== undefined) value = Math.min(L.max, value);
		if (L.min !== undefined) value = Math.max(L.min, value);
		if (L.rate !== undefined) {
			const f = clockFrame(), prev = lastApplied[path];
			if (prev) {
				const step = L.rate / 60 * Math.max(1, f - prev.f);
				if (Math.abs(value - prev.v) > step) { slew.set(path, value); ensureDriver(); value = prev.v + Math.sign(value - prev.v) * step; }
				else slew.delete(path);
			}
			lastApplied[path] = { v: value, f };
		}
		return value;
	}
	function stepSlew() { for (const [p, target] of [...slew]) { if (tweens.has(p)) { slew.delete(p); continue; } applyNow(p, target); } }

	/** immediate apply (no tween) */
	function applyNow(path, value, unclamped = S.unclampedOnce) {
		value = limited(path, value, unclamped);
		let m = path.match(/^palette\.(own|partner)\.(bg|c1|c2)$/);
		if (m) {
			const c = colorsOf(m[1])[SLOT[m[2]]];
			c.set(value);
			if (m[1] === 'own' && m[2] === 'bg' && S.bgAlpha >= 1) document.body.style.background = '#' + c.getHexString();
			return '#' + c.getHexString();
		}
		if (path.startsWith('motion.') && MOTION_KEYS.includes(path.slice(7))) { motionParams.setValue(path.slice(7), Number(value)); return Number(value); }
		switch (path) {
			case 'radius': if (value === null) delete S.overrides.radiusValue; else S.overrides.radiusValue = Number(value); setRadiusHook(); return value;
			case 'radius.scale': S.overrides.radiusScale = Number(value); setRadiusHook(); return value;
			case 'grain': S.overrides.grain = Number(value); return value;
			case 'alpha': if (value === null) delete S.overrides.alpha; else S.overrides.alpha = Number(value); return value;
			case 'time.speed': S.overrides.timeSpeed = Number(value); setTimeHook(); return value;
			case 'time.offset': S.overrides.timeOffset = Number(value); setTimeHook(); return value;
			case 'paused': S.paused = !!value; return S.paused;
			case 'pair.enabled': enablePair(!!Number(value)); return value;
			case 'pair.sameOwner': S.isSameOwner = Number(value) ? 1 : 0; return S.isSameOwner;
		}
		m = path.match(/^pair\.(distance|angle|size|cx|cy)$/);
		if (m) { if (!S.pair) enablePair(true); S.pair[m[1]] = Number(value); return value; }
		m = path.match(/^orb([01])\.(x|y)$/);
		if (m) { if (!S.pair) enablePair(true); S.pair[m[2] + m[1]] = value === null ? null : Number(value); return value; }
		m = path.match(/^orb([01])\.vis$/);
		if (m) { const inst = S.inst[+m[1]]; inst.visibility = inst.visibilityTarget = Number(value); return value; }
		if (path in EXT_DEFAULT) { writeExt(path, Number(value)); return Number(value); }
		if (RECOMPILE[path]) { valueOf[path] = value; recompile(); return value; }
		throw new Error('unknown path: ' + path);
	}
	function kindOf(path) {
		if (RECOMPILE[path]) return 'recompile';
		if (path === 'iteration' || path === 'chain') return 'reload';
		return 'uniform';
	}
	function set(path, value, opts = {}) {
		try {
			if (window.__LHG_VIEW && window.__LHG_VIEW.handles(path)) return window.__LHG_VIEW.set(path, value, opts);   // view.* (src/view.js)
			path = normPath(path);
			const kind = kindOf(path);
			if (path === 'iteration.morph') return opts.fast ? morphTo(value, opts) : morphExact(value, opts);
			if (kind === 'reload') {
				const p = new URLSearchParams(location.search);
				if (path === 'iteration') { p.delete('fxiteration'); p.set('iter', String(((Number(value) - 1 + 256) % 256) + 1)); }
				else { p.delete('fxchain'); p.set('chain', String(value).toUpperCase()); }
				if (!p.get('noshuffle')) p.set('noshuffle', '1');
				setTimeout(() => { location.search = p.toString(); }, 0);
				return { ok: true, path, value, kind };
			}
			const dur = Math.max(0, Math.round(opts.duration ?? opts.dur ?? 0));
			const cur = current(path);
			if (cur === undefined && !path.startsWith('pair.') && !/^orb[01]\./.test(path)) return { ok: false, error: 'unknown path: ' + path };
			const tweenable = kind === 'uniform' && dur > 0 && value !== null && (cur instanceof THREE.Color || typeof cur === 'number');
			if (tweenable) {
				ensureDriver();
				const ease = EASE[opts.easing || opts.ease] || EASE.inOutCubic, start = clockFrame();
				if (cur instanceof THREE.Color) {
					const to = new THREE.Color(value);
					const space = opts.colorSpace === 'linear' ? 'linear' : 'oklab', cv = c => (space === 'linear' ? c : linToOklab(c));
					const A = cv([toLin(cur.r), toLin(cur.g), toLin(cur.b)]), Bv = cv([toLin(to.r), toLin(to.g), toLin(to.b)]);
					sched.add(path, { start, dur, ease, exact: value, at: e => {
						const mix = [A[0] + (Bv[0] - A[0]) * e, A[1] + (Bv[1] - A[1]) * e, A[2] + (Bv[2] - A[2]) * e];
						const l = space === 'linear' ? mix : oklabToLin(mix);
						return new THREE.Color(toSrgb(clamp01(l[0])), toSrgb(clamp01(l[1])), toSrgb(clamp01(l[2])));
					} });
				} else { const A = Number(cur), Bv = Number(value); sched.add(path, { start, dur, ease, exact: Bv, at: e => A + (Bv - A) * e }); }
				return { ok: true, path, value, kind, tween: dur };
			}
			tweens.delete(path);
			return { ok: true, path, value: applyNow(path, value, !!opts.unclamped), kind, ...(LIMITS[path] && !opts.unclamped ? { limited: LIMITS[path] } : {}) };
		} catch (e) { return { ok: false, error: String(e && e.message || e) }; }
	}
	function list() {
		const out = [];
		for (const w of ['own', 'partner']) for (const s of Object.keys(SLOT)) out.push({ path: `palette.${w}.${s}`, kind: 'uniform', value: '#' + colorsOf(w)[SLOT[s]].getHexString() });
		for (const k of MOTION_KEYS) out.push({ path: `motion.${k}`, kind: 'uniform', value: motionParams.getValues()[k], ...(motionParams.getParam(k).metaData || {}) });
		const U = (path, value, extra = {}) => out.push({ path, kind: 'uniform', value, ...extra });
		U('radius', current('radius'), { min: 20, max: 1000, note: 'orb radius, canvas px (null = window-derived)' });
		U('radius.scale', current('radius.scale'), { min: 0, max: 4 });
		U('grain', current('grain'), { min: 0, max: 2, note: 'film grain (noiseStrength): .8 original, .4 half, 0 none' });
		U('alpha', current('alpha'), { min: 0, max: 1 });
		U('time.speed', current('time.speed'), { note: 'multiplies the clock' });
		U('time.offset', current('time.offset'), { note: 'seconds added to the clock' });
		U('paused', S.paused);
		U('pair.enabled', current('pair.enabled'), { note: 'both halves on this canvas (single-window pair)' });
		U('pair.distance', current('pair.distance'), { note: 'CSS px between orb centres' });
		U('pair.angle', current('pair.angle'), { note: 'degrees, 0 = side by side' });
		U('pair.size', current('pair.size'), { note: 'virtual window height → orb radius' });
		U('pair.cx', current('pair.cx')); U('pair.cy', current('pair.cy'));
		U('pair.sameOwner', current('pair.sameOwner'), { note: '1 = merge mode (line web, merge turbulence)' });
		for (const i of [0, 1]) { U(`orb${i}.x`, current(`orb${i}.x`)); U(`orb${i}.y`, current(`orb${i}.y`)); U(`orb${i}.vis`, current(`orb${i}.vis`), { min: 0, max: 1 }); }
		const EXT_NOTE = { 'orb0.radiusScale': 'size of orb 0 only (shell + its core twin inside orb 1 scales with orb 1)', 'orb1.radiusScale': 'size of orb 1 only',
			'orb0.curl': 'curl strength multiplier, orb-0 half (motion type 0 / preload only)', 'orb1.curl': 'curl multiplier, orb-1 half',
			'rotation.offsetY': 'radians added to the shell+core spin about Y (uniform, per frame)', 'rotation.offsetZ': 'radians added to the roll about Z',
			...Object.fromEntries(['shell', 'outer', 'core', 'bridge', 'web'].flatMap(L => [[`layer.${L}.speed`, `${L} layer: motion speed × (phase-integrated, 0..4)`],
				[`layer.${L}.radius`, `${L} layer: radius ×`], [`layer.${L}.alpha`, `${L} layer: brightness × (also point size)`]])),
			...Object.fromEntries(SPIN_LAYERS.map(L => [`layer.${L}.spin`, `${L} layer: extra spin about Y, rad/s added to the shared spin (~.41 rad/s on 250), -1..1, phase-integrated (continuous; the offset it built up stays when set back to 0)`])),
			...Object.fromEntries(SPIN_LAYERS.map(L => [`layer.${L}.spinZ`, `${L} layer: spin about the VIEW axis (wheel turn in the screen plane, about its own orb centre), rad/s, -1..1, phase-integrated; the offset stays when set back to 0`])),
			'core.scaleMul': 'core-twin size ×, 0..3', 'walk.speed': 'RD-walker (motion 2) speed ×, 0..4 (phase-integrated: continuous, no re-phasing)',
			'bridge.alpha': 'tether brightness × (mid-tether only, fades to 1 at both orbs), 0..4', 'bridge.width': 'tether thickness ×, 0..3', 'bridge.flow': '-1..1: 0 = original ping-pong, +1 = particles stream orb0→orb1, -1 = orb1→orb0', 'bridge.flowSpeed': 'stream speed ×' };
		for (const p of Object.keys(EXT_DEFAULT)) out.push({ path: p, kind: 'uniform', value: current(p), ext: true, note: EXT_NOTE[p] + ' (first use enables the shader extension: one recompile)' });
		for (const p of Object.keys(RECOMPILE)) out.push({ path: p, kind: 'recompile', value: current(p) });
		const qs = new URLSearchParams(location.search);
		out.push({ path: 'iteration.morph', kind: 'morph', value: S.morphedTo ?? null, note: 'live EXACT morph to iteration N: palette+motion glide now; target RD path, line web, noise offsets and all literals swap in when its background preload finishes ({fast:true} = old approximate morph)' });
		out.push({ path: 'iteration', kind: 'reload', value: Number(qs.get('iter') ?? qs.get('fxiteration') ?? 1) });
		out.push({ path: 'chain', kind: 'reload', value: qs.get('chain') ?? qs.get('fxchain') ?? 'ETHEREUM' });
		return window.__LHG_VIEW ? out.concat(window.__LHG_VIEW.list()) : out;
	}
	/**
	 * Class D — live iteration morph WITHOUT reload. Applies iteration N's DNA:
	 *  palette (tween) + motion-0 params (tween) + every positionTarget literal (one recompile; particles spring).
	 * Not carried over (by design, documented): the RD polyline & RD bump texture, the line web, and the 3 noise
	 * offsets drawn after the line web (they stay the current iteration's). For a bit-exact iteration use `iteration` (reload).
	 */
	/** full set of LHG values iteration `iter` resolves to, as seen from chain `chain` (default: this window's) */
	function sceneOf(iter, chain) {
		iter = ((Number(iter) - 1 + 256) % 256) + 1;
		const idx = chain ? ('tezos' == String(chain).toLowerCase() ? 1 : 0) : instanceIndex;
		const { features: F } = featuresForIteration(iter);
		const own = F.schemes[idx], partner = F.schemes[idx == 0 ? 1 : 0], hex = n => '#' + n.toString(16).padStart(6, '0');
		const pm = F.spheres[0].pm, s0 = F.spheres[0], s1 = F.spheres[1], scene = {};
		['bg', 'c1', 'c2'].forEach((k, i) => { scene[`palette.own.${k}`] = hex(own[i]); scene[`palette.partner.${k}`] = hex(partner[i]); });
		Object.assign(scene, {
			'motion.extraSin': pm.sin, 'motion.speed': pm.speed, 'motion.noiseScale': pm.noiseScale, 'motion.nIndexMultiplier1': pm.nIndexMultiplier1,
			'motion.nIndexMultiplier2': pm.nIndexMultiplier2, 'motion.nRevolutions1': pm.nRevolutions1, 'motion.nRevolutions2': pm.nRevolutions2,
			'motion.curlSize0': pm.curlSize0, 'motion.curlStrength0': pm.curlStrength0, 'motion.curlSize1': pm.curlSize1, 'motion.curlStrength1': pm.curlStrength1,
			'motion.blur': pm.blur, 'motion.blurRatio': pm.blurRatio, 'motion.connectionTwists': F.connectionTwists,
			'motion.type0': F.motionType0, 'motion.type1': F.motionType1, 'motion.invert': F.invertMotiontype ? 1 : 0,
			'shell.outerProb0': s0.outerLayerProb, 'shell.outerProb1': s1.outerLayerProb, 'shell.outerOffset0': s0.outerOffset, 'shell.outerOffset1': s1.outerOffset,
			'shell.outerNoiseOffset0': s0.outerNoiseOffset, 'shell.outerNoiseOffset1': s1.outerNoiseOffset, 'shell.outerNoiseScale0': s0.outerNoiseScale, 'shell.outerNoiseScale1': s1.outerNoiseScale,
			'shell.contourVisibility0': s0.contourVisibility, 'shell.contourVisibility1': s1.contourVisibility, 'shell.contourRadius0': s0.contourRadius, 'shell.contourRadius1': s1.contourRadius,
			'core.type': F.babyTwinType, 'core.scale': F.babyTwinScale, 'noise.bumpMapSize': F.bumpMapSize, 'noise.deformScale': F.deformNoiseScale,
			'noise.deformCore': F.deformCoreStrength, 'noise.deformMain': F.deformMainStrength, 'shape.icosaShell': 1 == F.mainType,
			'rotation.y': F.rotationSpeedY, 'rotation.z': F.rotationSpeedZ, 'rotation.flip': F.flipRotation, 'rotation.coreZ': F.rotateCoreZ, 'rotation.diagram': F.rotationSpeedDiagram,
		});
		return { iteration: iter, chain: idx ? 'TEZOS' : 'ETHEREUM', scheme: F.schemeIndex, features: displayFeaturesOf(F), set: scene };
	}
	const displayFeaturesOf = F => ({ motion: [F.motionType0, F.motionType1], core: ['sphere', 'icosahedron', 'cube', 'octahedron'][F.babyTwinType], twists: F.connectionTwists / 2, icosaShell: F.mainType == 1 });

	/**
	 * Apply a scene ({path: value}) as ONE transition: tweenable values tween over `duration` (OKLab colours),
	 * all recompile-kind values are applied in a single recompile at the start (particles spring to them).
	 */
	function applyScene(scene, opts = {}) {
		const dur = opts.duration ?? 120, easing = opts.easing || 'inOutSine';
		let needCompile = false;
		const results = {};
		for (const [p0, v] of Object.entries(scene)) {
			const p = normPath(p0);
			if (p === 'motion.invert') {
				baked.BEHAVIOUR_EXPR_0 = v ? 'mType0' : 'isBabyTwin ? mType0 : mType1';
				baked.BEHAVIOUR_EXPR_1 = v ? 'mType1' : 'isBabyTwin ? mType0 : mType1';
				needCompile = true; continue;
			}
			if (RECOMPILE[p]) { valueOf[p] = v; needCompile = true; continue; }
			const tw = p === 'motion.extraSin' ? {} : { duration: dur, easing };
			const r = set(p, v, tw);
			if (!r.ok) results[p] = r.error;
		}
		if (needCompile) recompile();
		return { ok: true, duration: dur, errors: results };
	}

	/**
	 * EXACT live morph (default for iteration.morph): ends at precisely the state a page booted at `iter` would have.
	 * Replays the target's whole RNG stream in the original order: features → the 2 unused-axis draws (Ze) → the
	 * line web → the 5 positionTarget template draws. Every literal, the RD walker path, the RD bump texture, the line
	 * web and the 3 noise offsets come from that stream. The target's RD/tracer preload runs in the background, one
	 * state-machine step per frame (the current scene keeps animating). Palette and motion params start gliding
	 * immediately; when the preload finishes, the textures swap and ONE recompile applies every literal, and the
	 * particles spring onto the new targets.
	 */
	function morphExact(iter, opts = {}) {
		if (S.bootRdPolyTex === undefined && S.rdPolyTex && !S.morphedTo) { S.bootRdPolyTex = S.rdPolyTex; S.bootNumRdPolyVerts = S.numRdPolyVerts; }
		iter = ((Number(iter) - 1 + 256) % 256) + 1;
		const dur = opts.duration ?? 120, easing = opts.easing || 'inOutSine';
		const { features: F, rng: r } = featuresForIteration(iter);
		r.random_num(-.6, .6); r.random_num(-1, 1);                       // Ze (unused axis) — keeps the stream aligned
		const web = packLineWeb(buildLineWeb(r, F));
		const mp = createMotionParams(F);
		const savedVars = positionTargetShader.vars;
		positionTargetShader(F, r, mp);                                   // fills every literal + the 5 draws, exactly as at boot
		const targetVars = { ...positionTargetShader.vars };
		positionTargetShader.vars = savedVars;
		// glide what can glide right away: palette (OKLab) + motion params (all land exactly on the target value)
		const sc = sceneOf(iter);
		for (const [p, v] of Object.entries(sc.set)) {
			if (p.startsWith('palette.')) set(p, v, { duration: dur, easing });
			else if (p.startsWith('motion.') && !RECOMPILE[p] && p !== 'motion.invert') set(p, v, p === 'motion.extraSin' ? {} : { duration: dur, easing });
		}
		const poly = new RDPolyline(ctx.renderer, ctx.root, iter, F.rd, 1e3, false, false, F);
		S.pendingMorph = { iter, F, web, targetVars, poly, rdTex: poly.getTexture(), startFrame: clockFrame() };
		ensureDriver();
		return { ok: true, iteration: iter, exact: true, scheme: F.schemeIndex, ...displayFeaturesOf(F), duration: dur };
	}
	function stepExactMorph() {
		const m = S.pendingMorph;
		if (!m.poly.isDone()) { m.poly.compute(S.time); return; }
		const verts = m.poly.getPolylineVertices(), side = Math.ceil(Math.sqrt(verts.length));
		const u = ctx.sim.vars.positionTarget.material.uniforms;
		S.rdPolyTex = vec3Texture(verts, side, side);                    // per-frame uniform (main.js uploads S.rdPolyTex)
		S.numRdPolyVerts = verts.length;
		u.rdTex = { value: m.rdTex };                                     // RD bump texture (same target object the boot would bind)
		u.diagramTex = { value: m.web.diagramTex }; u.diagramNumLines = { value: m.web.numLines }; u.diagramMaxVerts = { value: m.web.maxVerts };
		u.diagramIndexBinsTex = { value: m.web.binsTex }; u.diagramIndexBinsTexSize = { value: m.web.binsTexSize };
		u.diagramNumIndexBins = { value: m.web.numBins }; u.diagramTotalLength = { value: m.web.totalLength };
		for (const k of Object.keys(baked)) delete baked[k];
		Object.assign(baked, m.targetVars);
		for (const k of Object.keys(valueOf)) delete valueOf[k];
		recompile();
		S.morphedTo = m.iter; S.morphSwapFrame = clockFrame();
		S.pendingMorph = null;
	}

	/** Class D — live morph to iteration N's DNA, no reload (the RD path and the walkers' preloaded polyline are NOT carried over). */
	function morphTo(iter, opts = {}) {
		const sc = sceneOf(iter);
		const r = applyScene(sc.set, opts);
		S.morphedTo = sc.iteration;
		return { ...r, iteration: sc.iteration, scheme: sc.scheme, ...sc.features };
	}

	/**
	 * Is `path` visible on screen right now? Derived from the shader (positionTarget/color/composite):
	 *  • a lone window shows only its own half's SHELL: core twins sit inside the partner and are scaled by the partner's
	 *    visibility (iVis2), bridges likewise; colour slot c2 is only written by index-1 particles;
	 *  • motion-0 params act only on particles whose behaviour type is 0; walk.speed only on type 2; bumpMapSize only on type 1;
	 *    contour params only where the type is 0 or 2 (they convert a fraction to type 1);
	 *  • palette.partner.* (colors1) is only read by the composite in ?disableWindowing mode (per-window regions).
	 * Returns { active, reason }.
	 */
	function applicable(path) {
		path = normPath(path);
		const me = instanceIndex, other = 1 - me;
		const partnerOn = S.inst[other].visibilityTarget > 0 || S.inst[other].visibility > .01;
		const t = [Number(current('motion.type0')), Number(current('motion.type1'))];
		const invert = (S.ptVars || baked).BEHAVIOUR_EXPR_0 === 'mType0';
		const halves = partnerOn ? [0, 1] : [me];
		const shellType = i => (invert ? t[i] : t[1]), twinType = i => (invert ? t[i] : t[0]);
		const visibleTypes = new Set();
		for (const i of halves) { visibleTypes.add(shellType(i)); if (partnerOn) visibleTypes.add(twinType(i)); }
		const no = reason => ({ active: false, reason }), yes = { active: true };
		const NEEDS_PAIR = 'needs the partner on this canvas (Pair → show partner)';
		const m0 = ['motion.speed', 'motion.noiseScale', 'motion.nIndexMultiplier1', 'motion.nIndexMultiplier2', 'motion.nRevolutions1', 'motion.nRevolutions2',
			'motion.curlSize1', 'motion.curlStrength1', 'motion.blur', 'motion.blurRatio', 'motion.extraSin', 'motion.curlSize0', 'motion.curlStrength0', 'orb0.curl', 'orb1.curl'];
		if (m0.includes(path)) return visibleTypes.has(0) ? yes : no('no noise-orbit (type 0) particles on screen; switch a motion type to "noise orbit" to use this');
		if (path === 'walk.speed') return visibleTypes.has(2) ? yes : no('no RD-walker (type 2) particles on screen');
		if (/^layer\.(core|bridge)\./.test(path)) return partnerOn ? yes : no(NEEDS_PAIR); // (no `m` here: it is declared with let below → TDZ)
		// bumpMapSize acts on type-1 particles, incl. the contour fraction that type-0/2 shells convert to type 1 → always visible
		let m = path.match(/^shell\.(contourVisibility|contourRadius)([01])$/);
		if (m) { const i = +m[2]; if (!halves.includes(i)) return no(NEEDS_PAIR); const ty = shellType(i); return ty === 0 || ty === 2 ? yes : no('contour only applies to noise-orbit / RD-walker shells'); }
		m = path.match(/^shell\..*([01])$/); if (m && !halves.includes(+m[1])) return no(NEEDS_PAIR);
		if (path === 'motion.type0') return partnerOn || invert ? yes : no('the core twin is only visible with the partner on this canvas');
		if (['core.type', 'core.scale', 'core.scaleMul', 'noise.deformCore', 'rotation.coreZ', 'rotation.flip', 'motion.connectionTwists'].includes(path) || path.startsWith('bridge.') || path === 'palette.own.c2'
			|| /^orb[01]\./.test(path) && !path.startsWith(`orb${me}.`) || /^pair\.(distance|angle|size|cx|cy|sameOwner)$/.test(path))
			return partnerOn ? yes : no(path === 'palette.own.c2' ? 'c2 colours only the partner half; ' + NEEDS_PAIR : NEEDS_PAIR);
		if (path.startsWith('palette.partner.')) return S.windowingDisabledAtBoot ? yes : no('the partner palette is only read in ?disableWindowing=1 mode (the partner half uses c2)');
		return yes;
	}

	function get(path) { if (window.__LHG_VIEW && window.__LHG_VIEW.handles(path)) return window.__LHG_VIEW.get(path); const v = current(normPath(path)); return v instanceof THREE.Color ? '#' + v.getHexString() : v; }
	/**
	 * reset() with no path = back to the boot state of this page: cancels tweens/slews/timeline/pending morph, removes every
	 * override, restores palette, motion params, the boot RD path + line web (if a morph swapped them), the pristine shader
	 * TEXT (extension patch removed), the pair mode and the clock offsets. The particle state is NOT rewound (that would need a
	 * reload): the orb springs back to the original targets within ~1–2 s. For a bit-exact restart use iteration (reload).
	 */
	function reset(path) {
		if (!path) {
			sched.clear(); sched.setEvents([]); slew.clear(); lastApplied = {};
			S.pendingMorph = null; delete S.morphedTo;
			for (const k of Object.keys(S.overrides)) delete S.overrides[k];
			delete S.timeOffsetApplied; delete S.timeBase;
			for (const k of Object.keys(valueOf)) delete valueOf[k];
			// palette + body background + motion params
			const cu = ctx.comp.material.uniforms;
			boot.colors0.forEach((h, i) => cu.colors0.value[i].setHex(h)); boot.colors1.forEach((h, i) => cu.colors1.value[i].setHex(h));
			document.body.style.background = boot.bodyBg;
			for (const [k, v] of Object.entries(boot.motion)) motionParams.setValue(k, v);
			// textures / line web swapped by an exact morph
			const u = ctx.sim.vars.positionTarget.material.uniforms;
			for (const [k, v] of Object.entries(boot.uniforms)) if (v !== undefined) u[k] = { value: v };
			S.rdPolyTex = S.bootRdPolyTex ?? S.rdPolyTex; if (S.bootNumRdPolyVerts) S.numRdPolyVerts = S.bootNumRdPolyVerts;
			// pair mode off (instant), back to the original window bookkeeping
			if (S.pair) { S.pair = null; S.inst[1 - instanceIndex].visibility = 0; }
			boot.inst.forEach((b0, i) => { S.inst[i].id = b0.id; S.inst[i].shape = b0.shape.clone(); S.inst[i].visibilityTarget = b0.visibilityTarget; });
			S.windowingDisabled = boot.windowingDisabled; S.paused = boot.paused;
			// shader text back to pristine (no extension), walk phase cleared
			if (S.pristineColorFS) { const cm = ctx.sim.vars.color.material; cm.fragmentShader = S.pristineColorFS; delete cm.uniforms.lhgLayerAlpha; cm.needsUpdate = true; delete S.pristineColorFS; }
			S.ext = null; S.walkPhase = 0; S.layerPhase = null; S.layerSpin = null; S.layerSpinZ = null; delete S.walkLastT;
			for (const k of Object.keys(baked)) delete baked[k];
			Object.assign(baked, pristine);
			recompile();
			return { ok: true, shaderPristine: !S.extCompiled };
		}
		path = normPath(path);
		tweens.delete(path); slew.delete(path);
		if (RECOMPILE[path]) { delete valueOf[path]; recompile(); return { ok: true }; }
		const map = { radius: 'radiusValue', 'radius.scale': 'radiusScale', grain: 'grain', alpha: 'alpha', 'time.speed': 'timeSpeed', 'time.offset': 'timeOffset' };
		if (map[path]) { delete S.overrides[map[path]]; setRadiusHook(); setTimeHook(); return { ok: true }; }
		if (path in EXT_DEFAULT) { if (S.ext) writeExt(path, EXT_DEFAULT[path]); return { ok: true }; }
		return { ok: false, error: 'reset not supported for ' + path + ' (set the original value instead, or reset() everything)' };
	}
	/** true when the running positionTarget shader is byte-identical to the boot one (no extension, no recompiled literals) */
	function isPristine() {
		const v = ctx.sim.vars.positionTarget.material.fragmentShader;
		if (window.__LHG_VIEW && window.__LHG_VIEW.isActive()) return false;
		return v.endsWith(specialisePositionTarget(glsl('sim/positionTarget.frag', pristine), pristine, false)) && !S.ext && !Object.keys(valueOf).length && !S.pristineColorFS;
	}
	function timeline(obj) {
		// accepts both shapes: {frame, set:{path:value}, duration, easing} and the clip-timeline shape {f, set:"path", to, dur, ease}
		const evs = Array.isArray(obj) ? obj : obj.events || [];
		sched.setEvents(evs.map(e => ({
			frame: e.f ?? e.frame ?? e.at ?? 0,
			set: typeof e.set === 'string' ? { [e.set]: e.to } : e.set, scene: e.scene,
			duration: e.dur ?? e.duration ?? 0, easing: e.ease ?? e.easing,
		})));
		ensureDriver();
		return { ok: true, events: sched.pendingEvents };
	}

	window.LHG = { view: window.__LHG_VIEW, set, get, list, reset, isPristine, timeline, morphTo, morphExact, sceneOf, applyScene, applicable, limits: LIMITS, version: 8, get morphing() { return !!S.pendingMorph; }, ready: true, get frame() { return clockFrame(); }, get simFrame() { return S.frame; } };
	if (S.pendingTimeline) timeline(S.pendingTimeline);
	return window.LHG;
}
