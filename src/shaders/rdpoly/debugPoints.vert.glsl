// rdpoly/debugPoints.vert.glsl — from bundle L1169 literal 0
// role: debug point cloud of the tracer sim (added to the scene only with ?rddebug=1)
// placeholders (filled by src/shaders/index.js): ${ROTATION_MATRIX} ${NX} ${NY}
// uniforms:
//   int frame — sim frame counter (ot), or tracer-sim step (A) in rdpoly passes
//   sampler2D posTex — texturePosition2 (render-space positions)
//   sampler2D accTex — textureAcc
//   sampler2D velTex — textureVel
//   float scale — canvas scale (2 when DPR<=1)
//   vec3 canvasSize — canvas size in canvas units
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

uniform int frame;
attribute int indexAttr;
varying float b;
uniform sampler2D posTex;
uniform sampler2D accTex;
uniform sampler2D velTex;
uniform float scale;
uniform vec3 canvasSize;
${ROTATION_MATRIX}
void main() 
{
int i = gl_VertexID;
float nX = ${NX};
float nY = ${NY};
float n = nX * nY;
float y = floor((float(i) / nX) + .0001);
float x = float(i) - (y * nX);
vec2 uv = vec2(x, y) / vec2(nX, nY);
vec4 pos;
pos = texture2D(posTex, uv);
b = pos.w;
pos.w = 1.0;
gl_Position = projectionMatrix * modelViewMatrix * pos;
gl_PointSize = 4.0;
}