// "Orbs" section for the control panel on the multi page (DOM only; the canvas is untouched until you use it).
// Appended to handport's #lhg-panel: add / remove orb, per-orb x/y/size/vis sliders + c1/c2 colours, a link toggle per
// pair, and drag-to-move on the canvas (grab near an orb centre). Every change goes through LHG (orbs.* / links).
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md

const SWATCH = ['#3c64ff', '#ff2a55', '#21d07a', '#b04cff', '#ffd21f', '#20c8e0', '#ff8a1f'];
const GLIDE = 20;

export function installOrbsPanel(LHG) {
	const host = document.getElementById('lhg-panel');
	if (!host || document.getElementById('lhg-orbs')) return;
	const det = document.createElement('details'); det.id = 'lhg-orbs'; det.open = true;
	det.innerHTML = `<summary>Orbs (N on one canvas)</summary>
	 <div class="bar"><button id="lhg-oadd">＋ add orb</button><button id="lhg-olink">link all (ring)</button><button id="lhg-ounlink">unlink all</button></div>
	 <div id="lhg-olist"></div><div class="hint" style="margin-top:4px">Links</div><div id="lhg-olinks" class="bar"></div>
	 <div class="hint">drag an orb on the canvas to move it</div>`;
	const first = host.querySelector('details');
	host.insertBefore(det, first ? first.nextSibling : null);
	const listEl = det.querySelector('#lhg-olist'), linksEl = det.querySelector('#lhg-olinks');
	const set = (p, v, d = GLIDE) => { const r = LHG.set(p, v, { duration: d }); if (!r.ok) console.warn('LHG', p, r.error); return r; };
	const orbs = () => LHG.orbs.list();
	const links = () => LHG.get('links') || [];
	const key = (a, b) => (a < b ? a + '-' + b : b + '-' + a);
	let sig = '';

	function render() {
		const os = orbs(), ls = links();
		const s = os.map(o => `${o.id}:${o.removing}`).join(',') + '|' + ls.map(([a, b]) => key(a, b)).sort().join(',');
		if (s === sig) return; sig = s;
		listEl.innerHTML = '';
		for (const o of os) {
			const box = document.createElement('div');
			box.style.cssText = 'border-left:3px solid ' + o.palette[1] + ';padding-left:6px;margin:6px 0' + (o.removing ? ';opacity:.4' : '');
			box.innerHTML = `<div class="bar" style="justify-content:space-between"><span>orb ${o.id}${o.removing ? ' (leaving)' : ''}</span><button data-rm="${o.id}">remove</button></div>`;
			const W = window.innerWidth, H = window.innerHeight;
			for (const [k, lo, hi, st] of [['x', 0, W, 1], ['y', 0, H, 1], ['size', 150, 1400, 1], ['vis', 0, 1, .01]]) {
				const r = document.createElement('div'); r.className = 'row';
				r.innerHTML = `<label>${k}</label><input type="range" min="${lo}" max="${hi}" step="${st}"><span class="val"></span>`;
				const inp = r.querySelector('input'), v = r.querySelector('.val');
				inp.value = String(LHG.get(`orbs.${o.id}.${k}`)); v.textContent = Math.round(Number(inp.value) * 100) / 100;
				inp.oninput = () => { v.textContent = Math.round(Number(inp.value) * 100) / 100; set(`orbs.${o.id}.${k}`, Number(inp.value), k === 'vis' ? GLIDE : 6); };
				inp.dataset.path = `orbs.${o.id}.${k}`;
				box.appendChild(r);
			}
			// kind of orb (per-orb DNA): shell / core motion, core shape, core size
			const MOT = [['0', 'noise orbit'], ['1', 'polar drift'], ['2', 'RD walkers']], CORE = [['0', 'sphere'], ['1', 'icosahedron'], ['2', 'cube'], ['3', 'octahedron']];
			for (const [k, label, opts] of [['shellMotion', 'shell motion', MOT], ['coreMotion', 'core motion', MOT], ['coreType', 'core shape', CORE]]) {
				const r = document.createElement('div'); r.className = 'row';
				r.innerHTML = `<label>${label}</label><select></select><span></span>`;
				const sel = r.querySelector('select'); for (const [v, t] of opts) sel.add(new Option(t, v));
				sel.value = String(LHG.get(`orbs.${o.id}.${k}`)); sel.onchange = () => set(`orbs.${o.id}.${k}`, Number(sel.value), 0);
				box.appendChild(r);
			}
			{
				const r = document.createElement('div'); r.className = 'row';
				r.innerHTML = '<label>core size</label><input type="range" min="0.05" max="1" step="0.01"><span class="val"></span>';
				const inp = r.querySelector('input'), v = r.querySelector('.val'), p = `orbs.${o.id}.coreScale`;
				inp.value = String(LHG.get(p)); v.textContent = Number(inp.value).toFixed(2); inp.dataset.path = p;
				inp.oninput = () => { v.textContent = Number(inp.value).toFixed(2); set(p, Number(inp.value), 10); };
				box.appendChild(r);
			}
			for (const [slot, name] of [['c1', 'colour 1'], ['c2', 'colour 2'], ['bg', 'background']]) {
				const r = document.createElement('div'); r.className = 'row';
				r.innerHTML = `<label>${name}</label><input type="color"><span></span>`;
				const inp = r.querySelector('input'); inp.value = LHG.get(`orbs.${o.id}.palette.${slot}`) ?? '#000000';
				inp.oninput = () => set(`orbs.${o.id}.palette.${slot}`, inp.value, 12);
				box.appendChild(r);
			}
			listEl.appendChild(box);
		}
		listEl.querySelectorAll('button[data-rm]').forEach(b => b.onclick = () => { set('orbs.remove', Number(b.dataset.rm), 0); sig = ''; });
		// link toggles for every pair of live orbs
		linksEl.innerHTML = '';
		const live = os.filter(o => !o.removing), on = new Set(ls.map(([a, b]) => key(a, b)));
		for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
			const a = live[i].id, b = live[j].id, k = key(a, b);
			const lab = document.createElement('label'); lab.style.cssText = 'cursor:pointer;margin-right:6px';
			lab.innerHTML = `<input type="checkbox" ${on.has(k) ? 'checked' : ''}> ${a}–${b}`;
			lab.querySelector('input').onchange = ev => {
				const cur = links().filter(([x, y]) => key(x, y) !== k);
				if (ev.target.checked) cur.push([a, b]);
				set('links', cur, 0); sig = '';
			};
			linksEl.appendChild(lab);
		}
		if (!linksEl.children.length) linksEl.innerHTML = '<span class="hint">add a second orb to link</span>';
	}
	function refreshValues() {   // keep sliders in sync with tweens / drags / timelines
		for (const inp of listEl.querySelectorAll('input[type=range]')) {
			if (document.activeElement === inp) continue;
			const v = LHG.get(inp.dataset.path); if (typeof v === 'number') { inp.value = String(v); inp.nextElementSibling.textContent = Math.round(v * 100) / 100; }
		}
	}

	det.querySelector('#lhg-oadd').onclick = () => {
		const os = orbs(), n = os.length, W = window.innerWidth, H = window.innerHeight;
		const a = (n * 137.5) * Math.PI / 180;   // golden-angle placement around the centre
		const x = W / 2 + Math.cos(a) * W * .3, y = H / 2 + Math.sin(a) * H * .3, c1 = SWATCH[n % SWATCH.length];
		const r = set('orbs.add', { x, y, size: Math.min(560, H * .7), palette: [c1, '#ffffff'] }, 0);
		// link the newcomer to the orb nearest to where it appears (not just the last one in the list)
		if (r.ok && n > 0) {
			let near = os[0], bd = 1e9;
			for (const o of os) { if (o.removing) continue; const d = Math.hypot(o.x - x, o.y - y); if (d < bd) { bd = d; near = o; } }
			set('links', [...links(), [near.id, r.value]], 0);
		}
		sig = '';
	};
	det.querySelector('#lhg-olink').onclick = () => {
		const ids = orbs().filter(o => !o.removing).map(o => o.id);
		set('links', ids.length < 2 ? [] : ids.map((id, k) => [id, ids[(k + 1) % ids.length]]).filter(([a, b], k) => ids.length > 2 || k === 0), 0); sig = '';
	};
	det.querySelector('#lhg-ounlink').onclick = () => { set('links', [], 0); sig = ''; };

	// drag on the canvas: grab the nearest orb within its radius
	let drag = null;
	const canvas = () => document.querySelector('canvas');
	addEventListener('pointerdown', e => {
		if (e.target !== canvas()) return;
		let best = null, bd = 1e9;
		for (const o of orbs()) { const d = Math.hypot(e.clientX - o.x, e.clientY - o.y); if (d < bd) { bd = d; best = o; } }
		if (best && bd < Math.max(80, best.size * .3)) { drag = { id: best.id, dx: best.x - e.clientX, dy: best.y - e.clientY }; e.stopImmediatePropagation(); }
	}, true);
	addEventListener('pointermove', e => { if (drag) set(`orbs.${drag.id}.pos`, [e.clientX + drag.dx, e.clientY + drag.dy], 0); }, true);
	addEventListener('pointerup', () => { drag = null; }, true);

	render();
	setInterval(() => { render(); refreshValues(); }, 250);
	return det;
}
