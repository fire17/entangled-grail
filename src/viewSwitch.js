// View switcher: One orb / Many orbs / Bubbles, a small segmented control on the three live pages (handport, multi,
// space). Links are relative (../<page>/live.html), so the pages keep working from packaged file assets. The current
// iteration, chain and shared settings (?iter, ?chain, ?noshuffle, s.*, v.*) travel with the switch; page-specific keys
// (orbs, panel) stay behind and each live.html sets its own defaults. The query is read at click time, so settings changed
// after load (written to the address bar by src/urlstate.js) are carried too.
// Shown only on the live entry (?panel=1, which every live.html sets), never on a bare index.html (captures, embeds).
// Placement keeps clear of the orb's centre: desktop, top-left beside the credit button; phones, bottom-left just above
// the Time Dilation bar (thumb reach), hidden while the Studio sheet is fully open or the control panel is open.
// DOM only: no canvas, no timers.
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is part of a study derived from it, see NOTICE.md
import { ensureUi } from './ui.js';

const VIEWS = [['handport', 'One orb'], ['multi', 'Many orbs'], ['space', 'Bubbles']];
const CARRY = ['iter', 'fxiteration', 'chain', 'fxchain', 'noshuffle'];

const CSS = `
#lhg-viewsw{position:fixed;left:60px;top:8px;z-index:10002;display:flex;padding:3px;gap:2px;box-sizing:border-box;
 background:var(--lhg-material,rgba(30,30,34,.56));-webkit-backdrop-filter:blur(var(--lhg-material-blur,24px)) saturate(1.3);backdrop-filter:blur(var(--lhg-material-blur,24px)) saturate(1.3);
 border:1px solid var(--lhg-hairline,rgba(255,255,255,.14));border-radius:999px;box-shadow:0 8px 24px -10px rgba(0,0,0,.55);
 font:500 13px/1 var(--lhg-font,system-ui,-apple-system,sans-serif);user-select:none;-webkit-user-select:none}
#lhg-viewsw a{display:flex;align-items:center;height:30px;padding:0 13px;border-radius:999px;color:var(--lhg-fg-dim,#b9b3a6);text-decoration:none;white-space:nowrap;
 -webkit-tap-highlight-color:transparent;transition:background-color var(--lhg-dur,220ms) var(--lhg-ease,ease),color var(--lhg-dur,220ms) var(--lhg-ease,ease)}
@media (hover:hover){#lhg-viewsw a:not([aria-current]):hover{background:var(--lhg-fill-hover,rgba(255,255,255,.14));color:var(--lhg-fg,#ece8de)}}
#lhg-viewsw a[aria-current=page]{background:var(--lhg-fill,rgba(255,255,255,.08));color:var(--lhg-fg,#ece8de);box-shadow:inset 0 0 0 1px var(--lhg-hairline,rgba(255,255,255,.14))}
#lhg-viewsw a:focus{outline:none}#lhg-viewsw a:focus-visible{box-shadow:0 0 0 2px var(--lhg-accent,#e0a23a)}
@media (pointer:coarse){#lhg-viewsw a{height:38px;padding:0 14px;font-size:14px}}
@media (max-width:640px){#lhg-viewsw{left:10px;top:auto;bottom:min(calc(var(--lhg-dock, 126px) + 10px), calc(100dvh - 64px))}
 body:has(#lhg-studio.full) #lhg-viewsw,body:has(#lhg-panel:not(.hidden)) #lhg-viewsw{display:none}}
@media (prefers-reduced-motion:reduce){#lhg-viewsw a{transition:none}}
`;

function href(target) {
	const cur = new URLSearchParams(location.search), out = new URLSearchParams();
	for (const k of CARRY) if (cur.has(k)) out.set(k, cur.get(k));
	for (const [k, v] of cur) if (k.startsWith('s.') || k.startsWith('v.')) out.set(k, v);
	const qs = out.toString();
	return `../${target}/live.html${qs ? '?' + qs : ''}`;
}

function install() {
	if (document.getElementById('lhg-viewsw') || new URLSearchParams(location.search).get('panel') !== '1') return;
	const m = location.pathname.match(/\/(handport|multi|space)\/[^/]*$/); if (!m) return;
	const here = m[1];
	ensureUi();
	const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
	const nav = document.createElement('nav'); nav.id = 'lhg-viewsw'; nav.setAttribute('aria-label', 'View');
	for (const [id, label] of VIEWS) {
		const a = document.createElement('a'); a.textContent = label; a.href = href(id);
		if (id === here) { a.setAttribute('aria-current', 'page'); a.addEventListener('click', e => e.preventDefault()); }
		else a.addEventListener('click', () => { a.href = href(id); });   // re-read the query: settings changed since load travel too
		nav.appendChild(a);
	}
	document.body.appendChild(nav);
}

if (document.body) install(); else addEventListener('DOMContentLoaded', install, { once: true });
