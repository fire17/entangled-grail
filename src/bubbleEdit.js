// Edit a bubble's text in place (multi page). Open it by:
//   · double-click / double-tap a bubble, or
//   · the "Edit text" pill that appears just below a selected bubble (exactly one bubble selected).
// A small field opens at the bubble: Enter (or Done) applies through LHG.set('bubbles.<id>.text', …), Escape / Cancel
// or a tap outside closes it without changing anything. Phones: the field sits in the visible viewport above the
// keyboard (visualViewport), with a 16 px font so the browser does not zoom. Text is capped at 60 characters.
// Relies on LHG.select (src/orbSelect.js) for the selection and window.__LHG_ORBSEL.bubbleAt / screenOf for hit-testing
// and placement. DOM only, never the canvas; one animation-frame loop runs only while the pill or the field is shown.
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is part of a study derived from it, see NOTICE.md
import { ensureUi } from './ui.js';

const MAX = 60, DOUBLE_MS = 320, DOUBLE_PX = 24;

const CSS = `
#lhg-bedit-pill{position:fixed;left:0;top:0;z-index:10003;transform:translate(-50%,0);height:36px;padding:0 14px;border-radius:18px;
 border:.5px solid var(--lhg-hairline,rgba(255,255,255,.14));background:var(--lhg-material,rgba(30,30,34,.56));
 -webkit-backdrop-filter:blur(var(--lhg-material-blur,24px)) saturate(1.3);backdrop-filter:blur(var(--lhg-material-blur,24px)) saturate(1.3);
 color:var(--lhg-fg,#ece8de);font:500 14px/1 var(--lhg-font,system-ui,-apple-system,sans-serif);cursor:pointer;-webkit-tap-highlight-color:transparent;
 box-shadow:0 8px 24px -10px rgba(0,0,0,.6);opacity:0;pointer-events:none;transition:opacity var(--lhg-dur,220ms) var(--lhg-ease,ease)}
#lhg-bedit-pill.on{opacity:1;pointer-events:auto}
@media (hover:hover){#lhg-bedit-pill:hover{background:var(--lhg-fill-hover,rgba(255,255,255,.14))}}
#lhg-bedit-pill:focus{outline:none}#lhg-bedit-pill:focus-visible{box-shadow:0 0 0 2px var(--lhg-accent,#e0a23a)}
@media (pointer:coarse){#lhg-bedit-pill{height:44px;border-radius:22px;padding:0 18px;font-size:15px}}
#lhg-bedit{position:fixed;left:0;top:0;z-index:10004;transform:translate(-50%,-50%);display:flex;align-items:center;gap:6px;box-sizing:border-box;
 width:min(340px,calc(100vw - 24px));padding:6px 6px 6px 14px;border-radius:var(--lhg-radius-lg,22px);
 border:.5px solid var(--lhg-hairline,rgba(255,255,255,.14));background:var(--lhg-material,rgba(30,30,34,.56));
 -webkit-backdrop-filter:blur(var(--lhg-material-blur,24px)) saturate(1.3);backdrop-filter:blur(var(--lhg-material-blur,24px)) saturate(1.3);
 box-shadow:var(--lhg-shadow,0 24px 60px -12px rgba(0,0,0,.55));font-family:var(--lhg-font,system-ui,-apple-system,sans-serif)}
#lhg-bedit[hidden]{display:none}
#lhg-bedit input{flex:1;min-width:0;height:40px;border:0;background:none;color:var(--lhg-fg,#ece8de);font:500 16px/1.2 var(--lhg-font,system-ui,-apple-system,sans-serif);
 letter-spacing:-.01em;outline:none;caret-color:var(--lhg-accent,#e0a23a)}
#lhg-bedit input::placeholder{color:var(--lhg-fg-faint,#857f73)}
#lhg-bedit input::selection{background:var(--lhg-accent-soft,rgba(224,162,58,.32))}
#lhg-bedit button{flex:none;height:40px;padding:0 14px;border-radius:20px;border:0;font:600 14px/1 var(--lhg-font,system-ui,-apple-system,sans-serif);cursor:pointer;-webkit-tap-highlight-color:transparent}
#lhg-bedit .ok{background:var(--lhg-accent,#e0a23a);color:var(--lhg-on-accent,#1b1406)}
#lhg-bedit .no{background:none;color:var(--lhg-fg-dim,#b9b3a6);padding:0 10px}
#lhg-bedit button:focus{outline:none}#lhg-bedit button:focus-visible{box-shadow:0 0 0 2px var(--lhg-accent,#e0a23a)}
@media (pointer:coarse){#lhg-bedit input,#lhg-bedit button{height:44px}}
@media (prefers-reduced-motion:reduce){#lhg-bedit-pill{transition:none}}
`;

