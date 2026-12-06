// Manual control panel for the replica — plain DOM, no dependencies, built from LHG.list().
// Loaded only with ?panel=1 or on key P (main.js imports it lazily), and it never touches the canvas, so
// the artwork renders identically with the panel open (gate-tested). Every control calls
// LHG.set(path, value, {duration}) so changes glide.
//   Keys (while the panel is loaded): P toggle · ←/→ previous/next iteration (morph) · 1–9 recall saved scene (morph)
//   Shift+1–9 save the current look into that slot (kept in localStorage per browser).
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md

const GLIDE = 30; // frames (0.5 s) default transition for slider/colour changes
const MOTION_TYPES = [['0', 'noise orbit'], ['1', 'polar drift'], ['2', 'RD walkers']];
const CORE_TYPES = [['0', 'sphere'], ['1', 'icosahedron'], ['2', 'cube'], ['3', 'octahedron']];

// safe ranges for paths without metaData
const RANGES = {
	'motion.speed': [0, 10, .1], 'motion.noiseScale': [0, 1, .005], 'motion.nRevolutions1': [1, 16, 1], 'motion.nRevolutions2': [1, 16, 1],
	'motion.curlSize1': [0, 3, .01], 'motion.curlStrength1': [0, 5, .01], 'motion.blur': [0, 1, .001], 'motion.blurRatio': [0, 1, .01],
	'motion.connectionTwists': [0, 16, 2],
	'radius.scale': [.2, 2.5, .01], 'grain': [0, 2, .01], 'alpha': [0, 1, .01], 'time.speed': [.1, 10, .01],
	'pair.distance': [0, 1600, 1], 'pair.angle': [-180, 180, 1],
	'orb0.radiusScale': [0, 3, .01], 'orb1.radiusScale': [0, 3, .01], 'orb0.curl': [0, 4, .01], 'orb1.curl': [0, 4, .01],
	'rotation.offsetY': [-3.1416, 3.1416, .01], 'rotation.offsetZ': [-3.1416, 3.1416, .01], 'core.scaleMul': [0, 3, .01], 'walk.speed': [0, 4, .01],
	...Object.fromEntries(['shell', 'outer', 'core', 'bridge', 'web'].flatMap(L => [[`layer.${L}.speed`, [0, 4, .01]], [`layer.${L}.radius`, [.2, 2.5, .01]], [`layer.${L}.alpha`, [0, 3, .01]]])),
	...Object.fromEntries(['shell', 'outer', 'core', 'bridge'].map(L => [`layer.${L}.spin`, [-1, 1, .01]])),
	'bridge.alpha': [0, 4, .01], 'bridge.width': [0, 3, .01], 'bridge.flow': [-1, 1, .01], 'bridge.flowSpeed': [0, 4, .01],
	'core.scale': [.05, 1, .01], 'rotation.y': [-1, 1, .005], 'rotation.z': [-.5, .5, .005], 'rotation.diagram': [-.3, .3, .005],
	'noise.bumpMapSize': [0, 2, .01], 'noise.deformScale': [.1, 1.5, .01], 'noise.deformCore': [0, 1.5, .01], 'noise.deformMain': [0, 1.5, .01],
	'shell.outerProb0': [0, .6, .005], 'shell.outerProb1': [0, .6, .005], 'shell.outerOffset0': [0, 1, .01], 'shell.outerOffset1': [0, 1, .01],
	'view.yaw': [-180, 180, 1], 'view.pitch': [-89, 89, 1], 'view.roll': [-180, 180, 1], 'view.zoom': [.2, 4, .01], 'view.pan.x': [-800, 800, 1], 'view.pan.y': [-500, 500, 1], 'view.persp': [0, 1, .01],
	'shell.outerNoiseOffset0': [0, 1.5, .01], 'shell.outerNoiseOffset1': [0, 1.5, .01], 'shell.contourVisibility0': [0, .5, .005], 'shell.contourVisibility1': [0, .5, .005],
};
// recompile-kind sliders apply on release (each change = one shader compile), uniform ones apply while dragging
const SECTIONS = [
	['Palette', p => p.startsWith('palette.')],
	['Shape', p => ['motion.type0', 'motion.type1', 'core.type', 'core.scale', 'shape.icosaShell'].includes(p)],
	['Motion', p => p.startsWith('motion.') && !['motion.type0', 'motion.type1', 'motion.extraSin', 'motion.nIndexMultiplier1', 'motion.nIndexMultiplier2', 'motion.curlSize0', 'motion.curlStrength0'].includes(p)],
	['Size & look', p => ['radius.scale', 'grain', 'alpha'].includes(p) || p.startsWith('noise.')],
	['Rotation', p => p.startsWith('rotation.') && !p.startsWith('rotation.offset')],
	['Shell', p => p.startsWith('shell.') && RANGES[p]],
	['Pair (two orbs, one canvas)', p => ['pair.enabled', 'pair.distance', 'pair.angle', 'pair.sameOwner'].includes(p)],
	['Per orb & tether', p => p.startsWith('orb0.radius') || p.startsWith('orb1.radius') || p.startsWith('orb0.curl') || p.startsWith('orb1.curl') || p.startsWith('bridge.')],
	['Live shape (per frame)', p => ['rotation.offsetY', 'rotation.offsetZ', 'core.scaleMul', 'walk.speed'].includes(p)],
	['Layers (shell · outer · core · bridge · web)', p => p.startsWith('layer.')],
	['Time', p => ['time.speed', 'paused'].includes(p)],
	['View (camera) — drag = orbit · shift/right-drag = pan · wheel or pinch = zoom · double-click/tap = reset', p => /^view\.(yaw|pitch|roll|zoom|pan\.x|pan\.y|persp)$/.test(p)],
];

