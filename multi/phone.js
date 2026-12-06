// Phone robustness for the published pages. Nothing here draws into the canvas or touches three.js state; on a desktop
// that never loses its GPU context and has float render targets, the only effect is two event listeners.
//  • webglcontextlost  → a visible notice instead of a silently frozen canvas (three.js already stops rendering while lost).
//  • webglcontextrestored → the page restarts itself: the particle state lives only on the GPU and is gone, so the piece
//    re-forms from its start (a reload rebuilds every GPU resource exactly as on first load). More than 3 losses in 2 minutes
//    → stop auto-restarting and offer a Reload button (a phone that keeps dropping the context would otherwise loop).
//  • start-up check (throwaway context, never the page's): float render targets incomplete → a clear message instead of a
//    black canvas; OES_texture_float_linear missing → a small note (the walkers' path samples a float texture linearly).
//  • ?diag=1 → an on-screen panel: renderer, MAX_TEXTURE_SIZE, float support, DPR, canvas backing size, frame time, losses.
//    Off by default; nothing is sent anywhere.
import { fusedStatus } from '../src/fusedSim.js';
const KEY = 'lhg-ctxloss';
const css = 'position:fixed;left:50%;transform:translateX(-50%);z-index:20000;color:#ece8de;font:16px/1.45 system-ui,-apple-system,sans-serif;' +
	'background:rgba(12,12,14,.9);border:1px solid rgba(255,255,255,.15);border-radius:12px;padding:14px 18px;text-align:center;max-width:min(92vw,380px)';
function notice(id, html, top = '40%') {
	let d = document.getElementById(id);
	if (!d) { d = document.createElement('div'); d.id = id; document.body.appendChild(d); }
	d.style.cssText = css + `;top:${top}`; d.innerHTML = html; return d;
}
const reloadBtn = '<button onclick="location.reload()" style="margin-top:12px;font:inherit;color:#111;background:#e0a23a;border:0;border-radius:8px;padding:9px 18px">Reload</button>';
const recentLosses = () => { try { const now = Date.now(); return (JSON.parse(sessionStorage.getItem(KEY) || '[]')).filter(t => now - t < 120000); } catch { return []; } };
const noteLoss = () => { try { const l = recentLosses(); l.push(Date.now()); sessionStorage.setItem(KEY, JSON.stringify(l)); return l.length; } catch { return 1; } };

function probe() {
	const c = document.createElement('canvas'), gl = c.getContext('webgl2');
	if (!gl) return { webgl2: false };
	const dbg = gl.getExtension('WEBGL_debug_renderer_info');
	const r = { webgl2: true, renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE),
		cbf: !!gl.getExtension('EXT_color_buffer_float'), linear: !!gl.getExtension('OES_texture_float_linear') };
	const tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 4, 4, 0, gl.RGBA, gl.FLOAT, null);
	const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tx, 0);
	r.floatTarget = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
	gl.deleteFramebuffer(fb); gl.deleteTexture(tx); gl.getExtension('WEBGL_lose_context')?.loseContext();
	return r;
}

/** call once, right after the renderer's canvas is in the document; getFrames() = the page's frame counter */
export function installPhoneGuards(canvas, getFrames, getState = () => null) {
	let losses = 0;
	canvas.addEventListener('webglcontextlost', e => {
		e.preventDefault(); losses++;
		canvas.style.visibility = 'hidden'; // hide the browser's lost-canvas placeholder (white + sad face); the page background shows instead
		if (!document.body.style.background || document.body.style.background === 'transparent') document.body.style.background = '#111';
		const n = noteLoss();
		notice('lhg-lost', n > 3
			? '<div style="font-size:18px;margin-bottom:6px">The graphics keep resetting</div><div style="color:#a9a397">This device stopped the graphics several times in a row, probably for lack of memory.</div>' + reloadBtn
			: '<div style="font-size:18px;margin-bottom:6px">The device paused the graphics</div><div style="color:#a9a397">The orb will restart from the beginning as soon as the graphics come back.</div>' + reloadBtn);
	}, false);
	canvas.addEventListener('webglcontextrestored', () => {
		if (recentLosses().length > 3) return;          // keep the manual Reload button: do not loop
		notice('lhg-lost', '<div style="font-size:18px">Restarting…</div>');
		location.reload();                               // rebuilds every GPU resource; the piece re-forms from its start
	}, false);

	const p = probe();
	if (!p.webgl2 || !p.floatTarget || p.maxTex < 1225)
		notice('lhg-unsupported', `<div style="font-size:18px;margin-bottom:6px">This device cannot run the orb</div><div style="color:#a9a397">${
			!p.webgl2 ? 'It has no WebGL2.' : !p.floatTarget ? 'Its graphics cannot render into floating-point textures, which the particle simulation needs.' : 'Its largest texture is ' + p.maxTex + ' px; the simulation needs 1225.'}</div>`, '30%');
	else if (!p.linear)
		notice('lhg-linear', '<div style="font-size:14px;color:#cfc9bc">Note: this device lacks smooth float-texture sampling (OES_texture_float_linear), so the walkers\' path may differ from the original. <a href="#" onclick="this.parentNode.parentNode.remove();return false" style="color:#e0a23a">OK</a></div>', 'auto;bottom:16px');

	if (DIAG) installDiagOverlay(canvas, getFrames, getState, p);
}

