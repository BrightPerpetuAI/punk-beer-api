import { createApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = createApp({ config, startBackgroundJobs: true });

const server = app.listen(config.port, () => {
  console.log(`Punk beer API listening on http://localhost:${config.port}`);
});

function shutdown(signal) {
  console.log(`Received ${signal}, shutting down`);
  server.close(() => {
    try {
      app.locals.stopBackgroundJobs?.();
      app.locals.store?.close?.();
    } catch (error) {
      console.error('Failed to close the database', error);
    }
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
