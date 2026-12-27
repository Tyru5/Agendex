// Convex documents are capped at 1 MiB; plans and their version snapshots
// store content + title + metadata together, so keep the sum well under it.
export const MAX_SYNC_CONTENT_BYTES = 900_000;
export const MAX_SYNC_TITLE_LENGTH = 1_000;
export const MAX_SYNC_METADATA_BYTES = 64_000;

function exceedsUtf8Limit(value: string, limit: number): boolean {
  // Each UTF-16 code unit needs between one and three UTF-8 bytes. Only
  // allocate an encoded copy when the length alone cannot settle the check.
  if (value.length * 3 <= limit) return false;
  return value.length > limit || new TextEncoder().encode(value).byteLength > limit;
}

/** Check the parsed plan, not the file size or the size of the entire HTTP body. */
export function cliSyncPayloadSizeError(body: {
  title: string;
  content: string;
  metadata?: unknown;
}): { error: string; field: 'content' | 'title' | 'metadata'; limit: number } | null {
  if (exceedsUtf8Limit(body.content, MAX_SYNC_CONTENT_BYTES)) {
    return {
      error: `Plan content exceeds the ${MAX_SYNC_CONTENT_BYTES}-byte sync limit`,
      field: 'content',
      limit: MAX_SYNC_CONTENT_BYTES,
    };
  }
  if (body.title.length > MAX_SYNC_TITLE_LENGTH) {
    return {
      error: `Plan title exceeds the ${MAX_SYNC_TITLE_LENGTH}-character sync limit`,
      field: 'title',
      limit: MAX_SYNC_TITLE_LENGTH,
    };
  }
  if (body.metadata !== undefined) {
    let tooLarge: boolean;
    try {
      tooLarge = exceedsUtf8Limit(JSON.stringify(body.metadata) ?? '', MAX_SYNC_METADATA_BYTES);
    } catch {
      tooLarge = true;
    }
    if (tooLarge) {
      return {
        error: `Plan metadata exceeds the ${MAX_SYNC_METADATA_BYTES}-byte sync limit`,
        field: 'metadata',
        limit: MAX_SYNC_METADATA_BYTES,
      };
    }
  }
  return null;
}
