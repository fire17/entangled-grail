// Studio, Layer row: Whole / Core / Shell / Web, and for the chosen layer four rows of chips (Pace, Character, Size, Glow)
// from LAYERS in src/moods.js (the values live there). One option per row; tapping the chosen one again releases it.
// Layer options are composed TOGETHER with the moods (moods.js compose(): options absolute, moods relative on top), so
// this module only records the choice and asks the Studio to apply; it never sets LHG values itself.
// A layer that cannot show here (Core needs the partner on this canvas, Web needs partner + same owner) is disabled and
// says why on tap; an option whose paths are all inactive (LHG.applicable) is disabled the same way.
// DOM only, no timers. installLayers(box, studio) mounts into the Studio element.
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is part of a study derived from it, see NOTICE.md
import { LAYERS } from './moods.js';

const AXES = [['pace', 'Pace'], ['character', 'Character'], ['size', 'Size'], ['glow', 'Glow']];
const NAMES = { s: 'S', m: 'M', l: 'L' };
const nice = k => NAMES[k] || k.charAt(0).toUpperCase() + k.slice(1);

const CSS = `
#lhg-studio .lay{margin-top:14px;border-top:.5px solid var(--lhg-hairline);padding-top:8px}
#lhg-studio .lay>summary{list-style:none;cursor:pointer;font-size:13px;font-weight:600;letter-spacing:.04em;font-variant:all-small-caps;color:var(--lhg-fg-dim);
 display:flex;align-items:center;gap:8px;min-height:32px;-webkit-tap-highlight-color:transparent}
#lhg-studio .lay>summary::-webkit-details-marker{display:none}
#lhg-studio .lay>summary::after{content:'';width:6px;height:6px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;
 transform:rotate(45deg) translateY(-2px);transition:transform .2s}
#lhg-studio .lay[open]>summary::after{transform:rotate(225deg) translateY(-1px)}
#lhg-studio .seg{display:flex;padding:2px;border-radius:10px;background:rgba(118,118,128,.24);margin:6px 0 6px}
#lhg-studio .seg button{flex:1;height:34px;border:0;border-radius:8px;background:none;color:var(--lhg-fg-dim);font:500 15px/1 var(--lhg-font);letter-spacing:-.01em;
 cursor:pointer;-webkit-tap-highlight-color:transparent;transition:background-color var(--lhg-dur) var(--lhg-ease),color var(--lhg-dur) var(--lhg-ease),box-shadow var(--lhg-dur) var(--lhg-ease)}
#lhg-studio .seg button[aria-pressed=true]{background:rgba(255,255,255,.2);color:var(--lhg-fg);box-shadow:0 3px 8px rgba(0,0,0,.18),0 .5px 0 rgba(255,255,255,.12) inset}
#lhg-studio .seg button[aria-disabled=true]{opacity:.4}
#lhg-studio .axis{display:grid;grid-template-columns:84px 1fr;align-items:center;gap:10px;margin-top:10px}
#lhg-studio .axis>span{font-size:13px;color:var(--lhg-fg-dim)}
#lhg-studio .axis .row{flex-wrap:nowrap}
#lhg-studio .chip.sm{height:36px;padding:0 14px;font-size:15px;border-radius:18px}
#lhg-studio .chip.sm.busy{color:var(--lhg-fg-dim);background:rgba(255,255,255,.1);animation:lhg-busy 1s ease-in-out infinite alternate}
@keyframes lhg-busy{from{opacity:1}to{opacity:.55}}
@media (prefers-reduced-motion:reduce){#lhg-studio .chip.sm.busy{animation:none}}
#lhg-studio .lwhy{font-size:13px;line-height:1.35;color:var(--lhg-fg-dim);margin:8px 2px 0}#lhg-studio .lwhy:empty{display:none}
@media (max-width:640px){#lhg-studio:not(.full) .lay{display:none}#lhg-studio .axis{grid-template-columns:72px 1fr}}
@media (pointer:coarse){#lhg-studio .chip.sm,#lhg-studio .seg button{height:44px}}
`;

