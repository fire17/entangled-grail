// sim/color.frag.glsl — from bundle L1928 literal 0
// role: unpacks target.w into colour slot (r/g), type (b) and visibility (a)
// uniforms:
//   float mergeTransition — eased 0..1, 1 when the two orb centres are < .7*radius apart
//   int isSameOwner — 1 when both paired windows share an owner wallet (merge mode)
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

uniform float mergeTransition;
uniform int isSameOwner;
void main ()
{
vec2 uv = gl_FragCoord.xy / resolution.xy;
vec4 posTarget = texture2D(texturePositionTarget, uv);
float type = floor(posTarget.w / 100.0);
int iType = int(type);
posTarget.w -= type * 100.0;
int colInd = int(floor((posTarget.w) / 10.0));
posTarget.w -= float(colInd) * 10.0;
float vis = posTarget.w; 
vec4 c = vec4(1.0, 0.0, 0.0, 0.0);
if (colInd == 1) c = vec4(0.0, 1.0, 0.0, 0.0);
if (isSameOwner == 1)
{
vec4 c2 = vec4(0.0, 1.0, 0.0, 0.0);
if (iType >= 2) c2 = vec4(1.0, 0.0, 0.0, 0.0);
c = mix(c, c2, mergeTransition);
}
c.z = type;
c.w = vis;
gl_FragColor = c;
}