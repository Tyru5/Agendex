import {
  AgentAvatarProvider,
  AgentIcon,
  buildPlanOutline,
  ExitFullscreenIcon,
  FullscreenIcon,
  getAgentLabel,
  planMarkdownComponents,
  planMarkdownRehypePlugins,
  planMarkdownRemarkPlugins,
  PlanOutline,
  SkeletonBlock,
  startViewTransition,
  useFullscreen,
} from '@agendex/web';
import { api } from '@convex/_generated/api';
import { useAction, useConvexAuth, useMutation, useQuery } from 'convex/react';
import { ConvexError } from 'convex/values';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useHotkey } from '@tanstack/react-hotkeys';
import Markdown from 'react-markdown';
import { planGitLinkUrl, shortCommit } from '@agendex/shared/git-forge';
import { PlanGitSection } from '@agendex/web';
import type { SharedPlanDto } from '@convex/sharedPlanDto';
import { CommentThread } from './CommentThread.tsx';
import { OUTLINE_PREF_STORAGE_KEY } from '../outlinePref.ts';
import { CommandPalette } from './command-palette/CommandPalette.tsx';
import { useLocation } from 'wouter';

const DASHBOARD_PATH = '/dashboard';
const MARKETING_PRICING_PATH = '/#pricing';

// Palette keystrokes shouldn't reparse the unchanged plan.
const SharedMarkdown = memo(Markdown);

