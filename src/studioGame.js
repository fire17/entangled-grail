// Studio, game layer: every pair of moods has a NAME ("Calm + Dream = Lullaby"), shown as a title that fades in over the
// orb when that pair is on; a counter "n of N expressions found" (N = pairs of the moods shown), kept on this device only (localStorage, inside
// try/catch: private windows and blocked storage simply start at 0 each visit); Surprise picks an undiscovered pair first;
// Share copies the link of what is on screen (src/urlstate.js already writes the values in force into the address).
// No sign-up, no network, nothing leaves the device. DOM only, no timers except the title's fade-out.
// installGame(box, studio) mounts into the Studio element.
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is part of a study derived from it, see NOTICE.md
import { MOODS } from './moods.js';

// one name per unordered pair (keys: the two mood ids, alphabetical, joined by '+')
export const PAIR_NAMES = {
	'calm+dream': 'Lullaby', 'calm+focus': 'Stillwater', 'calm+joy': 'Sunday', 'calm+storm': 'Eye of the Storm', 'calm+tender': 'Embrace',
	'calm+tense': 'Held Breath', 'calm+wild': 'Tide', 'dream+focus': 'Lucid', 'dream+joy': 'Daydream', 'dream+storm': 'Nightmare',
	'dream+tender': 'Reverie', 'dream+tense': 'Vertigo', 'dream+wild': 'Fever', 'focus+joy': 'Flow', 'focus+storm': 'Lightning',
	'focus+tender': 'Devotion', 'focus+tense': 'Edge', 'focus+wild': 'Hunt', 'joy+storm': 'Fireworks', 'joy+tender': 'Bloom',
	'joy+tense': 'Thrill', 'joy+wild': 'Carnival', 'storm+tender': 'Shelter', 'storm+tense': 'Thunderhead', 'storm+wild': 'Tempest',
	'tender+tense': 'Longing', 'tender+wild': 'Wildflower', 'tense+wild': 'Frenzy',
};
const key = (a, b) => [a, b].sort().join('+');
const STORE = 'lhg.studio.found';

const CSS = `
#lhg-studio .game{display:flex;align-items:center;gap:8px;margin-top:14px;padding-top:12px;border-top:.5px solid var(--lhg-hairline);flex-wrap:wrap}
#lhg-studio .game .count{flex:1;min-width:120px;font-size:13px;color:var(--lhg-fg-faint);font-variant-numeric:tabular-nums}
#lhg-studio .game button{height:36px;padding:0 16px;border-radius:18px;border:.5px solid var(--lhg-hairline);background:var(--lhg-fill);
 color:var(--lhg-fg);font:500 15px/1 var(--lhg-font);letter-spacing:-.01em;cursor:pointer;-webkit-tap-highlight-color:transparent;
 transition:background-color var(--lhg-dur) var(--lhg-ease),transform calc(var(--lhg-dur) * 1.4) var(--lhg-spring)}
@media (hover:hover){#lhg-studio .game button:hover{background:var(--lhg-fill-hover)}}
#lhg-studio .game button:active{transform:scale(.95);transition-duration:80ms}
#lhg-studio .game .surprise{background:var(--lhg-accent);border-color:transparent;color:var(--lhg-on-accent)}
@media (pointer:coarse){#lhg-studio .game button{height:44px}}
@media (max-width:640px){#lhg-studio:not(.full) .game{margin-top:8px;padding-top:8px;flex-wrap:nowrap}#lhg-studio:not(.full) .game .count{display:none}}   /* closed sheet: Surprise / Share / Reset / More in one compact row (the counter shows once open) */
#lhg-expr{position:fixed;left:50%;top:max(28px,calc(env(safe-area-inset-top) + 12px));transform:translate(-50%,-8px) scale(.98);z-index:9999;pointer-events:none;
 font:700 28px/1.15 var(--lhg-font);letter-spacing:-.02em;color:var(--lhg-fg);text-align:center;text-shadow:0 2px 24px rgba(0,0,0,.55);
 -webkit-font-smoothing:antialiased;opacity:0;filter:blur(6px);
 transition:opacity .6s var(--lhg-ease,ease),transform .7s var(--lhg-ease,ease),filter .6s var(--lhg-ease,ease);max-width:calc(100vw - 32px)}
#lhg-expr small{display:block;margin-bottom:4px;font:600 13px/1.4 var(--lhg-font);letter-spacing:.04em;font-variant:all-small-caps;color:var(--lhg-fg-dim)}
#lhg-expr.show{opacity:1;filter:none;transform:translate(-50%,0) scale(1)}
@media (max-width:640px){#lhg-expr{font-size:24px}}
#lhg-expr .new{color:var(--lhg-accent)}
@media (prefers-reduced-motion:reduce){#lhg-expr{transition:opacity .2s;filter:none;transform:translate(-50%,0)}#lhg-studio .game button{transition:none}}
`;

