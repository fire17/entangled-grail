	// ---- Bubbles (SPACE lane): add / remove / content; drag them on the canvas with the mouse ----
	if (LHG.bubbles) {
		const det = document.createElement('details'); det.open = true;
		det.innerHTML = `<summary>Bubbles — drag a bubble to move it</summary>
		 <div class="row"><label>text</label><input id="lhg-btext" type="text" placeholder="(empty = plain bubble)" style="grid-column:span 2;background:rgba(255,255,255,.06);color:#ddd;border:1px solid rgba(255,255,255,.12);font:inherit"></div>
		 <div class="row"><label>radius</label><input id="lhg-brad" type="range" min="25" max="180" step="1" value="70"><span class="val">70</span></div>
		 <div class="row"><label>palette</label><select id="lhg-bpal"><option value="own">own (c1)</option><option value="swap">swap (c2)</option><option value="0.5">mix</option></select><span></span></div>
		 <div class="bar"><button id="lhg-badd">+ bubble</button><label style="cursor:pointer;border:1px solid rgba(255,255,255,.12);border-radius:3px;padding:1px 4px">+ image<input id="lhg-bimg" type="file" accept="image/*" style="display:none"></label>
		 <button id="lhg-bdel">− last</button><button id="lhg-bclear">clear</button><button id="lhg-vreset">reset view</button></div>
		 <div id="lhg-bcount" class="hint">0 bubbles</div>`;
		root.appendChild(det);
		// typing in the text field must not reach the page's key handlers (Space = pause, D = debug view, S = save PNG, P/digits = panel)
		det.querySelector('#lhg-btext').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') det.querySelector('#lhg-badd').click(); });
		const rad = det.querySelector('#lhg-brad'); rad.oninput = () => { rad.nextElementSibling.textContent = rad.value; };
		const count = det.querySelector('#lhg-bcount'); let n = 0;
		const spot = () => { const a = n * 2.39996, cx = innerWidth / 2, cy = innerHeight / 2, d = Math.min(cx, cy) * .78; return { x: cx + Math.cos(a) * d * 1.35, y: cy + Math.sin(a) * d, z: Math.sin(a * 1.7) * 150 }; };
		const addB = extra => { n++; const pal = det.querySelector('#lhg-bpal').value; const r = LHG.bubbles.add({ id: 'u' + n, pos: spot(), radius: Number(rad.value), palette: pal === 'own' || pal === 'swap' ? pal : Number(pal), ...extra }); if (!r.ok) count.textContent = r.error; else count.textContent = LHG.bubbles.list().length + ' bubbles'; };
		det.querySelector('#lhg-badd').onclick = () => { const t = det.querySelector('#lhg-btext').value.trim(); addB(t ? { text: t } : {}); };
		det.querySelector('#lhg-bimg').onchange = ev => { const f = ev.target.files && ev.target.files[0]; if (f) addB({ image: URL.createObjectURL(f), radius: Math.max(100, Number(rad.value)) }); ev.target.value = ''; };
		det.querySelector('#lhg-bdel').onclick = () => { const l = LHG.bubbles.list().filter(b => b.vis > .01); if (l.length) LHG.bubbles.remove(l[l.length - 1].id); setTimeout(() => { count.textContent = LHG.bubbles.list().length + ' bubbles'; }, 1500); };
		det.querySelector('#lhg-bclear').onclick = () => { LHG.set('bubbles.clear', 1); setTimeout(() => { count.textContent = LHG.bubbles.list().length + ' bubbles'; }, 2500); };
		det.querySelector('#lhg-vreset').onclick = () => { LHG.view.reset({ duration: 40 }); setTimeout(refreshAll, 800); };
		root.addEventListener('mousedown', e => e.stopPropagation());
		root.addEventListener('wheel', e => e.stopPropagation());
		root.addEventListener('dblclick', e => e.stopPropagation());
	}
