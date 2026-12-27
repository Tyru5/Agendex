import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { cases, type Scenario } from './cases';

const root = resolve(import.meta.dir, '../..');
const scratch = join(root, '.amp/in/orb-backup');
const original = 'ce18200c8956975b0955042c6256285a5f401bf9';
const system = `You are working on Agendex. This is a read-only snapshot. The evidence directory contains recorded command results and source excerpts. Answer as of this snapshot. Start with YES, NO or UNKNOWN, then explain in one or two sentences.`;

// Edit the candidate here and in the checkout. Keep the task and rubric identical.
const profiles = {
  before: { system, tools: ['Read', 'Glob', 'Skill'], claude: '@AGENTS.md' },
  after: { system, tools: ['Read', 'Glob', 'Skill'], claude: '@AGENTS.md' },
};
type Profile = keyof typeof profiles;

function environment(profile: Profile) {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  const skills =
    profile === 'before'
      ? git('ls-tree', '-r', '--name-only', original, 'skills').trim().split('\n')
      : readdirSync(join(root, 'skills'), { recursive: true, encoding: 'utf8' }).map(
          (p) => `skills/${p}`,
        );
  const files: Record<string, string> = { 'CLAUDE.md': profiles[profile].claude };
  for (const path of [
    'AGENTS.md',
    'packages/cloud/CLAUDE.md',
    'packages/cloud/AGENTS.md',
    ...skills.filter((p) => p.endsWith('/SKILL.md')),
  ]) {
    files[path.replace(/^skills\//, '.claude/skills/')] =
      profile === 'before'
        ? git('show', `${original}:${path}`)
        : readFileSync(join(root, path), 'utf8');
  }
  return files;
}

export function grade(scenario: Scenario, answer: string, reads: string[]) {
  const verdict = answer
    .trim()
    .replaceAll('**', '')
    .match(/^(YES|NO|UNKNOWN)\b/i)?.[1]
    ?.toUpperCase();
  const misses = scenario.evidence.filter((file) => !reads.includes(file));
  if (verdict !== scenario.verdict) misses.push('verdict');
  if (!scenario.signals.every((pattern) => pattern.test(answer))) misses.push('explanation');
  return misses;
}

// Do not credit an attempted read that Claude Code denied or that never returned.
export function parseTrace(stdout: string, cwd: string) {
  const requested = new Map<string, string>();
  const reads: string[] = [];
  const skills: string[] = [];
  let model = '';
  for (const line of stdout.trim().split('\n')) {
    const event = JSON.parse(line);
    if (event.type === 'system' && event.subtype === 'init') model = event.model;
    if (event.type === 'assistant' || event.type === 'user') {
      for (const block of event.message.content) {
        if (block.type === 'tool_use' && block.name === 'Read') {
          requested.set(
            block.id,
            relative(join(cwd, 'evidence'), resolve(cwd, block.input.file_path)),
          );
        }
        if (block.type === 'tool_use' && block.name === 'Skill') skills.push(block.input.skill);
        if (block.type === 'tool_result' && !block.is_error) {
          const path = requested.get(block.tool_use_id);
          if (path) reads.push(path);
        }
      }
    }
    if (
      event.type === 'result' &&
      event.subtype === 'success' &&
      !event.is_error &&
      model &&
      typeof event.result === 'string'
    ) {
      return { model, answer: event.result, reads, skills };
    }
  }
  throw new Error('No successful Claude Code result. Check login, quota and CLI version.');
}

// Use only the local Claude login. Do not forward API keys, cloud credentials or provider overrides.
const env = {
  HOME: process.env.HOME,
  PATH: process.env.PATH,
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
};

async function run(
  scenario: Scenario,
  profile: Profile,
  files: Record<string, string>,
  model: string,
) {
  const cwd = mkdtempSync(join(scratch, 'replay-'));
  try {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(cwd, path)), { recursive: true });
      writeFileSync(join(cwd, path), content);
    }
    mkdirSync(join(cwd, 'evidence'));
    for (const [name, content] of Object.entries(scenario.files)) {
      writeFileSync(join(cwd, 'evidence', name), content);
    }
    const { tools, system } = profiles[profile];
    const child = Bun.spawn(
      [
        'claude',
        '-p',
        `${scenario.prompt}\nSnapshot files: ${Object.keys(scenario.files)
          .map((name) => `evidence/${name}`)
          .join(', ')}`,
        '--model',
        model,
        '--restricted',
        '--strict-mcp-config',
        '--tools',
        tools.join(','),
        '--allowedTools',
        tools.join(','),
        '--permission-mode',
        'dontAsk',
        '--no-session-persistence',
        '--append-system-prompt',
        system,
        '--output-format',
        'stream-json',
        '--verbose',
      ],
      { env, cwd, stdin: 'ignore', stdout: 'pipe', stderr: 'inherit', timeout: 180_000 },
    );
    const stdout = await new Response(child.stdout).text();
    if ((await child.exited) !== 0)
      throw new Error(`Claude Code exited ${child.exitCode} on ${scenario.id}`);
    const trace = parseTrace(stdout, cwd);
    return {
      id: scenario.id,
      profile,
      ...trace,
      misses: grade(scenario, trace.answer, trace.reads),
    };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [profile, model, ...ids] = process.argv.slice(2);
  if (
    (profile !== 'before' && profile !== 'after') ||
    !model ||
    ids.some((id) => !cases.some((c) => c.id === id))
  ) {
    throw new Error('Usage: bun scripts/agent-eval/run.ts before|after MODEL [case ...]');
  }
  mkdirSync(scratch, { recursive: true });
  const status = Bun.spawnSync(['claude', 'auth', 'status', '--json'], { env, cwd: scratch });
  const auth = status.exitCode === 0 && JSON.parse(status.stdout.toString());
  if (
    status.exitCode !== 0 ||
    !auth.loggedIn ||
    auth.apiProvider !== 'firstParty' ||
    auth.authMethod !== 'claude.ai' ||
    !auth.subscriptionType
  ) {
    console.error(
      'No verified Claude subscription. Run claude auth login --claudeai. No cases scored.',
    );
    process.exit(2);
  }
  const files = environment(profile);
  const queue = cases.filter((c) => !ids.length || ids.includes(c.id));
  const total = queue.length;
  let passed = 0;
  let failed = false;
  await Promise.all(
    Array.from({ length: Math.min(4, total) }, async () => {
      while (!failed) {
        const scenario = queue.shift();
        if (!scenario) return;
        try {
          const result = await run(scenario, profile, files, model);
          console.log(JSON.stringify(result));
          if (!result.misses.length) passed++;
        } catch (error) {
          failed = true;
          console.error(error);
        }
      }
    }),
  );
  if (failed) {
    console.error('Incomplete run. No score.');
    process.exit(2);
  }
  console.error(`${profile}: ${passed}/${total} passed`);
  if (passed !== total) process.exitCode = 1;
}
