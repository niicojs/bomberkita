import { defineConfig, exports } from 'cf/config';
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' };

export default defineConfig({
  worker: {
    name: 'kita-boom',
    compatibilityDate: '2026-12-23',
    entrypoint,
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*'],
    },
    exports: {
      GameRoom: exports.durableObject({ storage: 'sqlite' }),
    },
  },
});
