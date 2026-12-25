import { join } from 'node:path';
import { defineConfig } from 'vitest/config';
import { MULTIPLAYER, scriptTags } from './test/easel';

export default defineConfig(async () => ({
  plugins: [await scriptTags()],
  resolve: {
    alias: [
      { find: /^easel-net$/, replacement: join(MULTIPLAYER, 'index.js') },
      { find: /^easel-net\/test\//, replacement: `${join(MULTIPLAYER, 'test')}/` },
    ],
    dedupe: ['playcanvas'], // both have one
  },
}));
