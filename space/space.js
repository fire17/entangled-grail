// replica/space — BUBBLES + VIEW on the exact base. See space/DESIGN.md.
// Nothing here runs until the first bubbles.* / view.* call or mouse drag: main.js hooks S.onSpace,
// S.beforeRender, S.beforeComposite stay undefined, so the untouched page is the original code path.
//
// Bubbles = a second, small GPGPU particle system (768² = 12 slots × 49,152 particles) using the orb's
// own spring (.01) / damping (.9) / velocity-gated curl kick, the orb's sprite lottery, and drawn into the
// SAME density buffer → the original compositor gives them the palette, hue wobble and grain.
// View = a rigid transform of `root` (the Object3D holding the orb's points + line web and the bubbles)
// in canvas px: T(pivot+pan)·R(yaw,pitch,roll)·S(zoom)·T(−pivot), optional perspective folded into the
// ortho projection. The sim itself is untouched.
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
import { lib } from '../src/shaders/index.js';
import { GPUComputationRenderer } from './gpgpu.js';
const THREE = window.THREE;

export const B_SIZE = 768, B_SLOTS = 12, B_PER = (B_SIZE * B_SIZE) / B_SLOTS; // 49,152 per bubble
const C_N = 8192;                                                               // content samples per bubble
const DEG = Math.PI / 180;

// ---------------------------------------------------------------- GLSL
const TARGET_GLSL = () => `
uniform float time;
uniform vec4 bCenter[${B_SLOTS}];
uniform vec4 bOrigin[${B_SLOTS}];
uniform vec4 bState[${B_SLOTS}];
uniform mat3 viewInv;
uniform sampler2D contentTex;
uniform float speed;
uniform float noiseScale;
uniform float nRevolutions2;
uniform float curlSize1;
uniform float curlStrength1;
${lib.PI}
${lib.CNOISE}
${lib.HASH12}
const float PER = ${B_PER.toFixed(1)};
vec3 bubbleTarget(float i, out float vis)
{
float slot = floor(i / PER);
float j = i - slot * PER;
int s = int(slot);
vec4 C = bCenter[s];
vec4 O = bOrigin[s];
vec4 st = bState[s];
vis = st.x;
float e = smoothstep(0.0, 1.0, vis);
vec3 centre = mix(O.xyz, C.xyz, e);
float R = C.w * (0.12 + 0.88 * e);
float h = hash12(vec2(j * .731 + 1.3, slot * 17.1 + 4.7));
float h2 = hash12(vec2(j * .377 + 9.1, slot * 3.3 + 1.9));
float share = st.z > 0.0 ? st.z : .55;
if (h < share * st.y)
{
float k = mod(j, ${C_N.toFixed(1)});
vec4 d = texture2D(contentTex, vec2((k + .5) / ${C_N.toFixed(1)}, (slot + .5) / ${B_SLOTS.toFixed(1)}));
vec3 q = vec3(d.xy * (st.w > 1.0 ? st.w - 1.0 : .72), d.z * .05) * R;
q.xy += (vec2(hash12(vec2(j, 1.7)), hash12(vec2(j, 8.3))) - .5) * R * .014;
q.x += cnoise(vec3(q.xy * .05, time * .2 + slot)) * 1.2;
q.y += cnoise(vec3(q.yx * .05, time * .2 + slot + 7.0)) * 1.2;
return centre + viewInv * q;
}
vec2 u = vec2(mod(j, 222.0), floor(j / 222.0)) / 222.0 + slot * .0137;
float yRot;
float zRot;
float r = R;
if (h2 < .45)
{
float pInd = floor(j / 1000.0);
float rat = (j - pInd * 1000.0) * .003 * hash12(vec2(pInd + slot * 31.0, pInd));
float nTime = time * speed;
yRot = nTime * 0.02 + rat;
zRot = nTime * 0.06 + rat;
float off = 37.0 + slot * 91.0;
yRot = cnoise(vec3(yRot * noiseScale, off, pInd * .001)) * PI * nRevolutions2;
zRot = cnoise(vec3(zRot * noiseScale, off, pInd * .001)) * PI * nRevolutions2;
off += 500.0;
yRot += cnoise(vec3(yRot * curlSize1, zRot * curlSize1, off)) * curlStrength1;
zRot += cnoise(vec3(zRot * curlSize1, yRot * curlSize1, off)) * curlStrength1;
}
else
{
yRot = hash12(u * 100.0) * PI * 2.0;
zRot = hash12(u * 400.0) * PI * 2.0;
yRot += time * hash12(u) * .1;
zRot += time * hash12(u + 123.4) * .1;
if (h2 > .9)
{
float add = (1.0 + cnoise(vec3(yRot * .6, zRot * .6, time * .1 + slot))) / 2.0;
r *= 1.15 + pow(add, 4.0) * 1.1;
}
}
vec3 p2 = vec3(cos(yRot) * cos(zRot), sin(zRot), sin(yRot) * cos(zRot));
r *= 1.0 + .12 * cnoise(p2 * 1.3 + vec3(slot * 7.0, 0.0, time * .05));
vec3 p = p2 * r;
float a = time * (.3 + .15 * hash12(vec2(slot, 1.0)));
float ca = cos(a), sa = sin(a);
p = vec3(ca * p.x + sa * p.z, p.y, -sa * p.x + ca * p.z);
float b = .35 * sin(a * .7 + slot);
float cb = cos(b), sb = sin(b);
p = vec3(cb * p.x - sb * p.y, sb * p.x + cb * p.y, p.z);
return centre + p;
}
`;

