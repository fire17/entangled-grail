// sim/polarPos.frag.glsl — from bundle L1874 literal 0
// role: main sim, polar random-walk: frame 0 = hash-seeded angles (motion type 1 reads these)
// placeholders (filled by src/shaders/index.js): ${PI} ${HASH12} ${CNOISE}
// uniforms:
//   int frame — sim frame counter (ot), or tracer-sim step (A) in rdpoly passes
//   float time — seconds; sim passes: seconds since local midnight (Yt) — composite: accumulated frame dt (_n)
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

uniform int frame;
uniform float time;
${PI}
${HASH12}
${CNOISE}
void main () 
{
float nPoints = resolution.x * resolution.y;
float i = (gl_FragCoord.y * resolution.x) + gl_FragCoord.x;
vec2 uv = gl_FragCoord.xy / resolution.xy;
vec4 prevPos = texture2D(texturePolarPos, uv);
vec4 pVel = texture2D(texturePolarVel, uv);
vec3 pos;
if (frame == 0)
{
pos.y = hash12(uv * 100.0) * PI * 2.0;
pos.z = hash12(uv * 400.0) * PI * 2.0;
}
else
{
pos = prevPos.xyz+ pVel.xyz;
}
gl_FragColor = vec4(pos.xyz, 1.0);
}