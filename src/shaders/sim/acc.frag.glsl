// sim/acc.frag.glsl — from bundle L1958 literal 0
// role: spring to target *0.01 + velocity-gated curl kick + unpaired-window repulsion + same-owner merge turbulence
// placeholders (filled by src/shaders/index.js): ${PI} ${CNOISE} ${FBM} ${HASH12}
// uniforms:
//   float maxAcc — declared, unused
//   float time — seconds; sim passes: seconds since local midnight (Yt) — composite: accumulated frame dt (_n)
//   int frame — sim frame counter (ot), or tracer-sim step (A) in rdpoly passes
//   int resetQuadrantIndex — declared, unused
//   int isPreLoading — 1 while the RD/polyline preload runs (orbit "movers" intro)
//   int isPreview — 1 under fxhash preview or HeadlessChrome
//   int isSameOwner — 1 when both paired windows share an owner wallet (merge mode)
//   vec4 unpairedShapes[10] — up to 10 other-iteration windows: (cx, cy, radius, 0)
//   int numUnpaired — count of valid unpairedShapes
//   float mergeTransition — eased 0..1, 1 when the two orb centres are < .7*radius apart
//   float sphereRadius — orb radius px = clamp(w * lerp(.3→.1, w 400→3000), 100, 500)
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

${PI}
${CNOISE}
${FBM}
${HASH12}
uniform float maxAcc;
uniform float time;
uniform int frame;
uniform int resetQuadrantIndex;
uniform int isPreLoading;
uniform int isPreview;
uniform int isSameOwner;
uniform vec4 unpairedShapes[10];
uniform int numUnpaired;
uniform float mergeTransition;
uniform float sphereRadius;
void main () 
{
vec2 uv = gl_FragCoord.xy / resolution.xy;
vec3 pos = texture2D(texturePosition, uv).xyz;
vec4 vel = texture2D(textureVel, uv);
vec4 targetPos = texture2D(texturePositionTarget, uv);
float nPoints = resolution.x * resolution.y;
float i = (gl_FragCoord.y * resolution.x) + gl_FragCoord.x;
float type = floor(targetPos.w / 100.0);
int iType = int(type);
targetPos.w -= type * 100.0;
int colInd = int(floor((targetPos.w) / 10.0));
vec3 acc;
if (frame < 2)
{
acc = vec3(0);
}
else
{
acc = (targetPos.xyz - pos) * .01;
vec3 n = vec3(0.0); 
n.x = cnoise(vec3(pos * 0.004) + vec3(time * .1, 0.0, 0.0)) * 3.0;
n.y = cnoise(vec3(pos * 0.0054) + vec3(time * .1, 0.0, 0.0)) * 3.0;
float velStrength = length(vel.xyz);
acc.xyz += n * pow(clamp(velStrength * 0.05, 0.0, 1.0), 3.0);
if (isPreLoading != 1)
{
float r = hash12(uv * 123.4) * PI * 2.0;
for (int i = 0; i < numUnpaired; i++)
{
vec4 s = unpairedShapes[i];
vec3 c = vec3(s.x, s.y, 0.0);
float rad = s.z * 1.6;
vec3 rep = vec3(cos(r), sin(r), 0.0);
vec3 dir = vec3(pos.xy, 0.0) - c;
float t = 1.0 - clamp(length(dir) / rad, 0.0, 1.0);
float t2 = 1.0 - clamp(length(dir) / (rad * 1.8), 0.0, 1.0);
if (t2 <= 0.0) continue;
acc.xyz += rep * pow(t, 2.0) * 10.0;
acc.xyz += n * t2 * 1.3;
}
if (iType == 1 && colInd < 1 && isSameOwner == 1)
{
pos /= sphereRadius;
pos *= 400.0;
n.x = cnoise(vec3(pos * 0.0012) + vec3(time * .1, 0.0, 0.0)) * 3.0;
n.y = cnoise(vec3(pos * 0.0014) + vec3(time * .1, 0.0, 0.0)) * 3.0;
n.z = cnoise(vec3(pos * 0.001) + vec3(time * .1, 0.0, 0.0)) * 3.0;
float t = 1.0;
t *= float(colInd+1) * .5;
t *= mergeTransition;
vec3 rep = vec3(cos(r * n.x), sin(r * n.y), sin(r * n.z));
float n2 = cnoise(vec3(pos * 0.001) + vec3(time * .01, 0.0, 0.0));
acc.xyz += rep * pow(n.z, 3.0) * n2 * 5.0 * t;
acc.xyz += n * 2.0 * t;
}
}
}
gl_FragColor = vec4(acc.xyz, targetPos.w);
}