const CSS = `
#lhg-panel{position:fixed;top:12px;right:12px;width:290px;max-height:calc(100vh - 24px);overflow:auto;z-index:10000;
 background:rgba(14,14,16,.72);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);color:#cfcfcf;
 font:11px/1.35 "Courier New",monospace;border:1px solid rgba(255,255,255,.08);border-radius:6px;padding:8px 10px;user-select:none}
#lhg-panel.hidden{display:none}
#lhg-panel h1{font-size:11px;margin:0 0 6px;font-weight:normal;letter-spacing:.08em;color:#fff;display:flex;justify-content:space-between}
#lhg-panel details{border-top:1px solid rgba(255,255,255,.07);padding:4px 0}
#lhg-panel summary{cursor:pointer;color:#e9e9e9;outline:none}
#lhg-panel .row{display:grid;grid-template-columns:104px 1fr 44px;gap:6px;align-items:center;margin:3px 0}
#lhg-panel .row label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#a9a9a9}
#lhg-panel input[type=range]{width:100%;accent-color:#bbb;height:12px}
#lhg-panel input[type=color]{width:100%;height:16px;border:0;padding:0;background:none}
#lhg-panel select,#lhg-panel input[type=number],#lhg-panel button{background:rgba(255,255,255,.06);color:#ddd;border:1px solid rgba(255,255,255,.12);
 border-radius:3px;font:inherit;padding:1px 4px}
#lhg-panel button{cursor:pointer}#lhg-panel button:hover{background:rgba(255,255,255,.14)}
#lhg-panel .val{text-align:right;color:#8d8d8d}
#lhg-panel .bar{display:flex;gap:4px;flex-wrap:wrap;margin:4px 0}
#lhg-panel .hint{color:#777;margin-top:6px}
#lhg-panel .trk{position:relative;display:flex;align-items:center;min-width:0}
#lhg-panel .trk input{position:relative;z-index:1}
#lhg-panel .trk .tick{position:absolute;top:50%;left:calc(8px + (100% - 16px) * var(--t,0));width:2px;height:14px;margin:-7px 0 0 -1px;
 border-radius:1px;background:rgba(236,232,222,.55);pointer-events:none}
#lhg-panel .row.changed label{color:#e0a23a}#lhg-panel .row.changed label::before{content:'\u25CF ';font-size:8px;vertical-align:1px}
#lhg-panel .val.edit{cursor:text;border-radius:3px}#lhg-panel .val.edit:hover,#lhg-panel .val.edit:focus{background:rgba(255,255,255,.08);color:#ece8de;outline:none}
#lhg-panel input.num{width:100%;box-sizing:border-box;text-align:right;padding:0 2px;-moz-appearance:textfield}
#lhg-panel input.num::-webkit-inner-spin-button,#lhg-panel input.num::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}
#lhg-panel .row.off{opacity:.35}#lhg-panel .note{color:#8a7d5a;font-size:10px;margin:2px 0 4px}
`;

