import { afterEach, describe, expect, it } from 'vitest';
import { keepEnvFileNodeEnvOutOfProductionBuilds, REACT_DEV_MARKER, refuseDevReact } from '../lib/buildGuards';

// A LOCAL `vite build` shipped React's development build (2026-09-28): the root .env sets NODE_ENV=development for
// the API, and Vite reads and honours it. Two locks keep it out of every production build (lib/buildGuards.ts).
type Hook = (this: { error: (message: string) => never }, options: unknown, bundle: Record<string, unknown>) => void;
const ctx = { error: (message: string): never => { throw new Error(message); } };
const run = (mode: string, code: string) =>
  (refuseDevReact(mode).generateBundle as Hook).call(ctx, {}, { 'assets/vendor.js': { type: 'chunk', fileName: 'assets/vendor.js', code } });

afterEach(() => {
  delete process.env.VITE_USER_NODE_ENV;
});

describe('a production build', () => {
  it('does not take NODE_ENV from an .env file', () => {
    keepEnvFileNodeEnvOutOfProductionBuilds('build', 'production');
    expect(process.env.VITE_USER_NODE_ENV).toBe('');
  });

  it('leaves a development-mode build and the dev server alone', () => {
    keepEnvFileNodeEnvOutOfProductionBuilds('build', 'development');
    keepEnvFileNodeEnvOutOfProductionBuilds('serve', 'production');
    expect(process.env.VITE_USER_NODE_ENV).toBeUndefined();
  });

  it("REFUSES to emit React's development build, and lets the production build through", () => {
    expect(() => run('production', `… ${REACT_DEV_MARKER} …`)).toThrow(/DEVELOPMENT build/);
    expect(() => run('production', '… Minified React error #… …')).not.toThrow();
    expect(() => run('development', REACT_DEV_MARKER)).not.toThrow();
  });
});
