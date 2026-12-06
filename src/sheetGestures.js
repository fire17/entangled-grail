// Touch / mouse gestures for a bottom sheet (the Studio sheet, src/studio.js). DOM only: never the canvas or the render path.
//   const g = attachSheetGestures(sheetEl, handleEl, { snaps, get, set, onSnap, scroller });
//   snaps()          → ascending heights in px the sheet may rest at (e.g. [0, peek, half, full]); read at each gesture start
//   get()            → the sheet's current visible height in px
//   set(px, { dragging }) → the owner applies the height (and writes --lhg-sheet); dragging = true while a finger/mouse holds
//                      it (apply without a transition), false for the final snap (animate)
//   onSnap(i, px)    → called once after a release, keyboard step or snapTo() with the chosen snap
//   scroller         → optional: the sheet's scrolling content. A drag that starts in it moves the sheet when the sheet is
//                      not yet at its top snap, or when the content is scrolled to the top and the drag goes down; otherwise
//                      the content scrolls natively.
// Behaviour: the handle drags with any pointer. On release, a flick (faster than 500 px/s) goes to the next snap in its
// direction; a slower release goes to the snap nearest to where the motion would carry it (position + velocity × 0.2 s). Above the
// top snap and below 0 the sheet resists (rubber band). Tap on the handle: next snap up, or back to the first open snap from
// the top. Keyboard on the handle: ↑/↓ one snap, Home/End first/last, Enter/Space like a tap.
// Cost: nothing while idle. While dragging, at most one set() per animation frame (moves are coalesced).
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is part of a study derived from it, see NOTICE.md

const FLICK_S = 0.2, FLICK_V = 0.5, SLOP = 6, TAP_MS = 250;   // FLICK_V in px/ms (500 px/s)

export function attachSheetGestures(sheet, handle, opts) {
	const { snaps, get, set, onSnap = () => {}, scroller = null } = opts;
	handle.style.touchAction = 'none';
	if (!handle.hasAttribute('tabindex') && handle.tagName !== 'BUTTON') handle.tabIndex = 0;
	handle.setAttribute('role', handle.getAttribute('role') || 'slider');
	handle.setAttribute('aria-orientation', 'vertical');

	let drag = null, raf = 0, want = null;
	const flush = () => { raf = 0; if (want !== null) { const h = want; want = null; set(h, { dragging: true }); } };
	const request = h => { want = h; if (!raf) raf = requestAnimationFrame(flush); };
	const rubber = (h, lo, hi) => (h > hi ? hi + (h - hi) / 3 : h < lo ? lo - (lo - h) / 3 : h);
	const nearest = (list, h) => { let k = 0; for (let i = 1; i < list.length; i++) if (Math.abs(list[i] - h) < Math.abs(list[k] - h)) k = i; return k; };
	const aria = () => { const s = snaps(), k = nearest(s, get()); handle.setAttribute('aria-valuemin', '0'); handle.setAttribute('aria-valuemax', String(s.length - 1)); handle.setAttribute('aria-valuenow', String(k)); };
	function snapTo(i) {
		const s = snaps(); if (!s.length) return;
		const k = Math.max(0, Math.min(s.length - 1, i));
		if (raf) { cancelAnimationFrame(raf); raf = 0; want = null; }
		set(s[k], { dragging: false }); onSnap(k, s[k]); aria();
	}

	function begin(y, t, id, el) {
		const s = snaps();
		drag = { y0: y, h0: get(), y, t, v: 0, id, el, s, start: nearest(s, get()), t0: t, moved: false };
	}
	function move(y, t) {
		const d = drag; const dt = Math.max(1, t - d.t);
		const v = (d.y - y) / dt;                         // px/ms, positive = sheet grows (finger moves up)
		d.v = d.v * 0.6 + v * 0.4; d.y = y; d.t = t;
		if (Math.abs(y - d.y0) > SLOP) d.moved = true;
		request(rubber(d.h0 + (d.y0 - y), d.s[0], d.s[d.s.length - 1]));
	}
	function end(t) {
		const d = drag; drag = null; if (!d) return;
		if (raf) { cancelAnimationFrame(raf); raf = 0; want = null; }
		if (!d.moved && t - d.t0 < TAP_MS && d.el === handle) { tap(); return; }
		if (t - d.t > 80) d.v = 0;                       // held still before letting go: no flick
		const s = d.s, h = d.h0 + (d.y0 - d.y);
		let k;
		if (d.v > FLICK_V) { k = s.findIndex(x => x > h + 1); if (k < 0) k = s.length - 1; }          // flick up: the next snap above
		else if (d.v < -FLICK_V) { k = -1; for (let i = 0; i < s.length; i++) if (s[i] < h - 1) k = i; if (k < 0) k = 0; }   // flick down: the next below
		else k = nearest(s, h + d.v * 1000 * FLICK_S);   // slow release: where the motion would carry it
		snapTo(k);
	}
	function tap() { const s = snaps(), k = nearest(s, get()); snapTo(k < s.length - 1 ? k + 1 : (s[0] === 0 && s.length > 1 ? 1 : 0)); }

	// handle: pointer events (mouse, touch, pen); captured so the drag keeps going outside the handle
	handle.addEventListener('pointerdown', e => {
		if (e.button > 0 || drag) return;
		begin(e.clientY, e.timeStamp, e.pointerId, handle);
		try { handle.setPointerCapture(e.pointerId); } catch (_) {}
	});
	handle.addEventListener('pointermove', e => { if (drag && drag.id === e.pointerId) move(e.clientY, e.timeStamp); });
	const up = e => { if (drag && drag.id === e.pointerId) end(e.timeStamp); };
	handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
	handle.addEventListener('click', e => e.preventDefault());   // the tap is handled on pointerup (a button's own click would double it)
	handle.addEventListener('keydown', e => {
		const s = snaps(), k = nearest(s, get());
		const to = { ArrowUp: k + 1, ArrowDown: k - 1, Home: 0, End: s.length - 1, PageUp: k + 1, PageDown: k - 1 }[e.key];
		if (to !== undefined) { e.preventDefault(); snapTo(to); } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(); }
	});

	// scrolling content: touch events (a native pan can't be taken over through pointer events once it has started)
	if (scroller) {
		let pend = null;
		scroller.addEventListener('touchstart', e => { if (drag || e.touches.length !== 1) { pend = null; return; } const p = e.touches[0]; pend = { x: p.clientX, y: p.clientY, t: e.timeStamp, id: p.identifier }; }, { passive: true });
		scroller.addEventListener('touchmove', e => {
			const p = [...e.changedTouches].find(q => (drag ? q.identifier === drag.id : pend && q.identifier === pend.id)); if (!p) return;
			if (!drag && pend) {
				const dx = p.clientX - pend.x, dy = p.clientY - pend.y;
				if (Math.hypot(dx, dy) < SLOP) return;
				const s = snaps(), atTop = get() >= s[s.length - 1] - 1;
				if (Math.abs(dy) > Math.abs(dx) && (!atTop || (dy > 0 && scroller.scrollTop <= 0))) { begin(pend.y, pend.t, p.identifier, scroller); }
				pend = null; if (!drag) return;
			}
			if (drag && drag.el === scroller) { e.preventDefault(); move(p.clientY, e.timeStamp); }
		}, { passive: false });
		const tend = e => { if (drag && drag.el === scroller && [...e.changedTouches].some(q => q.identifier === drag.id)) end(e.timeStamp); pend = null; };
		scroller.addEventListener('touchend', tend); scroller.addEventListener('touchcancel', tend);
	}
	aria();
	return { snapTo, dragging: () => !!drag };
}
