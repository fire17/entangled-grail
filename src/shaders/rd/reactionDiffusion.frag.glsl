// rd/reactionDiffusion.frag.glsl — from bundle L1041 literal 0
// role: Gray-Scott reaction-diffusion step (9-tap weighted laplacian with anisotropic bias)
// placeholders (filled by src/shaders/index.js): ${UNIFORMS} ${PI} ${MAIN}
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
//--8<-- (annotation above is stripped by the loader; GLSL below is verbatim) --8<--

${UNIFORMS}

vec4 reactionDiffusion (sampler2D tex, vec2 fragCoord, vec2 res, float Da, float Db, float f, float k, float t, vec2 bias)
{
vec2 uv = fragCoord/res.xy;
vec2 r = 1.0/res.xy;
vec2 laplacian = -texture2D(tex,uv).xy
+(0.2+bias.x)*texture2D(tex,uv + vec2(1.0,0.0)*r).xy
+(0.2-bias.x)*texture2D(tex,uv + vec2(-1.0,0.0)*r).xy
+(0.2+bias.y)*texture2D(tex,uv + vec2(0.0,1.0)*r).xy
+(0.2-bias.y)*texture2D(tex,uv + vec2(0.0,-1.0)*r).xy
+(0.05)*texture2D(tex,uv + vec2(1.0,1.0)*r).xy
+(0.05)*texture2D(tex,uv + vec2(1.0,-1.0)*r).xy
+(0.05)*texture2D(tex,uv + vec2(-1.0,1.0)*r).xy
+(0.05)*texture2D(tex,uv + vec2(-1.0,-1.0)*r).xy;
vec2 last = texture(tex,uv).xy;
float A = last.x;
float B = last.y;
A = A + (Da*laplacian.x - A*B*B + f*(1.0 - A))*t;
B = B + (Db*laplacian.y + A*B*B - (k + f)*B)*t;
return vec4(A, B, 0.0, 1.);
}

${PI}
${MAIN}
