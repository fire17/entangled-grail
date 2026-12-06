// Iteration DNA: palette tables + every feature drawn from the per-iteration squares stream.
// Original identifiers: L/ce = rng, A..re = colour constants, le = SCHEME_TABLE, se/ie = schemes
// per iteration / scheme index per iteration, ue = drawSphere, me/ge = features, be = motionParams.
// DRAW ORDER IS LOAD-BEARING: the stream is counter-indexed, so every draw below happens in
// exactly the original order (later consumers — Ze, the line-web builder and the
// positionTarget shader constants — continue the same stream, see main.js / lineWeb.js / sim.js).
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
import { SquaresRNG } from './rng.js';
import { mapRange } from './util.js';
import { iteration } from './platform.js';

/** the one per-iteration stream (L in the original) */
export const rng = new SquaresRNG(1024 * (iteration.resolved() + 1) + 7);

// ---- colours ----
export const C = {
	darkNavy: 197384, white: 16777215, cream: 15723490, lightGray: 14736598, gray: 9144968, charcoal: 3552822,
	nearBlack: 1907996, ink: 1052689, blue: 937983, deepBlue: 71679, navy: 2707, blue2: 201894,
	orange: 15039511, amber: 14325564, copper: 12743201, red: 16711686, darkRed: 9043972, maroon: 7340294,
	redPink: 16725065, crimson: 11144468, green: 1039424, darkGreen: 218915, green2: 757052, forest: 155936,
	black2: 65793,
};
const { darkNavy: A, white: H, cream: $, lightGray: O, gray: B, charcoal: W, nearBlack: k, ink: N, blue: U, deepBlue: q,
	navy: X, blue2: G, orange: j, amber: Y, copper: K, red: J, darkRed: Q, maroon: Z, redPink: ee, crimson: ne,
	green: te, darkGreen: ae, green2: oe, forest: re } = C;

/** 54 base schemes; each scheme = [ethPalette] or [ethPalette, tezosPalette]; palette = [bg, c1, c2] */
export const SCHEME_TABLE = [
	[[A, O, W], [O, W, A]], [[N, $, W], [$, W, B]], [[A, H, W], [W, H, A]], [[B, $, 65793], [$, B, k]], [[W, $, 65793], [$, W, k]],
	[[A, te, ae]], [[A, te, W], [$, te, k]], [[k, te, H], [H, te, k]], [[N, ae, B]], [[A, J, Z]], [[A, J, W], [$, J, k]],
	[[k, J, H], [$, J, W]], [[N, Z, B]], [[A, U, q], [U, X, A]], [[A, U, W], [$, q, k]], [[k, U, H], [$, U, W]],
	[[U, H, A], [H, U, A]], [[U, X, $], [$, q, U]], [[N, q, B]], [[N, Y, K], [H, Y, j]], [[A, W, K], [O, k, j]],
	[[k, j, H], [$, j, W]], [[N, ee, ne]], [[N, ee, W], [ee, A, W]], [[A, W, ne], [B, k, ee]], [[$, G, G]], [[$, U, G]],
	[[$, G, B]], [[$, U, k]], [[$, re, re]], [[$, oe, re]], [[$, oe, k]], [[$, re, B]], [[$, Q, Q]], [[$, J, Q]], [[$, Q, B]],
	[[$, j, j]], [[$, j, B]], [[$, G, J]], [[$, U, Q]], [[$, Q, re]], [[$, Q, j]], [[$, ee, ne]], [[A, te, J]], [[A, U, Z]],
	[[A, X, J]], [[A, ee, U]], [[A, U, Z], [U, A, Z]], [[A, ee, U]], [[N, Q, U]], [[N, ee, U]], [[N, ee, J]], [[N, U, K]],
	[[$, re, re]],
];

/** expand the table to 256 iteration slots and shuffle them with the fixed stream seed 1 */
function buildIterationSchemes(count = 256) {
	const expanded = [], expandedIdx = [];
	for (let s = 0; s < SCHEME_TABLE.length; s++) {
		const sc = SCHEME_TABLE[s];
		if (sc.length > 1) { expanded.push([sc[0]]); expanded.push([sc[1]]); expanded.push(sc); expandedIdx.push(s, s, s); }
		else { expanded.push(sc); expandedIdx.push(s); }
	}
	const all = [...expanded], allIdx = [...expandedIdx];
	if (expanded.length < count) {
		let src = 0, pass = 1;
		for (let k = expanded.length; k < count; k++) {
			let sc = expanded[src];
			if ((pass + 1) % 2 == 0) {
				if (1 == sc.length) { const p = sc[0]; sc = [[p[0], p[2], p[1]]]; }   // swap c1/c2
				else if (2 == sc.length) sc = [sc[1], sc[0]];                          // swap eth/tezos
			}
			all.push(sc); allIdx.push(expandedIdx[src]);
			if (src == expanded.length - 1) { src = 0; pass++; } else src++;
		}
	}
	const shuffleRng = new SquaresRNG(1);
	let order = [];
	for (let k = 0; k < count; k++) order.push(k);
	order.splice(0, 1); order = shuffleRng.random_shuffle(order); order.splice(0, 0, 0);
	const schemes = [], idx = [];
	for (let k = 0; k < order.length; k++) { schemes.push(all[order[k]]); idx.push(allIdx[order[k]]); }
	return { schemes, idx };
}
export const { schemes: ITERATION_SCHEMES, idx: ITERATION_SCHEME_INDEX } = buildIterationSchemes();

