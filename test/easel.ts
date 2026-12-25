// Easel and the package Multiplayer, which this one runs in. They are next to its folder, or where EASEL
// and EASEL_NET say.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Plugin } from 'vite';

const root = resolve(import.meta.dirname, '..');

function find(name: string, variable: string, file: string): string {
  const folder = resolve(process.env[variable] ?? join(root, '..', name));
  if (existsSync(join(folder, file))) return folder;
  throw new Error(`${name} is not at ${folder}. Set ${variable} to its folder.`);
}
export const MULTIPLAYER = find('easel-multiplayer', 'EASEL_NET', 'rules/server.js');
const FILE = 'src/main/projects/template/easel-packages.mjs';

/** Writes what comments say with `@synced` and `@server` into the classes, as Easel does in a game. */
export async function scriptTags(): Promise<Plugin> {
  const { addScriptTags } = await import(
    pathToFileURL(join(find('easel-editor', 'EASEL', FILE), FILE)).href
  );
  const about = JSON.parse(readFileSync(join(MULTIPLAYER, 'package.json'), 'utf8'));
  const known = new Set<string>(about.easel.scriptTags);
  return {
    name: 'script-tags',
    enforce: 'pre',
    transform(code, id) {
      if (!/\/(?:game|test)\/\w+\.ts$/.test(id)) return undefined;
      const changed = addScriptTags(code, known, (text: string) =>
        this.parse(text, { lang: 'ts' }),
      );
      return changed && { code: changed, map: null };
    },
  };
}
