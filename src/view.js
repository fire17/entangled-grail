// Shared 3D view + input for the three pages (handport / multi / space). ONE file, imported by each page's main.js.
//
// The original camera is orthographic in canvas px and never moves; the 3D look lives inside the sim. So the "camera"
// is a rigid transform of `root` (the Object3D holding the orb's points + line web, and on space/ the bubbles):
//   T(pivot+pan) · R(yaw,pitch,roll) · S(zoom) · T(−pivot)   in canvas px, optional mild perspective folded into the projection.
//
// Zero cost at default: nothing is hooked until the user (or the API) first moves the view. While the view is the
// identity the page runs the original code path untouched; after a reset back to identity the hook removes itself
// again and root's matrix is handed back to three (position/quaternion/scale are still the identity).
//
// Input (desktop paths are mouse-only, touch paths are pointerType touch/pen only, so neither disturbs the other):
//   mouse: drag = orbit · wheel = zoom · shift-drag or right-drag = pan · double-click = reset
//   touch: one finger = orbit · two fingers = pinch zoom + pan with the midpoint · double-tap = reset
//   a press that starts on something the page claims (space/: a bubble) goes to that page instead (`claim` hook).
// touch-action:none is set on the CANVAS only; the panel (a separate element) keeps native scrolling.
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is part of a study derived from it, see NOTICE.md
const THREE = window.THREE;
const DEG = Math.PI / 180;
const EASE = { linear: t => t, inOutCubic: t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2), outCubic: t => 1 - Math.pow(1 - t, 3), inOutSine: t => -(Math.cos(Math.PI * t) - 1) / 2 };
const KEYS = { yaw: 'yaw', pitch: 'pitch', roll: 'roll', zoom: 'zoom', 'pan.x': 'panX', 'pan.y': 'panY', persp: 'persp', cx: 'cx', cy: 'cy', 'rotate.x': 'pitch', 'rotate.y': 'yaw', 'rotate.z': 'roll', rotate: 'yaw' };
const DEFAULTS = { yaw: 0, pitch: 0, roll: 0, zoom: 1, panX: 0, panY: 0, persp: 0 };

/**
 * ctx: { S, getRenderer(), getRoot(), getCamera(), getPoints(), getLines(), clockFrame(),
 *        pivot?() → {x,y} CSS px (default: centroid of the visible orbs),
 *        claim?(x, y, kind:'mouse'|'touch') → handler|null  (handler: {move(dxCss,dyCss), end()})  — e.g. a bubble drag }
 * Hooks (installed only while the view is not the identity):  S.viewFrame (before the sim uniforms, eases tweens),
 * S.viewBeforeRender(radius) (just before rendering into the density buffer).
 */
