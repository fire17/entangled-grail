// rd/seedMain.glsl — from bundle L1061 literal 0
// role: RD main: iteration 0 seeds B in a ring formation of discs; afterwards one Gray-Scott step
// placeholders (filled by src/shaders/index.js): ${FORMATION_NUM} ${FORMATION_RAD} ${CIRCLE_RAD} ${DRAW_CENTER}
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

float circle (vec2 uv, vec2 center, float rad)
{
return 1.0 - clamp(round(length(uv - center) / rad), 0.0, 1.0);
}
float strokedCircle (vec2 uv, vec2 center, float rad, float thickness)
{
float d = length(uv - center);
d = abs(d - rad);
d = clamp(round(d / thickness), 0.0, 1.0);
return 1.0 - d;
}
float circFormation (vec2 uv, int n, float fRad, float cRad, bool center)
{
float b = 0.0;
float aStep = (PI * 2.0) / float(n);
for (int i = 0; i < n; i++)
{
float a = aStep * float(i) + PI * 1.5;
vec2 p;
p.x = .5 + cos(a) * fRad;
p.y = .5 + sin(a) * fRad;
b += circle(uv, p, cRad);
}
if (center) b += circle(uv, vec2(.5, .5), cRad);
return b;
}
void main ()
{
vec4 c;
vec2 uv = gl_FragCoord.xy / resolution;
float b = circFormation(uv, ${FORMATION_NUM}, ${FORMATION_RAD}, ${CIRCLE_RAD}, ${DRAW_CENTER});
if (iteration == 0)
{
if (b > 0.5) c = vec4(0.0, 1.0, 0.0, 1.0);
else c = vec4(1.0, 0.0, 0.0, 1.0);
}
else
{
vec2 uv = gl_FragCoord.xy / resolution;
float s = scale;
vec2 b = vec2(biasX, biasY);
c = reactionDiffusion(prevTex, gl_FragCoord.xy, resolution, Da * s, Db * s, f, k, t / s, b);
}
gl_FragColor = c;
}