const VEL_GLSL = () => TARGET_GLSL() + `
void main ()
{
vec2 uv = gl_FragCoord.xy / resolution.xy;
float i = floor(gl_FragCoord.y) * resolution.x + floor(gl_FragCoord.x);
vec3 pos = texture2D(bPos, uv).xyz;
vec3 vel = texture2D(bVel, uv).xyz;
float vis;
vec3 target = bubbleTarget(i, vis);
if (vis < .001) { gl_FragColor = vec4(0.0); return; }
vec3 acc = (target - pos) * .01;
vec3 n = vec3(0.0);
n.x = cnoise(vec3(pos * 0.004) + vec3(time * .1, 0.0, 0.0)) * 3.0;
n.y = cnoise(vec3(pos * 0.0054) + vec3(time * .1, 0.0, 0.0)) * 3.0;
acc += n * pow(clamp(length(vel) * 0.05, 0.0, 1.0), 3.0);
vel = (vel + acc) * .9;
gl_FragColor = vec4(vel, 0.0);
}
`;

const POS_GLSL = () => `
uniform vec4 bOrigin[${B_SLOTS}];
uniform vec4 bState[${B_SLOTS}];
const float PER = ${B_PER.toFixed(1)};
void main ()
{
vec2 uv = gl_FragCoord.xy / resolution.xy;
float i = floor(gl_FragCoord.y) * resolution.x + floor(gl_FragCoord.x);
int s = int(floor(i / PER));
vec3 pos = texture2D(bPos, uv).xyz;
vec3 vel = texture2D(bVel, uv).xyz;
if (bState[s].x < .001) pos = bOrigin[s].xyz;
else pos += vel;
gl_FragColor = vec4(pos, 1.0);
}
`;

// sprite: the orb's own size/alpha lottery (render/points.vert) with a per-bubble colour slot
const RENDER_VERT = () => `
uniform sampler2D posTex;
uniform vec4 bState[${B_SLOTS}];
uniform vec4 bColor[${B_SLOTS}];
uniform float scale;
uniform float pixR;
uniform float alpha;
uniform float sphereRadius;
varying vec4 color;
${lib.HASH12}
const float PER = ${B_PER.toFixed(1)};
void main() {
int i = gl_VertexID;
float vI = float(i);
float slot = floor(vI / PER);
int s = int(slot);
vec4 st = bState[s];
if (st.x < .001) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; color = vec4(0.0); return; }
vec2 uv = (vec2(mod(vI, ${B_SIZE.toFixed(1)}), floor(vI / ${B_SIZE.toFixed(1)})) + .5) / ${B_SIZE.toFixed(1)};
vec3 p = texture2D(posTex, uv).xyz * scale;
gl_Position = projectionMatrix * (modelViewMatrix * vec4(p, 1.0));
float j = vI - slot * PER;
float h0 = hash12(vec2(j * .731 + 1.3, slot * 17.1 + 4.7));
float m = h0 < (st.z > 0.0 ? st.z : .55) * st.y ? bColor[s].y : bColor[s].x;
color = vec4(1.0 - m, m, 0.0, 0.0);
gl_PointSize = .2 + pow(hash12(vec2(vI, vI)), 4.0) * 2.0;
float h = hash12(vec2(vI + 132.3, uv.x + uv.y));
if (h > .997)
{
gl_PointSize *= 1.5;
color.a = .5;
float h2 = hash12(vec2(uv.x, uv.y + vI));
if (h2 > 0.999) gl_PointSize *= 2.0;
}
else
{
color.a = .1;
}
color.b = (1.0 + sin(vI)) / 2.0;
float vis = clamp(st.x * 1.5, 0.0, 1.0);
color.a *= 1.4 * vis * alpha;
gl_PointSize *= 1.1 * vis;
gl_PointSize *= 1.0 + pow(gl_PointSize * .1, 2.0);
gl_PointSize *= sphereRadius * 0.005;
gl_PointSize *= .5 * scale * pixR;
color.a *= h < alpha ? 1.0 : 0.0;
}
`;
const RENDER_FRAG = `
varying vec4 color;
void main() {
float a = 1.0 - pow(length(gl_PointCoord - vec2(.5, .5)) / .5, 100.0);
if (a <= 0.0 || color.a <= .0) discard;
gl_FragColor = color;
}
`;

