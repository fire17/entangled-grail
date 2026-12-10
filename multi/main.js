// Entangled — readable replica, entry point. Mirrors the original's boot (Bt), per-frame update
// (Zt), rAF driver (ea), resize (na) and window-pairing glue (Nt/Ut/qt/Jt/kt/Wt) statement by
// statement; renamed, not re-ordered (draw order of the RNG and call order of the clock matter).
//
// Time model (exactly the original's):
//   S.time        = seconds since LOCAL MIDNIGHT (Yt), re-read every frame → the piece is a clock:
//                   every viewer sees the same phase at the same time of day. Preview: fixed 3800 + 1/60 per frame.
//   S.compositeTime = Σ frame dt (seconds) — only feeds the film-grain hash in the composite.
//   physics is per FRAME (no dt): spring .01, damping .9; eased values move a fixed % per frame.
//   rAF calls 0..29 only measure fps; the sim starts at call 30. If measured fps > 80 every other frame is skipped.
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
import { loadShaders } from '../src/shaders/index.js';
import { clamp, mapRange, queryProxy, downloadBlob } from './util.js';
import { fx, chain, walletsOwner, instanceIndex, iteration } from './platform.js';
import { features, rng as L, palettesFor, displayFeatures } from './features.js';
import { WindowManager } from './windowManager.js';
import { buildLineWeb, packLineWeb, vec3Texture } from './lineWeb.js';
import { RDPolyline } from './rdPolyline.js';
import { createParticleSim, createMotionParams, NUM_PARTICLES, SIM_SIZE } from './sim.js';
import { createPoints, createLineSegments, createComposite } from './render.js';
import { installApi } from './api.js';
import { installPhoneGuards } from './phone.js';
import { installView } from '../src/view.js';
import { installOrbSelect } from '../src/orbSelect.js';
import { installBubbleEdit } from '../src/bubbleEdit.js';
import { installOpsBubbles } from '../src/opsBubbles.js';
import { installUrlState } from '../src/urlstate.js';
import { installDilation } from '../src/dilation.js';
import { installStudio } from '../src/studio.js';
import { installMinimap } from '../src/minimap.js';
import { createGovernor } from '../src/governor.js';
import { createMulti, MULTI } from './multi.js';
const THREE = window.THREE;

await loadShaders();

const q = queryProxy();
if (1 != q.debug >= 1) window.console.log = function () { return 0; };   // sic: (1 != debug) >= 1
THREE.ColorManagement.enabled = false;
const isHeadless = /\bHeadlessChrome/.test(navigator.userAgent);

// mouse/touch/wheel inertia controller — constructed (listeners + preventDefault) but never read
new class {
	_rotVel = new THREE.Vector3(); _posVel; _prevMousePos; _isMouseDown;
	constructor() {
		this._posVel = new THREE.Vector3(); this._prevMousePos = { x: 0, y: 0 }; this._isMouseDown = false;
		window.addEventListener('touchstart', this._down.bind(this)); window.addEventListener('touchend', this._up.bind(this));
		window.addEventListener('touchmove', this._move.bind(this)); window.addEventListener('mousedown', this._down.bind(this));
		window.addEventListener('mouseup', this._up.bind(this)); window.addEventListener('mousemove', this._move.bind(this));
		window.addEventListener('wheel', this._wheel.bind(this), { passive: false });
	}
	_down(e) { this._prevMousePos = { x: e.pageX, y: e.pageY }; this._isMouseDown = true; }
	_up() { this._isMouseDown = false; }
	_move(e) {
		if (this._isMouseDown) { const d = { x: e.pageX - this._prevMousePos.x, y: e.pageY - this._prevMousePos.y }; this._prevMousePos = { x: e.pageX, y: e.pageY }; this._rotVel.x = d.y / 200; this._rotVel.y = d.x / 200; }
		// never cancel moves over the page's own controls (range thumbs, panel, Time Dilation bar): preventDefault on mousemove
		// stops a range input's mouse drag. Moves anywhere else (the canvas) keep the original behaviour.
		if (!(e.target && e.target.closest && e.target.closest('input, select, textarea, button, #lhg-panel, #lhg-dilation'))) e.preventDefault();
	}
	_wheel(e) { this._posVel.z += e.deltaY / 5e3; e.preventDefault(); }
}();

// two more draws of L (Ze, an unused random axis) — must happen here, before the line web
const unusedAxis = new THREE.Vector3(L.random_num(-.6, .6), L.random_num(-1, 1), 0);
let midnight = new Date();
midnight.setHours(0); midnight.setMinutes(0); midnight.setSeconds(0); midnight.setMilliseconds(0);
midnight = midnight.getTime();
unusedAxis.normalize();
window.matchMedia('only screen and (max-width: 1024px)').matches;

const nowMs = () => new Date().getTime();                 // jt
const secondsSinceMidnight = () => (nowMs() - midnight) / 1e3; // Yt
const isPreview = () => fx.isPreview || isHeadless;       // Kt
const GOV = createGovernor({ pinned: isPreview() }); // FPS governor: idle (level 0 = exact path) unless the device cannot hold 60 fps; ?gov=off pins it
const DIAG_DEPTH = new URLSearchParams(location.search).get('diag') === '1'; // EFF2e diagnostic (off by default)

