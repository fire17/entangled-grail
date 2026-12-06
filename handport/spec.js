// SPEC: static specialisation of the positionTarget shader TEXT.
// Deletes from the final GLSL string only code that is provably dead for the literals baked into that same string:
//   (a) `else if (behaviourType == K)\n{ ... }` blocks for every K that behaviourType can never hold. The value set is derived
//       from the text: behaviourType is written only by its declaration, BEHAVIOUR_EXPR_0/1 and the literal `= 1` (contour /
//       preview), so it is {mType0 literal, mType1 literal} ∪ {written literals}. Any other write, any other kind of read, or any
//       write to mType0/mType1 besides their declarations (multi/ rewires them to uniforms) → nothing is removed (fail-safe).
//   (b) the deform block when BOTH strength literals are zero: `radius += deform * 0.0000` adds exactly +0 because deform is
//       finite and >= 0: cnoise(deformPos) < .97 is PROVEN offline (tools/build-proofs.mjs → specProofs.js, prover specDeform.js) for
//       the (offset, scale) literal pair of every iteration 1..256. A pair not in the table (panel deformScale) keeps the block.
// Every byte that stays is the original text, in the original order (checked: deletions only). The decision is a pure function
// of the string being compiled, so every recompile (panel motion switch, iteration morph, invert, reset, ext enable) re-specialises
// by construction; a stale decision cannot exist. A second, independent check against the JS literals (`vars`) must agree, or the
// UNSPECIALISED text is used (correct picture, just no saving). A/B switches: `?nospec=1` (all off), `?nospec=types`,
// `?nospec=deform`; SPEC_PARTS below is the build default (slot.sh makes per-part copies by rewriting that one line).
import { DEFORM_PROVEN } from './specProofs.js';

const countOf = (h, n) => h.split(n).length - 1;
const SPEC_PARTS = 'types,deform';
// opt-in on the site: nothing is specialised unless ?spec=1 (then ?nospec=types|deform switches a part off)
let off = '', enabled = false;
try { const q = new URLSearchParams(window.location.search); enabled = q.get('spec') === '1'; off = q.get('nospec') || ''; } catch (e) { enabled = true; /* no window (node tools): all parts on */ }
const partOn = p => enabled && SPEC_PARTS.split(',').includes(p) && off !== '1' && off !== p;
try { window.__LHG_SPEC_STATE = { enabled, off }; } catch (e) { /* node */ }   // read by the ?diag=1 meter (phone.js)
export const specLog = [];   // one entry per specialisation (window.__LHG_SPEC), for the gatekeeper

function closingBrace(src, open) {
	let depth = 0;
	for (let k = open; k < src.length; k++) {
		if (src[k] === '{') depth++;
		else if (src[k] === '}' && --depth === 0) return k;
	}
	return -1;
}

/** set of values behaviourType can hold, or null when the text is not of the known shape */
export function behaviourTypeValues(src) {
	const decl = name => { const m = [...src.matchAll(new RegExp('\\nint ' + name + ' = (\\d+);\\n', 'g'))]; return m.length === 1 ? Number(m[0][1]) : null; };
	const t0 = decl('mType0'), t1 = decl('mType1');
	if (t0 === null || t1 === null) return null;
	const writes = name => (src.match(new RegExp('\\b' + name + '\\s*(?:[-+*/%]?=(?!=)|\\+\\+|--)|(?:\\+\\+|--)\\s*' + name + '\\b', 'g')) || []).length;
	if (writes('mType0') !== 1 || writes('mType1') !== 1) return null;           // only the two declarations
	if (countOf(src, 'int behaviourType') !== 1 || writes('behaviourType') !== countOf(src, 'behaviourType = ')) return null;
	const values = new Set();
	let assigns = 0;
	for (const m of src.matchAll(/\bbehaviourType = (?!=)([^;\n]*);/g)) {
		assigns++;
		const rhs = m[1].trim();
		if (rhs === 'isBabyTwin ? mType0 : mType1') { values.add(t0); values.add(t1); }
		else if (rhs === 'mType0') values.add(t0);
		else if (rhs === 'mType1') values.add(t1);
		else if (/^\d+$/.test(rhs)) values.add(Number(rhs));
		else return null;
	}
	const tokens = (src.match(/\bbehaviourType\b/g) || []).length, reads = (src.match(/\bbehaviourType == \d+\b/g) || []).length;
	if (assigns + reads !== tokens) return null;                                   // every occurrence classified
	return values;
}

