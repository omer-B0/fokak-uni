import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { keepEnvFileNodeEnvOutOfProductionBuilds, refuseDevReact } from './src/lib/buildGuards';
import { pagesRoutes, productFilesIn } from './src/lib/pagesRoutes';

// Preload the brand pattern from the HTML head, so it downloads alongside the JS bundle instead of after it: the
// once-per-session intro opens on the pattern, and on a first visit a late image showed flat yellow letters. The path
// is READ from src/lib/pattern.ts, which stays the one place the file is named (lib/__tests__/patternWindows.test.ts).
function preloadPattern(): Plugin {
  const source = readFileSync(new URL('./src/lib/pattern.ts', import.meta.url), 'utf8');
  const href = source.match(/export const PATTERN_SRC = '([^']+)'/)?.[1];
  if (!href) throw new Error('vite.config.ts: could not read PATTERN_SRC from src/lib/pattern.ts');
  return {
    name: 'fokak-preload-pattern',
    transformIndexHtml: () => [{ tag: 'link', attrs: { rel: 'preload', as: 'image', href, type: 'image/svg+xml' }, injectTo: 'head-prepend' }],
  };
}

// A PRODUCTION BUILD WITH NO ERROR-REPORTING DSN SAYS SO, LOUDLY, IN THE BUILD LOG.
//
// `VITE_ERROR_REPORTING_DSN` is inlined by Vite at BUILD time, so setting it on Cloudflare and not
// rebuilding changes nothing — and until 2026-10-02 nothing anywhere said whether it was set. The
// web reporter has therefore never reported anything. A notice, not a failure: shipping without
// monitoring is a choice, shipping without KNOWING is the problem.
//
// Deliberately in the build log rather than the browser console: that is where someone deploying
// actually looks, and it does not shout at every visitor.
// Cloudflare Pages `_routes.json`: the link-preview Function runs on /products/<slug>, never on a product photo
// (src/lib/pagesRoutes.ts). Written into the build output, where Cloudflare reads it.
function writePagesRoutes(): Plugin {
  let outDir = 'dist';
  return {
    name: 'fokak-pages-routes',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const publicProducts = fileURLToPath(new URL('./public/products', import.meta.url));
      writeFileSync(join(outDir, '_routes.json'), `${JSON.stringify(pagesRoutes(productFilesIn(publicProducts)), null, 2)}\n`);
    },
  };
}

function announceErrorReporting(mode: string): Plugin {
  return {
    name: 'fokak-announce-error-reporting',
    // `config` runs after Vite has loaded .env files, so this reads what the build will really inline.
    configResolved(resolved) {
      if (mode !== 'production') return;
      const dsn = resolved.env.VITE_ERROR_REPORTING_DSN;
      if (dsn) {
        console.log(`\n  fokak: error reporting is ON for this build — browser crashes POST to ${String(dsn).replace(/^(https?:\/\/[^/]+).*$/, '$1')}\n`);
        return;
      }
      console.warn(
        '\n  ⚠ fokak: VITE_ERROR_REPORTING_DSN is NOT set, so this build reports no browser errors to anyone.\n' +
          '    It is inlined at BUILD time: set it where the site is built (Cloudflare Pages → Settings →\n' +
          '    Environment variables) and build again. See docs/monitoring-options.md.\n',
      );
    },
  };
}

// Production builds never take NODE_ENV from the root .env, and refuse React's development build if one
// slips through — both in src/lib/buildGuards.ts (2026-09-28).
export default defineConfig(({ command, mode }) => {
  keepEnvFileNodeEnvOutOfProductionBuilds(command, mode);
  // THE LOCAL DEVELOPMENT MAP TOKEN (maps stage 1, 2026-11-30): the production Mapbox token is restricted to fokak.net, so
  // it draws nothing on localhost. A SEPARATE development token, restricted in the Mapbox account to localhost (and the
  // LAN address used for phone testing), goes in apps/web/.env.local as VITE_MAPBOX_TOKEN=pk.… — that file is gitignored
  // (`.env.local`, any depth). Only that one variable is read from apps/web (every other value lives in the root .env,
  // envDir below); a value already in the environment — Cloudflare's production build — always wins. No token at all:
  // the map shows "Map unavailable" and everything else works.
  if (!process.env.VITE_MAPBOX_TOKEN) {
    const webEnv = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'VITE_MAPBOX_TOKEN');
    if (webEnv.VITE_MAPBOX_TOKEN) process.env.VITE_MAPBOX_TOKEN = webEnv.VITE_MAPBOX_TOKEN;
  }
  return {
  plugins: [react(), preloadPattern(), refuseDevReact(mode), announceErrorReporting(mode), writePagesRoutes()],
  // .env lives at the monorepo root per the project's design notes, not in apps/web.
  envDir: '../..',
  server: {
    port: 5173,
    // ONE dev server, reachable on the LAN as well as localhost (2026-12-01): `VITE_API_URL` points at the LAN address
    // (http://192.168.1.16:3000), so the page must be opened at http://192.168.1.16:5173 for page and API to be the same
    // site — the only way a SameSite=Lax session cookie survives — and that is also how a phone on the same Wi-Fi tests
    // the site. Development only: `vite build` ignores it. Anyone on the same network can reach the dev server.
    host: true,
  },
  build: {
    rollupOptions: {
      output: {
        // Third-party code in its own chunk (2026-09-28): React, React DOM and the router change far less often
        // than the site, so a returning visitor keeps them cached across deploys, and no chunk passes Vite's
        // 500 kB warning. It does not change what a first visit downloads — splitting the admin panel and the
        // POS out (router.tsx) is what did that.
        // ONLY the libraries every page needs: a catch-all node_modules rule pulled the POS's QR-code library
        // into this chunk, i.e. back onto every storefront visit.
        manualChunks(id) {
          if (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler|@remix-run|cookie|set-cookie-parser)\//.test(id)) {
            return 'vendor';
          }
          return undefined;
        },
      },
    },
  },
  };
});
