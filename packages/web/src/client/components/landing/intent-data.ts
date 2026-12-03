/**
 * Example data for the landing page. Intents, plans, commits and receipts are
 * illustrative and captioned as such on the page; agent folders are real.
 */

export type IntentLand = 'main' | 'local';

export interface HeroIntent {
  agent: string;
  name: string;
  clause: string;
  land: IntentLand;
  /** Commit hash when the work landed on main, otherwise where it lives. */
  ref: string;
  age: string;
}

export const HERO_INTENTS: readonly HeroIntent[] = [
  {
    agent: 'claude-code',
    name: 'Claude Code',
    clause: 'roll out rate limiting.',
    land: 'main',
    ref: 'a41c9e2',
    age: '2m',
  },
  {
    agent: 'codex-cli',
    name: 'Codex',
    clause: 'back off daemon retries.',
    land: 'main',
    ref: '7d3f018',
    age: '9m',
  },
  {
    agent: 'cursor',
    name: 'Cursor',
    clause: 'fix the pricing toggle for screen readers.',
    land: 'local',
    ref: 'local branch only',
    age: '18m',
  },
  {
    agent: 'claude-code',
    name: 'Claude Code',
    clause: 'refresh auth tokens.',
    land: 'main',
    ref: '3be92c4',
    age: '41m',
  },
  {
    agent: 'codex-cli',
    name: 'Codex',
    clause: 'schedule SQLite vacuums.',
    land: 'local',
    ref: 'local branch only',
    age: '1h',
  },
  {
    agent: 'cursor',
    name: 'Cursor',
    clause: 'notarize the Mac build.',
    land: 'main',
    ref: 'e81b7a0',
    age: 'yesterday',
  },
];

export const HERO_INTENTS_SUMMARY =
  'For example: Claude Code intends to roll out rate limiting, and it landed on main. Cursor intends to fix the pricing toggle for screen readers, which is not on main yet.';

export const HERO_INSTALL_OPTIONS = [
  { id: 'unix', label: 'macOS / Linux', cmd: 'curl -fsSL https://agendex.dev/install.sh | bash' },
  { id: 'windows', label: 'Windows', cmd: 'irm https://agendex.dev/install.ps1 | iex' },
] as const;

export type PassageSegment = { text: string } | { hit: string };

export const SEARCH_DEMO = {
  query: '"token bucket"',
  passage: [
    { text: '429s spiked after the public API launch. Add a per-user ' },
    { hit: 'token bucket' },
    { text: '. Add ' },
    { hit: 'token bucket' },
    { text: ' middleware. Gate behind RATE_LIMIT_ENABLED.' },
  ] satisfies PassageSegment[],
  source: 'rate-limit-rollout.md · Claude Code',
};

export const TRACE_DEMO = {
  step: 'Add token bucket middleware',
  commits: [
    { ref: 'a41c9e2', land: 'main', label: 'landed on main' },
    { ref: '5c07d1e', land: 'local', label: 'local branch only' },
  ] satisfies { ref: string; land: IntentLand; label: string }[],
};

export const ADD_DEMO = {
  command: 'agendex add-dir ~/plans --live',
  agents: ['claude-code', 'codex-cli', 'cursor', 'gemini-cli'],
  dir: '~/plans',
};

export interface IndexedAgent {
  /** AgentIcon id. */
  id: string;
  name: string;
  folder: string;
}