/** [ethPalette, tezosPalette] for a resolved iteration (pe) */
export function palettesFor(resolvedIter) {
	const sc = ITERATION_SCHEMES[resolvedIter - 1];
	return [sc[0], sc.length > 1 ? sc[1] : sc[0]];
}

// ---- feature draws ----
/**
 * Draw the full feature set for a resolved iteration from a SquaresRNG positioned at the stream start.
 * Pure w.r.t. the rng passed in: used once for THIS page (exact), and by LHG for live iteration morphs.
 */
export function drawFeatures(resolved, r) {

	/** motion-type-0 ("noise orbit") parameters (pm) */
	function drawMotion0Params() {
		const p = {};
		p.type = r.random_choice([0, 1, 1]);
		p.sin = 0; p.speed = 1; p.noiseScale = .1; p.nIndexMultiplier1 = 1e-7; p.nIndexMultiplier2 = .001; p.nRevolutions1 = 4; p.nRevolutions2 = 8;
		p.curlSize0 = .5; p.curlSize1 = 1; p.curlStrength0 = 1; p.curlStrength1 = 1; p.blur = 0; p.blurRatio = .5;
		switch (p.type) {
			case 0: {
				p.sin = 0;
				const n = r.random_num(0, 1);
				p.speed = mapRange(n, 0, 1, 1, 7); p.noiseScale = .1; p.nIndexMultiplier1 = 1e-7; p.nIndexMultiplier2 = mapRange(n, 0, 1, 38e-5, .0015);
				p.nRevolutions1 = 4; p.nRevolutions2 = r.random_int(6, 8); p.curlSize0 = .16; p.curlStrength0 = 1.47; p.curlSize1 = r.random_num(.3, .5);
				p.curlStrength1 = 1.47; p.blur = r.random_bool(.5) ? r.random_num(0, .23) : 0; p.blurRatio = .15;
				if (r.random_bool(.5)) { p.curlStrength1 *= 1.5; if (p.speed < 3) p.speed *= 2; p.nRevolutions2 /= 2; }
				break;
			}
			case 1: {
				p.sin = 1;
				const n = r.random_num(0, 1);
				p.speed = mapRange(n, 0, 1, 1, 1.5); p.noiseScale = .1; p.nIndexMultiplier1 = 1e-7; p.nIndexMultiplier2 = mapRange(n, 0, 1, 38e-5, .0015);
				p.nRevolutions1 = 4; p.nRevolutions2 = r.random_int(3, 5); p.curlSize0 = .16; p.curlStrength0 = 1.47; p.curlSize1 = r.random_num(1, 1.5);
				p.curlStrength1 = .6; p.blur = r.random_bool(.5) ? r.random_num(0, .23) : 0; p.blurRatio = .15;
				break;
			}
		}
		return p;
	}

	/** per-entity sphere parameters (ue) */
	function drawSphere() {
		const s = {};
		s.outerLayerProb = r.random_num(.05, .3);
		s.outerOffset = r.random_num(.3, .5);
		s.outerNoiseOffset = r.random_num(.2, 1 - s.outerOffset);
		s.outerNoiseScale = r.random_num(.2, 1);
		s.pm = drawMotion0Params();
		s.contourVisibility = r.random_choice([.01, .01, .1, .1, .1]);
		s.contourRadius = 1 - .05 * r.random_int(0, 2);
		return s;
	}

	/** reaction-diffusion parameters (rd) */
	function drawReactionDiffusion() {
		const e = {};
		e.type = r.random_choice([0, 1, 1, 3, 2, 2, 2]);
		e.scale = r.random_int(1, 10);
		e.mapHalfSphere = r.random_bool(.5);
		e.mapRepeat = r.random_bool(.5);
		e.startFormationDrawCenter = r.random_bool(.5);
		e.feedRate = .029; e.killRate = .05876;
		if (!e.mapHalfSphere) e.mapRepeat = true;
		switch (e.type) {
			case 0:
				e.mapHalfSphere = r.random_bool(.9); e.mapRepeat = true; e.progressionRat = 0; e.startFormationNum = r.random_int(3, 10);
				e.startFormationRad = r.random_num(.2, .4); e.startCircleRad = r.random_num(.1, .1); e.bumpMapSize = 0;
				break;
			case 1:
				e.progressionRat = .2; e.scale = r.random_num(1, 2); e.mapHalfSphere = r.random_bool(.9); e.mapRepeat = true;
				e.startFormationNum = r.random_int(3, 10); e.startFormationRad = r.random_num(.3, .5); e.startCircleRad = r.random_num(.1, .1);
				break;
			case 2:
				e.mapHalfSphere = r.random_bool(.7); e.mapRepeat = r.random_bool(.5); e.progressionRat = r.random_num(.05, .1);
				e.startFormationNum = r.random_int(3, 10); e.startFormationRad = r.random_num(.1, .5); e.startCircleRad = r.random_num(.05, .1);
				break;
			case 3:
				e.mapHalfSphere = r.random_bool(.7); if (e.mapHalfSphere) e.mapRepeat = r.random_bool(.8); e.progressionRat = r.random_num(.2, .4);
				e.startFormationNum = r.random_int(1, 20); e.startFormationRad = r.random_num(.2, .5); e.startCircleRad = r.random_num(.1, .1);
		}
		if (e.type >= 2 && r.random_bool(.4)) {               // type 4 = drifting (biased laplacian)
			e.type = 4; e.biasX = r.random_num(.005, .1); e.biasY = r.random_num(.005, .1); e.mapRepeat = true;
			if (r.random_bool(.5)) e.biasX *= -1;
			if (r.random_bool(.5)) e.biasY *= -1;
		}
		return e;
	}

	const f = {};
	f.schemeIndex = ITERATION_SCHEME_INDEX[resolved - 1];
	f.schemes = palettesFor(resolved);
	f.schemeInverted = f.schemes[0][0] != f.schemes[1][0];
	f.motionType0 = r.random_choice([1, 2, 2, 2, 2, 1, 0, 0, 0]);   // 0 noise orbit · 1 polar drift (contour) · 2 RD-polyline walkers
	f.motionType1 = r.random_choice([1, 2, 2, 2, 2, 1, 0, 0, 0]);
	f.invertMotiontype = r.random_bool(.2);
	f.connectionTwists = r.random_choice([0, 6, 0, 8, 0, 10]);
	f.spheres = [drawSphere(), drawSphere()];
	f.babyTwinScale = r.random_num(.1, .7);
	f.babyTwinType = r.random_choice([0, 1, 2, 0, 0, 2, 0, 1, 0, 3, 0]); // core: sphere / icosa / cube / octa
	f.rd = drawReactionDiffusion();
	f.deformNoiseScale = r.random_num(.4, .6);
	f.deformCoreStrength = f.deformMainStrength = 0;
	let deformProb = .5;
	if (1 == f.motionType0) deformProb -= .1;
	if (1 == f.motionType1) deformProb -= .1;
	if (r.random_bool(deformProb)) {
		const s = r.random_num(.6, 1);
		f.deformCoreStrength = r.random_int(0, 1) * s;
		f.deformMainStrength = r.random_int(0, 1) * s;
	}
	f.rotationSpeedY = r.random_num(.25, .3);
	f.rotationSpeedZ = r.random_num(0, .5 * f.rotationSpeedY);
	f.rotateCoreZ = false;
	f.flipRotation = r.random_bool(.6);
	f.rotationSpeedDiagram = r.random_num(.05, .15);
	if (r.random_bool(.5)) f.rotationSpeedDiagram *= -1;
	if (r.random_bool(.5)) f.rotationSpeedZ = 0;
	f.mainType = 0;
	if (r.random_bool(.03)) { f.mainType = 1; f.rotationSpeedZ = r.random_num(0, .5 * f.rotationSpeedY); f.deformMainStrength = 0; } // icosahedral shell
	f.bumpMapSize = r.random_num(.5, 1);
	if (0 == f.rd.type) f.bumpMapSize = 0;
	if (2 == f.motionType0 && 2 == f.motionType1) f.rotateCoreZ = true;
	if (0 == f.motionType0) f.spheres[0].contourVisibility = .1;
	if (0 == f.motionType1) f.spheres[1].contourVisibility = .1;

	return f;
}

