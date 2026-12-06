// rd/defaultMain.glsl — from bundle L969 literal 0
// role: UNUSED default RD main (single centred disc seed); the bundle always passes rd/seedMain
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

void main ()
{
vec4 c;
if (iteration == 0)
{
vec2 coord = gl_FragCoord.xy;
float circ = 1.0 - round(length(coord - resolution * .5) / (resolution.x * .5));
if (circ > 0.0) c = vec4(0.0, 1.0, 0.0, 1.0);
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