const DEFORM_RE = /\nvec3 deformPos = \(p2 \+ ([-0-9.e]+) \* float\(index\)\) \* ([-0-9.e]+);\nfloat deform = {2}\(1\.0 - pow\(1\.0 - cnoise\(deformPos\), 2\.0\)\) \* 1\.0;\ndeform = clamp\(deform, 0\.0, 1\.0\);\ndeform = smoothstep\(0\.0, 1\.0, deform\);\ndeform \*= sphereRadius \* \.5;\nif \(isBabyTwin\) radius \+= deform \* ([-0-9.e]+);\nelse radius \+= deform \* ([-0-9.e]+);\n/g;
const isZeroLiteral = s => /^-?[0.]+$/.test(s) && /\d/.test(s) && Number(s) === 0;

/** pure: the deletion spans [start, end, what] for this text (no I/O, deterministic) */
function spansOf(src) {
	const spans = [];
	const values = partOn('types') ? behaviourTypeValues(src) : null;
	if (values) {
		for (const m of src.matchAll(/\nelse if \(behaviourType == (\d+)\)\n\{/g)) {
			const K = Number(m[1]);
			if (values.has(K)) continue;
			const start = m.index + 1, close = closingBrace(src, m.index + m[0].length - 1);
			if (close < 0 || src[close + 1] !== '\n') return [];
			const block = src.slice(start, close + 1);
			if (/\/\/|\/\*|#/.test(block)) continue;                                // comments / preprocessor could hide braces: keep
			spans.push([start, close + 2, 'behaviourType ' + K, K]);
		}
	}
	const dm = [...src.matchAll(DEFORM_RE)];
	if (partOn('deform') && dm.length === 1 && countOf(src, 'deform') === countOf(dm[0][0], 'deform') && isZeroLiteral(dm[0][3]) && isZeroLiteral(dm[0][4])) {
		if (DEFORM_PROVEN.has(dm[0][1] + '|' + dm[0][2])) spans.push([dm[0].index + 1, dm[0].index + dm[0][0].length, 'deform (strengths 0)']);
	}
	return spans.sort((a, b) => a[0] - b[0]);
}

/**
 * The specialised text of `src`. `vars` = the positionTarget template vars the text was built from (independent cross-check).
 * On ANY disagreement or inconsistency the input is returned unchanged.
 */
export function specialisePositionTarget(src, vars, log = true) {
	const entry = { removed: [], cnoiseBefore: countOf(src, 'cnoise('), cnoiseAfter: 0, fallback: null };
	const done = out => { entry.cnoiseAfter = countOf(out, 'cnoise('); if (!log) return out; specLog.push(entry); if (specLog.length > 50) specLog.shift(); try { window.__LHG_SPEC = specLog; } catch (e) { /* node */ } return out; };
	const spans = spansOf(src);
	if (!spans.length) return done(src);
	// independent cross-check from the JS literals: behaviourType ∈ {MOTION_TYPE_0, MOTION_TYPE_1, 1}; deform strengths numerically 0
	const live = new Set([Number(vars && vars.MOTION_TYPE_0), Number(vars && vars.MOTION_TYPE_1), 1]);
	for (const s of spans) {
		if (s[3] !== undefined && (live.has(s[3]) || !vars || !isFinite(Number(vars.MOTION_TYPE_0)) || !isFinite(Number(vars.MOTION_TYPE_1)))) { entry.fallback = 'type cross-check: ' + s[2]; console.error('SPEC', entry.fallback); return done(src); }
		if (s[2].startsWith('deform') && (!vars || Number(vars.DEFORM_CORE_STRENGTH) !== 0 || Number(vars.DEFORM_MAIN_STRENGTH) !== 0)) { entry.fallback = 'deform cross-check'; console.error('SPEC', entry.fallback); return done(src); }
	}
	let out = '', at = 0;
	for (const [s, e, what] of spans) {
		if (s < at) { entry.fallback = 'overlap'; return done(src); }
		out += src.slice(at, s); entry.removed.push(what); at = e;
	}
	out += src.slice(at);
	// post-conditions: every removed span is a balanced block, braces stay balanced, nothing removed is still referenced,
	// and the type-branch chain keeps its head (`if (isPreLoading == 1 && isPreview == 0)`) and its tail (the walker/uv code)
	const removedText = spans.map(([s, e]) => src.slice(s, e));
	if (removedText.some(t => countOf(t, '{') !== countOf(t, '}')) || countOf(out, '{') !== countOf(out, '}')
		|| countOf(out, 'if (isPreLoading == 1 && isPreview == 0)') !== 1 || countOf(out, 'vec2 uv2 = uvFromPolar(vec3(0.0, yRot, zRot));') !== 1
		|| (entry.removed.some(r => r.startsWith('deform')) && /\bdeform(?:Pos)?\b/.test(out))) {
		entry.fallback = 'post-condition'; console.error('SPEC', entry.fallback); entry.removed = []; return done(src);
	}
	return done(out);
}
