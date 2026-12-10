// Agent bubbles (multi page): every child agent of a genie orb (running or idle) shows as a small bubble orbiting that orb.
// Source: LHG.ops = { agents() → [{ orbId, children: [{ id, label, type, state, ctx: { pct } }] }], on(cb) } (src/opsLive.js).
// Absent LHG.ops → nothing happens (checked at install, on window 'load', and on a 'lhg:ops' event the ops module may fire).
//   · one bubble per child (running or idle; finished ones leave), stable mapping child → bubble id ('op' + hash(orbId|childId)), fade in on start and
//     fade out (re-absorbed into the orb) when the child finishes or disappears;
//   · text = a short label from label/type (≤16 characters; words that look like paths, flags or commands are dropped);
//   · tint = the child's model family (claude violet · gpt teal · astra amber · other rose · unknown muted blue, as the
//     orbs), effort = how bright that tint glows; all null-safe;
//   · running children: full glow and a gentle pulse in size; idle children: dimmer tint and ~0.8 of the size. Bubbles
//     are always fully formed (vis 1, so they sit centred on their own orbit; dimming is the tint, never vis); ctx.pct
//     adds size (minimum radius large enough for the label to read on a phone); the mouse pointer over a bubble grows it
//     10% (src/orbSelect.js);
//   · bubble slots are shared (B_SLOTS = 12 in space/space.js, minus the bubbles the visitor made): real bubbles until
//     every slot is used; only the TRUE overflow (more children than slots) shows as "+N" by the orb (running children
//     first, then the highest ctx; a small hysteresis keeps them from swapping). A slot still held by a bubble that is
//     fading out is not overflow: that child is retried a few frames later, with no badge.
// Writes go to the bubbles module directly (window.__LHG_SPACE.set), not LHG.set: this is live data, so it stays out of the
// shareable URL. Positions are refreshed ~10×/s while agent bubbles exist; the bubbles' own spring smooths the motion.
// The "+N" badges are a DOM overlay (never the canvas). No timers: one animation-frame loop runs only while there is
// something to show. Selection and text editing (src/orbSelect.js, src/bubbleEdit.js) treat these like any bubble.
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is part of a study derived from it, see NOTICE.md
import { B_SLOTS } from '../space/space.js';

const DONE = /^(done|finished|complete|completed|exited|exit|failed|error|errored|stopped|cancelled|canceled|killed|idle-done)$/i;
const RUN = /^(running|busy|active|working)$/i;   // the same rule as src/opsLive.js; a child with no state counts as running
const MAX_CHARS = 16, ORBIT_W = .06, REFRESH_EVERY = 6, KEEP_BONUS = 8, R_MIN = 58, R_GROW = 26;
const IDLE_SCALE = .8, PULSE = .045, PULSE_HZ = .45;   // idle size; running: ±4.5% size, one breath every ~2.2 s

