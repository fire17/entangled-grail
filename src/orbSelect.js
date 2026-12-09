// Orb selection + direct manipulation on the multi page, in the normal UI (no dev panel needed).
//   Tap / click an orb       → select it (only it).
//   Shift-click / long-press → add it to the selection (or take it out again).
//   Tap empty space          → clear the selection.
//   Drag an orb              → it joins the selection if it was not in it, and the whole selection moves with the
//                              pointer (touch and mouse), through LHG.set('orbs.K.pos'), so the URL state and every other
//                              listener see the move. Dragging empty space still orbits the camera (src/view.js).
// It rides src/view.js's `claim` hook: a press near an orb is claimed by this module, anything else goes to the camera.
// The grab rule is the dev panel's (multi/orbsPanel.js): nearest orb within max(80, size·0.3) px, here measured in
// screen space so it holds while the view is rotated or zoomed. While the dev panel's Orbs section is open it keeps its
// own drag and this module stands aside (no double moves).
// The selection shows as a thin ring per orb (DOM overlay, never the canvas), drawn by one animation-frame loop that
// runs only while something is selected. Public: LHG.select = { ids(), on(cb) → off(), set(ids), clear() }.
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

export function installOrbSelect(LHG) {
	if (!LHG || !LHG.orbs || window.__LHG_ORBSEL) return null;
	const sel = new Set(), subs = new Set();
	const view = () => LHG.view || window.__LHG_VIEW;
	const list = () => { try { return LHG.orbs.list() || []; } catch (e) { return []; } };
	const emit = () => { const ids = [...sel]; for (const cb of subs) { try { cb(ids); } catch (e) { console.warn('LHG.select listener', e); } } draw(); };
	const devPanelOpen = () => { const o = document.getElementById('lhg-orbs'), p = document.getElementById('lhg-panel'); return !!(o && p && !p.classList.contains('hidden')); };

	// world (CSS px, before the view) → screen; s = the view's scale at that point
	const toScreen = o => { const v = view(); if (v && v.project && v.isIdentity && !v.isIdentity()) { const q = v.project({ x: o.x, y: o.y }); return { x: q.x, y: q.y, s: q.s }; } return { x: o.x, y: o.y, s: 1 }; };
	// screen delta → world delta (the view plane), for dragging
	const toWorld = (dx, dy) => { const v = view(); if (v && v.unproject && v.isIdentity && !v.isIdentity()) { const w = v.unproject(dx, dy); return [w.x, w.y]; } return [dx, dy]; };
	const reach = o => Math.max(80, (o.size || 0) * .3);
	function hit(x, y) {
		let best = null, bd = 1e9;
		for (const o of list()) { if (o.removing || o.vis < .05) continue; const p = toScreen(o), d = Math.hypot(x - p.x, y - p.y); if (d < reach(o) * p.s && d < bd) { bd = d; best = o; } }
		return best;
	}

	// ---- rings: one DOM element per selected orb, placed each animation frame while the selection is not empty
	const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
	const layer = document.createElement('div'); layer.id = 'lhg-orbsel'; layer.setAttribute('aria-hidden', 'true'); document.body.appendChild(layer);
	const rings = new Map(); let raf = 0, grabbed = null;
	function frame() {
		raf = 0;
		const byId = new Map(list().map(o => [o.id, o]));
		let pruned = false;
		for (const id of [...sel]) if (!byId.has(id) || byId.get(id).removing) { sel.delete(id); pruned = true; }
		for (const [id, el] of rings) if (!sel.has(id)) { el.remove(); rings.delete(id); }
		for (const id of sel) {
			const o = byId.get(id); let el = rings.get(id);
			if (!el) { el = document.createElement('i'); layer.appendChild(el); rings.set(id, el); requestAnimationFrame(() => el.classList.add('on')); }
			const p = toScreen(o), d = reach(o) * 2 * p.s / 100;
			el.style.transform = `translate3d(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px,0) scale(${d.toFixed(3)})`;
			el.style.borderWidth = (1.5 / Math.max(.2, d)).toFixed(2) + 'px';   // keep the ring hairline-thin at any size
			el.classList.toggle('grab', id === grabbed);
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
		if (tap && !claimed && !e.shiftKey && sel.size) { sel.clear(); emit(); }
		down = null;
	}, { capture: true, passive: true });

	function claim(x, y, kind) {
		if (devPanelOpen()) return null;
		const o = hit(x, y); if (!o) return null;
		claimed = true;
		const additive = kind === 'mouse' && shift;
		let moved = 0, dragging = false, longT = 0, longDone = false;
		if (kind === 'touch') longT = setTimeout(() => {   // long-press: add to / take out of the selection, without moving
			longT = 0; if (dragging) return; longDone = true;
			if (sel.has(o.id)) sel.delete(o.id); else sel.add(o.id);
			try { navigator.vibrate && navigator.vibrate(8); } catch (e) {}
			emit();
		}, LONG_MS);
		return {
			move(dx, dy) {
				moved += Math.abs(dx) + Math.abs(dy);
				if (!dragging && moved < TAP_PX) return;
				if (!dragging) {
					dragging = true; if (longT) { clearTimeout(longT); longT = 0; }
					if (!sel.has(o.id)) { if (!additive && !longDone) sel.clear(); sel.add(o.id); emit(); }
					grabbed = o.id; draw();
				}
				const [wx, wy] = toWorld(dx, dy);
				const byId = new Map(list().map(q => [q.id, q]));
				for (const id of sel) { const q = byId.get(id); if (q) LHG.set(`orbs.${id}.pos`, [q.x + wx, q.y + wy], { duration: 0 }); }
				draw();
			},
			end() {
				if (longT) { clearTimeout(longT); longT = 0; }
				if (grabbed !== null) { grabbed = null; draw(); }
				if (dragging || longDone) return;
				if (additive) { if (sel.has(o.id)) sel.delete(o.id); else sel.add(o.id); }   // shift-click: toggle membership
				else { sel.clear(); sel.add(o.id); }                                           // plain tap: only this orb
				emit();
			},
		};
	}

	const api = {
		ids: () => [...sel],
		on(cb) { if (typeof cb !== 'function') return () => {}; subs.add(cb); return () => subs.delete(cb); },
		set(ids) { sel.clear(); const ok = new Set(list().map(o => o.id)); for (const id of ids || []) if (ok.has(Number(id))) sel.add(Number(id)); emit(); },
		clear() { if (sel.size) { sel.clear(); emit(); } },
	};
	window.__LHG_ORBSEL = { claim };
	LHG.select = api;
	return api;
}
