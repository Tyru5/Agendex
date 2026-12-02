import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'edge-runtime',
    include: ['convex/**/*.vitest.ts'],
    // Most suites cover the hosted deployment, which charges for accounts.
    env: { BILLING_ENABLED: '1' },
  },
});
