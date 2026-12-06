// GLSL loader. Every shader of the original lives verbatim in src/shaders/**/<name>.glsl,
// behind an annotation header that ends with the CUT line (stripped here). Template slots of
// the original are written as ${NAME}; `glsl(name, vars)` fills them with the exact strings
// the original interpolated (same formatting: toPrecision(n), String(number), String(bool)).
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
const CUT = '//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--\n';
const cache = {};

export async function loadShaders(base = new URL('./', import.meta.url).href) {
	const names = await (await fetch(base + 'manifest.json')).json();
	await Promise.all(names.map(async n => {
		const text = await (await fetch(base + n + '.glsl')).text();
		const i = text.indexOf(CUT);
		if (i < 0) throw new Error('shader without CUT line: ' + n);
		cache[n] = text.slice(i + CUT.length);
	}));
	return names.length;
}

export function glsl(name, vars = {}) {
	const src = cache[name];
	if (src === undefined) throw new Error('shader not loaded: ' + name);
	return src.replace(/\$\{([A-Z0-9_]+)\}/g, (_, k) => {
		if (!(k in vars)) throw new Error(`shader ${name}: missing \${${k}}`);
		return String(vars[k]);
	});
}

// shared snippets (the original's module-level GLSL constants)
export const lib = {
	get PI() { return glsl('lib/pi'); },                       // f
	get CNOISE() { return glsl('lib/cnoise'); },               // u (4D-slice Perlin; the 3D one is dead code)
	get FBM() { return glsl('lib/fbm'); },                     // m
	get HASH12() { return glsl('lib/hash12'); },               // d
	get ROTATION_MATRIX() { return glsl('lib/rotationMatrix'); }, // p
	get UV_FROM_INDEX() { return glsl('lib/uvFromIndex'); },   // v
	get TEXTURE2D_AT_INDEX() { return glsl('lib/texture2DAtIndex'); }, // g
	get CARTESIAN_TO_POLAR() { return glsl('lib/cartesianToPolar'); }, // _e
	get POLAR_TO_CARTESIAN() { return glsl('lib/polarToCartesian'); }, // Ve
};

// uvFromPolar is specialised by two reaction-diffusion features (we / Ee in the original)
export function uvFromPolar(rd) {
	return glsl('lib/uvFromPolar', {
		UV_SCALE: rd.mapHalfSphere ? 'vec2 uvScale = vec2(1.0, 1.0);' : 'vec2 uvScale = vec2(2.0, 1.0);',
		CLAMP_VAL: rd.mapRepeat ? 'vec2 clampVal = vec2(-1.0, 1.0);' : 'vec2 clampVal = vec2(0.0, 1.0);',
	});
}
