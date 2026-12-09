// Studio on the multi page: it acts on the orbs selected on the canvas, and adds "+ Orb" / "Remove" to its action row.
// Selection comes from LHG.select = { ids(), on(cb) } when the page provides it (absent: no selection, nothing changes).
// With orbs selected, Mood, Colour and the layer presets are composed per orb, from that orb's own colours and size
// (src/moods.js compose()), and applied through its own paths: orbs.K.palette.bg|c1|c2 and orbs.K.size. Paths with no
// per-orb form (speed, spin, grain, layer brightness) are left alone so the other orbs do not change; the card says so.
// With nothing selected the Studio works on the whole page exactly as before. Per-orb looks are not in the shared link
// (urlstate.js never records orbs.*; ?orbs= scenes remain the way to share a layout).
// "Selected" section (shown only while something is selected), acting on just those orbs:
//   Tie     Free / Tied: Tied = linked to the anchor (the first live orb) through `links`, so they tether and merge;
//           Free = no link to anything and no orbit, the orb stays where it was dragged.
//   Orbit   off / on around the anchor, with radius and period (orbs.K.orbit = {around, r, period, phase}).
//   Motion  core and shell motion (orbs.K.coreMotion / shellMotion: noise orbit, polar drift, RD walkers) and core
//           shape (orbs.K.coreType). Each shows the value the selection shares, or none when the orbs differ.
//   Speed / Drift appear only when the page lists orbs.K.speed / orbs.K.drift (LHG.list()); absent paths are skipped.
// DOM only, no timers. installOrbs(box, LHG, { onTarget(prevIds, nextIds) }) → null on pages without LHG.orbs.
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is part of a study derived from it, see NOTICE.md
import { compose } from './moods.js';

const GLIDE = 72;          // frames (~1.2 s), as the rest of the Studio
const MAX_ORBS = 8;        // multi/multi.js MAX_ORBS
const SLOTS = ['bg', 'c1', 'c2'];

const CSS = `
#lhg-studio .selbar{display:flex;align-items:center;gap:10px;margin:0 2px 10px;min-width:0}
#lhg-studio .selbar[hidden]{display:none}
#lhg-studio .selchip{flex:none;height:28px;padding:0 12px;border-radius:14px;background:var(--lhg-accent-soft);color:var(--lhg-fg);
 font:600 13px/28px var(--lhg-font);font-variant-numeric:tabular-nums;letter-spacing:-.01em}
#lhg-studio .selnote{min-width:0;font-size:13px;color:var(--lhg-fg-dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#lhg-studio .game .orbb{background:none;border-color:transparent;color:var(--lhg-fg-dim);padding:0 12px}
#lhg-studio .game .orbb:disabled{opacity:.38;cursor:default}
#lhg-studio .game .orbb:focus-visible{outline:2px solid var(--lhg-accent);outline-offset:2px}
@media (hover:hover){#lhg-studio .game .orbb:hover:not(:disabled){background:var(--lhg-fill);color:var(--lhg-fg)}}
#lhg-studio .selx{margin:0 0 12px;padding:10px 0 2px;border-top:.5px solid var(--lhg-hairline);border-bottom:.5px solid var(--lhg-hairline)}
#lhg-studio .selx[hidden]{display:none}
#lhg-studio .selx .sx{display:grid;grid-template-columns:76px 1fr;align-items:center;gap:10px;margin:0 0 10px}
#lhg-studio .selx .sx>span{font-size:13px;color:var(--lhg-fg-dim)}
#lhg-studio .selx .sx[hidden]{display:none}
#lhg-studio .selx .opts{display:flex;gap:6px;min-width:0;overflow-x:auto;scrollbar-width:none}
#lhg-studio .selx .opts::-webkit-scrollbar{display:none}
#lhg-studio .selx .seg{margin:0;flex:1}
#lhg-studio .selx .chip.sm{flex:none}
#lhg-studio .selx .num{display:flex;align-items:center;gap:8px;min-width:0}
#lhg-studio .selx .num input{flex:1;min-width:0}
#lhg-studio .selx .num output{flex:none;min-width:48px;text-align:right;font-size:13px;color:var(--lhg-fg-dim);font-variant-numeric:tabular-nums}
#lhg-studio .selx .orb-sub[hidden]{display:none}
@media (max-width:640px){#lhg-studio:not(.full) .selx{display:none}#lhg-studio .selx .sx{grid-template-columns:64px 1fr}}
@media (pointer:coarse){#lhg-studio .selx .seg button{height:44px}}
`;
const MOTIONS = [[0, 'Orbit'], [1, 'Drift'], [2, 'Walkers']];               // motion types: noise orbit · polar drift · RD walkers
const SHAPES = [[0, 'Sphere'], [1, 'Icosa'], [2, 'Cube'], [3, 'Octa']];
const ORBIT_R = [40, 600], ORBIT_P = [120, 3600];                           // px, frames (2 s .. 60 s at 60 fps)

