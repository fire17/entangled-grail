// render/points.vert.glsl — from bundle L2041 literal 0
// role: particle point sprites: size/alpha lottery per index
// placeholders (filled by src/shaders/index.js): ${CNOISE} ${FBM} ${HASH12} ${UV_FROM_INDEX} ${TEXTURE2D_AT_INDEX} ${NX} ${NY}
// uniforms:
//   float time — seconds; sim passes: seconds since local midnight (Yt) — composite: accumulated frame dt (_n)
//   sampler2D posTargetTex — texturePositionTarget
//   sampler2D posTex — texturePosition2 (render-space positions)
//   sampler2D accTex — textureAcc
//   sampler2D velTex — textureVel
//   sampler2D colorTex — textureColor
//   float scale — canvas scale (2 when DPR<=1)
//   float pixR — devicePixelRatio
//   vec3 offset — window-position follow offset (Pn - screen origin)
//   float alpha — global fade-in (gt): .25 during preload → 1
//   float sphereRadius — orb radius px = clamp(w * lerp(.3→.1, w 400→3000), 100, 500)
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

uniform float time;
attribute int indexAttr;
uniform sampler2D posTargetTex;
uniform sampler2D posTex;
uniform sampler2D accTex;
uniform sampler2D velTex;
uniform sampler2D colorTex;
uniform float scale;
uniform float pixR;
uniform vec3 offset;
uniform float alpha;
uniform float sphereRadius;
varying vec4 vPosition;
varying vec4 mvPosition;
varying vec4 color;
varying float vI;
varying vec4 vPosTarget;
varying vec3 vPos;
varying vec3 vAcc;
varying vec3 vVel;
varying float pointVisibilityRat;
${CNOISE}
${FBM}
${HASH12}
${UV_FROM_INDEX}
${TEXTURE2D_AT_INDEX}
void main() {
int i = gl_VertexID;
vI = float(i);
float nX = ${NX};
float nY = ${NY};
vec2 uv = uvFromIndex(i, ivec2(int(nX), int(nY)));
vPosTarget = texture2D(posTex, uv);
vPos = texture2D(posTex, uv).xyz;
vAcc = texture2D(accTex, uv).xyz;
vVel = texture2D(velTex, uv).xyz;
color = texture2D(colorTex, uv);
float type = color.z;
vec4 pos;
pos.xyz = vPos;
pos.w = 1.0;
mvPosition = modelViewMatrix * pos;
gl_Position = projectionMatrix * mvPosition;
gl_PointSize = clamp(length(vVel) * .2, 2.0, 6.0);
gl_PointSize = 3.1;
float vis = color.a;
pointVisibilityRat = vis;
gl_PointSize = .2 + pow(hash12(vec2(vI, vI)), 4.0) * 2.0;
float h = hash12(vec2(vI + 132.3, uv.x + uv.y));
if (h > .997)
{
gl_PointSize *= 1.5;
color.a = .5;
float h2 = hash12(vec2(uv.x, uv.y + vI));
if (h2 > 0.999) gl_PointSize *= 2.0;
}
else
{
color.a = .1;
}
color.b = (1.0 + sin(vI)) / 2.0;
color.a *= 1.4 * vis * alpha;
gl_PointSize *= 1.1 * vis;
gl_PointSize *= 1.0 + pow(gl_PointSize * .1, 2.0);
gl_PointSize *= sphereRadius * 0.005;
gl_PointSize *= .5 * scale * pixR;
color.a *= h < alpha ? 1.0 : 0.0;
}