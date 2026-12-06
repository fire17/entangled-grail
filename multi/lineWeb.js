// The line web ("diagram"): a procedurally drawn 2D schematic (concentric rings, spokes,
// cross-chords, wavy/loopy segments, arrows, vertex dots) in unit space. It is NOT drawn as
// geometry: its polylines are packed into a float texture and particles ("walkers", type 4)
// ride along them in the positionTarget shader, scaled by sphereRadius and rotated in z.
// Original: the anonymous builder inside Bt + packing (Jn, et, Qn, Zn, Kn, nt, tt).
// The builder CONTINUES the per-iteration RNG stream (after features + the 2 draws of Ze),
// and it is order-exact, including the original's quirks:
//   • a skipped ring does not push its type row → later connector rows shift by one;
//   • segment weight enters the walker lottery squared (length*w, then *w again);
//   • `new Array(n).fill(-1)` no-ops and one discarded `random_bool(.5)` are kept (they draw).
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
import { clamp } from './util.js';
import { circle, circleAt, arc, wavyArc, loopyArc, wavyLine, loopyLine, arrowHead, dot } from './geometry.js';
const THREE = window.THREE;

/** returns [[colorIndex, weight, ...Vector3 points], ...] */
export function buildLineWeb(L, features) {
	const lines = [];
	const counts = { 0: 0, 1: 1, 2: 2, 3: 3 };
	function push(colorIndex, weight, pts) { counts[colorIndex.toString()]++; lines.push([colorIndex, weight, ...pts]); }

	const ARROW = .03, WAVE = .015, LOOP = .014, LOOP_LINE = .0182;
	const coreR = .9 * features.babyTwinScale;
	let innerR = features.babyTwinScale + .1;
	const cr0 = features.spheres[0].contourRadius, cr1 = features.spheres[1].contourRadius;
	const outerR = L.random_choice([cr0, cr1]);
	let divisionChoices = [3, 4, 5, 6, 8];
	if (innerR > .5) divisionChoices = [3, 6, 8];
	const divisions = L.random_choice(divisionChoices);
	let stride = 1;
	if (divisions <= 5) stride = L.random_int(1, 2);
	if (divisions <= 4) stride = L.random_int(2, 3);
	const nSeg = divisions * stride;
	if (divisions < 4 && coreR <= .5) innerR = 2 * coreR;
	let minRings = 3;
	if (innerR > .5) minRings = 3;
	let maxRings = divisions + 1;
	maxRings = Math.ceil((outerR - innerR) / .15);
	if (maxRings < minRings) maxRings = minRings;
	const nRings = L.random_int(minRings, maxRings);
	const START = -.5 * Math.PI;
	const ringRadii = [], ringPts = [];
	const ringStep = (outerR - innerR) / (nRings - 2);
	const segAngle = 2 * Math.PI / nSeg;

	function dashedRing(colorIndex, weight, r) {
		for (let s = 0; s < nSeg; s += stride) {
			const pts = arc(r, START + segAngle * s, START + segAngle * (s + stride), 60);
			if (L.random_bool(.5)) push(colorIndex, weight, pts);
		}
	}
	// the core twin's outline (colour slots 2/3 = "always visible" lines for instance 0/1)
	push(2, .5, circle(coreR, 100)); push(3, .5, circle(coreR, 100));
	dashedRing(2, .75, coreR); dashedRing(3, .75, coreR);

	for (let k = 0; k < nRings; k++) {
		let n = k;
		if (k == nRings - 1 && ringStep < .3) n += 1;
		const r = innerR + ringStep * n;
		ringRadii.push(r);
		ringPts.push(circleAt(r, nSeg, START));
	}

	// cross-chords between all vertex pairs of the middle rings
	let lastChordRing = ringPts.length - 1;
	if (lastChordRing > 3) lastChordRing -= L.random_int(0, 2);
	if (lastChordRing < 1) lastChordRing = 1;
	const firstChordRing = L.random_int(0, 1);
	const skipProb = L.random_num(0, .6);
	console.log('skipProb', skipProb);
	const chordDensity = nRings * divisions * (1 - skipProb) / 32;
	for (let e = firstChordRing; e < lastChordRing; e++) {
		const pts = ringPts[e];
		for (let a = 0; a < pts.length; a++) {
			const pa = pts[a];
			if (L.random_bool(skipProb)) continue;
			for (let b = 0; b < pts.length; b += 1) {
				const pb = pts[b];
				if (!(pa.x == pb.x && pa.y == pb.y)) push(L.random_int(0, 1), .6 - .5 * chordDensity, [pa, pb]);
			}
		}
	}

	// ring segments: arcs / straight polygon edges, each straight|wavy|loopy, optional arrow
	const fillLen = L.random_int(0, Math.floor(nSeg / 2));
	const skippedRing = L.random_int(-1, ringPts.length);
	const gapProb = L.random_num(.1, .3);
	const ringTypes = [];
	for (let e = 0, n = ringPts.length; e < n; e++) {
		if (e == skippedRing && e > 0) { new Array(divisions).fill(-1); continue; } // NB: no row pushed
		const types = [], pts = ringPts[e], r = ringRadii[e];
		let weight = 1, straight = L.random_bool(.2);
		if (e == ringPts.length - 1) straight = false;
		if (e == ringPts.length - 1) weight = .3;
		L.random_bool(.5); // discarded draw (kept: it advances the stream)
		let forceStraight = false;
		if (0 == e && 3 == divisions) forceStraight = true;
		if (forceStraight) straight = true;
		let prevType = -1;
		const last = pts.length - stride;
		for (let g = 0; g < last; g += stride) {
			if ((3 != divisions || !straight) && L.random_bool(gapProb)) { types.push(-1); continue; }
			const colorIndex = L.random_int(0, 1);
			let arrow = L.random_bool(.4);
			if (0 == e && 3 == divisions) arrow = false;
			new Array(fillLen).fill(-1);
			let type = L.random_choice([0, 0, 0, 0, 1, 1, 2]);
			if (e >= n - 2) type = 0;
			if (forceStraight) { straight = true; type = 0; }
			if ((3 == divisions && straight) || prevType > 0) type = 0;
			if (0 == e && straight) type = 0;
			const pa = pts[g], pb = g < pts.length - stride ? pts[g + stride] : pts[0];
			prevType = type;
			types.push(type);
			if (straight) switch (type) {
				case 0: { const seg = [pa, pb]; push(colorIndex, weight, seg); if (arrow) push(colorIndex, weight, arrowHead(seg, .5, ARROW)); break; }
				case 1: push(colorIndex, weight, wavyLine(pa.x, pa.y, pb.x, pb.y, WAVE)); break;
				case 2: push(colorIndex, weight, loopyLine(pa.x, pa.y, pb.x, pb.y, LOOP_LINE));
			} else switch (type) {
				case 0: { const seg = arc(r, START + segAngle * g, START + segAngle * (g + stride), 60); push(colorIndex, weight, seg); if (arrow) push(colorIndex, weight, arrowHead(seg, .5, ARROW)); break; }
				case 1: push(colorIndex, weight, wavyArc(r, START + segAngle * g, START + segAngle * (g + stride), WAVE)); break;
				case 2: push(colorIndex, weight, loopyArc(r, START + segAngle * g, START + segAngle * (g + stride), LOOP));
			}
		}
		ringTypes.push(types);
	}

	// radial connectors ring e → ring e+1, plus vertex dots
	for (let e = 0; e < ringTypes.length; e++) {
		const ring = ringPts[e], nextRing = ringPts[e + 1];
		let colorIndex = 0, s = 0;
		for (let l = 0, c = ring.length; l < c; l += stride) {
			const type = ringTypes[e][s];
			ringTypes[e][s + 1];
			const prevType = ringTypes[e][s - 1];
			s++;
			const m = l, d = l;
			function connect(a, b, prev) {
				let seg = [a, b];
				new Array(fillLen).fill(-1);
				let kind = L.random_choice([0, 0, 0, 0, 1, 1, 2]);
				if (prev > 0) kind = 0;
				if (e == ringPts.length - 2) kind = 0;
				if (0 == kind && L.random_bool(.5)) seg = [seg[1], seg[0]];
				switch (kind) {
					case 0: push(colorIndex, 1, [a, b]); if (e == ringPts.length - 2 || L.random_bool(.5)) push(colorIndex, 1, arrowHead(seg, .5, ARROW)); break;
					case 1: push(colorIndex, 1, wavyLine(a.x, a.y, b.x, b.y, WAVE)); break;
					case 2: push(colorIndex, 1, loopyLine(a.x, a.y, b.x, b.y, LOOP_LINE));
				}
				push(colorIndex, 1, dot(a)); push(colorIndex, 1, dot(b));
			}
			colorIndex = L.random_int(0, 1);
			if (L.random_bool(.2)) colorIndex += 2;
			if (type > -1) {
				if (e < ringPts.length - 1 && L.random_bool(.5)) connect(ring[m], nextRing[d], type);
				if (prevType > -1 || 0 == l) push(colorIndex, 1, dot(ring[l]));
			} else if (prevType > -1) push(colorIndex, 1, dot(ring[l]));
		}
	}
	return lines;
}

