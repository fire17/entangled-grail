// The main particle simulation: 1225×1225 (= ceil(sqrt(1.5M))²) float GPGPU, 9 variables.
// Original: nn = gpu, xn/gn/pn = polar acc/vel/pos, dn = positionTarget, wn = color,
// ln = position, un = position2, an = acc, rn = vel.
//
//   polarAcc/Vel/Pos  a frozen "random polar position" per particle (acc=0 → vel=0): motion type 1 reads it
//   positionTarget    THE look: where every particle wants to be this frame (+ packed type/colour/vis in w)
//   acc               (target − pos)·.01 + noise·clamp(|vel|·.05)³ + repulsion from unpaired windows (+ merge turbulence)
//   vel               (vel + acc)·.9
//   position          pos + vel   (snapped to target on frames 0,1 and in preview)
//   position2         (pos + windowOffset)·canvasScale  → what is rendered
//   color             unpack target.w → (slot r/g, type b, visibility a)
// Every variable reads the OTHER variables' previous-frame state (ping-pong), so the update
// order inside a frame does not matter; dependency order DOES (it fixes the shader text).
//
// The positionTarget shader is specialised with the iteration's features as GLSL literals, and
// its template CONTINUES the per-iteration RNG stream (5 draws, in source order):
//   CURL_NOISE_OFFSET_A, CURL_NOISE_OFFSET_B, DEFORM_NOISE_OFFSET = L.random_num(0,2e3).toPrecision(5)
//   CONNECTION_HALF_SCALE = L.random_bool()  (p undefined ⇒ always "false", still one draw)
//   SAME_OWNER_SUBTRACT   = L.random_bool(.5)
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
import { glsl, lib, uvFromPolar } from '../src/shaders/index.js';
import { createFusedSim } from '../src/fusedSim.js'; // fused status for the meter: src/fusedSim.js fusedStatus
import { GPUComputationRenderer, ParamSet } from './gpgpu.js';
import { MULTI, patchPositionTarget } from './multi.js';
const THREE = window.THREE;

export const NUM_PARTICLES = 15e5;
export const SIM_SIZE = Math.ceil(Math.sqrt(NUM_PARTICLES)); // 1225

/** motion parameters of sphere 0 as uniforms (be) — the original only ever uses spheres[0].pm */
export function createMotionParams(features) {
	const pm = features.spheres[0].pm;
	return new ParamSet({
		extraSin: { type: 'int', value: pm.sin, metaData: { min: 0, max: 1, step: 1 } },
		speed: { type: 'float', value: pm.speed, metaData: { min: 0, max: 10, step: .1 } },
		noiseScale: { type: 'float', value: pm.noiseScale, metaData: { min: 0, max: 5, step: .01 } },
		nIndexMultiplier1: { type: 'float', value: pm.nIndexMultiplier1, metaData: { min: 0, max: 1e-7, step: 1e-8 } },
		nIndexMultiplier2: { type: 'float', value: pm.nIndexMultiplier2, metaData: { min: 0, max: .005, step: 1e-5 } },
		nRevolutions1: { type: 'float', value: pm.nRevolutions1, metaData: { min: 1, max: 16, step: 1 } },
		nRevolutions2: { type: 'float', value: pm.nRevolutions2, metaData: { min: 1, max: 16, step: 1 } },
		curlSize0: { type: 'float', value: pm.curlSize0, metaData: { min: 0, max: 5, step: .01 } },
		curlStrength0: { type: 'float', value: pm.curlStrength0, metaData: { min: 0, max: 5, step: .01 } },
		curlSize1: { type: 'float', value: pm.curlSize1, metaData: { min: 0, max: 5, step: .01 } },
		curlStrength1: { type: 'float', value: pm.curlStrength1, metaData: { min: 0, max: 5, step: .01 } },
		blur: { type: 'float', value: pm.blur, metaData: { min: 0, max: 1, step: .001 } },
		blurRatio: { type: 'float', value: pm.blurRatio, metaData: { min: 0, max: 1, step: .001 } },
		connectionTwists: { type: 'float', value: features.connectionTwists, metaData: { min: 0, max: 16, step: 2 } },
	});
}

