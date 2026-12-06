// Error log + containment notice for the three pages. A CLASSIC script, loaded before the page modules, so it also sees a
// module that fails to load or parse. Always on, nothing sent anywhere: an in-memory ring of the last 20 events (mirrored to
// sessionStorage so a reload after a GPU reset keeps them), shown only when something went wrong:
//   - an error before the orb has finished forming (preload), or - preload not finished 30 s after boot.
// On a healthy run it adds two event listeners and draws nothing. No timers before boot.
(function () {
	'use strict';
	if (window.__LHG_ERR) return;
	const T0 = performance.now(), KEY = 'lhg-errlog', MAX = 20;
	const since = () => ((performance.now() - T0) / 1000).toFixed(1) + 's';
	const ring = [], seen = new Map();
	let prev = []; try { const p = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (p && p.path === location.pathname) prev = p.ring || []; } catch (e) {}
	let rendererRef = null, getS = () => null, booted = false, noteShown = false;
	const where = err => { const m = String((err && err.stack) || '').match(/([^\/\s()]+\.js):(\d+):(\d+)/); return m ? `${m[1]}:${m[2]}:${m[3]}` : ''; };
	function add(kind, msg, at) {
		const k = kind + '|' + msg + '|' + at;
		if (seen.has(k)) { seen.get(k).n++; return false; }           // once per distinct message, counted after
		const e = { t: since(), kind, msg: String(msg).slice(0, 300), at: at || '', n: 1 };
		seen.set(k, e); ring.push(e); if (ring.length > MAX) ring.shift();
		try { sessionStorage.setItem(KEY, JSON.stringify({ path: location.pathname, ring })); } catch (e2) {}
		return true;
	}
	const S = () => { try { return getS() || {}; } catch (e) { return {}; } };
	const forming = () => !booted || S().isPreLoading !== 0;          // the orb has not finished forming yet
	function report(kind, msg, at) { if (add(kind, msg, at) && forming()) showNote(); }

	// ---- capture ----
	window.addEventListener('error', e => {
		const t = e.target;
		if (t && t !== window && (t.tagName === 'SCRIPT' || t.tagName === 'LINK')) return report('load', 'failed to load ' + (t.src || t.href || t.tagName), '');
		report('error', e.message || String(e.error), e.filename ? `${e.filename.split('/').pop()}:${e.lineno}:${e.colno}` : where(e.error));
	}, true);
	window.addEventListener('unhandledrejection', e => { const r = e.reason; report('rejection', (r && r.message) || String(r), where(r)); });

	// ---- details (the ring + the fields the ?diag=1 overlay prints) ----
	function details() {
		const s = S(), out = [`page ${location.pathname}${location.search}`, `t ${since()}  ${navigator.userAgent}`];
		try {
			const c = rendererRef && rendererRef.domElement, gl = rendererRef && rendererRef.getContext();
			const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
			out.push(`renderer ${gl ? (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : 'none'}  context lost ${gl ? gl.isContextLost() : 'n/a'}  gl.getError ${gl && !gl.isContextLost() ? gl.getError() : 'n/a'}`);
			out.push(`maxTex ${gl ? gl.getParameter(gl.MAX_TEXTURE_SIZE) : 'n/a'}  float target ext ${gl ? !!gl.getExtension('EXT_color_buffer_float') : 'n/a'}  float linear ${gl ? !!gl.getExtension('OES_texture_float_linear') : 'n/a'}`);
			out.push(`dpr ${devicePixelRatio}  canvas ${c ? c.width + 'x' + c.height : 'none'}  window ${innerWidth}x${innerHeight}`);
		} catch (e) { out.push('renderer info unavailable: ' + e.message); }
		out.push(`booted ${booted}  rAF calls ${s.rafCount ?? '\u2013'}  sim frame ${s.frame ?? '\u2013'}  preloading ${s.isPreLoading ?? '\u2013'} (stopped at ${s.preloadStoppedFrame ?? '\u2013'})  measuredFps ${s.measuredFps ?? '\u2013'}  fps ${s.fps ? s.fps.toFixed(1) : '\u2013'}`);
		out.push('events:'); for (const e of ring) out.push(`  ${e.t}  ${e.kind}  ${e.msg}${e.at ? ' @ ' + e.at : ''}${e.n > 1 ? `  (\u00d7${e.n})` : ''}`);
		if (!ring.length) out.push('  none');
		if (prev.length) { out.push('previous load of this page:'); for (const e of prev) out.push(`  ${e.t}  ${e.kind}  ${e.msg}${e.at ? ' @ ' + e.at : ''}`); }
		return out.join('\n');
	}
	function showNote() {
		if (noteShown) return; noteShown = true;
		const put = () => {
			const d = document.createElement('div'); d.id = 'lhg-err';
			d.style.cssText = 'position:fixed;left:12px;bottom:64px;z-index:20002;max-width:min(88vw,360px);font:14px/1.4 system-ui,-apple-system,sans-serif;color:#ece8de;' +
				'background:rgba(14,14,16,.9);border:1px solid rgba(255,255,255,.18);border-radius:10px;padding:10px 12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap';
			d.innerHTML = '<span>Something went wrong on this device.</span><button style="font:inherit;color:#111;background:#e0a23a;border:0;border-radius:7px;padding:5px 10px">Copy details</button><span role="button" title="close" style="cursor:pointer;color:#a9a397;margin-left:auto">&times;</span>';
			const [, btn, x] = d.children;
			btn.onclick = async () => { const txt = details(); try { await navigator.clipboard.writeText(txt); } catch (e) { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); } btn.textContent = 'Copied'; };
			x.onclick = () => d.remove();
			document.body.appendChild(d);
		};
		if (document.body) put(); else document.addEventListener('DOMContentLoaded', put);
	}

	window.__LHG_ERR = {
		ring, details, report,
		/** called by main.js right after the renderer exists: shader-error hook + the 30 s preload watchdog (both start at boot) */
		boot(renderer, getState) {
			rendererRef = renderer; getS = getState; booted = true;
			try {
				renderer.debug.onShaderError = (gl, program, vs, fs) => {
					const log = [gl.getProgramInfoLog(program), gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs)].filter(Boolean).join(' | ').trim();
					console.error('THREE shader compile/link error', log);
					report('shader', log || 'program link failed', '');
				};
			} catch (e) {}
			setTimeout(() => { if (S().isPreLoading !== 0) { add('watchdog', 'preload not finished 30 s after boot', ''); showNote(); } }, 30000);
		},
		/** a frame threw: logged once per distinct message; the caller keeps the loop running */
		frame(err) { if (add('frame', (err && err.message) || String(err), where(err))) { console.error('frame error (contained, the loop keeps running):', err); if (forming()) showNote(); } },
		/** an optional part (panel, view, API/bubbles, phone guards) failed to install: logged; the orb runs without it */
		part(name, err) { console.error(`optional part "${name}" failed; the orb continues without it:`, err); report('part:' + name, (err && err.message) || String(err), where(err)); },
	};
})();
