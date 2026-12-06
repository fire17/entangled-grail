// render/lines.frag.glsl — from bundle L2090 literal 0
// role: line web fragment: colour * 0.2 * alpha (additive)
// uniforms:
//   float alpha — global fade-in (gt): .25 during preload → 1
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

varying float vIndex;
varying float vDistance;
varying vec4 vColor;
uniform float alpha;
void main ()
{
gl_FragColor = vec4(vColor.rgb, vColor.a * .2 * alpha);
}
