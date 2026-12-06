// rdpoly/polarPos.frag.glsl — from bundle L1118 literal 0
// role: RD-polyline tracer sim: polar position integrate (hash-seeded at frame 0)
// placeholders (filled by src/shaders/index.js): ${PI} ${HASH12}
// uniforms:
//   int frame — sim frame counter (ot), or tracer-sim step (A) in rdpoly passes
//   float time — seconds; sim passes: seconds since local midnight (Yt) — composite: accumulated frame dt (_n)
//   sampler2D rdTex — reaction-diffusion state (r=A, g=B), 400x400
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

uniform int frame;
uniform float time;
uniform sampler2D rdTex;
${PI}
${HASH12}
void main () 
{
float nPoints = resolution.x * resolution.y;
float i = (gl_FragCoord.y * resolution.x) + gl_FragCoord.x;
vec2 uv = gl_FragCoord.xy / resolution.xy;
vec4 pPos = texture2D(texturePolarPos, uv);
vec4 pVel = texture2D(texturePolarVel, uv);
vec3 pos;
if (frame == 0)
{
pos.y = hash12(uv * 300.0) * PI * 2.0;
pos.z = PI * .5 + hash12(uv * 400.0) * PI * 2.0;
}
else
{
pos = pPos.xyz + pVel.xyz;
}
gl_FragColor = vec4(pos.xyz, 1.0);
}