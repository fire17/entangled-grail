// rdpoly/position.frag.glsl — from bundle L1122 literal 0
// role: RD-polyline tracer sim: polar → xyz on r=200 sphere, w = RD "B" at that spot
// placeholders (filled by src/shaders/index.js): ${PI} ${CNOISE} ${POLAR_TO_CARTESIAN} ${CARTESIAN_TO_POLAR} ${UV_FROM_POLAR}
// uniforms:
//   float time — seconds; sim passes: seconds since local midnight (Yt) — composite: accumulated frame dt (_n)
//   int frame — sim frame counter (ot), or tracer-sim step (A) in rdpoly passes
//   float scale — canvas scale (2 when DPR<=1)
//   sampler2D rdTex — reaction-diffusion state (r=A, g=B), 400x400
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

uniform float time;
uniform int frame;
uniform float scale;
uniform sampler2D rdTex;
${PI}
${CNOISE}
${POLAR_TO_CARTESIAN}
${CARTESIAN_TO_POLAR}
${UV_FROM_POLAR}
void main () 
{
vec2 uv = gl_FragCoord.xy / resolution.xy;
vec4 polPos = texture2D(texturePolarPos, uv);
float yRot = polPos.y;
float zRot = polPos.z;
vec2 uv2 = uvFromPolar(polPos.xyz);
float b = texture2D(rdTex, uv2).g;
vec4 pos;
float radius = 200.0;
pos.x = cos(zRot) * radius;
pos.y = sin(zRot) * radius;
pos.z = sin(yRot) * pos.x;
pos.x = cos(yRot) * pos.x;
pos.w = b;
gl_FragColor = pos;
}