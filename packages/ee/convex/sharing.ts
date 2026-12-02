import { ProFeature } from '@agendex/shared/types';
import { ConvexError, v } from 'convex/values';
import { api, internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { action, internalMutation, internalQuery, mutation, query } from './_generated/server';
import { authComponent } from './auth';
import { requireFeatureForUserId } from './entitlements';
import { isVisiblePlan } from './planVisibility';
import { deleteShareLinkViewStats } from './planViews';
import {
  formatShareAccessProof,
  generateShareAccessProofSecret,
  isShareLinkLive,
  resolveSharedPlanAccess,
  SHARE_ACCESS_PROOF_TTL_MS,
  shareAccessProofValidator,
  shareLinkExpiresAt,
  shareLinkExpiryValidator,
} from './shareAccess';
import { sharedPlanDtoValidator, toSharedPlanDto } from './sharedPlanDto';

// Random salt via Web Crypto — only safe from actions, not from deterministic mutations/queries (Convex runtimes docs).
async function hashPassword(password: string): Promise<string> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const salt = crypto.getRandomValues(new Uint8Array(PASSWORD_SALT_BYTES));
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      iterations: PASSWORD_PBKDF2_ITERATIONS,
      salt,
    },
    keyMaterial,
    PASSWORD_HASH_BYTES * 8,
  );

  const hash = new Uint8Array(derivedBits);
  return `pbkdf2-sha256:${PASSWORD_PBKDF2_ITERATIONS}:${bytesToHex(salt)}:${bytesToHex(hash)}`;
}

async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (storedHash.startsWith('pbkdf2-sha256:')) {
    const [algorithm, iterationsRaw, saltHex, expectedHashHex] = storedHash.split(':');
    if (algorithm !== 'pbkdf2-sha256' || !iterationsRaw || !saltHex || !expectedHashHex) {
      return false;
    }

    const iterations = Number.parseInt(iterationsRaw, 10);
    if (!Number.isFinite(iterations) || iterations < 1) {
      return false;
    }

    const salt = hexToBytes(saltHex);
    const expectedHash = hexToBytes(expectedHashHex);
    if (!salt || !expectedHash) {
      return false;
    }

    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveBits'],
    );
    const derivedBits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        hash: 'SHA-256',
        iterations,
        salt: new Uint8Array(salt),
      },
      keyMaterial,
      expectedHash.length * 8,
    );
    const actualHash = new Uint8Array(derivedBits);
    return constantTimeEqualBytes(actualHash, expectedHash);
  }

  // Backward compatibility for links hashed before PBKDF2 rollout.
  const [salt, hash] = storedHash.split(':');
  if (!salt || !hash) return false;
  const data = new TextEncoder().encode(salt + password);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashHex = bytesToHex(new Uint8Array(hashBuffer));
  return constantTimeEqualHex(hashHex, hash);
}

const PASSWORD_PBKDF2_ITERATIONS = 210_000;
const PASSWORD_SALT_BYTES = 16;
const PASSWORD_HASH_BYTES = 32;
const SHARE_LINK_SECRET_BYTES = 18;

// Actions only (same determinism rules as hashPassword).
function generateShareLinkSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(SHARE_LINK_SECRET_BYTES));
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  const b64 = btoa(binary);
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }

  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = Number.parseInt(hex.slice(i, i + 2), 16);
  }
  return bytes;
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }

  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }

  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) {
    mismatch |= a[i]! ^ b[i]!;
  }
  return mismatch === 0;
}

export const createShareLink = action({
  args: {
    planId: v.id('plans'),
    protectWithPassword: v.optional(v.boolean()),
    expiresIn: v.optional(shareLinkExpiryValidator),
  },
  returns: v.union(
    v.object({ token: v.string() }),
    v.object({ token: v.string(), password: v.string() }),
  ),
  handler: async (ctx, args) => {
    const user = await ctx.runQuery(api.auth.getCurrentUser);
    if (!user) {
      throw new ConvexError('Unauthenticated');
    }

    const hasShareLinks = await ctx.runQuery(api.subscriptions.isProUser);
    if (!hasShareLinks) {
      throw new ConvexError(
        `Cloud Pro subscription required for feature: ${ProFeature.SHARE_LINKS}`,
      );
    }

    await ctx.runQuery(api.plans.getPlan, { planId: args.planId });

    const token = `${crypto.randomUUID()}-${Date.now().toString(36)}`;

    let passwordHash: string | undefined;
    let password: string | undefined;
    if (args.protectWithPassword === true) {
      password = generateShareLinkSecret();
      passwordHash = await hashPassword(password);
    }

    await ctx.runMutation(internal.sharing.createShareLinkInternal, {
      planId: args.planId,
      token,
      createdBy: user._id,
      passwordHash,
      expiresIn: args.expiresIn,
    });
    return password !== undefined ? { token, password } : { token };
  },
});

