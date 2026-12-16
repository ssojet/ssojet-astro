import { defineConfig } from 'tsup'

// ESM only, like Astro. `astro`, its virtual modules and @ssojet/server-js stay
// external: Astro's own Vite build resolves them in the app.
export default defineConfig({
  entry: {
    index: 'src/index.ts',
    middleware: 'src/middleware.ts',
    'routes/auth': 'src/routes/auth.ts',
  },
  format: ['esm'],
  dts: true,
  clean: true,
  target: 'es2022',
  platform: 'neutral',
  external: ['astro', /^astro:/, /^virtual:/, '@ssojet/server-js'],
  splitting: true,
})
