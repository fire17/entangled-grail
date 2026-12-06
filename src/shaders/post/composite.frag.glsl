// post/composite.frag.glsl — from bundle L2106 literal 0
// role: full-screen compositor: density (r,g = slot densities, b = phase) → palette {bg,c1,c2} + hue/sat wobble + film grain
// placeholders (filled by src/shaders/index.js): ${PIXEL_RATIO} ${BRIGHTNESS} ${MAX_BRIGHTNESS} ${WINDOW_REGIONS} ${ALPHA_LINE}
// uniforms:
//   sampler2D map — offscreen render target (additive density buffer)
//   sampler2D debugMap — declared, unused
//   float time — seconds; sim passes: seconds since local midnight (Yt) — composite: accumulated frame dt (_n)
//   float width — canvas width
//   float height — canvas height
//   vec2 innerSize — window inner size (unused)
//   float noiseStrength — film grain amount (.8; .6 while saving a PNG with S)
//   vec4 colors0[3] — own palette {bg,c1,c2}
//   vec4 colors1[3] — partner palette {bg,c1,c2}
//   vec4 unpairedColors[10] — colour of each unpaired window
//   vec4 unpairedShapes[10] — up to 10 other-iteration windows: (cx, cy, radius, 0)
//   vec4 instanceShape[2] — window rects [x,y,w,h] of instance 0 (ETH) and 1 (TEZOS), screen px
//   vec4 instancevis[2] — declared (lower-case typo), unused
//   int numUnpaired — count of valid unpairedShapes
//   int topWindow — which instance draws on top (disableWindowing mode)
//   vec3 offset — window-position follow offset (Pn - screen origin)
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

uniform sampler2D map;
uniform sampler2D debugMap;
uniform float time;
uniform float width;
uniform float height;
uniform vec2 innerSize;
uniform float noiseStrength;
uniform vec4 colors0[3];
uniform vec4 colors1[3];
uniform vec4 unpairedColors[10];
uniform vec4 unpairedShapes[10];
uniform vec4 instanceShape[2];
uniform vec4 instancevis[2];
uniform int numUnpaired;
uniform int topWindow;
uniform vec3 offset;

vec3 rgb2hsv(vec3 c)
{
vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
float d = q.x - min(q.w, q.y);
float e = 1.0e-10;
return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}


vec3 hsv2rgb(vec3 c)
{
vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

float random( vec2 p )
{
vec2 K1 = vec2(
23.14069263277926,
2.665144142690225
);
return fract( cos( dot(p,K1) ) * 12345.6789 );
}
float rand(vec2 co){
return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
}
float sSin(float x)
{
return (1.0 + sin(x)) / 2.0;
}
float hash12(vec2 p)
{
vec3 p3  = fract(vec3(p.xyx) * .1031);
p3 += dot(p3, p3.yzx + 33.33);
return fract((p3.x + p3.y) * p3.z);
}
void main ()
{
float pixR = ${PIXEL_RATIO};
vec2 fc = gl_FragCoord.xy;
vec2 uv = fc / vec2(width * pixR, height * pixR);
vec4 c = texture2D( map, uv);
float brightness = (c.r + c.g + c.b) / 3.0;
float brig = ${BRIGHTNESS};
float cont = 1.0;
float max = ${MAX_BRIGHTNESS};
c.rgb = clamp(pow(c.rgb, vec3(cont)) * brig, vec3(0.0), vec3(max));
float c1Rat = c.r;
float c2Rat = c.g;
vec3 bg = colors0[0].rgb;
vec3 c1 = colors0[1].rgb;
vec3 c2 = colors0[2].rgb;
${WINDOW_REGIONS}
float bgBright = (bg.r + bg.g + bg.b) / 3.0;
float c1Bright = (c1.r + c1.g + c1.b) / 3.0;
float c2Bright = (c2.r + c2.g + c2.b) / 3.0;
float bright = 1.3;
c1Rat *= bright;
c2Rat *= bright;
c1Rat *= 1.8 - c1Bright;
c2Rat *= 1.8 - c2Bright;
for (int i = 0; i < numUnpaired; i++)
{
vec4 s = unpairedShapes[i];
s.xyz += offset;
s.y = height - s.y;
s *= pixR;
vec3 center = vec3(s.x, s.y, 0.0);
float rad = s.z * pixR;
vec3 dir = vec3(fc, 0.0) - center;
float t = 1.0 - pow(clamp(length(dir) / rad, 0.0, 1.0), 2.0);
if (t <= 0.0) continue;
vec3 c3 = unpairedColors[i].rgb;
c1 = mix(c1, c3, t);
c2 = mix(c2, c3, t);
}
vec3 c12 = rgb2hsv(c1);
c12.r += sin(c.b * 7.0) * .05;
float satInc = sin(c.b * 8.0) * .3;
c12.g += satInc * c12.g;
c12.b -= satInc;
c12 = clamp(c12, 0.0, 1.0);
c12 = hsv2rgb(c12);
c1 = mix(c1, c12, c.b);
vec3 c22 = rgb2hsv(c2);
c22.r += sin(c.b * 7.0) * .05;
c22.g += satInc * c22.g;
c22.b -= satInc;
c22 = clamp(c22, 0.0, 1.0);
c22 = hsv2rgb(c22);
c2 = mix(c2, c22, c.b);
bg = clamp(mix(bg, c1, c1Rat), 0.0, 1.0);
bg = clamp(mix(bg, c2, c2Rat), 0.0, 1.0);
bg.rgb += vec3(c.b * .1);
c.rgb = bg;
gl_FragColor = c;
float bri = (gl_FragColor.r + gl_FragColor.g + gl_FragColor.b) / 3.0;
float n = hash12(gl_FragCoord.xy + time);
gl_FragColor = gl_FragColor * .95 + pow(vec4(n, n, n, 1.0), vec4(1.0)) * .08 * noiseStrength;
gl_FragColor += pow(vec4(n, n, n, 1.0), vec4(1.0)) * ((.013 + (bri * .12))) * noiseStrength;
gl_FragColor = clamp(gl_FragColor, vec4(0.0), vec4(1.0));
${ALPHA_LINE}
}