// ---------------------------------------------------------------- helpers
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function strHash(s) { let h = 2166136261; for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
const EASE = {
	linear: t => t, inOutCubic: t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
	outCubic: t => 1 - Math.pow(1 - t, 3), inOutSine: t => -(Math.cos(Math.PI * t) - 1) / 2,
};

/** weights (256² Float32) → C_N samples (x,y in −1..1, z jitter) by CDF, deterministic per seed */
function sampleWeights(wts, seed) {
	const N = 256, cdf = new Float64Array(N * N); let acc = 0;
	for (let k = 0; k < N * N; k++) { acc += wts[k]; cdf[k] = acc; }
	const out = new Float32Array(C_N * 4), rnd = mulberry32(seed);
	if (acc <= 0) return out;
	for (let n = 0; n < C_N; n++) {
		const t = rnd() * acc; let lo = 0, hi = N * N - 1;
		while (lo < hi) { const mid = (lo + hi) >> 1; if (cdf[mid] < t) lo = mid + 1; else hi = mid; }
		const px = lo % N, py = (lo / N) | 0;
		out[n * 4] = (px + rnd()) / (N / 2) - 1; out[n * 4 + 1] = (py + rnd()) / (N / 2) - 1; out[n * 4 + 2] = rnd() * 2 - 1; out[n * 4 + 3] = 1;
	}
	return out;
}
function textWeights(text) {
	const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
	const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, N, N); g.fillStyle = '#fff';
	g.textAlign = 'center'; g.textBaseline = 'middle';
	const words = String(text).split(/\s+/).filter(Boolean);
	let size = 96, lines;
	for (; size > 14; size -= 4) {
		g.font = `700 ${size}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
		lines = []; let cur = '';
		for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > 196 && cur) { lines.push(cur); cur = w; } else cur = t; }
		if (cur) lines.push(cur);
		const widest = Math.max(...lines.map(l => g.measureText(l).width));
		if (widest <= 200 && lines.length * size * 1.05 <= 180) break;
	}
	lines.forEach((l, k) => g.fillText(l, N / 2, N / 2 + (k - (lines.length - 1) / 2) * size * 1.05));
	const d = g.getImageData(0, 0, N, N).data, w = new Float32Array(N * N);
	for (let k = 0; k < N * N; k++) w[k] = d[k * 4] / 255;
	return w;
}
function imageWeights(img, o = {}) {
	const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
	const g = c.getContext('2d'), s = Math.max(N / img.width, N / img.height);
	g.drawImage(img, (N - img.width * s) / 2, (N - img.height * s) / 2, img.width * s, img.height * s);
	const d = g.getImageData(0, 0, N, N).data, lum = new Float32Array(N * N), w = new Float32Array(N * N);
	for (let k = 0; k < N * N; k++) lum[k] = (.2126 * d[k * 4] + .7152 * d[k * 4 + 1] + .0722 * d[k * 4 + 2]) / 255;
	let emax = 1e-6; const edge = new Float32Array(N * N);
	for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
		const L = (a, b) => lum[(y + b) * N + x + a];
		const gx = L(1, -1) + 2 * L(1, 0) + L(1, 1) - L(-1, -1) - 2 * L(-1, 0) - L(-1, 1);
		const gy = L(-1, 1) + 2 * L(0, 1) + L(1, 1) - L(-1, -1) - 2 * L(0, -1) - L(1, -1);
		const e = Math.hypot(gx, gy); edge[y * N + x] = e; if (e > emax) emax = e;
	}
	for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
		const k = y * N + x, r = Math.hypot(x - N / 2 + .5, y - N / 2 + .5) / (N / 2);
		const mask = Math.max(0, Math.min(1, (1 - r) / .08));
		let L = lum[k];
		if (o.threshold !== undefined) L = 1 / (1 + Math.exp(-(L - o.threshold) * (o.contrast ?? 14)));   // opt-in: S-curve around a threshold (dark bg → empty, figure → dense)
		w[k] = o.threshold !== undefined ? mask * (Math.pow(L, 2) + (o.edges ?? .35) * Math.pow(edge[k] / emax, .8)) : mask * (.55 * Math.pow(L, 1.6) + 1.2 * Math.pow(edge[k] / emax, .8));
	}
	return w;
}

// ---------------------------------------------------------------- module
export function installSpace(ctx, clockFrame) {
	const { S } = ctx;
	const V = { yaw: 0, pitch: 0, roll: 0, zoom: 1, panX: 0, panY: 0, persp: 0, cx: null, cy: null }; // view (deg, ×, CSS px)
	const bubbles = new Map();          // id → bubble
	const slots = new Array(B_SLOTS).fill(null);
	const tweens = new Map();           // key → {apply(e), start, dur, ease, done?}
	let sys = null;                     // lazily created GPGPU + Points
	let active = false;
	const M = new THREE.Matrix4(), Rm = new THREE.Matrix4(), viewInv = new THREE.Matrix3();
	let perspWasOn = false;

	function activate() {
		if (active) return; active = true;
		S.onSpace = onSpace; S.beforeRender = beforeRender; S.beforeComposite = beforeComposite;
	}

	// ---- geometry helpers (window CSS px; the sim works in the same units in a single window)
	function offsetCss() { return S.windowingDisabled ? { x: 0, y: 0 } : { x: S.offsetCur.x - S.screenRect.x, y: S.offsetCur.y - S.screenRect.y }; }
	function orbCentres() {
		// multi/ (lhg-refactor 52d0e18) publishes S.orbs = [{id,x,y,r,vis}] in canvas CSS px; prefer it when present
		if (Array.isArray(S.orbs) && S.orbs.length) {
			const l = S.orbs.filter(q => q.vis > .05).map(q => ({ x: q.x, y: q.y, z: 0, r: q.r }));
			if (l.length) return l;
		}
		const o = offsetCss(), out = [];
		const own = S.inst[S.instanceIndex];
		S.inst.forEach((I, k) => {
			if (I === own || (I.id !== -1 && I.visibility > .05)) {
				if (I.shape.z > 0 || I === own) out.push({ x: I.shape.x + .5 * I.shape.z + o.x, y: I.shape.y + .5 * I.shape.w + o.y, z: 0 });
			}
		});
		if (!out.length || !(out[0].x > 0)) out[0] = { x: window.innerWidth / 2, y: window.innerHeight / 2, z: 0 };
		return out;
	}
	const orbR = () => S.lastRadius ?? 215;
	// orbit pivot: the centroid of the visible orbs (one orb → its centre; pair / N orbs → their middle), unless view.cx/cy is set
	function pivot() { const cs = orbCentres(), n = cs.length, c = cs.reduce((a, q) => ({ x: a.x + q.x / n, y: a.y + q.y / n }), { x: 0, y: 0 }); return { x: V.cx ?? c.x, y: V.cy ?? c.y }; }
	function rotation() { return new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(V.pitch * DEG, V.yaw * DEG, V.roll * DEG, 'YXZ')); }
	function viewMatrix() { // canvas px
		const k = S.canvasScale, P = pivot();
		return new THREE.Matrix4().makeTranslation((P.x + V.panX) * k, (P.y + V.panY) * k, 0)
			.multiply(rotation()).multiply(new THREE.Matrix4().makeScale(V.zoom, V.zoom, V.zoom))
			.multiply(new THREE.Matrix4().makeTranslation(-P.x * k, -P.y * k, 0));
	}
	const perspF = () => 4000 / V.persp; // canvas px
	/** world (window CSS px) → screen CSS px, through the view (+ perspective) */
	function project(p) {
		const k = S.canvasScale, v = new THREE.Vector3(p.x * k, p.y * k, (p.z || 0) * k).applyMatrix4(viewMatrix());
		if (V.persp > 0) { const P = pivot(), cx = (P.x + V.panX) * k, cy = (P.y + V.panY) * k, w = 1 - (v.z - 2.5) / perspF(); v.x = cx + (v.x - cx) / w; v.y = cy + (v.y - cy) / w; }
		return { x: v.x / k, y: v.y / k, s: V.zoom / (V.persp > 0 ? 1 - (v.z - 2.5) / perspF() : 1) };
	}

	// ---- the bubble particle system (created on first add)
	function ensureSys() {
		if (sys) return sys;
		const renderer = ctx.renderer, g = new GPUComputationRenderer(B_SIZE, B_SIZE, renderer);
		const U = {
			time: { value: 0 }, viewInv: { value: viewInv },
			bCenter: { value: Array.from({ length: B_SLOTS }, () => new THREE.Vector4()) },
			bOrigin: { value: Array.from({ length: B_SLOTS }, () => new THREE.Vector4()) },
			bState: { value: Array.from({ length: B_SLOTS }, () => new THREE.Vector4()) },
			bColor: { value: Array.from({ length: B_SLOTS }, () => new THREE.Vector4()) },
			speed: { value: 1 }, noiseScale: { value: .1 }, nRevolutions2: { value: 8 }, curlSize1: { value: .4 }, curlStrength1: { value: 1.47 },
		};
		const cdata = new Float32Array(C_N * B_SLOTS * 4);
		const contentTex = new THREE.DataTexture(cdata, C_N, B_SLOTS, THREE.RGBAFormat, THREE.FloatType);
		contentTex.needsUpdate = true; U.contentTex = { value: contentTex };
		const vVel = g.addVariable('bVel', VEL_GLSL(), g.createTexture());
		const vPos = g.addVariable('bPos', POS_GLSL(), g.createTexture());
		for (const v of [vVel, vPos]) Object.assign(v.material.uniforms, U);
		g.setVariableDependencies(vVel, [vPos, vVel]);
		g.setVariableDependencies(vPos, [vPos, vVel]);
		const err = g.init(); if (err) throw new Error(err);
		const geo = new THREE.BufferGeometry();
		geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(B_SIZE * B_SIZE * 3), 3));
		const RU = { posTex: { value: null }, bState: U.bState, bColor: U.bColor, scale: { value: 1 }, pixR: { value: 1 }, alpha: { value: 1 }, sphereRadius: { value: 200 } };
		const mat = new THREE.ShaderMaterial({ uniforms: RU, vertexShader: RENDER_VERT(), fragmentShader: RENDER_FRAG,
			transparent: true, depthWrite: true, depthTest: true, blending: THREE.AdditiveBlending, name: 'bubble-material' });
		const points = new THREE.Points(geo, mat); points.frustumCulled = false;
		ctx.root.add(points);
		sys = { g, vVel, vPos, U, RU, points, cdata, contentTex };
		return sys;
	}
	function writeContent(slot, samples) {
		const s = ensureSys(); s.cdata.set(samples, slot * C_N * 4); s.contentTex.needsUpdate = true;
	}
	function setContent(b, spec) {
		b.contentToken = (b.contentToken || 0) + 1; const tok = b.contentToken;
		if (spec.text != null && spec.text !== '') {
			writeContent(b.slot, sampleWeights(textWeights(spec.text), strHash(b.id + '|' + spec.text)));
			b.text = String(spec.text); b.image = undefined; b.contentTarget = 1;
		} else if (spec.image) {
			const img = new Image();
			img.onload = () => { if (tok !== b.contentToken || !bubbles.has(b.id)) return; writeContent(b.slot, sampleWeights(imageWeights(img, spec.imageOpts || b.imageOpts || {}), strHash(b.id + '|' + spec.image))); b.contentTarget = 1; };
			img.onerror = () => console.warn('LHG bubble image failed', spec.image);
			img.src = spec.image; b.image = spec.image; b.text = undefined;
			b.contentTarget = 0;
		} else { b.contentTarget = 0; b.text = b.image = undefined; }
	}
	function paletteMix(p) { // → [shellMix, contentMix, tintHex|null]; 0 = colour slot c1 (r), 1 = c2 (g)
		if (p === undefined || p === null || p === 'own') return [0, 1, null];
		if (p === 'swap') return [1, 0, null];
		if (typeof p === 'number') return [p, 1 - p, null];
		if (typeof p === 'string' && /^#?[0-9a-f]{3,8}$/i.test(p)) return [0, 1, p.startsWith('#') ? p : '#' + p];
		return [0, 1, null];
	}

	// ---- per-frame
	function onSpace() {
		const f = clockFrame();
		for (const [key, tw] of tweens) {
			const k = Math.min(1, Math.max(0, (f - tw.start + 1) / tw.dur)); // same semantics as scheduler.js: dur 1 lands on its creation frame
			tw.apply(tw.ease(k));
			if (k >= 1) { tweens.delete(key); if (tw.done) tw.done(); }
		}
		const t = f / 60, R0 = orbR(), cs = orbCentres();
		const list = [...bubbles.values()];
		for (const b of list) {
			b.vis += (b.visTarget - b.vis) * (b.visTarget > b.vis ? .025 : .04);
			b.contentMix += (b.contentTarget - b.contentMix) * .03;
			b.r += (b.rTarget - b.r) * .05;
			if (!b.grab && !S.paused) b.phi += b.drift;
			const c = cs[0], hx = b.home.x - c.x, hz = b.home.z - c.z, cp = Math.cos(b.phi), sp = Math.sin(b.phi);
			const eff = { x: c.x + cp * hx + sp * hz, y: b.home.y, z: c.z - sp * hx + cp * hz };
			const wa = b.grab ? 0 : 1, ph = b.seed;
			const tgt = { x: eff.x + wa * 22 * Math.sin(t * .31 + ph), y: eff.y + wa * 18 * Math.sin(t * .23 + ph * 1.7), z: eff.z + wa * 30 * Math.sin(t * .17 + ph * 2.3) };
			const k = b.grab ? .06 : .015;
			const a = { x: (tgt.x - b.p.x) * k, y: (tgt.y - b.p.y) * k, z: (tgt.z - b.p.z) * k };
			const push = (q, minD, s) => {
				let dx = b.p.x - q.x, dy = b.p.y - q.y, dz = b.p.z - q.z, d = Math.hypot(dx, dy, dz);
				if (d >= minD) return; if (d < 1e-3) { dx = 1; dy = 0; dz = 0; d = 1; }
				const m = (minD - d) * s / d; a.x += dx * m; a.y += dy * m; a.z += dz * m;
			};
			if (b.vis > .3) {
				for (const q of cs) push(q, 1.25 * (q.r ?? R0) + b.r, b.grab ? .02 : .05);
				for (const o of list) if (o !== b && o.vis > .3) push(o.p, b.r + o.r + 24, .04);
			}
			b.v.x = (b.v.x + a.x) * .86; b.v.y = (b.v.y + a.y) * .86; b.v.z = (b.v.z + a.z) * .86;
			if (!S.paused) { b.p.x += b.v.x; b.p.y += b.v.y; b.p.z += b.v.z; }
			if (b.removing && b.vis < .002) { bubbles.delete(b.id); slots[b.slot] = null; }
		}
		// hard non-overlap (after integration): springs alone lose to a drag whose path ends inside another bubble.
		// Overlapping pairs are projected apart along their 3D axis; a grabbed bubble is held (the other yields).
		const live = list.filter(b => b.vis > .3 && !b.removing);
		for (let it = 0; it < 3; it++) for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
			const A = live[i], B = live[j], minD = A.r + B.r + 12;
			let dx = B.p.x - A.p.x, dy = B.p.y - A.p.y, dz = B.p.z - A.p.z, d = Math.hypot(dx, dy, dz);
			if (d >= minD) continue; if (d < 1e-3) { dx = 1; dy = 0; dz = 0; d = 1; }
			const over = minD - d, wA = A.grab ? 0 : B.grab ? 1 : .5, wB = 1 - wA;
			A.p.x -= dx / d * over * wA; A.p.y -= dy / d * over * wA; A.p.z -= dz / d * over * wA;
			B.p.x += dx / d * over * wB; B.p.y += dy / d * over * wB; B.p.z += dz / d * over * wB;
		}
	}
	function beforeRender(radius) {
		const root = ctx.root, cam = ctx.camera;
		// view
		const isIdentity = V.yaw === 0 && V.pitch === 0 && V.roll === 0 && V.zoom === 1 && V.panX === 0 && V.panY === 0;
		if (!isIdentity) {
			root.matrixAutoUpdate = false; root.matrix.copy(viewMatrix()); root.matrixWorldNeedsUpdate = true;
			ctx.points.frustumCulled = false; ctx.lines.frustumCulled = false;
		} else if (root.matrixAutoUpdate === false) {   // back to the original view: hand the matrix back to three (position/quaternion/scale = identity)
			root.matrixAutoUpdate = true; root.updateMatrix(); root.matrixWorldNeedsUpdate = true;
		}
		if (V.persp > 0) {
			cam.updateProjectionMatrix();
			const P = pivot(), k = S.canvasScale, cx = (P.x + V.panX) * k, cy = (P.y + V.panY) * k;
			const Pm = new THREE.Matrix4().set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -1 / perspF(), 1);
			cam.projectionMatrix.multiply(new THREE.Matrix4().makeTranslation(cx, cy, 0)).multiply(Pm).multiply(new THREE.Matrix4().makeTranslation(-cx, -cy, 0));
			cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); perspWasOn = true;
		} else if (perspWasOn) { cam.updateProjectionMatrix(); perspWasOn = false; }
		if (V.zoom !== 1) ctx.points.material.uniforms.sphereRadius = { value: radius * V.zoom };
		Rm.copy(rotation()); viewInv.setFromMatrix4(Rm).transpose();
		// bubbles
		if (!sys) return;
		const U = sys.U;
		let any = false;
		for (let s = 0; s < B_SLOTS; s++) {
			const b = slots[s];
			if (!b) { U.bState.value[s].set(0, 0, 0, 0); continue; }
			any = true;
			const [sm, cm] = paletteMix(b.palette);
			U.bCenter.value[s].set(b.p.x, b.p.y, b.p.z, b.r);
			U.bOrigin.value[s].set(b.origin.x, b.origin.y, b.origin.z, b.grab ? 1 : 0);
			const snap = b.fresh > 0; if (snap) b.fresh--;   // first 2 frames of a (re)used slot: vis 0 → POS snaps both ping-pong RTs to the origin
			U.bState.value[s].set(snap || b.vis < .001 ? 0 : b.vis, b.contentMix, b.share ?? 0, b.disc ? 1 + b.disc : 1);
			U.bColor.value[s].set(sm, cm, 0, 0);
		}
		const mp = ctx.motionParams.getValues();
		U.time.value = S.time; U.speed.value = mp.speed; U.noiseScale.value = mp.noiseScale; U.nRevolutions2.value = mp.nRevolutions2;
		U.curlSize1.value = mp.curlSize1; U.curlStrength1.value = mp.curlStrength1;
		sys.points.visible = any;
		if (any && !S.paused) sys.g.compute();
		const RU = sys.RU;
		RU.posTex.value = sys.g.getCurrentRenderTarget(sys.vPos).texture;
		RU.scale.value = S.canvasScale; RU.pixR.value = S.pixelRatio; RU.alpha.value = S.alpha; RU.sphereRadius.value = radius * V.zoom;
	}
	function beforeComposite() {
		const tinted = [...bubbles.values()].filter(b => paletteMix(b.palette)[2] && b.vis > .01);
		if (!tinted.length) return;
		const cu = ctx.comp.mesh.material.uniforms, k = S.canvasScale, o = offsetCss();
		const shapes = [...S.unpairedShapes.slice(0, S.numUnpaired)], cols = [...S.unpairedColors.slice(0, S.numUnpaired)];
		for (const b of tinted) {
			if (shapes.length >= 10) break;
			const q = project(b.p);
			// composite: centre = (s.xy + offset) in canvas px (y flipped), radius = s.z·pixR² device px
			shapes.push(new THREE.Vector4(q.x * k - o.x, q.y * k - o.y, b.r * 1.35 * q.s * k * b.vis / S.pixelRatio, 0));
			cols.push(new THREE.Color(paletteMix(b.palette)[2]));
		}
		const n = shapes.length;
		while (shapes.length < 10) { shapes.push(new THREE.Vector4(-1, -1, -1, -1)); cols.push(new THREE.Color()); }
		cu.unpairedShapes.value = shapes; cu.unpairedColors = { value: cols }; cu.numUnpaired.value = n;
	}

	// ---- bubbles API
	function add(spec = {}) {
		activate(); ensureSys();
		const id = String(spec.id ?? 'b' + (bubbles.size + 1));
		if (bubbles.has(id)) { const b = bubbles.get(id); if (b.removing) { b.removing = false; b.visTarget = 1; } return { ok: true, id, slot: b.slot, existed: true }; }
		const slot = slots.indexOf(null);
		if (slot < 0) return { ok: false, error: `all ${B_SLOTS} bubble slots in use` };
		const c = orbCentres()[0], R0 = orbR();
		const pos = spec.pos ?? { x: c.x + 1.8 * R0, y: c.y, z: 0 };
		const home = { x: Number(pos.x ?? c.x), y: Number(pos.y ?? c.y), z: Number(pos.z ?? 0) };
		let dx = home.x - c.x, dy = home.y - c.y, dz = home.z - c.z; const d = Math.hypot(dx, dy, dz) || 1;
		const origin = { x: c.x + dx / d * R0 * .95, y: c.y + dy / d * R0 * .95, z: dz / d * R0 * .95 };
		const seed = (strHash(id) % 1000) / 159.2;
		const b = { id, slot, home, origin, p: { ...origin }, v: { x: 0, y: 0, z: 0 }, r: Number(spec.radius ?? 70) * .2, rTarget: Number(spec.radius ?? 70),
			vis: 0, visTarget: 1, contentMix: 0, contentTarget: 0, palette: spec.palette, grab: false, phi: 0,
			drift: spec.drift ?? (.0015 * (slot % 2 ? -1 : 1)), seed, removing: false, fresh: 2, share: spec.share, disc: spec.disc, imageOpts: spec.imageOpts };
		slots[slot] = b; bubbles.set(id, b);
		setContent(b, spec);
		return { ok: true, id, slot };
	}
	function remove(id) {
		const b = bubbles.get(String(id)); if (!b) return { ok: false, error: 'no bubble ' + id };
		b.visTarget = 0; b.removing = true;
		// re-absorb into the orb: origin = the orb surface point facing the bubble now
		const c = orbCentres()[0], R0 = orbR(), dx = b.p.x - c.x, dy = b.p.y - c.y, dz = b.p.z - c.z, d = Math.hypot(dx, dy, dz) || 1;
		b.origin = { x: c.x + dx / d * R0 * .95, y: c.y + dy / d * R0 * .95, z: dz / d * R0 * .95 };
		return { ok: true, id: b.id };
	}
	function effHome(b) { const c = orbCentres()[0], hx = b.home.x - c.x, hz = b.home.z - c.z, cp = Math.cos(b.phi), sp = Math.sin(b.phi); return { x: c.x + cp * hx + sp * hz, y: b.home.y, z: c.z - sp * hx + cp * hz }; }
	function moveHome(b, to, opts, grab) {
		const from = effHome(b); b.home = from; b.phi = 0;
		const dest = { x: to.x ?? from.x, y: to.y ?? from.y, z: to.z ?? from.z };
		const dur = Math.max(0, Math.round(opts.duration ?? opts.dur ?? 0));
		if (grab) b.grab = true;
		if (!dur) { b.home = dest; if (grab) tweens.set('grab:' + b.id, { start: clockFrame(), dur: 30, ease: EASE.linear, apply() {}, done() { b.grab = false; } }); return; }
		const ease = EASE[opts.easing || opts.ease] || (grab ? EASE.inOutSine : EASE.inOutCubic);
		tweens.set('home:' + b.id, { start: clockFrame(), dur, ease, apply(e) { b.home = { x: from.x + (dest.x - from.x) * e, y: from.y + (dest.y - from.y) * e, z: from.z + (dest.z - from.z) * e }; }, done() { if (grab) b.grab = false; } });
	}
	const VIEW_KEYS = { yaw: 'yaw', pitch: 'pitch', roll: 'roll', zoom: 'zoom', 'pan.x': 'panX', 'pan.y': 'panY', persp: 'persp', cx: 'cx', cy: 'cy', 'rotate.x': 'pitch', 'rotate.y': 'yaw', 'rotate.z': 'roll', rotate: 'yaw' };
	function tweenNum(key, getter, setter, to, opts) {
		const dur = Math.max(0, Math.round(opts.duration ?? opts.dur ?? 0));
		if (!dur) { tweens.delete(key); setter(to); return; }
		const from = getter(), ease = EASE[opts.easing || opts.ease] || EASE.inOutCubic;
		tweens.set(key, { start: clockFrame(), dur, ease, apply(e) { setter(from + (to - from) * e); } });
	}

	/** LHG.set delegate for bubbles.* and view.* */
	function set(path, value, opts = {}) {
		try {
			let m;
			if (path === 'bubbles.add') return { ...add(value), path, kind: 'space' };
			if (path === 'bubbles.remove') return { ...remove(value), path, kind: 'space' };
			if (path === 'bubbles.clear') { for (const id of [...bubbles.keys()]) remove(id); return { ok: true, path, kind: 'space' }; }
			if ((m = path.match(/^bubbles\.([^.]+)\.(pos|drag|x|y|z|radius|text|image|palette|drift|vis)$/))) {
				activate();
				const b = bubbles.get(m[1]); if (!b) return { ok: false, error: 'no bubble ' + m[1] };
				const k = m[2];
				if (k === 'pos' || k === 'drag') moveHome(b, value || {}, opts, k === 'drag');
				else if (k === 'x' || k === 'y' || k === 'z') moveHome(b, { [k]: Number(value) }, opts, false);
				else if (k === 'radius') tweenNum('r:' + b.id, () => b.rTarget, v => { b.rTarget = v; }, Number(value), opts);
				else if (k === 'text') setContent(b, { text: value });
				else if (k === 'image') setContent(b, { image: value });
				else if (k === 'palette') b.palette = value;
				else if (k === 'drift') b.drift = Number(value);
				else if (k === 'vis') { b.visTarget = Number(value); }
				return { ok: true, path, value, kind: 'space' };
			}
			if (path === 'view.reset') {
				activate();
				for (const [key, def] of Object.entries({ yaw: 0, pitch: 0, roll: 0, zoom: 1, panX: 0, panY: 0, persp: 0 })) tweenNum('v:' + key, () => V[key], v => { V[key] = v; }, def, opts);
				return { ok: true, path, kind: 'space' };
			}
			if (path === 'view.pan' && value && typeof value === 'object') { set('view.pan.x', value.x ?? V.panX, opts); return set('view.pan.y', value.y ?? V.panY, opts); }
			if (path === 'view.rotate' && value && typeof value === 'object') {
				if (value.x !== undefined) set('view.pitch', value.x, opts); if (value.z !== undefined) set('view.roll', value.z, opts);
				return set('view.yaw', value.y ?? V.yaw, opts);
			}
			if ((m = path.match(/^view\.(.+)$/)) && VIEW_KEYS[m[1]]) {
				activate(); const key = VIEW_KEYS[m[1]];
				if (value === null) { V[key] = (key === 'zoom') ? 1 : (key === 'cx' || key === 'cy') ? null : 0; return { ok: true, path, value, kind: 'space' }; }
				if (key === 'cx' || key === 'cy') { if (V[key] === null) V[key] = pivot()[key === 'cx' ? 'x' : 'y']; }
				tweenNum('v:' + key, () => V[key], v => { V[key] = v; }, Number(value), opts);
				return { ok: true, path, value, kind: 'space' };
			}
			return { ok: false, error: 'unknown path: ' + path };
		} catch (e) { return { ok: false, error: String(e && e.message || e) }; }
	}
	function get(path) {
		let m;
		if (path === 'bubbles') return [...bubbles.keys()];
		if ((m = path.match(/^bubbles\.([^.]+)\.(pos|x|y|z|radius|text|image|palette|vis)$/))) {
			const b = bubbles.get(m[1]); if (!b) return undefined;
			return { pos: { ...b.p }, x: b.p.x, y: b.p.y, z: b.p.z, radius: b.r, text: b.text, image: b.image, palette: b.palette, vis: b.vis }[m[2]];
		}
		if ((m = path.match(/^view\.(.+)$/)) && VIEW_KEYS[m[1]]) { const k = VIEW_KEYS[m[1]]; return V[k] ?? pivot()[k === 'cx' ? 'x' : 'y']; }
		return undefined;
	}
	function list() {
		const out = [];
		const U = (path, value, extra = {}) => out.push({ path, kind: 'space', value, ...extra });
		U('bubbles.add', null, { note: '{id, pos:{x,y,z} CSS px, radius, text|image, palette: own|swap|0..1|#hex, drift}' });
		U('bubbles.remove', null, { note: 'id — re-absorbed into the orb' });
		for (const b of bubbles.values()) for (const k of ['pos', 'radius', 'text', 'image', 'palette', 'vis']) U(`bubbles.${b.id}.${k}`, get(`bubbles.${b.id}.${k}`));
		U('bubbles.<id>.drag', null, { note: '{x,y,z} — scripted drag with {duration}' });
		for (const k of ['yaw', 'pitch', 'roll']) U('view.' + k, V[k], { note: 'degrees' });
		U('view.zoom', V.zoom); U('view.pan.x', V.panX, { note: 'CSS px' }); U('view.pan.y', V.panY, { note: 'CSS px' });
		U('view.persp', V.persp, { note: '0 = orthographic (original), .5 mild' }); U('view.reset', null);
		return out;
	}

	// ---- mouse: drag bubble = move it; drag space = orbit; shift/right drag = pan; wheel = zoom
	let drag = null;
	const cvs = () => ctx.renderer && ctx.renderer.domElement;
	function pick(x, y) {
		let best = null, bd = Infinity;
		for (const b of bubbles.values()) {
			if (b.vis < .3 || b.removing) continue;
			const q = project(b.p), d = Math.hypot(q.x - x, q.y - y);
			if (d < b.r * q.s * 1.15 && d < bd) { bd = d; best = b; }
		}
		return best;
	}
	window.addEventListener('mousedown', e => {
		if (!ctx.renderer) return;
		const b = pick(e.clientX, e.clientY);
		if (b) { activate(); b.grab = true; tweens.delete('home:' + b.id); b.home = effHome(b); b.phi = 0; drag = { kind: 'bubble', b, x: e.clientX, y: e.clientY }; }
		else drag = { kind: (e.shiftKey || e.button === 2) ? 'pan' : 'orbit', x: e.clientX, y: e.clientY };
	});
	window.addEventListener('mousemove', e => {
		if (!drag) return;
		const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
		if (!dx && !dy) return;
		activate();
		if (drag.kind === 'bubble') {
			const inv = new THREE.Matrix4().copy(rotation()).transpose(), d = new THREE.Vector3(dx / V.zoom, dy / V.zoom, 0).applyMatrix4(inv);
			drag.b.home = { x: drag.b.home.x + d.x, y: drag.b.home.y + d.y, z: drag.b.home.z + d.z };
		} else if (drag.kind === 'pan') { V.panX += dx; V.panY += dy; }
		else { V.yaw += dx * .3; V.pitch = Math.max(-89, Math.min(89, V.pitch - dy * .3)); }
	});
	window.addEventListener('mouseup', () => { if (drag && drag.kind === 'bubble') drag.b.grab = false; drag = null; });
	window.addEventListener('contextmenu', e => { if (drag) e.preventDefault(); });
	window.addEventListener('wheel', e => { if (!ctx.renderer) return; activate(); V.zoom = Math.max(.2, Math.min(6, V.zoom * Math.exp(-e.deltaY * .0015))); }, { passive: true });
	window.addEventListener('dblclick', () => { set('view.reset', null, { duration: 40 }); });

	const api = {
		add, remove, list: () => [...bubbles.values()].filter(b => !b.removing).map(b => ({ id: b.id, slot: b.slot, pos: { ...b.p }, radius: b.r, text: b.text, image: b.image, palette: b.palette, vis: b.vis })),
		set: (id, k, v, o) => set(`bubbles.${id}.${k}`, v, o), drag: (id, to, o) => set(`bubbles.${id}.drag`, to, o),
	};
	const view = {
		rotate: (r, o) => set('view.rotate', r, o), pan: (p, o) => set('view.pan', p, o), zoom: (z, o) => set('view.zoom', z, o),
		reset: o => set('view.reset', null, o), get: () => ({ ...V }), project,
	};
	return { set, get, list, bubbles: api, view, isActive: () => active, handles: p => /^(bubbles|view)(\.|$)/.test(p) };
}