export const INDEXED_AGENTS: readonly IndexedAgent[] = [
  { id: 'antigravity', name: 'Antigravity', folder: '~/.gemini/antigravity/brain' },
  { id: 'claude-code', name: 'Claude Code', folder: '~/.claude/plans' },
  { id: 'codebuddy', name: 'CodeBuddy', folder: '.codebuddy/plans' },
  { id: 'codex-cli', name: 'Codex', folder: '~/.codex/tasks' },
  { id: 'commandcode', name: 'Command Code', folder: '~/.commandcode/plans' },
  { id: 'cursor', name: 'Cursor', folder: '.cursor/plans' },
  { id: 'droid', name: 'Factory Droid', folder: '~/.factory/docs' },
  { id: 'gemini-cli', name: 'Gemini CLI', folder: '.gemini/plans' },
  { id: 'copilot-chat', name: 'GitHub Copilot', folder: '~/.copilot/session-state' },
  { id: 'grok', name: 'Grok', folder: '~/.grok/sessions' },
  { id: 'junie', name: 'Junie', folder: '.junie/plans' },
  { id: 'kilo-cli', name: 'Kilo Code', folder: '.kilo/plans' },
  { id: 'kimi-cli', name: 'Kimi Code', folder: '~/.kimi-code/sessions' },
  { id: 'kiro-cli', name: 'Kiro', folder: '.kiro/specs' },
  { id: 'mux', name: 'Mux', folder: '~/.mux/plans' },
  { id: 'omp', name: 'omp (oh-my-pi)', folder: '~/.omp/agent/sessions' },
  { id: 'opencode', name: 'OpenCode', folder: '~/.local/share/opencode' },
  { id: 'oh-my-opencode', name: 'Oh My OpenCode', folder: '.sisyphus/plans' },
  { id: 'plannotator', name: 'Plannotator', folder: '~/.plannotator' },
  { id: 'qwen-code', name: 'Qwen Code', folder: '~/.qwen/plans' },
  { id: 't3-code', name: 'T3 Code', folder: '~/.t3' },
  { id: 'windsurf', name: 'Windsurf', folder: '~/.windsurf/plans' },
];

/** Windsurf ships as Devin Desktop too; set after its name, outside the button. */
export const INDEXED_AGENTS_TAIL = ' / Devin Desktop';

export function agentName(id: string): string {
  return INDEXED_AGENTS.find((a) => a.id === id)?.name ?? id;
}

export const BILLING_PLANS = {
  monthly: { price: '$7', period: 'a month to share.' },
  yearly: { price: '$69', period: 'a year to share.' },
} as const;

export function billingPlan(yearly: boolean) {
  return yearly ? BILLING_PLANS.yearly : BILLING_PLANS.monthly;
}

/** Answers mark inline code with backticks. */
export const FAQ_ITEMS = [
  {
    q: 'What is Agendex?',
    a: 'An index of the plans and sessions your coding agents write. Search them, read them, trace them to commits, and optionally sync them to the cloud.',
  },
  {
    q: 'Which agents work?',
    a: '22 out of the box, including Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot, Kiro, OpenCode and T3 Code. Point Agendex at any other folder with `agendex add-dir`.',
  },
  {
    q: 'Does my data leave my machine?',
    a: 'Not unless you turn on sync. Synced plans go to your cloud account, hosted by us or by you, and stay private until you share one.',
  },
  {
    q: 'Can I start local and move to Cloud later?',
    a: 'Yes. Run `agendex login` and `agendex start`. Your local plans sync. There is no migration.',
  },
  {
    q: 'Do I have to pay?',
    a: 'No. Agendex is free and MIT licensed, including the cloud stack if you self-host it. Only our hosted cloud costs money: $7 a month or $69 a year.',
  },
  {
    q: 'How does sync work?',
    a: 'The CLI daemon watches the same agents and folders, skips unchanged files, and pushes updates to your account. Local files are never moved. Check on it with `agendex status`.',
  },
  {
    q: 'Is there a desktop app?',
    a: 'Yes, free on macOS and Windows, no account needed. It bundles the local server and the dashboard; sign in to add the cloud. The Windows build is not code-signed yet, so SmartScreen warns on first run.',
  },
] as const;

/** Anchors the page owns; deep links to these land after layout settles. */
export const LANDING_ANCHORS = ['#features', '#pricing', '#faq', '#install'] as const;

export const MENU_ITEMS = [
  { href: '#features', label: 'Features', desc: 'Search, trace, ask, add.' },
  { href: '#pricing', label: 'Pricing', desc: '$0 local. $7 a month to share.' },
  { href: '#faq', label: 'Questions', desc: 'Seven answers.' },
  { href: '/download', label: 'Download', desc: 'macOS, Linux and Windows.' },
  { href: '/docs', label: 'Docs', desc: 'Commands and setup.' },
  { href: '/changelog', label: 'Changelog', desc: 'What shipped.' },
  { href: '/tools', label: 'Stack', desc: '' },
] as const;