// ---- ?diag=1 overlay: live, copyable, independent of the render loop (setInterval + its own passive rAF timer) ----
const DIAG = new URLSearchParams(location.search).get('diag') === '1';
const T0 = performance.now(), stamp = () => ((performance.now() - T0) / 1000).toFixed(1) + 's';
const diagErrors = [], diagEvents = [];
if (DIAG) {   // installed at import time, before boot, so early errors are caught too
	window.addEventListener('error', e => { if (diagErrors.length < 3) diagErrors.push(`${stamp()} ${e.message} @ ${(e.filename || '').split('/').pop()}:${e.lineno}:${e.colno}`); });
	window.addEventListener('unhandledrejection', e => { if (diagErrors.length < 3) { const r = e.reason; diagErrors.push(`${stamp()} unhandled rejection: ${r && r.message ? r.message : String(r)}${r && r.stack ? ' @ ' + (r.stack.split('\n')[1] || '').trim() : ''}`); } });
}
// preload (RD field → tracer → ordering → polyline) as seen from OUTSIDE rdPolyline (its stage fields are private):
// time since navigation, frames and sim-frame rate during preload vs after. If rdPolyline ever exposes a read-only
// `progress` getter ({ state, rdSteps, tracerStep, rawPoints }), the stage is shown too.
function preloadLine(S, pre, now) {
	const nav = s => (s / 1000).toFixed(1) + 's';   // performance.now() counts from navigation start
	const stage = (() => { try { const g = S.rdPolyline && S.rdPolyline.progress; return g ? ` stage ${g.state} rd ${g.rdSteps} tracer ${g.tracerStep} toOrder ${g.rawPoints} ordered ${g.polyline ?? '–'}${g.fallback ? '  FALLBACK PATH' : ''}${g.diag ? '\n' + g.diag : ''}` : ''; } catch { return ''; } })();
	if (pre.doneAt === null) {
		const secs = pre.tStart ? (now - pre.tStart) / 1000 : 0, simF = (S.frame ?? 0) - (pre.simAtStart ?? 0);
		return `PRELOADING for ${secs.toFixed(1)}s (since nav ${nav(now)})  sim frames ${simF} (${secs ? (simF / secs).toFixed(1) : '–'}/s)${stage}`;
	}
	const preSecs = (pre.doneAt - (pre.tStart ?? pre.doneAt)) / 1000, preF = pre.doneFrame - (pre.simAtStart ?? 0);
	const postSecs = (now - pre.postT0) / 1000, postF = (S.frame ?? 0) - pre.postSim0;
	return `preload DONE at nav+${nav(pre.doneAt)} (sim frame ${pre.doneFrame}; took ${preSecs.toFixed(1)}s / ${preF} frames = ${preSecs ? (preF / preSecs).toFixed(1) : '–'}/s)  after: ${postSecs ? (postF / postSecs).toFixed(1) : '–'}/s${stage}`;
}
// fused sim step (default; ?fused=0 off): which path ran on this device: off / ON n pass(es), max outputs m / FALLBACK (why)
function fusedLine() {
	const f = fusedStatus;
	if (f.state === 'off') return 'fused off (?fused=0: the six separate passes)';
	if (f.state === 'on') return `fused ON: ${f.passes} pass${f.passes > 1 ? 'es (4+2 split)' : ' (all 6 outputs)'}, max draw buffers ${f.maxOut}`;
	return `fused ${f.state.toUpperCase()}: ${f.why} → the separate passes run`;
}
// spec shader trim (opt-in ?spec=1, handport page only): off / ON with what was removed / FALLBACK. Works together with ?fused=1:
// the fused pass is assembled from the current (trimmed) shader text, so both apply at once.
function specLine() {
	const st = window.__LHG_SPEC_STATE;
	if (!st) return 'spec: not on this page (handport only)';
	if (!st.enabled) return 'spec off (add ?spec=1 to try it)';
	const log = window.__LHG_SPEC, e = log && log[log.length - 1];
	if (!e) return 'spec ON: no shader built yet';
	if (e.fallback) return `spec FALLBACK: ${e.fallback} → the full shader runs`;
	const both = fusedStatus.state === 'on' ? ' (fused pass uses the trimmed shader)' : '';
	return `spec ON: removed ${e.removed.length ? e.removed.join(' + ') : 'nothing (no dead code for this iteration)'}, noise calls ${e.cnoiseBefore - 1}→${e.cnoiseAfter - 1}${both}`;
}
function installDiagOverlay(canvas, getFrames, getState, p) {
	canvas.addEventListener('webglcontextlost', () => diagEvents.push(`${stamp()} webglcontextlost`));
	canvas.addEventListener('webglcontextrestored', () => diagEvents.push(`${stamp()} webglcontextrestored`));
	let resizes = 0, lastSize = `${canvas.width}x${canvas.height}`, winResizes = 0;
	window.addEventListener('resize', () => winResizes++);
	// frame timing from our own rAF: it fires once per displayed frame, so it slows down exactly when the page does
	const ft = []; let lastTs = 0, worst = 0, worstAt = '';
	const preload = { doneAt: null, doneFrame: null, simAtStart: null, tStart: null, postSim0: null, postT0: null };
	const tick = ts => { const St = getState() || {};
		if (preload.tStart === null && St.frame !== undefined) { preload.tStart = performance.now(); preload.simAtStart = St.frame; }
		if (preload.doneAt === null && St.isPreLoading === 0) { preload.doneAt = performance.now(); preload.doneFrame = St.frame; preload.postSim0 = St.frame; preload.postT0 = preload.doneAt; }
		if (lastTs) { const d = ts - lastTs; ft.push(d); if (ft.length > 120) ft.shift(); if (d > worst && performance.now() - T0 > 3000) { worst = d; worstAt = stamp(); } } lastTs = ts; requestAnimationFrame(tick); };
	requestAnimationFrame(tick);
	const box = document.createElement('div'); box.id = 'lhg-diag';
	box.style.cssText = 'position:fixed;left:6px;top:6px;right:6px;z-index:20001;font:11px/1.35 ui-monospace,Menlo,monospace;color:#e8e4da;background:rgba(0,0,0,.78);padding:8px 10px;border-radius:8px;white-space:pre-wrap;word-break:break-word;max-height:60vh;overflow:auto';
	const pre = document.createElement('div'); box.appendChild(pre);
	const btn = document.createElement('button'); btn.textContent = 'Copy diagnostics';
	btn.style.cssText = 'margin-top:6px;font:13px system-ui,sans-serif;color:#111;background:#e0a23a;border:0;border-radius:6px;padding:6px 12px';
	box.appendChild(btn); document.body.appendChild(box);
	let text = '', lastRaf = getFrames(), lastSim = null, lastT = performance.now(), simRate = 0, rafRate = 0, glErr = 'n/a';
	const gl = (() => { try { return canvas.getContext('webgl2'); } catch { return null; } })();
	setInterval(() => {
		const S = getState() || {}, now = performance.now(), dt = (now - lastT) / 1000;
		const raf = getFrames(); rafRate = (raf - lastRaf) / dt; lastRaf = raf;
		if (lastSim !== null) simRate = ((S.frame ?? 0) - lastSim) / dt; lastSim = S.frame ?? 0; lastT = now;
		const size = `${canvas.width}x${canvas.height}`; if (size !== lastSize) { resizes++; lastSize = size; }
		if (gl && !gl.isContextLost()) { const e = gl.getError(); glErr = e ? '0x' + e.toString(16) : 'none'; } else glErr = 'context lost';
		const avg = ft.length ? ft.reduce((a, b) => a + b, 0) / ft.length : 0, last = ft.length ? ft[ft.length - 1] : 0;
		const lines = [
			`t ${stamp()}   ${navigator.userAgent.match(/(Chrome|Version)\/[\d.]+/)?.[0] || ''}  ${p.renderer || ''}`,
			`frame ms  last ${last.toFixed(1)}  avg ${avg.toFixed(1)} (${avg ? (1000 / avg).toFixed(0) : '–'} fps)  worst ${worst.toFixed(0)} @${worstAt || '–'}`,
			`rAF calls ${raf} (${rafRate.toFixed(1)}/s)   sim frame ${S.frame ?? '–'} (${simRate.toFixed(1)}/s)`,
			`measuredFps ${S.measuredFps ? S.measuredFps.toFixed(1) : '– (set at rAF call 29)'}   fps now ${S.fps ? S.fps.toFixed(1) : '–'}   skip rule ${S.fps > 80 ? 'ACTIVE (every 2nd frame skipped)' : 'off'}`,
			preloadLine(S, preload, now),
			S.gov ? S.gov.line() : 'gov n/a',
			fusedLine(),
			specLine(),
			`paused ${!!S.paused}`,
			`dpr ${devicePixelRatio}  canvas ${size}  css ${canvas.style.width}×${canvas.style.height}  canvas resizes ${resizes}  window resize events ${winResizes}`,
			`maxTex ${p.maxTex}  float target ${p.floatTarget ? 'ok' : 'NO'}  float linear ${p.linear ? 'yes' : 'NO'}  gl.getError ${glErr}`,
			`context events: ${diagEvents.length ? diagEvents.join(' | ') : 'none'}`,
			`errors: ${diagErrors.length ? diagErrors.join(' | ') : 'none'}`];
		text = lines.join('\n'); pre.textContent = text;
	}, 1000);
	btn.onclick = async () => {
		const out = 'LHG diag ' + location.pathname + location.search + '\n' + text;
		try { await navigator.clipboard.writeText(out); btn.textContent = 'Copied'; }
		catch { const ta = document.createElement('textarea'); ta.value = out; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); btn.textContent = 'Copied'; }
		setTimeout(() => (btn.textContent = 'Copy diagnostics'), 2000);
	};
}

