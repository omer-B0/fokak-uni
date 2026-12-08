import { buildApp } from './app.js';
import { loadEnv } from './config/env.js';

const env = loadEnv();
const app = await buildApp(env);

// Only registered here (the actual server process), not inside buildApp()
// itself — buildApp() is called once per test file across the suite, and
// attaching a new process-level listener each time would leak listeners.
// Node's own guidance is that it's not safe to resume normal operation
// after an uncaughtException, so this reports then exits rather than
// trying to keep serving requests from a possibly-corrupted state; Railway's
// restartPolicyType = "ON_FAILURE" (railway.toml) brings the process back.
process.on('uncaughtException', (error) => {
  app.log.fatal(error);
  app.reportError(error, { source: 'uncaughtException' });
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  app.log.fatal(reason);
  app.reportError(reason, { source: 'unhandledRejection' });
  process.exit(1);
});

try {
  await app.listen({ port: env.PORT, host: '0.0.0.0' });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
