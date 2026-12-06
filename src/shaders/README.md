# src/shaders — the GLSL of "Entangled", one file per literal

> © Bjørn Staal, "Entangled" (fxhash VERTEX 2024). Shader sources of the piece, split into files; see ../../NOTICE.md.

Extracted from the original piece's bundle
(42 files from 43 GLSL literals; `lib/uvFromPolar` occurs twice, identical). `manifest.json` lists them.

## File format

```
// <file>.glsl — from bundle L<line> literal <k>      ← annotation header (role, placeholders, uniforms)
// …
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--
<GLSL body, byte-identical to the bundle's string value>
```

The loader (`index.js` → `loadShaders()` / `glsl(name, vars)`) keeps only what follows the CUT line
(`indexOf(CUT) + CUT.length`), so the body handed to three.js is exactly the bundle's string.

## Placeholders → original expressions

Template literals in the bundle become bodies with `${NAME}` tokens (the GLSL never contains `${`, checked).
Reassembly = substitute `String(<original expression>)`. The shared ones:

| Token | Original expression | Value |
|---|---|---|
| `PI` | `f` | `lib/pi` |
| `CNOISE` | `u` | `lib/cnoise` (the 4D-slice version; the 3D one is dead) |
| `FBM` | `m` | `lib/fbm` |
| `HASH12` | `d` | `lib/hash12` |
| `ROTATION_MATRIX` | `p` | `lib/rotationMatrix` |
| `UV_FROM_INDEX` / `TEXTURE2D_AT_INDEX` | `v` / `g` | `lib/uvFromIndex` / `lib/texture2DAtIndex` |
| `POLAR_TO_CARTESIAN` / `CARTESIAN_TO_POLAR` | `Ve` / `_e` | `lib/polarToCartesian` / `lib/cartesianToPolar` |
| `UV_FROM_POLAR` | `Ee` (rdpoly) / `we` (sim) | `lib/uvFromPolar` with `UV_SCALE` = `xe`/`Ce`, `CLAMP_VAL` = `ye`/`Ie` |
| `UV_SCALE` | `xe` / `Ce` | `"vec2 uvScale = vec2(1.0, 1.0);"` if `rd.mapHalfSphere` else `"…(2.0, 1.0);"` |
| `CLAMP_VAL` | `ye` / `Ie` | `"vec2 clampVal = vec2(-1.0, 1.0);"` if `rd.mapRepeat` else `"…(0.0, 1.0);"` |
| `NX`, `NY` | `e.toPrecision(5)`, `n.toPrecision(5)` | sim size (1225 → `"1225.0"`, 100 → `"100.00"`) |
| `MOTION_UNIFORMS` / `UNIFORMS` | `be.getUniformsString()` / `r.getUniformsString()` | `uniform <type> <name>;\n` per ParamSet entry |
| `MAIN` | `a` | `rd/seedMain` filled (`Ae`) |

positionTarget (`sim/positionTarget.frag`), in template order — **5 of them draw from the RNG**:
`MOTION_TYPE_0/1` = `ge.motionType0/1` · `BEHAVIOUR_EXPR_0/1` = `ge.invertMotiontype ? "mType0"/"mType1" : "isBabyTwin ? mType0 : mType1"` ·
`OUTER_PROB/OUTER_NOISE_OFFSET/OUTER_NOISE_SCALE/OUTER_OFFSET_{0,1}` = `ge.spheres[i].….toPrecision(5)` ·
`CONTOUR_VISIBILITY/CONTOUR_RADIUS_{0,1}` = `….toPrecision(7)` · `BABY_TWIN_TYPE` = `ge.babyTwinType` ·
**`CURL_NOISE_OFFSET_A`, `CURL_NOISE_OFFSET_B` = `L.random_num(0,2e3).toPrecision(5)`** · `BUMP_MAP_SIZE` = `ge.bumpMapSize.toPrecision(5)` ·
**`DEFORM_NOISE_OFFSET` = `L.random_num(0,2e3).toPrecision(5)`** · `DEFORM_NOISE_SCALE` = `1.5*ge.deformNoiseScale` (plain String(number)) ·
`DEFORM_CORE/MAIN_STRENGTH` = `….toPrecision(5)` · `MAIN_IS_ICOSA` = `1==ge.mainType` (`"true"`/`"false"`) ·
`ROTATION_SPEED_Y/Z` = `….toPrecision(5)` · `FLIP_ROTATION`, `ROTATE_CORE_Z` = booleans · `BABY_TWIN_SCALE` = `ge.babyTwinScale` (full String(number)) ·
**`CONNECTION_HALF_SCALE` = `L.random_bool()`** (always `"false"`, still one draw) · **`SAME_OWNER_SUBTRACT` = `L.random_bool(.5)`** ·
`ROTATION_SPEED_DIAGRAM` = `….toPrecision(5)`.

rd/seedMain: `FORMATION_NUM` = `ge.rd.startFormationNum`, `FORMATION_RAD` / `CIRCLE_RAD` = `….toPrecision(5)`, `DRAW_CENTER` = boolean.
post/composite.frag: `PIXEL_RATIO` = `DPR.toPrecision(6)`, `BRIGHTNESS` = preview ? `"2.0000"` : `1.4`, `MAX_BRIGHTNESS` = preview ? `"1.7000"` : `1.1`,
`WINDOW_REGIONS` = `composite.windowRegions.inc` only with `?disableWindowing`, else `""`; `ALPHA_LINE` = `""` unless `?bgalpha<1` → `composite.alpha.inc` with `BG_ALPHA`.

Fragment-shader includes (`*.common.inc`, `*.fog.inc`) replace `#include <common>` / `#include <fog_fragment>` in
`THREE.ShaderLib.points.fragmentShader` (three r157) — the include text itself is kept inside each .inc.

## Proof

- Every literal reassembles exactly (43 identical, 0 different).
- End-to-end: `handport/` loads only these files and renders bit-identical frames to the original
  (iter 250/253/58 × f1/f60/f300, maxDiff 0).
