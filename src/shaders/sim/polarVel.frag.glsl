// sim/polarVel.frag.glsl — from bundle L1870 literal 0
// role: main sim, polar random-walk: vel = (vel+acc)*0.9 (stays 0)
// placeholders (filled by src/shaders/index.js): ${PI} ${HASH12}
// uniforms:
//   int frame — sim frame counter (ot), or tracer-sim step (A) in rdpoly passes
//   float time — seconds; sim passes: seconds since local midnight (Yt) — composite: accumulated frame dt (_n)
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

uniform int frame;
uniform float time;
${PI}
${HASH12}
void main () 
{
float nPoints = resolution.x * resolution.y;
float i = (gl_FragCoord.y * resolution.x) + gl_FragCoord.x;
vec2 uv = gl_FragCoord.xy / resolution.xy;
vec4 pVel = texture2D(texturePolarVel, uv);
vec4 pAcc = texture2D(texturePolarAcc, uv);
vec3 vel = vec3(0.0);
if (frame > 0)
{
vel = pVel.xyz + pAcc.xyz; 
}
vel *= .9;
gl_FragColor = vec4(vel.xyz, 1.0);
}