/** the whole mutable state of the piece (original: ~60 module-level lets) */
const S = {
	instanceIndex,
	pixelRatio: window.devicePixelRatio ? window.devicePixelRatio : 1, // Tn
	canvasW: 0, canvasH: 0,                                  // bn, zn
	offsetCur: { x: 0, y: 0 }, offsetTarget: { x: 0, y: 0 }, // Pn, Rn
	previewTriggered: false,                                 // Sn
	compositeTime: 0,                                        // _n
	time: secondsSinceMidnight(),                            // Vn
	gov: GOV, lastNow: 0, fps: 0, measuredFps: 0,                      // at, $n, Hn
	frame: 0, rafCount: 0,                                   // ot, rt
	canvasScale: 1,                                          // it
	paused: false, isPreLoading: 1, preloadStoppedFrame: -1, // st, lt, ct
	debugView: false, rdDebug: 1 == q.rddebug, saveShot: false, // ft, pt, vt
	alpha: 0,                                                // gt
	bgAlpha: q.bgalpha ? parseFloat(q.bgalpha) : 1,          // ht
	screenRect: { x: 0, y: 0, w: screen.availWidth, h: screen.availHeight }, // xt
	screenExtended: screen.isExtended,                       // yt
	booted: false,                                           // wt
	inst: [mkInstance(), mkInstance()],                      // Tt (ETH), bt (TEZOS)
	unpairedWindows: [], unpairedShapes: [], unpairedColors: [], numUnpaired: 0, // zt, Pt, Rt, St
	isSameOwner: 0,                                          // _t
	numRdPolyVerts: 1e3,                                     // Vt
	rdPolyTexSize: new THREE.Vector2(32, 32),                // Ct
	rdPolyTex: undefined,                                    // Yn
	polyUploaded: false,                                     // It
	rotationKey: 'rotationTimeSynced' + iteration.resolved(),// Et
	rotationTime: 0,                                         // Dt
	mergeTransition: 0, mergeTarget: 0,                      // Ft, Mt
	diagramVisibility: 0, diagramVisTarget: 0,               // Lt, At
	windowingDisabled: false,                                // Ht
	topWindow: 0,                                            // $t
	halfCss: false,                                          // Ot
	simSize: SIM_SIZE,
	overrides: {},                                           // LHG live overrides (empty = original behaviour)
	isPreview,
};
S.time = (isPreview() ? 3800 : S.time);
S.lastNow = nowMs();
function mkInstance() { return { id: -1, visibility: 0, visibilityTarget: 0, shape: new THREE.Vector4(), walletsOwner: [], isPreLoading: 1 }; }
const [I0, I1] = S.inst;

console.log('------------------------'); console.log('today:', midnight); console.log('time:', S.time); console.log('chain:' + chain());
console.log('owner wallets: ' + walletsOwner()); console.log('instanceIndex:' + instanceIndex); console.log('iteration:' + iteration.actual());
console.log('iteration resolved:' + iteration.resolved()); console.log('iteration pair:' + iteration.pair()); console.log('------------------------');

if ('1' == q.disableWindowing || 'true' == q.disableWindowing) S.windowingDisabled = true;
S.windowingDisabledAtBoot = S.windowingDisabled; // read-only flag for LHG.applicable (pair mode flips S.windowingDisabled later)
if (S.windowingDisabled) {
	I0.visibilityTarget = 0; I1.visibilityTarget = 0; I1.shape = new THREE.Vector4(10, 10, 0, 0);
	window.setWindowShape = (i, x, y, w, h) => { (1 == i ? I1 : I0).shape = new THREE.Vector4(x, y, w, h); };
	window.setTopWindow = i => { S.topWindow = i; };
	window.setVisibility = (i, v) => { const t = 1 == i ? I1 : I0; t.id = 0 == v ? -1 : i; t.visibilityTarget = v; };
	window.setSameOwner = v => { S.isSameOwner = v; };
	window.pause = (p = true) => { S.paused = p; };
}

// three.js objects (assigned in boot)
let renderer, scene, camera, root, wm, web, rdPolyline, sim, V, points, lines, comp, ownColors, partnerColors, fpsLabel, multi;
const motionParams = createMotionParams(features);

function toColors(hexes) { const out = []; hexes.forEach(h => out.push(new THREE.Color(h))); return out; }

/** orb radius in canvas px for a window of height/width h (Qt) */
function sphereRadiusFor(h) {
	let k = mapRange(h, 400, 3e3, .3, .1);
	if (isPreview()) k = .26;
	return clamp(h * k, 100, 500);
}

