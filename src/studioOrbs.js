// Studio on the multi page: it acts on the orbs selected on the canvas, and adds "+ Orb" / "Remove" to its action row.
// Selection comes from LHG.select = { ids(), on(cb) } when the page provides it (absent: no selection, nothing changes).
// With orbs selected, Mood, Colour and the layer presets are composed per orb, from that orb's own colours and size
// (src/moods.js compose()), and applied through its own paths: orbs.K.palette.bg|c1|c2 and orbs.K.size. Paths with no
// per-orb form (speed, spin, grain, layer brightness) are left alone so the other orbs do not change; the card says so.
// With nothing selected the Studio works on the whole page exactly as before. Per-orb looks are not in the shared link
// (urlstate.js never records orbs.*; ?orbs= scenes remain the way to share a layout).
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
`;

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
	}
	let subscribed = false;
	const hook = () => { if (!subscribed && LHG.select && typeof LHG.select.on === 'function') { try { LHG.select.on(render); subscribed = true; } catch (e) {} } };
	addEventListener('pointerup', () => { hook(); render(); }, { passive: true });
	hook(); render();

	return { apply, restoreAll, render, ids: () => cur.slice(), touched: () => base.size > 0 };
}
