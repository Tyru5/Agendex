#!/bin/sh
# Usage: sh designs/landing/shared/qa-copy.sh <design.html> <out.html> [progress]
# Writes a QA copy for html_preview:
#  - viewport-height units (vh/svh/dvh/lvh) become px against an 800px-tall viewport,
#    because the preview tool rejects them (the real page keeps them);
#  - optional [progress] (0..1) sets window.__QA_PROGRESS before any page script,
#    so scroll/time-driven scenes can be pinned to a frame for screenshots;
#  - logs horizontal overflow to the console.
in="$1"; out="$2"; progress="$3"
bun -e '
const [inp, out, progress] = process.argv.slice(1);
let html = await Bun.file(inp).text();
html = html.replace(/(-?\d*\.?\d+)(s|d|l)?vh\b/g, (_, n) => `${(parseFloat(n) * 8).toFixed(2)}px`);
const pin = progress ? `<script>window.__QA_PROGRESS=${Number(progress)};</script>` : "";
html = html.replace(/<head>/i, () => `<head>${pin}`);
const check = `<script>(()=>{const w=document.documentElement.clientWidth,s=document.documentElement.scrollWidth;const bad=[...document.querySelectorAll("body *")].filter(e=>{const r=e.getBoundingClientRect();return r.right>w+1&&getComputedStyle(e).position!=="fixed"}).slice(0,8).map(e=>e.tagName+"."+[...e.classList].join("."));console.log("QA overflow:",s>w?"YES "+s+">"+w:"none",bad.join(" "))})()</script>`;
html = html.replace(/<\/body>(?![\s\S]*<\/body>)/i, () => `${check}</body>`);
await Bun.write(out, html);
console.log("wrote " + out);
' "$in" "$out" "$progress"
