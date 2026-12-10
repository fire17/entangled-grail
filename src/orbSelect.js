// Selection + direct manipulation on the multi page (orbs and bubbles), in the normal UI (no dev panel needed).
//   Tap / click an orb or a bubble → select it (only it).
//   Shift-click / long-press       → add it to the selection (or take it out again).
//   Tap empty space                → clear the selection.
//   Drag an orb                    → it joins the selection if it was not in it, and the selected ORBS move with the pointer
//                                    (touch and mouse) through LHG.set('orbs.K.pos'), so the URL state and every listener see it.
//   Drag a bubble                  → the bubble's own drag (space/space.js), unchanged; the bubble joins the selection too.
//   Drag empty space               → the camera orbits (src/view.js), unchanged.
// It is src/view.js's `claim` hook on this page, in the order bubble → orb → camera: a press on a bubble is handed to the
// bubble drag (wrapped, so a tap also selects the bubble), a press near an orb is handled here, anything else goes to the
// camera. Orb grab rule as in multi/orbsPanel.js (nearest orb within max(80, size·0.3) px), bubble grab rule as in
// space/space.js (within 1.15 × its radius), both measured on screen so they hold while the view is rotated or zoomed.
// While the dev panel's Orbs section is open, orbs keep that panel's own drag (no double moves); bubbles are unaffected.
// The selection shows as thin rings (DOM overlay, never the canvas), placed by one animation-frame loop that runs only
// while something is selected (bubbles drift, so their rings follow).
// Public: LHG.select = {
//   ids()        → selected ORB ids (numbers; unchanged contract, the Studio's orb actions use it),
//   keys()       → every selected thing as 'orb:<id>' / 'bubble:<id>',
//   bubbles()    → selected bubble ids,
//   on(cb)       → off(); cb(orbIds, keys) after every change,
//   set(list)    → replace the selection (numbers = orbs; or 'orb:<id>' / 'bubble:<id>'),
//   clear() }
// window.__LHG_ORBSEL = { claim, bubbleAt(x, y) → id|null, screenOf(key) → {x, y, r}|null } for the page and src/bubbleEdit.js.
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is part of a study derived from it, see NOTICE.md

const TAP_PX = 6, TAP_MS = 350, LONG_MS = 450;

const CSS = `
#lhg-orbsel{position:fixed;inset:0;z-index:5;pointer-events:none;overflow:hidden}
#lhg-orbsel i{position:absolute;left:0;top:0;width:100px;height:100px;margin:-50px 0 0 -50px;border-radius:50%;box-sizing:border-box;
 border:1.5px solid rgba(236,232,222,.9);box-shadow:0 0 0 5px rgba(224,162,58,.16),0 0 24px rgba(224,162,58,.22);
 opacity:0;transition:opacity var(--lhg-dur,220ms) var(--lhg-ease,ease);will-change:transform}
#lhg-orbsel i.on{opacity:1}
#lhg-orbsel i.grab{border-color:var(--lhg-accent,#e0a23a)}
@media (prefers-reduced-motion:reduce){#lhg-orbsel i{transition:none}}
`;

const OK = id => 'orb:' + id, BK = id => 'bubble:' + id;
// numbers and bare digit strings are orb ids (the original contract); otherwise 'orb:<id>' / 'bubble:<id>'
function parseKey(k) {
	if (typeof k === 'number' || /^\d+$/.test(String(k))) return OK(Number(k));
	const m = /^(orb|bubble):(.+)$/.exec(String(k)); if (!m) return null;
	return m[1] === 'orb' ? OK(Number(m[2])) : BK(m[2]);
}

