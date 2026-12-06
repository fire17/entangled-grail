// FPS governor: keeps the frame rate steady and responsive; highest quality the hardware can hold.
// Measures the real frame interval and steps quality levers DOWN when the device cannot hold the target rate, and back UP
// when it has headroom, with hysteresis and back-off so the level never flips visibly.
// Level 0 = the exact original path. The governor is pinned to level 0 (idle) with ?gov=off, and in preview/headless
// (the capture harness runs on a virtual clock), so a capable device and the pixel gate see no change at all.
// ?gov=<n> forces level n (testing). design: notes/FPS-GOVERNOR.md
const LEVELS = [
	{ name: 'exact' },
	// L1: slice the preload (RD batches / tracer steps / ordering ms per frame). Same polyline (each slice computes the same
	// steps), the orb forms over more frames; the frame no longer carries a burst of up to 250 tracer passes.
	{ name: 'preload-slices', preload: { rdBatches: 1, tracerSteps: 25, orderMs: 4 } },
];
// Lever F (steps per frame): the physics is per STEP (spring .01, damping .9, no dt) while its target moves on the wall clock,
// so a device at 30 fps runs the spring at half the designed rate per second → more lag and overshoot. The intended look is
// 60 physics steps per wall second × time.speed. k = floor(ideal + .3), ideal = 60 · speed · update interval, k >= 1; k = 1 at
// 60 fps and speed 1 (today's path), and k = 1 below speed 1 unless the device is slow. Caps: 2 at speed <= 1, 4 above. The
// measured interval includes the extra steps, so k is held by a floor: if the frame gets slower than F_FLOOR_MS while k > 1,
// the cap drops by one (frame rate wins over the look). No steps are added during the preload (lever P handles that phase).
const K_MAX = 4, K_MAX_SPEED1 = 2, F_FLOOR_MS = 40;
const WINDOW = 30, SLOW = 1.18, FAST = 1.05, DOWN_AFTER = 2000, UP_AFTER = 5000, MIN_GAP = 3000;

export function createGovernor({ pinned = false, targetMs = 1000 / 60 } = {}) {
	const q = new URLSearchParams(location.search).get('gov');
	const off = pinned || q === 'off';
	// TEST ONLY: ?gov_k=<n> forces n physics steps per displayed frame (also in preview/headless and during preload) and holds the
	// quality level at 0, so a run on a slower virtual clock can be compared step for step with a 60-step run. Absent = no effect.
	const kq = new URLSearchParams(location.search).get('gov_k'), forcedK = kq !== null && /^[1-8]$/.test(kq) ? +kq : null;
	const forced = !off && q !== null && /^\d+$/.test(q) ? Math.min(+q, LEVELS.length - 1) : null;
	let level = forced ?? 0, why = off ? (pinned ? 'idle (preview/headless)' : 'off (?gov=off)') : forced !== null ? 'forced (?gov=' + q + ')' : 'start';
	const win = []; let last = 0, med = 0, slowSince = null, fastSince = null, lastChange = -1e9, lastUp = -1e9, upBlockedUntil = 0, backoff = 10000;
	let kMax = K_MAX, k = 1, kDropAt = 0;
	const median = () => { const s = [...win].sort((a, b) => a - b); return s[s.length >> 1]; };
	function set(l, now, reason) { level = l; lastChange = now; slowSince = fastSince = null; win.length = 0; why = reason; }
	return {
		/** once per rAF call, with performance.now() */
		tick(now) {
			if (last) { const d = now - last; if (d > 0 && d < 250) { win.push(d); if (win.length > WINDOW) win.shift(); } } // >250 ms = hidden tab / stall: ignore
			last = now;
			if (win.length < WINDOW) return;
			med = median();
			if (off || forced !== null || forcedK !== null) return;
			const slow = med > targetMs * SLOW, fast = med < targetMs * FAST;
			if (slow) { fastSince = null; slowSince ??= now; } else if (fast) { slowSince = null; fastSince ??= now; } else slowSince = fastSince = null;
			if (slow && level < LEVELS.length - 1 && now - slowSince > DOWN_AFTER && now - lastChange > MIN_GAP) {
				if (now - lastUp < 10000) { upBlockedUntil = now + backoff; backoff *= 2; } // went up and fell back: wait longer before trying again
				set(level + 1, now, `median ${med.toFixed(1)} ms > ${(targetMs * SLOW).toFixed(1)} for ${DOWN_AFTER / 1000} s`);
			} else if (fast && level > 0 && now - fastSince > UP_AFTER && now - lastChange > MIN_GAP && now > upBlockedUntil) {
				lastUp = now; set(level - 1, now, `median ${med.toFixed(1)} ms < ${(targetMs * FAST).toFixed(1)} for ${UP_AFTER / 1000} s`);
			}
		},
		/** physics steps for this displayed frame (1 = the original path); speed = time.speed (1 when unset) */
		steps(speed = 1, preloading = false) {
			if (forcedK !== null) return (k = forcedK);
			if (off || !med || preloading || speed <= 1 && med < 1000 / 45) return (k = 1);
			const interval = med < 12 ? 2 * med : med;                       // the original's >80 fps rule runs update() every 2nd rAF
			const now = performance.now();
			if (k > 1 && med > F_FLOOR_MS && kMax > 1 && now - kDropAt > MIN_GAP) { kMax--; kDropAt = now; why = `steps capped at ${kMax}: ${med.toFixed(1)} ms > ${F_FLOOR_MS}`; }
			return (k = Math.max(1, Math.min(kMax, speed <= 1 ? K_MAX_SPEED1 : K_MAX, Math.floor(60 * speed * interval / 1000 + .3))));
		},
		get level() { return level; },
		/** preload work caps for rdPolyline (null = the original per-frame budgets) */
		preloadCap() { return LEVELS[level].preload || null; },
		/** one line for the ?diag=1 meter */
		line() { return `gov L${level} ${LEVELS[level].name}  steps ${k} (max ${kMax})  frame ms ${med ? med.toFixed(1) : '–'} (target ${targetMs.toFixed(1)})  why ${why}`; },
	};
}
