/**
 * Longest comment body, in UTF-16 code units, after trimming. Share-link
 * viewers can comment, so without a cap one viewer could write documents big
 * enough to break the thread read and the plan/account deletion that scans it.
 * Pure module: the dashboard imports it too.
 */
export const MAX_COMMENT_BODY_LENGTH = 10_000;
