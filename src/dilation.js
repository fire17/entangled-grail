// "Time Dilation" slider: a slim always-visible bar at the bottom of the three pages. Centre = 1x, logarithmic from 0.1x
// (left) to 10x (right), so equal travel = equal ratio. Drives the existing LHG path `time.speed` through LHG.set, so the
// shareable URL (src/urlstate.js) records it as s.time.speed and a link opens at that speed.
// Cost: none per frame. The slider only changes a number: input events are coalesced to one LHG.set per animation frame
// (one rAF scheduled only while the thumb moves), the label is updated with textContent, no layout reads.
// At 1x nothing is set: the clock hook is removed and the page runs its original time path.
// Its own element is a sibling of the canvas, so its touches never reach the view gestures (src/view.js only reacts to
// events whose target is the canvas).
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is part of a study derived from it, see NOTICE.md
import { ensureUi } from './ui.js';
const MIN = 0.1, MAX = 10, STEPS = 1000;                       // input range 0..1000 → 10^(-1 + 2·v/1000)
const toSpeed = v => Math.pow(10, -1 + 2 * v / STEPS);
const toPos = s => Math.round((Math.log10(Math.min(MAX, Math.max(MIN, s))) + 1) / 2 * STEPS);
// Marked stops: the thumb snaps to a stop while a pointer drags within SNAP decades of it (±12%, 2.5% of the track); values
// in between stay free. Keyboard steps never snap (a snap would trap the arrow keys on a stop). 1x is the home stop.
const STOPS = [0.1, 0.25, 0.5, 1, 2, 4, 10], SNAP = 0.05;
const snap = s => { const l = Math.log10(s); for (const t of STOPS) if (Math.abs(l - Math.log10(t)) < SNAP) return t; return s; };
const fmt = s => (STOPS.includes(s) ? s + 'x' : s >= 9.95 ? '10x' : s > 1 ? (s < 2 ? s.toFixed(2) : s.toFixed(1)) + 'x' : s.toFixed(2) + 'x');
// Fine −/+ steps: about 5% each, landing on tidy values (0.01 grid below 1x, 0.1 grid from 1x up), so a precise value is a
// few taps away: 1 → 1.1 → 1.2 …, 1 → 0.95 → 0.9 …, 2.8 → 3 → 3.2 …
const gridOf = x => (x < 1 - 1e-9 ? 0.01 : 0.1), tidy = x => Number(x.toFixed(2));
const stepUp = s => { let x = s * 1.05; x = tidy(Math.ceil(x / gridOf(x) - 1e-6) * gridOf(x)); if (x <= s) x = tidy(x + gridOf(x)); return Math.min(MAX, x); };
const stepDown = s => { let x = s / 1.05; x = tidy(Math.floor(x / gridOf(x) + 1e-6) * gridOf(x)); if (x >= s) x = tidy(x - gridOf(x - 1e-9)); return Math.max(MIN, x); };
const tickLabel = s => (s === 1 ? '1x' : String(s).replace(/^0\./, '.'));

