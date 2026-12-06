// "Time Dilation" slider: a slim always-visible bar at the bottom of the three pages. Centre = 1x, logarithmic from 0.1x
// (left) to 10x (right), so equal travel = equal ratio. Drives the existing LHG path `time.speed` through LHG.set, so the
// shareable URL (src/urlstate.js) records it as s.time.speed and a link opens at that speed.
// Cost: none per frame. The slider only changes a number: input events are coalesced to one LHG.set per animation frame
// (one rAF scheduled only while the thumb moves), the label is updated with textContent, no layout reads.
// At 1x nothing is set: the clock hook is removed and the page runs its original time path.
// Its own element is a sibling of the canvas, so its touches never reach the view gestures (src/view.js only reacts to
// events whose target is the canvas).
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is part of a study derived from it, see NOTICE.md
const MIN = 0.1, MAX = 10, STEPS = 1000;                       // input range 0..1000 → 10^(-1 + 2·v/1000)
const toSpeed = v => Math.pow(10, -1 + 2 * v / STEPS);
const toPos = s => Math.round((Math.log10(Math.min(MAX, Math.max(MIN, s))) + 1) / 2 * STEPS);
// Marked stops: the thumb snaps to a stop while a pointer drags within SNAP decades of it (±12%, 2.5% of the track); values
// in between stay free. Keyboard steps never snap (a snap would trap the arrow keys on a stop). 1x is the home stop.
const STOPS = [0.1, 0.25, 0.5, 1, 2, 4, 10], SNAP = 0.05;
const snap = s => { const l = Math.log10(s); for (const t of STOPS) if (Math.abs(l - Math.log10(t)) < SNAP) return t; return s; };
const fmt = s => (STOPS.includes(s) ? s + 'x' : s >= 9.95 ? '10x' : s > 1 ? (s < 2 ? s.toFixed(2) : s.toFixed(1)) + 'x' : s.toFixed(2) + 'x');
const tickLabel = s => (s === 1 ? '1x' : String(s).replace(/^0\./, '.'));

const CSS = `
#lhg-dilation{position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:10000;display:flex;align-items:center;gap:8px;
 width:min(420px,calc(100vw - 150px));padding:6px 10px;border-radius:18px;background:rgba(18,18,22,.72);border:1px solid rgba(255,255,255,.14);
 font:12px system-ui,-apple-system,sans-serif;color:#ece8de;touch-action:none;user-select:none;-webkit-user-select:none}
#lhg-dilation .lbl{white-space:nowrap;color:#b9b3a6;letter-spacing:.02em}
#lhg-dilation .trk{position:relative;flex:1;min-width:60px;padding-bottom:13px}
#lhg-dilation input[type=range]{display:block;width:100%;height:24px;margin:0;accent-color:#e0a23a;background:none}
#lhg-dilation .ticks{position:absolute;left:8px;right:8px;bottom:0;height:15px}
#lhg-dilation .tk{position:absolute;top:0;transform:translateX(-50%);font:9px/1 system-ui,-apple-system,sans-serif;color:#857f73;background:none;border:0;
 padding:5px 4px 1px;margin:0;width:auto;height:auto;cursor:pointer;font-variant-numeric:tabular-nums}
#lhg-dilation .tk::before{content:"";position:absolute;left:50%;top:0;width:1px;height:4px;background:rgba(236,232,222,.45)}
#lhg-dilation .tk.home{color:#e0a23a;font-weight:600}#lhg-dilation .tk.home::before{width:2px;margin-left:-.5px;height:5px;background:#e0a23a}
#lhg-dilation .tk.on{color:#ece8de}
#lhg-dilation .val{min-width:40px;text-align:right;font-variant-numeric:tabular-nums}
#lhg-dilation button{font:inherit;color:#ece8de;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.18);border-radius:10px;
 width:22px;height:22px;padding:0;line-height:20px;cursor:pointer}
@media (max-width:480px){#lhg-dilation{left:10px;transform:none;width:calc(100vw - 132px);padding:4px 8px 5px;gap:2px 6px;flex-wrap:wrap;border-radius:14px}
 #lhg-dilation .lbl{flex-basis:100%;font-size:11px;line-height:1.2}#lhg-dilation input[type=range]{height:24px}}
`;

/** call once after window.LHG exists (and after installUrlState, so a shared s.time.speed is already applied) */
export function installDilation(LHG) {
	if (!LHG || document.getElementById('lhg-dilation')) return;
	const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
	const box = document.createElement('div'); box.id = 'lhg-dilation';
	box.innerHTML = '<span class="lbl">Time Dilation</span><div class="trk"><input type="range" min="0" max="' + STEPS + '" step="1" aria-label="Time Dilation"><div class="ticks">' +
		STOPS.map(t => '<button type="button" class="tk' + (t === 1 ? ' home' : '') + '" data-s="' + t + '" style="left:' + (toPos(t) / STEPS * 100) + '%" title="' + t + 'x" aria-label="' + t + 'x">' + tickLabel(t) + '</button>').join('') +
		'</div></div><span class="val"></span><button title="back to 1x" aria-label="reset to 1x">1</button>';
	document.body.appendChild(box);
	const inp = box.querySelector('input'), val = box.querySelector('.val'), btn = box.querySelector('button[aria-label="reset to 1x"]'), ticks = [...box.querySelectorAll('.tk')];
	// The original piece's (dormant) mouse controller listens on window and calls preventDefault() on EVERY mousemove; a range
	// input's mouse drag is cancelled by that (touch works, it uses a different path). Stop mouse moves from leaving the bar so
	// the thumb drags on desktop; the canvas and the original listeners are untouched (they still see every move elsewhere).
	box.addEventListener('mousemove', e => e.stopPropagation());
	const cur = () => { const s = Number(LHG.get('time.speed')); return Number.isFinite(s) && s > 0 ? s : 1; };
	let lit = null;   // the tick lit for the value on show (a stop), so it reads as selected
	const mark = s => { const t = STOPS.includes(s) ? ticks[STOPS.indexOf(s)] : null; if (t !== lit) { if (lit) lit.classList.remove('on'); if (t) t.classList.add('on'); lit = t; } };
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
	btn.addEventListener('click', reset);
	inp.addEventListener('dblclick', reset);
	let lastTap = 0;   // double-tap on the bar (touch) → 1x
	box.addEventListener('pointerup', e => { if (e.pointerType === 'mouse' || e.target.closest('.tk')) return; if (e.timeStamp - lastTap < 300) reset(); lastTap = e.timeStamp; }, { passive: true });
	// keep the slider in step with time.speed changes made elsewhere (panel, API, reset, a shared link): wrap set/reset once.
	// No polling timer (timers count as pending work under the test harness).
	function sync() { const s = cur(); if (want === null && Math.abs(s - shown) > 1e-6) { shown = s; inp.value = String(toPos(s)); val.textContent = fmt(s); mark(s); } }
	const set0 = LHG.set, reset0 = LHG.reset;
	LHG.set = function (path, value, opts) { const r = set0.call(this, path, value, opts); if (!fromSlider && (path === 'time.speed' || path === 'iteration.morph')) sync(); return r; };
	LHG.reset = function (path) { const r = reset0.call(this, path); if (!path || path === 'time.speed') sync(); return r; };
	return { sync, box };
}