function boot() { // Bt
	{
		ownColors = toColors(features.schemes[instanceIndex]);
		partnerColors = toColors(features.schemes[0 == instanceIndex ? 1 : 0]);
		document.getElementsByTagName('body')[0].style.background = S.bgAlpha < 1 ? 'transparent' : '#' + ownColors[0].getHexString();
	}
	setTimeout(() => {
		S.rotationTime = parseFloat(localStorage.getItem(S.rotationKey)) || 0;
		if (!S.windowingDisabled) {
			wm = new WindowManager();
			wm.setWinShapeChangeCallback(updateOffsetTarget);
			wm.setWinChangeCallback(onWindowsChanged);
			wm.setMetaDataChangeCallback(onMetaDataChanged);
			wm.init({ resolvedIteration: iteration.resolved(), instanceIndex, walletsOwner: walletsOwner(), isPreLoading: S.isPreLoading, isSphere: true });
			onWindowsChanged();
		}
		updateUnpaired();
		// renderer + scene
		camera = new THREE.OrthographicCamera(0, S.canvasW, 0, S.canvasH, -1e4, 1e4);
		camera.position.z = 2.5;
		scene = new THREE.Scene(); scene.add(camera);
		// EFF2b: the canvas (default framebuffer) only ever receives ONE full-screen composite quad (or the debug grid, key D):
		// no geometry edges inside the viewport for MSAA to smooth, and nothing drawn into it uses depth or stencil. So no MSAA,
		// no depth, no stencil buffer (~90 MiB at 1170×2532). `depthBuffer` was never a WebGLRenderer option (three ignores it).
		// The density target (render.js, comp.target) keeps its depth buffer: the points DO use depth test there.
		renderer = new THREE.WebGLRenderer({ antialias: false, depth: false, stencil: false, alpha: S.bgAlpha < 1 });
		renderer.setPixelRatio(S.pixelRatio);
		renderer.setSize(0, 0);
		if (S.halfCss) { renderer.domElement.style.width = S.canvasW / 2 + 'px'; renderer.domElement.style.height = S.canvasH / 2 + 'px'; }
		root = new THREE.Object3D(); scene.add(root);
		renderer.domElement.setAttribute('id', 'scene');
		document.body.appendChild(renderer.domElement);
		if (window.__LHG_ERR) window.__LHG_ERR.boot(renderer, () => S); // error log: shader errors + preload watchdog (no pixel change)
		try { installPhoneGuards(renderer.domElement, () => S.rafCount, () => S); } catch (err) { if (window.__LHG_ERR) window.__LHG_ERR.part('phone', err); } // phone: context-loss notice + restart, float check, ?diag=1 (no pixel change)
		// line web (continues L)
		web = packLineWeb(buildLineWeb(L, features));
		// RD polyline preload
		rdPolyline = new RDPolyline(renderer, root, iteration.resolved(), features.rd, S.numRdPolyVerts, false, S.rdDebug);
		// particle sim (positionTarget continues L)
		Object.assign(S, { web, rdPolyline, ownColors, partnerColors });
		multi = S.multi = MULTI ? createMulti(S) : null; // N orbs (mirror mode until LHG orbs.* is used)
		S.sphereRadiusFor = sphereRadiusFor; S.palettesFor = palettesFor; S.features = features;
		sim = createParticleSim(renderer, features, L, motionParams, S);
		V = sim.vars;
		points = createPoints(SIM_SIZE, SIM_SIZE, NUM_PARTICLES);
		root.add(points);
		lines = createLineSegments(SIM_SIZE, SIM_SIZE, sim.gpu.getCurrentRenderTarget(V.position2).texture, sim.gpu.getCurrentRenderTarget(V.vel).texture, sim.gpu.getCurrentRenderTarget(V.color).texture);
		root.add(lines);
		comp = createComposite(S, [V.positionTarget, V.vel, V.acc, V.position].map(v => sim.gpu.getCurrentRenderTarget(v).texture));
		if (q.fps) {
			const d = document.createElement('div');
			d.setAttribute('id', 'stats'); fpsLabel = document.createElement('p'); fpsLabel.innerText = 'fps: 60';
			d.style.position = 'absolute'; d.style.top = d.style.left = '10px'; d.style.color = '#333333';
			d.appendChild(fpsLabel); document.body.appendChild(d);
		}
		resize(); rafLoop(); updateOffsetTarget(); revealPartner(); update();
		window.addEventListener('resize', () => { resize(); });
		if (!S.windowingDisabled) {
			detectScreens();
			window.screen.onchange = () => {
				const ext = screen.isExtended;
				if (!S.screenExtended && ext) { console.log('plugged screen in'); detectScreens(); }
				else if (S.screenExtended && !ext) { console.log('plugged screen out'); detectScreens(); }
				else console.log('window changed screen');
				S.screenExtended = ext;
			};
		}
		S.booted = true;
		try { window.__LHG_VIEW = installView({ S, getRenderer: () => renderer, getRoot: () => root, getCamera: () => camera, getPoints: () => points, getLines: () => lines,
			clockFrame: () => (window.__LHG && typeof window.__LHG.frame === 'number' ? window.__LHG.frame : S.frame),
			// a press on a bubble drags the bubble; otherwise a press near an orb selects/drags orbs; else the camera
			claim: (x, y, kind) => (window.__LHG_ORBSEL ? window.__LHG_ORBSEL.claim(x, y, kind) : (window.__LHG_SPACE && window.__LHG_SPACE.claim(x, y, kind))) }); } catch (err) { if (window.__LHG_ERR) window.__LHG_ERR.part('view', err); } // VIEW: orbit/pan/zoom, mouse + touch (inert until used); claim: orbSelect keeps the order bubble → orb → camera
		try { installApi({ S, features, motionParams, get renderer() { return renderer; }, get root() { return root; }, get sim() { return sim; }, get comp() { return comp; }, get points() { return points; }, get lines() { return lines; }, get multi() { return multi; } }); } catch (err) { if (window.__LHG_ERR) window.__LHG_ERR.part('api', err); }
		try { installUrlState(window.LHG); } catch (err) { if (window.__LHG_ERR) window.__LHG_ERR.part('url', err); } // shareable URL: settings changed via LHG.set go into the address bar (no-op on a plain load)
		try { installDilation(window.LHG); } catch (err) { if (window.__LHG_ERR) window.__LHG_ERR.part('dilation', err); } // Time Dilation slider (DOM only; at 1x nothing is set)
		try { if (multi) installOrbSelect(window.LHG); } catch (err) { if (window.__LHG_ERR) window.__LHG_ERR.part('orbSelect', err); } // select (tap / shift / long-press) + drag orbs; LHG.select
		try { if (multi) installMinimap(window.LHG); } catch (err) { if (window.__LHG_ERR) window.__LHG_ERR.part('minimap', err); } // whiteboard-style map: where every orb and bubble is, tap to look, Fit all (DOM only)
		try { if (multi) installBubbleEdit(window.LHG); } catch (err) { if (window.__LHG_ERR) window.__LHG_ERR.part('bubbleEdit', err); } // edit a bubble's text in place (double-tap, or 'Edit text' on a selected bubble)
		try { if (multi) installOpsBubbles(window.LHG); } catch (err) { if (window.__LHG_ERR) window.__LHG_ERR.part('opsBubbles', err); } // one bubble per running child agent around its genie orb (no-op without LHG.ops)
		try { installStudio(window.LHG, { panel: () => import('./panel.js').then(m => m.installPanel(window.LHG, { visible: true })).then(() => import('./orbsPanel.js')).then(m => m.installOrbsPanel(window.LHG)) }); } catch (err) { if (window.__LHG_ERR) window.__LHG_ERR.part('studio', err); } // Studio: mood chips under the orb (DOM only; nothing applied until a chip is pressed)
		if (q.panel == '1') import('./panel.js').then(m => m.installPanel(window.LHG)).then(() => import('./orbsPanel.js')).then(m => m.installOrbsPanel(window.LHG)).catch(err => { if (window.__LHG_ERR) window.__LHG_ERR.part('panel', err); }); // manual control overlay (DOM only; absent by default)
	}, 480 + 40 * Math.random());
}

