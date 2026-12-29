import { defineConfig } from 'vitest/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const localMongoBinDir = path.join(
  rootDir,
  'node_modules',
  'mongodb-memory-server',
  'mongodb-binaries'
);

const env = {};
if (fs.existsSync(localMongoBinDir)) {
  env.MONGOMS_DOWNLOAD_DIR = localMongoBinDir;
}

export default defineConfig({
  test: {
    hookTimeout: 20000,
    env,
  },
});
