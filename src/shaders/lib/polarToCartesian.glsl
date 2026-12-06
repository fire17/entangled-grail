// lib/polarToCartesian.glsl — from bundle L1052 literal 0
// role: NB names are swapped vs. meaning: cartesian → polar (0, azimuth, elevation)
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

vec3 polarToCartesian (vec3 p)
{
float y = atan(p.z, p.x);
float z = atan(p.y, sqrt(pow(p.x, 2.0) + pow(p.z, 2.0)));
return vec3(0.0, y, z);
}