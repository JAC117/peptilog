import { defineConfig } from 'vitest/config'

// Separate from vite.config.ts so the Home Assistant add-on build (which copies
// vite.config.ts into peptilog/app) never depends on test tooling.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts', 'tests/server/**/*.test.ts'],
  },
})
