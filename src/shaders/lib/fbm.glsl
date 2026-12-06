// lib/fbm.glsl — from bundle L148 literal 0
// role: fractal Brownian motion over cnoise (included but never called)
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

float fbm(vec3 x, int numOctaves) {
float v = 0.0;
float a = 0.5;
vec3 shift = vec3(100);
for (int i = 0; i < numOctaves; ++i) {
v += a * cnoise(x);
x = x * 2.0 + shift;
a *= 0.5;
}
return v;
}
