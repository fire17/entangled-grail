// Studio: the first thing a visitor sees under the orb. Phones (<=640 px): a bottom sheet with a grabber; on first sight it
// shows its peek row (the Mood chips). Desktop: a floating card at the bottom centre with the same row. DOM only: never the
// canvas or the render path, no timers, no network. Nothing is applied until a chip is pressed.
//   installStudio(LHG, { panel }) → publishes LHG.studio = { toggle, open, close, isOpen } and #lhg-studio (the Controls button in
//   phone.js drives it), writes --lhg-sheet on :root (phones: the sheet's visible height; desktop: 0px).
// Moods: multi-select chips. A press applies compose(active moods) from src/moods.js (the numbers live there, not here)
// through LHG.set with a ~1.2 s glide (LHG.set rather than applyScene, so the shareable URL and the Time Dilation bar stay
// in step); time.speed is set at once (it is a rate, and the bar then shows the exact value). Releasing every chip glides
// back to the values in force before the first press. Paths that do not act on this page (LHG.applicable) are skipped; a
// mood with no active path is shown disabled and says why on tap.
// Simple by default: Mood, Colour and one action row (Surprise, Share, Reset, More); Speed stays in the Time Dilation bar.
// More reveals the rest (Layers with its recipes, the 'Advanced controls' slider panel) and is kept in the address as
// more=1, so a shared link opens the same view. Old links without it open the simple view; their values restore as before.
// "Advanced" opens the full control panel (data-keep, so the touch shell does not close it on sight).
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is part of a study derived from it, see NOTICE.md
import { ensureUi } from './ui.js';
import { MOODS, LAYERS, compose } from './moods.js';
import { installLayers } from './studioLayers.js';
import { installGame } from './studioGame.js';
import { attachSheetGestures } from './sheetGestures.js';
import { installColour, SWATCHES } from './studioColour.js';
import { installOrbs } from './studioOrbs.js';

const CHIPS = ['calm', 'joy', 'wild', 'dream', 'tender', 'tense', 'focus', 'storm'];   // first four stay first (peek row)
const GLIDE = 72;   // frames (~1.2 s at 60 fps)

