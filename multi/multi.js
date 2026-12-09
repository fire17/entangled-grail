// N orbs on one canvas (design option b): the ONE original 1.5M-particle sim, its particles partitioned among
// up to 8 orbs by a 120-band table; every pairwise term of positionTarget is evaluated per LINK (orb pair).
// Shaders are the verbatim originals (src/shaders) with exact, counted text patches applied at load time.
// Mirror mode (default, no orbs API used): the table reproduces the original 2-instance partition exactly.
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
import { featuresForIteration } from './features.js';
const THREE = window.THREE;

export const MULTI = new URLSearchParams(location.search).get('multi') !== '0';
export const MAX_ORBS = 8, NULL_ORB = 8, SLOTS = 9, BANDS = 120;
// per-orb DNA (opt-in): motion types 0 noise orbit · 1 polar drift · 2 RD walkers; core 0 sphere · 1 icosa · 2 cube · 3 octa
export const DNA_KEYS = ['coreMotion', 'shellMotion', 'coreType', 'coreScale'];
// per-orb motion speed (orbs.K.speed, 0..3): a per-orb clock phase, compiled in with the DNA stage
// bands whose particles are core twins in the original (sin(iRat·4π) > 0  ⇔  iRat ∈ (0,.25) ∪ (.5,.75))
const TWIN_BANDS = [...Array(30).keys(), ...Array.from({ length: 30 }, (_, k) => 60 + k)];
const SHELL_BANDS = [...Array.from({ length: 30 }, (_, k) => 30 + k), ...Array.from({ length: 30 }, (_, k) => 90 + k)];
const FADE_OUT = 1 / 20, HOLD = 45, FADE_IN = 1 / 45;

function patch(src, name, edits) {
	for (const [from, to, count = 1] of edits) {
		const n = src.split(from).length - 1;
		if (n !== count) throw new Error(`${name}: patch expects ${count}× ${JSON.stringify(from.slice(0, 60))}, found ${n}`);
		src = src.split(from).join(to);
	}
	return src;
}

/** generalise sim/positionTarget.frag from 2 instances to N orbs (identity in mirror mode) */
export function patchPositionTarget(src, dna = false) {
	const out = patch(src, 'positionTarget', [
		['uniform vec4 instanceShape[2];\nuniform float instanceVis[2];\n',
			'uniform vec4 instanceShape[9];\nuniform float instanceVis[9];\nuniform float orbRadius[9];\nuniform sampler2D bandTex;\nuniform int colorMode;\n'],
		['uniform float sphereRadius;\n', ''],
		['int index = 0;\nif (iRat > .5) index = 1;\n',
			'int index = 0;\nif (iRat > .5) index = 1;\n' +
			'float bandU = (floor(iRat * 120.0) + 0.5) / 120.0;\n' +
			'vec4 bandA = texture2D(bandTex, vec2(bandU, 0.25));\n' +
			'vec4 bandB = texture2D(bandTex, vec2(bandU, 0.75));\n' +
			'int idOf0 = int(bandA.r + 0.5);\nint idOf1 = int(bandA.g + 0.5);\nindex = int(bandA.b + 0.5);\n' +
			'float bandVis = bandA.a;\nfloat mergeT = bandB.r;\n' +
			'float sphereRadius = orbRadius[index == 0 ? idOf0 : idOf1];\n'],
		['vec4 w = instanceShape[0];\nvec4 w2 = instanceShape[1];\n', 'vec4 w = instanceShape[idOf0];\nvec4 w2 = instanceShape[idOf1];\n'],
		['mergeTransition * .5', 'mergeT * .5', 3],
		['(1.0 - mergeTransition)', '(1.0 - mergeT)'],
		['int index2 = index == 0 ? 1 : 0;\n', 'int index2 = index == 0 ? 1 : 0;\nint myId = index == 0 ? idOf0 : idOf1;\nint otherId = index == 0 ? idOf1 : idOf0;\n'],
		['instanceShape[index]', 'instanceShape[myId]'], ['instanceShape[index2]', 'instanceShape[otherId]'],
		['instanceVis[index]', 'instanceVis[myId]', 3], ['instanceVis[index2]', 'instanceVis[otherId]', 2],
		['if (iInd == 1) vis = instanceVis[1];\nif (iInd == 0) vis = instanceVis[0];', 'if (iInd == 1) vis = instanceVis[idOf1];\nif (iInd == 0) vis = instanceVis[idOf0];'],
		['pos.w = vis;\npos.w += float(index * 10);',
			'pos.w = vis * bandVis;\nint slot = index;\nif (colorMode == 1) slot = (type == 2.0) ? 1 : 0;\npos.w += float(slot * 10);'],
	]);
	if (!dna) return out;   // untouched / mirror / N-orb without per-orb DNA: exactly the gated b37a05d text
	// per-orb DNA (opt-in, compiled in on first use of orbs.K.coreMotion|shellMotion|coreType|coreScale):
	// a shell particle moves like ITS orb's shell; a core-twin particle sits in its PARTNER, so it moves and is shaped
	// like the partner's core (the original's core is made of the other orb's particles)
	return patch(out, 'positionTarget+dna', [
		['uniform int colorMode;\n', 'uniform int colorMode;\nuniform float orbTimePhase[9];\nuniform int orbCoreMotion[9];\nuniform int orbShellMotion[9];\nuniform int orbCoreType[9];\nuniform float orbCoreScale[9];\n'],
		['float sphereRadius = orbRadius[index == 0 ? idOf0 : idOf1];\n', 'float sphereRadius = orbRadius[index == 0 ? idOf0 : idOf1];\nint dnaMy = index == 0 ? idOf0 : idOf1;\nint dnaOther = index == 0 ? idOf1 : idOf0;\n'],
		['int behaviourType = isBabyTwin ? mType0 : mType1;\n', 'mType0 = orbCoreMotion[dnaOther];\nmType1 = orbShellMotion[dnaMy];\nint behaviourType = isBabyTwin ? mType0 : mType1;\n'],
		['vec4 w = instanceShape[idOf0];\n', 'behaviourType = isBabyTwin ? mType0 : mType1;\nvec4 w = instanceShape[idOf0];\n'],
		['if (isPreLoading != 1 && isBabyTwin && babyTwinType > 0)', 'babyTwinType = orbCoreType[dnaOther];\nif (isPreLoading != 1 && isBabyTwin && babyTwinType > 0)'],
		// per-orb speed: from here on `time` in main() is this particle's ORB clock = global time + the orb's CPU-integrated
		// phase (speed 1 → phase 0 → the global clock exactly). Shell particles run on their own orb, core twins on the partner
		// they sit in (as the DNA above). Covers every motion block and the orb's spin; helper functions keep the global clock.
		['int otherId = index == 0 ? idOf1 : idOf0;\n', 'int otherId = index == 0 ? idOf1 : idOf0;\nfloat lhgOrbTime = time + orbTimePhase[isBabyTwin ? otherId : myId];\nfloat time = lhgOrbTime;\n'],
		['float fromScale = 1.0 + (.3 * iVis2);', 'toScale = orbCoreScale[otherId] * instanceVis[otherId];\nfloat fromScale = 1.0 + (.3 * iVis2);'],
	]);
}

