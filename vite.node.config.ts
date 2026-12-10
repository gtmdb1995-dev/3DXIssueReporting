import { defineConfig } from 'vite';

// Node.js build of the 3DPassport login (src/api/gateway/passport.ts) for scripts/passport-check.mjs.
// Separate from the widget build: this code never goes into dist/ (CLAUDE.md rules 3 and 4).
export default defineConfig({
  build: {
    ssr: 'src/api/gateway/passport.ts',
    outDir: 'dist-node',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: { output: { entryFileNames: 'passport.js' } },
  },
});
