import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import { accountDeletionPhaseValidator } from './accountDeletionState';

const plannotatorPlanAnnotation = v.object({
  id: v.optional(v.string()),
  source: v.optional(v.string()),
  author: v.optional(v.string()),
  type: v.union(
    v.literal('DELETION'),
    v.literal('REPLACEMENT'),
    v.literal('INSERTION'),
    v.literal('COMMENT'),
    v.literal('GLOBAL_COMMENT'),
  ),
  text: v.optional(v.string()),
  originalText: v.optional(v.string()),
  replacementText: v.optional(v.string()),
  insertionText: v.optional(v.string()),
  blockId: v.optional(v.string()),
  startOffset: v.optional(v.number()),
  endOffset: v.optional(v.number()),
  createdAt: v.optional(v.number()),
});

const plannotatorReviewAnnotation = v.object({
  id: v.optional(v.string()),
  source: v.optional(v.string()),
  author: v.optional(v.string()),
  type: v.union(v.literal('comment'), v.literal('suggestion'), v.literal('concern')),
  scope: v.optional(v.union(v.literal('line'), v.literal('file'))),
  filePath: v.string(),
  lineStart: v.number(),
  lineEnd: v.number(),
  side: v.optional(v.union(v.literal('old'), v.literal('new'))),
  text: v.optional(v.string()),
  suggestedCode: v.optional(v.string()),
  originalCode: v.optional(v.string()),
  severity: v.optional(v.string()),
  reasoning: v.optional(v.string()),
  createdAt: v.optional(v.number()),
});

export const plannotatorFeedbackAnnotation = v.union(
  plannotatorPlanAnnotation,
  plannotatorReviewAnnotation,
);

const reviewSeenStatus = v.union(
  v.literal('pending'),
  v.literal('approved'),
  v.literal('changes_requested'),
  v.literal('cancelled'),
  v.literal('superseded'),
);

const planAnnotationKind = v.union(
  v.literal('comment'),
  v.literal('replacement'),
  v.literal('deletion'),
  v.literal('insertion'),
  v.literal('global_comment'),
);

const planAnnotationStatus = v.union(
  v.literal('draft'),
  v.literal('open'),
  v.literal('submitted'),
  v.literal('resolved'),
);

const planTextAnchor = v.object({
  quote: v.optional(v.string()),
  startOffset: v.optional(v.number()),
  endOffset: v.optional(v.number()),
  occurrenceIndex: v.optional(v.number()),
  prefix: v.optional(v.string()),
  suffix: v.optional(v.string()),
  contentHash: v.optional(v.string()),
});

