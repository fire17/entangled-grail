// Platform layer: replaces the fxhash SDK ($fx) and the window-pairing identity (the original's
// R/S/_/V/C/I/E/D block). Reads BOTH the replica's short params and the original's fx* params:
//   ?iter=N  | ?fxiteration=N      iteration 1..256 (default 1)
//   ?chain=ETHEREUM|TEZOS | ?fxchain=…  which half of the pair this window is (default ETHEREUM)
//   ?noshuffle=1                    identity iteration↔pair mapping (else the 2..256 shuffle)
//   ?preview=1                      fxhash preview mode ($fx.isPreview)
//   ?wallets=a,b | ?fxwalletsowner=a&fxwalletsowner=b   owner wallets (same owner ⇒ merge mode)
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
import { rand01 } from './rng.js';
import { queryProxy } from './util.js';

const params = new URLSearchParams(window.location.search);

export const fx = {
	iteration: Number(params.get('iter') ?? params.get('fxiteration')) || 1,
	isPreview: params.get('preview') === '1',
	features(f) { this._features = f; },
	getFeatures() { return this._features; },
	preview() { /* fxhash capture trigger — no-op locally */ },
};

export function chain() { return params.get('chain') || params.get('fxchain') || 'ETHEREUM'; }
export function walletsOwner() {
	if (params.get('wallets')) return params.get('wallets').split(',');
	return params.getAll('fxwalletsowner') || [];
}
/** 0 = ETHEREUM window, 1 = TEZOS window */
export const instanceIndex = 'tezos' == chain().toLowerCase() ? 1 : 0;

// Pairing table: ETH iteration k is paired with TEZOS iteration pairOf[k].
const order = [];
for (let k = 1; k < 256; k++) order.push(k + 1);
const pairOf = {}, inversePair = {};
if (1 != queryProxy().noshuffle) {
	let j, i = order.length;
	for (; i > 0;) { j = Math.floor(rand01(i) * i); i--; [order[i], order[j]] = [order[j], order[i]]; }
}
order.unshift(1);
order.forEach((it, k) => { pairOf[k += 1] = it; inversePair[it] = k; });

export const iteration = {
	actual: () => fx.iteration,
	/** the iteration whose DNA this window renders (ETH: itself; TEZOS: mapped back through the pairing) */
	resolved: () => (0 == instanceIndex ? fx.iteration : inversePair[fx.iteration]),
	pair: () => (0 == instanceIndex ? pairOf : inversePair)[fx.iteration],
	getPairs: () => pairOf,
};
