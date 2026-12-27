/** Compact checklist progress that can travel with plan list rows instead of full content. */
export type PlanChecklistSummary = {
  total: number;
  completed: number;
  nextStep?: string;
};

export type PlanChecklist = PlanChecklistSummary & {
  remaining: number;
};

function cleanTaskLabel(value: string): string {
  return value
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)]\([^)]+\)/g, '$1')
    .replace(/[*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Match the line break, then only indentation, so blank lines aren't rescanned from every start.
// Separators may still span lines. Both callers already trim the label.
const TASK_PATTERN =
  /(?:^|[\r\n\u2028\u2029])[^\S\r\n\u2028\u2029]*(?:[-*+]|\d+[.)])\s+\[([ xX])]\s+(.+)/g;

/**
 * `content` with fenced code blocks blanked out. A fence may be indented or open on a list item, a
 * closing fence may be longer than its opener, and a backtick fence's info string has no backticks.
 */
function withoutFencedCode(content: string): string {
  if (!/```|~~~/.test(content)) return content;
  let fence: { char: string; length: number } | null = null;
  return content
    .split(/\r?\n/)
    .map((line) => {
      if (fence) {
        const marker = /^\s*(`{3,}|~{3,})\s*$/.exec(line)?.[1];
        if (marker?.[0] === fence.char && marker.length >= fence.length) fence = null;
        return '';
      }
      // A fence may open right after a list marker, as in "- ```md".
      const open = /^\s*(?:(?:[-*+]|\d+[.)])\s+)?(`{3,}|~{3,})(.*)$/.exec(line);
      const marker = open?.[1];
      if (!marker || (marker[0] === '`' && open[2]?.includes('`'))) return line;
      fence = { char: marker[0] as string, length: marker.length };
      return '';
    })
    .join('\n');
}

/**
 * Unchecked Markdown task items in document order, as their original Markdown so code spans and
 * paths survive. Tasks inside fenced code blocks are examples, not work, and are skipped.
 */
export function uncheckedPlanTasks(content: string): string[] {
  if (!content.includes('[ ]')) return [];
  const tasks: string[] = [];
  for (const match of withoutFencedCode(content).matchAll(TASK_PATTERN)) {
    if (match[1]?.toLowerCase() === 'x') continue;
    const label = match[2]?.trim();
    if (label) tasks.push(label);
  }
  return tasks;
}

/** Counts Markdown task items and returns the first unchecked task as the next step. */
export function extractPlanChecklist(content: string): PlanChecklist {
  // A single-character search skips even the marker regex for plain prose.
  if (!content.includes('[') || !/\[[ xX]]/.test(content)) {
    return { total: 0, completed: 0, remaining: 0, nextStep: undefined };
  }
  let total = 0;
  let completed = 0;
  let nextStep: string | undefined;

  for (const match of content.matchAll(TASK_PATTERN)) {
    total++;
    const isCompleted = match[1]?.toLowerCase() === 'x';
    if (isCompleted) {
      completed++;
      continue;
    }
    if (!nextStep) {
      const label = cleanTaskLabel(match[2] ?? '');
      if (label) nextStep = label;
    }
  }

  return {
    total,
    completed,
    remaining: Math.max(0, total - completed),
    nextStep,
  };
}

/** Expands a transported summary back into full checklist progress. */
export function checklistFromSummary(summary: PlanChecklistSummary): PlanChecklist {
  return {
    total: summary.total,
    completed: summary.completed,
    remaining: Math.max(0, summary.total - summary.completed),
    nextStep: summary.nextStep,
  };
}
