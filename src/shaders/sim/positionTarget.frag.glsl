// sim/positionTarget.frag.glsl — from bundle L1878 literal 0
// role: THE heart: per-particle target position (orb shell, outer layer, core twin, bridge, line-web walkers). Output xyz=target, w = vis + 10*colorIndex + 100*type
// placeholders (filled by src/shaders/index.js): ${MOTION_UNIFORMS} ${PI} ${CNOISE} ${FBM} ${HASH12} ${ROTATION_MATRIX} ${UV_FROM_POLAR} ${UV_FROM_INDEX} ${TEXTURE2D_AT_INDEX} ${MOTION_TYPE_0} ${MOTION_TYPE_1} ${BEHAVIOUR_EXPR_0} ${OUTER_PROB_0} ${OUTER_NOISE_OFFSET_0} ${OUTER_NOISE_SCALE_0} ${OUTER_OFFSET_0} ${CONTOUR_VISIBILITY_0} ${CONTOUR_RADIUS_0} ${BABY_TWIN_TYPE} ${BEHAVIOUR_EXPR_1} ${OUTER_PROB_1} ${OUTER_NOISE_OFFSET_1} ${OUTER_NOISE_SCALE_1} ${OUTER_OFFSET_1} ${CONTOUR_VISIBILITY_1} ${CONTOUR_RADIUS_1} ${CURL_NOISE_OFFSET_A} ${CURL_NOISE_OFFSET_B} ${BUMP_MAP_SIZE} ${DEFORM_NOISE_OFFSET} ${DEFORM_NOISE_SCALE} ${DEFORM_CORE_STRENGTH} ${DEFORM_MAIN_STRENGTH} ${MAIN_IS_ICOSA} ${ROTATION_SPEED_Y} ${ROTATION_SPEED_Z} ${FLIP_ROTATION} ${ROTATE_CORE_Z} ${BABY_TWIN_SCALE} ${CONNECTION_HALF_SCALE} ${SAME_OWNER_SUBTRACT} ${ROTATION_SPEED_DIAGRAM}
// uniforms:
//   float time — seconds; sim passes: seconds since local midnight (Yt) — composite: accumulated frame dt (_n)
//   float rotationTime — synced rotation clock from localStorage (declared, unused in GLSL)
//   int frame — sim frame counter (ot), or tracer-sim step (A) in rdpoly passes
//   vec4 instanceShape[2] — window rects [x,y,w,h] of instance 0 (ETH) and 1 (TEZOS), screen px
//   float instanceVis[2] — eased visibility 0..1 of the two instances
//   vec4 unpairedShapes[10] — up to 10 other-iteration windows: (cx, cy, radius, 0)
//   int numUnpaired — count of valid unpairedShapes
//   int numRdPolyVerts — vertex count of the RD-traced closed polyline (motion type 2 path)
//   int isPreLoading — 1 while the RD/polyline preload runs (orbit "movers" intro)
//   int isPreview — 1 under fxhash preview or HeadlessChrome
//   int isSameOwner — 1 when both paired windows share an owner wallet (merge mode)
//   float sphereRadius — orb radius px = clamp(w * lerp(.3→.1, w 400→3000), 100, 500)
//   int instanceIndex — 0 = ETHEREUM window, 1 = TEZOS window
//   float mergeTransition — eased 0..1, 1 when the two orb centres are < .7*radius apart
//   float diagramVisibility — eased 0..1, 1 when same owner and both loaded
//   sampler2D rdPolyTex — RD polyline vertices (xyz), square float texture
//   sampler2D rdTex — reaction-diffusion state (r=A, g=B), 400x400
//   sampler2D diagramTex — line-web geometry: per line a header (nVerts, length*weight, colourIndex) then vertices
//   sampler2D diagramIndexBinsTex — length-weighted line index lottery (r = line index)
//   ivec2 rdPolyTexSize — size of rdPolyTex
//   ivec2 diagramIndexBinsTexSize — size of diagramIndexBinsTex
//   int diagramNumIndexBins — bins in diagramIndexBinsTex
//   int diagramNumLines — lines in diagramTex
//   int diagramMaxVerts — max verts per line (+1 header column)
//   float diagramTotalLength — sum of weighted line lengths (controls walker density)
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

