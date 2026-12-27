import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'edge-runtime',
    include: ['convex/**/*.vitest.ts'],
    // Each fork loads its own edge runtime. Keep Vitest's default on small runners.
    maxWorkers: availableParallelism() > 7 ? 6 : undefined,
    // Most suites cover the hosted deployment, which charges for accounts.
    env: { BILLING_ENABLED: '1' },
  },
});
