// Mood presets and per-layer options for the studio sheet. DATA + two pure helpers, no side effects, no DOM.
// Every path is an existing LHG path (handport/api.js). Values are DRAFT (from the code); the measured status of each mood
// is in MOODS_STATUS and in notes/MOODS.md. Reference scene: iteration 250, one orb (shell = RD walkers + outer halo).
//
// HOW THEY COMBINE (compose()):
//   1. Layer options (LAYERS) are ABSOLUTE: each chosen option sets its paths (replacing the page's own value).
//   2. Moods are RELATIVE to that result, every pressed mood at once:
//        mul   → factors multiply            (Joy ×1.35 time + Storm ×1.9 time = ×2.565)
//        add   → offsets add                 (Wild +0.6 spin + Storm +0.5 spin = +1.1 → clamped to 1)
//        blend → colours mix in OKLab: base + Σ wᵢ·(targetᵢ − base), Σw capped at BLEND_MAX 0.9 (weights scaled down proportionally)
//        set   → not used by moods (only layer options set; the one exclusive choice, Character, is last-press-wins)
//   3. The result is clamped to SAFE[path] (inside LHG.limits and the panel ranges).
//   Each mood alone moves a path at most 60% of the way from neutral to its SAFE edge (log scale for mul), so any two moods
//   stay inside SAFE, or touch its edge, and never leave it. Opposite moods partly cancel on a shared path (e.g. Wild +spinZ,
//   Storm −spinZ); that is by design.
//   4. Before applying, drop every path for which LHG.applicable(path).active is false (e.g. core/bridge paths on one orb;
//      web paths without pair.sameOwner). `pair` deltas only act with the partner on this canvas.
//
// Neutral = the value LHG.get(path) returned before the first mood/option press (the page's own value).

export const SAFE = {
	'time.speed': [0.1, 3], 'radius.scale': [0.75, 1.15], grain: [0.2, 1.4],
	'layer.shell.alpha': [0.4, 2], 'layer.outer.alpha': [0.4, 2.4], 'layer.core.alpha': [0.4, 2], 'layer.web.alpha': [0.3, 2.5],
	'layer.shell.radius': [0.8, 1.2], 'layer.outer.radius': [0.8, 1.4], 'layer.web.radius': [0.85, 1.2],
	'layer.shell.speed': [0, 4], 'layer.outer.speed': [0, 4], 'layer.core.speed': [0, 4], 'layer.web.speed': [0, 4], 'walk.speed': [0, 4],
	'layer.shell.spin': [-0.6, 0.8], 'layer.outer.spin': [-0.8, 1], 'layer.core.spin': [-0.6, 0.8],
	'layer.outer.spinZ': [-1, 1], 'layer.shell.spinZ': [-1, 1], 'layer.core.spinZ': [-1, 1],
	'core.scaleMul': [0.5, 1.8], 'bridge.alpha': [0.3, 3], 'bridge.width': [0.5, 2], 'bridge.flow': [-1, 1],
};
export const MOOD_SHARE_MAX = 0.6;
export const BLEND_MAX = 0.9;   // a mood owns its hue (weight 0.85); pressed together, weights scale so Σw ≤ 0.9