/** multi-screen bounding box via the Window Management API (Wt) */
async function detectScreens() {
	if (window.screen.isExtended) {
		async function ask() {
			return console.log('get permission'), new Promise(async res => {
				try {
					const p = await navigator.permissions.query({ name: 'window-management' });
					if ('granted' == p.state) { console.log('permission granted'); res(await window.getScreenDetails()); }
					else if ('prompt' == p.state) { console.log('prompt'); res(await window.getScreenDetails()); }
					else { console.log('permission denied'); res(-1); }
				} catch (err) { console.log('error'); console.log(err); res(null); }
			});
		}
		console.log('screen is extended');
		S.screenRect.w = screen.availWidth; S.screenRect.h = screen.availHeight;
		return new Promise(async resolve => {
			let overlay, details = await ask();
			function apply() {
				if (overlay) document.body.removeChild(overlay);
				if (-1 != details && null != details) {
					const lo = { x: Number.MAX_VALUE, y: Number.MAX_VALUE }, hi = { x: Number.MIN_VALUE, y: Number.MIN_VALUE };
					details.screens.forEach(sc => {
						const a = { x: sc.left, y: sc.top }, b = { x: sc.left + sc.availWidth, y: sc.availHeight };
						if (a.x < lo.x) lo.x = a.x; if (a.y < lo.y) lo.y = a.y; if (b.x > hi.x) hi.x = b.x; if (b.y > hi.y) hi.y = b.y;
					});
					S.screenRect = { x: lo.x, y: lo.y, w: hi.x - lo.x, h: hi.y - lo.y };
					resize(); updateOffsetTarget(false);
				}
				console.log(details); resolve(details);
			}
			if (null == details) {
				console.log('ask for permission');
				overlay = (() => {
					const e = document.createElement('div');
					e.innerHTML = '<p>It seems you have multiple displays connected to your computer.</br>Click anywhere and select Allow for optimal viewing experience!</p>';
					const st = e.style;
					st.backgroundColor = 'rgba(0, 0, 0, .7)'; st.position = 'absolute'; st.display = 'flex'; st.justifyContent = 'center';
					st.top = st.left = st.right = st.bottom = 0; st.alignItems = 'center'; st.textAlign = 'center'; st.color = 'FFFFFF';
					st.fontFamily = 'Courier New'; st.fontSize = '12px'; st.textTransform = 'uppercase';
					document.body.appendChild(e); return e;
				})();
				overlay.addEventListener('click', async () => { details = await ask(); apply(); });
			} else apply();
		});
	}
	S.screenRect.w = screen.availWidth; S.screenRect.h = screen.availHeight;
	resize(); updateOffsetTarget(false);
	return 1;
}

function onMetaDataChanged(ch) { // kt
	if ('isPreLoading' == ch.key) {
		if (ch.id == I0.id) I0.isPreLoading = ch.value;
		if (ch.id == I1.id) I1.isPreLoading = ch.value;
		revealPartner();
	} else if ('isSphere' == ch.key) updateUnpaired();
}

function onWindowsChanged() { // Nt — find my pair (same resolved iteration, instance 0 and 1); others are "unpaired"
	const wins = wm.getWindows(), eth = [], tez = [];
	function assign(inst, w) {
		if (null != w) {
			inst.id = w.id; inst.shape = new THREE.Vector4(w.shape.x, w.shape.y, w.shape.w, w.shape.h);
			inst.walletsOwner = w.metaData.walletsOwner; inst.isPreLoading = w.metaData.isPreLoading; inst.resolvedIteration = w.metaData.resolvedIteration;
		} else { inst.visibilityTarget = 0; inst.id = -1; inst.walletsOwner = []; inst.isPreLoading = 1; }
	}
	S.unpairedWindows = [];
	wins.forEach(w => {
		if (w.metaData.resolvedIteration == iteration.resolved()) { if (0 == w.metaData.instanceIndex) eth.push(w); else if (1 == w.metaData.instanceIndex) tez.push(w); }
		else S.unpairedWindows.push(w);
	});
	S.numUnpaired = S.unpairedWindows.length;
	assign(I0, eth[0]); assign(I1, tez[0]);
	{
		let same = false;
		for (let k = 0; k < I0.walletsOwner.length; k++) if (I1.walletsOwner.includes(I0.walletsOwner[k])) same = true;
		S.isSameOwner = same ? 1 : 0;
	}
	updateUnpaired();
	const amSphere = wm.getThisWindowID() == I0.id || wm.getThisWindowID() == I1.id;
	if (wm.getThisWindowData().metaData.isSphere != amSphere) wm.setMetaData('isSphere', amSphere);
}

