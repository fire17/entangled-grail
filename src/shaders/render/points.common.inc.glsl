// render/points.common.inc.glsl — from bundle L2041 literal 1
// role: inserted after #include <common> in THREE.ShaderLib.points.fragmentShader
// placeholders (filled by src/shaders/index.js): ${CNOISE} ${HASH12}
// uniforms:
//   float time — seconds; sim passes: seconds since local midnight (Yt) — composite: accumulated frame dt (_n)
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

#include <common>
uniform float time;
varying vec4 vPosition;
varying vec4 mvPosition;
varying vec4 color;
varying float type;
varying float indexRat;
varying float lengthRad;
varying float circRad;
varying float vI;
varying vec3 vPos;
varying vec3 vAcc;
varying vec3 vVel;
varying vec4 vPosTarget;
varying float pointVisibilityRat;
${CNOISE}
${HASH12}