const d = (path, op, value) => ({ path, op, value });
// single-orb deltas act on iteration 250 alone; pair deltas need the partner on this canvas
// v3 (design pass): every mood owns a HUE (well apart on the colour wheel, so it reads at a glance, like Dream did) and a MOTION
// signature (pace + which way the halo turns). Native 250 colour = amber #e57c17 on #1d1d1c.
//   Calm teal · slow, halo eases back      Joy lemon-sun · quick, halo spins forward, bright
//   Tender rose · slow, closer, soft halo  Tense crimson · tight radii, fast, grainy
//   Wild lime · walkers + halo race, halo wheels forward   Dream violet · slowest, slow wheel, glowing halo
//   Focus ice-white · halo almost gone, crisp shell        Storm steel-blue · fastest, halo wheels BACKWARD, grain
export const MOODS = {
	calm: { label: 'Calm', deltas: [d('time.speed', 'mul', 0.55), d('layer.outer.alpha', 'mul', 0.8), d('layer.shell.spin', 'add', -0.2), d('layer.outer.spin', 'add', -0.2),
		d('grain', 'add', -0.3), d('palette.own.c1', 'blend', ['#46c8b4', 0.85]), d('palette.own.bg', 'blend', ['#0e1c1c', 0.5])],
		pair: [d('bridge.alpha', 'mul', 0.8), d('layer.core.spin', 'add', -0.2)] },
	joy: { label: 'Joy', deltas: [d('time.speed', 'mul', 1.4), d('layer.outer.alpha', 'mul', 1.65), d('layer.outer.radius', 'mul', 1.04), d('layer.shell.alpha', 'mul', 1.2),
		d('layer.outer.spin', 'add', 0.5), d('grain', 'add', -0.2), d('palette.own.c1', 'blend', ['#ffe83a', 0.85]), d('palette.own.bg', 'blend', ['#30240c', 0.6])],
		pair: [d('core.scaleMul', 'mul', 1.2), d('bridge.alpha', 'mul', 1.6), d('bridge.flow', 'add', 0.5)] },
	tender: { label: 'Tender', deltas: [d('radius.scale', 'mul', 0.93), d('time.speed', 'mul', 0.7), d('layer.shell.alpha', 'mul', 0.8), d('layer.outer.alpha', 'mul', 1.25),
		d('layer.outer.radius', 'mul', 1.08), d('grain', 'add', -0.3), d('palette.own.c1', 'blend', ['#ff7ae0', 0.85]), d('palette.own.bg', 'blend', ['#211419', 0.5])],
		pair: [d('bridge.width', 'mul', 1.4), d('bridge.alpha', 'mul', 1.4), d('core.scaleMul', 'mul', 1.15)] },
	tense: { label: 'Tense', deltas: [d('layer.shell.radius', 'mul', 0.9), d('layer.outer.radius', 'mul', 0.88), d('layer.shell.alpha', 'mul', 1.3), d('layer.outer.alpha', 'mul', 0.7),
		d('time.speed', 'mul', 1.35), d('grain', 'add', 0.3), d('palette.own.c1', 'blend', ['#e0182c', 0.85]), d('palette.own.bg', 'blend', ['#1c0b0c', 0.5])],
		pair: [d('core.scaleMul', 'mul', 0.75), d('bridge.width', 'mul', 0.7)] },
	wild: { label: 'Wild', deltas: [d('walk.speed', 'mul', 2.2), d('layer.outer.speed', 'mul', 2.2), d('layer.outer.spin', 'add', 0.6), d('layer.outer.spinZ', 'add', 0.6),
		d('layer.outer.radius', 'mul', 1.15), d('time.speed', 'mul', 1.5), d('palette.own.c1', 'blend', ['#6cf25a', 0.85]), d('palette.own.bg', 'blend', ['#121a0c', 0.5])],
		pair: [d('layer.core.spin', 'add', 0.45), d('bridge.flow', 'add', 0.6), d('layer.web.speed', 'mul', 2.2)] },
	dream: { label: 'Dream', deltas: [d('time.speed', 'mul', 0.45), d('layer.outer.alpha', 'mul', 1.65), d('layer.outer.radius', 'mul', 1.2), d('layer.shell.alpha', 'mul', 0.65),
		d('layer.outer.spinZ', 'add', 0.25), d('grain', 'add', 0.3), d('palette.own.c1', 'blend', ['#a98bff', 0.85]), d('palette.own.bg', 'blend', ['#17142a', 0.5])],
		pair: [d('bridge.alpha', 'mul', 1.5), d('layer.core.alpha', 'mul', 0.8)] },
	focus: { label: 'Focus', deltas: [d('layer.outer.alpha', 'mul', 0.6), d('layer.outer.radius', 'mul', 0.88), d('layer.shell.alpha', 'mul', 1.25), d('grain', 'add', -0.35),
		d('time.speed', 'mul', 0.85), d('palette.own.c1', 'blend', ['#e4f2ff', 0.85]), d('palette.own.bg', 'blend', ['#0e1014', 0.5])],
		pair: [d('bridge.alpha', 'mul', 0.6), d('layer.core.alpha', 'mul', 1.3)] },
	storm: { label: 'Storm', deltas: [d('time.speed', 'mul', 1.9), d('walk.speed', 'mul', 1.8), d('layer.outer.spinZ', 'add', -0.6), d('layer.outer.spin', 'add', 0.5),
		d('layer.outer.alpha', 'mul', 1.25), d('layer.shell.radius', 'mul', 0.96), d('grain', 'add', 0.35), d('palette.own.c1', 'blend', ['#5aa2ff', 0.85]), d('palette.own.bg', 'blend', ['#0a0e18', 0.6])],
		pair: [d('bridge.flow', 'add', -0.6), d('layer.core.spin', 'add', 0.45), d('bridge.width', 'mul', 1.3)] },
};
// 'draft' until measured on the GPU; then 'pass' (above the distinctness floor, nothing leaves the frame or blows out) or 'redesign'
export const MOODS_STATUS = Object.fromEntries(Object.keys(MOODS).map((k) => [k, 'draft']));