const CSS = `
#lhg-studio{position:fixed;z-index:10000;box-sizing:border-box;font:17px/1.3 var(--lhg-font);letter-spacing:-.01em;color:var(--lhg-fg);
 -webkit-font-smoothing:antialiased;background:var(--lhg-material);
 -webkit-backdrop-filter:blur(var(--lhg-material-blur)) saturate(1.8);backdrop-filter:blur(var(--lhg-material-blur)) saturate(1.8);
 border:.5px solid var(--lhg-hairline);box-shadow:var(--lhg-shadow);user-select:none;-webkit-user-select:none}
#lhg-studio .grab{display:none}
#lhg-studio.sized{overflow:hidden;transition:height .24s cubic-bezier(.2,.8,.2,1)}#lhg-studio.sized.drag{transition:none}
#lhg-studio .ttl{font-size:13px;font-weight:600;letter-spacing:.04em;font-variant:all-small-caps;color:var(--lhg-fg-dim);margin:2px 4px 10px}
#lhg-studio .row{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding:3px 2px;scroll-snap-type:x proximity;scroll-padding:0 16px}
#lhg-studio .row.fade-r{-webkit-mask-image:linear-gradient(to right,#000 calc(100% - 40px),transparent);mask-image:linear-gradient(to right,#000 calc(100% - 40px),transparent)}
#lhg-studio .row::-webkit-scrollbar{display:none}
#lhg-studio .chip{flex:none;height:44px;padding:0 20px;border-radius:22px;border:.5px solid var(--lhg-hairline);background:var(--lhg-fill);
 color:var(--lhg-fg);font:500 17px/1 var(--lhg-font);letter-spacing:-.01em;cursor:pointer;-webkit-tap-highlight-color:transparent;scroll-snap-align:start;
 transition:background-color var(--lhg-dur) var(--lhg-ease),border-color var(--lhg-dur) var(--lhg-ease),color var(--lhg-dur) var(--lhg-ease),
  box-shadow var(--lhg-dur) var(--lhg-ease),transform calc(var(--lhg-dur) * 1.4) var(--lhg-spring)}
@media (hover:hover){#lhg-studio .chip:hover{background:var(--lhg-fill-hover)}}
#lhg-studio .chip[aria-pressed=true]{background:var(--lhg-accent);border-color:transparent;color:var(--lhg-on-accent);transform:scale(1.03);
 box-shadow:0 1px 0 rgba(255,255,255,.35) inset,0 6px 18px -6px var(--lhg-accent-soft)}
#lhg-studio .chip:active{transform:scale(.95);transition-duration:80ms}
#lhg-studio .chip:focus{outline:none}#lhg-studio .chip:focus-visible,#lhg-studio .adv:focus-visible,#lhg-studio .grab:focus-visible{box-shadow:0 0 0 2px var(--lhg-accent)}
#lhg-studio .adv{flex:none;height:44px;padding:0 16px;border-radius:22px;border:0;background:none;color:var(--lhg-accent);
 font:500 15px/1 var(--lhg-font);cursor:pointer;-webkit-tap-highlight-color:transparent;transition:background-color var(--lhg-dur) var(--lhg-ease)}
@media (hover:hover){#lhg-studio .adv:hover{background:var(--lhg-fill)}}
/* simple view: Mood, Colour and one action row; Layers and the Advanced line only after More */
#lhg-studio .row .adv{display:none}
#lhg-studio .more{display:none}
#lhg-studio.xpd .more{display:flex;justify-content:flex-end;align-items:center;gap:8px;order:99;margin-top:12px;padding-top:10px;border-top:.5px solid var(--lhg-hairline)}
#lhg-studio:not(.xpd) .lay{display:none}
#lhg-studio .reset,#lhg-studio .xp{flex:none;height:44px;padding:0 12px;border:0;border-radius:22px;background:none;color:var(--lhg-fg-dim);
 font:500 15px/1 var(--lhg-font);letter-spacing:-.01em;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;
 transition:background-color var(--lhg-dur) var(--lhg-ease),color var(--lhg-dur) var(--lhg-ease)}
#lhg-studio .game .reset,#lhg-studio .game .xp{background:none;border-color:transparent;color:var(--lhg-fg-dim);padding:0 12px}
#lhg-studio .xp[aria-expanded=true]{color:var(--lhg-fg)}
#lhg-studio .xp::after{content:'';display:inline-block;width:6px;height:6px;margin:0 2px 2px 8px;vertical-align:middle;border-right:1.5px solid currentColor;
 border-bottom:1.5px solid currentColor;transform:rotate(45deg);transition:transform var(--lhg-dur) var(--lhg-ease)}
#lhg-studio .xp[aria-expanded=true]::after{transform:rotate(225deg) translate(-2px,-2px)}
#lhg-studio .reset:disabled{opacity:.38;cursor:default}
#lhg-studio .reset:focus-visible,#lhg-studio .xp:focus-visible{outline:2px solid var(--lhg-accent);outline-offset:2px}
@media (hover:hover){#lhg-studio .reset:hover:not(:disabled),#lhg-studio .xp:hover{background:var(--lhg-fill);color:var(--lhg-fg)}}
#lhg-studio .chip[aria-disabled=true]{opacity:.38;cursor:not-allowed}#lhg-studio .chip[aria-disabled=true][aria-pressed=true]{background:rgba(255,255,255,.06);color:var(--lhg-fg)}
#lhg-studio .why{font-size:13px;line-height:1.35;color:var(--lhg-fg-dim);margin:8px 2px 0}#lhg-studio .why:empty{display:none}
@media (min-width:641px){
 #lhg-studio{left:50%;transform:translateX(-50%);bottom:calc(max(var(--lhg-dock, 0px), 56px) + 12px);width:min(560px,calc(100vw - 32px));
  border-radius:var(--lhg-radius-lg);padding:14px 16px 16px}
 /* never taller than the space below the orb's centre (the canvas centre); the content scrolls inside */
 #lhg-studio{display:flex;flex-direction:column;max-height:calc(50vh - max(var(--lhg-dock, 0px), 56px) - 24px);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin}
 #lhg-studio.closed{display:none}}
@media (max-width:640px){
 #lhg-studio{left:0;right:0;bottom:0;border-radius:var(--lhg-radius-lg) var(--lhg-radius-lg) 0 0;border-width:.5px 0 0;padding:0 16px calc(12px + env(safe-area-inset-bottom, 0px))}
 #lhg-studio .grab{display:block;width:100%;height:28px;margin:0;padding:0;border:0;background:none;cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:none}
 #lhg-studio .grab::before{content:"";display:block;margin:10px auto 0;width:36px;height:5px;border-radius:3px;background:rgba(255,255,255,.3)}
 /* open sheet: never above the orb's centre; content beyond scrolls inside */
 #lhg-studio.full{max-height:calc(50vh - 8px);overflow-y:auto;overscroll-behavior:contain}
 #lhg-studio.full.xpd .more{display:flex}
 #lhg-studio:not(.full) .more{display:none}
 #lhg-toggle{display:none!important}}   /* phones: the sheet's grabber is the way in; the old button would sit on top of it */
@media (prefers-reduced-motion:reduce){#lhg-studio.sized{transition:none}#lhg-studio .chip{transition:none}#lhg-studio .chip[aria-pressed=true],#lhg-studio .chip:active{transform:none}}
`;

