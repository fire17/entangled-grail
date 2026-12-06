// lib/cartesianToPolar.glsl — from bundle L1051 literal 0
// role: NB names are swapped vs. meaning: polar (y,z angles) → unit cartesian
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

vec3 cartesianToPolar (vec3 p)
{
vec3 p2;
p2.x = cos(p.z);
p2.y = sin(p.z);
p2.z = sin(p.y) * p2.x;
p2.x = cos(p.y) * p2.x;
return p2;
}