/** per-orb palettes in the compositor, blended by proximity (skipped when numOrbs = 0) */
export function patchComposite(src) {
	return patch(src, 'composite', [
		['uniform vec3 offset;\n', 'uniform vec3 offset;\nuniform int numOrbs;\nuniform vec4 orbScreen[9];\nuniform vec3 orbPal[27];\n'],
		['float bgBright = ',
			'if (numOrbs > 0)\n{\nvec3 sb = vec3(0.0);\nvec3 s1 = vec3(0.0);\nvec3 s2 = vec3(0.0);\nfloat sw = 0.0;\n' +
			'for (int k = 0; k < 9; k++)\n{\nif (k >= numOrbs) break;\nvec4 o = orbScreen[k];\n' +
			// NB the original declares `float max` in main(), shadowing max(): use clamp
			'float d = clamp(length(fc - o.xy) / clamp(o.z, 1.0, 1.0e6), 0.05, 1.0e6);\nfloat wk = (o.w + 0.0001) / (d * d * d * d);\n' +
			'sb += orbPal[k * 3].rgb * wk;\ns1 += orbPal[k * 3 + 1].rgb * wk;\ns2 += orbPal[k * 3 + 2].rgb * wk;\nsw += wk;\n}\n' +
			'bg = sb / sw;\nc1 = s1 / sw;\nc2 = s2 / sw;\n}\nfloat bgBright = '],
	]);
}