export const createShareLinkInternal = internalMutation({
  args: {
    planId: v.id('plans'),
    token: v.string(),
    createdBy: v.string(),
    passwordHash: v.optional(v.string()),
    expiresIn: v.optional(shareLinkExpiryValidator),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireFeatureForUserId(ctx, args.createdBy, ProFeature.SHARE_LINKS);
    const plan = await ctx.db.get(args.planId);
    if (!plan || !isVisiblePlan(plan)) {
      throw new ConvexError('Plan not found');
    }

    if (plan.ownerId !== args.createdBy) {
      throw new ConvexError('Access denied');
    }

    const createdAt = Date.now();
    const expiresAt = shareLinkExpiresAt(args.expiresIn ?? 'never', createdAt);
    const shareLinkId = await ctx.db.insert('shareLinks', {
      planId: args.planId,
      token: args.token,
      createdBy: args.createdBy,
      createdAt,
      passwordHash: args.passwordHash,
      expiresAt,
    });
    if (expiresAt !== undefined) {
      await ctx.scheduler.runAt(expiresAt, internal.sharing.expireShareLinkInternal, {
        shareLinkId,
      });
    }
    return null;
  },
});

export const expireShareLinkInternal = internalMutation({
  args: { shareLinkId: v.id('shareLinks') },
  returns: v.null(),
  handler: async (ctx, args) => {
    const shareLink = await ctx.db.get(args.shareLinkId);
    if (!shareLink || shareLink.expiresAt === undefined) {
      return null;
    }

    if (shareLink.expiresAt > Date.now()) {
      await ctx.scheduler.runAt(
        shareLink.expiresAt,
        internal.sharing.expireShareLinkInternal,
        args,
      );
      return null;
    }

    await deleteShareLinkViewStats(ctx, shareLink._id);
    await ctx.db.delete(shareLink._id);
    return null;
  },
});

export const revokeShareLink = mutation({
  args: { shareLinkId: v.id('shareLinks') },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await authComponent.getAuthUser(ctx);
    if (!user) {
      throw new ConvexError('Unauthenticated');
    }

    // Revoking is cleanup: owners can do it without an active subscription.
    const shareLink = await ctx.db.get(args.shareLinkId);
    if (!shareLink) {
      throw new ConvexError('Share link not found');
    }

    const plan = await ctx.db.get(shareLink.planId);
    if (!plan || plan.ownerId !== user._id) {
      throw new ConvexError('Access denied');
    }

    await deleteShareLinkViewStats(ctx, args.shareLinkId);
    await ctx.db.delete(args.shareLinkId);
    return null;
  },
});

export const getShareLinks = query({
  args: { planId: v.id('plans') },
  returns: v.array(
    v.object({
      _id: v.id('shareLinks'),
      token: v.string(),
      createdAt: v.number(),
      hasPassword: v.boolean(),
      expiresAt: v.optional(v.number()),
      viewCount: v.number(),
      lastViewedAt: v.optional(v.number()),
    }),
  ),
  handler: async (ctx, args) => {
    const user = await authComponent.getAuthUser(ctx);
    if (!user) {
      throw new ConvexError('Unauthenticated');
    }

    // Listing is needed to revoke, so it works without an active subscription.
    const plan = await ctx.db.get(args.planId);
    if (!plan || !isVisiblePlan(plan)) {
      throw new ConvexError('Plan not found');
    }

    if (plan.ownerId !== user._id) {
      throw new ConvexError('Access denied');
    }

    const links = await ctx.db
      .query('shareLinks')
      .withIndex('by_plan', (q) => q.eq('planId', args.planId))
      .collect();

    const now = Date.now();
    const live = links.filter((link) => isShareLinkLive(link, now));
    return await Promise.all(
      live.map(async (link) => {
        const stats = await ctx.db
          .query('shareLinkViewStats')
          .withIndex('by_shareLinkId', (q) => q.eq('shareLinkId', link._id))
          .unique();
        return {
          _id: link._id,
          token: link.token,
          createdAt: link.createdAt,
          hasPassword: !!link.passwordHash,
          ...(link.expiresAt !== undefined && { expiresAt: link.expiresAt }),
          viewCount: stats?.viewCount ?? 0,
          ...(stats && { lastViewedAt: stats.lastViewedAt }),
        };
      }),
    );
  },
});

