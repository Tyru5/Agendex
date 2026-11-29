import { getDefaultSiteUrl, getSiteUrl, launchBrowser, parseBrowserUrl } from './auth.ts';

/**
 * Opens the Agendex web app in the system browser (same base URL rules as `agendex login`).
 * Targets /dashboard (the authenticated app) rather than the site root, which
 * renders the marketing landing page.
 */
export async function openAgendexWeb(siteUrlOverride?: string): Promise<void> {
  const base = siteUrlOverride ?? getSiteUrl();
  const url = `${base.replace(/\/$/, '')}/dashboard`;

  launchBrowser(url, 'Agendex in your browser');
}

/** Share tokens are `<uuid>-<base36 time>`; nothing else may reach the opener. */
const SHARED_PLAN_PATH = /^\/shared\/([A-Za-z0-9-]+)\/?$/;

/**
 * Validates a shared plan URL for `agendex view` and returns the canonical
 * `<origin>/shared/<token>` to open, or null. Only https (or http on the dev
 * site) on the configured or default Agendex site is accepted; query strings
 * and fragments are dropped.
 */
export function resolveSharedPlanUrl(url: string): string | null {
  const parsed = parseBrowserUrl(url);
  if (!parsed) return null;

  const match = SHARED_PLAN_PATH.exec(parsed.pathname);
  if (!match || parsed.username || parsed.password) return null;

  const allowedOrigins = new Set<string>();
  for (const site of [getSiteUrl(), getDefaultSiteUrl()]) {
    const siteUrl = parseBrowserUrl(site);
    if (siteUrl) allowedOrigins.add(siteUrl.origin);
  }
  if (!allowedOrigins.has(parsed.origin)) return null;

  return `${parsed.origin}/shared/${match[1]}`;
}

/**
 * Opens a shared Agendex plan URL in the system browser.
 * @returns whether the browser was launched successfully
 */
export async function openSharedPlan(url: string): Promise<boolean> {
  const sharedUrl = resolveSharedPlanUrl(url);
  if (!sharedUrl) {
    console.error(`[agendex] not a shared plan URL: ${url}`);
    console.error(`[agendex] expected format: ${getSiteUrl().replace(/\/$/, '')}/shared/<token>`);
    return false;
  }

  launchBrowser(sharedUrl, 'shared plan in your browser');
  return true;
}