const fmt = v => (typeof v === 'number' ? (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(3)) : String(v));

export function installPanel(LHG, { visible = true } = {}) {
	if (document.getElementById('lhg-panel')) return;
	const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
	const root = document.createElement('div'); root.id = 'lhg-panel'; if (!visible) root.classList.add('hidden');
	const refreshers = [];
	const set = (path, v, dur = GLIDE) => { const r = LHG.set(path, v, { duration: dur }); if (!r.ok) console.warn('LHG', path, r.error); return r; };
	// Default value of each slider = the page's boot value: the URL layer records it the first time a path is changed
	// (LHG.__urlState.boot, also for values a shared link applied at load); otherwise the value read when the panel was built,
	// re-read once the boot fade has settled. The 3D view's boot values are fixed (src/view.js).
	const urlBoot = LHG.__urlState && LHG.__urlState.boot;
	const VIEW_DEFAULT = { 'view.yaw': 0, 'view.pitch': 0, 'view.roll': 0, 'view.zoom': 1, 'view.pan.x': 0, 'view.pan.y': 0, 'view.persp': 0 };
	const seen = new Map(); // path -> value when the panel was built
	const defaultOf = p => {
		if (p in VIEW_DEFAULT) return VIEW_DEFAULT[p];
		if (urlBoot && urlBoot.has(p)) { const s = urlBoot.get(p); return s === '' ? NaN : Number(s); }
		return seen.has(p) ? seen.get(p) : NaN;
	};
	const reseeDefaults = () => { for (const p of seen.keys()) if (!(urlBoot && urlBoot.has(p))) { const x = Number(LHG.get(p)); if (Number.isFinite(x)) seen.set(p, x); } };

	// header + iteration
	const qs = new URLSearchParams(location.search);
	let iter = Number(qs.get('iter') ?? qs.get('fxiteration') ?? 1);
	root.innerHTML = `<h1><span>ENTANGLED · LIVE</span><span id="lhg-x" style="cursor:pointer">×</span></h1>`;
	const itBar = document.createElement('div'); itBar.className = 'bar';
	itBar.innerHTML = `<button data-d="-1">◀</button><input id="lhg-iter" type="number" min="1" max="256" value="${iter}" style="width:52px">
	 <button data-d="1">▶</button><button id="lhg-morph" title="glide to this iteration (palette, motion, shape; keeps the RD path)">morph</button>
	 <button id="lhg-exact" title="reload: the exact original look of this iteration">exact</button><button id="lhg-reset">reset</button>`;
	root.appendChild(itBar);
	const iterInput = itBar.querySelector('#lhg-iter');
	const morph = n => { iter = ((n - 1 + 256) % 256) + 1; iterInput.value = iter; LHG.set('iteration.morph', iter, { duration: 120 }); setTimeout(refreshAll, 50); };
	itBar.querySelectorAll('button[data-d]').forEach(b => b.onclick = () => morph(Number(iterInput.value) + Number(b.dataset.d)));
	itBar.querySelector('#lhg-morph').onclick = () => morph(Number(iterInput.value));
	itBar.querySelector('#lhg-exact').onclick = () => LHG.set('iteration', Number(iterInput.value));
	itBar.querySelector('#lhg-reset').onclick = () => { LHG.reset(); iter = Number(qs.get('iter') ?? qs.get('fxiteration') ?? 1); iterInput.value = iter; setTimeout(refreshAll, 50); }; // full reset to the boot state (see LHG.reset)
	root.querySelector('#lhg-x').onclick = () => root.classList.add('hidden');

	const list = LHG.list();
	const sectionState = [];
	const used = new Set();
	for (const [title, match] of SECTIONS) {
		const items = list.filter(it => match(it.path) && !used.has(it.path));
		if (!items.length) continue;
		const det = document.createElement('details'); if (title === 'Palette' || title === 'Shape') det.open = true;
		det.innerHTML = `<summary>${title}</summary>`;
		const note = document.createElement('div'); note.className = 'note'; note.style.display = 'none'; det.appendChild(note);
		const rowsHere = [];
		for (const it of items) { used.add(it.path); const row = control(it); if (row) { row.dataset.path = it.path; det.appendChild(row); rowsHere.push(row); } }
		sectionState.push({ det, note, rows: rowsHere });
		root.appendChild(det);
	}
	// ---- Audio (nothing happens until a click: the module is imported, the mic opened / file played, inside the handler) ----
	{
		const det = document.createElement('details');
		det.innerHTML = `<summary>Audio (live)</summary>
		 <div class="row"><label>preset</label><select id="lhg-apre"><option>breather</option><option selected>speaker</option><option>storm</option></select><span></span></div>
		 <div class="bar"><button id="lhg-mic">🎙 enable mic</button><label style="cursor:pointer;border:1px solid rgba(255,255,255,.12);border-radius:3px;padding:1px 4px">
		 ♪ file<input id="lhg-afile" type="file" accept="audio/*" style="display:none"></label><button id="lhg-astop">stop</button></div>
		 <div id="lhg-ameter" class="hint">off — mic/file stay local, nothing is recorded or sent</div>`;
		root.appendChild(det);
		let live = null, meterIv = null;
		const meter = det.querySelector('#lhg-ameter'), pre = det.querySelector('#lhg-apre');
		const get = async () => { if (!live) { const m = await import('./audioLive.js'); live = new m.LiveAudio(LHG); } live.preset = pre.value; return live; };
		const showMeter = (kind) => {
			clearInterval(meterIv);
			meterIv = setInterval(() => { const f = live && live.features; if (!f || !live.running) return;
				const bar = x => '▮'.repeat(Math.round(x * 10)).padEnd(10, '·');
				meter.textContent = `${kind} · syl ${bar(f.syl)} · voiced ${f.voiced.toFixed(2)} · onset ${f.onset.toFixed(2)}`; }, 100);
		};
		pre.onchange = () => { if (live) live.preset = pre.value; };
		det.querySelector('#lhg-mic').onclick = async () => {
			try { await (await get()).enableMic(); showMeter('mic'); } catch (e) { meter.textContent = 'mic: ' + e.message; }
		};
		det.querySelector('#lhg-afile').onchange = async ev => {
			const f = ev.target.files && ev.target.files[0]; if (!f) return;
			try { await (await get()).playFile(f); showMeter('file ' + f.name); } catch (e) { meter.textContent = 'file: ' + e.message; }
		};
		root.addEventListener('dragover', e => e.preventDefault());
		root.addEventListener('drop', async e => {
			e.preventDefault(); const f = e.dataTransfer.files && e.dataTransfer.files[0];
			if (f && f.type.startsWith('audio')) { try { await (await get()).playFile(f); showMeter('file ' + f.name); det.open = true; } catch (err) { meter.textContent = 'file: ' + err.message; } }
		});
		det.querySelector('#lhg-astop').onclick = () => { if (live) live.stop(); clearInterval(meterIv); meter.textContent = 'off'; setTimeout(refreshAll, 600); };
	}

	// ---- Bubbles (SPACE lane): add / remove / content; drag them on the canvas with the mouse ----
	if (LHG.bubbles) {
		const det = document.createElement('details'); det.open = true;
		det.innerHTML = `<summary>Bubbles — drag a bubble to move it</summary>
		 <div class="row"><label>text</label><input id="lhg-btext" type="text" placeholder="(empty = plain bubble)" style="grid-column:span 2;background:rgba(255,255,255,.06);color:#ddd;border:1px solid rgba(255,255,255,.12);font:inherit"></div>
		 <div class="row"><label>radius</label><input id="lhg-brad" type="range" min="25" max="180" step="1" value="70"><span class="val">70</span></div>
		 <div class="row"><label>palette</label><select id="lhg-bpal"><option value="own">own (c1)</option><option value="swap">swap (c2)</option><option value="0.5">mix</option></select><span></span></div>
		 <div class="bar"><button id="lhg-badd">+ bubble</button><label style="cursor:pointer;border:1px solid rgba(255,255,255,.12);border-radius:3px;padding:1px 4px">+ image<input id="lhg-bimg" type="file" accept="image/*" style="display:none"></label>
		 <button id="lhg-bdel">− last</button><button id="lhg-bclear">clear</button><button id="lhg-vreset">reset view</button></div>
		 <div id="lhg-bcount" class="hint">0 bubbles</div>`;
		root.appendChild(det);
		// typing in the text field must not reach the page's key handlers (Space = pause, D = debug view, S = save PNG, P/digits = panel)
		det.querySelector('#lhg-btext').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') det.querySelector('#lhg-badd').click(); });
		const rad = det.querySelector('#lhg-brad'); rad.oninput = () => { rad.nextElementSibling.textContent = rad.value; };
		const count = det.querySelector('#lhg-bcount'); let n = 0;
		const spot = () => { const a = n * 2.39996, cx = innerWidth / 2, cy = innerHeight / 2, d = Math.min(cx, cy) * .78; return { x: cx + Math.cos(a) * d * 1.35, y: cy + Math.sin(a) * d, z: Math.sin(a * 1.7) * 150 }; };
		const addB = extra => { n++; const pal = det.querySelector('#lhg-bpal').value; const r = LHG.bubbles.add({ id: 'u' + n, pos: spot(), radius: Number(rad.value), palette: pal === 'own' || pal === 'swap' ? pal : Number(pal), ...extra }); if (!r.ok) count.textContent = r.error; else count.textContent = LHG.bubbles.list().length + ' bubbles'; };
		det.querySelector('#lhg-badd').onclick = () => { const t = det.querySelector('#lhg-btext').value.trim(); addB(t ? { text: t } : {}); };
		det.querySelector('#lhg-bimg').onchange = ev => { const f = ev.target.files && ev.target.files[0]; if (f) addB({ image: URL.createObjectURL(f), radius: Math.max(100, Number(rad.value)) }); ev.target.value = ''; };
		det.querySelector('#lhg-bdel').onclick = () => { const l = LHG.bubbles.list().filter(b => b.vis > .01); if (l.length) LHG.bubbles.remove(l[l.length - 1].id); setTimeout(() => { count.textContent = LHG.bubbles.list().length + ' bubbles'; }, 1500); };
		det.querySelector('#lhg-bclear').onclick = () => { LHG.set('bubbles.clear', 1); setTimeout(() => { count.textContent = LHG.bubbles.list().length + ' bubbles'; }, 2500); };
		det.querySelector('#lhg-vreset').onclick = () => { LHG.view.reset({ duration: 40 }); setTimeout(refreshAll, 800); };
		root.addEventListener('mousedown', e => e.stopPropagation());
		root.addEventListener('wheel', e => e.stopPropagation());
		root.addEventListener('dblclick', e => e.stopPropagation());
	}
	const hint = document.createElement('div'); hint.className = 'hint';
	hint.textContent = 'P panel · ←/→ iteration · 1–9 scene · shift+1–9 save scene · double-click (double-tap) a slider = back to its default (tick) · click a value to type it · arrows step finely (shift ×10)';
	root.appendChild(hint);
	document.body.appendChild(root);

	function row(label, input, val) {
		const r = document.createElement('div'); r.className = 'row';
		const l = document.createElement('label'); l.textContent = label; l.title = label; r.append(l, input);
		const v = document.createElement('span'); v.className = 'val'; if (val !== undefined) v.textContent = val; r.appendChild(v);
		return [r, v];
	}
	function control(it) {
		const p = it.path, label = p.replace(/^(palette|motion|shell|rotation|noise|pair|bridge)\./, '');
		if (p.startsWith('palette.')) {
			const inp = document.createElement('input'); inp.type = 'color'; inp.value = it.value;
			inp.oninput = () => set(p, inp.value, 12);
			const [r] = row(p.replace('palette.', ''), inp);
			refreshers.push(() => { inp.value = LHG.get(p); });
			return r;
		}
		if (p === 'motion.type0' || p === 'motion.type1' || p === 'core.type') {
			const sel = document.createElement('select');
			for (const [v, t] of p === 'core.type' ? CORE_TYPES : MOTION_TYPES) sel.add(new Option(t, v));
			sel.value = String(it.value); sel.onchange = () => { set(p, Number(sel.value)); setTimeout(refreshApplicable, 50); };
			const [r] = row(p === 'motion.type0' ? 'core motion' : p === 'motion.type1' ? 'shell motion' : 'core shape', sel);
			refreshers.push(() => { sel.value = String(LHG.get(p)); });
			return r;
		}
		if (['shape.icosaShell', 'pair.enabled', 'pair.sameOwner', 'paused', 'rotation.flip', 'rotation.coreZ'].includes(p)) {
			const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!Number(it.value) || it.value === true || it.value === 'true';
			cb.onchange = () => set(p, cb.checked ? 1 : 0, 0);
			const [r] = row({ 'pair.enabled': 'show partner', 'pair.sameOwner': 'same owner', 'shape.icosaShell': 'icosa shell' }[p] || label, cb);
			refreshers.push(() => { const v = LHG.get(p); cb.checked = !!Number(v) || v === true || v === 'true'; });
			return r;
		}
		const rng = RANGES[p] || (it.min !== undefined && it.max !== undefined ? [it.min, it.max, it.step || (it.max - it.min) / 200] : null);
		if (!rng) return null;
		const inp = document.createElement('input'); inp.type = 'range'; [inp.min, inp.max, inp.step] = rng.map(String);
		if (rng[2] < 1) inp.step = 'any'; // fractional grids snapped exact values on display/touch (1.147 → 1.1, 0 → −0.0016)
		const cur = Number(it.value ?? LHG.get(p)); inp.value = String(Number.isFinite(cur) ? cur : rng[0]);
		if (Number.isFinite(cur)) seen.set(p, cur);
		// track: the tick marks the default value (drawn under the thumb, never hit-tested)
		const trk = document.createElement('div'); trk.className = 'trk';
		const tick = document.createElement('i'); tick.className = 'tick'; trk.append(tick, inp);
		const [r, v] = row(label, trk, fmt(Number(inp.value)));
		const tol = (rng[1] - rng[0]) / 1000;
		const mark = () => {
			const d = defaultOf(p), t = (d - rng[0]) / (rng[1] - rng[0]);
			tick.style.display = Number.isFinite(t) && t >= 0 && t <= 1 ? '' : 'none'; tick.style.setProperty('--t', String(t));
			const off = Number.isFinite(d) && Math.abs(Number(inp.value) - d) > tol;
			r.classList.toggle('changed', off); tick.title = 'default ' + fmt(d) + (off ? ' (double-click the row to return)' : '');
		};
		const recompile = it.kind === 'recompile';
		const apply = () => { v.textContent = fmt(Number(inp.value)); set(p, Number(inp.value), recompile ? 0 : GLIDE); mark(); };
		if (recompile) { inp.oninput = () => { v.textContent = fmt(Number(inp.value)); mark(); }; inp.onchange = apply; } else inp.oninput = apply;
		const toDefault = () => { const d = defaultOf(p); if (!Number.isFinite(d) || inp.disabled) return; inp.value = String(d); apply(); };
		const onValue = e => e.target && e.target.closest && e.target.closest('.val, input.num');   // the readout / its field edit, never reset
		r.addEventListener('dblclick', e => { if (onValue(e)) return; e.preventDefault(); toDefault(); });
		// double-tap (touch / pen): two short taps within 300 ms, so the end of a drag followed by a tap does not count
		let down = null, lastTap = -1e9;
		r.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') down = { t: e.timeStamp, x: e.clientX, y: e.clientY }; }, { passive: true });
		r.addEventListener('pointerup', e => {
			if (e.pointerType === 'mouse' || !down || onValue(e)) { down = null; return; }
			const tap = e.timeStamp - down.t < 250 && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 10; down = null;
			if (!tap) { lastTap = -1e9; return; }
			if (e.timeStamp - lastTap < 300) { lastTap = -1e9; toDefault(); } else lastTap = e.timeStamp;
		}, { passive: true });
		// exact value: click the readout to type a number (Enter applies, Esc or leaving the field cancels); clamped to the
		// slider's range and to LHG.limits, so the field can never ask for more than the page allows
		v.tabIndex = 0; v.classList.add('edit'); v.title = 'click to type an exact value';
		const bounds = () => {
			let lo = rng[0], hi = rng[1]; const L = LHG.limits && LHG.limits[p];
			if (L && L.min !== undefined) lo = Math.max(lo, L.min); if (L && L.max !== undefined) hi = Math.min(hi, L.max);
			return [lo, hi];
		};
		const editValue = () => {
			if (inp.disabled || r.querySelector('input.num')) return;
			const [lo, hi] = bounds();
			const f = document.createElement('input'); f.type = 'number'; f.className = 'num'; f.min = String(lo); f.max = String(hi); f.step = 'any';
			f.value = String(Number(Number(inp.value).toPrecision(6))); v.style.display = 'none'; r.appendChild(f); f.focus(); f.select();
			let done = false;
			const close = ok => {
				if (done) return; done = true;
				const x = Number(f.value);
				if (ok && f.value.trim() !== '' && Number.isFinite(x)) { inp.value = String(Math.min(hi, Math.max(lo, x))); apply(); }
				f.remove(); v.style.display = '';
			};
			f.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); close(true); } else if (e.key === 'Escape') { e.preventDefault(); close(false); } });
			f.addEventListener('blur', () => close(false));
		};
		v.addEventListener('click', editValue);
		v.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); editValue(); } });
		// arrow keys on a focused slider: fine steps (1/200 of the range, shift = 1/20, alt = 1/2000); Home/End = range ends.
		// Handled here so 'any'-step sliders move by a useful amount and the page's own arrow keys never see them.
		inp.addEventListener('keydown', e => {
			const k = e.key; if (!/^(Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown)$/.test(k)) return;
			e.preventDefault(); e.stopPropagation(); if (inp.disabled) return;
			const span = rng[1] - rng[0], [lo, hi] = bounds();
			const unit = rng[2] >= 1 ? rng[2] : span / (e.altKey ? 2000 : 200);
			const d = (/Up|Right/.test(k) ? 1 : -1) * (/Page/.test(k) || e.shiftKey ? unit * 10 : unit);
			let x = k === 'Home' ? lo : k === 'End' ? hi : Number(inp.value) + d;
			if (rng[2] >= 1) x = Math.round(x / rng[2]) * rng[2];
			inp.value = String(Math.min(hi, Math.max(lo, Number(x.toPrecision(10))))); apply();
		});
		mark();
		refreshers.push(() => { const x = Number(LHG.get(p)); if (Number.isFinite(x)) { inp.value = String(x); v.textContent = fmt(x); } mark(); });
		return r;
	}
	function refreshApplicable() {
		if (!LHG.applicable) return;
		for (const sec of sectionState) {
			const reasons = new Set(); let off = 0;
			for (const r of sec.rows) {
				const a = LHG.applicable(r.dataset.path);
				r.classList.toggle('off', !a.active);
				r.title = a.active ? r.dataset.path : r.dataset.path + ' — ' + a.reason;
				for (const el of r.querySelectorAll('input,select')) el.disabled = !a.active;
				if (!a.active) { off++; reasons.add(a.reason); }
			}
			sec.note.style.display = off ? '' : 'none';
			sec.note.textContent = off ? `${off} control${off > 1 ? 's' : ''} inactive here: ${[...reasons].join('; ')}` : '';
		}
	}
	function refreshAll() { for (const f of refreshers) try { f(); } catch (e) {} refreshApplicable(); }
	refreshApplicable();
	setInterval(refreshApplicable, 500); // re-evaluate after morphs, partner fades, motion-type changes
	// the panel is built during the boot fade (frame ~15): re-sync every control once, after the fade has its final target, or after 30 s
	{ const t0 = Date.now(); const iv = setInterval(() => { if ((!LHG.morphing && LHG.frame > 120 && Number(LHG.get('alpha')) >= 1) || Date.now() - t0 > 30000) { clearInterval(iv); reseeDefaults(); refreshAll(); } }, 250); }

	// scenes 1–9: shift = save current values, plain = recall with a morph
	const SCENE_KEY = 'lhg.scenes';
	const loadScenes = () => { try { return JSON.parse(localStorage.getItem(SCENE_KEY)) || {}; } catch (e) { return {}; } };
	function snapshot() { const o = {}; for (const it of LHG.list()) if (it.kind !== 'reload' && it.kind !== 'morph' && it.value !== null && it.value !== undefined) o[it.path] = it.value; return o; }
	addEventListener('keydown', e => {
		if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
		if (e.code === 'KeyP') { root.classList.toggle('hidden'); return; }
		if (e.code === 'ArrowLeft') { morph(iter - 1); return; }
		if (e.code === 'ArrowRight') { morph(iter + 1); return; }
		const m = e.code.match(/^Digit([1-9])$/);
		if (m) {
			const sc = loadScenes();
			if (e.shiftKey) { sc[m[1]] = snapshot(); localStorage.setItem(SCENE_KEY, JSON.stringify(sc)); hint.textContent = `scene ${m[1]} saved`; }
			else if (sc[m[1]]) { LHG.applyScene(sc[m[1]], { duration: 120 }); hint.textContent = `scene ${m[1]}`; setTimeout(refreshAll, 50); }
			else { morph(Number(m[1]) * 28); hint.textContent = `slot ${m[1]} empty → iteration ${Number(m[1]) * 28}`; }
		}
	});
	return root;
}
