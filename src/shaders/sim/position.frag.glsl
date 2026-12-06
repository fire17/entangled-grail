// sim/position.frag.glsl — from bundle L1932 literal 0
// role: integrate: pos += vel (snap to target for frame<2 / preview)
// placeholders (filled by src/shaders/index.js): ${PI} ${CNOISE}
// uniforms:
//   float time — seconds; sim passes: seconds since local midnight (Yt) — composite: accumulated frame dt (_n)
//   int frame — sim frame counter (ot), or tracer-sim step (A) in rdpoly passes
//   int resetQuadrantIndex — declared, unused
//   vec2 canvasSize — canvas size in canvas units
//   float scale — canvas scale (2 when DPR<=1)
//   vec3 offset — window-position follow offset (Pn - screen origin)
//   int isPreLoading — 1 while the RD/polyline preload runs (orbit "movers" intro)
//   int isPreview — 1 under fxhash preview or HeadlessChrome
//   int preLoadingStoppedAtFrame — frame at which preload ended (declared, unused)
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

uniform float time;
uniform int frame;
uniform int resetQuadrantIndex;
uniform vec2 canvasSize;
uniform float scale;
uniform vec3 offset;
uniform int isPreLoading;
uniform int isPreview;
uniform int preLoadingStoppedAtFrame;
${PI}
${CNOISE}
void main () 
{
vec2 uv = gl_FragCoord.xy / resolution.xy;
vec3 pos = texture2D(texturePosition, uv).xyz;
vec3 posTarget = texture2D(texturePositionTarget, uv).xyz;
vec4 vel = texture2D(textureVel, uv);
float nPoints = resolution.x * resolution.y;
float i = (gl_FragCoord.y * resolution.x) + gl_FragCoord.x;
if (isPreview == 1 || (isPreview == 0 && frame < 2))
{
pos = posTarget;
}
else
{
pos += vel.xyz;
}
gl_FragColor = vec4(pos.xyz, vel.w);
}