/** the GLSL text of positionTarget (consumes 5 draws of L — call exactly once, at the original's point) */
export function positionTargetShader(features, L, motionParams) {
	const ge = features, s0 = ge.spheres[0], s1 = ge.spheres[1];
	const vars = {
		MOTION_UNIFORMS: motionParams.getUniformsString(),
		PI: lib.PI, CNOISE: lib.CNOISE, FBM: lib.FBM, HASH12: lib.HASH12, ROTATION_MATRIX: lib.ROTATION_MATRIX,
		UV_FROM_POLAR: uvFromPolar(ge.rd), UV_FROM_INDEX: lib.UV_FROM_INDEX, TEXTURE2D_AT_INDEX: lib.TEXTURE2D_AT_INDEX,
		MOTION_TYPE_0: ge.motionType0, MOTION_TYPE_1: ge.motionType1,
		BEHAVIOUR_EXPR_0: ge.invertMotiontype ? 'mType0' : 'isBabyTwin ? mType0 : mType1',
		OUTER_PROB_0: s0.outerLayerProb.toPrecision(5), OUTER_NOISE_OFFSET_0: s0.outerNoiseOffset.toPrecision(5),
		OUTER_NOISE_SCALE_0: s0.outerNoiseScale.toPrecision(5), OUTER_OFFSET_0: s0.outerOffset.toPrecision(5),
		CONTOUR_VISIBILITY_0: s0.contourVisibility.toPrecision(7), CONTOUR_RADIUS_0: s0.contourRadius.toPrecision(7),
		BABY_TWIN_TYPE: ge.babyTwinType,
		BEHAVIOUR_EXPR_1: ge.invertMotiontype ? 'mType1' : 'isBabyTwin ? mType0 : mType1',
		OUTER_PROB_1: s1.outerLayerProb.toPrecision(5), OUTER_NOISE_OFFSET_1: s1.outerNoiseOffset.toPrecision(5),
		OUTER_NOISE_SCALE_1: s1.outerNoiseScale.toPrecision(5), OUTER_OFFSET_1: s1.outerOffset.toPrecision(5),
		CONTOUR_VISIBILITY_1: s1.contourVisibility.toPrecision(7), CONTOUR_RADIUS_1: s1.contourRadius.toPrecision(7),
	};
	// --- RNG draws: evaluation order = template order ---
	vars.CURL_NOISE_OFFSET_A = L.random_num(0, 2e3).toPrecision(5);
	vars.CURL_NOISE_OFFSET_B = L.random_num(0, 2e3).toPrecision(5);
	vars.BUMP_MAP_SIZE = ge.bumpMapSize.toPrecision(5);
	vars.DEFORM_NOISE_OFFSET = L.random_num(0, 2e3).toPrecision(5);
	vars.DEFORM_NOISE_SCALE = 1.5 * ge.deformNoiseScale;
	vars.DEFORM_CORE_STRENGTH = ge.deformCoreStrength.toPrecision(5);
	vars.DEFORM_MAIN_STRENGTH = ge.deformMainStrength.toPrecision(5);
	vars.MAIN_IS_ICOSA = 1 == ge.mainType;
	vars.ROTATION_SPEED_Y = ge.rotationSpeedY.toPrecision(5);
	vars.ROTATION_SPEED_Z = ge.rotationSpeedZ.toPrecision(5);
	vars.FLIP_ROTATION = ge.flipRotation;
	vars.ROTATE_CORE_Z = ge.rotateCoreZ;
	vars.BABY_TWIN_SCALE = ge.babyTwinScale;
	vars.CONNECTION_HALF_SCALE = L.random_bool();
	vars.SAME_OWNER_SUBTRACT = L.random_bool(.5);
	vars.ROTATION_SPEED_DIAGRAM = ge.rotationSpeedDiagram.toPrecision(5);
	positionTargetShader.vars = vars; // kept for live recompiles (LHG) — RNG is NOT re-drawn
	const text = glsl('sim/positionTarget.frag', vars);
	return MULTI ? patchPositionTarget(text) : text; // N-orb generalisation (identity values in mirror mode)
}

