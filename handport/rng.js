// Counter-based "squares" RNG (Widynski), shipped by the original as a tiny inline WASM module.
// random value k of a stream with seed s is squares(s + k) / 2^32 — position-indexed, so every
// draw's ORDER matters (we keep the original's draw order everywhere).
// Original identifiers: y/w/T (wasm), b = squares, z = squares4, F = rand01, M = SquaresRNG.
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
const WASM_B64 = 'AGFzbQEAAAABBgFgAX8BfAMDAgAABQMBAAAHHwMGbWVtb3J5AgAHc3F1YXJlcwAACHNxdWFyZXM0AAEKjgECPwECfiAArULHuuXf9tjQm2p+IgEgASABfnxCIIoiAiACfiABQse65d/22NCbanx8QiCKIgIgAn4gAXxCIIi6C0wBAn4gAK1Cx7rl3/bY0JtqfiIBQse65d/22NCbanwiAiABIAIgASABIAF+fEIgiiIBIAF+fEIgiiIBIAF+fEIgiiIBIAF+fEIgiLoL';

function base64ToBuffer(b64) {
	const s = atob(b64), u8 = new Uint8Array(s.length);
	for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
	return u8.buffer;
}
const wasm = new WebAssembly.Instance(new WebAssembly.Module(base64ToBuffer(WASM_B64)));
export const squares = wasm.exports.squares;
export const squares4 = wasm.exports.squares4;

/** uniform [0,1) for an absolute counter value */
export function rand01(counter) { return squares(counter) / 4294967296; }

export class SquaresRNG {
	#debug; #seed; #count = 0;
	constructor(seed, debug = false) {
		this.#seed = seed; this.#debug = debug;
		if (debug && seed == -1) this.#seed = Math.floor(1e4 * Math.random());
		if (debug) console.log('random seed: ', this.#seed);
	}
	random_dec() { const v = rand01(this.#seed + this.#count); this.#count++; return v; }
	random_num(a, b) { return a + (b - a) * this.random_dec(); }
	random_int(a, b) { return Math.floor(this.random_num(a, b + 1)); }
	random_bool(p) { return this.random_dec() < p; }          // p undefined → always false (still consumes a draw)
	random_choice(arr) { return arr[this.random_int(0, arr.length - 1)]; }
	random_shuffle(arr) {
		let j, i = arr.length;
		for (; i > 0;) { j = Math.floor(this.random_dec() * i); i--; [arr[i], arr[j]] = [arr[j], arr[i]]; }
		return arr;
	}
	get count() { return this.#count; }
}