export function installBubbleEdit(LHG) {
	if (!LHG || !LHG.select || document.getElementById('lhg-bedit')) return null;
	const SEL = () => window.__LHG_ORBSEL || null;
	const keys = () => { try { return LHG.select.keys ? LHG.select.keys() : []; } catch (e) { return []; } };
	const textOf = id => { try { const t = LHG.get(`bubbles.${id}.text`); return typeof t === 'string' ? t : ''; } catch (e) { return ''; } };
	ensureUi();
	const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);

	const pill = document.createElement('button'); pill.type = 'button'; pill.id = 'lhg-bedit-pill'; pill.textContent = 'Edit text'; pill.tabIndex = -1;
	pill.addEventListener('mousemove', e => e.stopPropagation());   // the original piece's controller cancels window mousemoves
	const box = document.createElement('form'); box.id = 'lhg-bedit'; box.hidden = true; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Bubble text');
	box.innerHTML = `<input type="text" enterkeyhint="done" autocomplete="off" autocapitalize="sentences" spellcheck="false" maxlength="${MAX}" placeholder="Text for this bubble" aria-label="Bubble text">` +
		'<button type="button" class="no">Cancel</button><button type="submit" class="ok">Done</button>';
	box.addEventListener('mousemove', e => e.stopPropagation());
	document.body.append(pill, box);
	const input = box.querySelector('input');

	// ---- the one selected bubble (pill) and the open field follow it each frame while shown
	let editing = null, raf = 0;
	const single = () => { const k = keys(); return k.length === 1 && k[0].startsWith('bubble:') ? k[0].slice(7) : null; };
	function place() {
		raf = 0;
		const S = SEL(), vv = window.visualViewport;
		const vw = vv ? vv.width : document.documentElement.clientWidth, vh = vv ? vv.height : document.documentElement.clientHeight;
		const ox = vv ? vv.offsetLeft : 0, oy = vv ? vv.offsetTop : 0;
		const clampX = (x, half) => Math.min(ox + vw - half - 12, Math.max(ox + half + 12, x));
		if (editing !== null) {
			const p = S && S.screenOf('bubble:' + editing);
			const half = box.offsetWidth / 2, h = box.offsetHeight;
			let x = p ? p.x : ox + vw / 2, y = p ? p.y : oy + vh / 2;
			y = Math.min(oy + vh - h / 2 - 12, Math.max(oy + h / 2 + 12, y));   // stays in the visible part (above a phone keyboard)
			box.style.left = clampX(x, half).toFixed(1) + 'px'; box.style.top = y.toFixed(1) + 'px';
			raf = requestAnimationFrame(place); return;
		}
		const id = single(), p = id !== null && S && S.screenOf('bubble:' + id);
		pill.classList.toggle('on', !!p);
		if (p) {
			const half = pill.offsetWidth / 2;
			const y = Math.min(oy + vh - pill.offsetHeight - 12, p.y + p.r + 10);
			pill.style.left = clampX(p.x, half).toFixed(1) + 'px'; pill.style.top = y.toFixed(1) + 'px';
			raf = requestAnimationFrame(place);
		}
	}
	const kick = () => { if (!raf) raf = requestAnimationFrame(place); };

	function open(id) {
		if (id === null || id === undefined) return;
		editing = String(id); pill.classList.remove('on');
		input.value = textOf(editing); box.hidden = false; kick();
		input.focus({ preventScroll: true }); input.select();
	}
	function close() { editing = null; box.hidden = true; input.blur(); kick(); }
	function apply() {
		if (editing === null) return;
		const id = editing, t = input.value.trim().slice(0, MAX);
		close();
		if (t !== textOf(id)) { const r = LHG.set(`bubbles.${id}.text`, t); if (r && r.ok === false) console.warn('LHG bubbles text', r.error); }
	}
	box.addEventListener('submit', e => { e.preventDefault(); apply(); });
	box.querySelector('.no').addEventListener('click', close);
	input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); close(); } });   // keys stay in the field (no page shortcuts)
	pill.addEventListener('click', () => open(single()));
	addEventListener('pointerdown', e => { if (editing !== null && !box.contains(e.target)) close(); }, { capture: true, passive: true });   // tap outside: cancel
	addEventListener('resize', kick, { passive: true });
	if (window.visualViewport) { visualViewport.addEventListener('resize', kick, { passive: true }); visualViewport.addEventListener('scroll', kick, { passive: true }); }

	// ---- double-click / double-tap on a bubble (the canvas only). The view (src/view.js) resets the camera on a
	// double-click / double-tap of the canvas; over a bubble that reset is suppressed here (capture phase, before the view).
	let last = null, dbl = null;
	const canvasOf = () => document.querySelector('canvas');
	const bubbleUnder = e => { const S = SEL(), id = S && S.bubbleAt(e.clientX, e.clientY); return id === undefined ? null : id; };
	const near = (e, p) => p && e.timeStamp - p.t < DOUBLE_MS && Math.hypot(e.clientX - p.x, e.clientY - p.y) < DOUBLE_PX;
	addEventListener('pointerdown', e => {   // second tap of a double-tap on a bubble: keep it from the view (no reset, no drag)
		if (!e.isPrimary || e.target !== canvasOf()) return;
		const id = bubbleUnder(e);
		if (id !== null && last && last.id === id && near(e, last)) { dbl = id; if (e.pointerType !== 'mouse') e.stopImmediatePropagation(); }
	}, { capture: true });
	addEventListener('pointerup', e => {
		if (!e.isPrimary || e.target !== canvasOf()) return;
		if (dbl !== null) { const id = dbl; dbl = null; last = null; setTimeout(() => open(id), 0); return; }   // after the selection settles
		const id = bubbleUnder(e);
		last = id === null ? null : { id, t: e.timeStamp, x: e.clientX, y: e.clientY };
	}, { capture: true, passive: true });
	addEventListener('dblclick', e => { if (e.target === canvasOf() && bubbleUnder(e) !== null) e.stopImmediatePropagation(); }, { capture: true });   // mouse: no camera reset

	try { LHG.select.on(kick); } catch (e) {}
	kick();
	return { open, close };
}
