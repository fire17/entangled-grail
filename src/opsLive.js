// Live Agent Operations → the many-orbs screen. INERT unless the page is opened with ?ops=<collector url>
// (?ops=1 = http://127.0.0.1:8199). No agent data is stored in the repo or the build: everything is read live.
//
// Source (read-only): GET <url>/orbs, the collector's minimal endpoint (CORS for akeyo.io + localhost, ETag "o<rev>",
// 304 on If-None-Match), polled every 2 s. Shape: {rev, t, agents:[{id, status, last_activity, ctx_pct, family,
// children:[{label, type, status}]}]}: down/paused agents already excluded, no paths or tool lines in it.
// Each ACTIVE genie becomes an orb: status busy or idle, or any child running. Up to 8 orbs (the engine limit), ranked
// busy first, then running children, then recency; every other agent counts in one quiet "+N dormant" chip.
// Per orb LOOK from the agent's state: palette hue = model family (claude / gpt / astra / other, + a slight per-id offset),
// saturation/lightness from busy vs idle and recency, `effort` (when present) → particle energy (speed ×, shell motion,
// core size). The background gradient stays shared. Motion: orbs.K.speed from activity recency (busy 1.5–2, idle 0.4) × energy;
// orbs.K.size from the children count,
// orbs.K.vis from the agent's context %, and a label with the genie id. The orb↔agent mapping is stable
// (an orb keeps its agent while that agent stays shown); orbs arrive and leave with the engine's fades.
// On a failed fetch a quiet "ops offline" chip shows and the orbs stay as they are.
// LHG.ops = { agents(), on(cb) → off, orbOf(agentId) } lets other layers (bubbles) attach per-agent content; agents() items
// are [{orbId (null when not shown), id, status, ctx_pct, children:[{id: label#index, label, type, state, ctx:{pct:null}}]}]
// (the endpoint has no per-child ctx). 'lhg:ops' fires on window once LHG.ops exists.
//
// PRIVACY: only these fields are read: id, status, last_activity, ctx_pct, children[].{label,type,status}. Nothing else
// is kept; the raw JSON is dropped as soon as it is normalised.
import { ensureUi } from './ui.js';

const q = new URLSearchParams(location.search);
const RAW = q.get('ops');
const BASE = !RAW ? null : RAW === '1' ? 'http://127.0.0.1:8199' : /^https?:\/\//.test(RAW) ? RAW.replace(/\/+$/, '') : null;

if (BASE) start();

