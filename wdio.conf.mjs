// Runs the plugin inside the real Obsidian app (downloaded by wdio-obsidian-service), a
// session of its own for each spec in tests/obsidian/, on the latest version: the only
// one that matters. Used by the GitHub workflow;
// locally: npm run test:obsidian, which runs it in a Linux VM on its own virtual screen
// (tools/vm.mjs), never on the author's.
import path from 'path';
import { joinParts } from './tests/obsidian/parts.mjs';

const cacheDir = path.resolve('.obsidian-cache');

export const config = {
  runner: 'local',
  framework: 'mocha',
  specs: ['./tests/obsidian/**/*.e2e.mjs'],
  // One Obsidian at a time by default: two at once crash each other.
  maxInstances: Number(process.env.WDIO_MAX_INSTANCES || 1),

  capabilities: [
    {
      browserName: 'obsidian',
      browserVersion: 'latest',
      // A container's /dev/shm is often 64 MB: canvases fill it and Chrome kills the tab. Shared memory in /tmp instead.
      'goog:chromeOptions': { args: ['--disable-dev-shm-usage'] },
      'wdio:obsidianOptions': {
        installerVersion: 'latest',
        plugins: ['.'],
        vault: 'tests/obsidian/vault',
      },
    },
  ],

  services: ['obsidian'],
  reporters: ['obsidian'],
  cacheDir,
  mochaOpts: {
    ui: 'bdd',
    timeout: 60000,
    // A failed test is tried once more: one that fails twice is a failure, one
    // that passes only the second time is listed as flaky in the results.
    // WDIO_RETRIES=0 tries each once: a new or changed test is run so a few
    // times before it is committed, to catch a flake before CI hides it.
    retries: Number(process.env.WDIO_RETRIES ?? 1),
  },
  logLevel: 'warn',
  // Each spec's timings and errors, joined per version into the files the results step reads (tools/ci.mjs);
  // in CI, where each spec has a job of its own, by the results job once all are in.
  onComplete() {
    if (!process.env.WDIO_KEEP_PARTS) joinParts();
  },
};
