// Small helpers of the original. t = clamp, a = mapRange, o = queryProxy, i/s = benchmarkFrom/To.
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
export function clamp(v, lo, hi) { if (v < lo) v = lo; if (v > hi) v = hi; return v; }

export function mapRange(v, inMin, inMax, outMin, outMax, clampOut = false) {
	let r = outMin + (outMax - outMin) * (v - inMin) / (inMax - inMin);
	if (clampOut) r = clamp(r, outMin, outMax);
	return r;
}

/** q.name → URLSearchParams.get(name) (string | null), re-read from location each call */
export function queryProxy() {
	return new Proxy(new URLSearchParams(window.location.search), { get: (p, name) => p.get(name) });
}

// Benchmarks: benchmarkTo THROWS when benchmarkFrom stored a falsy time (performance.now()==0).
// Kept verbatim — it is observable behaviour (the preload state machine calls both).
const marks = {};
export function benchmarkFrom(name) { marks[name] = performance.now(); }
export function benchmarkTo(name) {
	if (!marks[name]) throw new Error("Benchmark with name '" + name + "' does not have a start time. Please call benchmarkFrom(name) before calling benchmarkTo");
	performance.now();
}

/** download helper (KeyS saves a PNG of the canvas) */
export const downloadBlob = (() => {
	const a = document.createElement('a');
	document.body.appendChild(a);
	a.style = 'display: none';
	return (blob, filename) => { const url = window.URL.createObjectURL(blob); a.href = url; a.download = filename; a.click(); window.URL.revokeObjectURL(url); };
})();
