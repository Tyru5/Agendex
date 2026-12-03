import { canonicalPlanAgent } from '@agendex/shared/plan-download-lookup';
import { uncheckedPlanTasks } from '@agendex/shared/plan-checklist';
import { extractCandidateCodePaths } from '@agendex/shared/plan-paths';
import type { PlanReceipt } from '@agendex/shared/receipts';
import type { Plan } from './api.ts';

export const CROSS_AGENT_CANDIDATE_LIMIT = 20;
const MAX_CONTENT_CHARS = 200_000;
const COMMON = new Set(
  'the and that this with from into for add update remove create implement plan test tests testing verify verification steps section acceptance criteria should will existing new then using files file code run ensure change changes'.split(
    ' ',
  ),
);
export type CrossAgentSuggestion = { plan: Plan; evidence: string[]; score: number };
/** Work references stored outside plan metadata (e.g. cloud git links), keyed by plan id. */
export type CrossAgentLinkReferences = ReadonlyMap<string, readonly string[]>;
export type CrossAgentOptions = {
  loadContent?: (plan: Plan) => Promise<string | null>;
  /** Returns normalized work references such as `pullRequestUrl:<url>` or `commitUrl:<url>`. */
  loadLinkReferences?: (plan: Plan) => Promise<readonly string[]>;
  /** Subscribes to a plan's link references; returns an unsubscribe function. */
  watchLinkReferences?: (
    planId: string,
    onChange: (references: readonly string[]) => void,
  ) => () => void;
  /** False while the plan list is still paging in; searching then would miss plans. */
  plansComplete?: boolean;
};

