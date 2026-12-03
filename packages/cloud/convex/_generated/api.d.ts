/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as account from "../account.js";
import type * as accountDeletionState from "../accountDeletionState.js";
import type * as agentAvatars from "../agentAvatars.js";
import type * as annotations from "../annotations.js";
import type * as auth from "../auth.js";
import type * as avatarUploadPolicy from "../avatarUploadPolicy.js";
import type * as cli from "../cli.js";
import type * as collections from "../collections.js";
import type * as commentLimits from "../commentLimits.js";
import type * as comments from "../comments.js";
import type * as crons from "../crons.js";
import type * as dataExport from "../dataExport.js";
import type * as dataExportActions from "../dataExportActions.js";
import type * as dataExportRedaction from "../dataExportRedaction.js";
import type * as entitlements from "../entitlements.js";
import type * as filePlanMentionIndex from "../filePlanMentionIndex.js";
import type * as filePlanMentions from "../filePlanMentions.js";
import type * as http from "../http.js";
import type * as ownerPlanScan from "../ownerPlanScan.js";
import type * as planCleanup from "../planCleanup.js";
import type * as planDeletion from "../planDeletion.js";
import type * as planLinks from "../planLinks.js";
import type * as planMetadata from "../planMetadata.js";
import type * as planPreferences from "../planPreferences.js";
import type * as planReads from "../planReads.js";
import type * as planSessionCost from "../planSessionCost.js";
import type * as planSourcePath from "../planSourcePath.js";
import type * as planTags from "../planTags.js";
import type * as planVersioning from "../planVersioning.js";
import type * as planVersions from "../planVersions.js";
import type * as planViews from "../planViews.js";
import type * as planVisibility from "../planVisibility.js";
import type * as plannotator from "../plannotator.js";
import type * as plannotatorLive from "../plannotatorLive.js";
import type * as plans from "../plans.js";
import type * as privacy from "../privacy.js";
import type * as shareAccess from "../shareAccess.js";
import type * as sharedPlanDto from "../sharedPlanDto.js";
import type * as sharing from "../sharing.js";
import type * as storageReferences from "../storageReferences.js";
import type * as stripe from "../stripe.js";
import type * as subscriptions from "../subscriptions.js";
import type * as tags from "../tags.js";
import type * as teamReviews from "../teamReviews.js";
import type * as validators from "../validators.js";
import type * as workspaceAccess from "../workspaceAccess.js";
import type * as workspaceMembers from "../workspaceMembers.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  account: typeof account;
  accountDeletionState: typeof accountDeletionState;
  agentAvatars: typeof agentAvatars;
  annotations: typeof annotations;
  auth: typeof auth;
  avatarUploadPolicy: typeof avatarUploadPolicy;
  cli: typeof cli;
  collections: typeof collections;
  commentLimits: typeof commentLimits;
  comments: typeof comments;
  crons: typeof crons;
  dataExport: typeof dataExport;
  dataExportActions: typeof dataExportActions;
  dataExportRedaction: typeof dataExportRedaction;
  entitlements: typeof entitlements;
  filePlanMentionIndex: typeof filePlanMentionIndex;
  filePlanMentions: typeof filePlanMentions;
  http: typeof http;
  ownerPlanScan: typeof ownerPlanScan;
  planCleanup: typeof planCleanup;
  planDeletion: typeof planDeletion;
  planLinks: typeof planLinks;
  planMetadata: typeof planMetadata;
  planPreferences: typeof planPreferences;
  planReads: typeof planReads;
  planSessionCost: typeof planSessionCost;
  planSourcePath: typeof planSourcePath;
  planTags: typeof planTags;
  planVersioning: typeof planVersioning;
  planVersions: typeof planVersions;
  planViews: typeof planViews;
  planVisibility: typeof planVisibility;
  plannotator: typeof plannotator;
  plannotatorLive: typeof plannotatorLive;
  plans: typeof plans;
  privacy: typeof privacy;
  shareAccess: typeof shareAccess;
  sharedPlanDto: typeof sharedPlanDto;
  sharing: typeof sharing;
  storageReferences: typeof storageReferences;
  stripe: typeof stripe;
  subscriptions: typeof subscriptions;
  tags: typeof tags;
  teamReviews: typeof teamReviews;
  validators: typeof validators;
  workspaceAccess: typeof workspaceAccess;
  workspaceMembers: typeof workspaceMembers;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  betterAuth: import("@convex-dev/better-auth/_generated/component.js").ComponentApi<"betterAuth">;
  stripe: import("@convex-dev/stripe/_generated/component.js").ComponentApi<"stripe">;
};
