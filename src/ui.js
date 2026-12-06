// Shared design tokens for the page's own controls (control panel, Time Dilation bar, landing page). One <style> element,
// injected once; DOM only: no timers, no listeners, never the canvas or the render path.
//   import { ensureUi, UI_CSS } from '../src/ui.js';  ensureUi();   (or use the UI_CSS string directly)
// Tokens are CSS custom properties on :root; coarse pointers (touch) get larger type, thumbs and 44 px hit targets.
// `.lhg-range` styles a range input's track, thumb and focus ring; `.lhg-range.lg` uses the larger thumb.
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is part of a study derived from it, see NOTICE.md

export const UI_CSS = `
:root{
 --lhg-font:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
 --lhg-fs:12px;--lhg-fs-sm:10px;
 --lhg-fg:#ece8de;--lhg-fg-dim:#b9b3a6;--lhg-fg-faint:#857f73;
 --lhg-bg:rgba(18,18,22,.78);--lhg-line:rgba(255,255,255,.14);
 --lhg-accent:#e0a23a;--lhg-accent-soft:rgba(224,162,58,.32);
 --lhg-radius:10px;
 --lhg-track:4px;--lhg-thumb:14px;--lhg-thumb-lg:24px;--lhg-hit:26px;
 --lhg-tick:rgba(236,232,222,.55);--lhg-tick-home:var(--lhg-accent);
 --lhg-material:rgba(30,30,34,.56);--lhg-material-blur:24px;--lhg-hairline:rgba(255,255,255,.14);--lhg-fill:rgba(255,255,255,.08);
 --lhg-fill-hover:rgba(255,255,255,.14);--lhg-on-accent:#1b1406;--lhg-radius-lg:22px;
 --lhg-shadow:0 1px 0 rgba(255,255,255,.06) inset,0 24px 60px -12px rgba(0,0,0,.55),0 8px 20px -8px rgba(0,0,0,.4);
 --lhg-spring:cubic-bezier(.34,1.4,.64,1);--lhg-ease:cubic-bezier(.2,.8,.2,1);--lhg-dur:220ms;
}
@media (pointer:coarse){:root{--lhg-fs:14px;--lhg-fs-sm:12px;--lhg-thumb:22px;--lhg-thumb-lg:28px;--lhg-hit:44px}}
@media (prefers-reduced-motion:reduce){:root{--lhg-dur:0ms}}
.lhg-range{-webkit-appearance:none;appearance:none;background:transparent;height:var(--lhg-hit);margin:0;cursor:pointer;touch-action:none}
.lhg-range:disabled{cursor:not-allowed}
.lhg-range::-webkit-slider-runnable-track{height:var(--lhg-track);border-radius:calc(var(--lhg-track) / 2);background:var(--lhg-line)}
.lhg-range::-moz-range-track{height:var(--lhg-track);border-radius:calc(var(--lhg-track) / 2);background:var(--lhg-line)}
.lhg-range::-moz-range-progress{height:var(--lhg-track);border-radius:calc(var(--lhg-track) / 2);background:var(--lhg-accent-soft)}
.lhg-range::-webkit-slider-thumb{-webkit-appearance:none;width:var(--lhg-thumb);height:var(--lhg-thumb);border-radius:50%;border:0;
 margin-top:calc((var(--lhg-track) - var(--lhg-thumb)) / 2);background:var(--lhg-fg);box-shadow:0 0 0 1px rgba(0,0,0,.35),0 1px 3px rgba(0,0,0,.4)}
.lhg-range::-moz-range-thumb{width:var(--lhg-thumb);height:var(--lhg-thumb);border-radius:50%;border:0;background:var(--lhg-fg);
 box-shadow:0 0 0 1px rgba(0,0,0,.35),0 1px 3px rgba(0,0,0,.4)}
.lhg-range.lg::-webkit-slider-thumb{width:var(--lhg-thumb-lg);height:var(--lhg-thumb-lg);margin-top:calc((var(--lhg-track) - var(--lhg-thumb-lg)) / 2)}
.lhg-range.lg::-moz-range-thumb{width:var(--lhg-thumb-lg);height:var(--lhg-thumb-lg)}
.lhg-range:focus{outline:none}
.lhg-range:focus-visible::-webkit-slider-thumb{box-shadow:0 0 0 3px var(--lhg-accent-soft),0 0 0 1px var(--lhg-accent)}
.lhg-range:focus-visible::-moz-range-thumb{box-shadow:0 0 0 3px var(--lhg-accent-soft),0 0 0 1px var(--lhg-accent)}
.lhg-range:disabled::-webkit-slider-thumb{background:var(--lhg-fg-faint);box-shadow:none}
.lhg-range:disabled::-moz-range-thumb{background:var(--lhg-fg-faint);box-shadow:none}
`;

/** inject the shared tokens + .lhg-range once (idempotent) */
export function ensureUi() {
	if (typeof document === 'undefined' || document.getElementById('lhg-ui')) return;
	const st = document.createElement('style'); st.id = 'lhg-ui'; st.textContent = UI_CSS;
	(document.head || document.documentElement).appendChild(st);
}