const CSS = `
#lhg-opsb{position:fixed;inset:0;z-index:6;pointer-events:none;overflow:hidden}
#lhg-opsb b{position:absolute;left:0;top:0;padding:3px 8px;border-radius:999px;font:600 12px/1.2 var(--lhg-font,system-ui,-apple-system,sans-serif);
 color:var(--lhg-fg,#ece8de);background:var(--lhg-material,rgba(30,30,34,.56));border:.5px solid var(--lhg-hairline,rgba(255,255,255,.14));
 -webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);font-variant-numeric:tabular-nums;white-space:nowrap;
 opacity:0;transition:opacity var(--lhg-dur,220ms) var(--lhg-ease,ease)}
#lhg-opsb b.on{opacity:1}
@media (prefers-reduced-motion:reduce){#lhg-opsb b{transition:none}}
`;

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
// a short, safe label: no path-like, flag-like or command-like words; ≤16 characters
export function shortLabel(label, type) {
	const clean = v => String(v ?? '').split(/\s+/).filter(w => w && !/[\/\\$`|<>;&=]/.test(w) && !/^[-~.]/.test(w) && !/\.(js|ts|py|sh|md|json|mjs|html?)$/i.test(w)).join(' ').trim();
	let s = clean(label) || clean(type) || 'agent';
	if (s.length > MAX_CHARS) s = s.slice(0, MAX_CHARS - 1).trimEnd() + '…';
	return s;
}
// tint by model family, the same hues as the orbs (src/opsLive.js FAMILY_BASE): claude violet, gpt teal, astra amber,
// other rose, unknown a muted blue. Effort sets the glow: the tint's lightness (low dim … max bright); unknown = medium.
const FAMILY_HUE = { claude: 268, gpt: 176, astra: 36, other: 332, unknown: 210 };
const EFFORT_L = { low: .5, medium: .58, high: .66, xhigh: .72, max: .78, ultracode: .78 };
function hsl(h, s, l) { const f = n => { const k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
	return '#' + [f(0), f(8), f(4)].map(v => v.toString(16).padStart(2, '0')).join(''); }
export function tintOf(family, effort, idle = false) {
	const fam = Object.prototype.hasOwnProperty.call(FAMILY_HUE, family) ? family : 'unknown';
	const l = idle ? .38 : (EFFORT_L[String(effort || '').toLowerCase()] ?? .6);   // idle: low glow whatever the effort
	return hsl(FAMILY_HUE[fam], (fam === 'unknown' ? .32 : .72) * (idle ? .7 : 1), l);
}
const pctOf = c => { const p = Number(c && c.ctx && c.ctx.pct); return Number.isFinite(p) ? Math.max(0, Math.min(100, p <= 1 && p > 0 ? p * 100 : p)) : 0; };

export function installOpsBubbles(LHG) {
	if (!LHG || window.__LHG_OPSB) return null;
	const reduce = matchMedia('(prefers-reduced-motion: reduce)');
	const space = () => window.__LHG_SPACE || null;
	const sset = (p, v, o) => { const s = space(); if (!s || !s.set) return { ok: false }; try { return s.set(p, v, o || {}); } catch (e) { return { ok: false }; } };
	const blist = () => { try { const s = space(); return (s && s.bubbles && s.bubbles.list()) || []; } catch (e) { return []; } };
	const orbs = () => { try { return (LHG.orbs && LHG.orbs.list()) || []; } catch (e) { return []; } };
	const radiusOf = o => { let r; try { r = Number(LHG.get(`orbs.${o.id}.radius`)); } catch (e) {} return Number.isFinite(r) && r > 0 ? r : (o.size || innerHeight) * .28; };
	const view = () => LHG.view || window.__LHG_VIEW;
	const toScreen = p => { const v = view(); if (v && v.project && v.isIdentity && !v.isIdentity()) { const q = v.project(p); return { x: q.x, y: q.y, s: q.s }; } return { x: p.x, y: p.y, s: 1 }; };

	const mine = new Map();   // bubbleId → { key, orbId, label, pct, angle }
	const extra = new Map();  // orbId → number of running children without a bubble (true overflow)
	const pending = new Map(); // bubbleId → {w, angle, radius}: a slot was still fading out; retried a few frames later
	let unsub = null, raf = 0, frames = 0, t0 = performance.now();

	// ---- reconcile the agents list with the bubbles
	function sync() {
		const ops = LHG.ops; if (!ops || typeof ops.agents !== 'function') return;
		let agents; try { agents = ops.agents() || []; } catch (e) { return; }
		const orbIds = new Set(orbs().filter(o => !o.removing).map(o => o.id));
		const want = [];
		for (const a of agents) {
			const orbId = Number(a && a.orbId); if (!orbIds.has(orbId)) continue;
			for (const c of (a.children || [])) {
				const state = String(c && c.state || '');
				if (!c || c.id == null || DONE.test(state)) continue;   // every child but the finished ones
				const run = !state || RUN.test(state), id = 'op' + hash(orbId + '|' + c.id);
				want.push({ id, orbId, run, label: shortLabel(c.label, c.type), pct: pctOf(c), tint: tintOf(c.family, c.effort, !run) });
			}
		}
		// slots: everything the visitor's own (live) bubbles do not hold. Bubbles fading out still hold a slot for a moment;
		// that is not overflow (retried below without a badge).
		const others = blist().filter(b => !mine.has(b.id) && !String(b.id).startsWith('op')).length;
		const free = Math.max(0, B_SLOTS - others);
		// running first, then ctx (+ a small bonus for a bubble already shown, so near-ties do not swap)
		const score = w => (w.run ? 1000 : 0) + w.pct + (mine.has(w.id) ? KEEP_BONUS : 0);
		want.sort((p, q) => score(q) - score(p));
		const keep = want.slice(0, free), rest = want.slice(free);
		const keepIds = new Set(keep.map(w => w.id));
		// leave: finished, gone, or pushed out by the slot limit (fade out, re-absorbed into the orb)
		for (const id of [...mine.keys()]) if (!keepIds.has(id)) { sset('bubbles.remove', id); mine.delete(id); }
		// per orb: new angles spread evenly among that orb's bubbles
		const perOrb = new Map(); for (const w of keep) perOrb.set(w.orbId, (perOrb.get(w.orbId) || 0) + 1);
		const seen = new Map();
		pending.clear();
		for (const w of keep) {
			const n = perOrb.get(w.orbId), k = seen.get(w.orbId) || 0; seen.set(w.orbId, k + 1);
			const radius = (R_MIN + R_GROW * (w.pct / 100)) * (w.run ? 1 : IDLE_SCALE);
			const m = mine.get(w.id);
			if (!m) {
				const angle = (2 * Math.PI * k) / n + (parseInt(w.id.slice(2, 6), 36) % 100) / 100;
				if (!tryAdd(w, angle, radius)) pending.set(w.id, { w, angle, radius });   // slot still fading out: retry, no badge
				continue;
			}
			if (m.label !== w.label) { sset(`bubbles.${w.id}.text`, w.label); m.label = w.label; }
			if (m.tint !== w.tint) { sset(`bubbles.${w.id}.palette`, w.tint); m.tint = w.tint; }
			if (Math.abs(m.radius - radius) >= .5) { setRadius(w.id, radius); m.pct = w.pct; m.radius = radius; }
			m.orbId = w.orbId; m.run = w.run;
		}
		extra.clear(); for (const w of rest) extra.set(w.orbId, (extra.get(w.orbId) || 0) + 1);   // true overflow only
		kick();
	}

	function tryAdd(w, angle, radius) {
		const pos = homeOf(w.orbId, angle, radius); if (!pos) return false;
		// vis stays at its default 1: a bubble below 1 is drawn part-way between its spawn point and its centre (and smaller)
		const r = sset('bubbles.add', { id: w.id, pos, radius, text: w.label, drift: 0, palette: w.tint });
		if (!r || r.ok === false) return false;
		mine.set(w.id, { orbId: w.orbId, label: w.label, pct: w.pct, angle, radius, tint: w.tint, run: w.run, ph: (parseInt(w.id.slice(2, 5), 36) % 628) / 100 });
		return true;
	}
	// radius writes respect the hover grow (src/orbSelect.js keeps the base and adds 10% while the pointer is over it)
	function setRadius(id, radius, dur = 30, base = radius) {   // base = the size without the pulse (what hover returns to)
		const S = window.__LHG_ORBSEL, hov = !!(S && S.rebase && S.rebase(id, base));
		sset(`bubbles.${id}.radius`, hov ? base * 1.1 : radius, { duration: dur });   // hovered: held at +10%, no pulse
	}

	// ---- orbit: home positions around the parent orb, refreshed ~10×/s while there is something to show.
	// Same space as the bubbles and the orbs (world CSS px; the view and the device pixel ratio are applied by both
	// renderers alike). A tilted circle of constant 3D distance D from the orb centre (z = 0): on screen an ellipse
	// around the orb, and always outside the bubbles' push-away radius around orbs (1.25·r + bubble radius).
	function homeOf(orbId, angle, br) {
		const o = orbs().find(q => q.id === orbId); if (!o) return null;
		const D = radiusOf(o) * 1.4 + br + 16;
		return { x: o.x + Math.cos(angle) * D, y: o.y + Math.sin(angle) * D * .6, z: Math.sin(angle) * D * .8 };
	}
	const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
	const layer = document.createElement('div'); layer.id = 'lhg-opsb'; layer.setAttribute('aria-hidden', 'true'); document.body.appendChild(layer);
	const badges = new Map();
	function frame() {
		raf = 0;
		const now = performance.now(), dt = (now - t0) / 1000; t0 = now;
		if ((frames++ % REFRESH_EVERY) === 0) {
			for (const [id, p] of pending) if (tryAdd(p.w, p.angle, p.radius)) pending.delete(id);
			const alive = new Set(blist().map(b => b.id));
			for (const [id, m] of mine) {
				if (!alive.has(id)) { mine.delete(id); continue; }   // removed elsewhere (e.g. bubbles.clear)
				if (!reduce.matches) m.angle += ORBIT_W * dt * REFRESH_EVERY;
				const h = homeOf(m.orbId, m.angle, m.radius); if (h) sset(`bubbles.${id}.pos`, h);
				// running: a gentle breath in size (eased over the refresh interval); none with reduced motion
				if (m.run && !reduce.matches) setRadius(id, m.radius * (1 + PULSE * Math.sin(now / 1000 * 2 * Math.PI * PULSE_HZ + m.ph)), REFRESH_EVERY, m.radius);
			}
		}
		// "+N" badges at each orb's upper right
		const byId = new Map(orbs().map(o => [o.id, o]));
		for (const [orbId, el] of badges) if (!extra.has(orbId) || !byId.has(orbId)) { el.remove(); badges.delete(orbId); }
		for (const [orbId, n] of extra) {
			const o = byId.get(orbId); if (!o) continue;
			let el = badges.get(orbId);
			if (!el) { el = document.createElement('b'); layer.appendChild(el); badges.set(orbId, el); requestAnimationFrame(() => el.classList.add('on')); }
			el.textContent = '+' + n;
			const r = radiusOf(o), p = toScreen({ x: o.x + r * .75, y: o.y - r * .75, z: 0 });
			el.style.transform = `translate3d(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px,0) translate(-50%,-50%)`;
		}
		if (mine.size || badges.size || pending.size) raf = requestAnimationFrame(frame);
	}
	function kick() { if (!raf && (mine.size || extra.size || pending.size)) { t0 = performance.now(); raf = requestAnimationFrame(frame); } }

	// ---- attach to LHG.ops (now, on window load, or when the ops module announces itself)
	function attach() {
		if (unsub || !LHG.ops || typeof LHG.ops.on !== 'function') return;
		try { const off = LHG.ops.on(sync); unsub = typeof off === 'function' ? off : () => {}; } catch (e) { return; }
		sync();
	}
	attach();
	if (!unsub) { addEventListener('load', attach, { once: true }); addEventListener('lhg:ops', attach); }

	window.__LHG_OPSB = { sync, list: () => [...mine.entries()].map(([id, m]) => ({ id, ...m })), extra: () => Object.fromEntries(extra) };
	return window.__LHG_OPSB;
}
