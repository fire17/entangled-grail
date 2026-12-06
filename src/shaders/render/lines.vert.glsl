// render/lines.vert.glsl — from bundle L2067 literal 0
// role: the thin straight-line web: segment between particle i2 and i2+5 if close enough
// placeholders (filled by src/shaders/index.js): ${NX} ${NY}
// uniforms:
//   sampler2D posTex — texturePosition2 (render-space positions)
//   sampler2D velTex — textureVel
//   sampler2D colorTex — textureColor
//   float sphereRadius — orb radius px = clamp(w * lerp(.3→.1, w 400→3000), 100, 500)
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

varying float vIndex;
varying float vDistance;
varying vec4 vColor;
const float nX = ${NX};
const float nY = ${NY};
const float n = nX * nY;
uniform sampler2D posTex;
uniform sampler2D velTex;
uniform sampler2D colorTex;
uniform float sphereRadius;
vec2 uvFromIndex (int i)
{
float y = floor((float(i) / nX) + 0.0001);
float x = float(i) - (y * nX);
vec2 uv = vec2(x, y) / vec2(nX, nY);
return uv;
}
vec3 posFromIndex (int i)
{
vec2 uv = uvFromIndex(i);
vec3 pos = texture2D(posTex, uv).xyz;
return pos;
}
void main ()
{
int i = gl_VertexID;
int index;
int stride = 1;
int i2 = i * stride;
i2 += int(floor(float(i)/100.0) * 10000.0);
vec2 pUv = uvFromIndex(i2-stride);
vec3 pPos = texture2D(posTex, pUv).xyz;
vec3 pVel = texture2D(velTex, pUv).xyz;
vec3 nPos = pPos + (pVel*1.0);
float type = texture2D(colorTex, uvFromIndex(index)).z;
vec3 pos;
float d;
int off = 30;
off = int(2.0 + (1.0 + sin(float(i) * 0.001) / 2.0) * 8.0);
off = 5;
if ((i+1) % 2 == 0)
{
index = i2+off;
nPos = posFromIndex(index);
type = texture2D(colorTex, uvFromIndex(index)).z;
float maxLength = sphereRadius *.5;
if (type >= 2.0) maxLength = 0.0;
pos = nPos;
d = abs(distance(pPos, pos));
if (d > maxLength)
{
pos = pPos;
index = i2-stride;
}
}
else
{
index = i2;
pos = posFromIndex(index);
d = abs(distance(pos, posFromIndex(i2+off)));
}
vDistance = d;
vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
gl_Position = projectionMatrix * mvPosition;
vIndex = float(index);
vec4 c = texture2D(colorTex, uvFromIndex(index));
vColor = vec4(c.rg, 0.0, c.a - (.2 * type));
vColor.a *= clamp(sphereRadius / 200.0, .1, 1.0);
}
