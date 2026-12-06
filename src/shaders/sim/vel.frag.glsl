// sim/vel.frag.glsl — from bundle L1976 literal 0
// role: vel = (vel + acc) * 0.9
// uniforms:
//   int resetQuadrantIndex — declared, unused
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

uniform int resetQuadrantIndex;
void main () {
vec2 uv = gl_FragCoord.xy / resolution.xy;
vec4 pos = texture2D(texturePosition, uv);
vec4 acc = texture2D(textureAcc, uv);
vec4 vel = texture2D(textureVel, uv);
float nPoints = resolution.x * resolution.y;
float i = (gl_FragCoord.y * resolution.x) + gl_FragCoord.x;
vel.xyz += acc.xyz;
vel.xyz *= .9;
gl_FragColor = vec4(vel.xyz, acc.w);
}