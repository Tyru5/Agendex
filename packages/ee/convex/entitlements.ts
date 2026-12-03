import { ConvexError } from 'convex/values';
import { type DbCtx, hasActiveSubscription, hasActiveSubscriptionForUserId } from './subscriptions';

export const SUBSCRIPTION_REQUIRED = 'Hosted cloud subscription required';

/** Account-wide subscriber check for writes. Use `hasActiveSubscription`, not `hasProEntitlement`: workspace members inherit read access to the owner's cloud data but must not use the owner's subscription for mutations. Always passes when billing is off. */
export async function requireSubscription(ctx: DbCtx): Promise<void> {
  if (!(await hasActiveSubscription(ctx))) throw new ConvexError(SUBSCRIPTION_REQUIRED);
}

export async function requireSubscriptionForUserId(ctx: DbCtx, userId: string): Promise<void> {
  if (!(await hasActiveSubscriptionForUserId(ctx, userId))) {
    throw new ConvexError(SUBSCRIPTION_REQUIRED);
  }
}