function updateUnpaired() { // Ut — other orbs (other iterations) as repulsor discs + colour pools
	S.unpairedShapes = []; S.unpairedColors = [];
	const wins = wm ? wm.getWindows() : [];
	for (let n = 0; n < wins.length; n++) {
		const w = wins[n];
		if (w.metaData.isSphere && w.id != I0.id && w.id != I1.id) {
			let h = w.shape.h;
			for (let a = 0; a < wins.length; a++) {
				const o = wins[a];
				if (o.metaData.isSphere && o.metaData.resolvedIteration == w.metaData.resolvedIteration && o.metaData.instanceIndex != w.metaData.instanceIndex && o.shape.h < h) h = o.shape.h;
			}
			const rad = sphereRadiusFor(h);
			const shape = new THREE.Vector4(w.shape.x + .5 * w.shape.w, w.shape.y + .5 * w.shape.h, rad, 0);
			const pal = palettesFor(w.metaData.resolvedIteration), i = w.metaData.instanceIndex;
			S.unpairedColors.push(new THREE.Color(pal[i][i + 1]));
			S.unpairedShapes.push(shape);
		}
	}
	S.numUnpaired = S.unpairedShapes.length;
	for (let k = S.unpairedShapes.length; k < 10; k++) { S.unpairedShapes.push(new THREE.Vector4(-1, -1, -1, -1)); S.unpairedColors.push(new THREE.Color()); }
}

function updateOffsetTarget(ease = true) { // qt — window position on the (virtual) desktop
	S.offsetTarget = { x: -window.screenX + S.screenRect.x, y: -window.screenY + S.screenRect.y };
	if (!ease) S.offsetCur = S.offsetTarget;
}

function revealPartner() { // Jt
	const partner = 0 == instanceIndex ? I1 : I0;
	if (!(I0.isPreLoading || I1.isPreLoading || S.windowingDisabled)) partner.visibilityTarget = 1;
}