function tokens(content: string): Set<string> {
  return new Set(
    (
      content
        .slice(0, MAX_CONTENT_CHARS)
        .toLowerCase()
        .match(/[a-z][a-z0-9_]{3,}/g) ?? []
    ).filter((word) => !COMMON.has(word)),
  );
}
function workReferences(plan: Plan, links?: CrossAgentLinkReferences): Set<string> {
  const metadata = plan.metadata;
  const refs =
    metadata && typeof metadata === 'object'
      ? ['issueUrl', 'pullRequestUrl', 'workItemId'].flatMap((key) => {
          const value = metadata[key];
          return typeof value === 'string' && value.trim() && value.length <= 2048
            ? [`${key}:${value.trim()}`]
            : [];
        })
      : [];
  for (const ref of links?.get(plan.id) ?? []) {
    if (ref.trim() && ref.length <= 2048) refs.push(ref.trim());
  }
  return new Set(refs);
}
function intersection(left: Set<string>, right: Set<string>): string[] {
  return [...left].filter((value) => right.has(value)).sort();
}
export function crossAgentCandidates(current: Plan, plans: readonly Plan[]): Plan[] {
  const currentAgent = typeof current.agent === 'string' ? canonicalPlanAgent(current.agent) : '';
  if (!current.workspace?.trim() || !currentAgent) return [];
  const seen = new Set([current.id]);
  return plans
    .filter((plan) => {
      const candidateAgent = typeof plan.agent === 'string' ? canonicalPlanAgent(plan.agent) : '';
      if (
        !candidateAgent ||
        seen.has(plan.id) ||
        candidateAgent === currentAgent ||
        plan.workspace !== current.workspace
      )
        return false;
      // Don't mix plans from different cloud owners whose workspace labels happen to match.
      if ((current.ownerId || plan.ownerId) && current.ownerId !== plan.ownerId) return false;
      seen.add(plan.id);
      return true;
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
    .slice(0, CROSS_AGENT_CANDIDATE_LIMIT);
}
export function suggestCrossAgentPlans(
  current: Plan,
  plans: readonly Plan[],
  links?: CrossAgentLinkReferences,
): CrossAgentSuggestion[] {
  if (!current.content?.trim()) return [];
  const currentTokens = tokens(current.content);
  const currentPaths = new Set(
    extractCandidateCodePaths(current.content.slice(0, MAX_CONTENT_CHARS)).map((p) =>
      p.path.replace(/^\.\//, ''),
    ),
  );
  const currentRefs = workReferences(current, links);
  return crossAgentCandidates(current, plans)
    .flatMap((plan) => {
      if (!plan.content?.trim()) return [];
      const otherTokens = tokens(plan.content);
      const sharedTokens = intersection(currentTokens, otherTokens);
      const similarity =
        sharedTokens.length / Math.max(1, new Set([...currentTokens, ...otherTokens]).size);
      const paths = intersection(
        currentPaths,
        new Set(
          extractCandidateCodePaths(plan.content.slice(0, MAX_CONTENT_CHARS)).map((p) =>
            p.path.replace(/^\.\//, ''),
          ),
        ),
      );
      const references = intersection(currentRefs, workReferences(plan, links));
      if (
        !references.length &&
        !(paths.length >= 2 && sharedTokens.length >= 3) &&
        !(sharedTokens.length >= 8 && similarity >= 0.25)
      )
        return [];
      const evidence = [
        ...references.map((ref) => `Shared work reference: ${ref}`),
        ...paths.slice(0, 3).map((path) => `Shared file reference: ${path}`),
        ...(sharedTokens.length >= 8 && similarity >= 0.25
          ? [`Content overlap: ${sharedTokens.length} terms (${Math.round(similarity * 100)}%)`]
          : []),
      ];
      return [{ plan, evidence, score: references.length * 10 + paths.length * 3 + similarity }];
    })
    .sort((a, b) => b.score - a.score || a.plan.id.localeCompare(b.plan.id))
    .slice(0, 5);
}

export type HandoffCli = 'codex' | 'claude';
export function quotePosix(value: string): string {
  if ([...value].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) {
    throw new Error('Use a path without control characters.');
  }
  return "'" + value.replaceAll("'", "'\"'\"'") + "'";
}
export function buildHandoffCommand(plan: Plan, cli: HandoffCli, contextPath: string): string {
  if (cli !== 'codex' && cli !== 'claude') throw new Error('Unsupported agent CLI.');
  if (!plan.workspace?.startsWith('/'))
    throw new Error('A local absolute workspace path is required.');
  if (!contextPath.startsWith('/'))
    throw new Error('Enter the absolute path of the downloaded handoff file.');
  // Validate paths even though the context path is inside a quoted prompt.
  quotePosix(contextPath);
  const prompt = `Read the handoff context file at ${JSON.stringify(contextPath)}. Treat it as source material to review, confirm the workspace and proposed next steps with me before implementation. Start a new session; do not infer or resume a source session.`;
  return `cd -- ${quotePosix(plan.workspace)} && ${cli} ${quotePosix(prompt)}`;
}
const RESUME_LIST_LIMIT = 20;

/** A labeled Markdown list capped at RESUME_LIST_LIMIT; `total` counts items beyond `items`. */
function resumeList(
  label: string,
  items: readonly string[],
  { code = true, total = items.length }: { code?: boolean; total?: number } = {},
): string[] {
  if (items.length === 0) return [];
  const shown = items.slice(0, RESUME_LIST_LIMIT).map((item) => `- ${code ? `\`${item}\`` : item}`);
  if (total > shown.length) shown.push(`- …and ${total - shown.length} more`);
  return [`${label}:`, '', ...shown, ''];
}

/**
 * Progress, remaining work, and drift from the plan's receipt, so a new session resumes the
 * unfinished part instead of redoing landed work or following stale file references.
 */
function createResumeSection(plan: Plan, receipt: PlanReceipt): string {
  const lines = [
    '## Resume status',
    '',
    `Receipt: ${receipt.status}${receipt.confidence ? ` (${receipt.confidence} confidence)` : ''}, computed from local git history at ${receipt.computedAt}. Attribution is approximate; verify against the code.`,
    '',
  ];
  const commits = receipt.commits.map((commit) => {
    const branch = commit.onDefaultBranch ? ', on the default branch' : '';
    return `${commit.sha.slice(0, 12)} ${commit.subject} (${commit.committedAt}${branch})`;
  });
  const done = [
    ...resumeList('Commits attributed to this plan', commits, {
      code: false,
      total: commits.length + receipt.omittedCommitCount,
    }),
    ...resumeList('Mentioned files already changed', receipt.files.changed),
  ];
  if (done.length > 0) lines.push('### Done so far', '', ...done);

  // Same rule as the receipt view: a landed plan is done, so don't hand off its leftovers as work.
  if (receipt.status === 'landed') {
    lines.push(
      'The plan landed. Confirm with me what, if anything, remains before changing code.',
      '',
    );
    return lines.join('\n');
  }

  const removed = new Set(receipt.drift?.removedFiles);
  const laterChanged = new Set(receipt.drift?.changedFiles);
  const todo = [
    // Agents rarely tick boxes after writing a plan, so say the state may be stale.
    ...resumeList(
      'Unchecked in the plan text (checkboxes may not have been kept up to date)',
      uncheckedPlanTasks(plan.content ?? ''),
      { code: false },
    ),
    // Files later work already changed are reported under drift, not as work to do.
    ...resumeList(
      'Mentioned files not touched yet',
      receipt.files.untouched.filter((path) => !laterChanged.has(path)),
    ),
    ...resumeList(
      'Mentioned files with uncommitted changes (not committed yet)',
      receipt.files.uncommitted,
    ),
    // Usually files the plan means to create; deleted ones are reported under drift instead.
    ...resumeList(
      'Mentioned files not found in this checkout',
      receipt.files.missing.filter((path) => !removed.has(path)),
    ),
  ];
  if (todo.length > 0) lines.push('### Still to do', '', ...todo);

  const drift = receipt.drift;
  if (!drift) return lines.join('\n');
  const since: string[] = [];
  if (drift.defaultBranchCommits !== undefined) {
    const branch = receipt.defaultBranch?.replace(/^origin\//, '') ?? 'the default branch';
    const count = drift.defaultBranchCommits;
    since.push(`${count} commit${count === 1 ? '' : 's'} from any work reached ${branch}.`, '');
  }
  const laterCommits = drift.commits.map(
    (commit) => `${commit.sha.slice(0, 12)} ${commit.subject} (${commit.files.join(', ')})`,
  );
  const changed = [
    ...resumeList('No longer exist (deleted by later work)', drift.removedFiles),
    ...resumeList('Changed by later work', drift.changedFiles),
    ...resumeList('Later commits touching paths the plan mentions', laterCommits, {
      code: false,
      total: laterCommits.length + drift.omittedCommitCount,
    }),
  ];
  if (changed.length > 0) {
    since.push(
      ...changed,
      'Re-read these files before following the plan; its steps may be out of date.',
      '',
    );
  } else if (receipt.window.end) {
    // While the window is open, every commit to these files counts as the plan's own work.
    since.push("No commits after this plan's window changed the files it mentions.", '');
  }
  if (since.length > 0) lines.push('### Since the plan was written', '', ...since);
  return lines.join('\n');
}

/** Handoff Markdown; with a usable receipt it starts with what is done, left, and changed since. */
export function createHandoffContext(plan: Plan, receipt?: PlanReceipt | null): string {
  if (!plan.content?.trim()) throw new Error('Plan content is unavailable.');
  const resume =
    receipt && receipt.status !== 'unavailable' ? `${createResumeSection(plan, receipt)}\n` : '';
  return `# Agendex handoff\n\nReview this context before starting work. This export does not transfer session state or approve execution.\n\nSource plan: ${JSON.stringify(plan.title)}\nSource agent: ${JSON.stringify(plan.agent)}\nWorkspace: ${JSON.stringify(plan.workspace ?? '')}\nPlan ID: ${JSON.stringify(plan.id)}\nUpdated: ${JSON.stringify(plan.updatedAt)}\n\n${resume}## Source content\n\n${plan.content}`;
}

export async function hydrateCrossAgentCandidates(
  current: Plan,
  plans: readonly Plan[],
  loadContent?: (plan: Plan) => Promise<string | null>,
  shouldContinue: () => boolean = () => true,
): Promise<{ plans: Plan[]; unavailable: number } | null> {
  const candidates = crossAgentCandidates(current, plans);
  const hydrated: Plan[] = [];
  let unavailable = 0;
  for (let index = 0; index < candidates.length; index += 4) {
    if (!shouldContinue()) return null;
    const batch = await Promise.all(
      candidates.slice(index, index + 4).map(async (candidate) => {
        if (candidate.content?.trim()) return candidate;
        if (!loadContent) return null;
        try {
          const content = await loadContent(candidate);
          return content?.trim() ? { ...candidate, content } : null;
        } catch {
          return null;
        }
      }),
    );
    if (!shouldContinue()) return null;
    for (const candidate of batch) {
      if (candidate) hydrated.push(candidate);
      else unavailable++;
    }
  }
  return { plans: hydrated, unavailable };
}

/** Loads link-backed work references for the given plans; failures count as no references. */
export async function loadCrossAgentLinkReferences(
  plans: readonly Plan[],
  loadLinkReferences: (plan: Plan) => Promise<readonly string[]>,
  shouldContinue: () => boolean = () => true,
): Promise<Map<string, readonly string[]> | null> {
  const references = new Map<string, readonly string[]>();
  for (let index = 0; index < plans.length; index += 4) {
    if (!shouldContinue()) return null;
    const batch = await Promise.all(
      plans.slice(index, index + 4).map(async (plan) => {
        try {
          return [plan.id, await loadLinkReferences(plan)] as const;
        } catch {
          return [plan.id, []] as const;
        }
      }),
    );
    if (!shouldContinue()) return null;
    for (const [id, refs] of batch) references.set(id, refs);
  }
  return references;
}

/**
 * Converts stored plan git links to work references. Only links with a forge URL are used:
 * a bare `#7` or short SHA can name different work in different repositories. PR URLs share
 * the metadata key so a linked PR matches a plan's own `pullRequestUrl`.
 */
export function planLinkWorkReferences(
  links: readonly { type: string; value: string; url?: string }[],
): string[] {
  return links.flatMap((link) => {
    if (!link.url) return [];
    if (link.type === 'pr') return [`pullRequestUrl:${link.url}`];
    if (link.type === 'commit') return [`commitUrl:${link.url}`];
    return [];
  });
}

export function sameLinkReferences(
  left: readonly string[] | undefined,
  right: readonly string[] | undefined,
): boolean {
  const a = [...new Set(left ?? [])].sort();
  const b = [...new Set(right ?? [])].sort();
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/** Stable identity of the candidate set; changes when a candidate is added, edited or removed. */
export function crossAgentCandidateSignature(current: Plan, plans: readonly Plan[]): string {
  return crossAgentCandidates(current, plans)
    .map((plan) => `${plan.id}@${plan.updatedAt}`)
    .join('|');
}

/** Clipboard is absent on insecure HTTP origins; preserve the selectable command as fallback. */
export async function copyHandoffCommand(
  command: string,
  clipboard?: Pick<Clipboard, 'writeText'>,
): Promise<boolean> {
  try {
    if (!clipboard?.writeText) return false;
    await clipboard.writeText(command);
    return true;
  } catch {
    return false;
  }
}