/** call once after window.LHG exists (after installUrlState and installDilation); opts.panel = async () => installs the
 *  page's control panel (each page has its own panel.js) */
export function installStudio(LHG, opts = {}) {
	if (!LHG || document.getElementById('lhg-studio')) return;
	ensureUi();
	const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
	const box = document.createElement('div'); box.id = 'lhg-studio'; box.setAttribute('role', 'region'); box.setAttribute('aria-label', 'Studio');
	const chips = CHIPS.filter(k => MOODS[k]).map(k => `<button type="button" class="chip" data-mood="${k}" aria-pressed="false">${MOODS[k].label}</button>`).join('');
	box.innerHTML = '<button type="button" class="grab" aria-label="Expand Studio" aria-expanded="false"></button><div class="ttl">Mood</div>' +
		`<div class="row">${chips}<button type="button" class="adv">Advanced</button></div><div class="why" aria-live="polite"></div>` +
		'<button type="button" class="reset" disabled>Reset</button><button type="button" class="xp" aria-expanded="false">More</button>' +
		'<div class="more"><button type="button" class="adv">Advanced controls</button></div>';
	box.addEventListener('mousemove', e => e.stopPropagation());   // the original piece's controller cancels window mousemoves
	// keys on a focused chip stay in the sheet: Space would also pause the page, D/S/P/digits reach main.js; Esc closes
	box.addEventListener('keydown', e => { if (e.key === 'Tab') return; e.stopPropagation(); if (e.key === 'Escape') { close(); e.target.blur && e.target.blur(); } });
	document.body.appendChild(box);
	const grab = box.querySelector('.grab'), phone = matchMedia('(max-width:640px)');

	// ---- open / close: phones peek <-> full (the peek row always shows); desktop card shown <-> hidden
	let full = false, cardOpen = true;
	const isOpen = () => (phone.matches ? full : cardOpen);
	const render = () => {
		box.classList.toggle('full', full); box.classList.toggle('closed', !cardOpen);
		grab.setAttribute('aria-expanded', String(full)); grab.setAttribute('aria-label', full ? 'Collapse Studio' : 'Expand Studio');   // 'More' is the settings toggle
	};
	const panel = () => document.getElementById('lhg-panel');
	const open = () => { if (gest && phone.matches) { gest.snapTo(1); return; } if (phone.matches) full = true; else { cardOpen = true; const p = panel(); if (p) p.classList.add('hidden'); } render(); };
	const close = () => { if (gest && phone.matches) { gest.snapTo(0); return; } if (phone.matches) full = false; else cardOpen = false; render(); };
	const toggle = () => (isOpen() ? close() : open());
	grab.addEventListener('click', toggle);

	// ---- gestures (phones): drag / flick / tap / keys on the grabber move the sheet between peek and full (src/sheetGestures.js).
	// The two heights are the sheet's natural heights, measured once at the start of each gesture (no layout reads per frame
	// beyond the drag itself). While a height is held inline the sheet clips; it is released once it settles, so later rows
	// (added above this commit) still size the sheet.
	const natural = f => { const h0 = box.style.height, c0 = box.classList.contains('full'); box.style.height = ''; box.classList.toggle('full', f);
		const h = box.offsetHeight; box.classList.toggle('full', c0); box.style.height = h0; return h; };
	let sn = [0, 0];
	const release = () => { box.classList.remove('sized', 'drag'); box.style.height = ''; };
	box.addEventListener('transitionend', e => { if (e.target === box && e.propertyName === 'height' && !(gest && gest.dragging())) release(); });
	let gest = null;
	try {
		gest = attachSheetGestures(box, grab, {
			snaps: () => (sn = [natural(false), natural(true)]),
			get: () => box.offsetHeight,
			set: (px, { dragging }) => {
				box.classList.add('sized'); box.classList.toggle('drag', dragging);
				if (dragging && px > sn[0] + 4) box.classList.add('full');   // reveal the full content as the sheet grows (it clips)
				const was = box.offsetHeight; box.style.height = Math.round(px) + 'px';
				if (!dragging && Math.abs(was - px) < 1) release();           // no transition will run: release now
			},
			onSnap: i => { full = i === 1; render(); },
		});
		grab.removeEventListener('click', toggle);   // the gesture module turns a tap (and Enter/Space) into the toggle
	} catch (e) { console.warn('Studio: gestures', e); }

	// ---- --lhg-sheet: the sheet's visible height on phones, 0px on desktop; written only on a change (ResizeObserver)
	let sheetPx = '';
	const publish = () => { const v = phone.matches ? Math.ceil(box.offsetHeight) + 'px' : '0px'; if (v !== sheetPx) { sheetPx = v; document.documentElement.style.setProperty('--lhg-sheet', v); } };
	publish();
	if (typeof ResizeObserver === 'function') new ResizeObserver(publish).observe(box);
	if (phone.addEventListener) phone.addEventListener('change', () => { publish(); render(); });

	// ---- Advanced: the full control panel, kept open (data-keep); on desktop the card makes room for it
	const advanced = async () => {
		if (!panel() && opts.panel) { try { await opts.panel(); } catch (e) { console.warn('Studio: panel', e); } }   // each page passes its own panel loader
		const p = panel(); if (!p) return;
		p.dataset.keep = '1'; p.classList.remove('hidden');
		if (!phone.matches) { cardOpen = false; render(); }
	};
	for (const b of box.querySelectorAll('.adv')) b.addEventListener('click', advanced);
	// More / Less: Layers (with its recipes) and the Advanced controls line. The view is part of the shareable address as more=1
	// (a view flag, not a setting: urlstate.js leaves every parameter that does not start with "s." alone).
	const xp = box.querySelector('.xp');
	const MORE = 'more';
	const setXp = (on, { write = true } = {}) => {
		box.classList.toggle('xpd', on); xp.setAttribute('aria-expanded', String(on)); xp.textContent = on ? 'Less' : 'More';
		if (!on) box.scrollTop = 0;
		if (!write) return;
		try {
			const q = new URLSearchParams(location.search);
			if (on) q.set(MORE, '1'); else q.delete(MORE);
			const s = q.toString(), url = location.pathname + (s ? '?' + s : '') + location.hash;
			if (url !== location.pathname + location.search + location.hash) history.replaceState(history.state, '', url);
		} catch (e) {}
	};
	xp.addEventListener('click', () => setXp(!box.classList.contains('xpd')));
	setXp(new URLSearchParams(location.search).get(MORE) === '1', { write: false });

	// ---- moods
	const active = new Set();
	const layers = {};    // { whole: { pace: 'slow', … }, … }: Layer-row choices (src/studioLayers.js), composed with the moods
	let colour = null;    // Colour row (src/studioColour.js): one swatch id or null; its colours are the base the moods blend from
	const anyLayer = () => Object.values(layers).some(o => Object.keys(o).length) || !!colour;
	const resetButton = box.querySelector('.reset');
	let orbs = null;      // multi page (src/studioOrbs.js): with orbs selected, the Studio acts on them only
	const syncReset = () => { resetButton.disabled = active.size === 0 && !anyLayer() && !(orbs && orbs.touched()); };
	let resetFence = false;   // discard a queued recipe rebuild when Reset is pressed before its deferred commit
	let neutral = null;   // the values in force before the first press (re-taken whenever no mood and no layer option is active)
	const paths = () => { const s = new Set(); for (const k of CHIPS) for (const x of [...(MOODS[k]?.deltas || []), ...(MOODS[k]?.pair || [])]) s.add(x.path);
		for (const L of Object.values(LAYERS)) for (const ax of Object.values(L.options)) for (const o of Object.values(ax)) for (const p of Object.keys(o)) s.add(p);
		for (const w of Object.values(SWATCHES)) for (const p of Object.keys(w.set)) s.add(p);
		return [...s]; };
	const usable = p => { try { const a = LHG.applicable ? LHG.applicable(p) : { active: true }; const v = LHG.get(p); return a.active !== false && v !== undefined && v !== null; } catch (e) { return false; } };
	const targets = new Map();   // last requested targets: releasing a recipe must cancel a glide even before its first frame
	function apply(batched = false, ownedOnly = null) {
		// orbs selected (multi page): compose per orb from its own look; the page-wide values stay as they are
		if (!ownedOnly && orbs && orbs.apply({ moods: [...active], layers, swatch: colour && SWATCHES[colour] ? SWATCHES[colour].set : null })) { syncReset(); return; }
		if (!neutral) { neutral = {}; targets.clear(); for (const p of paths()) if (usable(p)) neutral[p] = LHG.get(p); }
		// A partner or motion type may have become available since the first mood press.
		if (batched) for (const p of paths()) if (!(p in neutral) && usable(p)) neutral[p] = LHG.get(p);
		let pair = false; try { pair = Number(LHG.get('pair.enabled')) === 1; } catch (e) {}
		// a swatch replaces the base colours (those usable here) while no mood is on; a mood OWNS the colour while it is on
		// (its hue pull starts from the page's own colours), and the swatch returns when the last mood is released
		const sw = colour && !active.size ? Object.fromEntries(Object.entries(SWATCHES[colour].set).filter(([p]) => p in neutral)) : {};
		const base = { ...neutral, ...sw };
		const out = active.size || anyLayer() ? { ...sw, ...compose({ neutral: base, layers, moods: [...active], pair }) } : {};
		const scene = {};
		for (const p of Object.keys(neutral)) {
			if (ownedOnly && !ownedOnly.has(p)) continue;   // Reset never rewrites unrelated advanced controls
			if (!ownedOnly && !usable(p)) continue;       // an owned setting can be restored even if its layer is now hidden
			const v = p in out ? out[p] : neutral[p];
			if (String(v) === String(LHG.get(p)) && (!targets.has(p) || String(targets.get(p)) === String(v))) continue;
			targets.set(p, v);
			if (batched) scene[p] = v;
			else LHG.set(p, v, { duration: p === 'time.speed' ? 0 : GLIDE });
		}
		// One composition and one API scene for all recipe axes; applyScene batches recompile-kind paths into one rebuild.
		if (batched && Object.keys(scene).length) LHG.applyScene(scene, { duration: GLIDE, easing: 'inOutSine' });
		if (!active.size && !anyLayer()) neutral = null;
		syncReset();
	}
	// a mood whose every path is inactive here (e.g. a pair-only effect on one orb) would change nothing: show it disabled and
	// say why on tap. Re-checked on every press inside the sheet (no timers): applicable() changes with partner / motion type.
	const why = box.querySelector('.why');
	const moodPaths = k => { let pair = false; try { pair = Number(LHG.get('pair.enabled')) === 1; } catch (e) {}
		return [...(MOODS[k]?.deltas || []), ...(pair ? MOODS[k]?.pair || [] : [])].map(x => x.path); };
	const reasonOf = p => { try { return (LHG.applicable && LHG.applicable(p).reason) || ''; } catch (e) { return ''; } };
	const refreshUsable = () => {
		for (const c of box.querySelectorAll('.chip[data-mood]')) {   // mood chips only (the Layers row's .chip.sm have no mood)
			if (!MOODS[c.dataset.mood]) continue;
			const ps = moodPaths(c.dataset.mood), ok = ps.some(usable);
			c.setAttribute('aria-disabled', String(!ok));
			c.dataset.why = ok ? '' : `${MOODS[c.dataset.mood].label} has no effect here: ${reasonOf(ps[0]) || 'its settings are inactive on this page'}`;
		}
	};
	box.addEventListener('pointerdown', refreshUsable, true);
	refreshUsable();
	for (const c of box.querySelectorAll('.chip')) c.addEventListener('click', () => {
		refreshUsable();
		if (c.getAttribute('aria-disabled') === 'true' && !active.has(c.dataset.mood)) { why.textContent = c.dataset.why; return; }
		why.textContent = '';
		const k = c.dataset.mood, on = !active.has(k);
		if (on) active.add(k); else active.delete(k);
		c.setAttribute('aria-pressed', String(on));
		apply();
		if (game) game.onChange(active);
		if (colourRow) colourRow.render();
	});
	let game = null, colourRow = null;

	render();
	// Layer recipes own only their layer's options; releasing one restores the options it replaced, not other layers or moods.
	const recipes = new Map();
	let layerRow = null;
	const recipeFor = L => {
		const r = recipes.get(L);
		return r && Object.entries(r.values).every(([axis, opt]) => layers[L]?.[axis] === opt) ? r.id : null;
	};
	const setOptions = (L, patch, recipeId = null) => {
		if (resetFence) return { ok: false, reason: 'Studio was reset; choose the layer expression again' };
		const def = LAYERS[L];
		if (!def || !patch || typeof patch !== 'object') return { ok: false, reason: 'Unknown layer or options' };
		const releasing = recipeId !== null && recipeFor(L) === recipeId;
		const current = { ...(layers[L] || {}) }, previous = recipes.get(L);
		const change = releasing ? Object.fromEntries(Object.keys(previous.values).map(axis => [axis, previous.before[axis] ?? null])) : patch;
		const next = { ...current };
		if (!releasing && Object.values(change).some(opt => opt !== null)) {
			if (def.needs && Number(LHG.get('pair.enabled')) !== 1) return { ok: false, reason: 'Needs the partner on this canvas' };
			if (def.needs === 'pair+sameOwner' && Number(LHG.get('pair.sameOwner')) !== 1) return { ok: false, reason: 'Needs a same-owner partner on this canvas' };
		}
		for (const [axis, opt] of Object.entries(change)) {
			if (!Object.prototype.hasOwnProperty.call(def.options, axis)) return { ok: false, reason: 'Unknown option row' };
			if (opt === null) { delete next[axis]; continue; }
			const values = def.options[axis][opt];
			if (!values) return { ok: false, reason: 'Unknown layer option' };
			if (!releasing && !Object.keys(values).some(usable)) return { ok: false, reason: reasonOf(Object.keys(values)[0]) || 'This option is inactive here' };
			next[axis] = opt;
		}
		layers[L] = next;
		if (recipeId !== null && !releasing) recipes.set(L, { id: recipeId, values: { ...patch }, before: previous ? previous.before : current });
		else recipes.delete(L);   // manual edits deliberately unset recipe selection, even if the resulting options happen to match
		apply(true);
		if (layerRow) layerRow.render();
		return { ok: true, released: releasing };
	};
	const setOption = (L, axis, opt) => setOptions(L, { [axis]: opt });
	try { layerRow = installLayers(box, { layers: () => JSON.parse(JSON.stringify(layers)), setOption, setOptions, recipe: recipeFor, usable, reason: reasonOf }, LHG); } catch (e) { console.warn('Studio: layers', e); }
	// mood row: a fade at the right edge while more chips are off-screen (scroll / resize only, no timers)
	{ const row = box.querySelector('.row');
		const edge = () => row.classList.toggle('fade-r', row.scrollLeft + row.clientWidth < row.scrollWidth - 2);
		row.addEventListener('scroll', edge, { passive: true }); if (typeof ResizeObserver === 'function') new ResizeObserver(edge).observe(row); edge(); }
	// game layer (src/studioGame.js): pair names, the found counter, Surprise, Share
	const setMoods = ids => { active.clear(); for (const id of ids) if (CHIPS.includes(id)) active.add(id);
		for (const c of box.querySelectorAll('.chip[data-mood]')) c.setAttribute('aria-pressed', String(active.has(c.dataset.mood)));
		why.textContent = ''; apply(); if (game) game.onChange(active); if (colourRow) colourRow.render(); };
	const canUse = id => moodPaths(id).some(usable);
	try { game = installGame(box, { ids: () => CHIPS.filter(k => MOODS[k]), moods: () => [...active], setMoods, canUse }); } catch (e) { console.warn('Studio: game', e); }
	// one action row in the simple view: Surprise and Share (game row), then Reset and More beside them
	{ const g = box.querySelector('.game');
		if (g) g.append(box.querySelector('.reset'), xp);
		else { const a = document.createElement('div'); a.className = 'game'; a.append(box.querySelector('.reset'), xp); box.insertBefore(a, box.querySelector('.lay') || box.querySelector('.more')); } }
	// Colour row (src/studioColour.js): records the swatch here; apply() uses it while no mood is on (the row dims otherwise)
	const setColour = id => { colour = id && SWATCHES[id] ? id : null; apply(); };
	try { colourRow = installColour(box, { colour: () => colour, setColour, moodsOn: () => active.size > 0 }); } catch (e) { console.warn('Studio: colour', e); }
	// Reset releases this Studio's expression, not the page's entire API state. Never call LHG.reset(), clear the URL, or touch storage.
	const reset = () => {
		const owned = new Set(targets.keys());   // only paths Studio previously submitted, not every path in its neutral snapshot
		resetFence = true;
		requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => { resetFence = false; })));
		active.clear();
		for (const L of Object.keys(layers)) delete layers[L];
		recipes.clear(); colour = null;
		for (const c of box.querySelectorAll('.chip[data-mood]')) c.setAttribute('aria-pressed', 'false');
		why.textContent = '';
		const layerWhy = box.querySelector('.lwhy'); if (layerWhy) layerWhy.textContent = '';
		if (neutral) apply(true, owned);   // one composition / applyScene / glide, including any grouped shader changes
		targets.clear();
		if (layerRow) layerRow.render();
		if (colourRow) colourRow.render();
		if (game) game.onChange([]);      // no discoveries added or removed; the count and history stay intact
		const title = document.getElementById('lhg-expr'); if (title) { title.classList.remove('show'); title.textContent = ''; }
		refreshUsable(); syncReset();
	};
	resetButton.addEventListener('click', () => { if (orbs) orbs.restoreAll(); reset(); });
	// multi page: selected orbs. When the target changes (select / deselect), the chips show a fresh start for the new target;
	// orbs keep the look they were given (Reset returns every orb the Studio changed to its own look).
	const clearChips = () => {
		active.clear(); for (const L of Object.keys(layers)) delete layers[L]; recipes.clear(); colour = null;
		for (const c of box.querySelectorAll('.chip[data-mood]')) c.setAttribute('aria-pressed', 'false');
		if (layerRow) layerRow.render(); if (colourRow) colourRow.render();
	};
	try {
		orbs = installOrbs(box, LHG, { onTarget: (prev, next) => {
			if (!prev.length && !active.size && !anyLayer()) return;     // nothing chosen yet: nothing to clear
			if (!prev.length && neutral) { const owned = new Set(targets.keys()); clearChips(); apply(true, owned); targets.clear(); }   // page-wide → selection
			else clearChips();                                            // selection → other selection or page-wide: orbs keep their look
			syncReset();
		} });
	} catch (e) { console.warn('Studio: orbs', e); }
	syncReset();
	LHG.studio = { toggle, open, close, isOpen, reset, moods: () => [...active], layers: () => JSON.parse(JSON.stringify(layers)), setOption, setOptions, recipe: recipeFor, setMoods, colour: () => colour, setColour };
	return LHG.studio;
}