function update() { // Zt — one simulation + render frame
	if (S.onFrame) S.onFrame();                // LHG hook: tweens/timeline/pair layout (absent by default)
	if (S.viewFrame) S.viewFrame();            // VIEW hook (src/view.js): view tweens + attached layers (absent until the view is first moved)
	let w;
	const own = 0 == instanceIndex ? I0 : I1;
	if (!S.windowingDisabled) own.visibilityTarget = 1;
	if (!S.paused) {
		if (isPreview()) {
			const dt = 1 / 60;
			console.log('is preview, internalTime: ' + S.time + ', frame: ' + S.frame, ', delta: ' + dt, 'isPreLoading', S.isPreLoading);
			S.time += dt;
		} else { const raw = S.subRaw ?? secondsSinceMidnight(); S.lastRawTime = raw; S.time = S.overrides.time ? S.overrides.time(raw) : raw; } // LHG hook (identity when unset)
		sim.gpu.compute();
	}
	if (fpsLabel) fpsLabel.innerText = 'fps: ' + S.fps + ': ' + S.frame;
	if (rdPolyline.isDone() && !S.polyUploaded) {
		S.isPreLoading = 0; own.isPreLoading = 0; S.preloadStoppedFrame = S.frame;
		if (wm) wm.setMetaData('isPreLoading', S.isPreLoading);
		revealPartner();
		const verts = rdPolyline.getPolylineVertices(), side = Math.ceil(Math.sqrt(verts.length));
		S.rdPolyTex = vec3Texture(verts, side, side);
		S.rdPolyTexSize = new THREE.Vector2(side, side);
		S.numRdPolyVerts = verts.length;
		S.polyUploaded = true;
	} else if (S.rdDebug || !rdPolyline.isDone()) rdPolyline.compute(S.time, GOV.preloadCap());
	if (S.windowingDisabled) I0.isPreLoading = I1.isPreLoading = S.isPreLoading;

	let dist = 1e7;
	if (-1 != I0.id && -1 != I1.id) {
		w = I0.shape.w < I1.shape.w ? I0.shape.w : I1.shape.w;
		const c0 = new THREE.Vector2(I0.shape.x + .5 * I0.shape.z, I0.shape.y + .5 * I0.shape.w),
			c1 = new THREE.Vector2(I1.shape.x + .5 * I1.shape.z, I1.shape.y + .5 * I1.shape.w);
		dist = c0.distanceTo(c1);
	} else w = own.shape.w;
	const radius = S.lastRadius = S.overrides.radius !== undefined ? S.overrides.radius(sphereRadiusFor(w)) : sphereRadiusFor(w); // LHG hook. NB: fed the window HEIGHT (shape.w = h) — Vector4(x,y,w,h)
	root.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), 0 * unusedAxis.y);
	root.rotateOnWorldAxis(new THREE.Vector3(1, 0, 0), 0 * unusedAxis.x);
	let offset = new THREE.Vector3(S.offsetCur.x - S.screenRect.x, S.offsetCur.y - S.screenRect.y, 0);
	if (S.windowingDisabled) offset = new THREE.Vector3();

	const pu = V.position.material.uniforms, p2 = V.position2.material.uniforms;
	pu.time = { value: S.time }; pu.frame = { value: S.frame }; pu.canvasSize = { value: new THREE.Vector2(S.canvasW, S.canvasH) };
	pu.scale = { value: S.canvasScale }; pu.offset = { value: offset }; pu.isPreLoading = { value: S.isPreLoading };
	pu.isPreview = { value: isPreview() ? 1 : 0 }; pu.preLoadingStoppedAtFrame = { value: S.preloadStoppedFrame };
	p2.time = { value: S.time }; p2.frame = { value: S.frame }; p2.canvasSize = { value: new THREE.Vector2(S.canvasW, S.canvasH) };
	p2.scale = { value: S.canvasScale }; p2.offset = { value: offset };
	const shapes = [I0.shape, I1.shape], vis = [I0.visibility, I1.visibility];
	const tu = V.positionTarget.material.uniforms;
	tu.time = { value: S.time }; tu.sphereRadius = { value: radius }; tu.rotationTime = { value: S.rotationTime }; tu.frame = { value: S.frame };
	tu.instanceShape = { value: shapes }; tu.instanceVis = { value: vis }; tu.numRdPolyVerts = { value: S.numRdPolyVerts };
	tu.isPreLoading = { value: S.isPreLoading }; tu.isSameOwner = { value: S.isSameOwner }; tu.instanceIndex = { value: instanceIndex };
	tu.rdPolyTex = { value: S.rdPolyTex }; tu.unpairedShapes = { value: S.unpairedShapes }; tu.numUnpaired = { value: S.numUnpaired };
	tu.mergeTransition = { value: S.mergeTransition }; tu.diagramVisibility = { value: S.diagramVisibility };
	motionParams.injectUniforms(tu);
	if (multi) multi.tick(tu, radius, shapes, vis);
	V.color.material.uniforms.mergeTransition = { value: S.mergeTransition };
	V.color.material.uniforms.isSameOwner = { value: S.isSameOwner };
	for (const v of [V.polarPos, V.polarVel, V.polarAcc]) { v.material.uniforms.time = { value: S.time }; v.material.uniforms.frame = { value: S.frame }; }
	const au = V.acc.material.uniforms;
	au.time = { value: S.time }; au.frame = { value: S.frame }; au.unpairedShapes = { value: S.unpairedShapes }; au.numUnpaired = { value: S.numUnpaired };
	au.isPreLoading = { value: S.isPreLoading }; au.isPreview = { value: isPreview() ? 1 : 0 }; au.isSameOwner = { value: S.isSameOwner };
	au.sphereRadius = { value: radius }; au.mergeTransition = { value: S.mergeTransition };

	// easing (per frame, framerate-dependent by design)
	let k = I0.visibilityTarget > I0.visibility ? .01 : .1;
	I0.visibility += (I0.visibilityTarget - I0.visibility) * k;
	k = I1.visibilityTarget > I1.visibility ? .01 : .1;
	I1.visibility += (I1.visibilityTarget - I1.visibility) * k;
	k = .05;
	S.offsetCur.x = S.offsetCur.x + (S.offsetTarget.x - S.offsetCur.x) * k;
	S.offsetCur.y = S.offsetCur.y + (S.offsetTarget.y - S.offsetCur.y) * k;
	k = .1; S.mergeTarget = dist < .7 * radius ? 1 : 0; S.mergeTransition += (S.mergeTarget - S.mergeTransition) * k;
	k = .1; S.diagramVisTarget = !S.isSameOwner || I0.isPreLoading || I1.isPreLoading ? 0 : 1; S.diagramVisibility += (S.diagramVisTarget - S.diagramVisibility) * k;
	// preload fade: on a slow device (governor median > 22 ms) the +.01 step is scaled by GOV.fadeStep() (<= 4) and capped at .25;
	// fadeStep() 1 (60 fps, preview/headless, ?gov=off, first 30 frames) takes the original `S.alpha += .01` branch
	if (S.overrides.alpha !== undefined) S.alpha = S.overrides.alpha; else if (isPreview()) S.alpha = 1; else if (S.isPreLoading && S.alpha < .25) { const fk = GOV.fadeStep(); if (fk === 1) S.alpha += .01; else S.alpha = Math.min(.25, S.alpha + .01 * fk); } else if (!S.isPreLoading && S.alpha < 1) S.alpha += .02;

	const um = points.material.uniforms;
	um.time = { value: S.time };
	um.posTargetTex = { value: sim.gpu.getCurrentRenderTarget(V.positionTarget).texture };
	um.colorTex = { value: sim.gpu.getCurrentRenderTarget(V.color).texture };
	um.posTex = { value: sim.gpu.getCurrentRenderTarget(V.position2).texture };
	um.velTex = { value: sim.gpu.getCurrentRenderTarget(V.vel).texture };
	um.accTex = { value: sim.gpu.getCurrentRenderTarget(V.acc).texture };
	um.scale = { value: S.canvasScale }; um.pixR = { value: S.pixelRatio }; um.offset = { value: offset };
	um.alpha = { value: S.alpha }; um.sphereRadius = { value: radius };
	lines.material.uniforms.alpha = { value: S.alpha };
	lines.material.uniforms.sphereRadius = { value: radius };

	if (0 == S.isPreLoading && S.frame > S.preloadStoppedFrame + 400 && !S.previewTriggered && !S.previewTriggered) { console.log('trigger preview'); fx.preview(); S.previewTriggered = true; }
	if (!S.noRender && ((isPreview() && -1 != S.preloadStoppedFrame && S.frame > S.preloadStoppedFrame + 290) || (!isPreview() && !S.paused))) {
		if (isPreview()) console.log('rendering');
		if (S.viewBeforeRender) S.viewBeforeRender(radius); // VIEW hook: root view transform + attached layers (absent at the default view)
		const prev = renderer.getRenderTarget();
		renderer.setRenderTarget(comp.target);
		renderer.render(scene, camera);                       // particles + line web → density buffer
		// EFF2e: the density target's depth is only used DURING this draw (points depth-test against each other); three clears it
		// at the start of the next render into this target (autoClear) and it is never sampled. Tell the GPU it may drop it now, so a
		// tile-based (mobile) GPU does not write ~8 MB of depth back to memory every frame. Colour is untouched. WebGL2 only.
		// comp.target: depthBuffer true, stencilBuffer false (three r157 default) → a DEPTH_COMPONENT renderbuffer on DEPTH_ATTACHMENT
		// (three uses DEPTH_STENCIL_ATTACHMENT only when stencilBuffer is set). Diagnostic only (?diag=1): records the bound
		// framebuffer's attachment types once → window.__effDepthCheck; the default path never queries it.
		{ const gl = renderer.getContext();
			if (DIAG_DEPTH && window.__effDepthCheck === undefined) { try { const t = gl.getFramebufferAttachmentParameter(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE);
				// STENCIL_ATTACHMENT, not DEPTH_STENCIL_ATTACHMENT: querying DEPTH_STENCIL when depth and stencil are different objects (or only
				// depth is attached) raises INVALID_OPERATION and left 0x502 in the GL error queue (the ?diag=1 meter showed it)
				const st = gl.getFramebufferAttachmentParameter(gl.FRAMEBUFFER, gl.STENCIL_ATTACHMENT, gl.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE);
				window.__effDepthCheck = { depthAttachmentType: t, stencilAttachmentType: st, RENDERBUFFER: gl.RENDERBUFFER, NONE: gl.NONE, invalidateSupported: !!gl.invalidateFramebuffer }; } catch (e) { window.__effDepthCheck = { error: String(e) }; } }
			if (gl.invalidateFramebuffer) gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]); }
		const cu = comp.mesh.material.uniforms;
		cu.map.value = comp.target.texture; cu.time.value = S.compositeTime; cu.width.value = S.canvasW; cu.height.value = S.canvasH;
		cu.noiseStrength.value = S.overrides.grain !== undefined ? S.overrides.grain : S.saveShot ? .6 : .8; // LHG hook
		cu.unpairedShapes.value = S.unpairedShapes; cu.unpairedColors.value = S.unpairedColors; cu.numUnpaired.value = S.numUnpaired;
		comp.mesh.material.uniforms.offset = { value: offset };
		comp.mesh.material.uniforms.innerSize = { value: new THREE.Vector2(window.innerWidth * S.canvasScale, window.innerHeight * S.canvasScale) };
		comp.mesh.material.uniforms.instanceShape = { value: shapes };
		comp.mesh.material.uniforms.instanceVis = { value: vis };
		comp.mesh.material.uniforms.topWindow = { value: S.topWindow };
		if (multi) multi.comp(comp.mesh.material.uniforms);
		if (S.beforeComposite) S.beforeComposite(); // bubbles hook (space/space.js): per-bubble palette tint (absent until a bubble is tinted)
		renderer.setRenderTarget(prev);
		if (S.debugView) renderer.render(comp.debugScene, comp.camera); else renderer.render(comp.scene, comp.camera); // density → palette
	}
	if (!S.paused) S.frame++;
}