export function installOrbs(box, LHG, { onTarget } = {}) {
	const O = LHG && LHG.orbs;
	if (!box || !O || typeof O.list !== 'function' || box.querySelector('.selbar')) return null;
	const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);

	const alive = () => { try { return O.list().filter(o => o && !o.removing).map(o => o.id); } catch (e) { return []; } };
	const selected = () => {
		const S = LHG.select; if (!S || typeof S.ids !== 'function') return [];
		let ids; try { ids = S.ids() || []; } catch (e) { return []; }
		const live = new Set(alive());
		return [...new Set([...ids].map(Number))].filter(id => live.has(id)).sort((a, b) => a - b);
	};

	// ---- per-orb looks: the orb's own values before the Studio first changed it, restored when it is released
	const base = new Map();   // id → { bg, c1, c2, size }
	const get = (id, k) => { try { return LHG.get(`orbs.${id}.${k}`); } catch (e) { return undefined; } };
	const read = id => {
		const b = { bg: get(id, 'palette.bg'), c1: get(id, 'palette.c1'), c2: get(id, 'palette.c2'), size: Number(get(id, 'size')) };
		return typeof b.c1 === 'string' && Number.isFinite(b.size) ? b : null;
	};
	const put = (id, v) => {
		for (const s of SLOTS) if (typeof v[s] === 'string') LHG.set(`orbs.${id}.palette.${s}`, v[s], { duration: GLIDE });
		if (Number.isFinite(v.size)) LHG.set(`orbs.${id}.size`, v.size, { duration: GLIDE });
	};
	/** apply the Studio state to the selected orbs; false = nothing selected (the Studio then works on the whole page) */
	function apply({ moods = [], layers = {}, swatch = null }) {
		const ids = selected(); if (!ids.length) return false;
		const any = moods.length > 0 || !!swatch || Object.values(layers).some(o => o && Object.keys(o).length > 0);
		for (const id of ids) {
			let b = base.get(id);
			if (!b) { if (!any) continue; b = read(id); if (!b) continue; base.set(id, b); }
			if (!any) { put(id, b); base.delete(id); continue; }
			const neutral = { 'palette.own.bg': b.bg, 'palette.own.c1': b.c1, 'palette.own.c2': b.c2, 'radius.scale': 1 };
			const sw = swatch && !moods.length ? Object.fromEntries(Object.entries(swatch).filter(([p]) => p in neutral)) : {};
			const from = { ...neutral, ...sw };
			const out = { ...from, ...compose({ neutral: from, layers, moods }) };
			put(id, { bg: out['palette.own.bg'], c1: out['palette.own.c1'], c2: out['palette.own.c2'], size: b.size * Number(out['radius.scale'] ?? 1) });
		}
		render();
		return true;
	}
	/** Reset: every orb the Studio changed goes back to its own look */
	function restoreAll() {
		const live = new Set(alive());
		for (const [id, b] of base) if (live.has(id)) put(id, b);
		base.clear(); render();
	}

	// ---- "N selected" chip, between the Mood title and the chips
	const bar = document.createElement('div'); bar.className = 'selbar'; bar.hidden = true;
	bar.innerHTML = '<span class="selchip" aria-live="polite"></span><span class="selnote">Mood, Colour and Size change these orbs. Motion stays shared.</span>';
	const ttl = box.querySelector('.ttl'); box.insertBefore(bar, ttl ? ttl.nextSibling : box.firstChild);
	const chip = bar.querySelector('.selchip');

	// ---- "Selected" section: tie, orbit, motion (and speed / drift when the page has them), for just the selected orbs
	const sx = document.createElement('div'); sx.className = 'selx'; sx.hidden = true;
	sx.setAttribute('role', 'group'); sx.setAttribute('aria-label', 'Selected orbs');
	bar.after(sx);
	const has = p => { try { return LHG.list().some(it => it.path === p); } catch (e) { return false; } };
	const anchor = () => alive()[0];                                    // the first live orb: what "Tied" and "Orbit" refer to
	const links = () => { try { return (LHG.get('links') || []).map(l => [Number(l[0]), Number(l[1])]); } catch (e) { return []; } };
	const tiedTo = (id, a) => links().some(([x, y]) => (x === id && y === a) || (x === a && y === id));
	const shared = vs => (vs.length && vs.every(v => String(v) === String(vs[0])) ? vs[0] : undefined);   // one value for all, or none
	const mkRow = (label, cls) => { const r = document.createElement('div'); r.className = 'sx ' + cls; r.innerHTML = `<span>${label}</span><div class="opts"></div>`; sx.appendChild(r); return r; };
	const btn = (txt, cls = 'chip sm') => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = txt; return b; };

	// Tie: a segmented Free / Tied
	const tieRow = mkRow('Tie', 'tie'); const tieSeg = document.createElement('div'); tieSeg.className = 'seg'; tieRow.lastChild.appendChild(tieSeg);
	const freeB = btn('Free', ''), tiedB = btn('Tied', ''); tieSeg.append(freeB, tiedB);
	freeB.title = 'Not linked to any orb, no orbit: stays where you drag it'; tiedB.title = 'Linked to the first orb: tethered, merges when close';
	const setTie = tied => {
		const ids = cur.filter(id => id !== anchor()), a = anchor(); if (a === undefined) return;
		let L = links();
		if (tied) { for (const id of ids) if (!tiedTo(id, a)) L.push([a, id]); }
		else {
			const S = new Set(cur); L = L.filter(([x, y]) => !S.has(x) && !S.has(y));            // free = no link to anything
			for (const id of cur) { try { LHG.set(`orbs.${id}.orbit`, null); } catch (e) {} }
		}
		try { LHG.set('links', L); } catch (e) { console.warn('Studio: links', e); }
		paint();
	};
	freeB.addEventListener('click', () => setTie(false)); tiedB.addEventListener('click', () => setTie(true));

	// Orbit around the anchor: on / off, radius, period
	const orbRow = mkRow('Orbit', 'orb'); const orbSeg = document.createElement('div'); orbSeg.className = 'seg'; orbRow.lastChild.appendChild(orbSeg);
	const offB = btn('Still', ''), onB = btn('Orbit', ''); orbSeg.append(offB, onB);
	const slider = (label, [lo, hi], fmt) => {
		const r = mkRow(label, 'orb-sub'); const n = document.createElement('div'); n.className = 'num';
		n.innerHTML = `<input class="lhg-range" type="range" min="${lo}" max="${hi}" step="1" aria-label="${label}"><output></output>`;
		r.lastChild.replaceWith(n); const inp = n.querySelector('input'), out = n.querySelector('output');
		return { r, inp, show: v => { inp.value = String(Math.round(v)); out.textContent = fmt(v); } };
	};
	const rad = slider('Radius', ORBIT_R, v => `${Math.round(v)} px`), per = slider('Period', ORBIT_P, v => `${(v / 60).toFixed(v < 600 ? 1 : 0)} s`);
	const orbitOf = id => { try { return LHG.get(`orbs.${id}.orbit`); } catch (e) { return null; } };
	const setOrbit = (on, patch = {}) => {
		const a = anchor(), A = O.list().find(o => o.id === a);
		cur.filter(id => id !== a).forEach((id, k) => {
			if (!on) { try { LHG.set(`orbs.${id}.orbit`, null); } catch (e) {} return; }
			const o = O.list().find(q => q.id === id), was = orbitOf(id);
			// start from where the orb is now (its distance and angle from the anchor), so it does not jump
			const r0 = A && o ? Math.min(ORBIT_R[1], Math.max(ORBIT_R[0], Math.hypot(o.x - A.x, o.y - A.y))) : 240;
			const ph0 = A && o ? Math.atan2(o.y - A.y, o.x - A.x) * 180 / Math.PI : k * 137.5;
			const next = { around: a, r: was?.r ?? r0, period: was?.period ?? 1200, phase: was?.phase ?? ph0, ...(was?.squash ? { squash: was.squash } : {}), ...patch };
			try { LHG.set(`orbs.${id}.orbit`, next); } catch (e) { console.warn('Studio: orbit', e); }
		});
		paint();
	};
	offB.addEventListener('click', () => setOrbit(false)); onB.addEventListener('click', () => setOrbit(true));
	rad.inp.addEventListener('input', () => { rad.show(+rad.inp.value); setOrbit(true, { r: +rad.inp.value }); });
	per.inp.addEventListener('input', () => { per.show(+per.inp.value); setOrbit(true, { period: +per.inp.value }); });

	// Motion: core / shell motion, core shape (one shader rebuild per change; the particles spring to it)
	const choice = (label, key, opts) => {
		const r = mkRow(label, 'm-' + key);
		const bs = opts.map(([v, t]) => { const b = btn(t); b.dataset.v = v; b.addEventListener('click', () => {
			for (const id of cur) { try { LHG.set(`orbs.${id}.${key}`, v); } catch (e) { console.warn('Studio: ' + key, e); } }
			paint(); }); r.lastChild.appendChild(b); return b; });
		return { r, paint: () => { const v = shared(cur.map(id => get(id, key))); for (const b of bs) b.setAttribute('aria-pressed', String(String(v) === b.dataset.v)); } };
	};
	const motions = [choice('Core', 'coreMotion', MOTIONS), choice('Shell', 'shellMotion', MOTIONS), choice('Shape', 'coreType', SHAPES)];

	// Speed / Drift: only once the page has orbs.K.speed / orbs.K.drift (a newer multi.js); 0..3 / 0..1
	const extra = [['speed', 'Speed', [0, 3, .05], v => `${(+v).toFixed(2)}×`], ['drift', 'Drift', [0, 1, .01], v => (+v).toFixed(2)]].map(([key, label, [lo, hi, st], fmt]) => {
		const r = mkRow(label, 'x-' + key); const n = document.createElement('div'); n.className = 'num';
		n.innerHTML = `<input class="lhg-range" type="range" min="${lo}" max="${hi}" step="${st}" aria-label="${label}"><output></output>`;
		r.lastChild.replaceWith(n); const inp = n.querySelector('input'), out = n.querySelector('output');
		inp.addEventListener('input', () => { out.textContent = fmt(inp.value); for (const id of cur) { try { LHG.set(`orbs.${id}.${key}`, +inp.value, { duration: 12 }); } catch (e) {} } });
		return { r, key, paint: () => {
			const ok = cur.length > 0 && has(`orbs.${cur[0]}.${key}`); r.hidden = !ok; if (!ok) return;
			const v = shared(cur.map(id => Number(get(id, key)))); if (v !== undefined && Number.isFinite(v)) { inp.value = String(v); out.textContent = fmt(v); } else out.textContent = 'mixed';
		} };
	});

	function paint() {
		const a = anchor(), others = cur.filter(id => id !== a);
		sx.hidden = cur.length === 0;
		if (!cur.length) return;
		// Tie / Orbit refer to the anchor: they need at least one selected orb that is not the anchor itself
		tieRow.hidden = orbRow.hidden = others.length === 0;
		const tied = shared(others.map(id => tiedTo(id, a))), orbiting = shared(others.map(id => !!orbitOf(id)));
		freeB.setAttribute('aria-pressed', String(tied === false && orbiting === false)); tiedB.setAttribute('aria-pressed', String(tied === true));
		offB.setAttribute('aria-pressed', String(orbiting === false)); onB.setAttribute('aria-pressed', String(orbiting === true));
		const o0 = others.length ? orbitOf(others[0]) : null;
		rad.r.hidden = per.r.hidden = !(orbiting === true && o0);
		if (o0) { rad.show(o0.r); per.show(o0.period || 600); }
		for (const m of motions) m.paint();
		for (const x of extra) x.paint();
	}

	// ---- "+ Orb" / "Remove" in the action row, before Reset
	const mk = (cls, label, title) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'orbb ' + cls; b.textContent = label; b.title = title; return b; };
	const addB = mk('add', '+ Orb', 'Add an orb'), remB = mk('rem', 'Remove', 'Remove the selected orbs (or the last one added)');
	const row = box.querySelector('.game');
	if (row) row.insertBefore(addB, row.querySelector('.reset')); else box.appendChild(addB);
	addB.after(remB);
	addB.addEventListener('click', () => {
		const L = (() => { try { return O.list().filter(o => !o.removing); } catch (e) { return []; } })();
		if (L.length >= MAX_ORBS) return;
		const n = Math.max(1, L.length), a = n * 2.39996, W = innerWidth, H = innerHeight;   // golden-angle spread around the centre
		const size = L.length ? Math.max(...L.map(o => Number(o.size) || 0)) * .6 : H * .6;
		try { O.add({ x: W / 2 + Math.cos(a) * W * .3, y: H * .42 + Math.sin(a) * H * .26, size }); } catch (e) { console.warn('Studio: + orb', e); }
		render();
	});
	remB.addEventListener('click', () => {
		const live = alive(); if (live.length <= 1) return;
		const sel = selected();
		let gone = sel.length ? sel : [live[live.length - 1]];
		if (gone.length >= live.length) gone = gone.filter(id => id !== live[0]);   // always keep one orb
		for (const id of gone) { try { O.remove(id); } catch (e) {} base.delete(id); }
		render();
	});

	// ---- selection: follow it (LHG.select.on when present, else after every pointer release; no timers)
	let cur = [];
	function render() {
		const ids = selected(), live = alive();
		bar.hidden = ids.length === 0;
		chip.textContent = ids.length === 1 ? '1 selected' : `${ids.length} selected`;
		addB.disabled = live.length >= MAX_ORBS;
		remB.disabled = live.length <= 1;
		remB.textContent = ids.length ? `Remove ${ids.length}` : 'Remove';
		if (ids.join() !== cur.join()) { const prev = cur; cur = ids; if (onTarget) onTarget(prev, ids); }
		paint();
	}
	let subscribed = false;
	const hook = () => { if (!subscribed && LHG.select && typeof LHG.select.on === 'function') { try { LHG.select.on(render); subscribed = true; } catch (e) {} } };
	addEventListener('pointerup', () => { hook(); render(); }, { passive: true });
	hook(); render();

	return { apply, restoreAll, render, ids: () => cur.slice(), touched: () => base.size > 0 };
}