export default defineSchema({
  plans: defineTable({
    ownerId: v.string(),
    localPlanId: v.optional(v.string()),
    agent: v.string(),
    title: v.string(),
    titleNormalized: v.optional(v.string()),
    agentNormalized: v.optional(v.string()),
    content: v.string(),
    format: v.string(),
    filePath: v.optional(v.string()),
    workspace: v.optional(v.string()),
    metadata: v.optional(v.any()),
    plannotatorContinuityKey: v.optional(v.string()),
    // True while the row is a live Plannotator session (cleared when it ends);
    // lets resolution find live rows without reading ended ones. A hint only:
    // readers still check metadata, and rows synced before it lack it.
    plannotatorLive: v.optional(v.boolean()),
    syncIdentityKey: v.optional(v.string()),
    contentHash: v.optional(v.string()),
    identityVersion: v.optional(v.number()),
    identityStrength: v.optional(v.string()),
    fileMentionIndexVersion: v.optional(v.number()),
    fileMentionIndexTruncated: v.optional(v.boolean()),
    // Duplicate-group key recorded at index time so a group's previous
    // members can be reconciled after a plan leaves it.
    fileMentionDuplicateKey: v.optional(v.string()),
    version: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_fileMentionIndexVersion', ['fileMentionIndexVersion'])
    .index('by_owner_and_fileMentionIndexVersion', ['ownerId', 'fileMentionIndexVersion'])
    .index('by_owner_and_fileMentionIndexTruncated', ['ownerId', 'fileMentionIndexTruncated'])
    .index('by_owner_and_fileMentionDuplicateKey_and_updatedAt', [
      'ownerId',
      'fileMentionDuplicateKey',
      'updatedAt',
    ])
    .index('by_owner', ['ownerId'])
    .index('by_owner_and_agent', ['ownerId', 'agent'])
    .index('by_owner_localPlanId', ['ownerId', 'localPlanId'])
    .index('by_owner_plannotatorContinuityKey', ['ownerId', 'plannotatorContinuityKey'])
    .index('by_owner_plannotatorContinuityKey_live', [
      'ownerId',
      'plannotatorContinuityKey',
      'plannotatorLive',
    ])
    .index('by_owner_syncIdentityKey', ['ownerId', 'syncIdentityKey'])
    .index('by_owner_contentHash', ['ownerId', 'contentHash'])
    // Transitional missing-key index used by the bounded lookup-key backfill.
    .index('by_titleNormalized', ['titleNormalized'])
    .index('by_owner_and_titleNormalized_and_agentNormalized', [
      'ownerId',
      'titleNormalized',
      'agentNormalized',
    ])
    // Server-side content search for the plan list. The list query no longer
    // ships `content` to clients, so full-text matching has to happen here.
    .searchIndex('search_content', {
      searchField: 'content',
      filterFields: ['ownerId', 'agent'],
    })
    // Bounded fuzzy suggestions for CLI download misses. Exact titles use the
    // normalized compound index above.
    .searchIndex('search_title', {
      searchField: 'title',
      filterFields: ['ownerId', 'agent'],
    }),

  planReviewRequests: defineTable({
    planId: v.id('plans'),
    workspaceOwnerId: v.string(),
    requesterId: v.string(),
    reviewerId: v.string(),
    reviewerName: v.string(),
    reviewerMembershipId: v.id('workspaceMembers'),
    planVersion: v.number(),
    revision: v.string(),
    status: v.union(
      v.literal('pending'),
      v.literal('approved'),
      v.literal('changes_requested'),
      v.literal('cancelled'),
    ),
    message: v.string(),
    decisionNote: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    requesterReadAt: v.optional(v.number()),
    reviewerReadAt: v.optional(v.number()),
    requesterSeenStatus: v.optional(reviewSeenStatus),
    reviewerSeenStatus: v.optional(reviewSeenStatus),
  })
    .index('by_plan', ['planId'])
    .index('by_plan_and_reviewer_and_version', ['planId', 'reviewerId', 'planVersion'])
    .index('by_reviewer', ['reviewerId'])
    .index('by_requester', ['requesterId']),
  filePlanMentions: defineTable({
    ownerId: v.string(),
    planId: v.id('plans'),
    path: v.string(),
    workspace: v.string(),
    visible: v.boolean(),
  })
    .index('by_owner', ['ownerId'])
    .index('by_plan', ['planId'])
    .index('by_plan_and_path', ['planId', 'path'])
    .index('by_owner_and_path_and_visible_and_workspace', [
      'ownerId',
      'path',
      'visible',
      'workspace',
    ]),

  shareLinks: defineTable({
    planId: v.id('plans'),
    token: v.string(),
    createdBy: v.string(),
    createdAt: v.number(),
    passwordHash: v.optional(v.string()),
    expiresAt: v.optional(v.number()),
  })
    .index('by_token', ['token'])
    .index('by_plan', ['planId'])
    .index('by_createdBy', ['createdBy']),

  shareAccessProofs: defineTable({
    shareLinkId: v.id('shareLinks'),
    // SHA-256 (hex) of the bearer secret handed to the client. Optional only so
    // proofs issued before this field existed still validate the schema; they
    // can no longer authorize and expire within SHARE_ACCESS_PROOF_TTL_MS.
    secretHash: v.optional(v.string()),
    expiresAt: v.number(),
    createdAt: v.number(),
  }),

  planAnnotations: defineTable({
    planId: v.id('plans'),
    authorId: v.string(),
    authorName: v.string(),
    source: v.optional(v.string()),
    type: planAnnotationKind,
    status: planAnnotationStatus,
    body: v.optional(v.string()),
    replacementText: v.optional(v.string()),
    anchor: planTextAnchor,
    createdAt: v.number(),
    updatedAt: v.number(),
    submittedAt: v.optional(v.number()),
    resolvedAt: v.optional(v.number()),
    writebackId: v.optional(v.id('plannotatorWritebacks')),
  })
    .index('by_plan', ['planId'])
    .index('by_plan_status', ['planId', 'status'])
    .index('by_author_plan', ['authorId', 'planId']),

  comments: defineTable({
    planId: v.id('plans'),
    authorId: v.string(),
    authorName: v.string(),
    authorAvatar: v.optional(v.string()),
    body: v.string(),
    attachments: v.optional(
      v.array(
        v.object({
          storageId: v.id('_storage'),
          fileName: v.optional(v.string()),
          contentType: v.string(),
          size: v.number(),
        }),
      ),
    ),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  })
    .index('by_plan', ['planId'])
    .index('by_author', ['authorId']),

  planLinks: defineTable({
    ownerId: v.string(),
    planId: v.id('plans'),
    type: v.union(v.literal('branch'), v.literal('commit'), v.literal('pr')),
    value: v.string(),
    url: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index('by_plan', ['planId'])
    .index('by_owner_plan', ['ownerId', 'planId']),

  commentAttachmentClaims: defineTable({
    storageId: v.id('_storage'),
    commentId: v.id('comments'),
  })
    .index('by_storage', ['storageId'])
    .index('by_comment', ['commentId']),

  commentUploadReservations: defineTable({
    clientUploadId: v.optional(v.string()),
    uploadedBy: v.string(),
    planId: v.id('plans'),
    createdAt: v.number(),
  })
    .index('by_createdAt', ['createdAt'])
    .index('by_user_plan_createdAt', ['uploadedBy', 'planId', 'createdAt'])
    .index('by_user_plan_clientUploadId', ['uploadedBy', 'planId', 'clientUploadId'])
    .index('by_plan', ['planId'])
    .index('by_uploadedBy', ['uploadedBy']),

  pendingUploads: defineTable({
    storageId: v.id('_storage'),
    uploadedBy: v.string(),
    planId: v.id('plans'),
    createdAt: v.number(),
  })
    .index('by_storage', ['storageId'])
    .index('by_user_storage', ['uploadedBy', 'storageId'])
    .index('by_createdAt', ['createdAt'])
    .index('by_plan', ['planId'])
    .index('by_uploadedBy', ['uploadedBy']),

  subscriptions: defineTable({
    userId: v.string(),
    stripeCustomerId: v.string(),
    stripeSubscriptionId: v.string(),
    status: v.union(
      v.literal('active'),
      v.literal('canceled'),
      v.literal('past_due'),
      v.literal('incomplete'),
      v.literal('incomplete_expired'),
      v.literal('trialing'),
      v.literal('paused'),
      v.literal('unpaid'),
    ),
    plan: v.union(v.literal('monthly'), v.literal('yearly')),
    currentPeriodEnd: v.number(),
    cancelAtPeriodEnd: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_user', ['userId'])
    .index('by_stripe_customer', ['stripeCustomerId'])
    .index('by_stripe_subscription', ['stripeSubscriptionId'])
    .index('by_status_and_stripeSubscriptionId_and_currentPeriodEnd', [
      'status',
      'stripeSubscriptionId',
      'currentPeriodEnd',
    ]),

  workspaceMembers: defineTable({
    workspaceOwnerId: v.string(),
    memberId: v.string(),
    email: v.string(),
    emailLc: v.string(),
    role: v.union(v.literal('owner'), v.literal('member')),
    addedAt: v.number(),
  })
    .index('by_workspace', ['workspaceOwnerId'])
    .index('by_member', ['memberId'])
    .index('by_workspace_member', ['workspaceOwnerId', 'memberId'])
    .index('by_workspace_emailLc', ['workspaceOwnerId', 'emailLc']),

  workspaceInvites: defineTable({
    workspaceOwnerId: v.string(),
    email: v.string(),
    emailLc: v.string(),
    token: v.string(),
    createdAt: v.number(),
    acceptedAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
  })
    .index('by_workspace', ['workspaceOwnerId'])
    .index('by_emailLc', ['emailLc'])
    .index('by_token', ['token'])
    .index('by_workspace_emailLc', ['workspaceOwnerId', 'emailLc'])
    // Pending invites are the rows with neither timestamp set.
    .index('by_workspace_acceptedAt_revokedAt', ['workspaceOwnerId', 'acceptedAt', 'revokedAt']),

  planVersions: defineTable({
    ownerId: v.string(),
    planId: v.id('plans'),
    version: v.number(),
    title: v.string(),
    content: v.string(),
    format: v.string(),
    filePath: v.optional(v.string()),
    workspace: v.optional(v.string()),
    metadata: v.optional(v.any()),
    source: v.optional(
      v.union(
        v.literal('cli_sync'),
        v.literal('editor'),
        v.literal('restore'),
        v.literal('backfill'),
      ),
    ),
    createdAt: v.number(),
  })
    .index('by_plan', ['planId'])
    .index('by_plan_version', ['planId', 'version'])
    .index('by_owner_createdAt', ['ownerId', 'createdAt']),

  tags: defineTable({
    ownerId: v.string(),
    name: v.string(),
    nameLc: v.string(),
    color: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index('by_owner', ['ownerId'])
    .index('by_owner_nameLc', ['ownerId', 'nameLc']),

  planTags: defineTable({
    ownerId: v.string(),
    planId: v.id('plans'),
    tagId: v.id('tags'),
    createdAt: v.number(),
  })
    .index('by_plan', ['planId'])
    .index('by_tag', ['tagId'])
    .index('by_owner_plan', ['ownerId', 'planId'])
    .index('by_owner_plan_tag', ['ownerId', 'planId', 'tagId']),

  collections: defineTable({
    ownerId: v.string(),
    name: v.string(),
    nameLc: v.string(),
    description: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_owner', ['ownerId'])
    .index('by_owner_nameLc', ['ownerId', 'nameLc']),

  collectionPlans: defineTable({
    ownerId: v.string(),
    collectionId: v.id('collections'),
    planId: v.id('plans'),
    position: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index('by_owner', ['ownerId'])
    .index('by_collection', ['collectionId'])
    .index('by_plan', ['planId'])
    .index('by_collection_plan', ['collectionId', 'planId'])
    .index('by_owner_and_collection', ['ownerId', 'collectionId'])
    .index('by_owner_and_plan', ['ownerId', 'planId'])
    .index('by_owner_and_collection_and_plan', ['ownerId', 'collectionId', 'planId']),

  planPreferences: defineTable({
    ownerId: v.string(),
    planId: v.id('plans'),
    pinned: v.boolean(),
    lastSeenUpdatedAt: v.optional(v.number()),
    lastReadVersion: v.optional(v.number()),
    lastReadAt: v.optional(v.number()),
    lastReadUpdatedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_owner', ['ownerId'])
    .index('by_owner_plan', ['ownerId', 'planId'])
    .index('by_owner_pinned', ['ownerId', 'pinned'])
    .index('by_plan', ['planId']),

  // Denormalized per-plan view counters (one row per plan), split by how the
  // viewer reached the plan.
  planViewStats: defineTable({
    planId: v.id('plans'),
    // The plan's owner, so the plan list can load every count in one indexed read.
    ownerId: v.string(),
    totalViews: v.number(),
    ownerViews: v.number(),
    workspaceViews: v.number(),
    shareViews: v.number(),
    uniqueViewers: v.number(),
    lastViewedAt: v.number(),
  })
    .index('by_planId', ['planId'])
    .index('by_ownerId', ['ownerId']),

  // Counted views per share link. Kept off `shareLinks` because every share-page
  // query reads that row; writing it on each view would re-run them all.
  shareLinkViewStats: defineTable({
    shareLinkId: v.id('shareLinks'),
    planId: v.id('plans'),
    viewCount: v.number(),
    lastViewedAt: v.number(),
  })
    .index('by_shareLinkId', ['shareLinkId'])
    .index('by_planId', ['planId']),

  // One row per (plan, viewer) for unique counts and repeat-view dedupe.
  // viewerKey is `user:<authUserId>` or `visitor:<sha256(planId:visitorId)>`.
  planViewers: defineTable({
    planId: v.id('plans'),
    viewerKey: v.string(),
    views: v.number(),
    firstViewedAt: v.number(),
    lastCountedAt: v.number(),
  })
    .index('by_planId_and_viewerKey', ['planId', 'viewerKey'])
    .index('by_viewerKey', ['viewerKey']),

  agentAvatars: defineTable({
    ownerId: v.string(),
    agent: v.string(),
    storageId: v.id('_storage'),
    updatedAt: v.number(),
  })
    .index('by_owner', ['ownerId'])
    .index('by_owner_agent', ['ownerId', 'agent'])
    .index('by_storage', ['storageId']),

  accountDeletionJobs: defineTable({
    ownerId: v.string(),
    status: v.literal('deleting'),
    phase: accountDeletionPhaseValidator,
    activeSubscriptionId: v.optional(v.id('subscriptions')),
    stripeSubscriptionId: v.optional(v.string()),
    stripeCancellationRequired: v.optional(v.boolean()),
    stripeCanceledAt: v.optional(v.number()),
    activePlanId: v.optional(v.id('plans')),
    planPhase: v.optional(
      v.union(
        v.literal('shareLinks'),
        v.literal('comments'),
        v.literal('pendingUploads'),
        v.literal('commentUploadReservations'),
        v.literal('planVersions'),
        v.literal('planAnnotations'),
        v.literal('plannotatorWritebacks'),
        v.literal('planTags'),
        v.literal('planLinks'),
        v.literal('collectionPlans'),
        v.literal('planPreferences'),
        v.literal('planReviewRequests'),
        v.literal('filePlanMentions'),
        v.literal('planViews'),
      ),
    ),
    attempt: v.number(),
    lastError: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index('by_owner', ['ownerId']),
  agentAvatarUploadReservations: defineTable({
    ownerId: v.string(),
    agent: v.string(),
    createdAt: v.number(),
    expiresAt: v.number(),
  })
    .index('by_owner', ['ownerId'])
    .index('by_owner_agent', ['ownerId', 'agent'])
    .index('by_expiresAt', ['expiresAt']),

  accountPreferences: defineTable({
    ownerId: v.string(),
    collectLocalIpAddress: v.boolean(),
    emptyStatePlanView: v.optional(v.union(v.literal('list'), v.literal('card'))),
    localIpDisclosureAcknowledgedAt: v.optional(v.number()),
    productTourCompletedVersion: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index('by_owner', ['ownerId']),

  daemonHeartbeats: defineTable({
    ownerId: v.string(),
    lastSeenAt: v.number(),
    lastCleanedAt: v.optional(v.number()),
    deviceId: v.optional(v.string()),
    hostname: v.optional(v.string()),
    ipAddress: v.optional(v.string()),
    startedAtMs: v.optional(v.number()),
    pid: v.optional(v.number()),
    launcher: v.optional(v.union(v.literal('cli'), v.literal('desktop'))),
    platform: v.optional(v.string()),
    // Legacy inline payload. The next usage upload replaces it in daemonUsage.
    usageSnapshots: v.optional(v.any()),
    usageId: v.optional(v.id('daemonUsage')),
    usageUpdatedAt: v.optional(v.number()),
  })
    .index('by_owner', ['ownerId'])
    .index('by_owner_device', ['ownerId', 'deviceId'])
    .index('by_owner_lastSeenAt', ['ownerId', 'lastSeenAt']),

  daemonUsage: defineTable({
    ownerId: v.string(),
    usageSnapshots: v.any(),
  }).index('by_owner', ['ownerId']),

  plannotatorWritebacks: defineTable({
    ownerId: v.string(),
    planId: v.id('plans'),
    localPlanId: v.string(),
    deviceId: v.optional(v.string()),
    action: v.optional(v.union(v.literal('request_changes'), v.literal('approve'))),
    feedback: v.string(),
    revisedContent: v.optional(v.string()),
    annotations: v.optional(v.array(plannotatorFeedbackAnnotation)),
    annotationIds: v.optional(v.array(v.id('planAnnotations'))),
    source: v.string(),
    status: v.union(
      v.literal('pending'),
      v.literal('sent'),
      v.literal('failed'),
      v.literal('expired'),
    ),
    error: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    expiresAt: v.number(),
    sentAt: v.optional(v.number()),
  })
    .index('by_owner_status', ['ownerId', 'status'])
    .index('by_owner_localPlanId', ['ownerId', 'localPlanId'])
    .index('by_owner_localPlanId_status', ['ownerId', 'localPlanId', 'status'])
    .index('by_owner_device_status', ['ownerId', 'deviceId', 'status'])
    .index('by_plan', ['planId']),

  dataExports: defineTable({
    ownerId: v.string(),
    status: v.union(
      v.literal('pending'),
      v.literal('building'),
      v.literal('ready'),
      v.literal('failed'),
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
    expiresAt: v.number(),
    storageId: v.optional(v.id('_storage')),
    error: v.optional(v.string()),
    byteSize: v.optional(v.number()),
    fileName: v.optional(v.string()),
    buildToken: v.optional(v.string()),
    buildLeaseExpiresAt: v.optional(v.number()),
  })
    .index('by_owner', ['ownerId'])
    .index('by_owner_status', ['ownerId', 'status'])
    .index('by_expiresAt', ['expiresAt'])
    .index('by_storage', ['storageId']),
});
