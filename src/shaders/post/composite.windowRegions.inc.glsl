// post/composite.windowRegions.inc.glsl — from bundle L2105 literal 0
// role: only when windowing disabled (?disableWindowing=1): per-window palette regions
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

int i = topWindow == 0 ? 1 : 0;
vec4 r = instanceShape[i] * pixR;
vec4 colors[] = colors0;
if (i == 1) colors = colors1;
if (fc.x >= r.x && 
fc.y <= (height * pixR) - r.y && 
fc.x <= (r.x + r.z) && 
fc.y >= (height * pixR) - (r.y + r.w))
{
bg = colors[0].rgb;
c1 = colors[1].rgb;
c2 = colors[2].rgb;
}
i = topWindow == 0 ? 0 : 1;
r = instanceShape[i] * pixR;
colors = colors0;
if (i == 1) colors = colors1;
if (fc.x >= r.x && 
fc.y <= (height * pixR) - r.y && 
fc.x <= (r.x + r.z) && 
fc.y >= (height * pixR) - (r.y + r.w))
{
bg = colors[0].rgb;
c1 = colors[1].rgb;
c2 = colors[2].rgb;
}