/** state + per-frame driver. Installed at boot when MULTI. */
export function createMulti(S) {
	const data = new Float32Array(BANDS * 2 * 4);
	const bandTex = new THREE.DataTexture(data, BANDS, 2, THREE.RGBAFormat, THREE.FloatType);
	bandTex.minFilter = bandTex.magFilter = THREE.NearestFilter;
	bandTex.needsUpdate = true;
	const zero = new THREE.Vector4();
	// per band: current (o0, o1, side), vis, pending target, hold counter
	const band = Array.from({ length: BANDS }, (_, b) => ({ o0: 0, o1: 1, side: b >= 60 ? 1 : 0, vis: 1, want: null, hold: 0,
		shell: (b >= 30 && b < 60) || b >= 90 }));
	const owner = new Array(BANDS).fill(-1);
	const M = { bandTex, orbs: [], links: [], linkMerge: new Map(), active: false, colorMode: 0 };

	const alive = () => M.orbs.filter(o => o && !o.dead);
	const orbR = o => o.r ?? S.sphereRadiusFor(o.size);   // orbs.K.radius (px) or the original window-height rule
	const linkKey = (a, b) => (a < b ? a + ',' + b : b + ',' + a);

	/** stable band allocation: equal twin + shell quotas, donors give up their highest bands */
	function allocate() {
		const ids = M.orbs.filter(o => o && !o.dead && !o.removing).map(o => o.id);
		// share of the particles per orb: equal by default; orbs.K.weight (or add({weight})) skews it (e.g. a big orb by area).
		// Largest-remainder rounding, every live orb ≥ 1 band per class.
		const wts = ids.map(id => Math.max(.01, M.orbs[id].weight ?? 1)), wsum = wts.reduce((a, b) => a + b, 0);
		for (const cls of [TWIN_BANDS, SHELL_BANDS]) {
			const quota = {}, raw = ids.map((id, k) => Math.max(1, cls.length * wts[k] / wsum));
			const base = raw.map(Math.floor); let left = cls.length - base.reduce((a, b) => a + b, 0);
			const order = raw.map((r, k) => [r - Math.floor(r), k]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
			for (const [, k] of order) { if (left <= 0) break; base[k]++; left--; }
			for (let k = base.length - 1; left < 0 && k >= 0; k--) while (left < 0 && base[k] > 1) { base[k]--; left++; }
			ids.forEach((id, k) => { quota[id] = base[k]; });
			const mine = id => cls.filter(b => owner[b] === id);
			const free = cls.filter(b => !(owner[b] in quota));
			for (const id of ids) { const m = mine(id); while (m.length > quota[id]) free.push(m.pop()); }
			free.sort((a, b) => a - b);
			for (const id of ids) { let m = mine(id).length; while (m < quota[id] && free.length) { owner[free.shift()] = id; m++; } }
			for (const b of free) owner[b] = -1;
		}
		assignLinks();
	}
	/** per band desired (o0, o1, side) from owner + links. STICKY: a band keeps its current partner while that
	 *  link exists and the partner is under its share; only the surplus/new bands are re-dealt, so a link
	 *  change fades only the bands that really change. Side is per band and stable: twin bands use the link
	 *  order (bridges of a link bulge apart, as in the pair); shell bands keep the side they have. */
	function assignLinks() {
		const partners = {};
		for (const [a, b] of M.links) { (partners[a] ||= []).push(b); (partners[b] ||= []).push(a); }
		const partnerOf = s => (ownOf(s) === s.o0 ? s.o1 : s.o0);
		for (const cls of [TWIN_BANDS, SHELL_BANDS]) {
			const byOwner = {};
			for (const b of cls) { const k = owner[b]; if (k < 0) band[b].want = { o0: NULL_ORB, o1: NULL_ORB, side: 0 }; else (byOwner[k] ||= []).push(b); }
			for (const [kS, bs] of Object.entries(byOwner)) {
				const k = +kS, ps = (partners[k] || []).slice().sort((x, y) => x - y);
				const quota = {}; ps.forEach((p, j) => { quota[p] = Math.floor(bs.length / ps.length) + (j < bs.length % ps.length ? 1 : 0); });
				const count = {}, todo = [];
				for (const b of bs) {   // keep bands already tied to a still-linked partner under quota
					const s = band[b], cur = s.want || s, p = ownOf(cur) === k ? partnerOf(cur) : -1;
					if (p in quota && (count[p] || 0) < quota[p]) { count[p] = (count[p] || 0) + 1; s.want = { ...pick(k, p, cls === TWIN_BANDS ? null : cur.side) }; }
					else todo.push(b);
				}
				for (const b of todo) {
					const s = band[b], cur = s.want || s;
					const p = ps.find(q => (count[q] || 0) < quota[q]);
					const side = cls === TWIN_BANDS ? null : (ownOf(cur) === k ? cur.side : (b >= 60 ? 1 : 0));
					if (p !== undefined) { count[p] = (count[p] || 0) + 1; s.want = pick(k, p, side); }
					else s.want = pick(k, NULL_ORB, side ?? (ownOf(cur) === k ? cur.side : 0));
				}
			}
		}
	}
	/** (owner k, partner p, side|null) → band triple; side null = link order (k < p → side 0) */
	function pick(k, p, side) {
		if (side === null) side = p === NULL_ORB ? 0 : (k < p ? 0 : 1);
		return side === 0 ? { o0: k, o1: p, side: 0 } : { o0: p, o1: k, side: 1 };
	}
	const ownOf = s => (s.side === 0 ? s.o0 : s.o1);
	const otherOf = s => (s.side === 0 ? s.o1 : s.o0);
	const visOf = id => (id === NULL_ORB || !M.orbs[id] || M.orbs[id].dead ? 0 : M.orbs[id].vis);
	/** a band may switch without a fade when nothing it draws changes: its own orb is invisible, or only an
	 *  invisible partner changes (exact for a far partner; a near one already shifts shells, accepted) */
	// shell bands only use their partner for the near-merge upscale, so a shell band that keeps orb and side
	// switches partner silently (a small jump only if the orbs are within ~2 radii)
	const isSilent = (s, w) => visOf(ownOf(s)) < .002 ||
		(ownOf(w) === ownOf(s) && w.side === s.side && (s.shell || (visOf(otherOf(s)) < .002 && visOf(otherOf(w)) < .002)));

	/** advance band fades; a band switches silently when its own orb and side stay and both partners are invisible */
	function stepBands() {
		for (const s of band) {
			const w = s.want;
			if (w && (w.o0 !== s.o0 || w.o1 !== s.o1 || w.side !== s.side)) {
				const silent = isSilent(s, w);
				if (silent || s.vis <= 0) { s.o0 = w.o0; s.o1 = w.o1; s.side = w.side; if (!silent) s.hold = HOLD; }
				else s.vis = Math.max(0, s.vis - FADE_OUT);
			} else if (s.hold > 0) s.hold--;
			else if (s.vis < 1) s.vis = Math.min(1, s.vis + FADE_IN);
		}
	}

	/** called from update() right after the original uploads positionTarget uniforms (and before any easing) */
	M.tick = function (tu, radius, mirrorShapes, mirrorVis) {
		const shapes = new Array(SLOTS).fill(zero), vis = new Array(SLOTS).fill(0), radii = new Array(SLOTS).fill(radius);
		if (!M.active) {   // mirror: exactly the original 2-instance partition and values
			shapes[0] = mirrorShapes[0]; shapes[1] = mirrorShapes[1]; vis[0] = mirrorVis[0]; vis[1] = mirrorVis[1];
			for (let b = 0; b < BANDS; b++) {
				data.set([0, 1, b >= 60 ? 1 : 0, 1], b * 4);
				data.set([S.mergeTransition, 0, 0, 0], (BANDS + b) * 4);
			}
		} else {
			const W = window.innerWidth;
			for (const o of M.orbs) if (o && !o.dead && o.orbit) {   // orbs.K.orbit = {around, r, period (frames), phase°}
				const c = M.orbs[o.orbit.around]; if (!c || c.dead) { o.orbit = null; continue; }
				const a = (o.orbit.phase ?? 0) * Math.PI / 180 + 2 * Math.PI * (o.orbit.t = (o.orbit.t ?? 0) + 1) / (o.orbit.period || 600);
				o.x = c.x + Math.cos(a) * o.orbit.r; o.y = c.y + Math.sin(a) * o.orbit.r * (o.orbit.squash ?? 1);
			}
			stepMotion();
			for (const o of M.orbs) if (o && !o.dead) {
				shapes[o.id] = new THREE.Vector4(o.x - W / 2, o.y - o.size / 2, W, o.size);
				vis[o.id] = o.vis; radii[o.id] = o.radius = orbR(o);
			}
			for (const [a, b] of M.links) {   // per-link merge, eased like the original's mergeTransition
				const A = M.orbs[a], B = M.orbs[b], k = linkKey(a, b);
				const d = A && B ? Math.hypot(A.x - B.x, A.y - B.y) : 1e7, r = Math.min(A?.radius ?? 1e9, B?.radius ?? 1e9);
				const m = M.linkMerge.get(k) ?? 0;
				M.linkMerge.set(k, m + ((d < .7 * r ? 1 : 0) - m) * .1);
			}
			for (let b = 0; b < BANDS; b++) {
				const s = band[b];
				data.set([s.o0, s.o1, s.side, s.vis], b * 4);
				const merge = s.o0 !== NULL_ORB && s.o1 !== NULL_ORB ? (M.linkMerge.get(linkKey(s.o0, s.o1)) ?? 0) : 0;
				data.set([merge, 0, 0, 0], (BANDS + b) * 4);
			}
			stepBands();
			// orb visibility easing (original rates: in .01, out .1 per frame)
			let changed = false;
			for (const o of M.orbs) if (o && !o.dead) {
				o.vis += (o.visTarget - o.vis) * (o.visTarget > o.vis ? .01 : .1);
				if (o.removing && o.vis < .002) { o.dead = true; o.vis = 0; changed = true; }
			}
			if (changed) { M.links = M.links.filter(([a, b]) => !M.orbs[a].dead && !M.orbs[b].dead); allocate(); }
		}
		bandTex.needsUpdate = true;
		// read-only snapshot for other layers (e.g. space/ bubbles): centres + radius in CSS px of the canvas
		S.orbs = M.active
			? M.orbs.filter(o => o && !o.dead).map(o => ({ id: o.id, x: o.x, y: o.y, r: o.radius ?? orbR(o), vis: o.vis }))
			: [0, 1].map(k => { const w = mirrorShapes[k]; return w && w.z > 0 ? { id: k, x: w.x + .5 * w.z, y: w.y + .5 * w.w, r: radius, vis: mirrorVis[k] } : null; }).filter(Boolean);
		tu.instanceShape = { value: shapes }; tu.instanceVis = { value: vis }; tu.orbRadius = { value: radii };
		tu.bandTex = { value: bandTex }; tu.colorMode = { value: M.active ? 1 : 0 };
		// per-orb DNA arrays (dnaMode stays 0 = the iteration's literals until an orbs.K.core*/shellMotion path is set)
		const d = dnaDefaults(), cm = [], sm = [], ct = [], cs = [];
		for (let k = 0; k < SLOTS; k++) {
			const o = M.active && M.orbs[k] && !M.orbs[k].dead ? M.orbs[k] : null;
			cm.push(o?.coreMotion ?? d.coreMotion); sm.push(o?.shellMotion ?? d.shellMotion); ct.push(o?.coreType ?? d.coreType); cs.push(o?.coreScale ?? d.coreScale);
		}
		// per-orb speed → clock phase, integrated on the CPU (continuous at every speed change; 0 freezes the orb's motion)
		const tNow = S.time ?? 0, dtS = M.lastT === undefined ? 0 : Math.max(0, Math.min(.25, tNow - M.lastT)); M.lastT = tNow;
		const ph = M.phase || (M.phase = new Array(SLOTS).fill(0));
		for (let k = 0; k < SLOTS; k++) { const o = M.active && M.orbs[k] && !M.orbs[k].dead ? M.orbs[k] : null; const sp = o?.speed ?? 1; if (sp !== 1) ph[k] += (sp - 1) * dtS; else if (!o) ph[k] = 0; }
		tu.orbTimePhase = { value: ph };
		tu.orbCoreMotion = { value: cm }; tu.orbShellMotion = { value: sm }; tu.orbCoreType = { value: ct }; tu.orbCoreScale = { value: cs };
	};
	/** the page iteration's own values (what the baked literals hold) */
	function dnaDefaults() {
		const f = S.features || {};
		return { coreMotion: f.motionType0 ?? 1, shellMotion: f.motionType1 ?? 1, coreType: f.babyTwinType ?? 0, coreScale: f.babyTwinScale ?? .4 };
	}
	M.dna = false;
	/** free-orb motion, per frame on the CPU (positions only; the sim follows through instanceShape).
	 *  drift (orbs.K.drift, 0..1): the orb wanders by itself — a slow, smooth heading from incommensurate sines (its own
	 *  phases, so no two orbs move alike), up to ~1.2 px/frame at 1, kept inside the canvas by a soft wall. 0 = stays put.
	 *  An orb that is orbiting, or was placed by orbs.K.pos/x/y in the last 3 frames (a drag in progress), is left alone. */
	M.motionFrame = 0;
	function stepMotion() {
		const f = ++M.motionFrame, W = window.innerWidth, H = window.innerHeight;
		for (const o of M.orbs) {
			if (!o || o.dead || o.orbit) continue;
			if (f - (o.heldAt ?? -99) < 3) { if (o.hv) o.hv.x = o.hv.y = 0; continue; }   // being dragged: no wander, no spring
			const d = o.drift ?? 0;
			if (d > 0) {
				const ph = o.id * 2.399 + 0.7, t = f / 60;
				const a = Math.sin(t * .11 + ph) * 2.1 + Math.sin(t * .037 + ph * 3.1) * 3.3 + Math.sin(t * .23 + ph * .5) * .6;
				const v = 1.2 * d, m = Math.min(W, H) * .08;
				let vx = Math.cos(a) * v, vy = Math.sin(a) * v;
				if (o.x < m) vx += (m - o.x) * .02; else if (o.x > W - m) vx -= (o.x - (W - m)) * .02;
				if (o.y < m) vy += (m - o.y) * .02; else if (o.y > H - m) vy -= (o.y - (H - m)) * .02;
				o.x += vx; o.y += vy;
			}
			// tied (orbs.K.home set): spring back toward the home point once released — critically damped, ~1 s to settle.
			// free (home null): stays where it is dropped. With drift as well, the orb wanders around its home on the spring.
			if (o.home) {
				const k = .012 * (o.homeStrength ?? 1), c = 2 * Math.sqrt(k);
				o.hv = o.hv || { x: 0, y: 0 };
				o.hv.x = o.hv.x * (1 - c) + (o.home.x - o.x) * k; o.hv.y = o.hv.y * (1 - c) + (o.home.y - o.y) * k;
				o.x += o.hv.x; o.y += o.hv.y;
			}
		}
	}
	/** first per-orb DNA use: compile the DNA stage into positionTarget once (sim state is kept) */
	M.dnaOn = function () { if (M.dna) return; M.dna = true; if (M.requestRecompile) M.requestRecompile(); };

	/** compositor uniforms (numOrbs 0 in mirror mode → original palette path) */
	M.comp = function (cu) {
		const scr = Array.from({ length: SLOTS }, () => new THREE.Vector4(-1e6, -1e6, 1, 0));
		const pal = Array.from({ length: SLOTS * 3 }, () => new THREE.Color());
		let n = 0;
		if (M.active) for (const o of M.orbs) if (o && !o.dead) {
			const sc = S.canvasScale, pr = S.pixelRatio;
			scr[o.id] = new THREE.Vector4(o.x * sc * pr, (S.canvasH - o.y * sc) * pr, (o.radius ?? 200) * sc * pr, o.vis);
			o.palette.forEach((c, j) => pal[o.id * 3 + j].copy(c));
			n = Math.max(n, o.id + 1);
		}
		cu.numOrbs = { value: n }; cu.orbScreen = { value: scr }; cu.orbPal = { value: pal };
	};

	// ---------------- API-facing operations ----------------
	M.enable = function (inst0, own) {
		if (M.active) return;
		M.active = true;
		S.windowingDisabled = true;
		const o = { id: 0, x: window.innerWidth / 2, y: window.innerHeight / 2, size: window.innerHeight, vis: inst0.visibility, visTarget: 1, palette: S.ownColors.map(c => c.clone()) };
		M.orbs[0] = o;
		// mirror → orbs: bands 0–59 already show orb 0; bands 60–119 (instance 1) are invisible in a lone window
		allocate();
		// bands that render nothing (instance 1 is absent in a lone window) take their new owner at once
		for (const s of band) if (s.want && isSilent(s, s.want)) { s.o0 = s.want.o0; s.o1 = s.want.o1; s.side = s.want.side; }
		// global radius for acc / points / line web = the largest orb
		S.overrides.radius = () => Math.max(...alive().map(o => orbR(o)));
	};
	M.add = function (opts = {}) {
		const id = M.orbs.findIndex((o, k) => k < MAX_ORBS && (!o || o.dead));
		const slot = id >= 0 ? id : M.orbs.length;
		if (slot >= MAX_ORBS) throw new Error('max ' + MAX_ORBS + ' orbs');
		const base = S.ownColors, swapped = [base[0], base[2], base[1]];
		const palette = (opts.palette ? M.paletteFrom(opts.palette) : (slot % 2 ? swapped : base)).map(c => new THREE.Color(c));
		M.orbs[slot] = { id: slot, x: opts.x ?? window.innerWidth / 2, y: opts.y ?? window.innerHeight / 2, size: opts.size ?? window.innerHeight,
			vis: 0, visTarget: opts.vis ?? 1, palette, weight: opts.weight, r: opts.radius };
		for (const k of DNA_KEYS) if (opts[k] !== undefined) { M.orbs[slot][k] = Number(opts[k]); M.dnaOn(); }
		allocate();
		if (opts.iter !== undefined && opts.iter !== null) applyIter(M.orbs[slot], opts.iter, {}, !opts.palette);
		return slot;
	};
	M.remove = function (id) {
		const o = M.orbs[id];
		if (!o || o.dead) throw new Error('no orb ' + id);
		o.removing = true; o.visTarget = 0;
		allocate();   // its bands go to the others once it is dead; until then quotas exclude it
	};
	M.setLinks = function (links) {
		M.links = links.map(([a, b]) => [a | 0, b | 0]).filter(([a, b]) => a !== b && M.orbs[a] && M.orbs[b] && !M.orbs[a].dead && !M.orbs[b].dead);
		assignLinks();
	};
	M.list = () => M.orbs.filter(o => o && !o.dead).map(o => ({ id: o.id, x: o.x, y: o.y, size: o.size, vis: +o.vis.toFixed(3), removing: !!o.removing,
		palette: o.palette.map(c => '#' + c.getHexString()), iter: o.iter ?? null, bands: owner.filter(k => k === o.id).length }));
	M.paletteFrom = function (v) {   // iteration number | [c1, c2] | [bg, c1, c2]
		if (typeof v === 'number') return S.palettesFor(v)[0].map(h => new THREE.Color(h));
		const cs = v.map(c => new THREE.Color(c));
		return cs.length === 2 ? [S.ownColors[0].clone(), cs[0], cs[1]] : cs;
	};

	// ---------------- LHG paths (hooked into api.js set/current/list by three one-line anchors) ----------------
	// orbs.add {x,y,size,palette,vis} · orbs.remove id · links [[a,b]] · orbs.K.(x|y|size|vis|pos|palette|palette.bg|c1|c2|orbit)
	// Tweens of orb paths are stepped here (once per update(), before the uniforms are built), in frames.
	const SLOT = { bg: 0, c1: 1, c2: 2 };
	const EASE = { linear: t => t, inOutCubic: t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
		outCubic: t => 1 - Math.pow(1 - t, 3), inOutSine: t => -(Math.cos(Math.PI * t) - 1) / 2 };
	const tweens = new Map();   // path → {from, to, dur, k, ease, color}
	const on = () => { if (!M.active) M.enable(S.inst[0]); return M; };
	const orbOf = id => { const o = M.orbs[id]; if (!o || o.dead) throw new Error('no orb ' + id); return o; };
	const parse = p => p.match(/^orbs\.(\d+)\.(x|y|size|vis|pos|palette|orbit|weight|radius|iter|speed|drift|home|homeStrength|coreMotion|shellMotion|coreType|coreScale)(?:\.(bg|c1|c2))?$/);
	/** orbs.K.iter = N: this orb takes edition N (1..256, same numbering as ?iter) — its palette and its per-orb DNA
	 *  (shell motion, core motion, core shape, core size) from edition N's feature draw; all live, no reload.
	 *  The particles are ONE shared sim, so edition literals that are not per-orb (noise offsets, RD path, line web,
	 *  shell noise) stay the page's. null = back to the page's own DNA (palette kept). {duration} glides palette + core size. */
	function applyIter(o, v, opts = {}, withPalette = true) {
		if (v === null) { o.iter = undefined; for (const k of DNA_KEYS) delete o[k]; M.dnaOn(); return null; }
		const n = ((Math.round(Number(v)) - 1) % 256 + 256) % 256 + 1;
		if (!Number.isFinite(n)) throw new Error('orbs.K.iter: number 1..256');
		const { features: F } = featuresForIteration(n);
		o.iter = n;
		o.coreMotion = F.motionType0; o.shellMotion = F.motionType1; o.coreType = F.babyTwinType; M.dnaOn();
		const dur = Math.max(0, Math.round(opts.duration ?? opts.dur ?? 0));
		if (dur > 0) {
			set(`orbs.${o.id}.coreScale`, F.babyTwinScale, opts);
			if (withPalette) set(`orbs.${o.id}.palette`, n, opts);
		} else {
			o.coreScale = F.babyTwinScale;
			if (withPalette) M.paletteFrom(n).forEach((c, j) => o.palette[j].copy(c));
		}
		return n;
	}
	function applyNow(path, v) {
		if (path === 'orbs.add') return on().add(v && typeof v === 'object' ? v : {});
		if (path === 'orbs.remove') { on().remove(Number(v)); return v; }
		if (path === 'links') { on().setLinks(v || []); return M.links; }
		const m = parse(path); on(); const o = orbOf(+m[1]), key = m[2];
		if (m[3]) { o.palette[SLOT[m[3]]].set(v); return '#' + o.palette[SLOT[m[3]]].getHexString(); }
		if (key === 'palette') { M.paletteFrom(v).forEach((c, j) => o.palette[j].copy(c)); return o.palette.map(c => '#' + c.getHexString()); }
		if (key === 'pos') { o.x = Number(v[0]); o.y = Number(v[1]); o.heldAt = M.motionFrame; return [o.x, o.y]; }
		if (key === 'x' || key === 'y') { o[key] = Number(v); o.heldAt = M.motionFrame; return v; }
		if (key === 'home') {   // [x, y] | 'here' (tie to where it is now) | null (free: stays where dropped)
			if (v === null || v === false) { o.home = null; return null; }
			o.home = v === 'here' || v === true ? { x: o.x, y: o.y } : { x: Number(v[0] ?? v.x), y: Number(v[1] ?? v.y) };
			return [o.home.x, o.home.y];
		}
		if (key === 'homeStrength') { o.homeStrength = v === null ? undefined : Math.max(.05, Math.min(4, Number(v))); return v; }
		if (key === 'drift') { if (v === null) { delete o.drift; return null; } o.drift = Math.max(0, Math.min(1, Number(v))); return o.drift; }
		if (key === 'vis') { o.visTarget = Number(v); return v; }
		if (key === 'orbit') { o.orbit = v ? { ...v, t: 0 } : null; return v; }
		if (key === 'radius') { o.r = v === null ? undefined : Math.max(10, Number(v)); return v; }
		if (key === 'iter') return applyIter(o, v);
		if (key === 'speed') { if (v === null) { delete o.speed; return null; } o.speed = Math.max(0, Math.min(3, Number(v))); M.dnaOn(); return o.speed; }
		if (key === 'weight') { o.weight = v === null ? undefined : Math.max(.01, Number(v)); allocate(); return v; }
		if (DNA_KEYS.includes(key)) {   // first use switches the shader to per-orb DNA (dnaMode 1); null = back to the iteration's value
			if (v === null) delete o[key]; else o[key] = key === 'coreScale' ? Number(v) : Math.round(Number(v));
			M.dnaOn(); return v;
		}
		o[key] = Number(v); return v;
	}
	function get(path) {
		if (path === 'links') return M.links.map(l => l.slice());
		if (path === 'orbs.count') return M.active ? M.list().length : 2;
		const m = parse(path); if (!m) return undefined;
		if (!M.active) return undefined;
		const o = M.orbs[+m[1]]; if (!o || o.dead) return undefined;
		if (m[3]) return '#' + o.palette[SLOT[m[3]]].getHexString();
		if (m[2] === 'palette') return o.palette.map(c => '#' + c.getHexString());
		if (m[2] === 'pos') return [o.x, o.y];
		if (m[2] === 'orbit') return o.orbit ?? null;
		if (m[2] === 'weight') return o.weight ?? 1;
		if (m[2] === 'iter') return o.iter ?? null;
		if (m[2] === 'speed') return o.speed ?? 1;
		if (m[2] === 'drift') return o.drift ?? 0;
		if (m[2] === 'home') return o.home ? [o.home.x, o.home.y] : null;
		if (m[2] === 'homeStrength') return o.homeStrength ?? 1;
		if (m[2] === 'radius') return orbR(o);
		if (DNA_KEYS.includes(m[2])) return o[m[2]] ?? dnaDefaults()[m[2]];
		return m[2] === 'vis' ? o.visTarget : o[m[2]];
	}
	/** returns a result object if the path is ours, else null (api.js continues with its own paths) */
	function set(path, value, opts = {}) {
		if (!/^orbs\.|^links$/.test(path)) return null;
		try {
			const dur = Math.max(0, Math.round(opts.duration ?? opts.dur ?? 0)), ease = EASE[opts.easing || opts.ease] || EASE.inOutCubic;
			const m = parse(path);
			if (m && m[2] === 'iter') { on(); tweens.delete(path); return { ok: true, path, value: applyIter(orbOf(+m[1]), value, opts), kind: 'uniform', tween: dur || undefined }; }
			if (dur > 0 && m && (m[2] === 'pos' || m[2] === 'palette') && !m[3]) {   // compound → parts
				if (m[2] === 'pos') { set(`orbs.${m[1]}.x`, value[0], opts); set(`orbs.${m[1]}.y`, value[1], opts); }
				else { on(); M.paletteFrom(value).forEach((c, j) => set(`orbs.${m[1]}.palette.${['bg', 'c1', 'c2'][j]}`, '#' + c.getHexString(), opts)); }
				return { ok: true, path, value, kind: 'uniform', tween: dur };
			}
			if (dur > 0 && m && m[2] === 'speed') { on(); M.dnaOn(); const o = orbOf(+m[1]); tweens.set(path, { from: o.speed ?? 1, to: Math.max(0, Math.min(3, Number(value))), dur, k: 0, ease }); return { ok: true, path, value, kind: 'uniform', tween: dur }; }
			if (dur > 0 && m && m[2] === 'drift') { on(); const o = orbOf(+m[1]); tweens.set(path, { from: o.drift ?? 0, to: Math.max(0, Math.min(1, Number(value))), dur, k: 0, ease }); return { ok: true, path, value, kind: 'uniform', tween: dur }; }
			if (dur > 0 && m && (['x', 'y', 'size', 'vis', 'radius', 'coreScale'].includes(m[2]) || m[3])) {
				if (m[2] === 'coreScale') { on(); M.dnaOn(); const o = orbOf(+m[1]); tweens.set(path, { from: Number(o.coreScale ?? dnaDefaults().coreScale), to: Number(value), dur, k: 0, ease }); return { ok: true, path, value, kind: 'uniform', tween: dur }; }
				on(); const o = orbOf(+m[1]);
				if (m[3]) { const a = o.palette[SLOT[m[3]]].clone(); tweens.set(path, { color: true, from: a, to: new THREE.Color(value), dur, k: 0, ease }); }
				else tweens.set(path, { from: Number(m[2] === 'vis' ? o.visTarget : m[2] === 'radius' ? orbR(o) : o[m[2]]), to: Number(value), dur, k: 0, ease });
				return { ok: true, path, value, kind: 'uniform', tween: dur };
			}
			tweens.delete(path);
			return { ok: true, path, value: applyNow(path, value), kind: 'uniform' };
		} catch (e) { return { ok: false, error: String(e && e.message || e) }; }
	}
	function stepTweens() {
		for (const [p, tw] of [...tweens]) {
			tw.k++; const t = Math.min(1, tw.k / tw.dur), e = tw.ease(t);
			try { applyNow(p, tw.color ? tw.from.clone().lerp(tw.to, e) : tw.from + (tw.to - tw.from) * e); } catch (err) { tweens.delete(p); continue; }
			if (t >= 1) tweens.delete(p);
		}
	}
	function list(U) {
		U('orbs.add', null, { note: 'value {x, y, size, palette, vis, iter} → new orb id; fades in (N-orb mode)' });
		U('orbs.remove', null, { note: 'value = orb id; fades out, its particles go to the others' });
		U('links', get('links'), { note: '[[a,b],…] orb pairs that tether (bridges + core twins)' });
		if (M.active) for (const o of M.list()) for (const k of ['x', 'y', 'size', 'vis', 'palette', 'iter', 'speed', 'drift', 'home', ...DNA_KEYS]) U(`orbs.${o.id}.${k}`, get(`orbs.${o.id}.${k}`), k === 'home' ? { note: "tied: [x,y] or 'here' — springs back there after a drag; null = free (stays where dropped). orbs.K.homeStrength 0.05..4" } : k === 'drift' ? { note: 'free radical: wanders by itself, 0..1 (0 = stays put); {duration} glides' } : k === 'speed' ? { note: 'motion speed × of this orb, 0..3 (0 = frozen motion); {duration} glides' } : k === 'iter' ? { note: 'edition 1..256 (as ?iter): palette + shell/core motion, core shape/size; {duration} glides; null = page DNA' } : {});
	}
	M.api = { set, get, list, stepTweens,
		helpers: { add: (o = {}) => window.LHG.set('orbs.add', o), remove: id => window.LHG.set('orbs.remove', id),
			list: () => (M.active ? M.list() : []), links: l => (l === undefined ? window.LHG.get('links') : window.LHG.set('links', l)) } };
	const tick0 = M.tick;
	M.tick = function (...a) { if (tweens.size) stepTweens(); return tick0.apply(this, a); };

	// ?orbs=<scene> — a starting scene for live pages (absent = untouched original). Applied once LHG is up.
	const SCENES = {
		one: () => [],
		three: (W, H, s) => [['orbs.0.pos', [W * .3, H * .34]], ['orbs.0.size', s],
			['orbs.add', { x: W * .7, y: H * .34, size: s, palette: ['#3c64ff', '#e8f0ff'] }],
			['orbs.add', { x: W * .5, y: H * .74, size: s, palette: ['#ff2a55', '#ffd8b0'] }],
			['links', [[0, 1], [1, 2], [2, 0]]]],
		six: (W, H, s) => [['orbs.0.pos', [W * .45, H * .5]], ['orbs.0.size', s],
			...[['#3c64ff', '#e8f0ff'], ['#ff2a55', '#ffd8b0'], ['#21d07a', '#e0ffe8'], ['#b04cff', '#f0e0ff'], ['#ffd21f', '#fff6d0']].map((pal, k) => {
				const a = (k + 1) / 6 * 2 * Math.PI; return ['orbs.add', { x: W * .5 + Math.cos(a) * W * .33, y: H * .5 + Math.sin(a) * H * .36, size: s * .7, palette: pal }];
			}),
			['links', [[0, 1], [0, 3], [1, 2], [3, 4]]]],
		// one dominant orb + 6 small satellites ("more small orbs"). Sizes are virtual window heights: orb radius =
		// sphereRadiusFor(size) (clamped 100–500 px), so the satellites use the minimum-radius size and the big one ≈3.5×.
		// Ring radius clears big radius + satellite shell (outer layer ≈1.5 r); weights by area so the big orb keeps density.
		swarm: (W, H) => {
			// one dominant orb + 6 small satellites (28 % of its radius) on an ellipse that clears the big orb's outer layer
			// (≈1.3 R0) + a satellite's shell (≈1.5 r); checked: no two satellites overlap, all inside the canvas (1280×800).
			// The whole ring turns together (same period, phase = its angle), so the spacing never closes up.
			const R0 = Math.round(Math.min(W, H) * .22), r = Math.round(R0 * .28), n = 6;
			const ry = Math.min(1.3 * R0 + 1.5 * r + 10, H / 2 - r * 1.3), rx = Math.min(W / 2 - r * 1.6, ry * 1.8);
			const pals = [['#3c64ff', '#e8f0ff'], ['#ff2a55', '#ffd8b0'], ['#21d07a', '#e0ffe8'], ['#b04cff', '#f0e0ff'], ['#ffd21f', '#fff6d0'], ['#20c8e0', '#e0fbff']];
			const out = [['orbs.0.pos', [W * .5, H * .5]], ['orbs.0.radius', R0], ['orbs.0.weight', 6]];
			pals.forEach((pal, k) => { const deg = k / n * 360 - 90, a = deg * Math.PI / 180;
				out.push(['orbs.add', { x: W * .5 + Math.cos(a) * rx, y: H * .5 + Math.sin(a) * ry, radius: r, palette: pal, weight: 1, coreScale: .55 }]);
				out.push([`orbs.${k + 1}.orbit`, { around: 0, r: rx, period: 3600, phase: deg, squash: ry / rx }]); });
			out.push(['links', pals.map((_, k) => [0, k + 1])]);
			return out;
		},
		// orbs of different KINDS: walker shell + cube core · noise-orbit shell + icosa core · polar-drift shell + octa core
		kinds: (W, H, s) => [['orbs.0.pos', [W * .27, H * .36]], ['orbs.0.size', s],
			['orbs.0.shellMotion', 2], ['orbs.0.coreMotion', 1], ['orbs.0.coreType', 2], ['orbs.0.coreScale', .45],
			['orbs.add', { x: W * .73, y: H * .36, size: s, palette: ['#3c64ff', '#e8f0ff'], shellMotion: 0, coreMotion: 0, coreType: 1, coreScale: .4 }],
			['orbs.add', { x: W * .5, y: H * .76, size: s, palette: ['#ff2a55', '#ffd8b0'], shellMotion: 1, coreMotion: 2, coreType: 3, coreScale: .5 }],
			['links', [[0, 1], [1, 2], [2, 0]]]],
	};
	const scene = new URLSearchParams(location.search).get('orbs');
	if (scene && SCENES[scene]) {
		const iv = setInterval(() => {
			if (!window.LHG || !window.LHG.ready) return;
			clearInterval(iv);
			const W = window.innerWidth, H = window.innerHeight, s = Math.round(Math.min(560, H * .7));
			if (scene === 'one') { on(); return; }
			for (const [p, v] of SCENES[scene](W, H, s)) { const r = window.LHG.set(p, v); if (!r.ok) console.warn('orbs scene', p, r.error); }
		}, 50);
	}
	return M;
}
