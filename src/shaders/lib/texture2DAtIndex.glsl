// lib/texture2DAtIndex.glsl — from bundle L153 literal 0
// role: fetch texel by linear index
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

vec4 texture2DAtIndex (sampler2D tex, int i, ivec2 s)
{
vec2 uv = uvFromIndex(i, s);
return texture2D(tex, uv);
}
