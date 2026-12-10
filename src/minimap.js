// Minimap for the many-orbs page, as on a whiteboard: a small window in the top-right corner that shows where everything
// is (every live orb in its own light colour, every bubble, and the part of the scene the screen shows now), with
// "Fit all" to bring everything back into view.
//   tap / click on the map   → the view glides so that point is in the middle of the screen
//   drag the screen frame    → the view follows continuously
//   Fit all                  → yaw/pitch/roll and perspective back to 0, zoom and pan so every orb and bubble fits
// The map works in the page's own coordinates (window CSS px: orbs.K.x/y, bubbles pos.x/y). The frame is the screen
// mapped back through the view's pan and zoom; a rotated 3D view is shown by its pan/zoom footprint (rotation ignored).
// Light: one canvas, redrawn at most ~10 times a second by one animation-frame loop that stops while the map is
// collapsed or the tab is hidden. DOM only, never the canvas or render path. ?ops= orbs are ordinary orbs here.
// installMinimap(LHG) → { fitAll(), open(), close() } | null (no orbs API on this page).
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is part of a study derived from it, see NOTICE.md
import { ensureUi } from './ui.js';

const FPS_MS = 100;           // redraw at most every 100 ms
const FIT_PAD = .12;          // Fit all keeps 12 % of the screen free around the content
const GLIDE = 40, FIT = 50;   // frames of the view's own clock
const STORE = 'lhg.minimap.closed';

const CSS = `
#lhg-mini{position:fixed;right:max(12px,env(safe-area-inset-right));top:max(12px,env(safe-area-inset-top));z-index:9990;box-sizing:border-box;
 width:184px;padding:8px;border-radius:var(--lhg-radius-lg,22px);background:var(--lhg-material,rgba(30,30,34,.56));color:var(--lhg-fg);
 -webkit-backdrop-filter:blur(var(--lhg-material-blur,24px)) saturate(1.8);backdrop-filter:blur(var(--lhg-material-blur,24px)) saturate(1.8);
 border:.5px solid var(--lhg-hairline,rgba(255,255,255,.14));box-shadow:var(--lhg-shadow,0 18px 50px rgba(0,0,0,.45));
 font:500 13px/1 var(--lhg-font,system-ui,-apple-system,sans-serif);user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;
 transition:width var(--lhg-dur,220ms) var(--lhg-ease,ease),padding var(--lhg-dur,220ms) var(--lhg-ease,ease)}
#lhg-mini canvas{display:block;width:100%;height:112px;border-radius:14px;background:rgba(0,0,0,.28);cursor:crosshair;touch-action:none}
#lhg-mini .bar{display:flex;align-items:center;gap:6px;margin-top:8px}
#lhg-mini button{height:32px;padding:0 12px;border:0;border-radius:16px;background:var(--lhg-fill,rgba(255,255,255,.08));color:var(--lhg-fg);
 font:inherit;cursor:pointer;touch-action:manipulation;transition:background-color var(--lhg-dur,220ms) var(--lhg-ease,ease)}
#lhg-mini .fit{flex:1}
#lhg-mini .tg{width:32px;padding:0;color:var(--lhg-fg-dim);background:none}
#lhg-mini .tg::before{content:'';display:inline-block;width:6px;height:6px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;
 transform:rotate(-135deg) translate(-1px,-1px);transition:transform var(--lhg-dur,220ms) var(--lhg-ease,ease)}
#lhg-mini button:focus-visible{outline:2px solid var(--lhg-accent,#e0a23a);outline-offset:2px}
@media (hover:hover){#lhg-mini button:hover{background:var(--lhg-fill-hover,rgba(255,255,255,.14))}#lhg-mini .tg:hover{color:var(--lhg-fg)}}
#lhg-mini.closed{width:auto;padding:4px}
#lhg-mini.closed canvas,#lhg-mini.closed .fit{display:none}
#lhg-mini.closed .bar{margin:0}
#lhg-mini.closed .tg{width:auto;padding:0 12px;color:var(--lhg-fg)}
#lhg-mini.closed .tg::before{transform:rotate(45deg) translate(-1px,-1px);margin-right:8px}
#lhg-mini.closed .tg::after{content:'Map'}
/* the Advanced panel opens in the same corner: the map steps aside while it is open */
body:has(#lhg-panel:not(.hidden)) #lhg-mini{display:none}
@media (max-width:640px){#lhg-mini{width:140px;padding:6px}#lhg-mini canvas{height:84px}}
@media (pointer:coarse){#lhg-mini button{height:44px;border-radius:22px}#lhg-mini .tg{width:44px}}
@media (prefers-reduced-motion:reduce){#lhg-mini,#lhg-mini button,#lhg-mini .tg::before{transition:none}}
`;

