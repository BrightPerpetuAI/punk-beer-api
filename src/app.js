import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { loadConfig } from './config.js';
import { createStore } from './db/store.js';
import {
  createErrorHandler,
  jsonErrorHandler,
  notFoundHandler,
} from './middleware/error-handler.js';
import { createAuthAndLogMiddleware } from './middleware/auth-and-log.js';
import { createBeersRouter } from './routes/beers.js';
import { createHealthRouter } from './routes/health.js';
import { BeerService } from './services/beer-service.js';
import { createCache } from './services/cache.js';
import { createPunkClient } from './services/punk-client.js';

/**
 * Build an Express app. Dependencies are injectable so tests can stub Punk,
 * the cache, and the SQLite store.
 *
 * @param {object} [deps]
 * @param {ReturnType<typeof loadConfig>} [deps.config]
 * @param {ReturnType<typeof createStore>} [deps.store]
 * @param {ReturnType<typeof createCache>} [deps.cache]
 * @param {ReturnType<typeof createPunkClient>} [deps.punkClient]
 * @param {BeerService} [deps.beerService]
 * @param {{ error: Function }} [deps.logger]
 */
export function createApp(deps = {}) {
  const config = deps.config ?? loadConfig();
  const store = deps.store ?? createStore(config.databasePath);
  const cache = deps.cache ?? createCache({ ttlMs: config.cacheTtlMs });
  const punkClient = deps.punkClient ?? createPunkClient(config);
  const beerService = deps.beerService ?? new BeerService({ punkClient, cache });
  const logger = deps.logger ?? console;

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.locals.store = store;
  app.locals.cache = cache;
  app.locals.config = config;

  app.use(createHealthRouter());

  app.use('/api', createAuthAndLogMiddleware({ store, logger }));
  app.use(express.json({ limit: '32kb' }));
  app.use(jsonErrorHandler);

  app.use('/api/beers', createBeersRouter({ beerService, store }));

  if (config.serveClient && fs.existsSync(config.clientDistPath)) {
    app.use(express.static(config.clientDistPath));
    app.get(/^(?!\/api(?:\/|$)|\/health$).*/, (req, res, next) => {
      if (req.method !== 'GET') {
        next();
        return;
      }
      res.sendFile(path.join(config.clientDistPath, 'index.html'));
    });
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler({ logger, nodeEnv: config.nodeEnv }));

  return app;
}
