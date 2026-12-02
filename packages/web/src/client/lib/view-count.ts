/** Compact count: 999, 1.2k, 12k. */
export function formatCompactCount(count: number): string {
  if (count < 1000) return String(count);
  if (count < 10_000) return `${(count / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `${Math.floor(count / 1000)}k`;
}

/** `1 view`, `12 views`, `1.2k views`. */
export function formatViewCount(count: number): string {
  return `${formatCompactCount(count)} ${count === 1 ? 'view' : 'views'}`;
}