uniform float time;
uniform float rotationTime;
uniform int frame;
uniform vec4 instanceShape[2];
uniform float instanceVis[2];
uniform vec4 unpairedShapes[10];
uniform int numUnpaired;
uniform int numRdPolyVerts;
uniform int isPreLoading;
uniform int isPreview;
uniform int isSameOwner;
uniform float sphereRadius;
uniform int instanceIndex;
uniform float mergeTransition;
uniform float diagramVisibility;
uniform sampler2D rdPolyTex;
uniform sampler2D rdTex;
uniform sampler2D diagramTex;
uniform sampler2D diagramIndexBinsTex;
uniform ivec2 rdPolyTexSize;
uniform ivec2 diagramIndexBinsTexSize;
uniform int diagramNumIndexBins;
uniform int diagramNumLines;
uniform int diagramMaxVerts;
uniform float diagramTotalLength;
${MOTION_UNIFORMS}
${PI}
${CNOISE}
${FBM}
${HASH12}
${ROTATION_MATRIX}

vec3 polarToCartesian (vec3 p)
{
float y = atan(p.z, p.x);
float z = atan(p.y, sqrt(pow(p.x, 2.0) + pow(p.z, 2.0)));
return vec3(0.0, y, z);
}

vec3 cartesianToPolar (vec3 p)
{
vec3 p2;
p2.x = cos(p.z);
p2.y = sin(p.z);
p2.z = sin(p.y) * p2.x;
p2.x = cos(p.y) * p2.x;
return p2;
}
${UV_FROM_POLAR}

float map(float value, float min1, float max1, float min2, float max2) {
return min2 + (value - min1) * (max2 - min2) / (max1 - min1);
}

