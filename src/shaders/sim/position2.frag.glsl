// sim/position2.frag.glsl — from bundle L1948 literal 0
// role: render-space position = (pos + offset) * scale (window-offset follow)
// placeholders (filled by src/shaders/index.js): ${PI} ${CNOISE}
// uniforms:
//   float time — seconds; sim passes: seconds since local midnight (Yt) — composite: accumulated frame dt (_n)
//   int frame — sim frame counter (ot), or tracer-sim step (A) in rdpoly passes
//   int resetQuadrantIndex — declared, unused
//   vec2 canvasSize — canvas size in canvas units
//   float scale — canvas scale (2 when DPR<=1)
//   vec3 offset — window-position follow offset (Pn - screen origin)
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

uniform float time;
uniform int frame;
uniform int resetQuadrantIndex;
uniform vec2 canvasSize;
uniform float scale;
uniform vec3 offset;
${PI}
${CNOISE}
void main () 
{
vec2 uv = gl_FragCoord.xy / resolution.xy;
vec3 pos = texture2D(texturePosition, uv).xyz;
vec4 vel = texture2D(textureVel, uv);
float nPoints = resolution.x * resolution.y;
float i = (gl_FragCoord.y * resolution.x) + gl_FragCoord.x;
float iRat = (i / nPoints);
if (false)
{
float sc = 1.0;
if (int(i) % 6 == 0)
{
pos.y += offset.y;
pos.y = (canvasSize.y * .5) + ((pos.y - (canvasSize.y * .5)) * sc);
pos.x = canvasSize.x * .5;
pos.z = 0.0;
pos.xyz *= scale;
}
else if (int(i) % 5 == 0)
{
pos.y += offset.y;
pos.y = (canvasSize.y * .5) + ((pos.y - (canvasSize.y * .5)) * sc);
pos.x = 50.0;
pos.z = 0.0;
pos.xyz *= scale;
}
else if (int(i) % 4 == 0)
{
pos.y += offset.y;
pos.y = (canvasSize.y * .5) + ((pos.y - (canvasSize.y * .5)) * sc);
pos.x = canvasSize.x - 50.0;
pos.z = 0.0;
pos.xyz *= scale;
}
else if (int(i) % 3 == 0)
{
pos.x += offset.x;
pos.x = (canvasSize.x * .5) + ((pos.x - (canvasSize.x * .5)) * sc);
pos.y = canvasSize.y * .5;
pos.z = 0.0;
pos.xyz *= scale;
}
else if (int(i) % 2 == 0)
{
pos.x += offset.x;
pos.x = (canvasSize.x * .5) + ((pos.x - (canvasSize.x * .5)) * sc);
pos.y = 50.0;
pos.z = 0.0;
pos.xyz *= scale;
}
else
{
pos.x += offset.x;
pos.x = (canvasSize.x * .5) + ((pos.x - (canvasSize.x * .5)) * sc);
pos.y = canvasSize.y - 50.0;
pos.z = 0.0;
pos.xyz *= scale;
}
}
else
{
pos.xyz += offset;
pos.xyz *= scale;
}
gl_FragColor = vec4(pos.xyz, vel.w);
}