export function installView(ctx) {
	const { S } = ctx;
	const V = { ...DEFAULTS, cx: null, cy: null };
	const tweens = new Map();
	let hooked = false, perspWasOn = false, savedCull = null;
	const extraFrame = [], extraRender = [];   // other layers (space/) chain here so one hook serves both

	// ---- geometry
	const isIdentity = () => V.yaw === 0 && V.pitch === 0 && V.roll === 0 && V.zoom === 1 && V.panX === 0 && V.panY === 0 && V.persp === 0;
	// allocation-free per frame: results are written into reused objects
	const _c = { x: 0, y: 0 }, _p = { x: 0, y: 0 };
	function orbCentroid() {
		let sx = 0, sy = 0, n = 0;
		if (Array.isArray(S.orbs)) for (const q of S.orbs) if (q.vis > .05) { sx += q.x; sy += q.y; n++; }
		if (!n) {
			const ox = S.windowingDisabled ? 0 : S.offsetCur.x - S.screenRect.x, oy = S.windowingDisabled ? 0 : S.offsetCur.y - S.screenRect.y, own = S.inst[S.instanceIndex];
			for (const I of S.inst) if ((I === own || (I.id !== -1 && I.visibility > .05)) && (I.shape.z > 0 || I === own)) { sx += I.shape.x + .5 * I.shape.z + ox; sy += I.shape.y + .5 * I.shape.w + oy; n++; }
			if (!n || !(sx / n > 0)) { _c.x = innerWidth / 2; _c.y = innerHeight / 2; return _c; }
		}
		_c.x = sx / n; _c.y = sy / n; return _c;
	}
	const pivot = () => { const c = ctx.pivot ? ctx.pivot() : orbCentroid(); _p.x = V.cx ?? c.x; _p.y = V.cy ?? c.y; return _p; };
	const _r = new THREE.Matrix4(), _e = new THREE.Euler(), _m = new THREE.Matrix4(), _t = new THREE.Matrix4();
	// callers pass a reused matrix (no allocation on any path)
	function rotation(out) { _e.set(V.pitch * DEG, V.yaw * DEG, V.roll * DEG, 'YXZ'); return out.makeRotationFromEuler(_e); }
	function viewMatrix(out) {
		const k = S.canvasScale, P = pivot();
		out.makeTranslation((P.x + V.panX) * k, (P.y + V.panY) * k, 0).multiply(rotation(_r));
		out.multiply(_m.makeScale(V.zoom, V.zoom, V.zoom)).multiply(_t.makeTranslation(-P.x * k, -P.y * k, 0));
		return out;
	}
	const perspF = () => 4000 / V.persp;
	/** world (window CSS px) → screen CSS px through the view; s = local scale (zoom × perspective) */
	const _pv = new THREE.Vector3(), _pmx = new THREE.Matrix4(), _pr = { x: 0, y: 0, s: 1 };
	/** NB: returns a REUSED object — read x/y/s before the next call */
	function project(p) {
		const k = S.canvasScale, v = _pv.set(p.x * k, p.y * k, (p.z || 0) * k).applyMatrix4(viewMatrix(_pmx));
		let s = V.zoom;
		if (V.persp > 0) { const P = pivot(), cx = (P.x + V.panX) * k, cy = (P.y + V.panY) * k, w = 1 - (v.z - 2.5) / perspF(); v.x = cx + (v.x - cx) / w; v.y = cy + (v.y - cy) / w; s /= w; }
		_pr.x = v.x / k; _pr.y = v.y / k; _pr.s = s; return _pr;
	}
	/** screen-space delta (CSS px) → world delta, for dragging things in the view plane */
	const _ui = new THREE.Matrix4(), _uv = new THREE.Vector3();
	function unproject(dx, dy) { rotation(_ui).transpose(); return _uv.set(dx / V.zoom, dy / V.zoom, 0).applyMatrix4(_ui); }   // reused result: read it before the next call

	// ---- hook management (B: zero cost at identity)
	function hook() {
		if (hooked) return; hooked = true;
		const pts = ctx.getPoints(), ln = ctx.getLines();
		if (pts && !savedCull) savedCull = [pts.frustumCulled, ln.frustumCulled];
		S.viewFrame = onFrame; S.viewBeforeRender = beforeRender;
	}
	function unhookIfIdle() {
		if (hooked && !drag && !tweens.size && !pend.any) { let d = false; for (const [, f, rd] of URLK) if (rd(V[f]) !== urlLast[f]) { d = true; break; } if (d) { clearTimeout(urlTimer); urlWrite(); } }   // the default view clears v.* now, before the hooks go away
		if (!hooked || pend.any || !isIdentity() || tweens.size || drag || extraFrame.length || extraRender.length || perspWasOn) return;
		const root = ctx.getRoot(); if (!root.matrixAutoUpdate) return;
		hooked = false; S.viewFrame = S.viewBeforeRender = undefined;
		if (savedCull) { ctx.getPoints().frustumCulled = savedCull[0]; ctx.getLines().frustumCulled = savedCull[1]; savedCull = null; }
	}
	function onFrame() {
		applyPending();
		const f = ctx.clockFrame();
		for (const [key, tw] of tweens) {
			const k = Math.min(1, Math.max(0, (f - tw.start + 1) / tw.dur));   // scheduler.js semantics: dur 1 lands on its creation frame
			tw.apply(tw.ease(k)); if (k >= 1) tweens.delete(key);
		}
		for (const fn of extraFrame) fn();
		urlMaybeWrite();
	}
	const _vm = new THREE.Matrix4(), _pm = new THREE.Matrix4(), _a = new THREE.Matrix4(), _b = new THREE.Matrix4();
	function beforeRender(radius) {
		const root = ctx.getRoot(), cam = ctx.getCamera(), pts = ctx.getPoints(), ln = ctx.getLines();
		if (!isIdentity()) {
			root.matrixAutoUpdate = false; root.matrix.copy(viewMatrix(_vm)); root.matrixWorldNeedsUpdate = true;
			pts.frustumCulled = false; ln.frustumCulled = false;
		} else if (root.matrixAutoUpdate === false) { root.matrixAutoUpdate = true; root.updateMatrix(); root.matrixWorldNeedsUpdate = true; }
		if (V.persp > 0) {
			cam.updateProjectionMatrix();
			const P = pivot(), k = S.canvasScale, cx = (P.x + V.panX) * k, cy = (P.y + V.panY) * k;
			_pm.set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -1 / perspF(), 1);
			cam.projectionMatrix.multiply(_a.makeTranslation(cx, cy, 0)).multiply(_pm).multiply(_b.makeTranslation(-cx, -cy, 0));
			cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); perspWasOn = true;
		} else if (perspWasOn) { cam.updateProjectionMatrix(); perspWasOn = false; }
		if (V.zoom !== 1) pts.material.uniforms.sphereRadius.value = radius * V.zoom;   // sprites grow with zoom → same coverage/brightness (main.js set the value object this frame)
		for (const fn of extraRender) fn(radius);
		if (isIdentity()) queueMicrotask(unhookIfIdle);
	}

	// ---- API
	function tweenNum(key, to, opts = {}) {
		const dur = Math.max(0, Math.round(opts.duration ?? opts.dur ?? 0));
		hook();
		if (!dur) { tweens.delete('v:' + key); V[key] = to; return; }
		const from = V[key], ease = EASE[opts.easing || opts.ease] || EASE.inOutCubic;
		tweens.set('v:' + key, { start: ctx.clockFrame(), dur, ease, apply(e) { V[key] = from + (to - from) * e; } });
	}
	function set(path, value, opts = {}) {
		if (typeof path !== 'string') return { ok: false, error: 'path must be a string' };
		if (opts === null || typeof opts !== 'object') opts = {};
		try {
			let m;
			if (path === 'view.reset') { for (const [k, d] of Object.entries(DEFAULTS)) if (V[k] !== d || tweens.has('v:' + k)) tweenNum(k, d, opts); return { ok: true, path, kind: 'view' }; }
			if (path === 'view.pan' && value && typeof value === 'object') { set('view.pan.x', value.x ?? V.panX, opts); return set('view.pan.y', value.y ?? V.panY, opts); }
			if (path === 'view.rotate' && value && typeof value === 'object') {
				if (value.x !== undefined) set('view.pitch', value.x, opts); if (value.z !== undefined) set('view.roll', value.z, opts);
				return set('view.yaw', value.y ?? V.yaw, opts);
			}
			if ((m = path.match(/^view\.(.+)$/)) && KEYS[m[1]]) {
				const key = KEYS[m[1]];
				if (value === null) { V[key] = key === 'zoom' ? 1 : (key === 'cx' || key === 'cy') ? null : 0; hook(); return { ok: true, path, value, kind: 'view' }; }
				if ((key === 'cx' || key === 'cy') && V[key] === null) V[key] = pivot()[key === 'cx' ? 'x' : 'y'];
				tweenNum(key, Number(value), opts);
				return { ok: true, path, value, kind: 'view' };
			}
			return { ok: false, error: 'unknown path: ' + path };
		} catch (e) { return { ok: false, error: String(e && e.message || e) }; }
	}
	/** get() with no path → the whole view state as a copy {yaw,pitch,roll,zoom,panX,panY,persp,cx,cy}; non-string → undefined */
	function get(path) { if (path === undefined) return { ...V }; if (typeof path !== 'string') return undefined; const m = path.match(/^view\.(.+)$/); if (!m || !KEYS[m[1]]) return undefined; const k = KEYS[m[1]]; return V[k] ?? pivot()[k === 'cx' ? 'x' : 'y']; }
	function list() {
		const out = [], U = (path, value, extra = {}) => out.push({ path, kind: 'view', value, ...extra });
		for (const k of ['yaw', 'pitch', 'roll']) U('view.' + k, V[k], { min: k === 'pitch' ? -89 : -180, max: k === 'pitch' ? 89 : 180, note: 'degrees' });
		U('view.zoom', V.zoom, { min: .2, max: 4 }); U('view.pan.x', V.panX, { min: -800, max: 800, note: 'CSS px' }); U('view.pan.y', V.panY, { min: -500, max: 500, note: 'CSS px' });
		U('view.persp', V.persp, { min: 0, max: 1, note: '0 = orthographic (original)' }); U('view.reset', null);
		return out;
	}
	const handles = p => typeof p === 'string' && /^view(\.|$)/.test(p);
	const isActive = () => hooked;

	// ---- input
	let drag = null;                      // {kind:'orbit'|'pan'|'claim', x, y, h?}
	const canvas = () => { const r = ctx.getRenderer(); return r && r.domElement; };
	const onCanvas = e => { const c = canvas(); return c && e.target === c; };
	// pointer handlers only ACCUMULATE; the frame applies (one write per frame, no work in the event path)
	const pend = { yaw: 0, pitch: 0, pan: [0, 0], zoom: 1, any: false };
	function orbitBy(dx, dy) { hook(); pend.yaw += dx * .3; pend.pitch -= dy * .3; pend.any = true; }
	function panBy(dx, dy) { hook(); pend.pan[0] += dx; pend.pan[1] += dy; pend.any = true; }
	function zoomBy(f) { hook(); pend.zoom *= f; pend.any = true; }
	function applyPending() {
		if (!pend.any) return;
		if (pend.yaw || pend.pitch) { tweens.delete('v:yaw'); tweens.delete('v:pitch'); }
		if (pend.zoom !== 1) tweens.delete('v:zoom'); if (pend.pan[0] || pend.pan[1]) { tweens.delete('v:panX'); tweens.delete('v:panY'); }
		V.yaw += pend.yaw; V.pitch = Math.max(-89, Math.min(89, V.pitch + pend.pitch));
		V.panX += pend.pan[0]; V.panY += pend.pan[1]; V.zoom = Math.max(.2, Math.min(6, V.zoom * pend.zoom));
		pend.yaw = pend.pitch = pend.pan[0] = pend.pan[1] = 0; pend.zoom = 1; pend.any = false;
	}
	const reset = () => set('view.reset', null, { duration: 40 });

	// mouse (desktop): unchanged semantics from space/ v1
	window.addEventListener('mousedown', e => {
		if (!onCanvas(e)) return;
		const h = ctx.claim && ctx.claim(e.clientX, e.clientY, 'mouse');
		drag = h ? { kind: 'claim', h, x: e.clientX, y: e.clientY } : { kind: (e.shiftKey || e.button === 2) ? 'pan' : 'orbit', x: e.clientX, y: e.clientY };
	}, { passive: true });
	window.addEventListener('mousemove', e => {
		if (!drag || drag.touch) return;
		const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
		if (!dx && !dy) return;
		if (drag.kind === 'claim') drag.h.move(dx, dy); else if (drag.kind === 'pan') panBy(dx, dy); else orbitBy(dx, dy);
	}, { passive: true });
	window.addEventListener('mouseup', () => { if (drag && !drag.touch) { if (drag.kind === 'claim') drag.h.end(); drag = null; queueMicrotask(unhookIfIdle); } });
	window.addEventListener('contextmenu', e => { if (onCanvas(e)) e.preventDefault(); });
	window.addEventListener('wheel', e => { if (!onCanvas(e)) return; e.preventDefault(); zoomBy(Math.exp(-e.deltaY * .0015)); }, { passive: false });
	window.addEventListener('dblclick', e => { if (onCanvas(e)) reset(); });

	// touch / pen (pointer events, never 'mouse')
	const touches = new Map(); let pinch = null, lastTap = { t: 0, x: 0, y: 0 };
	{ const c = canvas(); if (c) c.style.touchAction = 'none'; }   // installView runs in boot after the canvas is in the document: no timer (timers would count as pending work under the harness's ext drive)
	function startPinch() { const [p, q] = [...touches.values()]; pinch = { d: Math.hypot(p.x - q.x, p.y - q.y) || 1, mx: (p.x + q.x) / 2, my: (p.y + q.y) / 2 }; }
	window.addEventListener('pointerdown', e => {
		if (e.pointerType === 'mouse' || !onCanvas(e)) return;
		touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
		try { e.target.setPointerCapture(e.pointerId); } catch (_) {}
		if (touches.size === 1) {
			const now = e.timeStamp;
			if (now - lastTap.t < 300 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) { lastTap.t = 0; drag = null; reset(); return; }
			lastTap = { t: now, x: e.clientX, y: e.clientY };
			const h = ctx.claim && ctx.claim(e.clientX, e.clientY, 'touch');
			drag = h ? { kind: 'claim', h, x: e.clientX, y: e.clientY, touch: true } : { kind: 'orbit', x: e.clientX, y: e.clientY, touch: true };
		} else if (touches.size === 2) { if (drag && drag.kind === 'claim') drag.h.end(); drag = null; startPinch(); }
	}, { passive: true });
	window.addEventListener('pointermove', e => {
		if (e.pointerType === 'mouse' || !touches.has(e.pointerId)) return;
		touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (touches.size === 2 && pinch) {
			const [p, q] = [...touches.values()], d = Math.hypot(p.x - q.x, p.y - q.y) || 1, mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
			zoomBy(d / pinch.d); panBy(mx - pinch.mx, my - pinch.my); pinch = { d, mx, my }; return;
		}
		if (!drag) return;
		const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
		if (!dx && !dy) return;
		if (drag.kind === 'claim') drag.h.move(dx, dy); else orbitBy(dx, dy);
	}, { passive: true });
	const tEnd = e => {
		if (e.pointerType === 'mouse' || !touches.has(e.pointerId)) return;
		touches.delete(e.pointerId);
		if (drag && drag.kind === 'claim') drag.h.end();
		drag = null; pinch = null;
		if (touches.size === 1) { const [p] = [...touches.values()]; drag = { kind: 'orbit', x: p.x, y: p.y, touch: true }; }   // lifting one finger of a pinch continues as orbit
		queueMicrotask(unhookIfIdle);
	};
	window.addEventListener('pointerup', tEnd, { passive: true }); window.addEventListener('pointercancel', tEnd, { passive: true });

	// ---- shareable URL (v.* keys; settings use s.* in src/urlstate.js): written with history.replaceState, debounced 300 ms
	// after the view stops changing (never during a drag/pinch/tween), only non-default values; a link opened fresh applies them.
	//   v.yaw v.pitch v.roll (deg, 1 decimal) · v.zoom (3 sig. digits) · v.px v.py (pan, CSS px, integers) · v.persp (2 decimals)
	const r1 = x => Math.round(x * 10) / 10, rz = x => Number(x.toPrecision(3)), ri = x => Math.round(x), r2 = x => Math.round(x * 100) / 100;
	const URLK = [['yaw', 'yaw', r1, 0], ['pitch', 'pitch', r1, 0], ['roll', 'roll', r1, 0], ['zoom', 'zoom', rz, 1], ['px', 'panX', ri, 0], ['py', 'panY', ri, 0], ['persp', 'persp', r2, 0]];
	const urlLast = { yaw: 0, pitch: 0, roll: 0, zoom: 1, panX: 0, panY: 0, persp: 0 };
	let urlTimer = 0;
	function urlWrite() {
		urlTimer = 0;
		const p = new URLSearchParams(location.search);
		for (const k of [...p.keys()]) if (k.startsWith('v.')) p.delete(k);
		for (const [k, f, rd, def] of URLK) { const v = rd(V[f]); urlLast[f] = v; if (v !== def) p.set('v.' + k, String(v)); }
		const qs = p.toString().replace(/%2F/gi, '/').replace(/%2C/gi, ',');
		const url = location.pathname + (qs ? '?' + qs : '') + location.hash;
		if (url !== location.pathname + location.search + location.hash) history.replaceState(history.state, '', url);
	}
	/** allocation-free per frame: compares rounded values with the last written ones; schedules a write once the view is still */
	function urlMaybeWrite() {
		if (drag || touches.size || tweens.size || pend.any) { if (urlTimer) { clearTimeout(urlTimer); urlTimer = 0; } return; }
		let diff = false;
		for (const [, f, rd] of URLK) if (rd(V[f]) !== urlLast[f]) { diff = true; break; }
		if (!diff || urlTimer) return;
		urlTimer = setTimeout(urlWrite, 300);
	}
	// apply a shared view once, at install (instant; hooks only if it is not the default)
	{
		const q = new URLSearchParams(location.search);
		let any = false;
		for (const [k, f, rd, def] of URLK) { const raw = q.get('v.' + k); if (raw === null || raw === '') continue; const n = Number(raw); if (!Number.isFinite(n)) continue;
			V[f] = f === 'pitch' ? Math.max(-89, Math.min(89, n)) : f === 'zoom' ? Math.max(.2, Math.min(6, n)) : n; urlLast[f] = rd(V[f]); if (urlLast[f] !== def) any = true; }
		if (any) hook();
	}

	const view = {
		set, get, list, handles, isActive, project, unproject, pivot, rotation, viewMatrix, isIdentity, hook, unhookIfIdle,
		state: () => ({ ...V }), V,
		/** other layers (space/ bubbles) attach per-frame work here; the hook then stays on until they detach */
		attach(frameFn, renderFn) { if (frameFn) extraFrame.push(frameFn); if (renderFn) extraRender.push(renderFn); hook(); },
		detach(frameFn, renderFn) { const i = extraFrame.indexOf(frameFn); if (i >= 0) extraFrame.splice(i, 1); const j = extraRender.indexOf(renderFn); if (j >= 0) extraRender.splice(j, 1); queueMicrotask(unhookIfIdle); },
		rotate: (r, o) => set('view.rotate', r, o), pan: (p, o) => set('view.pan', p, o), zoom: (z, o) => set('view.zoom', z, o), reset: o => set('view.reset', null, o),
	};
	return view;
}