function rafLoop() { // ea
	const now = nowMs();
	const dt = (now - S.lastNow) / 1e3;
	function next() { requestAnimationFrame(rafLoop); S.rafCount++; }
	S.fps = 1 / dt; S.compositeTime += dt; S.lastNow = now;
	if (!isPreview()) GOV.tick(performance.now());
	if (!S.windowingDisabled) {
		wm.update();
		wm.getWindows().forEach(w => {
			if (w.id == I0.id) I0.shape = new THREE.Vector4(w.shape.x, w.shape.y, w.shape.w, w.shape.h);
			else if (w.id == I1.id) I1.shape = new THREE.Vector4(w.shape.x, w.shape.y, w.shape.w, w.shape.h);
		});
		updateUnpaired();
	}
	if (S.rafCount >= 30) {
		if (!(S.fps > 80 && S.rafCount % 2 == 0)) {
			// lever F: k physics steps per displayed frame (k = 1 = the original path). Sub-steps get the wall clock interpolated between
			// the previous update and now, advance S.frame, and skip the draw; only the last step renders.
			try { const k = S.paused ? 1 : GOV.steps(S.overrides.timeSpeed ?? 1, !!S.isPreLoading); // pinned (preview/headless, ?gov=off) → 1 unless ?gov_k
				if (k === 1) update();
				else { const r1 = secondsSinceMidnight(), r0 = S.lastRawTime ?? r1;
					for (let i = 1; i <= k; i++) { S.subRaw = r0 + (r1 - r0) * i / k; S.noRender = i < k; update(); }
					S.subRaw = undefined; S.noRender = false; }
			} catch (err) { S.subRaw = undefined; S.noRender = false; // a throw inside a sub-step must not leave the draw switched off or the clock pinned
				 if (!window.__LHG_ERR) throw err; window.__LHG_ERR.frame(err); try { renderer.setRenderTarget(null); } catch (e2) {} } // contained: the loop keeps running
		}
		if (S.saveShot) renderer.domElement.toBlob(blob => { S.saveShot = false; downloadBlob(blob, 'face_' + S.frame.toString().padStart(3, '0') + '.png'); next(); });
		else next();
	} else if (29 == S.rafCount) { S.measuredFps = S.fps; console.log('measuredFps', S.measuredFps); next(); }
	else next();
}

