// render/points.fog.inc.glsl — from bundle L2041 literal 2
// role: inserted before #include <fog_fragment>: round sprite, outputs the packed colour
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

gl_FragColor = color;
float a = 1.0 - pow(length(gl_PointCoord - vec2(.5, .5)) / .5, 100.0);
if (a <= 0.0 || color.a <= .0) discard;
#include <fog_fragment>
