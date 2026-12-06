// Shareable URL state for the three pages: every setting changed through LHG.set or LHG.applyScene (the Studio, the control
// panel, the API, ?lhgset)
// is written into the address bar, and a link opened fresh re-applies it. Nothing is reloaded and no history entries are
// added (history.replaceState, debounced 300 ms).
//
// URL scheme (one query parameter per changed setting; only values that differ from the page's boot value appear):
//   s.<path>=<value>          e.g.  s.grain=0  s.palette.own.c1=%23ff8800  s.layer.shell.spin=0.5  s.iteration.morph=74
//   numbers are kept to 6 significant digits; colours as #rrggbb; booleans as 0/1; arrays/objects as JSON
//   The URL holds the value IN FORCE (LHG.get read back at write time), never the requested one: a limit that clamps a
//   request (e.g. time.speed max 1.5) is written as the clamped value; a tween or rate-limited glide is re-read until it lands.
// Parameters this file never touches (kept as they are when it rewrites the URL):
//   iter, fxiteration, chain, fxchain, noshuffle, panel, diag, orbs, gov, lhgset, lhg_* (and anything else not starting "s.")
// Reserved for the 3D view (separate layer, src/view.js): v.<key>
// Not recorded: iteration / chain (they reload the page and write iter/chain themselves), view.* (see above), and the
// multi page's orbs.* / links (its ?orbs= scene sets them at boot and stays the way to share an orb layout).
const PREFIX = 's.';
const SKIP = p => p === 'iteration' || p === 'chain' || p.startsWith('view.') || p.startsWith('orbs.') || p === 'links';
const enc = v => {
	if (typeof v === 'number') return String(Number.isFinite(v) ? Number(v.toPrecision(6)) : v);
	if (typeof v === 'boolean') return v ? '1' : '0';
	if (v === null || v === undefined) return '';
	if (typeof v === 'object') return JSON.stringify(v);
	return String(v);
};
const dec = s => {
	if (s === '') return null;
	if (/^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return Number(s);
	if (/^[[{]/.test(s)) { try { return JSON.parse(s); } catch (e) { return s; } }
	return s;
};

export function installUrlState(LHG) {
	if (!LHG || LHG.__urlState) return;
	const boot = new Map();                       // path -> boot value (string form), captured the first time a path changes
	const changed = new Map();                    // path -> current value (string form), in first-change order
	let timer = 0, applying = false, settleTries = 0;
	const requested = new Map();                  // path -> requested value (string form); only to know when a glide has landed
	const write = () => {
		timer = 0;
		const p = new URLSearchParams(location.search);
		for (const k of [...p.keys()]) if (k.startsWith(PREFIX)) p.delete(k);
		let moving = false;
		for (const path of [...changed.keys()]) {
			if (path === 'iteration.morph') { p.set(PREFIX + path, changed.get(path)); continue; }
			let now; try { now = enc(LHG.get(path)); } catch (e) { now = changed.get(path); }
			const landed = now === requested.get(path);
			if (!landed) moving = true;                              // still gliding toward the request (tween / slew): re-read later
			// at its boot value: omit it from the URL; forget it only once it has LANDED there (a glide that has not started
			// moving yet also reads as the boot value and must stay tracked until it arrives)
			if (boot.has(path) && boot.get(path) === now) { if (landed) changed.delete(path); continue; }
			changed.set(path, now); p.set(PREFIX + path, now);
		}
		const qs = p.toString().replace(/%2F/gi, '/').replace(/%2C/gi, ',');
		const url = location.pathname + (qs ? '?' + qs : '') + location.hash;
		if (url !== location.pathname + location.search + location.hash) history.replaceState(history.state, '', url);
		if (moving && ++settleTries < 40) timer = setTimeout(write, 250); else settleTries = 0;   // stop after ~10 s (clamped values never reach the request)
	};
	const schedule = () => { if (applying) return; clearTimeout(timer); settleTries = 0; timer = setTimeout(write, 300); };
	const note = (path, value) => {
		if (SKIP(path)) return;
		if (path === 'iteration.morph') {             // a morph replaces palette + motion: drop earlier palette/motion entries
			for (const k of [...changed.keys()]) if (k.startsWith('palette.') || k.startsWith('motion.')) changed.delete(k);
			changed.delete(path); changed.set(path, enc(value)); return schedule();
		}
		const v = enc(value);
		requested.set(path, v); changed.set(path, v);   // the value written is read back from LHG.get at write time
		schedule();
	};
	const origSet = LHG.set, origReset = LHG.reset;
	LHG.set = function (path, value, opts) {
		if (typeof path === 'string' && !SKIP(path) && path !== 'iteration.morph' && !boot.has(path)) {
			try { boot.set(path, enc(LHG.get(path))); } catch (e) {}
		}
		const r = origSet.call(this, path, value, opts);
		if (r && r.ok !== false && typeof path === 'string') note(path, value);
		return r;
	};
	LHG.reset = function (path) {
		const r = origReset.call(this, path);
		if (!path) { changed.clear(); requested.clear(); } else { changed.delete(path); requested.delete(path); }
		schedule();
		return r;
	};
	// a scene applied in one go (Studio moods, panel scenes 1-9) is recorded like the same values set one by one
	const origScene = LHG.applyScene;
	if (typeof origScene === 'function') LHG.applyScene = function (scene, opts) {
		const paths = scene && typeof scene === 'object' ? Object.keys(scene).filter(p => !SKIP(p) && p !== 'iteration.morph') : [];
		for (const p of paths) if (!boot.has(p)) { try { boot.set(p, enc(LHG.get(p))); } catch (e) {} }
		const r = origScene.call(this, scene, opts);
		if (r && r.ok !== false) for (const p of paths) if (!(r.errors && r.errors[p])) note(p, scene[p]);
		return r;
	};
	// Share reads a snapshot now, not after the debounce or after a glide reaches its target.
	// Reuse write()'s boot/changed tracking and clamped readback; keep its glide polling alive.
	const flush = () => { clearTimeout(timer); write(); return location.href; };
	LHG.__urlState = { changed, boot, flush, url: flush };
	// apply the shared state once, in the order it was written (instant, no glide)
	const want = [...new URLSearchParams(location.search)].filter(([k]) => k.startsWith(PREFIX) && k.length > PREFIX.length);
	if (want.length) {
		applying = true;
		for (const [k, raw] of want) {
			const path = k.slice(PREFIX.length);
			if (SKIP(path)) continue;
			try {
				const r = LHG.set(path, dec(raw), { duration: 0 });
				if (!r || r.ok === false) console.warn('URL setting not applied:', path, r && r.error);
			} catch (e) { console.warn('URL setting not applied:', path, e && e.message); }
		}
		applying = false;
	}
}
