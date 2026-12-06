// rdpoly/debugPoints.fog.inc.glsl — from bundle L1169 literal 2
// role: inserted before #include <fog_fragment> in THREE.ShaderLib.points.fragmentShader
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

gl_FragColor = vec4(.1, b, b, 1.0);
float a = 1.0 - pow(length(gl_PointCoord - vec2(.5, .5)) / .5, 100.0);
if (a <= 0.0) discard;
#include <fog_fragment>