// Look: shared tokens from src/ui.js (font, colours, radius, thumb, hit size). Desktop: one row. Narrow screens: a stepper row
// (label · − value +) over a full-width track, so the ticks keep room; the 1x home tick doubles as reset there.
const CSS = `
#lhg-dilation{position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:10000;box-sizing:border-box;
 display:grid;grid-template-columns:auto auto minmax(80px,1fr) auto auto auto;grid-template-areas:"lbl dn trk up val rst";align-items:center;gap:6px;
 width:min(520px,calc(100vw - 2 * var(--lhg-toggle-w, 96px) - 48px));padding:6px 10px 4px;border-radius:var(--lhg-radius);background:var(--lhg-bg);border:1px solid var(--lhg-line);
 -webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);box-shadow:0 6px 24px rgba(0,0,0,.35);
 font:var(--lhg-fs)/1.2 var(--lhg-font);color:var(--lhg-fg);touch-action:none;user-select:none;-webkit-user-select:none}
#lhg-dilation .lbl{grid-area:lbl;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;color:var(--lhg-fg-dim);letter-spacing:.02em}
#lhg-dilation .trk{grid-area:trk;position:relative;min-width:0;padding-bottom:calc(var(--lhg-fs-sm) + 6px)}
#lhg-dilation .lhg-range{display:block;width:100%;--lo:.5;--hi:.5}
#lhg-dilation .lhg-range::-webkit-slider-runnable-track{--a:calc(var(--lhg-thumb-lg) / 2 + (100% - var(--lhg-thumb-lg)) * var(--lo));--b:calc(var(--lhg-thumb-lg) / 2 + (100% - var(--lhg-thumb-lg)) * var(--hi));
 background:linear-gradient(90deg,var(--lhg-line) var(--a),var(--lhg-accent) var(--a),var(--lhg-accent) var(--b),var(--lhg-line) var(--b))}
#lhg-dilation .lhg-range::-moz-range-progress{background:transparent}
#lhg-dilation .lhg-range::-moz-range-track{background:linear-gradient(90deg,var(--lhg-line) calc(var(--lo) * 100%),var(--lhg-accent) calc(var(--lo) * 100%),var(--lhg-accent) calc(var(--hi) * 100%),var(--lhg-line) calc(var(--hi) * 100%))}
#lhg-dilation .ticks{position:absolute;left:calc(var(--lhg-thumb-lg) / 2);right:calc(var(--lhg-thumb-lg) / 2);bottom:0;height:calc(var(--lhg-fs-sm) + 8px)}
#lhg-dilation .tk{position:absolute;top:0;transform:translateX(-50%);font:var(--lhg-fs-sm)/1 var(--lhg-font);color:var(--lhg-fg-faint);background:none;border:0;
 padding:6px 5px 2px;margin:0;cursor:pointer;font-variant-numeric:tabular-nums;-webkit-tap-highlight-color:transparent}
#lhg-dilation .tk::before{content:"";position:absolute;left:50%;top:0;width:1px;height:4px;background:var(--lhg-tick)}
#lhg-dilation .tk.home{color:var(--lhg-tick-home);font-weight:600}#lhg-dilation .tk.home::before{width:2px;margin-left:-.5px;height:5px;background:var(--lhg-tick-home)}
#lhg-dilation .tk.on{color:var(--lhg-fg)}#lhg-dilation .tk:hover{color:var(--lhg-fg)}
#lhg-dilation .val{grid-area:val;min-width:3.4em;text-align:right;font-size:calc(var(--lhg-fs) + 3px);font-weight:600;font-variant-numeric:tabular-nums;color:var(--lhg-fg)}
#lhg-dilation button.fine,#lhg-dilation button.rst{font:600 calc(var(--lhg-fs) + 2px)/1 var(--lhg-font);color:var(--lhg-fg);background:rgba(255,255,255,.06);border:1px solid var(--lhg-line);
 border-radius:50%;width:var(--lhg-hit);height:var(--lhg-hit);padding:0;margin:0;cursor:pointer;-webkit-tap-highlight-color:transparent}
#lhg-dilation button.fine:hover,#lhg-dilation button.rst:hover{background:rgba(255,255,255,.14)}
#lhg-dilation button.fine:active,#lhg-dilation button.rst:active{background:var(--lhg-accent-soft)}
#lhg-dilation button:focus{outline:none}#lhg-dilation button:focus-visible{box-shadow:0 0 0 2px var(--lhg-accent)}
#lhg-dilation .dn{grid-area:dn}#lhg-dilation .up{grid-area:up}#lhg-dilation .rst{grid-area:rst;color:var(--lhg-tick-home)}
@media (max-width:640px){#lhg-dilation{bottom:calc(var(--lhg-sheet, 0px) + 12px)}}
@media (max-width:480px){#lhg-dilation{left:10px;transform:none;width:calc(100vw - 32px - var(--lhg-toggle-w, 96px));padding:4px 8px 2px;gap:0 4px;
 grid-template-columns:auto minmax(0,1fr) auto;grid-template-areas:"lbl lbl lbl" "dn val up" "trk trk trk"}
 #lhg-dilation .lbl{font-size:var(--lhg-fs-sm);line-height:1.3;overflow:visible;text-overflow:clip;text-align:center;padding-top:1px}
 #lhg-dilation .val{min-width:3.1em;text-align:center}#lhg-dilation .rst{display:none}}
`;