function timeAgo(date: string | number): string {
  const diff = Date.now() - new Date(date).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} minute${mins !== 1 ? 's' : ''} ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs !== 1 ? 's' : ''} ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days !== 1 ? 's' : ''} ago`;
}

const SHARE_VISITOR_ID_KEY = 'agendex.shareVisitorId';
let fallbackVisitorId: string | null = null;

/** 32 hex chars; getRandomValues works on plain-HTTP origins, unlike randomUUID. */
function randomVisitorId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Stable anonymous id so one browser counts as one share viewer; never tied to an account. */
function shareVisitorId(): string {
  try {
    const existing = localStorage.getItem(SHARE_VISITOR_ID_KEY);
    if (existing && /^[A-Za-z0-9_-]{16,64}$/.test(existing)) return existing;
    const created = randomVisitorId();
    localStorage.setItem(SHARE_VISITOR_ID_KEY, created);
    return created;
  } catch {
    // Storage blocked: keep one id for this page's lifetime.
    fallbackVisitorId ??= randomVisitorId();
    return fallbackVisitorId;
  }
}

/** Stored git links only. Raw plan metadata never crosses the public share boundary. */
function SharedPlanGitLinks({
  planId,
  token,
  accessProof,
}: {
  planId: SharedPlanDto['_id'];
  token: string;
  accessProof?: string;
}) {
  const links = useQuery(api.planLinks.getLinks, {
    planId,
    token,
    ...(accessProof ? { accessProof } : {}),
  });

  const chips = (links ?? []).map((link) => ({
    key: link._id,
    kind: link.type,
    label: link.type === 'commit' ? shortCommit(link.value) : link.value,
    url: planGitLinkUrl(link),
    title: link.type === 'commit' ? link.value : undefined,
  }));

  if (chips.length === 0) return null;
  return (
    <div className="mt-3">
      <PlanGitSection chips={chips} />
    </div>
  );
}

function PasswordGate({
  token,
  onUnlock,
}: {
  token: string;
  onUnlock: (accessProof: string) => void;
}) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const unlock = useAction(api.sharing.getSharedPlanWithPassword);

  useLayoutEffect(() => {
    passwordInputRef.current?.focus();
  }, []);

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!password) return;
      setSubmitting(true);
      setError('');
      try {
        const result = await unlock({ token, password });
        onUnlock(result.accessProof);
      } catch (err) {
        const message =
          err instanceof ConvexError
            ? typeof err.data === 'string'
              ? err.data
              : err.data != null &&
                  typeof err.data === 'object' &&
                  'message' in err.data &&
                  typeof (err.data as { message: unknown }).message === 'string'
                ? (err.data as { message: string }).message
                : 'Something went wrong'
            : err instanceof Error
              ? err.message
              : 'Incorrect password';
        setError(message.includes('Incorrect password') ? 'Incorrect password' : message);
      } finally {
        setSubmitting(false);
      }
    },
    [token, password, unlock, onUnlock],
  );

  return (
    <div className="min-h-screen flex items-center justify-center bg-bg p-4">
      <div className="share-surface-in w-full max-w-[400px] rounded-2xl border border-border bg-surface px-8 py-9 shadow-[0_16px_40px_-16px_rgba(0,0,0,0.25)]">
        <div className="mb-7 text-left">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[color-mix(in_srgb,var(--text)_8%,transparent)] mb-4">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.5}
              stroke="currentColor"
              className="h-[18px] w-[18px] text-text"
              aria-hidden
            >
              <title>Locked</title>
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z"
              />
            </svg>
          </div>
          <h1 className="text-[17px] font-semibold text-text tracking-[0] mb-2">
            Password required
          </h1>
          <p className="text-[13px] text-tertiary leading-[1.5]">
            This plan was shared with a link password. Enter it to view the plan.
          </p>
        </div>

        <form onSubmit={handleSubmit}>
          <label htmlFor="shared-plan-password" className="sr-only">
            Password
          </label>
          <input
            ref={passwordInputRef}
            id="shared-plan-password"
            type="password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (error) setError('');
            }}
            placeholder="Password"
            autoComplete="current-password"
            className={`w-full py-2.5 px-3.5 text-[13px] font-[inherit] rounded-xl border bg-bg text-text outline-none placeholder:text-tertiary mb-2 transition-colors ${
              error ? 'border-[var(--danger)]' : 'border-border focus:border-text'
            }`}
          />
          {error && (
            <p
              className="share-reveal text-[12px] text-[var(--danger)] mb-3 [--share-delay:0ms]"
              role="alert"
            >
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={submitting || password.length === 0}
            className="w-full select-none py-2.5 px-4 text-[13px] font-semibold font-[inherit] rounded-xl border-none bg-text text-bg transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 cursor-pointer"
          >
            {submitting ? 'Verifying…' : 'Unlock'}
          </button>
        </form>
      </div>
    </div>
  );
}

export function SharedPlanView({ token }: { token: string }) {
  const [accessProof, setAccessProof] = useState<string | null>(null);
  const sharedAvatars = useQuery(api.agentAvatars.listAgentAvatarsForShare, {
    token,
    ...(accessProof ? { accessProof } : {}),
  });
  return (
    <AgentAvatarProvider avatars={sharedAvatars ?? {}}>
      <SharedPlanViewInner
        token={token}
        accessProof={accessProof}
        onAccessProofChange={setAccessProof}
      />
    </AgentAvatarProvider>
  );
}

function SharedPlanViewInner({
  token,
  accessProof,
  onAccessProofChange,
}: {
  token: string;
  accessProof: string | null;
  onAccessProofChange: (accessProof: string | null) => void;
}) {
  const queryResult = useQuery(api.plans.getPlanByShareToken, {
    token,
    ...(accessProof ? { accessProof } : {}),
  });
  const fullscreen = useFullscreen<HTMLDivElement>();
  const [, navigate] = useLocation();
  const [paletteSearch, setPaletteSearch] = useState('');

  const [outlineHidden, setOutlineHidden] = useState(() => {
    if (typeof window === 'undefined') return false;

    try {
      return localStorage.getItem(OUTLINE_PREF_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const toggleOutline = useCallback(() => setOutlineHidden((v) => !v), []);
  useHotkey('Mod+Shift+O', toggleOutline);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(OUTLINE_PREF_STORAGE_KEY, outlineHidden ? 'true' : 'false');
    } catch {
      // ignore
    }
  }, [outlineHidden]);

  // must reset when navigating to another shared link
  useEffect(() => {
    onAccessProofChange(null);
  }, [token, onAccessProofChange]);

  const needsPassword =
    queryResult && 'passwordRequired' in queryResult && queryResult.passwordRequired;
  const unavailable = queryResult && 'unavailable' in queryResult ? queryResult : null;
  const plan =
    queryResult && !('passwordRequired' in queryResult) && !('unavailable' in queryResult)
      ? queryResult
      : null;

  const outline = useMemo(
    () =>
      plan
        ? buildPlanOutline({
            title: plan.title,
            content: plan.content,
            filePath: '',
            format: plan.format,
          })
        : null,
    [plan],
  );

  // Count the view once the plan is actually visible (after any password unlock)
  // and the session has resolved, so signed-in viewers aren't counted as anonymous.
  const recordSharedView = useMutation(api.planViews.recordSharedPlanView);
  const { isLoading: authLoading } = useConvexAuth();
  const visiblePlanId = plan?._id;
  useEffect(() => {
    if (!visiblePlanId || authLoading) return;
    void recordSharedView({
      token,
      ...(accessProof ? { accessProof } : {}),
      visitorId: shareVisitorId(),
    }).catch(() => {
      // Best-effort analytics; never block reading the plan.
    });
  }, [visiblePlanId, authLoading, token, accessProof, recordSharedView]);

  const openDashboard = useCallback(() => navigate(DASHBOARD_PATH), [navigate]);
  const showMarketingPricing = useCallback(() => navigate(MARKETING_PRICING_PATH), [navigate]);

  let body: React.ReactNode;
  if (queryResult === undefined) {
    body = (
      <div className="min-h-screen flex items-center justify-center bg-bg">
        <div className="share-reveal w-full max-w-[600px] p-6 [--share-delay:0ms]">
          <SkeletonBlock lines={5} />
        </div>
      </div>
    );
  } else if (needsPassword) {
    body = <PasswordGate token={token} onUnlock={onAccessProofChange} />;
  } else if (unavailable?.reason === 'revoked') {
    body = (
      <div className="min-h-screen flex items-center justify-center bg-bg p-4">
        <div className="share-surface-in w-full max-w-[400px] rounded-2xl border border-border bg-surface px-8 py-9 shadow-[0_16px_40px_-16px_rgba(0,0,0,0.25)] text-left">
          <h1 className="text-[17px] font-semibold text-text tracking-[0] mb-2">
            Link expired or revoked
          </h1>
          <p className="text-[13px] text-tertiary leading-[1.5]">
            This share link is no longer active. Ask the person who shared it for a new link.
          </p>
        </div>
      </div>
    );
  } else if (!plan || !outline) {
    body = (
      <div className="min-h-screen flex items-center justify-center bg-bg p-4">
        <div className="share-surface-in w-full max-w-[400px] rounded-2xl border border-border bg-surface px-8 py-9 shadow-[0_16px_40px_-16px_rgba(0,0,0,0.25)] text-left">
          <h1 className="text-[17px] font-semibold text-text tracking-[0] mb-2">Plan not found</h1>
          <p className="text-[13px] text-tertiary leading-[1.5]">
            This link may have expired or been revoked, or the plan no longer exists.
          </p>
        </div>
      </div>
    );
  } else {
    const { entries, renderContent, renderMode } = outline;

    body = (
      <div
        ref={fullscreen.ref}
        style={
          fullscreen.isFullscreen
            ? { background: 'var(--bg)', overflow: 'auto', height: '100%' }
            : undefined
        }
        className={fullscreen.isFullscreen ? 'main-scroll' : undefined}
      >
        <div
          className={`min-h-screen bg-bg text-text${fullscreen.isFullscreen ? '' : ' main-scroll'}`}
        >
          {entries.filter((e) => e.source !== 'fallback_root').length >= 2 && (
            <PlanOutline
              key={fullscreen.isFullscreen ? 'fullscreen' : 'inline'}
              entries={entries}
              hidden={outlineHidden}
            />
          )}
          <div
            key={plan._id}
            className="share-reveal max-w-[720px] mx-auto px-8 pt-10 pb-20 [--share-delay:0ms]"
          >
            {/* Header */}
            <div className="mb-8 pb-6 border-b border-border">
              <div className="flex items-center gap-1 text-[12px] text-tertiary mb-2.5 font-[450]">
                <span className="flex items-center gap-1.5">
                  <AgentIcon agent={plan.agent} size={13} />
                  <span>{getAgentLabel(plan.agent)}</span>
                </span>
              </div>

              <h1 className="text-[26px] font-semibold tracking-[0] leading-[1.25] text-text mb-3">
                {plan.title}
              </h1>

              <div className="flex items-center gap-5 text-[12.5px] text-secondary">
                {plan.createdAt && (
                  <span className="flex items-center gap-1.5">
                    <ClockIcon />
                    {timeAgo(plan.createdAt)}
                  </span>
                )}
                <span className="flex items-center gap-1.5">
                  <DocIcon />
                  {plan.format.toUpperCase()}
                </span>
                <span className="text-[11px] font-medium py-0.5 px-2 rounded-md border border-border text-secondary bg-[color-mix(in_srgb,var(--text)_6%,transparent)]">
                  Shared
                </span>
              </div>

              <SharedPlanGitLinks
                planId={plan._id}
                token={token}
                accessProof={accessProof ?? undefined}
              />

              <div className="flex items-center gap-2 mt-4">
                <button
                  type="button"
                  onClick={() => fullscreen.toggle()}
                  title={fullscreen.isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen'}
                  className="flex items-center gap-[5px] text-[12.5px] font-medium rounded-[7px] border border-border bg-transparent text-secondary cursor-pointer"
                  style={{ padding: '5px 12px', fontFamily: 'inherit' }}
                >
                  {fullscreen.isFullscreen ? <ExitFullscreenIcon /> : <FullscreenIcon />}
                  {fullscreen.isFullscreen ? 'Exit' : 'Fullscreen'}
                </button>
              </div>
            </div>

            {/* Body */}
            {renderMode === 'markdown' ? (
              <article className="plan-markdown">
                <div id="plan-top" aria-hidden="true" />
                <SharedMarkdown
                  remarkPlugins={planMarkdownRemarkPlugins}
                  rehypePlugins={planMarkdownRehypePlugins}
                  components={planMarkdownComponents}
                >
                  {renderContent}
                </SharedMarkdown>
              </article>
            ) : (
              <>
                <div id="plan-top" aria-hidden="true" />
                <pre className="plan-plain">{renderContent}</pre>
              </>
            )}

            {/* Comments */}
            <CommentThread
              planId={plan._id}
              shareToken={token}
              shareAccessProof={accessProof ?? undefined}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <CommandPalette
        search={paletteSearch}
        onSearch={setPaletteSearch}
        plans={[]}
        selectedId={undefined}
        onSelectPlan={() => {
          // No plan switching in shared view
        }}
        dashboardFeatures={false}
        mode="cloud"
        hideTrigger
        onNewPlan={openDashboard}
        onUpload={openDashboard}
        onHistory={openDashboard}
        onNavigate={(path: string) => startViewTransition(() => navigate(path))}
        onShowPricing={showMarketingPricing}
        onToggleOutline={toggleOutline}
        onShowChangelog={() => startViewTransition(() => navigate('/changelog'))}
      />
      {body}
    </>
  );
}

function ClockIcon() {
  return (
    <svg
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={1.5}
      stroke="currentColor"
      className="w-[13px] h-[13px] opacity-40"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
      />
    </svg>
  );
}

function DocIcon() {
  return (
    <svg
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={1.5}
      stroke="currentColor"
      className="w-[13px] h-[13px] opacity-40"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z"
      />
    </svg>
  );
}