export function installOrbSelect(LHG) {
	if (!LHG || !LHG.orbs || window.__LHG_ORBSEL) return null;
	const sel = new Set(), subs = new Set();
	const view = () => LHG.view || window.__LHG_VIEW;
	const space = () => window.__LHG_SPACE || null;
	const list = () => { try { return LHG.orbs.list() || []; } catch (e) { return []; } };
	const blist = () => { try { const s = space(); return (s && s.bubbles && s.bubbles.list && s.bubbles.list()) || []; } catch (e) { return []; } };
	const orbIds = () => [...sel].filter(k => k.startsWith('orb:')).map(k => Number(k.slice(4)));
	const bubbleIds = () => [...sel].filter(k => k.startsWith('bubble:')).map(k => k.slice(7));
	const emit = () => { const ids = orbIds(), keys = [...sel]; for (const cb of subs) { try { cb(ids, keys); } catch (e) { console.warn('LHG.select listener', e); } } draw(); };
	const devPanelOpen = () => { const o = document.getElementById('lhg-orbs'), p = document.getElementById('lhg-panel'); return !!(o && p && !p.classList.contains('hidden')); };

	// world (CSS px, before the view) → screen; s = the view's scale at that point
	const toScreen = o => { const v = view(); if (v && v.project && v.isIdentity && !v.isIdentity()) { const q = v.project({ x: o.x, y: o.y }); return { x: q.x, y: q.y, s: q.s }; } return { x: o.x, y: o.y, s: 1 }; };
	const bScreen = b => { const v = view(); if (v && v.project) { const q = v.project(b.pos); return { x: q.x, y: q.y, s: q.s }; } return { x: b.pos.x, y: b.pos.y, s: 1 }; };   // bubbles have depth
	// screen delta → world delta (the view plane), for dragging
	const toWorld = (dx, dy) => { const v = view(); if (v && v.unproject && v.isIdentity && !v.isIdentity()) { const w = v.unproject(dx, dy); return [w.x, w.y]; } return [dx, dy]; };
	const reach = o => Math.max(80, (o.size || 0) * .3);
	function hit(x, y) {
		let best = null, bd = 1e9;
		for (const o of list()) { if (o.removing || o.vis < .05) continue; const p = toScreen(o), d = Math.hypot(x - p.x, y - p.y); if (d < reach(o) * p.s && d < bd) { bd = d; best = o; } }
		return best;
	}
	function bubbleAt(x, y) {   // the rule of space/space.js pick()
		let best = null, bd = Infinity;
		for (const b of blist()) { if (!(b.vis >= .3)) continue; const q = bScreen(b), d = Math.hypot(q.x - x, q.y - y); if (d < b.radius * q.s * 1.15 && d < bd) { bd = d; best = b; } }
		return best ? best.id : null;
	}
	function screenOf(key) {
		const k = parseKey(key); if (!k) return null;
		if (k.startsWith('bubble:')) { const b = blist().find(q => BK(q.id) === k); if (!b) return null; const q = bScreen(b); return { x: q.x, y: q.y, r: b.radius * q.s }; }
		const o = list().find(q => OK(q.id) === k); if (!o) return null; const p = toScreen(o); return { x: p.x, y: p.y, r: reach(o) * p.s };
	}
	const exists = k => (k.startsWith('bubble:') ? blist().some(b => BK(b.id) === k) : list().some(o => OK(o.id) === k && !o.removing));

	// ---- rings: one DOM element per selected thing, placed each animation frame while the selection is not empty
	const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
	const layer = document.createElement('div'); layer.id = 'lhg-orbsel'; layer.setAttribute('aria-hidden', 'true'); document.body.appendChild(layer);
	const rings = new Map(); let raf = 0, grabbed = null;
	function frame() {
		raf = 0;
		const orbs = new Map(list().map(o => [OK(o.id), o])), bubs = new Map(blist().map(b => [BK(b.id), b]));
		let pruned = false;
		for (const k of [...sel]) { const o = orbs.get(k); if (!bubs.has(k) && (!o || o.removing)) { sel.delete(k); pruned = true; } }
		for (const [k, el] of rings) if (!sel.has(k)) { el.remove(); rings.delete(k); }
		for (const k of sel) {
			let el = rings.get(k);
			if (!el) { el = document.createElement('i'); layer.appendChild(el); rings.set(k, el); requestAnimationFrame(() => el.classList.add('on')); }
			let p, d;
			if (bubs.has(k)) { const b = bubs.get(k); p = bScreen(b); d = b.radius * 2.24 * p.s / 100; }
			else { const o = orbs.get(k); p = toScreen(o); d = reach(o) * 2 * p.s / 100; }
			el.style.transform = `translate3d(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px,0) scale(${d.toFixed(3)})`;
			el.style.borderWidth = (1.5 / Math.max(.2, d)).toFixed(2) + 'px';   // keep the ring hairline-thin at any size
			el.classList.toggle('grab', k === grabbed);
		}
		if (pruned) emit();
		if (sel.size && !raf) raf = requestAnimationFrame(frame);   // one loop only (emit() may already have scheduled it)
	}
	const draw = () => { if (!raf) raf = requestAnimationFrame(frame); };

	// ---- input (view.js claim hook + a tap-on-empty watcher)
	let shift = false, claimed = false, down = null;
	addEventListener('mousedown', e => { shift = e.shiftKey; }, { capture: true, passive: true });   // runs before view.js's own mousedown
	const canvasOf = () => document.querySelector('canvas');
	addEventListener('pointerdown', e => { if (e.target === canvasOf() && e.isPrimary) { down = { x: e.clientX, y: e.clientY, t: e.timeStamp }; claimed = false; } }, { capture: true, passive: true });
	addEventListener('pointerup', e => {
		if (!down || !e.isPrimary) return;
		const tap = Math.hypot(e.clientX - down.x, e.clientY - down.y) < TAP_PX && e.timeStamp - down.t < TAP_MS;
		// empty space only: a tap that landed on an orb or a bubble (e.g. the second tap of a double-tap) never clears
		if (tap && !claimed && !e.shiftKey && sel.size && !hit(e.clientX, e.clientY) && bubbleAt(e.clientX, e.clientY) === null) { sel.clear(); emit(); }
		down = null;
	}, { capture: true, passive: true });

	// one handler for both kinds: `inner` = the bubble's own drag handler (always fed every move), or null for an orb
	function wrap(key, kind, inner) {
		const additive = kind === 'mouse' && shift;
		let moved = 0, dragging = false, longT = 0, longDone = false;
		if (kind === 'touch' && key) longT = setTimeout(() => {   // long-press: add to / take out of the selection, without moving
			longT = 0; if (dragging) return; longDone = true;
			if (sel.has(key)) sel.delete(key); else sel.add(key);
			try { navigator.vibrate && navigator.vibrate(8); } catch (e) {}
			emit();
		}, LONG_MS);
		return {
			move(dx, dy) {
				if (inner) inner.move(dx, dy);
				moved += Math.abs(dx) + Math.abs(dy);
				if (!dragging && moved < TAP_PX) return;
				if (!dragging) {
					dragging = true; if (longT) { clearTimeout(longT); longT = 0; }
					if (key && !sel.has(key)) { if (!additive && !longDone) sel.clear(); sel.add(key); emit(); }
					grabbed = key; draw();
				}
				if (!inner) {   // orb drag: every selected orb moves by the same view-plane delta
					const [wx, wy] = toWorld(dx, dy);
					const byId = new Map(list().map(q => [q.id, q]));
					for (const id of orbIds()) { const q = byId.get(id); if (q) LHG.set(`orbs.${id}.pos`, [q.x + wx, q.y + wy], { duration: 0 }); }
				}
				draw();
			},
			end() {
				if (inner) inner.end();
				if (longT) { clearTimeout(longT); longT = 0; }
				if (grabbed !== null) { grabbed = null; draw(); }
				if (dragging || longDone || !key) return;
				if (additive) { if (sel.has(key)) sel.delete(key); else sel.add(key); }   // shift-click: toggle membership
				else { sel.clear(); sel.add(key); }                                      // plain tap: only this one
				emit();
			},
		};
	}
	function claim(x, y, kind) {
		const sp = space();
		if (sp && sp.claim) {   // bubbles first (as before this module): their drag is space/space.js's
			const bid = bubbleAt(x, y), bh = sp.claim(x, y, kind);
			if (bh) { claimed = true; return wrap(bid !== null ? BK(bid) : null, kind, bh); }
		}
		if (devPanelOpen()) return null;
		const o = hit(x, y); if (!o) return null;
		claimed = true;
		return wrap(OK(o.id), kind, null);
	}

	// ---- hover (mouse only): the bubble under the pointer grows 10% with a short ease, and goes back when the pointer
	// leaves it. Hit-tests are coalesced to one per animation frame; nothing runs on touch.
	const HOVER = 1.1, HOVER_FRAMES = 9;
	let hov = null, hovBase = 0, hovRaf = 0, hovX = 0, hovY = 0;
	const radiusOfBubble = id => { const b = blist().find(q => q.id === id); return b ? Number(b.radius) : 0; };
	const sp = (p, v, o) => { const s = space(); if (s && s.set) { try { s.set(p, v, o); } catch (e) {} } };   // the bubbles module: not the URL
	function unhover() { if (hov === null) return; const id = hov; hov = null; if (blist().some(b => b.id === id)) sp(`bubbles.${id}.radius`, hovBase, { duration: HOVER_FRAMES, easing: 'inOutSine' }); }
	function hoverAt() {
		hovRaf = 0;
		const id = bubbleAt(hovX, hovY);
		if (id === hov) return;
		unhover();
		if (id === null) return;
		hovBase = radiusOfBubble(id); if (!(hovBase > 0)) return;
		hov = id; sp(`bubbles.${id}.radius`, hovBase * HOVER, { duration: HOVER_FRAMES, easing: 'inOutSine' });
	}
	addEventListener('pointermove', e => {
		if (e.pointerType !== 'mouse') return;
		if (e.target !== canvasOf() || e.buttons) { if (hov !== null && !e.buttons) unhover(); return; }   // over the UI, or mid-drag
		hovX = e.clientX; hovY = e.clientY; if (!hovRaf) hovRaf = requestAnimationFrame(hoverAt);
	}, { passive: true });
	document.addEventListener('mouseleave', unhover);
	// another layer (src/opsBubbles.js) changing a hovered bubble's size: keep the base, return whether it is hovered
	const rebase = (id, base) => { if (id !== hov) return false; hovBase = base; return true; };

	const api = {
		ids: () => orbIds(),
		keys: () => [...sel],
		bubbles: () => bubbleIds(),
		on(cb) { if (typeof cb !== 'function') return () => {}; subs.add(cb); return () => subs.delete(cb); },
		set(items) { sel.clear(); for (const it of items || []) { const k = parseKey(it); if (k && exists(k)) sel.add(k); } emit(); },
		clear() { if (sel.size) { sel.clear(); emit(); } },
	};
	window.__LHG_ORBSEL = { claim, bubbleAt, screenOf, rebase };
	LHG.select = api;
	return api;
}
