import { commitUrl } from '@agendex/shared/git-forge';
import {
  type PlanReceipt,
  type PlanReceiptCommit,
  type PlanReceiptDrift,
  summarizePlanReceipt,
} from '@agendex/shared/receipts';
import { useId, useState } from 'react';
import {
  formatReceiptCounts,
  formatReceiptDrift,
  RECEIPT_CONFIDENCE_LABEL,
  RECEIPT_STATUS_LABEL,
  receiptUnavailableMessage,
} from '../lib/plan-receipt-format.ts';
import { timeAgo } from '../lib/time-ago.ts';
import type { PlanPathOpenResult } from './PlanPathContext.tsx';
import { ReceiptStatusIcon } from './ReceiptStatusIcon.tsx';

type FileGroup = { key: keyof PlanReceipt['files']; label: string; openable: boolean };

const FILE_GROUPS: FileGroup[] = [
  { key: 'changed', label: 'Changed as planned', openable: true },
  { key: 'uncommitted', label: 'Uncommitted', openable: true },
  { key: 'untouched', label: 'Not touched yet', openable: true },
  { key: 'unplanned', label: 'Changed outside the plan', openable: true },
  { key: 'missing', label: 'Missing', openable: false },
];

function ChevronIcon() {
  return (
    <svg
      aria-hidden="true"
      width="12"
      height="12"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="plan-receipt-chevron"
    >
      <path d="M6 4l4 4-4 4" />
    </svg>
  );
}

function ReceiptFile({
  path,
  repoRoot,
  onOpenPath,
}: {
  path: string;
  repoRoot: string | undefined;
  onOpenPath: ((path: string) => Promise<PlanPathOpenResult>) | undefined;
}) {
  const [error, setError] = useState<string>();
  if (!onOpenPath) {
    return (
      <li className="plan-receipt-file">
        <code>{path}</code>
      </li>
    );
  }
  // Receipt paths are repo-relative; the open flow checks absolute paths against the workspace.
  const target = repoRoot ? `${repoRoot.replace(/[\\/]+$/, '')}/${path}` : path;
  return (
    <li className="plan-receipt-file">
      <button
        type="button"
        className="plan-receipt-file-open"
        title={`Open ${path}`}
        onClick={async () => {
          setError(undefined);
          const result = await onOpenPath(target);
          if (!result.ok) setError(result.error ?? 'Could not open this file');
        }}
      >
        <code>{path}</code>
      </button>
      {error && <span className="plan-receipt-file-error">{error}</span>}
    </li>
  );
}

type CommitItem = Pick<
  PlanReceiptCommit,
  'sha' | 'subject' | 'authorName' | 'committedAt' | 'onDefaultBranch'
>;

