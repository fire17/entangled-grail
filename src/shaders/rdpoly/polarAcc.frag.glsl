// rdpoly/polarAcc.frag.glsl — from bundle L1112 literal 0
// role: RD-polyline tracer sim: acceleration = gradient ascent on RD "B" over the sphere
// placeholders (filled by src/shaders/index.js): ${PI} ${HASH12} ${POLAR_TO_CARTESIAN} ${CARTESIAN_TO_POLAR} ${UV_FROM_POLAR}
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
${POLAR_TO_CARTESIAN}
${CARTESIAN_TO_POLAR}
${UV_FROM_POLAR}
float raVal (vec2 uv)
{
return 1.0 - pow(1.0 - clamp(texture2D(rdTex, uv).g + .3, 0.0, 1.0), 1.0);
}
void main () 
{
float nPoints = resolution.x * resolution.y;
float i = (gl_FragCoord.y * resolution.x) + gl_FragCoord.x;
vec2 uv = gl_FragCoord.xy / resolution.xy;
vec4 pPos = texture2D(texturePolarPos, uv);
vec3 acc;
vec2 uv2 = uvFromPolar(pPos.xyz);
float rdTexSize = 400.0;
float o = 1.0/rdTexSize;
float t0 = raVal(uv2 + vec2(-1., -1.) * o);
float t1 = raVal(uv2 + vec2( 0., -1.) * o);
float t2 = raVal(uv2 + vec2( 1., -1.) * o);
float m0 = raVal(uv2 + vec2(-1., 0.) * o);
float m1 = raVal(uv2 + vec2( 0., 0.) * o);
float m2 = raVal(uv2 + vec2( 1., 0.) * o);
float b0 = raVal(uv2 + vec2(-1., 1.) * o);
float b1 = raVal(uv2 + vec2( 0., 1.) * o);
float b2 = raVal(vec2( 1., 1.) * o);
vec2 dir = vec2(0.0);
dir += clamp(t0 - m1, 0., 1.) * vec2(-1., -1.);
dir += clamp(t1 - m1, 0., 1.) * vec2( 0., -1.);
dir += clamp(t2 - m1, 0., 1.) * vec2( 1., -1.);
dir += clamp(m0 - m1, 0., 1.) * vec2(-1., 0.);
dir += clamp(m2 - m1, 0., 1.) * vec2( 1., 0.);
dir += clamp(b0 - m1, 0., 1.) * vec2(-1., 1.);
dir += clamp(b1 - m1, 0., 1.) * vec2( 0., 1.);
dir += clamp(b2 - m1, 0., 1.) * vec2( 1., 1.);
acc.y = dir.x;
acc.z = dir.y;
acc *= .1;
acc += vec3(0.0, sin(float(frame) * .001), sin(float(frame) * .002)) * 0.01 * pow(1.0 - m1, 10.0);
gl_FragColor = vec4(acc.xyz, 1.0);
}