/** float RGBA texture of w×h texels from Vector3s (Gt) */
export function vec3Texture(points, w, h) {
	const a = new Float32Array(4 * (w * h));
	for (let k = 0; k < points.length; k++) { const o = 4 * k; a[o] = points[k].x; a[o + 1] = points[k].y; a[o + 2] = points[k].z; a[o + 3] = 0; }
	const t = new THREE.DataTexture(a, w, h, THREE.RGBAFormat, THREE.FloatType);
	t.needsUpdate = true;
	return t;
}

/**
 * Pack the web for the GPU.
 *  diagramTex: one row per line; texel 0 = (nVerts, length·weight², colourIndex), then the vertices.
 *  binsTex: a 1000-slot-ish lottery; line k occupies ceil(1000·(1-(1-share)²)·weight) slots.
 */
export function packLineWeb(lines) {
	const lineLengths = [];
	let totalLength = 0;
	const debugMaterial = new THREE.LineBasicMaterial({ color: 16711680, transparent: true, opacity: .3 });
	const debugGroup = new THREE.Object3D(); // built but never added to a scene (verbatim)
	let maxVerts = 0;
	for (let k = 0; k < lines.length; k++) {
		const pts = [...lines[k]];
		const weight = pts.splice(0, 2)[1];
		if (pts.length > maxVerts) maxVerts = pts.length;
		debugGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), debugMaterial));
		let len = 0;
		for (let j = 1; j < pts.length; j++) len += pts[j - 1].clone().distanceTo(pts[j]) * weight;
		totalLength += len;
		lineLengths.push(len);
	}
	const texels = [], BINS = 1e3, bins = [];
	for (let k = 0; k < lines.length; k++) {
		const pts = lines[k];
		const head = pts.splice(0, 2), colorIndex = head[0], weight = head[1];
		const wlen = lineLengths[k] * weight;
		let share = wlen / totalLength;
		share = clamp(share, 0, 1);
		share = 1 - Math.pow(1 - share, 2);
		const slots = Math.ceil(BINS * (share * weight));
		const fill = new Array(slots);
		fill.fill(k);
		bins.push(...fill);
		texels.push(new THREE.Vector3(pts.length, wlen, colorIndex));
		for (let j = 0; j < maxVerts; j++) texels.push(j < pts.length ? pts[j] : new THREE.Vector3());
	}
	const diagramTex = vec3Texture(texels, maxVerts + 1, lines.length);
	const side = Math.ceil(Math.sqrt(bins.length));
	const binData = new Float32Array(side * side * 4);
	for (let k = 0; k < bins.length; k++) { const o = 4 * k; binData[o] = bins[k]; binData[o + 1] = 0; binData[o + 2] = 0; binData[o + 3] = 0; }
	const binsTex = new THREE.DataTexture(binData, side, side, THREE.RGBAFormat, THREE.FloatType);
	binsTex.needsUpdate = true;
	debugGroup.position.x = .5 * window.innerWidth; debugGroup.position.y = .5 * window.innerHeight; debugGroup.scale.x = debugGroup.scale.y = 200;
	return {
		totalLength, numBins: bins.length, numLines: lines.length, maxVerts,
		diagramTex, binsTex, binsTexSize: new THREE.Vector2(side, side),
	};
}