// ---- touch shell (no pixel change): no page zoom from pinch / double-tap; control panel CLOSED at load on every screen,
//      one small "Controls" button opens/closes it (P keeps toggling it) ----
(function touchShell() {
	const st = document.createElement('style');
	st.textContent = `html,body{touch-action:manipulation;overscroll-behavior:none}
@media (max-width:640px){#lhg-panel{left:8px!important;right:8px!important;top:auto!important;bottom:calc(max(var(--lhg-dock, 0px), 56px) + 8px)!important;width:auto!important;max-height:min(58vh, calc(100vh - 52px - max(var(--lhg-dock, 0px), 56px)))!important;max-height:min(58dvh, calc(100dvh - 52px - max(var(--lhg-dock, 0px), 56px)))!important;font-size:14px!important;line-height:1.45!important;padding:10px 12px!important}
#lhg-panel .row{grid-template-columns:110px 1fr 52px!important;margin:6px 0!important}#lhg-panel summary{padding:6px 0!important}#lhg-panel button,#lhg-panel select,#lhg-panel input[type=number]{font-size:14px!important;padding:4px 8px!important}#lhg-panel input[type=range]{height:24px!important}}
#lhg-toggle{position:fixed;right:12px;bottom:12px;z-index:10001;box-sizing:border-box;width:var(--lhg-toggle-w, 96px);height:40px;padding:0;text-align:center;
font:15px system-ui,-apple-system,sans-serif;color:#ece8de;background:rgba(18,18,22,.88);border:1px solid rgba(255,255,255,.22);border-radius:20px;display:none}
@media (pointer:coarse){#lhg-toggle{height:44px;border-radius:22px}}
@media (max-width:640px){#lhg-toggle{bottom:calc(var(--lhg-sheet, 0px) + 12px)}}`;
	document.head.appendChild(st);
	document.addEventListener('gesturestart', e => e.preventDefault()); // iOS Safari ignores user-scalable=no; this stops the page pinch-zoom
	// One Controls button. With the Studio sheet loaded (window.LHG.studio + #lhg-studio) it opens/closes the sheet; otherwise
	// it shows/hides the control panel. A panel is closed the first time it is seen, unless it carries data-keep (opened on
	// purpose, e.g. the sheet's Advanced button). Fixed width; the label follows the state: Controls / Close.
	let btn = null, seenPanel = null;
	const studio = () => (window.LHG && window.LHG.studio && document.getElementById('lhg-studio') ? window.LHG.studio : null);
	const label = () => { const s = studio(), p = document.getElementById('lhg-panel');
		btn.textContent = (s ? s.isOpen() : !!(p && !p.classList.contains('hidden'))) ? 'Close' : 'Controls'; };
	const iv = setInterval(() => {
		const p = document.getElementById('lhg-panel');
		if (!p && !studio()) return;
		if (!btn) {
			btn = document.createElement('button'); btn.id = 'lhg-toggle'; document.body.appendChild(btn);
			btn.onclick = () => { const s = studio(), q = document.getElementById('lhg-panel'); if (s) s.toggle(); else if (q) q.classList.toggle('hidden'); label(); };
		}
		if (p && p !== seenPanel) { seenPanel = p; if (!p.dataset.keep) p.classList.add('hidden'); }   // closed by default on every width
		btn.style.display = 'block';
		label();
	}, 300);
	setTimeout(() => { if (!btn) clearInterval(iv); }, 120000);
})();