// Per-layer options. Every option is a set of ABSOLUTE values. `needs`: what must be on for the layer to show at all.
// Base spin on iteration 250 = 1.5·rotationSpeedY = 0.408 rad/s, so spin −0.408 cancels it (the layer stands still).
const STILL_SPIN = -0.408;
export const LAYERS = {
	whole: { label: 'Whole', needs: null, options: {
		pace: { still: { 'time.speed': 0.15 }, slow: { 'time.speed': 0.5 }, flow: { 'time.speed': 1 }, rush: { 'time.speed': 2.2 } },
		character: {   // exclusive. Whole = which kind of shell motion the sphere has (iteration 250 native: RD walkers)
			walkers: { 'motion.type1': 2 },
			orbit: { 'motion.type1': 0 },     // noise orbit on 250 via recompile (particles spring to it); or iteration.morph 74 (same palette, noise-orbit shell)
			drift: { 'motion.type1': 1 },     // polar drift (contour)
		},
		size: { s: { 'radius.scale': 0.85 }, m: { 'radius.scale': 1 }, l: { 'radius.scale': 1.12 } },
		glow: { soft: { grain: 0.5, 'layer.shell.alpha': 0.85, 'layer.outer.alpha': 0.85 }, bright: { grain: 0.8, 'layer.shell.alpha': 1.3, 'layer.outer.alpha': 1.4 } },
	} },
	shell: { label: 'Shell', needs: null, options: {
		pace: {
			still: { 'walk.speed': 0, 'layer.shell.speed': 0, 'layer.outer.speed': 0, 'layer.shell.spin': STILL_SPIN, 'layer.outer.spin': STILL_SPIN },
			slow: { 'walk.speed': 0.4, 'layer.shell.speed': 0.4, 'layer.outer.speed': 0.4, 'layer.shell.spin': -0.2, 'layer.outer.spin': -0.2 },
			flow: { 'walk.speed': 1, 'layer.shell.speed': 1, 'layer.outer.speed': 1, 'layer.shell.spin': 0, 'layer.outer.spin': 0 },
			rush: { 'walk.speed': 3, 'layer.shell.speed': 3, 'layer.outer.speed': 3, 'layer.shell.spin': 0.6, 'layer.outer.spin': 0.6 },
		},
		character: {   // exclusive; valid on 250 without a type change
			curtains: { 'layer.outer.spinZ': 0, 'layer.shell.spinZ': 0 },          // native: walker curtains, halo turns with the sphere
			wheel: { 'layer.outer.spinZ': 0.6, 'layer.shell.spinZ': 0 },          // halo ring turns in the screen plane
			counter: { 'layer.outer.spinZ': 0.6, 'layer.shell.spinZ': -0.4 },     // halo and shell turn against each other
		},
		size: { s: { 'layer.shell.radius': 0.9, 'layer.outer.radius': 0.9 }, m: { 'layer.shell.radius': 1, 'layer.outer.radius': 1 }, l: { 'layer.shell.radius': 1.12, 'layer.outer.radius': 1.2 } },
		glow: { soft: { 'layer.shell.alpha': 0.75, 'layer.outer.alpha': 0.8 }, bright: { 'layer.shell.alpha': 1.4, 'layer.outer.alpha': 1.6 } },
	} },
	core: { label: 'Core', needs: 'pair', options: {   // the core twins (+ tether) are only drawn with the partner on this canvas
		pace: { still: { 'layer.core.speed': 0, 'layer.core.spin': STILL_SPIN }, slow: { 'layer.core.speed': 0.4, 'layer.core.spin': -0.2 },
			flow: { 'layer.core.speed': 1, 'layer.core.spin': 0 }, rush: { 'layer.core.speed': 3, 'layer.core.spin': 0.6 } },
		character: {   // exclusive: the core's shape (recompile; particles spring to it). 250 native: sphere
			sphere: { 'core.type': 0 }, icosa: { 'core.type': 1 }, cube: { 'core.type': 2 }, octa: { 'core.type': 3 },
		},
		size: { s: { 'core.scaleMul': 0.7 }, m: { 'core.scaleMul': 1 }, l: { 'core.scaleMul': 1.5 } },
		glow: { soft: { 'layer.core.alpha': 0.7, 'bridge.alpha': 0.7 }, bright: { 'layer.core.alpha': 1.5, 'bridge.alpha': 1.8 } },
	} },
	web: { label: 'Web', needs: 'pair+sameOwner', options: {   // line-web walkers exist only in same-owner pair mode
		pace: { still: { 'layer.web.speed': 0 }, slow: { 'layer.web.speed': 0.4 }, flow: { 'layer.web.speed': 1 }, rush: { 'layer.web.speed': 3 } },
		character: {   // exclusive: the web's own turn (rotation.diagram, recompile). 250 native −0.0624
			native: { 'rotation.diagram': -0.0624131 }, still: { 'rotation.diagram': 0 }, turning: { 'rotation.diagram': -0.19 }, counter: { 'rotation.diagram': 0.19 },
		},
		size: { s: { 'layer.web.radius': 0.9 }, m: { 'layer.web.radius': 1 }, l: { 'layer.web.radius': 1.15 } },
		glow: { soft: { 'layer.web.alpha': 0.6 }, bright: { 'layer.web.alpha': 1.6 } },
	} },
};