function CommitList({
  receipt,
  commits,
  omitted,
}: {
  receipt: PlanReceipt;
  commits: readonly CommitItem[];
  omitted: number;
}) {
  const branch = receipt.defaultBranch?.replace(/^origin\//, '');
  return (
    <>
      <ol className="plan-receipt-commits">
        {commits.map((commit) => {
          const url = commitUrl(receipt.repo, commit.sha);
          const body = (
            <>
              <code className="plan-receipt-sha">{commit.sha.slice(0, 7)}</code>
              <span className="plan-receipt-commit-subject">{commit.subject}</span>
            </>
          );
          return (
            <li key={commit.sha} className="plan-receipt-commit">
              {url ? (
                <a
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="plan-receipt-commit-body plan-receipt-commit-link"
                >
                  {body}
                </a>
              ) : (
                <span className="plan-receipt-commit-body">{body}</span>
              )}
              <span className="plan-receipt-commit-meta">
                <time dateTime={commit.committedAt} title={commit.authorName}>
                  {timeAgo(commit.committedAt)}
                </time>
                {commit.onDefaultBranch && (
                  <span className="plan-receipt-on-branch">On {branch ?? 'main'}</span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      {omitted > 0 && (
        <p className="plan-receipt-more">
          {omitted} older commit{omitted === 1 ? '' : 's'} not shown
        </p>
      )}
    </>
  );
}

/** What changed under the plan since it was written, for deciding whether to resume it. */
function DriftDetail({
  receipt,
  drift,
  onOpenPath,
}: {
  receipt: PlanReceipt;
  drift: PlanReceiptDrift;
  onOpenPath: ((path: string) => Promise<PlanPathOpenResult>) | undefined;
}) {
  const branch = receipt.defaultBranch?.replace(/^origin\//, '') ?? 'main';
  const branchCommits = drift.defaultBranchCommits;
  // While the window is open, every commit to these files counts as the plan's own work.
  const quiet =
    receipt.window.end !== undefined &&
    drift.commits.length === 0 &&
    drift.changedFiles.length === 0 &&
    drift.removedFiles.length === 0;
  const notes = [
    branchCommits !== undefined &&
      `${branchCommits} commit${branchCommits === 1 ? '' : 's'} from any work reached ${branch}`,
    quiet && "No commits after this plan's window changed its files",
  ].filter((note): note is string => Boolean(note));
  if (notes.length === 0 && drift.commits.length === 0) return null;
  return (
    <div className="plan-receipt-group plan-receipt-drift">
      <h3 className="plan-receipt-group-title">Since this plan was written</h3>
      {notes.length > 0 && (
        <ul className="plan-receipt-reasons">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      {drift.removedFiles.length > 0 && (
        <>
          <h4 className="plan-receipt-group-title">
            No longer exists <span>{drift.removedFiles.length}</span>
          </h4>
          <ul className="plan-receipt-files">
            {drift.removedFiles.map((path) => (
              <ReceiptFile
                key={path}
                path={path}
                repoRoot={receipt.repoRoot}
                onOpenPath={undefined}
              />
            ))}
          </ul>
        </>
      )}
      {drift.changedFiles.length > 0 && (
        <>
          <h4 className="plan-receipt-group-title">
            Changed by later work <span>{drift.changedFiles.length}</span>
          </h4>
          <ul className="plan-receipt-files">
            {drift.changedFiles.map((path) => (
              <ReceiptFile
                key={path}
                path={path}
                repoRoot={receipt.repoRoot}
                onOpenPath={onOpenPath}
              />
            ))}
          </ul>
        </>
      )}
      {drift.commits.length > 0 && (
        <>
          <h4 className="plan-receipt-group-title">
            Later commits <span>{drift.commits.length + drift.omittedCommitCount}</span>
          </h4>
          <CommitList
            receipt={receipt}
            commits={drift.commits}
            omitted={drift.omittedCommitCount}
          />
        </>
      )}
    </div>
  );
}

function ReceiptDetail({
  receipt,
  onOpenPath,
}: {
  receipt: PlanReceipt;
  onOpenPath: ((path: string) => Promise<PlanPathOpenResult>) | undefined;
}) {
  // Drift helps decide whether to resume; a landed plan is done.
  const showDrift = receipt.status !== 'landed' && receipt.drift !== undefined;
  const removed = new Set(receipt.drift?.removedFiles);
  const laterChanged = new Set(receipt.drift?.changedFiles);
  return (
    <>
      {receipt.reasons.length > 0 && (
        <ul className="plan-receipt-reasons">
          {receipt.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}

      {receipt.commits.length > 0 && (
        <div className="plan-receipt-group">
          <h3 className="plan-receipt-group-title">
            Commits <span>{receipt.commits.length + receipt.omittedCommitCount}</span>
          </h3>
          <CommitList
            receipt={receipt}
            commits={receipt.commits}
            omitted={receipt.omittedCommitCount}
          />
        </div>
      )}

      {FILE_GROUPS.map(({ key, label, openable }) => {
        // Files later work deleted or changed are shown under drift, not as missing or untouched.
        const files =
          key === 'missing' && showDrift
            ? receipt.files.missing.filter((path) => !removed.has(path))
            : key === 'untouched' && showDrift
              ? receipt.files.untouched.filter((path) => !laterChanged.has(path))
              : receipt.files[key];
        if (files.length === 0) return null;
        return (
          <div key={key} className="plan-receipt-group">
            <h3 className="plan-receipt-group-title">
              {label} <span>{files.length}</span>
            </h3>
            <ul className="plan-receipt-files">
              {files.map((path) => (
                <ReceiptFile
                  key={path}
                  path={path}
                  repoRoot={receipt.repoRoot}
                  onOpenPath={openable && !removed.has(path) ? onOpenPath : undefined}
                />
              ))}
            </ul>
          </div>
        );
      })}

      {showDrift && receipt.drift && (
        <DriftDetail receipt={receipt} drift={receipt.drift} onOpenPath={onOpenPath} />
      )}
    </>
  );
}

export function PlanReceiptSection({
  receipt,
  loading = false,
  onOpenPath,
}: {
  receipt: PlanReceipt | null | undefined;
  loading?: boolean;
  /** Opens a local file through the plan's open-in flow; omitted when unavailable. */
  onOpenPath?: (path: string) => Promise<PlanPathOpenResult>;
}) {
  const [expanded, setExpanded] = useState(false);
  const detailId = useId();

  if (!receipt) {
    return loading ? (
      <p className="plan-receipt-quiet" aria-busy="true">
        Checking git history…
      </p>
    ) : null;
  }

  if (receipt.status === 'unavailable') {
    const message = receiptUnavailableMessage(receipt.unavailableReason);
    return message ? <p className="plan-receipt-quiet">{message}</p> : null;
  }

  const summary = summarizePlanReceipt(receipt);
  const timing = receipt.landedAt
    ? `Landed ${timeAgo(receipt.landedAt)}`
    : receipt.lastActivityAt
      ? `Last commit ${timeAgo(receipt.lastActivityAt)}`
      : undefined;
  const meta = [
    receipt.confidence && RECEIPT_CONFIDENCE_LABEL[receipt.confidence],
    formatReceiptCounts(summary),
    timing,
    receipt.status !== 'landed' && formatReceiptDrift(receipt.drift),
  ].filter(Boolean);

  return (
    <section className="plan-receipt" data-status={receipt.status} aria-label="Plan receipt">
      <button
        type="button"
        className="plan-receipt-summary"
        aria-expanded={expanded}
        aria-controls={detailId}
        onClick={() => setExpanded((current) => !current)}
      >
        <ChevronIcon />
        <span className="plan-receipt-title">Receipt</span>
        <span className="plan-receipt-status">
          <ReceiptStatusIcon status={receipt.status} />
          {RECEIPT_STATUS_LABEL[receipt.status]}
        </span>
        <span className="plan-receipt-meta">{meta.join(' · ')}</span>
      </button>
      <div id={detailId} className="plan-receipt-detail" hidden={!expanded}>
        {expanded && <ReceiptDetail receipt={receipt} onOpenPath={onOpenPath} />}
      </div>
    </section>
  );
}
