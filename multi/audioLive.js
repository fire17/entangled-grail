// Live audio → LHG for the real page. OFF until the user clicks: nothing here runs on load, the mic is opened ONLY inside
// the "enable mic" click handler (getUserMedia), a dropped/picked file is played through the browser only after that
// user gesture, and audio never leaves the page (no recording, no upload, no network). In automated captures nobody
// clicks, so no audio is ever played or captured.
//
// Features: a port of replica/audio/features.mjs (lhg-harness) on a WebAudio AnalyserNode (fftSize 2048, Blackman
// window — the offline code mimics exactly this), evaluated once per animation frame with dt = real frame time.
// Presets: port of replica/audio/map.mjs (breather / speaker / storm, same formulas, same SAFE clamps), applied with
// LHG.set every frame. The offline map additionally inverts the particle spring for radius (it knows the future);
// live we can't, so radius follows with the spring's natural ~8–11 frame lag.
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
const N = 2048;

export class LiveAudio {
	constructor(LHG) {
		this.LHG = LHG; this.ctx = null; this.analyser = null; this.src = null; this.stream = null; this.el = null;
		this.preset = 'speaker'; this.running = false; this.F = null; this.base = null; this.st = {};
	}
	/** must be called from a user gesture (click) */
	async enableMic() {
		await this.#ensureCtx();
		this.stop(false);
		this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
		this.src = this.ctx.createMediaStreamSource(this.stream);
		this.src.connect(this.analyser);                       // NOT connected to destination: the mic is never played back
		this.#start('mic');
	}
	/** must be called from a user gesture (file input change / drop) — plays the file through the speakers (user's choice) */
	async playFile(file) {
		await this.#ensureCtx();
		this.stop(false);
		this.el = new Audio(URL.createObjectURL(file));
		this.el.loop = true;
		this.src = this.ctx.createMediaElementSource(this.el);
		this.src.connect(this.analyser);
		this.analyser.connect(this.ctx.destination);
		await this.el.play();
		this.#start('file');
	}
	stop(restore = true) {
		this.running = false;
		if (this.el) { this.el.pause(); URL.revokeObjectURL(this.el.src); this.el = null; }
		if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; }
		if (this.src) { try { this.src.disconnect(); } catch (e) {} this.src = null; }
		if (this.analyser) try { this.analyser.disconnect(); } catch (e) {}
		if (restore && this.base) for (const [p, v] of Object.entries(this.base)) this.LHG.set(p, v, { duration: 30 });
	}
	async #ensureCtx() {
		if (!this.ctx) {
			this.ctx = new (window.AudioContext || window.webkitAudioContext)();
			this.analyser = this.ctx.createAnalyser();
			this.analyser.fftSize = N; this.analyser.smoothingTimeConstant = 0;
		}
		if (this.ctx.state === 'suspended') await this.ctx.resume();
	}
	#start(kind) {
		const g = p => this.LHG.get(p);
		// base = current look, so the preset modulates whatever iteration/palette is on screen
		this.base = { 'radius.scale': g('radius.scale'), 'motion.curlStrength0': g('motion.curlStrength0'), 'motion.curlStrength1': g('motion.curlStrength1'),
			'motion.curlSize1': g('motion.curlSize1'), 'motion.noiseScale': g('motion.noiseScale'), 'motion.blur': g('motion.blur'), grain: g('grain'),
			'palette.own.c1': g('palette.own.c1'), 'palette.own.c2': g('palette.own.c2'), 'time.offset': g('time.offset') || 0 };
		this.F = { rms: 0, env: 0, low: 0, mid: 0, high: 0, centroid: 0, flux: 0, onset: 0, voiced: 0, pitch: 0, silence: 0, syl: 0, sylRaw: 0 };
		this.formants = new Array(9).fill(0); this.norm = {}; this.prevMag = null; this.fluxHist = []; this.lastOnset = -1; this.quietFor = 0;
		this.pitchHist = []; this.st = { spin: 0 }; this.t = 0; this.last = performance.now();
		this.time = new Float32Array(N); this.db = new Float32Array(N / 2); this.mag = new Float64Array(N / 2);
		this.kind = kind; this.running = true;
		const loop = () => { if (!this.running) return; this.#tick(); requestAnimationFrame(loop); };
		requestAnimationFrame(loop);
	}
	#tick() {
		const now = performance.now(), dt = Math.min(.1, Math.max(1 / 240, (now - this.last) / 1e3)); this.last = now; this.t += dt;
		const SR = this.ctx.sampleRate, hz = SR / N, B = N / 2, F = this.F;
		this.analyser.getFloatTimeDomainData(this.time);
		this.analyser.getFloatFrequencyData(this.db);           // dB of |X|/N with Blackman — same scale as features.mjs
		for (let i = 0; i < B; i++) this.mag[i] = Math.pow(10, this.db[i] / 20);
		const frame = this.time, mag = this.mag;
		const normalise = (k, x) => { const n = this.norm[k] || (this.norm[k] = { max: 1e-4 }); n.max = Math.max(x, n.max * Math.exp(-dt / 8)); return Math.min(1, x / (n.max + 1e-6)); };
		const smooth = (prev, x, att, rel) => prev + (x - prev) * (1 - Math.exp(-dt / (x > prev ? att : rel)));
		let s2 = 0; for (let i = 0; i < N; i++) s2 += frame[i] * frame[i];
		const rmsN = Math.min(1, Math.max(0, (20 * Math.log10(Math.sqrt(s2 / N) + 1e-9) + 60) / 54));
		F.env = F.env + (rmsN - F.env) * (1 - Math.exp(-dt / (rmsN > F.env ? .02 : .3)));
		let lo = 0, mi = 0, hi = 0, num = 0, den = 0, flux = 0;
		for (let i = 1; i < B; i++) {
			const m = mag[i], f = i * hz;
			if (f >= 30 && f < 150) lo += m * m; else if (f >= 150 && f < 2000) mi += m * m; else if (f >= 2000 && f < 10000) hi += m * m;
			num += f * m; den += m;
			if (this.prevMag) flux += Math.max(0, m - this.prevMag[i]);
		}
		this.prevMag = Float64Array.from(mag);
		const centroid = den > 1e-9 ? Math.min(1, Math.max(0, Math.log2(num / den / 200) / Math.log2(8000 / 200))) : 0;
		F.rms = rmsN;
		F.low = smooth(F.low, normalise('low', Math.sqrt(lo)), .015, .2);
		F.mid = smooth(F.mid, normalise('mid', Math.sqrt(mi)), .02, .25);
		F.high = smooth(F.high, normalise('high', Math.sqrt(hi)), .005, .12);
		F.centroid = smooth(F.centroid, rmsN > .15 ? centroid : F.centroid, .1, .1);
		const fluxN = normalise('flux', flux); F.flux = fluxN;
		this.fluxHist.push(fluxN); if (this.fluxHist.length > 30) this.fluxHist.shift();
		const sorted = [...this.fluxHist].sort((a, b) => a - b), med = sorted[sorted.length >> 1];
		const mad = this.fluxHist.map(x => Math.abs(x - med)).sort((a, b) => a - b)[this.fluxHist.length >> 1] || 0;
		F.onset *= Math.exp(-dt / .12);
		if (fluxN > med + 2.5 * mad + .08 && (this.lastOnset < 0 || this.t - this.lastOnset > .08) && rmsN > .1) { F.onset = 1; this.lastOnset = this.t; }
		let voicedNow = 0, f0 = 0;
		if (rmsN > .12) {
			const minLag = Math.floor(SR / 400), maxLag = Math.min(Math.floor(SR / 70), N - 1);
			let r0 = 0; for (let i = 0; i < N; i++) r0 += frame[i] * frame[i];
			let best = 0, bestLag = 0;
			for (let lag = minLag; lag <= maxLag; lag += 2) { let r = 0; for (let i = 0; i < N - lag; i += 2) r += frame[i] * frame[i + lag]; const v = (2 * r) / (r0 + 1e-9); if (v > best) { best = v; bestLag = lag; } }
			voicedNow = best > .45 ? 1 : 0; f0 = bestLag ? SR / bestLag : 0;
		}
		F.voiced = smooth(F.voiced, voicedNow, .03, .15);
		if (f0 > 0 && voicedNow) {
			const p = Math.min(1, Math.max(0, Math.log2(f0 / 80) / Math.log2(400 / 80)));
			this.pitchHist.push(p); if (this.pitchHist.length > 5) this.pitchHist.shift();
			F.pitch = smooth(F.pitch, [...this.pitchHist].sort((a, b) => a - b)[this.pitchHist.length >> 1], .08, .08);
		}
		this.quietFor = rmsN < .12 && F.voiced < .2 ? this.quietFor + dt : 0;
		F.silence = smooth(F.silence, this.quietFor > 1.5 ? 1 : 0, .6, .1);
		const mel = f => 2595 * Math.log10(1 + f / 700), imel = m => 700 * (10 ** (m / 2595) - 1);
		const m0 = mel(250), m1 = mel(5000), nb = 9, bands = new Array(nb).fill(0);
		for (let b = 0; b < nb; b++) {
			const flo = imel(m0 + ((m1 - m0) * b) / nb), fhi = imel(m0 + ((m1 - m0) * (b + 1)) / nb);
			let e = 0; for (let i = Math.floor(flo / hz); i <= Math.ceil(fhi / hz) && i < B; i++) e += mag[i] * mag[i];
			bands[b] = Math.log10(e + 1e-10);
		}
		const mean = bands.reduce((a, x) => a + x, 0) / nb, gate = rmsN > .12 ? 1 : 0;
		for (let b = 0; b < nb; b++) this.formants[b] = smooth(this.formants[b], Math.max(-1, Math.min(1, ((bands[b] - mean) / 1.5) * gate)), .04, .15);
		F.sylRaw = F.sylRaw + (rmsN - F.sylRaw) * (1 - Math.exp(-dt / (rmsN > F.sylRaw ? .02 : .15)));
		const nm = this.norm.__syl || (this.norm.__syl = { max: .5, min: .3 });
		nm.max = Math.max(F.sylRaw, nm.max * Math.exp(-dt / 8) + (1 - Math.exp(-dt / 8)) * .3);
		nm.min = Math.min(F.sylRaw, nm.min + (nm.max - nm.min) * (1 - Math.exp(-dt / 8)) * .02);
		F.syl = Math.pow(Math.min(1, Math.max(0, (F.sylRaw - nm.min) / (nm.max - nm.min + 1e-3))), .7);
		F.formants = this.formants;
		const vals = PRESETS[this.preset](F, this.st, this.base, dt);
		// skip paths that are no-ops for the current look (e.g. motion.* on iterations without noise-orbit particles);
		// LHG applies the curtain-preserving limits (walk.speed / time.speed max, rotation / time.offset rate) itself
		for (const [p, v] of Object.entries(vals)) {
			if (this.LHG.applicable && !this.LHG.applicable(p).active) continue;
			this.LHG.set(p, typeof v === 'number' ? clamp(p, v, this.base) : v);
		}
		this.features = F;
	}
}

