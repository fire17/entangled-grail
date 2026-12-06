// post/composite.alpha.inc.glsl — from bundle L2103 literal 0
// role: only when ?bgalpha<1: alpha from brightness
// placeholders (filled by src/shaders/index.js): ${BG_ALPHA}
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--
gl_FragColor.a = clamp(${BG_ALPHA} + ceil(brightness), 0.0, 1.0);