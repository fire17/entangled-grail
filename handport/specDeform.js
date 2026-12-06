// SPEC: proof that the deform noise of positionTarget never reaches 1, for given DEFORM_NOISE_OFFSET / _SCALE literals.
//   deformPos = (p2 + OFF * float(index)) * SCALE,  p2 = unit direction (cos/sin of yRot, zRot), index in {0, 1}
//   deform    = smoothstep(0, 1, clamp(1 - pow(1 - cnoise(deformPos), 2), 0, 1)) * sphereRadius * .5
// GLSL leaves pow(x < 0, y) undefined (NaN on exp2/log2 hardware). If cnoise(deformPos) < 1 for every reachable input, then
// 1 - cnoise > 0, deform is finite and >= +0, so `radius += deform * 0.0000` is an exact +0 and the block can be deleted.
// Method (CPU, float64, conservative): cover p2 in [-1.01, 1.01]^3 (robust to inexact GPU sin/cos), i.e. every Perlin lattice
// cell the box of P = deformPos * 1.28 touches. Per cell, the 8 w = 0 corner gradients come from the shader's own permutation
// hash; the w = 1 corners have weight fade(0) = 0 and every w term is gw * Pf0.w = gw * 0. Float32 effects are folded in as
// VARIANTS: mod(., 289) within 5 of a multiple (division misrounding → ±289), x / 7 and x / 6 at exact multiples (floor one lower,
// fract → 1), step(gw, 0) at |gw| < 1e-5 (both sides). A corner takes the worst variant (an upper envelope). Branch and bound
// with interval arithmetic must push every sub-box under LIMIT / 1.54, else the proof fails and nothing is removed.
const fract = x => x - Math.floor(x);
const uniq = a => [...new Set(a)];
const mod289v = x => { const m = x - Math.floor(x / 289) * 289, s = [m]; if (m <= 5) s.push(m + 289); if (m >= 284) s.push(m - 289); return s; };
const permuteV = x => mod289v(((x * 34) + 1) * x);
// floor/fract of n / d for an integer-valued n: at an exact multiple, also the misrounded side (q - 1, fract 1)
const divV = (n, d) => { const q = Math.floor(n / d), f = fract(n / d); return n % d === 0 ? [[q, 0], [q - 1, 1]] : [[q, f]]; };
const gradCache = new Map();
function gradsOf(ixy) {
	if (gradCache.has(ixy)) return gradCache.get(ixy);
	const out = [];
	for (const [qx, fx] of divV(ixy, 7)) for (const [qy, fy] of divV(qx, 7)) for (const [, fz] of divV(qy, 6)) {
		let gx = fx - .5, gy = fy - .5; const gz = fz - .5;
		const gw = .75 - Math.abs(gx) - Math.abs(gy) - Math.abs(gz);
		for (const sw of Math.abs(gw) < 1e-5 ? [0, 1] : [gw <= 0 ? 1 : 0]) {
			const x = gx - sw * ((gx >= 0 ? 1 : 0) - .5), y = gy - sw * ((gy >= 0 ? 1 : 0) - .5);
			const n = 1.79284291400159 - 0.85373472095314 * (x * x + y * y + gz * gz + gw * gw);
			out.push([x * n, y * n, gz * n]);
		}
	}
	gradCache.set(ixy, out);
	return out;
}
function cornerGrads(X, Y, Z) {
	const xs = [mod289v(X), mod289v(X + 1)], ys = [mod289v(Y), mod289v(Y + 1)], zs = [mod289v(Z), mod289v(Z + 1)];
	const out = [];
	for (let k = 0; k < 8; k++) {
		let v = uniq(xs[k & 1].flatMap(permuteV));
		v = uniq(v.flatMap(a => ys[(k >> 1) & 1].map(b => a + b)).flatMap(permuteV));
		v = uniq(v.flatMap(a => zs[k >> 2].map(b => a + b)).flatMap(permuteV));
		v = uniq(v.flatMap(permuteV));                                   // + iw0 = mod(0, 289) = 0 (exact)
		out.push(v.flatMap(gradsOf));
	}
	return out;
}
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);                   // increasing on [0, 1]
function cellProven(G, LN, budget) {
	const ub = (lo, hi) => {
		const fl = lo.map(fade), fh = hi.map(fade); let s = 0;
		for (let k = 0; k < 8; k++) {
			let wl = 1, wh = 1;
			for (let a = 0; a < 3; a++) { const b = (k >> a) & 1; if (b) { wl *= fl[a]; wh *= fh[a]; } else { wl *= 1 - fh[a]; wh *= 1 - fl[a]; } }
			let h = -Infinity;
			for (const g of G[k]) { let t = 0; for (let a = 0; a < 3; a++) { const b = (k >> a) & 1; t += Math.max(g[a] * (lo[a] - b), g[a] * (hi[a] - b)); } if (t > h) h = t; }
			s += h >= 0 ? wh * h : wl * h;
		}
		return s;
	};
	const boxes = [[[0, 0, 0], [1, 1, 1]]];
	let n = 0;
	while (boxes.length) {
		const [lo, hi] = boxes.pop();
		if (ub(lo, hi) < LN) continue;
		if (++n > budget || hi[0] - lo[0] < 1e-4) return false;
		const ax = [0, 1, 2].reduce((m, a) => (hi[a] - lo[a] > hi[m] - lo[m] ? a : m), 0), mid = (lo[ax] + hi[ax]) / 2;
		const h1 = hi.slice(), l2 = lo.slice(); h1[ax] = mid; l2[ax] = mid;
		boxes.push([lo, h1], [l2, hi]);
	}
	return true;
}
/** true only if cnoise(deformPos) < LIMIT is proven for every particle (both halves, any direction) */
export function proveDeformBelowOne(OFF, SCALE, LIMIT = .97) {
	const off = Number(OFF), sc = Number(SCALE);
	if (!isFinite(off) || !isFinite(sc) || Math.abs(off) > 1e4 || Math.abs(sc) > 8) return false;
	const R = Math.abs(sc) * 1.28 * 1.01, cells = new Set();
	for (const index of [0, 1]) {
		const C = off * index * sc * 1.28;
		for (let X = Math.floor(C - R); X <= Math.floor(C + R); X++) for (let Y = Math.floor(C - R); Y <= Math.floor(C + R); Y++)
			for (let Z = Math.floor(C - R); Z <= Math.floor(C + R); Z++) cells.add(X + ',' + Y + ',' + Z);
	}
	for (const key of cells) { const [X, Y, Z] = key.split(',').map(Number); if (!cellProven(cornerGrads(X, Y, Z), LIMIT / 1.54, 2e5)) return false; }
	return true;
}