/** the full feature set of THIS page (ge) — consumes the shared stream `rng` exactly like the original */
export const features = drawFeatures(iteration.resolved(), rng);

/** feature set + post-feature stream for any iteration (does NOT touch `rng`) */
export function featuresForIteration(iter) {
	const r = new SquaresRNG(1024 * (iter + 1) + 7);
	return { features: drawFeatures(iter, r), rng: r };
}

/** fxhash display features (ta) */
export function displayFeatures(e = features) {
	const letters = ['a', 'b', 'c'];
	let s0 = '0';
	if (0 == e.motionType0) s0 = e.spheres[0].pm.type.toString() + '-' + e.spheres[1].pm.type; else if (2 == e.motionType0) s0 = e.rd.type;
	let s1 = '0';
	if (0 == e.motionType1) s1 = e.spheres[0].pm.type.toString() + '-' + e.spheres[1].pm.type; else if (2 == e.motionType1) s1 = e.rd.type;
	return {
		'color scheme': e.schemeIndex,
		'inverted pair': e.schemeInverted ? 'yes' : 'no',
		'motion 0': letters[e.motionType0] + s0,
		'motion 1': letters[e.motionType1] + s1,
		'connection twists': e.connectionTwists / 2,
		'main type': 1 == e.mainType ? 'icosahedron' : 'sphere',
		'core type': ['sphere', 'icosahedron', 'cube', 'octahedron'][e.babyTwinType],
	};
}
