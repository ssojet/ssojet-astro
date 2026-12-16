import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    exclude: ['test/fixtures/**', 'node_modules/**'],
    // Builds the package, then test/fixtures/app with `astro build`, before the flow tests.
    globalSetup: ['test/global-setup.ts'],
    hookTimeout: 180_000,
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      // Thin wrappers that import Astro virtual modules: exercised by the flow
      // tests through the built app, which v8 cannot attribute back to src/.
      exclude: ['src/middleware.ts', 'src/routes/**', 'src/virtual.d.ts'],
      reporter: ['text', 'lcov'],
      thresholds: { lines: 95, statements: 95, functions: 95, branches: 90 },
    },
  },
})
