// rd/screen.frag.glsl — from bundle L901 literal 0
// role: ping-pong pass debug blit to screen (renderDebug, only with ?rddebug=1)
// uniforms:
//   vec2 screenSize — canvas size
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

uniform vec2 screenSize;
void main ()
{
vec2 uv = gl_FragCoord.xy / resolution;
gl_FragColor = vec4(texture2D(prevTex, uv).xyz, 1.0);
}
