# Self-Hosting Agendex

This guide is for running the Agendex cloud stack (`packages/cloud`) yourself with your own Convex deployment. If you only want Agendex on your own machine, use the local flow from the root [README](../README.md) instead; it does not require Convex, GitHub OAuth, or Stripe.

Self-hosting is for the cloud features: authentication, CLI sync, sharing, comments, tags, collections, plan history, and workspace members. A self-hosted deployment gets all of them for every signed-in user.

> **Licensing note.** The cloud stack in `packages/cloud/` is MIT licensed like the rest of the repository. You can self-host it in production without an Agendex subscription.

## Prerequisites

- [Bun](https://bun.sh)
- A [Convex](https://convex.dev) account
- A GitHub OAuth app
- A place to host the web dashboard

## 1. Clone and install

```bash
git clone https://github.com/tyru5/agendex.git
cd agendex
bun install
```

## 2. Create a Convex project

From `packages/cloud`:

```bash
npx convex dev
```

This provisions a Convex deployment and writes `packages/cloud/.env.local` with values like:

```bash
CONVEX_DEPLOYMENT=dev:your-deployment-name
VITE_CONVEX_URL=https://your-deployment.convex.cloud
VITE_CONVEX_SITE_URL=https://your-deployment.convex.site
```

## 3. Create a GitHub OAuth app

1. Go to [GitHub Developer Settings](https://github.com/settings/developers) and create a new OAuth app.
2. Set **Homepage URL** to your dashboard URL, for example `https://agendex.yourdomain.com`.
3. Set **Authorization callback URL** to `https://your-deployment.convex.site/api/auth/callback/github`.
4. Copy the client ID and generate a client secret.

## 4. Configure Convex environment variables

In the [Convex dashboard](https://dashboard.convex.dev), configure these variables for the deployment used by `packages/cloud/convex`.

### Backend and auth

| Variable                      | Value                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------- |
| `SITE_URL`                    | Public dashboard URL, for example `https://agendex.yourdomain.com`                          |
| `APP_URL`                     | Canonical application URL, normally the same public dashboard URL                           |
| `BETTER_AUTH_ENVIRONMENT`     | `production` for a hosted deployment; use `development` only for the documented local stack |
| `BETTER_AUTH_TRUSTED_ORIGINS` | Comma-separated exact owned origins; required in production                                 |
| `CONVEX_SITE_URL`             | Convex site URL from `.env.local`                                                           |
| `GITHUB_CLIENT_ID`            | GitHub OAuth app client ID                                                                  |
| `GITHUB_CLIENT_SECRET`        | GitHub OAuth app client secret                                                              |
| `BETTER_AUTH_SECRET`          | Generate with `openssl rand -base64 32`                                                     |

For a production deployment whose only public application is `https://agendex.yourdomain.com`, set `BETTER_AUTH_TRUSTED_ORIGINS=https://agendex.yourdomain.com`. Add other owned applications or preview deployments as exact origins separated by commas. Wildcards such as `https://*.vercel.app`, URL paths, and localhost origins are rejected in production. A Vercel preview must be added by its full exact origin; unrelated Vercel projects are never trusted automatically.

### Billing

Self-hosted deployments don't need billing. Leave `BILLING_ENABLED` unset and every signed-in user gets every feature, with no trial, plan selection, or Stripe setup. The hosted Agendex deployment sets `BILLING_ENABLED=1` to charge for accounts; only then are the Stripe variables below used.

| Variable                  | Value                                      |
| ------------------------- | ------------------------------------------ |
| `STRIPE_SECRET_KEY`       | Stripe secret key for the cloud deployment |
| `STRIPE_WEBHOOK_SECRET`   | Webhook secret for `/stripe/webhook`       |
| `STRIPE_MONTHLY_PRICE_ID` | Stripe price ID for monthly plans          |
| `STRIPE_YEARLY_PRICE_ID`  | Stripe price ID for yearly plans           |

With `BILLING_ENABLED=1`, a user needs an active trial or subscription to use the cloud, and the Stripe variables above power checkout, the customer portal, and renewals.

## 5. Configure dashboard client environment variables

`npx convex dev` already writes `VITE_CONVEX_URL` and `VITE_CONVEX_SITE_URL` into `packages/cloud/.env.local` for local development. For deployed dashboard builds, copy those same values into your hosting provider's environment settings and add `VITE_APP_URL` for the public site URL.

Example local or hosted client env:

```bash
VITE_CONVEX_URL=https://your-deployment.convex.cloud
VITE_CONVEX_SITE_URL=https://your-deployment.convex.site
VITE_APP_URL=https://agendex.yourdomain.com
```

`VITE_APP_URL` is optional but recommended so share links point at the correct public site.

## 6. Deploy the web dashboard

### Vercel

1. Import the repo into Vercel.
2. Set **Root Directory** to `packages/cloud`.
3. Set **Build Command** to `bun run build`.
4. Set **Output Directory** to `dist`.
5. Add the `VITE_*` variables above.
6. Deploy.

### Other platforms

```bash
cd packages/cloud
bun run build
```

Serve `dist/` as a static site.

## 7. Deploy Convex to production

From `packages/cloud`:

```bash
npx convex deploy
```

## 8. Connect the CLI

The published CLI works with `npm`, `pnpm`, `yarn`, and `bun`, but for self-hosted instances you should always pass your site URL explicitly:

```bash
npx agendex-cli login --url https://agendex.yourdomain.com
pnpm dlx agendex-cli login --url https://agendex.yourdomain.com
bunx agendex-cli login --url https://agendex.yourdomain.com
```

This opens your self-hosted instance for OAuth and stores the returned token and Convex URL in `~/.agendex/config.json`.

Then configure adapters, sync, or start the daemon:

```bash
bunx agendex-cli configure
bunx agendex-cli sync
bunx agendex-cli start
bunx agendex-cli status
```

If you are working from this repo checkout instead of the published CLI, use the equivalent root scripts and still pass `--url`:

```bash
bun run cli:login -- --url https://agendex.yourdomain.com
bun run cli:configure
bun run cli:sync
bun run cli:start
bun run cli:status
```

The default published login target is `https://agendex.dev`, so keep passing `--url` for self-hosted deployments.

See [`packages/cli/README.md`](../packages/cli/README.md) for daemon polling intervals, plan-value filtering during sync, and retry behavior.

## Cleaning up existing low-value cloud plans

If your deployment already has low-value rows indexed before filtering improved, use the internal Convex cleanup functions in `packages/cloud/convex/planCleanup.ts`. Set `PLAN_CLEANUP_ADMIN_TOKEN` on the deployment, run `auditLowValuePlans` (dry-run) via `npx convex run`, review the summary, then run `cleanupLowValuePlans` in batches. Details and examples are in [`packages/cloud/convex/README.md`](../packages/cloud/convex/README.md#maintainer-cleanup-existing-rows).

## Local cloud development

To develop the cloud stack locally from this repo, run all three processes:

```bash
# from packages/cloud
npx convex dev

# from repo root
bun run dev

# from repo root
bun run dev:client
```

Ports and routing:

- Local API server: `http://localhost:4890`
- Dashboard Vite client: `http://localhost:5174`
- Dashboard client `/api` requests proxy to the local API on `:4890`

## Maintainer billing notes

- Stripe webhooks are registered at `/stripe/webhook`.
- Subscription state is synchronized through Convex HTTP handlers in `packages/cloud/convex/http.ts` and mutations in `packages/cloud/convex/subscriptions.ts`.
- Plan history is stored in the `planVersions` table and implemented in `packages/cloud/convex/planVersions.ts`.
- Billing runs only when `BILLING_ENABLED=1`, which is meant for the hosted Agendex deployment. Self-hosted and local usage never need it.
