// Tests the code for the server: npm run test:server
//
// It only compiles in server/crates/ of a game, next to the crates of the package Multiplayer. So this puts
// both together in a temporary folder, as Easel does it in a game. Multiplayer is expected next to this
// folder, or where EASEL_NET says.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const multiplayer = resolve(process.env.EASEL_NET ?? join(root, '../easel-multiplayer'));
if (!existsSync(join(multiplayer, 'server/crates/easel-net-core'))) {
  throw new Error(`The package Multiplayer is not at ${multiplayer}. Set EASEL_NET to its folder.`);
}
// Always the same folder, so that only what changed is compiled again.
const folder = join(tmpdir(), 'easel-inventory-server');
rmSync(join(folder, 'crates'), { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
const copy = (from, to) =>
  cpSync(from, to, {
    recursive: true,
    preserveTimestamps: true,
    filter: (path) => basename(path) !== 'target',
  });
copy(join(multiplayer, 'server'), folder);
copy(join(root, 'server/inventory-server'), join(folder, 'crates/inventory-server'));

// What Easel writes there in a game. It fills in the defaults of fields that have none in their file.
const EMPTY = { string: '', asset: null, json: {} };
const describe = ({ schema, ...field }) => ({
  default: field.array ? [] : EMPTY[field.type],
  ...field,
  ...(schema ? { schema: schema.map(describe) } : {}),
});
const components = ['container', 'item'].map((name) => {
  const text = readFileSync(join(root, `components/${name}.json`), 'utf8');
  const { type, fields } = JSON.parse(text);
  return { type, fields: fields.map(describe) };
});
writeFileSync(join(folder, 'crates/easel-packages/packages.json'), JSON.stringify({ components }));

const args = ['test', '-p', 'inventory-server', ...process.argv.slice(2)];
const { status, error } = spawnSync('cargo', args, {
  cwd: folder,
  stdio: 'inherit',
  env: { CARGO_TARGET_DIR: join(folder, 'target'), ...process.env },
});
if (error) console.error(`Could not start cargo: ${error.message}`);
process.exitCode = status ?? 1;
