import type { Plugin } from 'vite';

// A PRODUCTION BUILD IS A PRODUCTION BUILD (2026-09-28). Used by vite.config.ts; kept here, free of Vite's
// runtime, so a unit test can check both locks without starting a build.
//
// The monorepo root's local .env sets NODE_ENV=development for the API, `envDir` makes Vite read that file, and
// Vite honours NODE_ENV from it — so every LOCAL `vite build` (browser-audit builds included) shipped React's
// development build (1.39 MB against 623 kB). Production was never affected: .env is gitignored, Cloudflare builds
// without it, and the live bundle is React's production build.

/**
 * Lock 1. Vite copies an .env file's NODE_ENV into VITE_USER_NODE_ENV — only while that is UNDEFINED — and then
 * switches the whole build to development if it says so. Claiming it (empty) before Vite reads .env keeps the
 * API's NODE_ENV out of a production build. Call it first thing in the config function.
 */
export function keepEnvFileNodeEnvOutOfProductionBuilds(command: 'build' | 'serve', mode: string): void {
  if (command === 'build' && mode === 'production') process.env.VITE_USER_NODE_ENV = '';
}

// A string that exists only in react-dom's development build.
export const REACT_DEV_MARKER = 'Download the React DevTools';

/** Lock 2, the backstop: FAIL a production build whose bundle still contains React's development build. */
export function refuseDevReact(mode: string): Plugin {
  return {
    name: 'fokak-refuse-dev-react',
    apply: 'build',
    generateBundle(_options, bundle) {
      if (mode !== 'production') return;
      for (const file of Object.values(bundle)) {
        if (file.type === 'chunk' && file.code.includes(REACT_DEV_MARKER)) {
          this.error(
            `${file.fileName} contains React's DEVELOPMENT build in a production build. NODE_ENV is being set to ` +
              `something other than "production" (check the root .env) — refusing to emit it.`,
          );
        }
      }
    },
  };
}