function resize() { // na — canvas = window rounded UP to a 1/n-of-screen grid (n = number of registered windows)
	let n = 1;
	if (wm) { const c = wm.numWindows(); if (c > n) n = c; }
	const sw = screen.availWidth, sh = screen.availHeight, cellW = Math.ceil(sw / n), cellH = Math.ceil(sh / n);
	const iw = window.innerWidth, ih = window.innerHeight;
	let w = Math.ceil(iw / cellW) * cellW, h = Math.ceil(ih / cellH) * cellH;
	if (isPreview()) { w = iw; h = ih; console.log('preview width', w, 'height', h, 'pixR', S.pixelRatio, 'scale', S.canvasScale); }
	w *= S.canvasScale; h *= S.canvasScale;
	if (!(S.canvasW == w && S.canvasH == h)) {
		S.canvasW = w; S.canvasH = h;
		console.log('perform resize: ', S.canvasW, S.canvasH, n);
		camera.left = camera.top = 0; camera.right = S.canvasW; camera.bottom = S.canvasH; camera.updateProjectionMatrix();
		renderer.setSize(S.canvasW, S.canvasH, false);
		renderer.domElement.style.width = S.canvasW / S.canvasScale + 'px';
		renderer.domElement.style.height = S.canvasH / S.canvasScale + 'px';
		comp.camera.left = comp.camera.bottom = 0; comp.camera.right = S.canvasW; comp.camera.top = S.canvasH; comp.camera.updateProjectionMatrix();
		comp.target.setSize(S.canvasW * S.pixelRatio, S.canvasH * S.pixelRatio);
		comp.mesh.scale.x = S.canvasW; comp.mesh.scale.y = S.canvasH;
		comp.mesh.position.x = .5 * S.canvasW; comp.mesh.position.y = .5 * S.canvasH;
		comp.debugGrid.scale.x = S.canvasW; comp.debugGrid.scale.y = S.canvasH;
	}
}

// DPR ≤ 1 → render at 2× and CSS-scale down (it = 2)
if (S.pixelRatio <= 1) { S.halfCss = true; S.canvasScale = 2; S.canvasW *= S.canvasScale; S.canvasH *= S.canvasScale; }
document.addEventListener('visibilitychange', () => { if (!('hidden' == document.visibilityState || S.booted)) boot(); });
// The original boots from window.onload. Our module has a top-level await (shader fetch), so the
// load event may already have fired: boot now in that case (frame timing is rAF-driven, unaffected).
if (document.readyState === 'complete') { if ('hidden' != document.visibilityState) boot(); }
else window.onload = () => { if ('hidden' != document.visibilityState) boot(); };
// key P loads the control panel on demand (DOM overlay only; the canvas is unaffected)
document.addEventListener('keydown', e => { if (e.code === 'KeyP' && window.LHG && !document.getElementById('lhg-panel')) import('./panel.js').then(m => m.installPanel(window.LHG)).then(() => import('./orbsPanel.js')).then(m => m.installOrbsPanel(window.LHG)).catch(err => { if (window.__LHG_ERR) window.__LHG_ERR.part('panel', err); }); });
document.addEventListener('keydown', e => {
	if ('Space' == e.code) S.paused = !S.paused;
	else if ('KeyD' == e.code) { S.debugView = !S.debugView; console.log(S.debugView); }
	else if ('KeyS' == e.code) S.saveShot = true;
});

const shown = displayFeatures(features);
fx.features(shown);
console.log('DETAILED FEATURES -------------------------'); console.log(JSON.stringify(features, null, 2)); console.log('----------------------------------');
console.log('FEATURES -------------------------');
for (const [k, v] of Object.entries(shown)) console.log(`${k}: ${v}`);
console.log('----------------------------------');

// ?lhg_timeline=<url of JSON {events:[{frame,set,duration,easing}]}> — fetched now, armed when the API installs (absent = no-op)
if (new URLSearchParams(location.search).get('lhg_timeline')) {
	const tl = await (await fetch(new URLSearchParams(location.search).get('lhg_timeline'))).json();
	if (window.LHG) window.LHG.timeline(tl); else S.pendingTimeline = tl;
}

// ?lhgset=<json {path:value,...}> applies LHG.set calls once the API is up (testing/demo convenience; absent = no-op)
if (new URLSearchParams(location.search).get('lhgset')) {
	const sets = JSON.parse(new URLSearchParams(location.search).get('lhgset'));
	const iv = setInterval(() => { if (window.LHG) { clearInterval(iv); for (const [p, v] of Object.entries(sets)) console.warn('LHG.set', p, JSON.stringify(window.LHG.set(p, v))); } }, 50);
}
