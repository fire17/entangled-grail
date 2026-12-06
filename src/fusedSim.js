// Fused particle step (on by default; ?fused=0 turns it off): the six live sim passes (positionTarget, color, position, position2, acc, vel) run as
// ONE or TWO full-screen passes that write several render targets at once (WebGL2 MRT).
// Why this is legal: in GPUComputationRenderer.compute() every pass reads its dependencies from the CURRENT ping-pong targets
// (the previous step) and writes the NEXT one, and each reads only its own texel. So the six are independent per step and
// their order does not matter; a fused shader that runs the six bodies one after the other on the same inputs computes the same
// values. Each source keeps its own code: its top-level uniforms/functions are renamed with a per-source prefix, its main() is
// renamed and writes a global instead of gl_FragColor; the dependency samplers are shared. The fused material is rebuilt
// whenever a source shader text changes (live recompiles), and every source material's uniform values are copied in each step
// (the page replaces uniform objects every frame).
// Saves: per step 6 passes → 1–2, and each previous-state texel is fetched once per pass instead of once per reading pass.
// With ?fused=0 nothing here runs (the six separate passes, the original path).
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
import { glsl } from './shaders/index.js';
const THREE = window.THREE;

/** split GLSL into top-level chunks: preprocessor lines, declarations ending in ';', and {…} blocks (comments removed) */
function chunks(src) {
	src = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, '');
	const out = []; let i = 0, depth = 0, start = 0;
	while (i < src.length) {
		const c = src[i];
		if (depth === 0 && c === '#' && src.slice(start, i).trim() === '') { const e = src.indexOf('\n', i); out.push(src.slice(i, e < 0 ? src.length : e).trim()); i = e < 0 ? src.length : e + 1; start = i; continue; }
		if (c === '{') depth++;
		else if (c === '}') { depth--; if (depth === 0) { out.push(src.slice(start, i + 1).trim()); start = i + 1; } }
		else if (c === ';' && depth === 0) { out.push(src.slice(start, i + 1).trim()); start = i + 1; }
		i++;
	}
	if (src.slice(start).trim()) throw new Error('fused: trailing text');
	return out.filter(Boolean);
}
const isMain = c => /^void\s+main\s*\(\s*\)\s*\{/.test(c);
const declNames = c => {          // names declared by a top-level chunk (uniforms, globals, functions)
	if (/^precision\b/.test(c)) return [];
	if (/^uniform\b/.test(c)) return c.replace(/^uniform\s+(?:(?:highp|mediump|lowp)\s+)?/, '').replace(/^\w+\s+/, '').replace(/;$/, '').split(',').map(s => s.trim().replace(/\[.*$/, '').trim());
	const f = c.match(/^[\w\s]*?\b(\w+)\s*\([^;{]*\)\s*[{;]/);
	if (f) return [f[1]];
	return c.replace(/^(?:const\s+)?(?:(?:highp|mediump|lowp)\s+)?\w+\s+/, '').replace(/;$/, '').split(',').map(s => s.trim().replace(/[\s=[].*$/, ''));
};

/** status of the fused path for the ?diag=1 meter: off | on (passes, maxOut) | fallback (why) */
export const fusedStatus = { state: 'off', passes: 0, maxOut: 0, why: '' };

/**
 * Fused step with a SAFETY PREFLIGHT, run before anything of the normal path is touched:
 * MRT targets are created and checked for framebuffer completeness, the fused program(s) compiled and linked, and one probe step
 * rendered into scratch targets; any GL error, incomplete framebuffer or exception → the MRT targets are disposed and null is
 * returned, so the caller keeps the six separate passes for the whole visit. Only after the preflight passes are the variables'
 * render targets swapped to the MRT ones. A later failure in compute() is caught, logged once and the step is skipped (no throw).
 */
export function createFusedSim(renderer, group, opts) {
	try { const f = createFusedSimUnsafe(renderer, group, opts); fusedStatus.state = 'on'; fusedStatus.passes = f.passes; fusedStatus.maxOut = f.maxOut; return f; }
	catch (e) { fusedStatus.state = 'fallback'; fusedStatus.why = String(e && e.message || e).slice(0, 120); console.warn('[fused] fallback to the separate passes:', fusedStatus.why); return null; }
}

function createFusedSimUnsafe(renderer, group, { size, depVars }) {
	const gl = renderer.getContext();
	const maxOut = gl.getParameter(gl.MAX_DRAW_BUFFERS) || 4;
	if (!renderer.capabilities.isWebGL2) throw new Error('needs WebGL2');
	// one pass if the GPU can write all six, else 4 + 2 (WebGL2 guarantees 4 draw buffers)
	const passes = (maxOut >= group.length ? [group] : [group.slice(0, 4), group.slice(4)]).map(vars => ({ vars }));
	const scene = new THREE.Scene(), camera = new THREE.Camera(); camera.position.z = 1;
	const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); scene.add(mesh);
	const opts = { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
		format: THREE.RGBAFormat, type: THREE.FloatType, depthBuffer: false };
	const depNames = new Set(depVars.map(v => v.name));
	for (const p of passes) { p.mrt = [0, 1].map(() => new THREE.WebGLMultipleRenderTargets(size, size, p.vars.length, opts)); p.texts = null; p.material = null; }
	const disposeAll = () => passes.forEach(p => { p.mrt.forEach(m => m.dispose()); if (p.material) p.material.dispose(); });
	// PREFLIGHT (nothing of the normal path is touched yet): build + link, complete framebuffers, one probe step into the scratch MRT
	// targets reading the CURRENT normal-path textures, then the GL error flag.
	try {
		while (gl.getError() !== gl.NO_ERROR) { /* clear stale errors */ }
		const prev = renderer.getRenderTarget();
		for (const p of passes) {
			build(p);
			for (const m of p.mrt) {
				renderer.setRenderTarget(m);
				const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
				if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('framebuffer incomplete 0x' + st.toString(16));
			}
			copyUniforms(p, depVar => depVar.renderTargets[0] && depVar.renderTargets[0].texture);
			mesh.material = p.material;
			renderer.setRenderTarget(p.mrt[1]);
			renderer.render(scene, camera);
			const prog = renderer.properties.get(p.material).currentProgram;
			if (!prog || !prog.program || !gl.getProgramParameter(prog.program, gl.LINK_STATUS)) throw new Error('fused program did not link');
		}
		renderer.setRenderTarget(prev);
		const err = gl.getError();
		if (err !== gl.NO_ERROR) throw new Error('GL error 0x' + err.toString(16) + ' in the probe step');
	} catch (e) { disposeAll(); throw e; }
	// preflight passed: the variables' textures now live in the MRT targets (ping, pong); readers keep using renderTargets[i].texture
	// (boot only: the points/lines/composite bind their textures after createParticleSim returns)
	for (const p of passes) p.vars.forEach((v, j) => {
		v.renderTargets.forEach(rt => rt && rt.dispose());
		v.renderTargets = p.mrt.map(m => ({ texture: m.texture[j], width: size, height: size, dispose() {} }));
	});
	function copyUniforms(p, texOf) {
		const fu = p.material.uniforms;
		for (const [ns, v] of p.uniformKeys) for (const k in v.material.uniforms) {
			if (depNames.has(k)) continue;
			const u = v.material.uniforms[k]; (fu[ns + k] ??= { value: null }).value = u ? u.value : null;
		}
		for (const d of depVars) (fu[d.name] ??= { value: null }).value = texOf(d);
	}

	function build(p) {
		const head = [], decl = [], pp = new Map(), mainCalls = [], outs = [];
		p.uniformKeys = [];
		p.vars.forEach((v, j) => {
			const ns = `f${j}_`, cs = chunks(v.material.fragmentShader);
			const names = new Set();
			for (const c of cs) if (!c.startsWith('#') && !isMain(c)) for (const n of declNames(c)) if (n && !depNames.has(n)) names.add(n);
			const re = names.size ? new RegExp('\\b(' + [...names].join('|') + ')\\b', 'g') : null;
			const ren = s => re ? s.replace(re, ns + '$1') : s;
			for (const c of cs) {
				if (c.startsWith('#')) {
					const m = c.match(/^#\s*define\s+(\w+)/); const k = m ? m[1] : c;
					if (pp.has(k)) { if (pp.get(k) !== c) throw new Error('fused: conflicting ' + k); continue; }
					pp.set(k, c); head.push(c); continue;
				}
				if (/^uniform\s+sampler2D\s+(\w+)\s*;$/.test(c) && depNames.has(c.match(/(\w+)\s*;$/)[1])) { if (!head.includes(c)) head.push(c); continue; }
				if (/^precision\b/.test(c)) { if (!head.includes(c)) head.push(c); continue; }
				if (isMain(c)) { decl.push(`vec4 ${ns}out;`, ren(c).replace(/^void\s+main\s*\(\s*\)/, `void ${ns}main()`).replace(/\bgl_FragColor\b/g, `${ns}out`)); mainCalls.push(`${ns}main();`); outs.push(`fusedOut${j} = ${ns}out;`); continue; }
				decl.push(ren(c));
			}
			p.uniformKeys.push([ns, v]);
		});
		const layout = p.vars.map((_, j) => `layout(location = ${j}) out highp vec4 fusedOut${j};`);
		const fs = [...head, ...layout, ...decl, `void main() {\n${mainCalls.join('\n')}\n${outs.join('\n')}\n}`].join('\n');
		if (p.material) p.material.dispose();
		p.material = new THREE.ShaderMaterial({ uniforms: {}, vertexShader: glsl('gpgpu/fullscreen.vert'), fragmentShader: fs, glslVersion: THREE.GLSL3 });
		p.material.defines.resolution = p.vars[0].material.defines.resolution;
		p.texts = p.vars.map(v => v.material.fragmentShader);
	}

	return {
		passes: passes.length, maxOut,
		has: v => group.includes(v),
		/** one sim step for the fused group: read [cur], write [next]. Never throws: a failure is logged once in the meter status. */
		compute(cur, next) {
			const prev = renderer.getRenderTarget();
			try {
				for (const p of passes) {
					if (!p.texts || p.vars.some((v, j) => v.material.fragmentShader !== p.texts[j])) build(p);
					copyUniforms(p, d => d.renderTargets[cur].texture);
					mesh.material = p.material;
					renderer.setRenderTarget(p.mrt[next]);
					renderer.render(scene, camera);
				}
			} catch (e) { if (fusedStatus.state === 'on') { fusedStatus.state = 'error'; fusedStatus.why = String(e && e.message || e).slice(0, 120); console.warn('[fused] step failed:', fusedStatus.why); } }
			renderer.setRenderTarget(prev);
		},
	};
}