${UV_FROM_INDEX}
${TEXTURE2D_AT_INDEX}
vec2 rotate(vec2 v, float a)
{
float s = sin(a);
float c = cos(a);
mat2 m = mat2(c, s, -s, c);
return m * v;
}
float sdBox( vec3 p, vec3 b )
{
return length(max(abs(p)-b,0.0));
}
float sdOctahedron( vec3 p, float s )
{
p = abs(p);
float m = p.x+p.y+p.z-s;
vec3 q;
if( 3.0*p.x < m ) q = p.xyz;
else if( 3.0*p.y < m ) q = p.yzx;
else if( 3.0*p.z < m ) q = p.zxy;
else return m*0.57735027;
float k = clamp(0.5*(q.z-q.y+s),0.0,s); 
return length(vec3(q.x,q.y-s+k,q.z-k)); 
}
#define sabs(p) sqrt((p)*(p)+2e-3)
#define smin(a,b) (a+b-sabs(a-b))*.5
#define smax(a,b) (a+b+sabs(a-b))*.5
float sdIcosa(vec3 p,float r)
{
float G=sqrt(5.)*.5+.5;
vec3 n=normalize(vec3(G,1./G,0));
float d=0.;
p=sabs(p);
d=smax(d,dot(p,n));
d=smax(d,dot(p,n.yzx));
d=smax(d,dot(p,n.zxy));
d=smax(d,dot(p,normalize(vec3(1))));
return d-r;
}
void main ()
{
vec4 pos;
vec2 uv = gl_FragCoord.xy / resolution.xy;
vec4 acc = texture2D(textureAcc, uv);
float nPoints = resolution.x * resolution.y;
float i = (gl_FragCoord.y * resolution.x) + gl_FragCoord.x;
float iRat = (i / nPoints);
float t = iRat + sin(i) + cos(i * 0.5);
int index = 0;
if (iRat > .5) index = 1;
bool isBabyTwin = sin(iRat * PI * 4.0)  > 0.0;
float oThresh = (1.0 + sin(i)) / 2.0;
int mType0 = ${MOTION_TYPE_0};
int mType1 = ${MOTION_TYPE_1};
int behaviourType = isBabyTwin ? mType0 : mType1;
behaviourType = ${BEHAVIOUR_EXPR_0};
float outerProb = ${OUTER_PROB_0};
float radius = sphereRadius;
float outerNoiseOffset = ${OUTER_NOISE_OFFSET_0};
float outerNoiseScale = ${OUTER_NOISE_SCALE_0};
float outerOffset = ${OUTER_OFFSET_0};
float contourVisibility = ${CONTOUR_VISIBILITY_0};
float contourRadius = ${CONTOUR_RADIUS_0};
int babyTwinType = ${BABY_TWIN_TYPE};
if (index == 1)
{
behaviourType = ${BEHAVIOUR_EXPR_1};
outerProb = ${OUTER_PROB_1};
outerNoiseOffset = ${OUTER_NOISE_OFFSET_1};
outerNoiseScale = ${OUTER_NOISE_SCALE_1};
outerOffset = ${OUTER_OFFSET_1};
contourVisibility = ${CONTOUR_VISIBILITY_1};
contourRadius = ${CONTOUR_RADIUS_1};
}
vec4 w = instanceShape[0];
vec4 w2 = instanceShape[1];
vec2 _c0 = vec2(w.x + w.z *.5, w.y + w.w * .5);
vec2 _c1 = vec2(w2.x + w2.z * .5, w2.y + w2.w * .5);
vec2 _c0copy = _c0;
_c0 = mix(_c0, _c1,  mergeTransition * .5);
_c1 = mix(_c1, _c0copy, mergeTransition * .5);
int index2 = index == 0 ? 1 : 0;
w = instanceShape[index];
w2 = instanceShape[index2];
vec2 c0 = index == 0 ? _c0 : _c1;
vec2 c1 = index2 == 0 ? _c0 : _c1;
float distance = length(c0 - c1);
if (w.z <= 0.0 || w2.z <= 0.0) distance = 1000000.0;
float distanceRat = clamp(distance / (radius * 5.0), 0.0, 1.0);
float mergeRat = clamp((distance - sphereRadius) / (sphereRadius * 1.0), 0.0, 1.0);
float mergeRat2 = clamp((distance - sphereRadius * 2.0) / (sphereRadius * 2.0), 0.0, 1.0);
if(!isBabyTwin)
{
float mrat = clamp((distance - (sphereRadius * .3)) / (sphereRadius * .3), 0.0, 1.0);
float upscale = (pow(1.0 - mrat, 3.0));
float scale = .1;
if (isSameOwner == 1) scale *= 2.0;
radius *= 1.0 + (upscale * float(index) * .2);
outerNoiseOffset += upscale * .25;
}
outerOffset *= radius * .5;
outerNoiseOffset *= radius * 7.5;
bool isOuterLayer = (!isBabyTwin && oThresh < outerProb);
bool isConnection = isBabyTwin && sin(i * 0.1) > 0.0;
float nScale = noiseScale;
float nTime = time * speed;
float nZ = 0.0;
float off = 0.0;
float yRot;
float zRot;
if (!isOuterLayer && (behaviourType == 2 || behaviourType == 0) && (1.0 + sin(i * 1.33)) / 2.0 > (1.0 - contourVisibility))
{
behaviourType = 1;
radius *= contourRadius;
}
if (isPreview == 1 && isPreLoading == 1)
{
behaviourType = 1;
}
if (isPreLoading == 1 && isPreview == 0)
{
float numMovers = 100.0;
float moverOffset = (floor(iRat * numMovers) / numMovers);
moverOffset += hash12(vec2(i, 0.0)) * 0.002;
yRot = moverOffset * PI * 10.0 + sin((iRat - moverOffset * .3) * PI * 1.0);
zRot = (time * 3.1) + ((iRat - (moverOffset * .0)) * PI * 50.0) + moverOffset;
yRot += cnoise(vec3(iRat * 10.0, 0.0, 0.0)) * 10.0;
zRot += cnoise(vec3(iRat * 5.0, 0.0, 0.0)) * 10.0;
zRot += cnoise(vec3(zRot * curlSize1, yRot * curlSize1, time * .1)) * curlStrength1;
radius = 10.0 + moverOffset * 10.0;
radius += sin(iRat + (time * 6.0)) * 7.5;
outerOffset *= .1;
outerNoiseOffset *= .1;
}
else if (behaviourType == 0)
{
float i2 = i;
if (isOuterLayer) i2 -= 5.0;
float pInd = floor(i2 / 10000.0);
float rat = (i2 - pInd * 10000.0);
rat *= .003 * hash12(vec2(pInd, pInd));
yRot = nTime * (0.02 + (pInd * nIndexMultiplier1)) + rat;
zRot = nTime * (0.06 + (pInd * nIndexMultiplier1)) + rat;
if (extraSin == 1)
{
yRot = sin(yRot) * PI * nRevolutions1 + off;
zRot = cos(zRot) * PI * nRevolutions1 + off;
}
float b = hash12(uv * 123.4) * blur;
if ((((1.0 + sin(i2)) / 2.0) > blurRatio)) b *= 0.0;
float off = ${CURL_NOISE_OFFSET_A};
yRot = cnoise(vec3(yRot * nScale, off, pInd * nIndexMultiplier2 + b)) * PI * nRevolutions2;
zRot = cnoise(vec3(zRot * nScale, off, pInd * nIndexMultiplier2 + b)) * PI * nRevolutions2;
off = ${CURL_NOISE_OFFSET_B} + (float(index) * .5);
yRot += cnoise(vec3(yRot * curlSize1, zRot * curlSize1, off)) * curlStrength1;
zRot += cnoise(vec3(zRot * curlSize1, yRot * curlSize1, off)) * curlStrength1;
}
else if (behaviourType == 1)
{
vec4 polPos = texture2D(texturePolarPos, uv);
yRot = polPos.y;
zRot = polPos.z;
yRot += time * hash12(uv) * .1;
zRot += time * hash12(uv + 123.4) * .1;
}
else if (behaviourType == 2)
{
float extent = .5 + (.5 * (float(index)));
extent = .9;
float iRat2 = iRat * extent;
float numMovers = 100.0;
float moverOffset = (floor(iRat2 * numMovers) / numMovers);
float speed = 0.005 + (moverOffset * 0.005);
speed += sin(iRat2) * 0.0001;
float rat = (time * speed);
rat += .5 * float(index);
float moverLength = (1.0 / numMovers) * 3.;
float moverLengthRat = (iRat2 - moverOffset) / (1.0 / numMovers);
float numLayers = 105.0;
moverLengthRat *= numLayers;
float layerOffset = moverLengthRat / numLayers;
rat += moverOffset + mod(moverLengthRat, 1.0) * moverLength;
rat = mod(rat, 1.0);
float pIndex = rat * float(numRdPolyVerts);
int pIndexI = int(floor(pIndex));
float ratio2 = pIndex - float(pIndexI);
vec3 p1 = texture2DAtIndex(rdPolyTex, pIndexI, rdPolyTexSize).xyz;
vec3 p2 = texture2DAtIndex(rdPolyTex, pIndexI+1, rdPolyTexSize).xyz;
pos.xyz = mix(p1, p2, ratio2);
yRot = atan(pos.z, pos.x);
zRot = atan(pos.y, sqrt(pow(pos.x, 2.0) + pow(pos.z, 2.0)));
float nScale = 0.02;
float n = cnoise(pos.xyz * nScale + vec3(0.0, 0.0, time * .01));
float n2 = cnoise((pos.xyz + 123.45) * nScale + vec3(0.0, 0.0, time * .01));
float s = pow(sin(iRat * PI * 123444.0), 5.0) * .2;
s = pow(layerOffset, 3.0) * 2.0;
s += pow(hash12(vec2(layerOffset, 0.0)), 20.0) * PI * 1.0;
s += pow(hash12(vec2(i, layerOffset)), 20.0) * .5;
yRot += n * s;
zRot += n2 * s;
}
vec2 uv2 = uvFromPolar(vec3(0.0, yRot, zRot));
vec4 rd = texture2D(rdTex, uv2);
if (isPreLoading != 1 && behaviourType == 1) radius += pow(rd.g, 3.0) * 1200.0 * ${BUMP_MAP_SIZE};
vec3 p2;
p2.x = cos(zRot);
p2.y = sin(zRot);
p2.z = sin(yRot) * p2.x;
p2.x = cos(yRot) * p2.x;
vec3 deformPos = (p2 + ${DEFORM_NOISE_OFFSET} * float(index)) * ${DEFORM_NOISE_SCALE};
float deform =  (1.0 - pow(1.0 - cnoise(deformPos), 2.0)) * 1.0;
deform = clamp(deform, 0.0, 1.0);
deform = smoothstep(0.0, 1.0, deform);
deform *= sphereRadius * .5;
if (isBabyTwin) radius += deform * ${DEFORM_CORE_STRENGTH};
else radius += deform * ${DEFORM_MAIN_STRENGTH};
if (isOuterLayer)
{
radius += outerOffset;
float s = outerNoiseScale;
float add = (1.0 + cnoise(vec3(yRot * s, zRot * s, time * .1))) / 2.0;
add = pow(add, 4.0);
radius += add * outerNoiseOffset;
}
pos.x = cos(zRot) * radius;
pos.y = sin(zRot) * radius;
pos.z = sin(yRot) * pos.x;
pos.x = cos(yRot) * pos.x;
if (isPreLoading != 1 && isBabyTwin && babyTwinType > 0)
{
float dist;
if (babyTwinType == 1)
{
dist = sdIcosa(pos.xyz, radius * .7);
}
else if (babyTwinType == 2)
{
dist = sdBox((pos * rotationMatrix(vec3(0.0, 0.0, 1.0), PI * .25)).xyz, vec3(radius*.5));
}
else if (babyTwinType == 3)
{
dist = sdOctahedron(pos.xyz, radius * .9);
}
radius -= dist;
pos.x = cos(zRot) * radius;
pos.y = sin(zRot) * radius;
pos.z = sin(yRot) * pos.x;
pos.x = cos(yRot) * pos.x;
}
if (${MAIN_IS_ICOSA} && isPreLoading != 1)
{
float dist = sdIcosa(pos.xyz, radius);
radius -= dist;
pos.x = cos(zRot) * radius;
pos.y = sin(zRot) * radius;
pos.z = sin(yRot) * pos.x;
pos.x = cos(yRot) * pos.x;
}
vec3 rot;
rot.y = time * 1.5 * ${ROTATION_SPEED_Y};
rot.z = time * 1.5 * ${ROTATION_SPEED_Z};
float dir = index >= 1 ? -1.0 : 1.0;
if (${FLIP_ROTATION}) rot.z *= dir;
mat4 rotation = rotationMatrix(vec3(0.0, 1.0, 0.0), rot.y);
mat4 rotation2 = rotationMatrix(vec3(0.0, 0.0, 1.0), rot.z);
if ((isBabyTwin && ${ROTATE_CORE_Z}) || !isBabyTwin) rotation *= rotation2;
pos *= rotation;
vec4 pos2 = pos;
vec3 offset = vec3(c0.xy, 0.0);
pos.xyz += offset;
float vis = clamp(instanceVis[index] * 3.0, 0.0, 1.0);
if (isBabyTwin)
{
float iVis2 = instanceVis[index2];
float tOffset = pow(hash12(uv.xy * 234.4), 1.0) * 3.0;
iVis2 = clamp(-tOffset + ((1.0 + tOffset) * iVis2), 0.0, 1.0);
vis = clamp(instanceVis[index] * 2.0, 0.0, 1.0) * iVis2;
vec3 offset2 = vec3(c1, 0.0);
float mrat = clamp((distance - (sphereRadius * .3)) / (sphereRadius * .3), 0.0, 1.0);
float bRat = 1.0 - pow(1.0 - mrat, 3.0);
float toScale = ${BABY_TWIN_SCALE} * instanceVis[index2];
float fromScale = 1.0 + (.3 * iVis2);
float s = -.2 + float(index) * .2;
fromScale = mix(toScale * (1.0 + s), fromScale, bRat);
toScale = mix(toScale * (1.0 + s), toScale , bRat);
if (isConnection)
{
isBabyTwin = false;
vis = clamp(instanceVis[index] * 1.0, 0.0, 1.0);
float speed = .2 + (sin(i) * .1);
float rat = (1.0 + sin(time * speed + iRat * 234.0)) / 2.0;
rat *= iVis2;
mrat = clamp((distance - (sphereRadius * .5)) / (sphereRadius * .5), 0.0, 1.0);
rat *= pow(mrat, 2.0);
float rat2 = pow(abs(rat - .5) * 2.0, 2.0 + (distanceRat * .5));
toScale = mix(fromScale, toScale, rat);
float thickness = .1 + ((1.0 - distanceRat) * .9);
thickness *= .3 - (float(index) * .1);
thickness *= 1.0 - .6 * clamp(connectionTwists, 0.0, 1.0);
toScale *= thickness + (rat2 * (1.0 - thickness));
offset2 = mix(offset, offset2, rat);
float s = 50.0 + 80.0 * (1.0 - distanceRat);
float cRat = sin(rat * PI * 1.0);
float cRat2 = abs(-.5 + cRat) * 2.0;
cRat2 = 1.3 - pow(cRat, 1.0);
vec3 rotCenter = offset2;
offset2.y += ((-s*.5) + s * float(index)) * cRat * cRat2 * clamp(connectionTwists, 0.0, 1.0);
vec3 axis = offset2 - offset;
if (length(axis) > 0.0)
{
axis = normalize(axis);
mat4 twistMat = rotationMatrix(axis, rat * PI * connectionTwists);
offset2 = rotCenter + (vec4(offset2 - rotCenter, 0.0) * twistMat).xyz;
}
toScale *= ${CONNECTION_HALF_SCALE} ? .5 : 1.0;
if (isSameOwner == 1)
{
float mrat = clamp((distance - (sphereRadius * .3)) / (sphereRadius * .3), 0.0, 1.0);
mrat = 1.0 - pow(mrat, 3.0);
float subTract = 0.0;
subTract = ${SAME_OWNER_SUBTRACT} ? .5 : 0.0;
subTract = mix(subTract, 0.0, mrat);
toScale *= 1.0 + (cnoise(vec3(pos2.x * .004, pos2.y * .004, time * .2 + float(index)))) * 2.5 * mrat;
toScale *= 1.0 + pow((cnoise(vec3(pos2.x * .8, pos2.y * .8, time * 1000.0))), 5.0) * sphereRadius * 2.5 * mrat;
vis *= 1.0 - (mergeTransition * .5);
}
}
pos2.xyz *= toScale;
pos2.xyz += offset2;
pos = pos2;
}
float type = 0.0;
if (isOuterLayer) type = 1.0;
if (isBabyTwin) type = 2.0;
if (isConnection) type = 3.0;
float dThresh = diagramTotalLength / 250.0;
dThresh = diagramTotalLength / 400.0;
float mrat = clamp((distance - (sphereRadius * .3)) / (sphereRadius * .3), 0.0, 1.0);
if (!isConnection && !isBabyTwin && !isOuterLayer && hash12(uv * 23.3) < dThresh)
{
type = 4.0;
int nPolys = diagramNumLines;
int maxVerts = diagramMaxVerts;
float lineIndex = floor(hash12(uv * 4.5) * float(diagramNumIndexBins+1));
lineIndex = texture2DAtIndex(diagramIndexBinsTex, int(lineIndex), diagramIndexBinsTexSize).r;
vec2 uv = vec2(0.0);
uv.y =  lineIndex / (float(nPolys) - 0.001);
vec3 data = texture2D(diagramTex, uv).xyz;
float dInd = data.z;
int iInd = int(dInd);
bool alwaysVis = false;
if (dInd >= 2.0)
{
iInd = int(dInd - 2.0);
alwaysVis = true;
}
float lineSpeed = .03 + (.5 * (1.0 - clamp(data.y, 0.0, 1.0)));
float rat = (1.0 + sin((iRat * 100.0) + time * lineSpeed)) / 2.0;
rat = clamp(rat, 0.0, 1.0);
rat *= data.x-1.0;
float ind = floor(rat);
rat -= ind;
ind += 1.0;
uv.x = (ind - 0.0001) / (float(maxVerts) - 1.0);
vec3 p0 = texture2D(diagramTex, uv).xyz;
uv.x = (ind - 0.0001 + 1.0) / (float(maxVerts) - 1.0);
vec3 p1 = texture2D(diagramTex, uv).xyz;
pos.xyz = mix(p0, p1, rat);
mat4 rotation2 = rotationMatrix(vec3(0.0, 0.0, 1.0), (time * ${ROTATION_SPEED_DIAGRAM} * 1.5));
pos *= rotation2;
pos *= sphereRadius;
vec2 c = iInd == 0 ? _c0 : _c1;
vec3 offset = vec3(c, 0.0);
pos.xyz += offset.xyz;
if (hash12(vec2(uv.x * 123.3 + time, uv.y* 455.4) + time) > .3)
{
float s = .002;
float t = time * .1;
float size = cnoise(vec3(pos.x * .05, pos.y * .05, time * .5));
float v = cnoise(vec3((pos.x * s) + t, (pos.y * s) + t, pos.z * s));
v = pow(v, 2.0) * 1.0;
if (!alwaysVis)
{
v += (1.0 - diagramVisibility) * .07;
if (isSameOwner == 1) v *= .9 + (.1 * (1.0 - mergeTransition));
}
pos.x += pow(hash12(pos.xy * .2 + time), 100.0) * 100000.0 * size * v;
pos.y += pow(hash12(pos.xy * .4 + time), 100.0) * 100000.0 * size * v;
}
index = iInd;
float s = .002;
float t = time * .1;
vis = 0.0;
if (iInd == 1) vis = instanceVis[1];
if (iInd == 0) vis = instanceVis[0];
if (!alwaysVis) vis *= .3 + (.7 * diagramVisibility);
}
pos.w = vis;
pos.w += float(index * 10);
pos.w += type * 100.0;
gl_FragColor = pos;
}