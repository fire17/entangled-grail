// rdpoly/debugPoints.common.inc.glsl — from bundle L1169 literal 1
// role: inserted after #include <common> in THREE.ShaderLib.points.fragmentShader
// uniforms:
//   float time — seconds; sim passes: seconds since local midnight (Yt) — composite: accumulated frame dt (_n)
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

#include <common>
uniform float time;
varying vec4 color;
varying float b;