// Visible credit (licensing): a quiet "i" button in the top-left corner (44 px touch target) that opens a small card naming
// the original artwork and linking to the notice. DOM only, never the canvas (the gate reads the canvas). Top-left is free on
// every width: the panel sits top-right on desktop and docks at the bottom on phones; the bar, button and sheet are at the bottom.
(function credit() {
	if (document.getElementById('lhg-credit')) return;
	const st = document.createElement('style');
	st.textContent = `#lhg-credit{position:fixed;left:8px;top:8px;z-index:10002;font:var(--lhg-fs,12px)/1.45 var(--lhg-font,system-ui,-apple-system,sans-serif)}
#lhg-credit .i{box-sizing:border-box;width:44px;height:44px;padding:0;margin:0;border:0;background:none;cursor:pointer;display:grid;place-items:center;-webkit-tap-highlight-color:transparent}
#lhg-credit .i span{display:grid;place-items:center;width:24px;height:24px;border-radius:50%;border:1px solid var(--lhg-line,rgba(255,255,255,.14));
 color:var(--lhg-fg-faint,#857f73);background:rgba(18,18,22,.45);font:italic 600 13px/1 Georgia,'Times New Roman',serif}
#lhg-credit .i:hover span,#lhg-credit .i[aria-expanded=true] span{color:var(--lhg-fg,#ece8de);border-color:var(--lhg-fg-faint,#857f73)}
#lhg-credit .i:focus{outline:none}#lhg-credit .i:focus-visible span{box-shadow:0 0 0 2px var(--lhg-accent,#e0a23a)}
#lhg-credit .card{display:none;margin:0 0 0 6px;box-sizing:border-box;width:min(300px,calc(100vw - 28px));padding:10px 12px;border-radius:var(--lhg-radius,10px);
 background:var(--lhg-bg,rgba(18,18,22,.78));border:1px solid var(--lhg-line,rgba(255,255,255,.14));color:var(--lhg-fg-dim,#b9b3a6);
 -webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);box-shadow:0 6px 24px rgba(0,0,0,.35)}
#lhg-credit.open .card{display:block}#lhg-credit .card p{margin:0 0 6px}#lhg-credit .card b{color:var(--lhg-fg,#ece8de);font-weight:600}
#lhg-credit .card a{color:var(--lhg-accent,#e0a23a);text-decoration:none;display:inline-block;padding:4px 0;margin-right:14px}#lhg-credit .card a:hover{text-decoration:underline}`;
	document.head.appendChild(st);
	const box = document.createElement('div'); box.id = 'lhg-credit';
	box.innerHTML = '<button type="button" class="i" aria-expanded="false" aria-controls="lhg-credit-card" title="About this piece" aria-label="About this piece"><span>i</span></button>' +
		'<div class="card" id="lhg-credit-card" role="dialog" aria-label="Credits"><p>A study of <b>“Entangled”</b> by <b>Bjørn Staal</b> (fxhash VERTEX 2024).</p>' +
		'<a href="../NOTICE.md">Credits and licences</a><a href="../about.html">All pages</a></div>';
	const btn = box.querySelector('.i');
	const show = on => { box.classList.toggle('open', on); btn.setAttribute('aria-expanded', String(on)); };
	btn.addEventListener('click', () => show(!box.classList.contains('open')));
	box.addEventListener('mousemove', e => e.stopPropagation());   // same guard as the bar: the original controller cancels window mousemoves
	document.addEventListener('keydown', e => { if (e.key === 'Escape' && box.classList.contains('open')) show(false); });
	document.addEventListener('pointerdown', e => { if (box.classList.contains('open') && !box.contains(e.target)) show(false); }, { passive: true });
	const add = () => document.body.appendChild(box);
	if (document.body) add(); else addEventListener('DOMContentLoaded', add, { once: true });
})();