// ---- presets: replica/audio/map.mjs formulas, BASE = the look on screen when audio started ----
const SAFE_REL = { 'radius.scale': [.85, 1.25], 'motion.noiseScale': [.6, 2.2], grain: [.6, 1.6] }; // relative to base where base-dependent
const SAFE_ABS = { 'motion.curlStrength0': [.5, 3.2], 'motion.curlStrength1': [.2, 2.4], 'motion.curlSize1': [.6, 2.2], 'motion.blur': [0, .6] };
function clamp(p, v, base) {
	if (SAFE_ABS[p]) return Math.min(SAFE_ABS[p][1], Math.max(SAFE_ABS[p][0], v));
	if (SAFE_REL[p]) { const b = p === 'radius.scale' ? 1 : base[p]; return Math.min(SAFE_REL[p][1] * b, Math.max(SAFE_REL[p][0] * b, v)); }
	return v;
}
const hex2 = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const toHex = c => '#' + c.map(x => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join('');
const lin = x => (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4), srgb = x => (x <= .0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - .055);
function shade(h, bright, warm) { const c = hex2(h).map(lin).map(x => x * (1 + bright)); c[0] *= 1 + .35 * warm; c[2] *= 1 - .5 * warm; return toHex(c.map(x => srgb(Math.min(1, x)))); }
function follow(y = 0, x, att, rel, dt) { return y + (x - y) * (1 - Math.exp(-dt / (x > y ? att : rel))); }

export const PRESETS = {
	breather(r, s, B) {
		return {
			'radius.scale': B['radius.scale'] * (1 + .16 * Math.pow(r.syl, .8) + .03 * r.onset),
			'motion.curlStrength1': B['motion.curlStrength1'] * (1 + .8 * r.onset) * (1 - .3 * r.silence),
			'palette.own.c1': shade(B['palette.own.c1'], .7 * r.syl, .1 * r.syl),
			'palette.own.c2': shade(B['palette.own.c2'], 0, .2 * r.voiced),
			grain: B.grain * (1 - .15 * r.syl),
		};
	},
	speaker(r, s, B, dt) {
		const fm = r.formants, lowF = (fm[0] + fm[1] + fm[2]) / 3, highF = (fm[6] + fm[7] + fm[8]) / 3;
		s.spin = (s.spin || 0) + dt * .9 * r.voiced * (r.pitch - .2); // ≤ .72 s per s: inside LHG.limits['time.offset'].rate (1)
		return {
			'radius.scale': B['radius.scale'] * (1 + .16 * Math.pow(r.syl, .8) + .04 * r.onset),
			'motion.curlStrength0': B['motion.curlStrength0'] * (1 + .55 * r.voiced * Math.max(0, lowF + .3) + .5 * r.onset),
			'motion.curlStrength1': B['motion.curlStrength1'] * (1 + 1.2 * r.voiced * Math.max(0, highF + .3) + .8 * r.onset),
			'motion.curlSize1': B['motion.curlSize1'] * (1 + .35 * (lowF - highF) * r.voiced),
			'motion.blur': B['motion.blur'] + .25 * r.high * r.high,
			grain: B.grain * (1 + .3 * r.high * r.high),
			'time.offset': B['time.offset'] + s.spin,
			'palette.own.c1': shade(B['palette.own.c1'], .7 * r.syl, .25 * (r.pitch - .35) * r.voiced),
			'palette.own.c2': shade(B['palette.own.c2'], 0, .2 * r.voiced),
		};
	},
	storm(r, s, B, dt) {
		s.flux = follow(s.flux, r.flux, .02, .06, dt);
		return {
			'radius.scale': B['radius.scale'] * (1 + .14 * r.syl + .10 * r.onset),
			'motion.noiseScale': B['motion.noiseScale'] * Math.pow(2, 1.5 * (r.centroid - .5)),
			'motion.curlStrength0': B['motion.curlStrength0'] * (1 + .8 * s.flux + .6 * r.onset),
			'motion.curlStrength1': B['motion.curlStrength1'] * (1 + 1.5 * r.onset + 1.2 * r.mid * r.mid),
			'motion.curlSize1': B['motion.curlSize1'] * (1 + .5 * r.mid * r.mid),
			'motion.blur': B['motion.blur'] + .3 * r.high,
			grain: B.grain * (1 + .4 * r.onset),
			'palette.own.c1': shade(B['palette.own.c1'], .8 * r.syl, .2 * (r.centroid - .5)),
		};
	},
};
