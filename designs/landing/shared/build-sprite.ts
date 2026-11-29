/**
 * Generates shared/agent-sprite.html: a hidden inline <svg> of <symbol>s for
 * the Agendex mark and every supported agent icon, built from the same
 * branding map the app uses (packages/web/src/client/lib/agent-colors.ts).
 *
 *   bun designs/landing/shared/build-sprite.ts            # regenerate sprite
 *   bun designs/landing/shared/build-sprite.ts <file.html> # inline into a design
 *
 * Designs mark the insertion point with
 *   <!-- agent-sprite:start --><!-- agent-sprite:end -->
 * and reference icons with <svg class="..."><use href="#agent-claude-code"/></svg>
 * or the mark with <use href="#agendex-mark"/>. Dark-ink icons use currentColor.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { getAgentColor, getAgentGlyph, getAgentIcon } from '../../../packages/web/src/client/lib/agent-colors.ts';

const here = dirname(new URL(import.meta.url).pathname);
const root = resolve(here, '../../..');
const assets = join(root, 'packages/web/src/client/assets');
const small = process.env.ICON_DIR; // optional dir of downscaled PNGs

export const AGENTS = [
  ['antigravity', 'Antigravity'],
  ['claude-code', 'Claude Code'],
  ['codebuddy', 'CodeBuddy'],
  ['codex-cli', 'Codex'],
  ['commandcode', 'Command Code'],
  ['cursor', 'Cursor'],
  ['droid', 'Factory Droid'],
  ['gemini-cli', 'Gemini CLI'],
  ['copilot-chat', 'GitHub Copilot'],
  ['grok', 'Grok'],
  ['junie', 'Junie'],
  ['kilo-cli', 'Kilo Code'],
  ['kimi-cli', 'Kimi Code'],
  ['kiro-cli', 'Kiro'],
  ['mux', 'Mux'],
  ['omp', 'omp (oh-my-pi)'],
  ['opencode', 'OpenCode'],
  ['oh-my-opencode', 'Oh My OpenCode'],
  ['plannotator', 'Plannotator'],
  ['qwen-code', 'Qwen Code'],
  ['t3-code', 'T3 Code'],
  ['windsurf', 'Windsurf / Devin Desktop'],
] as const;

const DARK = new Set(['000000', '0B100F', '191919']);

function dataUri(file: string): string {
  const ext = file.endsWith('.svg') ? 'svg+xml' : 'png';
  return `data:image/${ext};base64,${readFileSync(file).toString('base64')}`;
}

function resolveImage(src: string): string {
  const base = src.split('/').pop() ?? src;
  if (small && existsSync(join(small, base))) return join(small, base);
  return join(assets, 'agent-icons', base);
}

function symbolFor(agent: string): string {
  const icon = getAgentIcon(agent);
  const id = `agent-${agent}`;
  if (!icon) {
    return `<symbol id="${id}" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="${getAgentColor(agent)}"/><text x="12" y="16" text-anchor="middle" font-family="system-ui,sans-serif" font-size="11" font-weight="700" fill="#fff">${getAgentGlyph(agent)}</text></symbol>`;
  }
  if (icon.imageSrc) {
    return `<symbol id="${id}" viewBox="0 0 24 24"><image href="${dataUri(resolveImage(icon.imageSrc))}" width="24" height="24"/></symbol>`;
  }
  const fill = DARK.has(icon.hex.toUpperCase()) ? 'currentColor' : `#${icon.hex}`;
  const paths = icon.paths?.length
    ? icon.paths
        .map(
          (p) =>
            `<path d="${p.d}" fill="${p.fill ?? fill}"${p.fillRule ? ` fill-rule="${p.fillRule}"` : ''}${p.clipRule ? ` clip-rule="${p.clipRule}"` : ''}${p.fillOpacity != null ? ` fill-opacity="${p.fillOpacity}"` : ''}/>`,
        )
        .join('')
    : `<path d="${icon.path}" fill="${fill}"/>`;
  return `<symbol id="${id}" viewBox="${icon.viewBox ?? '0 0 24 24'}">${paths}</symbol>`;
}

function buildSprite(): string {
  const markFile = small && existsSync(join(small, 'mark.png')) ? join(small, 'mark.png') : join(assets, 'agendex-mark.png');
  // The mark is a black-on-transparent PNG; used as a mask so it takes currentColor.
  const mark =
    `<mask id="agendex-mark-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24" style="mask-type:alpha"><image href="${dataUri(markFile)}" width="24" height="24"/></mask>` +
    `<symbol id="agendex-mark" viewBox="0 0 24 24"><rect width="24" height="24" fill="currentColor" mask="url(#agendex-mark-mask)"/></symbol>`;
  const symbols = AGENTS.map(([a]) => symbolFor(a)).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true" focusable="false"><defs>${mark}</defs>\n${symbols}\n</svg>`;
}

const spritePath = join(here, 'agent-sprite.html');
const target = process.argv[2];
if (!target) {
  writeFileSync(spritePath, buildSprite());
  console.log(`wrote ${spritePath}`);
} else {
  const sprite = existsSync(spritePath) ? readFileSync(spritePath, 'utf8') : buildSprite();
  const html = readFileSync(target, 'utf8');
  const re = /<!-- agent-sprite:start -->[\s\S]*?<!-- agent-sprite:end -->/;
  if (!re.test(html)) throw new Error(`${target}: missing <!-- agent-sprite:start --><!-- agent-sprite:end --> markers`);
  writeFileSync(target, html.replace(re, () => `<!-- agent-sprite:start -->${sprite}<!-- agent-sprite:end -->`));
  console.log(`inlined sprite into ${target}`);
}
