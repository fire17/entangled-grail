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
const snap = s => (Math.abs(Math.log10(s)) < 0.012 ? 1 : s); // within ±2.8% of 1x snaps to exactly 1 (detent at the centre)
const fmt = s => (s === 1 ? '1x' : s >= 9.95 ? '10x' : s > 1 ? (s < 2 ? s.toFixed(2) : s.toFixed(1)) + 'x' : s.toFixed(2) + 'x');

const CSS = `
#lhg-dilation{position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:10000;display:flex;align-items:center;gap:8px;
 width:min(420px,calc(100vw - 150px));padding:6px 10px;border-radius:18px;background:rgba(18,18,22,.72);border:1px solid rgba(255,255,255,.14);
 font:12px system-ui,-apple-system,sans-serif;color:#ece8de;touch-action:none;user-select:none;-webkit-user-select:none}
#lhg-dilation .lbl{white-space:nowrap;color:#b9b3a6;letter-spacing:.02em}
#lhg-dilation input{flex:1;min-width:60px;height:28px;margin:0;accent-color:#e0a23a;background:none}
#lhg-dilation .val{min-width:40px;text-align:right;font-variant-numeric:tabular-nums}
#lhg-dilation button{font:inherit;color:#ece8de;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.18);border-radius:10px;
 width:22px;height:22px;padding:0;line-height:20px;cursor:pointer}
@media (max-width:480px){#lhg-dilation{left:10px;transform:none;width:calc(100vw - 132px);padding:4px 8px 5px;gap:2px 6px;flex-wrap:wrap;border-radius:14px}
 #lhg-dilation .lbl{flex-basis:100%;font-size:11px;line-height:1.2}#lhg-dilation input{height:26px}}
`;

/** call once after window.LHG exists (and after installUrlState, so a shared s.time.speed is already applied) */
export function installDilation(LHG) {
	if (!LHG || document.getElementById('lhg-dilation')) return;
	const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
	const box = document.createElement('div'); box.id = 'lhg-dilation';
	box.innerHTML = '<span class="lbl">Time Dilation</span><input type="range" min="0" max="' + STEPS + '" step="1" aria-label="Time Dilation"><span class="val"></span><button title="back to 1x" aria-label="reset to 1x">1</button>';
	document.body.appendChild(box);
	const inp = box.querySelector('input'), val = box.querySelector('.val'), btn = box.querySelector('button');
	// The original piece's (dormant) mouse controller listens on window and calls preventDefault() on EVERY mousemove; a range
	// input's mouse drag is cancelled by that (touch works, it uses a different path). Stop mouse moves from leaving the bar so
	// the thumb drags on desktop; the canvas and the original listeners are untouched (they still see every move elsewhere).
	box.addEventListener('mousemove', e => e.stopPropagation());
	const cur = () => { const s = Number(LHG.get('time.speed')); return Number.isFinite(s) && s > 0 ? s : 1; };
	let shown = cur(); inp.value = String(toPos(shown)); val.textContent = fmt(shown);
	let want = null, raf = 0, fromSlider = false;
	const flush = () => {
		raf = 0; if (want === null) return;
		const s = want; want = null;
		if (s !== cur()) { fromSlider = true; try { LHG.set('time.speed', s); } finally { fromSlider = false; } }   // LIMITS allow 0.1..10
	};
	const request = s => { shown = s; val.textContent = fmt(s); want = s; if (!raf) raf = requestAnimationFrame(flush); };
	inp.addEventListener('input', () => request(snap(toSpeed(Number(inp.value)))));
	inp.addEventListener('change', () => { const s = snap(toSpeed(Number(inp.value))); if (s === 1) inp.value = String(STEPS / 2); });
	const reset = () => { inp.value = String(STEPS / 2); request(1); };
	btn.addEventListener('click', reset);
	inp.addEventListener('dblclick', reset);
	let lastTap = 0;   // double-tap on the bar (touch) → 1x
	box.addEventListener('pointerup', e => { if (e.pointerType === 'mouse') return; if (e.timeStamp - lastTap < 300) reset(); lastTap = e.timeStamp; }, { passive: true });
	// keep the slider in step with time.speed changes made elsewhere (panel, API, reset, a shared link): wrap set/reset once.
	// No polling timer (timers count as pending work under the test harness).
	function sync() { const s = cur(); if (want === null && Math.abs(s - shown) > 1e-6) { shown = s; inp.value = String(toPos(s)); val.textContent = fmt(s); } }
	const set0 = LHG.set, reset0 = LHG.reset;
	LHG.set = function (path, value, opts) { const r = set0.call(this, path, value, opts); if (!fromSlider && (path === 'time.speed' || path === 'iteration.morph')) sync(); return r; };
	LHG.reset = function (path) { const r = reset0.call(this, path); if (!path || path === 'time.speed') sync(); return r; };
	return { sync, box };
}
