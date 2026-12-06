// lib/uvFromIndex.glsl — from bundle L152 literal 0
// role: linear particle index → texel uv for an ivec2-sized texture
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

vec2 uvFromIndex (int i, ivec2 s)
{
float y = floor(float(i) / float(s.x));
float x = float(i) - (y * float(s.x));
vec2 uv = vec2(x, y) / vec2(s);
return uv;
}
