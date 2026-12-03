import type { Plan } from '@agendex/web';
import { useState } from 'react';
import { CommentThread } from './CommentThread.tsx';

/**
 * Shown above the upgrade prompt when an owner whose subscription has lapsed
 * selects one of their plans: sharing and comments need a subscription, but
 * revoking links and deleting comments is cleanup and must stay reachable.
 */
export function LapsedPlanCleanup({
  plan,
  onManageShareLinks,
}: {
  plan: Plan;
  onManageShareLinks: () => void;
}) {
  const [showComments, setShowComments] = useState(false);
  const buttonClass =
    'py-1.5 px-3 text-[12px] font-medium font-[inherit] rounded-lg border border-border bg-transparent text-secondary cursor-pointer';

  return (
    <section className="mx-auto w-full max-w-[720px] px-6 pt-8" aria-label="Manage this plan">
      <div className="rounded-xl border border-border bg-surface p-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-tertiary">
          Selected plan
        </p>
        <h2 className="mt-1 truncate text-[15px] font-semibold text-text" title={plan.title}>
          {plan.title}
        </h2>
        <p className="mt-1 text-[12.5px] leading-[1.5] text-tertiary">
          Your hosted cloud subscription has lapsed, so this plan's share links are paused. You can
          still revoke them, delete comments, or delete the plan from the sidebar.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={buttonClass} onClick={onManageShareLinks}>
            Manage share links
          </button>
          <button
            type="button"
            className={buttonClass}
            aria-expanded={showComments}
            onClick={() => setShowComments((shown) => !shown)}
          >
            {showComments ? 'Hide comments' : 'Show comments'}
          </button>
        </div>
        {showComments && <CommentThread planId={plan.id} isOwner readOnly className="mt-5" />}
      </div>
    </section>
  );
}