/**
 * Build the sim. `s` is the piece state (main.js) — read for initial uniform values exactly
 * as the original captured them at init time.
 */
export function createParticleSim(renderer, features, L, motionParams, s) {
	const g = new GPUComputationRenderer(SIM_SIZE, SIM_SIZE, renderer);
	const v = {};
	v.polarAcc = g.addVariable('texturePolarAcc', glsl('sim/polarAcc.frag', { PI: lib.PI, HASH12: lib.HASH12, CNOISE: lib.CNOISE }), g.createTexture());
	v.polarAcc.material.uniforms.frame = { value: 0 };
	v.polarAcc.material.uniforms.time = { value: 0 };
	v.polarVel = g.addVariable('texturePolarVel', glsl('sim/polarVel.frag', { PI: lib.PI, HASH12: lib.HASH12 }), g.createTexture());
	v.polarVel.material.uniforms.frame = { value: 0 };
	v.polarVel.material.uniforms.time = { value: 0 };
	v.polarPos = g.addVariable('texturePolarPos', glsl('sim/polarPos.frag', { PI: lib.PI, HASH12: lib.HASH12, CNOISE: lib.CNOISE }), g.createTexture());
	v.polarPos.material.uniforms.frame = { value: 0 };
	v.polarPos.material.uniforms.time = { value: 0 };

	v.positionTarget = g.addVariable('texturePositionTarget', positionTargetShader(features, L, motionParams), g.createTexture());
	const tu = v.positionTarget.material.uniforms;
	tu.instanceIndex = { value: s.instanceIndex };
	tu.time = { value: 0 };
	tu.sphereRadius = { value: 200 };
	tu.rotationTime = { value: s.rotationTime };
	tu.frame = { value: 0 };
	tu.instanceShape = { value: [new THREE.Vector4(), new THREE.Vector4()] };
	tu.instanceVis = { value: [0, 0] };
	tu.numRdPolyVerts = { value: s.numRdPolyVerts };
	tu.diagramTex = { value: s.web.diagramTex };
	tu.diagramNumLines = { value: s.web.numLines };
	tu.diagramMaxVerts = { value: s.web.maxVerts };
	tu.isPreLoading = { value: s.isPreLoading };
	tu.isSameOwner = { value: s.isSameOwner };
	tu.isPreview = { value: s.isPreview() ? 1 : 0 };
	tu.rdTex = { value: s.rdPolyline.getTexture() };
	tu.rdPolyTex = { value: s.rdPolyline.getTexture() };
	tu.rdPolyTexSize = { value: s.rdPolyTexSize };
	tu.diagramIndexBinsTex = { value: s.web.binsTex };
	tu.diagramIndexBinsTexSize = { value: s.web.binsTexSize };
	tu.diagramNumIndexBins = { value: s.web.numBins };
	tu.diagramTotalLength = { value: s.web.totalLength };
	tu.unpairedShapes = { value: s.unpairedShapes };
	tu.numUnpaired = { value: s.numUnpaired };
	tu.mergeTransition = { value: s.mergeTransition };
	tu.diagramVisibility = { value: s.diagramVisibility };
	motionParams.injectUniforms(tu);
	if (s.multi) s.multi.tick(tu, 200, tu.instanceShape.value, tu.instanceVis.value); // mirror table + 9-slot arrays

	v.color = g.addVariable('textureColor', glsl('sim/color.frag'), g.createTexture());
	v.color.material.uniforms.mergeTransition = { value: s.mergeTransition };
	v.color.material.uniforms.isSameOwner = { value: s.isSameOwner };

	v.position = g.addVariable('texturePosition', glsl('sim/position.frag', { PI: lib.PI, CNOISE: lib.CNOISE }), g.createTexture());
	const pu = v.position.material.uniforms;
	pu.time = { value: 0 }; pu.frame = { value: 0 }; pu.canvasSize = { value: new THREE.Vector2(s.canvasW, s.canvasH) };
	pu.offset = { value: new THREE.Vector3() }; pu.scale = { value: 1 }; pu.isPreLoading = { value: s.isPreLoading };
	pu.isPreview = { value: s.isPreview() ? 1 : 0 }; pu.preLoadingStoppedAtFrame = { value: s.preloadStoppedFrame };

	v.position2 = g.addVariable('texturePosition2', glsl('sim/position2.frag', { PI: lib.PI, CNOISE: lib.CNOISE }), g.createTexture());
	const p2 = v.position2.material.uniforms;
	p2.time = { value: 0 }; p2.frame = { value: 0 }; p2.canvasSize = { value: new THREE.Vector2(s.canvasW, s.canvasH) };
	p2.offset = { value: new THREE.Vector3() }; p2.scale = { value: 1 };

	v.acc = g.addVariable('textureAcc', glsl('sim/acc.frag', { PI: lib.PI, CNOISE: lib.CNOISE, FBM: lib.FBM, HASH12: lib.HASH12 }), g.createTexture());
	const au = v.acc.material.uniforms;
	au.time = { value: 0 }; au.frame = { value: 0 }; au.unpairedShapes = { value: s.unpairedShapes }; au.numUnpaired = { value: s.numUnpaired };
	au.isPreLoading = { value: s.isPreLoading }; au.isPreview = { value: s.isPreview() ? 1 : 0 }; au.isSameOwner = { value: s.isSameOwner };
	au.sphereRadius = { value: 200 }; au.mergeTransition = { value: s.mergeTransition };

	v.vel = g.addVariable('textureVel', glsl('sim/vel.frag'), g.createTexture());

	g.setVariableDependencies(v.polarAcc, [v.polarPos]);
	g.setVariableDependencies(v.polarVel, [v.polarVel, v.polarAcc]);
	g.setVariableDependencies(v.polarPos, [v.polarPos, v.polarVel]);
	g.setVariableDependencies(v.acc, [v.position, v.vel, v.positionTarget]);
	g.setVariableDependencies(v.vel, [v.position, v.acc, v.vel]);
	g.setVariableDependencies(v.position, [v.positionTarget, v.position, v.acc, v.vel]);
	g.setVariableDependencies(v.position2, [v.positionTarget, v.position, v.acc, v.vel]);
	g.setVariableDependencies(v.positionTarget, [v.position, v.acc, v.vel, v.polarPos]);
	g.setVariableDependencies(v.color, [v.positionTarget]);
	// EFF: the polar sim is static after its init. polarAcc writes a literal vec3(0) (sim/polarAcc.frag), so polarVel = (prev + 0)·.9
	// stays exactly 0 from its zero start, and polarPos = prev + 0 after the frame==0 hash init. The `frame` uniform lags compute by one
	// update, so the hash init runs on computes 1 and 2 (filling BOTH ping-pong targets with the same hash). From compute 3 on, every
	// pass rewrites identical bits. Freezing after 4 computes (margin) leaves texturePolarPos bit-identical: 3 of 9 passes saved.
	for (const pv of [v.polarAcc, v.polarVel, v.polarPos]) pv.frozenAfter = 4;
	// EFF2a: polarAcc / polarVel are read only by the polar passes themselves (frozen), so their 4 targets are freed; polarPos keeps
	// one target (read by positionTarget every frame). Nothing re-creates or re-initialises the polar sim (see eff1a).
	v.polarAcc.freeAll = true; v.polarVel.freeAll = true;
	const err = g.init();
	if (null !== err) console.error(err);
	// default (?fused=0 turns it off): the six live passes as one or two MRT passes; identical values (each pass reads only the previous step)
	if (new URLSearchParams(location.search).get('fused') !== '0') {
		const grp = [v.positionTarget, v.color, v.position, v.position2, v.acc, v.vel];
		g.fused = createFusedSim(renderer, grp, { size: SIM_SIZE, depVars: [...grp, v.polarPos] }); // null on any preflight failure → the six separate passes
	}
	return { gpu: g, vars: v };
}
