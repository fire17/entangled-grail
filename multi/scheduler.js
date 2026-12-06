// Frame-clock tween + timeline scheduler for LHG (pure: no DOM, no three.js — unit-tested in tools/test-scheduler.mjs).
//
// Order inside step(f) — chosen so a path retargeted every frame can never stall:
//   1. advance EXISTING tweens to frame f (a dur-1 tween started at f−1 lands now);
//   2. fire the timeline events due at f (new tweens start from the value that just landed);
//   3. give tweens created at f their first step immediately.
// Progress of a tween created at frame s with duration d, evaluated at frame f: k = min(1, (f − s + 1) / d).
// So dur 1 reaches its target on the frame it was set (no delay); dur d reaches it after d frames, the first step
// being taken on the creation frame. On k ≥ 1 the exact target value is applied (no lerp/round-trip residue).
export function createScheduler({ applyNow }) {
	const tweens = new Map();   // path → { start, dur, ease, at(e) → value, exact }
	let events = [];
	let fire = () => {};

	function stepOne(p, tw, f) {
		const k = Math.min(1, (f - tw.start + 1) / tw.dur);
		if (k >= 1) { applyNow(p, tw.exact); tweens.delete(p); return; }
		applyNow(p, tw.at(tw.ease(Math.max(0, k))));
	}
	return {
		tweens,
		/** register a tween created at frame `start` */
		add(path, tw) { tweens.set(path, tw); },
		cancel(path) { tweens.delete(path); },
		clear() { tweens.clear(); },
		setEvents(list) { events = list.slice().sort((a, b) => a.frame - b.frame); },
		get pendingEvents() { return events.length; },
		onEvent(fn) { fire = fn; },
		step(f) {
			for (const [p, tw] of [...tweens]) if (tw.start < f) stepOne(p, tw, f);            // 1
			while (events.length && events[0].frame <= f) fire(events.shift(), f);            // 2
			for (const [p, tw] of [...tweens]) if (tw.start >= f) stepOne(p, tw, f);           // 3
		},
	};
}