export const getShareLinkAndPlanInternal = internalQuery({
  args: { token: v.string() },
  returns: v.object({
    shareLinkId: v.id('shareLinks'),
    plan: sharedPlanDtoValidator,
    passwordHash: v.optional(v.string()),
  }),
  handler: async (ctx, args) => {
    const access = await resolveSharedPlanAccess(ctx, { token: args.token });
    return {
      shareLinkId: access.shareLink._id,
      plan: toSharedPlanDto(access.plan),
      ...(access.shareLink.passwordHash !== undefined && {
        passwordHash: access.shareLink.passwordHash,
      }),
    };
  },
});

export const getSharedPlanWithPassword = action({
  args: { token: v.string(), password: v.string() },
  returns: v.object({
    accessProof: shareAccessProofValidator,
    expiresAt: v.number(),
  }),
  handler: async (ctx, args): Promise<{ accessProof: string; expiresAt: number }> => {
    const result = await ctx.runQuery(internal.sharing.getShareLinkAndPlanInternal, {
      token: args.token,
    });

    const { shareLinkId, passwordHash } = result;
    if (!passwordHash) {
      throw new ConvexError('Share link is not password protected');
    }

    const valid = await verifyPassword(args.password, passwordHash);
    if (!valid) {
      throw new ConvexError('Incorrect password');
    }

    // The secret is generated here (actions have real randomness) and only its
    // hash is persisted; the client receives the only copy inside the credential.
    const { secret, secretHash } = await generateShareAccessProofSecret();
    const issued = await ctx.runMutation(internal.sharing.issueShareAccessProofInternal, {
      shareLinkId,
      secretHash,
    });
    return {
      accessProof: formatShareAccessProof(issued.proofId, secret),
      expiresAt: issued.expiresAt,
    };
  },
});

export const issueShareAccessProofInternal = internalMutation({
  args: { shareLinkId: v.id('shareLinks'), secretHash: v.string() },
  returns: v.object({
    proofId: v.id('shareAccessProofs'),
    expiresAt: v.number(),
  }),
  handler: async (ctx, args): Promise<{ proofId: Id<'shareAccessProofs'>; expiresAt: number }> => {
    const shareLink = await ctx.db.get(args.shareLinkId);
    if (!shareLink || !isShareLinkLive(shareLink, Date.now())) {
      throw new ConvexError('Invalid or revoked share link');
    }
    if (!shareLink.passwordHash) {
      throw new ConvexError('Share link is not password protected');
    }

    const createdAt = Date.now();
    const expiresAt = createdAt + SHARE_ACCESS_PROOF_TTL_MS;
    const proofId = await ctx.db.insert('shareAccessProofs', {
      shareLinkId: shareLink._id,
      secretHash: args.secretHash,
      createdAt,
      expiresAt,
    });
    await ctx.scheduler.runAt(expiresAt, internal.sharing.expireShareAccessProofInternal, {
      accessProof: proofId,
    });
    return { proofId, expiresAt };
  },
});

export const expireShareAccessProofInternal = internalMutation({
  args: { accessProof: v.id('shareAccessProofs') },
  returns: v.null(),
  handler: async (ctx, args) => {
    const accessProof = await ctx.db.get(args.accessProof);
    if (!accessProof) {
      return null;
    }

    if (accessProof.expiresAt > Date.now()) {
      await ctx.scheduler.runAt(
        accessProof.expiresAt,
        internal.sharing.expireShareAccessProofInternal,
        args,
      );
      return null;
    }

    await ctx.db.delete(accessProof._id);
    return null;
  },
});
