// rd/header.glsl — from bundle L916 literal 0
// role: prefix prepended to every ping-pong pass shader
// uniforms:
//   int iteration — ping-pong pass counter (0 = seed)
//   sampler2D prevTex — previous ping-pong state
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

uniform int iteration;
uniform sampler2D prevTex;