/** studio: { ids(), moods(), setMoods(ids[]), canUse(id) }. Returns { onChange(ids) } for the Studio to call after every
 *  mood change. Only pairs of the moods the Studio shows count (4 chips = 6 pairs, all 8 = 28). */
export function installGame(box, studio) {
	if (!box || !studio || box.querySelector('.game')) return null;
	const ids = studio.ids().filter(id => MOODS[id]);
	const pairs = []; for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) if (PAIR_NAMES[key(ids[i], ids[j])]) pairs.push(key(ids[i], ids[j]));
	const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
	const load = () => { try { const a = JSON.parse(localStorage.getItem(STORE) || '[]'); return new Set(Array.isArray(a) ? a.filter(k => pairs.includes(k)) : []); } catch (e) { return new Set(); } };
	const save = s => { try { localStorage.setItem(STORE, JSON.stringify([...s])); } catch (e) {} };
	let found = load();

	const row = document.createElement('div'); row.className = 'game';
	row.innerHTML = '<span class="count" aria-live="polite"></span><button type="button" class="surprise">Surprise</button><button type="button" class="share">Share</button>';
	const anchor = box.querySelector('.lay') || box.querySelector('.more'); box.insertBefore(row, anchor || null);
	const count = row.querySelector('.count'), shareBtn = row.querySelector('.share');
	const showCount = () => { count.textContent = `${found.size} of ${pairs.length} expressions found`; };
	showCount();

	const title = document.createElement('div'); title.id = 'lhg-expr'; title.setAttribute('aria-live', 'polite'); document.body.appendChild(title);
	let hideT = 0;
	const flash = (name, sub, isNew) => {
		title.innerHTML = ''; const s = document.createElement('small'); s.textContent = sub; const n = document.createElement('span'); n.textContent = name;
		if (isNew) n.className = 'new'; title.append(s, n);
		title.classList.add('show'); clearTimeout(hideT); hideT = setTimeout(() => title.classList.remove('show'), 2600);
	};

	// after every mood change: name the pair(s) that are on; a pair seen for the first time counts as found
	function onChange(active) {
		const on = [...active];
		if (on.length < 2) return;
		const ks = []; for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) { const k = key(on[i], on[j]); if (PAIR_NAMES[k]) ks.push(k); }
		if (!ks.length) return;
		const fresh = ks.filter(k => !found.has(k)); for (const k of fresh) found.add(k);
		if (fresh.length) { save(found); showCount(); }
		const k = fresh[0] || ks[ks.length - 1], [a, b] = k.split('+');
		flash(PAIR_NAMES[k], `${MOODS[a].label} + ${MOODS[b].label}${fresh.length ? ' · new' : ''}`, fresh.length > 0);
	}

	// Surprise: an undiscovered pair whose moods can act here first, else any other pair
	row.querySelector('.surprise').addEventListener('click', () => {
		const ok = k => k.split('+').every(id => studio.canUse(id));
		const cur = key(...(studio.moods().length === 2 ? studio.moods() : ['', '~']));
		const pool = pairs.filter(k => ok(k) && k !== cur), fresh = pool.filter(k => !found.has(k));
		const from = fresh.length ? fresh : pool; if (!from.length) return;
		studio.setMoods(from[Math.floor(Math.random() * from.length)].split('+'));
	});
	// Share: synchronously snapshot the values in force, even during the URL debounce or a glide.
	// No await before navigator.share: the native call keeps this click's transient user activation.
	shareBtn.addEventListener('click', async () => {
		const url = window.LHG?.__urlState?.flush?.() ?? location.href, done = t => { shareBtn.textContent = t; setTimeout(() => { shareBtn.textContent = 'Share'; }, 1600); };
		try {
			if (navigator.share && matchMedia('(pointer:coarse)').matches) { await navigator.share({ title: document.title, url }); return; }
			await navigator.clipboard.writeText(url); done('Link copied');
		} catch (e) {
			if (e && e.name === 'AbortError') return;
			try { const ta = document.createElement('textarea'); ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
				document.execCommand('copy'); ta.remove(); done('Link copied'); } catch (e2) { done('Copy failed'); }
		}
	});
	return { onChange, found: () => [...found], total: pairs.length };
}