// ---------- pure helpers ----------
const clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
const hex2 = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), toSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
function oklab([r, g, b]) { const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]; }
function fromOklab([L, a, b]) { const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
	return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]; }
const toHex = (c) => '#' + c.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join('');
export function blendColors(base, pulls) {   // pulls: [[targetHex, weight], …]
	let W = pulls.reduce((s, [, w]) => s + w, 0); const k = W > BLEND_MAX ? BLEND_MAX / W : 1;
	const B = oklab(hex2(base).map(toLin)), out = [...B];
	for (const [t, w] of pulls) { const T = oklab(hex2(t).map(toLin)); for (let i = 0; i < 3; i++) out[i] += k * w * (T[i] - B[i]); }
	return toHex(fromOklab(out).map((x) => toSrgb(Math.min(1, Math.max(0, x)))));
}
/**
 * compose({ neutral, layers: { whole: { pace: 'slow', size: 'l' }, … }, moods: ['joy', 'dream'], pair: bool })
 *   → { path: value } to pass to LHG.set (filter with LHG.applicable first). `neutral` = { path: LHG.get(path) } before any press.
 */
export function compose({ neutral, layers = {}, moods = [], pair = false }) {
	const base = { ...neutral };
	for (const [L, chosen] of Object.entries(layers)) for (const [axis, opt] of Object.entries(chosen || {})) Object.assign(base, LAYERS[L]?.options[axis]?.[opt] || {});
	const out = { ...base }, pulls = {};
	for (const id of moods) for (const x of [...(MOODS[id]?.deltas || []), ...(pair ? MOODS[id]?.pair || [] : [])]) {
		if (x.op === 'blend') { (pulls[x.path] ||= []).push(x.value); continue; }
		const cur = out[x.path] ?? base[x.path] ?? (x.op === 'mul' ? 1 : 0);
		out[x.path] = x.op === 'mul' ? cur * x.value : x.op === 'add' ? cur + x.value : x.value;
	}
	for (const [p, list] of Object.entries(pulls)) out[p] = blendColors(String(base[p]), list);
	for (const p of Object.keys(out)) if (SAFE[p] && typeof out[p] === 'number') out[p] = +clamp(out[p], SAFE[p]).toFixed(4);
	for (const p of Object.keys(out)) if (out[p] === neutral[p]) delete out[p];   // only what changes
	return out;
}
