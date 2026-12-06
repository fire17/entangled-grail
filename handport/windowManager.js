// Multi-window registry over localStorage (original class `Re`): each browser window registers
// {id, shape:{x,y,w,h} (screen px), metaData} in localStorage "windows"; the "storage" event
// tells the other windows about joins/leaves (winChange) and metaData edits (metaDataChange).
// This is how the two halves of a pair (ETH + TEZOS window) find and "entangle" each other.
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
export class WindowManager {
	#windows; #count; #id; #onShapeChange; #onWinChange; #onMetaChange;
	constructor() {
		const self = this;
		addEventListener('storage', ev => {
			if ('windows' == ev.key) {
				const next = JSON.parse(ev.newValue);
				const changed = self.#didWindowsChange(self.#windows, next);
				const metaChanges = self.#metaDataChanges(self.#windows, next);
				self.#windows = next;
				for (let k = 0; k < metaChanges.length; k++) if (self.#onMetaChange) self.#onMetaChange(metaChanges[k]);
				if (changed && self.#onWinChange) self.#onWinChange();
			}
		});
		window.addEventListener('beforeunload', function () {
			const idx = self.getWindowIndexFromId(self.#id);
			self.#windows.splice(idx, 1);
			self.updateWindowsLocalStorage();
		});
	}
	#didWindowsChange(a, b) {
		if (a.length != b.length) return true;
		let changed = false;
		for (let k = 0; k < a.length; k++) if (a[k].id != b[k].id) changed = true;
		return changed;
	}
	#metaDataChanges(prev, next) {
		const out = [];
		for (let k = 0; k < next.length; k++) {
			const w = next[k];
			for (let j = 0; j < prev.length; j++) {
				const old = prev[j];
				if (w.id == old.id) for (const [key, value] of Object.entries(w.metaData)) {
					const was = old.metaData[key];
					if (null == was) out.push({ id: w.id, key, value, newlyAdded: true });
					if (JSON.stringify(was) !== JSON.stringify(value)) out.push({ id: w.id, key, value, newlyAdded: false });
				}
			}
		}
		return out;
	}
	init(metaData) {
		this.#windows = JSON.parse(localStorage.getItem('windows')) || [];
		this.#count = localStorage.getItem('count') || 0;
		this.#count++;
		this.#id = this.#count;
		const entry = { id: this.#id, shape: this.getWinShape(), metaData };
		this.#windows.push(entry);
		localStorage.setItem('count', this.#count);
		this.updateWindowsLocalStorage();
	}
	setMetaData(key, value) {
		const me = this.getThisWindowData();
		if (me.metaData[key] != value) {
			me.metaData[key] = value;
			console.log("set metaData '" + key + "'' to " + value);
			const idx = this.getWindowIndexFromId(this.#id);
			this.#windows[idx].metaData = me.metaData;
			this.updateWindowsLocalStorage();
			return true;
		}
		return false;
	}
	getWinShape() { return { x: window.screenLeft, y: window.screenTop, w: window.innerWidth, h: window.innerHeight }; }
	getWindowIndexFromId(id) { let idx = -1; for (let k = 0; k < this.#windows.length; k++) if (this.#windows[k].id == id) idx = k; return idx; }
	updateWindowsLocalStorage() { localStorage.setItem('windows', JSON.stringify(this.#windows)); }
	update() {
		const s = this.getWinShape(), me = this.getThisWindowData();
		if (!me) return; // registry lost our entry (another tab rewrote it): skip instead of throwing (original would throw)
		if (s.x != me.shape.x || s.y != me.shape.y || s.w != me.shape.w || s.h != me.shape.h) {
			const idx = this.getWindowIndexFromId(this.#id);
			this.#windows[idx].shape = s;
			if (this.#onShapeChange) this.#onShapeChange();
			this.updateWindowsLocalStorage();
		}
	}
	setWinShapeChangeCallback(cb) { this.#onShapeChange = cb; }
	setWinChangeCallback(cb) { this.#onWinChange = cb; }
	setMetaDataChangeCallback(cb) { this.#onMetaChange = cb; }
	getWindows() { return this.#windows; }
	numWindows() { return this.#windows.length; }
	getThisWindowData() { return this.#windows[this.getWindowIndexFromId(this.#id)]; }
	getThisWindowID() { return this.#id; }
}
