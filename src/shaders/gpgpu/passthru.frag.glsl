// gpgpu/passthru.frag.glsl — from bundle L46 literal 0
// role: GPUComputationRenderer pass-through (copies initial texture into both ping-pong targets)
// uniforms:
//   sampler2D passThruTexture — texture to copy
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--
uniform sampler2D passThruTexture;

void main() {

 vec2 uv = gl_FragCoord.xy / resolution.xy;

  gl_FragColor = texture2D( passThruTexture, uv );

}
