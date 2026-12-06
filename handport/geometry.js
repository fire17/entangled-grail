// 2D polyline primitives used by the line-web ("diagram") builder. Unit circle space (radius ≤ 1).
// Original: Oe=circle, Be=circleAt, We=arc, ke=wavyArc, Ne=loopyArc, Ue=wavyLine, qe=loopyLine,
// Xe=arrowHead, Ge=dot.
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
const THREE = window.THREE;
const TAU = 2 * Math.PI;

/** full circle of radius r with `segments` segments starting at angle a0 */
export function circle(r, segments, a0 = 0, cx = 0, cy = 0) { return arc(r, a0, a0 + TAU, segments, cx, cy); }
export function circleAt(r, segments, a0, cx = 0, cy = 0) { return circle(r, segments, a0, cx, cy); }

/** arc a0→a1 (wraps negative spans by +2π), segments+1 points */
export function arc(r, a0, a1, segments, cx = 0, cy = 0, _unused = true) {
	segments += 1;
	const pts = [];
	let span = a1 - a0;
	if (span < 0) span = TAU + span;
	const step = span / (segments - 1);
	for (let k = 0; k < segments; k++) {
		const a = a0 + step * k;
		pts.push(new THREE.Vector3(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0));
	}
	return pts;
}

/** arc with a sinusoidal radial wobble of amplitude `amp` */
export function wavyArc(r, a0, a1, amp, cx = 0, cy = 0) {
	const pts = [];
	let span = a1 - a0;
	if (span < 0) span = TAU + span;
	const len = TAU * r * (span / TAU), waves = Math.round(len / amp / 3), n = 20 * waves, step = span / (n - 1);
	for (let k = 0; k < n; k++) {
		const a = a0 + step * k, rr = r + Math.sin(k / (n - 1) * Math.PI * waves) * amp;
		pts.push(new THREE.Vector3(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 0));
	}
	return pts;
}

/** arc drawn as a chain of loops (big half-circles + small back-loops) */
export function loopyArc(r, a0, a1, size, cx = 0, cy = 0) {
	const back = .5;
	let span = a1 - a0;
	if (span < 0) span = TAU + span;
	const len = TAU * r * (span / TAU), loopLen = 2 * size * 2, n = Math.round(len / loopLen), step = span / (n + 1 - back), pts = [];
	for (let k = 0; k < n; k++) {
		const aA = a0 + step * k, aB = a0 + step * (k + .75), aC = a0 + step * (k + 1.5), aD = a0 + step * (k + 1);
		const pA = new THREE.Vector3(cx + Math.cos(aA) * r, cy + Math.sin(aA) * r),
			pB = new THREE.Vector3(cx + Math.cos(aB) * r, cy + Math.sin(aB) * r),
			pC = new THREE.Vector3(cx + Math.cos(aC) * r, cy + Math.sin(aC) * r),
			pD = new THREE.Vector3(cx + Math.cos(aD) * r, cy + Math.sin(aD) * r);
		pD.lerp(pC, .5);
		const angA = Math.atan2(pA.y - pB.y, pA.x - pB.x), angC = Math.atan2(pC.y - pB.y, pC.x - pB.x);
		pts.push(...arc(pB.distanceTo(pA), angA, angC, 20, pB.x, pB.y, true));
		if (k < n - 1) pts.push(...arc(pD.distanceTo(pC), angC, angA, 20, pD.x, pD.y, true));
	}
	return pts;
}

/** straight segment with a perpendicular sine wobble */
export function wavyLine(x0, y0, x1, y1, amp) {
	const p0 = new THREE.Vector3(x0, y0), p1 = new THREE.Vector3(x1, y1);
	const waves = Math.round(p0.distanceTo(p1) / amp / 3), n = 20 * waves, step = 1 / (n - 1);
	let nrm = new THREE.Vector3(0, 0, 0);
	nrm.subVectors(p1, p0); nrm.normalize(); nrm = new THREE.Vector3(-nrm.y, nrm.x, 0);
	const pts = [];
	for (let k = 0; k < n; k++) {
		const t = k * step, p = new THREE.Vector3();
		p.lerpVectors(p0, p1, t);
		const off = Math.sin(t * Math.PI * waves) * amp, d = nrm.clone();
		d.multiplyScalar(off); p.add(d); pts.push(p);
	}
	return pts;
}

/** straight segment drawn as a chain of loops */
export function loopyLine(x0, y0, x1, y1, size) {
	const back = .25, p0 = new THREE.Vector3(x0, y0), dir = new THREE.Vector3(x1, y1).clone().sub(p0);
	const loopLen = 1.5 * size * 2, n = Math.round(dir.length() / loopLen), step = dir.length() / (n + .5);
	dir.normalize();
	const ang = Math.atan2(dir.y, dir.x), pts = [];
	for (let k = 0; k < n; k++) {
		const cBig = p0.clone().add(dir.clone().multiplyScalar((k + .75) * step)),
			cSmall = p0.clone().add(dir.clone().multiplyScalar((k + 1.5 - back) * step));
		pts.push(...arc(.75 * step, ang + Math.PI, ang, 20, cBig.x, cBig.y));
		if (k < n - 1) pts.push(...arc(.25 * step, ang, ang - Math.PI, 10, cSmall.x, cSmall.y));
	}
	return pts;
}

/** chevron (3 points) at parameter t along a polyline, size `size` */
export function arrowHead(pts, t, size = 10) {
	let a, b, dir, at, nrm;
	const ft = t * (pts.length - 1), k = Math.floor(ft), frac = ft - k;
	if (2 == pts.length) {
		a = pts[0]; b = pts[1]; dir = b.clone().sub(a).normalize(); nrm = new THREE.Vector3(-dir.y, dir.x, 0); at = a.clone().lerp(b, t);
	} else {
		const i1 = k, i2 = k + 1;
		a = pts[k - 1]; b = pts[i1];
		const c = pts[i2];
		at = b.clone().lerp(c, frac);
		const d1 = b.clone().sub(a).normalize(), n1 = new THREE.Vector3(-d1.y, d1.x, 0),
			d2 = c.clone().sub(b).normalize(), n2 = new THREE.Vector3(-d2.y, d2.x, 0);
		nrm = n2; dir = d2;
		if (0 == frac) { nrm = n2.clone().lerp(n1, .5); dir = d2.clone().lerp(d1, .5); }
	}
	const h = -.5 * size,
		left = at.clone().add(nrm.clone().multiplyScalar(h).add(dir.clone().multiplyScalar(1.5 * h))),
		right = at.clone().add(nrm.clone().multiplyScalar(-h).add(dir.clone().multiplyScalar(1.5 * h)));
	return [left, at, right];
}

/** tiny circle marker (vertex dot) */
export function dot(p, r = .006) { return circle(r, 20, 0, p.x, p.y); }
