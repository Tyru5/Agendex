import { formatViewCount } from '@agendex/web';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { useMutation, useQuery } from 'convex/react';
import { useEffect } from 'react';
import { timeAgo } from '../lib/formatTime.ts';

export function EyeIcon({ size = 13, className }: { size?: number; className?: string }) {
  return (
    <svg
      aria-hidden
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={1.6}
      stroke="currentColor"
      width={size}
      height={size}
      className={className}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z"
      />
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
    </svg>
  );
}

/**
 * Records one dashboard view of a cloud plan (owner or workspace member) and
 * shows the plan's view count. The server dedupes repeat opens per viewer.
 */
export function PlanViewCount({ planId }: { planId: string }) {
  const id = planId as Id<'plans'>;
  const recordView = useMutation(api.planViews.recordPlanView);
  const stats = useQuery(api.planViews.getPlanViewStats, { planId: id });

  useEffect(() => {
    void recordView({ planId: id }).catch(() => {
      // Counting is best-effort; never surface it as a viewer error.
    });
  }, [id, recordView]);

  if (!stats) return null;
  const breakdown = [
    `Owner: ${stats.ownerViews}`,
    `Workspace: ${stats.workspaceViews}`,
    `Share links: ${stats.shareViews}`,
    `Unique viewers: ${stats.uniqueViewers}`,
    stats.lastViewedAt !== null ? `Last viewed ${timeAgo(stats.lastViewedAt)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const ownerOnly = stats.totalViews === stats.ownerViews;

  return (
    <span
      className="plan-view-count"
      title={breakdown}
      aria-label={`${formatViewCount(stats.totalViews)}. ${breakdown}`}
    >
      <EyeIcon />
      {formatViewCount(stats.totalViews)}
      {!ownerOnly && stats.uniqueViewers > 1 && (
        <span className="plan-view-count-unique">· {stats.uniqueViewers} people</span>
      )}
    </span>
  );
}