/** studio: { layers(), setOption(layer, axis, opt|null), usable(path), reason(path) } */
export function installLayers(box, studio, LHG) {
	if (!box || !studio || box.querySelector('.lay')) return;
	const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
	const det = document.createElement('details'); det.className = 'lay';
	det.innerHTML = '<summary>Layers</summary><div class="seg" role="group" aria-label="Layer"></div><div class="axes"></div><div class="lwhy" aria-live="polite"></div>';
	const anchor = box.querySelector('.more'); box.insertBefore(det, anchor || null);
	const seg = det.querySelector('.seg'), axes = det.querySelector('.axes'), why = det.querySelector('.lwhy');
	let cur = 'whole';
	// options that change a 'recompile'-kind path rebuild the particle shader: a phone can stall for a moment, so the chip
	// says "Rebuilding…" from the press until a few frames after the rebuild (rAF only, no timers)
	let recompilePaths = new Set(); try { recompilePaths = new Set(LHG.list().filter(it => it.kind === 'recompile').map(it => it.path)); } catch (e) {}
	let busy = null;   // { L, axis, k }
	const frames = (n, fn) => (n <= 0 ? fn() : requestAnimationFrame(() => frames(n - 1, fn)));

	const num = p => { try { return Number(LHG.get(p)); } catch (e) { return NaN; } };
	const layerBlock = L => {
		const need = LAYERS[L].needs;
		if (need === 'pair' && num('pair.enabled') !== 1) return 'shows only with the partner on this canvas';
		if (need === 'pair+sameOwner' && !(num('pair.enabled') === 1 && num('pair.sameOwner') === 1)) return 'shows only with the partner on, same owner';
		return '';
	};
	const optBlock = (L, axis, k) => {
		const ps = Object.keys(LAYERS[L].options[axis][k] || {});
		if (ps.some(studio.usable)) return '';
		return studio.reason(ps[0]) || 'its settings are inactive here';
	};

	const segBtns = Object.entries(LAYERS).map(([L, def]) => {
		const b = document.createElement('button'); b.type = 'button'; b.textContent = def.label; b.dataset.layer = L;
		b.addEventListener('click', () => {
			const blk = layerBlock(L);
			if (blk) { why.textContent = `${def.label}: ${blk}`; return; }
			why.textContent = ''; cur = L; render();
		});
		seg.appendChild(b); return b;
	});

	function render() {
		for (const b of segBtns) { const blk = layerBlock(b.dataset.layer); b.setAttribute('aria-pressed', String(b.dataset.layer === cur)); b.setAttribute('aria-disabled', String(!!blk)); }
		if (layerBlock(cur)) cur = 'whole';
		const chosen = (studio.layers()[cur]) || {};
		axes.textContent = '';
		for (const [axis, label] of AXES) {
			const opts = LAYERS[cur].options[axis]; if (!opts) continue;
			const row = document.createElement('div'); row.className = 'axis';
			row.innerHTML = `<span>${label}</span><div class="row" role="group" aria-label="${label}"></div>`;
			const r = row.lastChild;
			for (const k of Object.keys(opts)) {
				const c = document.createElement('button'); c.type = 'button'; c.className = 'chip sm'; c.textContent = nice(k);
				if (busy && busy.L === cur && busy.axis === axis && busy.k === k) { c.classList.add('busy'); c.textContent = 'Rebuilding…'; c.setAttribute('aria-busy', 'true'); }
				const blk = optBlock(cur, axis, k), on = chosen[axis] === k;
				c.setAttribute('aria-pressed', String(on)); c.setAttribute('aria-disabled', String(!!blk && !on));
				c.addEventListener('click', () => {
					if (blk && !on) { why.textContent = `${label} ${nice(k)}: ${blk}`; return; }
					why.textContent = '';
					const heavy = Object.keys(opts[k] || {}).some(p => recompilePaths.has(p));
					if (!heavy) { studio.setOption(cur, axis, on ? null : k); render(); return; }
					if (busy) return;   // one rebuild at a time
					busy = { L: cur, axis, k }; render();                     // paint the cue first …
					frames(2, () => { studio.setOption(busy.L, busy.axis, on ? null : busy.k);   // … then rebuild
						frames(4, () => { busy = null; render(); }); });     // the stall falls in these frames; the cue clears after
				});
				r.appendChild(c);
			}
			axes.appendChild(row);
		}
	}
	// partner / owner can change between visits: re-check when the section opens and on every press inside it (no timers)
	det.addEventListener('toggle', () => { if (det.open) render(); });
	det.addEventListener('pointerdown', () => { for (const b of segBtns) b.setAttribute('aria-disabled', String(!!layerBlock(b.dataset.layer))); }, true);
	render();
	return { render };
}