/** call once after window.LHG exists (and after installUrlState, so a shared s.time.speed is already applied) */
export function installDilation(LHG) {
	if (!LHG || document.getElementById('lhg-dilation')) return;
	ensureUi();
	const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
	const box = document.createElement('div'); box.id = 'lhg-dilation';
	box.innerHTML = '<span class="lbl">Time Dilation</span><button type="button" class="fine dn" title="slower (fine step)" aria-label="slower">−</button>' +
		'<div class="trk"><input type="range" class="lhg-range lg" min="0" max="' + STEPS + '" step="1" aria-label="Time Dilation"><div class="ticks">' +
		STOPS.map(t => '<button type="button" class="tk' + (t === 1 ? ' home' : '') + '" data-s="' + t + '" style="left:' + (toPos(t) / STEPS * 100) + '%" title="' + t + 'x" aria-label="' + t + 'x">' + tickLabel(t) + '</button>').join('') +
		'</div></div><button type="button" class="fine up" title="faster (fine step)" aria-label="faster">+</button>' +
		'<span class="val" aria-live="polite"></span><button type="button" class="rst" title="back to 1x" aria-label="reset to 1x">1</button>';
	document.body.appendChild(box);
	// --lhg-dock on :root = the bottom strip the bar takes (its bottom offset, which on phones includes the Studio sheet's
	// --lhg-sheet, + its own height), so the control panel ends above it. Measured from the bar itself, not innerHeight
	// (unreliable on phones while the page zooms or the URL bar moves). Written when the bar's size changes (ResizeObserver)
	// or when :root's inline style changes (the sheet writing --lhg-sheet); only an actual change is written: never per frame.
	let docked = '';
	const dock = () => { const v = Math.ceil((parseFloat(getComputedStyle(box).bottom) || 12) + box.offsetHeight) + 'px';
		if (v !== docked) { docked = v; document.documentElement.style.setProperty('--lhg-dock', v); } };
	dock(); if (typeof ResizeObserver === 'function') new ResizeObserver(dock).observe(box);
	if (typeof MutationObserver === 'function') new MutationObserver(dock).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
	const inp = box.querySelector('input'), val = box.querySelector('.val'), btn = box.querySelector('button[aria-label="reset to 1x"]'), ticks = [...box.querySelectorAll('.tk')];
	// The original piece's (dormant) mouse controller listens on window and calls preventDefault() on EVERY mousemove; a range
	// input's mouse drag is cancelled by that (touch works, it uses a different path). Stop mouse moves from leaving the bar so
	// the thumb drags on desktop; the canvas and the original listeners are untouched (they still see every move elsewhere).
	box.addEventListener('mousemove', e => e.stopPropagation());
	const cur = () => { const s = Number(LHG.get('time.speed')); return Number.isFinite(s) && s > 0 ? s : 1; };
	// accent run on the track from the 1x centre to the thumb (two custom properties; set only when the value changes)
	const fill = s => { const f = toPos(s) / STEPS; inp.style.setProperty('--lo', String(Math.min(f, .5))); inp.style.setProperty('--hi', String(Math.max(f, .5))); };
	let lit = null;   // the tick lit for the value on show (a stop), so it reads as selected
	const mark = s => { fill(s); markTick(s); };
	const markTick = s => { const t = STOPS.includes(s) ? ticks[STOPS.indexOf(s)] : null; if (t !== lit) { if (lit) lit.classList.remove('on'); if (t) t.classList.add('on'); lit = t; } };
	let shown = cur(); inp.value = String(toPos(shown)); val.textContent = fmt(shown); mark(shown);
	let want = null, raf = 0, fromSlider = false;
	const flush = () => {
		raf = 0; if (want === null) return;
		const s = want; want = null;
		if (s !== cur()) { fromSlider = true; try { LHG.set('time.speed', s); } finally { fromSlider = false; } }   // LIMITS allow 0.1..10
	};
	const request = s => { shown = s; val.textContent = fmt(s); mark(s); want = s; if (!raf) raf = requestAnimationFrame(flush); };
	let pressed = false;   // a pointer is on the thumb/track: drags snap to stops; keyboard steps do not
	inp.addEventListener('pointerdown', () => { pressed = true; }, { passive: true });
	addEventListener('pointerup', () => { pressed = false; }, { passive: true }); addEventListener('pointercancel', () => { pressed = false; }, { passive: true });
	inp.addEventListener('input', () => {
		const raw = toSpeed(Number(inp.value)), s = pressed ? snap(raw) : raw;
		if (s !== raw) inp.value = String(toPos(s));   // the thumb sits on the stop while it holds
		request(s);
	});
	const jump = s => { inp.value = String(toPos(s)); request(s); };
	for (const t of ticks) t.addEventListener('click', () => jump(Number(t.dataset.s)));
	const reset = () => jump(1);
	box.querySelector('.dn').addEventListener('click', () => jump(stepDown(shown)));
	box.querySelector('.up').addEventListener('click', () => jump(stepUp(shown)));
	btn.addEventListener('click', reset);
	inp.addEventListener('dblclick', reset);
	let lastTap = 0;   // double-tap on the bar (touch) → 1x
	box.addEventListener('pointerup', e => { if (e.pointerType === 'mouse' || e.target !== inp) return; if (e.timeStamp - lastTap < 300) reset(); lastTap = e.timeStamp; }, { passive: true });
	// keep the slider in step with time.speed changes made elsewhere (panel, API, reset, a shared link): wrap set/reset once.
	// No polling timer (timers count as pending work under the test harness).
	function sync() { const s = cur(); if (want === null && Math.abs(s - shown) > 1e-6) { shown = s; inp.value = String(toPos(s)); val.textContent = fmt(s); mark(s); } }
	const set0 = LHG.set, reset0 = LHG.reset;
	LHG.set = function (path, value, opts) { const r = set0.call(this, path, value, opts); if (!fromSlider && (path === 'time.speed' || path === 'iteration.morph')) sync(); return r; };
	LHG.reset = function (path) { const r = reset0.call(this, path); if (!path || path === 'time.speed') sync(); return r; };
	return { sync, box };
}
