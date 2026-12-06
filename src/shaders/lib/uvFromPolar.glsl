// lib/uvFromPolar.glsl — from bundle L617 literal 0
// role: polar (y=azimuth, z=elevation) → reaction-diffusion texture uv; UV_SCALE/CLAMP_VAL set by rd.mapHalfSphere/rd.mapRepeat
// placeholders (filled by src/shaders/index.js): ${UV_SCALE} ${CLAMP_VAL}
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

vec2 uvFromPolar (vec3 p)
{
${UV_SCALE}
${CLAMP_VAL}
vec3 p2 = cartesianToPolar(p);
vec3 p3 = polarToCartesian(p2);
return vec2(clamp(p3.y / (PI * uvScale.x), clampVal.x, clampVal.y), (p3.z - PI*.5) / (PI * uvScale.y));
}