function start() {
	const MAX = 8, POLL_MS = 2000;
	let agents = [];                    // normalised, ranked (all agents)
	const subs = new Set();
	const orbOfAgent = new Map();       // agent id → orb id
	let etag = null, useEtag = true, offline = false, inflight = false, lastFetch = 0;

	// ---------------- data ----------------
	const toMs = v => {
		if (v === null || v === undefined || v === '') return 0;
		if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
		const n = Number(v); if (Number.isFinite(n)) return n < 1e12 ? n * 1000 : n;
		const d = Date.parse(v); return Number.isFinite(d) ? d : 0;
	};
	const isRunning = c => /^(running|busy|active|working)$/i.test(String(c.state ?? ''));
	const strOrNull = (v, n) => (typeof v === 'string' && v ? v.toLowerCase().slice(0, n) : null);   // null / non-string = unknown
	function normChild(c, k) {
		if (!c || typeof c !== 'object') return null;
		const label = c.label !== undefined && c.label !== null ? String(c.label) : '';
		return { id: label + '#' + k, label, type: c.type !== undefined ? String(c.type) : undefined, state: String(c.status ?? ''), ctx: { pct: null },
			model: strOrNull(c.model, 64), effort: strOrNull(c.effort, 16) };
	}
	function normAgent(a) {
		if (!a || a.id === undefined) return null;
		const children = Array.isArray(a.children) ? a.children.map(normChild).filter(Boolean) : [];
		const running = children.filter(isRunning).length;
		const status = String(a.status ?? 'unknown').toLowerCase();
		const pct = Number(a.ctx_pct), ctxPct = a.ctx_pct !== null && a.ctx_pct !== undefined && Number.isFinite(pct) ? pct : null;
		return {
			id: String(a.id), status, lastActivity: toMs(a.last_activity), ctxPct,
			// read only when the collector adds them (defensive: any non-string is ignored)
			model: strOrNull(a.model, 64), effort: strOrNull(a.effort, 16),
			children, childrenRunning: running, childCount: children.length,
			active: status === 'busy' || status === 'idle' || running > 0,
		};
	}
	function rank(list) {
		return list.slice().sort((x, y) =>
			(y.active - x.active) || ((y.status === 'busy') - (x.status === 'busy')) ||
			(y.childrenRunning - x.childrenRunning) || (y.lastActivity - x.lastActivity) || (x.id < y.id ? -1 : 1));
	}

	async function fetchState() {
		if (inflight) return; inflight = true; lastFetch = Date.now();
		try {
			const opts = { cache: 'no-store', credentials: 'omit' };
			if (useEtag && etag) opts.headers = { 'If-None-Match': etag };
			let r;
			try { r = await fetch(BASE + '/orbs', opts); }
			catch (e) {   // If-None-Match is not a CORS-safelisted header: a server without preflight support rejects it; retry plain
				if (opts.headers) { useEtag = false; r = await fetch(BASE + '/orbs', { cache: 'no-store', credentials: 'omit' }); } else throw e;
			}
			if (r.status === 304) { setOffline(false); return; }
			if (!r.ok) throw new Error('HTTP ' + r.status);
			const tag = r.headers.get('ETag'); if (tag) etag = tag;
			let raw = await r.json();
			const next = rank((Array.isArray(raw && raw.agents) ? raw.agents : []).map(normAgent).filter(Boolean));
			raw = null;   // drop everything not normalised
			agents = next; setOffline(false); apply();
			for (const cb of subs) { try { cb(api.agents()); } catch (e) { console.warn('ops subscriber', e); } }
		} catch (e) { setOffline(true); }
		finally { inflight = false; }
	}
	// ---------------- orbs ----------------
	const LHG = () => window.LHG;
	const set = (p, v, o) => { const r = LHG().set(p, v, o); if (r && r.ok === false) console.warn('ops', p, r.error); return r; };
	const liveOrbs = () => (LHG().orbs ? LHG().orbs.list() : []).filter(o => !o.removing);
	function slotPos(k) {   // free orbs on a ring round the centre, golden-angle spaced
		const W = innerWidth, H = innerHeight, a = k * 2.39996 - Math.PI / 2, r = Math.min(W, H) * .33;
		return [W / 2 + Math.cos(a) * r * Math.min(1.6, W / H), H / 2 + Math.sin(a) * r];
	}
	// ---- per-orb LOOK from the agent's state (not one shared preset) ----
	// hue family from the model family (claude · gpt · astra · other / unknown), each a distinct hue range; within a
	// family every agent gets a slight stable offset from its id (±14°) so orbs of one family stay distinguishable;
	// status + recency: busy = saturated and lit, idle = cooled and dimmer, stale = greyer; effort: particle energy.
	const FAMILY = [['claude', 268, m => /claude|opus|sonnet|haiku|fable/.test(m)], ['gpt', 176, m => /^(gpt|o\d|codex|openai)/.test(m)],
		['astra', 36, m => /astra/.test(m)]];
	const familyOf = m => { if (!m) return 'unknown'; for (const [f, , t] of FAMILY) if (t(m)) return f; return 'other'; };
	const FAMILY_BASE = { claude: 268, gpt: 176, astra: 36, other: 332, unknown: 210 };
	const EFFORT = { low: 0, medium: 1, high: 2, xhigh: 3, max: 4, ultracode: 4 };
	const hashHue = id => { let h = 2166136261; for (const ch of id) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return ((h >>> 0) % 360); };
	const hueOf = a => FAMILY_BASE[familyOf(a.model)] + (hashHue(a.id) / 360 - .5) * 28;
	function hsl(h, s, l) {   // → #rrggbb
		h = ((h % 360) + 360) % 360; s = Math.max(0, Math.min(1, s)); l = Math.max(0, Math.min(1, l));
		const k = n => (n + h / 30) % 12, f = n => l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
		return '#' + [f(0), f(8), f(4)].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
	}
	function look(a) {
		const age = a.lastActivity ? (Date.now() - a.lastActivity) / 1000 : 1e9, fresh = Math.max(0, Math.min(1, 1 - age / 300));
		const busy = a.status === 'busy', h = hueOf(a);
		const sat = (busy ? .78 : .42) * (.55 + .45 * fresh) * (a.model ? 1 : .7), warm = busy ? -10 : 10;   // busy leans warmer, idle cooler; unknown model is muted
		const palette = [hsl(h + warm, sat * .5, .07), hsl(h + warm, sat, busy ? .58 : .46), hsl(h + warm + 28, sat * .8, busy ? .86 : .74)];
		const e = a.effort && a.effort in EFFORT ? EFFORT[a.effort] : null;   // null until /orbs carries effort
		return { palette, energy: e === null ? 1 : .8 + e * .15, shellMotion: e === null ? null : e >= 3 ? 2 : e >= 1 ? 1 : 0, coreScale: e === null ? null : .3 + e * .08 };
	}
	const lookSig = new Map();   // orb id → last applied look (palette/motion are set only when they change)
	function targets(a) {
		const now = Date.now(), age = a.lastActivity ? (now - a.lastActivity) / 1000 : 1e9;
		const L = look(a);
		const speed = Math.min(3, (a.status === 'busy' ? 1.5 + .5 * Math.max(0, Math.min(1, 1 - age / 60)) : a.status === 'idle' ? .4 : 1) * L.energy);
		const H = innerHeight, size = Math.round(Math.min(H * .95, H * (.42 + .07 * Math.min(a.childCount, 6))));
		const vis = a.ctxPct === null ? .75 : .45 + .55 * Math.max(0, Math.min(1, a.ctxPct / 100));
		return { speed: +speed.toFixed(3), size, vis: +vis.toFixed(3), look: L };
	}
	let started = false;
	function apply() {
		if (!LHG() || !LHG().ready) return;
		if (!started) {   // the adapter owns the orbs from now on: keep orb 0, fade out any scene orbs
			started = true; set('orbs.0.vis', 1);
			for (const o of liveOrbs()) if (o.id !== 0) set('orbs.remove', o.id);
		}
		const shown = agents.filter(a => a.active).slice(0, MAX), want = new Set(shown.map(a => a.id));
		// agents that left: fade their orb out (orb 0 stays, dimmed, for the next agent)
		for (const [aid, oid] of [...orbOfAgent]) if (!want.has(aid)) {
			orbOfAgent.delete(aid); lookSig.delete(oid);
			if (oid === 0) { set('orbs.0.vis', .25, { duration: 60 }); set('orbs.0.speed', 1, { duration: 60 }); } else set('orbs.remove', oid);
		}
		const live = new Set(liveOrbs().map(o => o.id));
		for (const [aid, oid] of [...orbOfAgent]) if (!live.has(oid)) orbOfAgent.delete(aid);   // removed elsewhere (UI): re-add
		const used = new Set(orbOfAgent.values());
		shown.forEach((a, k) => {
			const t = targets(a);
			let oid = orbOfAgent.get(a.id);
			if (oid === undefined) {
				if (!used.has(0) && live.has(0)) oid = 0;
				else {
					const [x, y] = slotPos(used.size + k);
					const r = set('orbs.add', { x, y, size: t.size, vis: t.vis, palette: t.look.palette });
					if (!r || r.ok === false || typeof r.value !== 'number') return;   // all 8 slots still fading out: next poll
					oid = r.value;
				}
				orbOfAgent.set(a.id, oid); used.add(oid);
			}
			set(`orbs.${oid}.speed`, t.speed, { duration: 45 });
			set(`orbs.${oid}.size`, t.size, { duration: 60 });
			set(`orbs.${oid}.vis`, t.vis, { duration: 60 });
			// look: palette glides (OKLab-free per-channel tween in multi.js) only when the state combination changes
			const L = t.look, sig = L.palette.join() + '|' + L.shellMotion + '|' + L.coreScale;
			if (lookSig.get(oid) !== sig) {
				lookSig.set(oid, sig);
				set(`orbs.${oid}.palette`, L.palette, { duration: 90 });
				if (L.shellMotion !== null) set(`orbs.${oid}.shellMotion`, L.shellMotion);
				if (L.coreScale !== null) set(`orbs.${oid}.coreScale`, +L.coreScale.toFixed(3), { duration: 60 });
			}
		});
		renderChips();
	}

	// ---------------- DOM: labels + chips (textContent only) ----------------
	ensureUi();
	const css = document.createElement('style');
	css.textContent = `.lhg-ops-label{position:fixed;left:0;top:0;transform:translate(-50%,0);pointer-events:none;z-index:5;
font:500 var(--lhg-fs-sm)/1.2 var(--lhg-font);letter-spacing:.04em;color:var(--lhg-fg-dim);text-shadow:0 1px 6px rgba(0,0,0,.7);
white-space:nowrap;max-width:40vw;overflow:hidden;text-overflow:ellipsis;transition:opacity var(--lhg-dur) var(--lhg-ease)}
.lhg-ops-chips{position:fixed;right:12px;top:12px;z-index:6;display:flex;gap:6px;pointer-events:none}
.lhg-ops-chip{font:500 var(--lhg-fs-sm)/1 var(--lhg-font);color:var(--lhg-fg-faint);background:var(--lhg-material);
-webkit-backdrop-filter:blur(var(--lhg-material-blur));backdrop-filter:blur(var(--lhg-material-blur));
border:1px solid var(--lhg-hairline);border-radius:999px;padding:5px 9px}
.lhg-ops-chip[hidden]{display:none}`;
	document.head.appendChild(css);
	const chips = document.createElement('div'); chips.className = 'lhg-ops-chips';
	const offChip = document.createElement('div'); offChip.className = 'lhg-ops-chip'; offChip.textContent = 'ops offline'; offChip.hidden = true;
	const dormChip = document.createElement('div'); dormChip.className = 'lhg-ops-chip'; dormChip.hidden = true;
	chips.append(offChip, dormChip);
	const labels = new Map();   // orb id → element
	const mount = () => { if (!chips.isConnected) document.body.appendChild(chips); };

	function setOffline(v) { if (offline === v) return; offline = v; mount(); offChip.hidden = !v; }
	function renderChips() {
		mount();
		const shown = orbOfAgent.size, rest = agents.length - shown;
		const dormant = agents.filter(a => !a.active).length, extra = rest - dormant;
		dormChip.hidden = rest <= 0;
		dormChip.textContent = `+${rest} dormant`;
		dormChip.title = extra > 0 ? `${extra} more active · ${dormant} down or paused` : `${dormant} down or paused`;
	}
	function frame() {
		if (LHG() && LHG().orbs) {
			const byOrb = new Map([...orbOfAgent].map(([aid, oid]) => [oid, aid]));
			const view = LHG().view, list = liveOrbs();
			for (const o of list) {
				const aid = byOrb.get(o.id);
				let el = labels.get(o.id);
				if (!aid) { if (el) { el.remove(); labels.delete(o.id); } continue; }
				if (!el) { el = document.createElement('div'); el.className = 'lhg-ops-label'; document.body.appendChild(el); labels.set(o.id, el); }
				if (el.textContent !== aid) el.textContent = aid;
				const r = LHG().get(`orbs.${o.id}.radius`) || 150;
				let x = o.x, y = o.y + r * 1.05;
				if (view && view.isActive && view.isActive() && view.project) { const p = view.project({ x: o.x, y: o.y + r * 1.05, z: 0 }); x = p.x; y = p.y; }
				el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px) translate(-50%,0)`;
				el.style.opacity = String(Math.max(0, Math.min(1, o.vis * 1.4)));
			}
			for (const [oid, el] of [...labels]) if (!list.some(o => o.id === oid)) { el.remove(); labels.delete(oid); }
		}
		requestAnimationFrame(frame);
	}

	// ---------------- public ----------------
	const api = {
		agents: () => agents.map(a => ({ orbId: orbOfAgent.has(a.id) ? orbOfAgent.get(a.id) : null, id: a.id, status: a.status, ctx_pct: a.ctxPct,
			model: a.model, effort: a.effort, family: familyOf(a.model),
			active: a.active, children: a.children.map(c => ({ ...c, ctx: { pct: null }, family: familyOf(c.model) })) })),
		on(cb) { subs.add(cb); return () => subs.delete(cb); },
		orbOf: id => (orbOfAgent.has(String(id)) ? orbOfAgent.get(String(id)) : null),
		get offline() { return offline; }, source: BASE,
	};

	// boot: wait for LHG, then poll every 2 s (304s are cheap; the endpoint has no SSE)
	const iv = setInterval(() => {
		if (!window.LHG || !window.LHG.ready) return;
		clearInterval(iv);
		window.LHG.ops = api;
		window.dispatchEvent(new Event('lhg:ops'));   // layers that booted first (src/opsBubbles.js) attach now
		fetchState();
		setInterval(() => { if (Date.now() - lastFetch >= POLL_MS - 50) fetchState(); }, POLL_MS);
		requestAnimationFrame(frame);
	}, 100);
}