export function installMinimap(LHG) {
	const VIEW = (LHG && LHG.view) || window.__LHG_VIEW;
	if (!LHG || !LHG.orbs || !VIEW || document.getElementById('lhg-mini')) return null;
	ensureUi();
	const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
	const box = document.createElement('div'); box.id = 'lhg-mini'; box.setAttribute('role', 'region'); box.setAttribute('aria-label', 'Map of the scene');
	box.innerHTML = '<canvas aria-label="Map: tap to look there, drag the frame to move the view"></canvas>' +
		'<div class="bar"><button type="button" class="fit">Fit all</button><button type="button" class="tg" aria-label="Hide map" aria-expanded="true"></button></div>';
	document.body.appendChild(box);
	const cv = box.querySelector('canvas'), g = cv.getContext('2d'), tg = box.querySelector('.tg');
	// keep pointer and wheel events on the map away from the page's view gestures and the original mouse controller
	for (const t of ['mousemove', 'wheel', 'dblclick']) box.addEventListener(t, e => e.stopPropagation(), { passive: true });
	box.addEventListener('keydown', e => { if (e.key !== 'Tab') e.stopPropagation(); });

	// ---- scene in page coordinates
	const orbs = () => { try { return LHG.orbs.list().filter(o => !o.removing && o.vis > .02); } catch (e) { return []; } };
	const radius = o => { const r = Number(LHG.get(`orbs.${o.id}.radius`)); return Number.isFinite(r) && r > 0 ? r : Math.max(40, (o.size || innerHeight) * .25); };
	const bubbles = () => { try { return LHG.bubbles && typeof LHG.bubbles.list === 'function' ? LHG.bubbles.list() : []; } catch (e) { return []; } };
	const items = () => [
		...orbs().map(o => ({ x: o.x, y: o.y, r: radius(o), c: (o.palette && o.palette[1]) || '#e8e4da', orb: true })),
		...bubbles().filter(b => b && b.pos && (b.vis ?? 1) > .02).map(b => ({ x: b.pos.x, y: b.pos.y, r: Math.max(8, Number(b.radius) || 40), c: 'rgba(236,232,222,.85)', orb: false })),
	];
	// the screen's footprint in page coordinates: page = P + (screen − P − pan) / zoom (pan and zoom only)
	const V = () => VIEW.state ? VIEW.state() : VIEW.get();
	const screenRect = () => {
		const v = V(), P = VIEW.pivot(), z = v.zoom || 1, f = (s, p, pan) => p + (s - p - pan) / z;
		return { x0: f(0, P.x, v.panX), y0: f(0, P.y, v.panY), x1: f(innerWidth, P.x, v.panX), y1: f(innerHeight, P.y, v.panY) };
	};
	const bounds = (list, pad) => {
		let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
		for (const it of list) { x0 = Math.min(x0, it.x - it.r); y0 = Math.min(y0, it.y - it.r); x1 = Math.max(x1, it.x + it.r); y1 = Math.max(y1, it.y + it.r); }
		return x0 < Infinity ? { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad } : null;
	};

	// ---- map ↔ page transform (fit the content, the screen frame and the window, keep the aspect)
	let T = { s: 1, ox: 0, oy: 0 };
	const toMap = (x, y) => [T.ox + x * T.s, T.oy + y * T.s];
	const toPage = (mx, my) => [(mx - T.ox) / T.s, (my - T.oy) / T.s];
	function layout(list, fr, w, h) {
		const all = [...list, { x: fr.x0, y: fr.y0, r: 0 }, { x: fr.x1, y: fr.y1, r: 0 }, { x: 0, y: 0, r: 0 }, { x: innerWidth, y: innerHeight, r: 0 }];
		const b = bounds(all, 24), bw = b.x1 - b.x0, bh = b.y1 - b.y0, s = Math.min(w / bw, h / bh);
		T = { s, ox: (w - bw * s) / 2 - b.x0 * s, oy: (h - bh * s) / 2 - b.y0 * s };
	}

	// ---- draw (at most every FPS_MS; nothing while closed or hidden)
	let raf = 0, last = 0, frameRect = null;
	function draw() {
		const dpr = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
		if (!w || !h) return;
		if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
		g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
		const list = items(), fr = screenRect();
		if (!drag) layout(list, fr, w, h);   // the map holds still while the frame is being dragged
		for (const it of list) {
			const [x, y] = toMap(it.x, it.y), r = Math.max(it.orb ? 3 : 2, it.r * T.s);
			g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2);
			if (it.orb) { g.fillStyle = it.c; g.globalAlpha = .9; g.fill(); g.globalAlpha = 1; }
			else { g.strokeStyle = it.c; g.lineWidth = 1; g.stroke(); }
		}
		const [a, b] = toMap(fr.x0, fr.y0), [c, d] = toMap(fr.x1, fr.y1);
		frameRect = { x0: Math.min(a, c), y0: Math.min(b, d), x1: Math.max(a, c), y1: Math.max(b, d) };
		g.fillStyle = 'rgba(224,162,58,.10)'; g.fillRect(frameRect.x0, frameRect.y0, frameRect.x1 - frameRect.x0, frameRect.y1 - frameRect.y0);
		g.strokeStyle = 'rgba(224,162,58,.9)'; g.lineWidth = 1.25;
		g.strokeRect(frameRect.x0 + .5, frameRect.y0 + .5, frameRect.x1 - frameRect.x0 - 1, frameRect.y1 - frameRect.y0 - 1);
	}
	const isOpen = () => !box.classList.contains('closed');
	function loop(t) {
		raf = 0;
		if (!isOpen() || document.hidden) return;
		if (t - last >= FPS_MS || drag) { last = t; draw(); }
		raf = requestAnimationFrame(loop);
	}
	const start = () => { if (!raf && isOpen() && !document.hidden) raf = requestAnimationFrame(loop); };
	document.addEventListener('visibilitychange', start);

	// ---- move the view: put page point (x, y) in the middle of the screen (pan and zoom only)
	function centreOn(x, y, dur) {
		const v = V(), P = VIEW.pivot(), z = v.zoom || 1;
		const px = innerWidth / 2 - P.x - z * (x - P.x), py = innerHeight / 2 - P.y - z * (y - P.y);
		VIEW.set('view.pan.x', px, { duration: dur, easing: 'outCubic' }); VIEW.set('view.pan.y', py, { duration: dur, easing: 'outCubic' });
	}
	function fitAll() {
		const b = bounds(items(), 0);
		const easing = 'inOutCubic';
		for (const k of ['yaw', 'pitch', 'roll', 'persp']) VIEW.set('view.' + k, 0, { duration: FIT, easing });
		if (!b) { VIEW.set('view.reset', null, { duration: FIT, easing }); return; }
		const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
		const z = Math.max(.2, Math.min(4, Math.min(innerWidth * (1 - FIT_PAD) / Math.max(1, b.x1 - b.x0), innerHeight * (1 - FIT_PAD) / Math.max(1, b.y1 - b.y0))));
		const P = VIEW.pivot();
		VIEW.set('view.zoom', z, { duration: FIT, easing });
		VIEW.set('view.pan.x', innerWidth / 2 - P.x - z * (cx - P.x), { duration: FIT, easing });
		VIEW.set('view.pan.y', innerHeight / 2 - P.y - z * (cy - P.y), { duration: FIT, easing });
		start();
	}
	box.querySelector('.fit').addEventListener('click', fitAll);

	// ---- pointer on the map: tap = glide there; drag (inside or outside the frame) = the view follows
	let drag = null;
	const at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
	cv.addEventListener('pointerdown', e => {
		const [mx, my] = at(e), f = frameRect;
		const inside = f && mx >= f.x0 && mx <= f.x1 && my >= f.y0 && my <= f.y1;
		const [px, py] = toPage(mx, my), fr = screenRect();
		// inside the frame: keep the grab point where it is in the frame; outside: the frame centres on the pointer
		drag = { id: e.pointerId, dx: inside ? (fr.x0 + fr.x1) / 2 - px : 0, dy: inside ? (fr.y0 + fr.y1) / 2 - py : 0, moved: false, sx: mx, sy: my };
		try { cv.setPointerCapture(e.pointerId); } catch (err) {}
		if (!inside) centreOn(px, py, GLIDE);
		e.preventDefault(); start();
	});
	cv.addEventListener('pointermove', e => {
		if (!drag || e.pointerId !== drag.id) return;
		const [mx, my] = at(e);
		if (!drag.moved && Math.hypot(mx - drag.sx, my - drag.sy) < 3) return;
		drag.moved = true;
		const [px, py] = toPage(mx, my); centreOn(px + drag.dx, py + drag.dy, 0);
	});
	const end = e => { if (drag && e.pointerId === drag.id) { drag = null; start(); } };
	cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);

	// ---- open / closed (remembered on this device; phones start closed)
	const setOpen = on => {
		box.classList.toggle('closed', !on); tg.setAttribute('aria-expanded', String(on)); tg.setAttribute('aria-label', on ? 'Hide map' : 'Show map');
		try { localStorage.setItem(STORE, on ? '0' : '1'); } catch (e) {}
		if (on) { last = 0; start(); }
	};
	tg.addEventListener('click', () => setOpen(!isOpen()));
	let closed0 = matchMedia('(max-width:640px)').matches;
	try { const s = localStorage.getItem(STORE); if (s === '0' || s === '1') closed0 = s === '1'; } catch (e) {}
	box.classList.toggle('closed', closed0); tg.setAttribute('aria-expanded', String(!closed0)); tg.setAttribute('aria-label', closed0 ? 'Show map' : 'Hide map');
	start();

	const api = { fitAll, open: () => setOpen(true), close: () => setOpen(false) };
	LHG.minimap = api;
	return api;
}
