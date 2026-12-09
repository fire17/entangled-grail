// Studio, Colour row: a row of round swatches, each a full palette for this orb (light c1, partner light c2, background).
// One swatch at a time; tapping the chosen one again releases it (back to the page's own colours). A swatch is ABSOLUTE:
// it replaces the orb's colours while no mood is on. A mood OWNS the colour while it is on (its hue pull starts from the
// page's own colours, as without a swatch); the row then dims and says so, and the swatch comes back when the last mood is
// released. This module only records the choice and asks the Studio to apply; it never sets LHG values itself. Colour paths
// inactive on this page (c2 colours only the partner half) are skipped by the Studio.
// DOM only, no timers. installColour(box, studio) mounts into the Studio element, after the Mood row.
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is part of a study derived from it, see NOTICE.md

// Dark backgrounds only (the piece's look is light on near-black); each light colour keeps contrast with its background.
export const SWATCHES = {
	ember: { label: 'Ember', set: { 'palette.own.c1': '#ff8a3d', 'palette.own.c2': '#ffd27a', 'palette.own.bg': '#140b07' } },
	ocean: { label: 'Ocean', set: { 'palette.own.c1': '#5ec8ff', 'palette.own.c2': '#9df2e0', 'palette.own.bg': '#06101a' } },
	moss: { label: 'Moss', set: { 'palette.own.c1': '#a8e06a', 'palette.own.c2': '#f0e68c', 'palette.own.bg': '#0b120a' } },
	rose: { label: 'Rose', set: { 'palette.own.c1': '#ff7fa8', 'palette.own.c2': '#ffc2d4', 'palette.own.bg': '#160a10' } },
	violet: { label: 'Violet', set: { 'palette.own.c1': '#b48cff', 'palette.own.c2': '#7fd4ff', 'palette.own.bg': '#0e0a1a' } },
	mono: { label: 'Mono', set: { 'palette.own.c1': '#f2efe8', 'palette.own.c2': '#a9a59c', 'palette.own.bg': '#0c0c0c' } },
};

const CSS = `
#lhg-studio .col{margin-top:12px}
#lhg-studio .col .row{gap:10px;padding:2px 2px 4px}
#lhg-studio .sw{flex:none;position:relative;width:44px;height:44px;padding:0;border:0;border-radius:50%;background:var(--lhg-fill);cursor:pointer;
 -webkit-tap-highlight-color:transparent;display:grid;place-items:center;transition:background-color var(--lhg-dur) var(--lhg-ease)}
@media (hover:hover){#lhg-studio .sw:hover{background:var(--lhg-fill-hover)}}
#lhg-studio .sw i{display:block;width:32px;height:32px;border-radius:50%;box-shadow:inset 0 0 0 1px var(--lhg-hairline);
 background:radial-gradient(circle at 35% 35%,var(--a) 0 30%,var(--b) 62%,var(--c) 100%);transition:transform var(--lhg-dur) var(--lhg-spring)}
#lhg-studio .sw::after{content:"";position:absolute;inset:2px;border-radius:50%;border:2px solid var(--lhg-accent);opacity:0;pointer-events:none;
 transition:opacity var(--lhg-dur) var(--lhg-ease),border-color var(--lhg-dur) var(--lhg-ease)}
#lhg-studio .sw[aria-pressed=true]::after{opacity:1}
#lhg-studio .sw[aria-pressed=true] i{transform:scale(.86)}
#lhg-studio .sw:active i{transform:scale(.8)}
#lhg-studio .sw:focus{outline:none}#lhg-studio .sw::before{content:"";position:absolute;inset:0;border-radius:50%;border:2px solid var(--lhg-accent);opacity:0;pointer-events:none;
 transition:opacity var(--lhg-dur) var(--lhg-ease)}
#lhg-studio .sw:focus-visible::before{opacity:1}
#lhg-studio .col .name{font-size:13px;line-height:1.4;color:var(--lhg-fg-dim);margin:2px 2px 0;min-height:19px;overflow-wrap:anywhere}
#lhg-studio .col .row{transition:opacity var(--lhg-dur) var(--lhg-ease)}#lhg-studio .col.muted .row{opacity:.4}
#lhg-studio .col.muted .sw[aria-pressed=true]::after{border-color:var(--lhg-fg-faint)}
@media (max-width:640px){#lhg-studio:not(.full) .col{margin-top:8px}#lhg-studio:not(.full) .col .ttl{margin-bottom:6px}#lhg-studio:not(.full) .col .name{display:none}}   /* closed sheet: Colour stays reachable, compact (its status line shows once open) */
@media (prefers-reduced-motion:reduce){#lhg-studio .sw,#lhg-studio .sw i,#lhg-studio .sw::before,#lhg-studio .sw::after,#lhg-studio .col .row{transition:none}
 #lhg-studio .sw[aria-pressed=true] i,#lhg-studio .sw:active i{transform:none}}
`;

/** studio: { colour() → id|null, setColour(id|null), moodsOn() → bool } */
export function installColour(box, studio) {
	if (!box || !studio || box.querySelector('.col')) return;
	const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
	const sec = document.createElement('div'); sec.className = 'col';
	sec.innerHTML = '<div class="ttl">Colour</div><div class="row" role="group" aria-label="Colour"></div><div class="name" id="lhg-colour-state" aria-live="polite" aria-atomic="true"></div>';
	const after = box.querySelector('.why') || box.querySelector('.row');   // right under the Mood row (and its one-line reason)
	box.insertBefore(sec, after ? after.nextSibling : null);
	const row = sec.querySelector('.row'), name = sec.querySelector('.name');
	const btns = Object.entries(SWATCHES).map(([id, s]) => {
		const b = document.createElement('button'); b.type = 'button'; b.className = 'sw'; b.dataset.sw = id;
		b.setAttribute('aria-label', s.label); b.setAttribute('aria-describedby', 'lhg-colour-state'); b.title = s.label;
		b.style.setProperty('--a', s.set['palette.own.c2']); b.style.setProperty('--b', s.set['palette.own.c1']); b.style.setProperty('--c', s.set['palette.own.bg']);
		b.innerHTML = '<i></i>';
		b.addEventListener('click', () => { const on = studio.colour() !== id; studio.setColour(on ? id : null); render(); });
		row.appendChild(b); return b;
	});
	// while any mood is on, the mood owns the colour: the row dims and says so; the chosen swatch (still selectable) is the
	// colour the orb returns to when the last mood is released
	function render() {
		const cur = studio.colour(), muted = !!(studio.moodsOn && studio.moodsOn());
		for (const b of btns) {
			const selected = b.dataset.sw === cur, label = SWATCHES[b.dataset.sw].label;
			b.setAttribute('aria-pressed', String(selected));
			b.title = selected ? `${label} ${muted ? 'saved for when moods are off' : 'selected'} · Press again for own colours` : label;
		}
		sec.classList.toggle('muted', muted);
		const label = cur ? SWATCHES[cur].label : 'Own colours';
		name.textContent = muted ? `${label} saved · Moods bring their own colour` : cur ? `${label} selected` : label;
	}
	render();
	return { render };
}
