// @vitest-environment jsdom
import { Application, Entity, EventHandler, NullGraphicsDevice } from 'playcanvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setup } from '../game/index.js';
import type { StoredItem } from '../index.js';

type Data = Record<string, unknown>;
interface Hooks {
  add(entity: Entity, data: Data): unknown;
  remove?(component: unknown): void;
}

/** What a package has on an object or for the game, in place of a server. */
class FakeScope extends EventHandler {
  hasServerCode = true;
  vars: Data = {};
  calls: unknown[] = [];
  get = (name: string): unknown => this.vars[name];
  call(name: string, args: unknown): boolean {
    this.calls.push([name, args]);
    return true;
  }
  say(slots: (StoredItem | null)[]): void {
    this.vars['slots'] = slots;
    this.fire('var:slots', slots);
  }
}

class FakeNetwork extends EventHandler {
  isSpawned = false;
  isOwner = false;
  own = new FakeScope();
  constructor(readonly id = 0) {
    super();
  }
  scope = (): FakeScope => this.own;
  find = (id: number): unknown => entities.find((entity) => networkOf(entity)?.id === id) ?? null;
}

let app: Application;
let entities: Entity[];
let hooks: Map<string, Hooks>;
let refused: string[];
let tell: (added: object) => void;
const loadPrefab = vi.fn((path: string) => Promise.resolve({ path }));
const networkOf = (entity: Entity): FakeNetwork =>
  (entity as unknown as { network: FakeNetwork }).network;

function add(type: 'container' | 'item', x: number, data: Data, id?: number): Entity {
  const entity = new Entity(type, app);
  app.root.addChild(entity);
  entity.setPosition(x, 0, 0);
  if (id) Object.assign(entity, { network: new FakeNetwork(id) });
  const added = hooks.get(`inventory:${type}`)!.add(entity, data);
  Object.assign(entity, { [type]: added });
  entities.push(entity);
  return entity;
}
const bag = (x: number, slots: number, ...items: Data[]): Entity =>
  add('container', x, { slots, items, reach: 3 });
const names = (entity: Entity): (string | null)[] =>
  entity.container!.items.map((item) => item?.name ?? null);

/** What the server does when it spawns an object. */
function share(entity: Entity, isOwner: boolean, slots?: (StoredItem | null)[]): FakeScope {
  const network = networkOf(entity);
  Object.assign(network, { isSpawned: true, isOwner });
  if (slots) network.own.vars['slots'] = slots;
  networkOf(app as unknown as Entity).fire('spawn', entity);
  return network.own;
}

beforeEach(() => {
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  [entities, hooks, refused] = [[], new Map(), []];
  Object.assign(app, { network: new FakeNetwork() });
  setup(app, {
    loadPrefab,
    addPrefab: (prefab: { path: string }, options: { prepare: (root: Entity) => void }) => {
      const entity = add('item', 0, { name: 'item', prefab: null });
      tell({ kind: 'prefab', path: prefab.path, root: entity });
      options.prepare(entity);
      return Promise.resolve(entity);
    },
    addToApp: (name: string, value: unknown) => Object.assign(app, { [name]: value }),
    addComponent: (type: string, added: Hooks) => hooks.set(type, added),
    onEntities: (listener: typeof tell) => (tell = listener),
  });
  app.inventory.on('refused', ({ action, reason }: Data) => refused.push(`${action}: ${reason}`));
  loadPrefab.mockClear();
});
afterEach(() => app.destroy());

it('works without a server', async () => {
  const mine = bag(0, 2);
  const chest = bag(2, 2, { name: 'gem', prefab: { name: 'prefabs/Gem.prefab.json' } });
  const changes = vi.fn();
  mine.container!.on('change', changes);
  const apple = add('item', 1, { name: 'apple', prefab: null });
  expect(mine.container!.pickUp(apple)).toBe(true);
  expect(names(mine)).toEqual(['apple', null]);
  expect(chest.container!.move(0, 0, mine.container)).toBe(true);
  expect([names(mine), names(chest)]).toEqual([
    ['gem', null],
    ['apple', null],
  ]);
  expect(changes.mock.calls.map(([items]) => items[0].name)).toEqual(['apple', 'gem']);

  expect(mine.container!.pickUp(add('item', 9, { name: 'far', prefab: null }))).toBe(false);
  mine.container!.pickUp(add('item', 1, { name: 'stone', prefab: null }));
  mine.container!.pickUp(add('item', 1, { name: 'stick', prefab: null }));
  mine.container!.move(0, 0, bag(9, 1).container);
  mine.container!.move(0, 7);
  expect(refused).toEqual(['pickUp: tooFar', 'pickUp: full', 'move: tooFar', 'move: gone']);

  // The prefab of the item appears, and is the same item when someone picks it up again.
  expect(mine.container!.drop(0)).toBe(true);
  await vi.waitFor(() => expect(entities.at(-1)!.item?.name).toBe('gem'));
  expect(entities.at(-1)!.item!.prefab).toBe('prefabs/Gem.prefab.json');
  mine.container!.drop(1);
  await vi.waitFor(() => expect(entities.at(-1)!.item?.name).toBe('stone'));
  expect(loadPrefab).toHaveBeenLastCalledWith('__packages/inventory/assets/Item.prefab.json');

  // Nothing is lost if it cannot be loaded.
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  loadPrefab.mockRejectedValueOnce(new Error('Not found'));
  chest.container!.drop(0);
  expect(names(chest)).toEqual([null, null]);
  await vi.waitFor(() => expect(names(chest)).toEqual(['apple', null]));
  expect(refused.at(-1)).toBe('drop: broken');
  log.mockRestore();
});

it('only asks a server, and shows what that says', () => {
  const mine = add('container', 0, { slots: 1, items: [], reach: 3 }, 1);
  const chest = add('container', 50, { slots: 1, items: [], reach: 3 }, 2);
  const apple = add('item', 50, { name: 'item', prefab: null }, 3);
  const changes = vi.fn();
  mine.container!.on('change', changes);
  const own = share(mine, true, [null]);
  const shared = share(chest, false, [{ name: 'gem', prefab: null }]);
  share(apple, false).vars['name'] = 'apple';
  expect(changes.mock.lastCall![0]).toEqual([null]);
  expect([mine.container!.isMine, chest.container!.isMine]).toEqual([true, false]);
  expect(apple.item!.name).toBe('apple');

  // How far away things are is up to the server.
  mine.container!.pickUp(apple);
  chest.container!.move(0, 0, mine.container);
  expect(own.calls).toEqual([['pickUp', { item: 3 }]]);
  expect(shared.calls).toEqual([['move', { from: 0, to: 0, other: 1, name: 'gem' }]]);
  expect(names(mine)).toEqual([null]);
  own.say([{ name: 'apple', prefab: null }]);
  expect(changes.mock.lastCall![0]).toEqual([{ name: 'apple', prefab: null }]);
  mine.container!.drop(0);
  expect(own.calls.at(-1)).toEqual(['drop', { slot: 0, name: 'apple' }]);
  networkOf(app as unknown as Entity).own.fire('rpc:refused', {
    ...{ action: 'move', reason: 'gone', container: 2 },
  });
  expect(refused).toEqual(['move: gone']);

  // What the server does not know, or cannot do.
  const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  expect(mine.container!.move(0, 0, bag(0, 1).container)).toBe(false);
  expect(log.mock.lastCall![0]).toContain('has no Network Object');
  own.hasServerCode = false;
  expect(mine.container!.drop(0)).toBe(false);
  expect(log.mock.lastCall![0]).toContain('without the code of Inventory');
  log.mockRestore();
});
