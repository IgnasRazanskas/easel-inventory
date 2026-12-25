// @vitest-environment node
// The same steps in a game that is played alone and with a server. That needs the ready-made server of
// Multiplayer, see `test/playground.ts` there. Without it, only the game alone is tested.
import type { NetworkScript } from 'easel-net';
import { hasServer, Playground, type Playing } from 'easel-net/test/playground';
import { resolve } from 'node:path';
import { Vec3, type AppBase, type Entity } from 'playcanvas';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import box from '../assets/Item.prefab.json';
import container from '../components/container.json';
import item from '../components/item.json';
import { setup } from '../game/index';
import type { Container, Refused } from '../index';
import { scriptTags } from './easel';
import { Quest } from './quest';

const APPLE = 'prefabs/Apple.prefab.json';
const BOX = '__packages/inventory/assets/Item.prefab.json';
const network = { type: 'network-object' };
const at = (...position: number[]) => ({
  ...{ type: 'transform', position, rotation: [0, 0, 0], scale: [1, 1, 1] },
});
const itemOf = (name: string, prefab: string | null) => ({ type: 'inventory:item', name, prefab });
const items = [{ name: 'gem', prefab: null }, { name: 'rope' }, { name: 'more than fits' }];
/** Behind it, in front of everyone. */
const WALL = 0.7;

const ground = new Playground({
  port: 17943,
  scene: {
    scripts: { quest: { attributes: {} } },
    objects: [
      { id: 'Quest', components: [at(0, 0, 0), network, { type: 'script:quest' }] },
      {
        id: 'Chest',
        components: [at(2, 0, 0), network, { type: 'inventory:container', slots: 2, items }],
      },
      { id: 'Apple', components: [at(1, 0, 0), network, itemOf('apple', APPLE)] },
      { id: 'Far', components: [at(9, 0, 0), network, itemOf('far', null)] },
      {
        id: 'Wall',
        components: [{ ...at(0, 0, -WALL - 0.5), scale: [1, 4, 1] }, { type: 'collider' }],
      },
    ],
  },
  prefabs: {
    [APPLE]: {
      objects: [{ id: 'New apple', components: [at(0, 0, 0), network, itemOf('apple', null)] }],
    },
    'prefabs/Player.prefab.json': {
      objects: [
        {
          id: 'Player',
          components: [
            at(0, 0, 0),
            { ...network, authority: 'owner' },
            { type: 'inventory:container', slots: 3 },
          ],
        },
      ],
    },
    [BOX]: box as never,
  },
  prepare(app, game) {
    app.scripts.add(Quest);
    // The one of the server is real.
    const hit = { distance: WALL, point: Vec3.ZERO, normal: Vec3.BACK, entity: null };
    const raycast = (_: unknown, { z }: Vec3) => (z < -0.9 ? hit : null);
    Object.assign(app, { physics: { raycast } });
    game.start(setup as never, [container, item]);
  },
});

beforeAll(async () => {
  const files = ['game/container.ts', 'game/item.ts', 'test/quest.ts'];
  await ground.bundle(
    files.map((file) => resolve(import.meta.dirname, '..', file)),
    [await scriptTags()],
  );
});
afterEach(async () => {
  await ground.stop();
  vi.restoreAllMocks();
});
afterAll(() => ground.remove());
vi.setConfig({ testTimeout: 30_000 });

const names = ({ items }: Container): (string | null)[] => items.map((one) => one?.name ?? null);
const play = (isDone: () => boolean): Promise<void> => ground.play(isDone);

interface Player extends Playing {
  bag: Container;
  chest: Container;
  quest: Quest;
  refused: string[];
  /** Entities with an Item, by what that says. */
  things(name: string): Entity[];
}

/** A game whose player has a character. */
async function start(connect: (playing: Playing) => Promise<void> | void): Promise<Player> {
  const playing = ground.createGame();
  const { app, game } = playing;
  const refused: string[] = [];
  (app as AppBase).inventory.on('refused', ({ action, reason, container }: Refused) =>
    refused.push(`${action} ${container?.name}: ${reason}`),
  );
  await connect(playing);
  const all = (): Entity[] => app.root.find((one) => 'container' in one) as Entity[];
  const own = (): Entity | undefined => all().find((one) => one.network!.isOwner);
  await play(() => own() !== undefined);
  return {
    ...{ ...playing, refused },
    bag: own()!.container!,
    chest: game.find('Chest').container!,
    quest: game.find('Quest').script!.get('quest') as unknown as Quest,
    things: (name) =>
      app.root.find((one) => (one as Entity).item?.name === name && one.enabled) as Entity[],
  };
}

/** What one player does, whatever decides about it. */
async function followTheStory(player: Player): Promise<void> {
  const { bag, chest, game, quest, refused, things } = player;
  const changes: unknown[] = [];
  bag.on('change', (items: Container['items']) => changes.push(items.length));
  expect([names(bag), names(chest)]).toEqual([
    ['torch', null, null],
    ['gem', 'rope'],
  ]);
  expect([bag.isMine, chest.isMine, bag.size, bag.reach]).toEqual([true, false, 3, 3]);

  bag.pickUp(game.find('Apple'));
  expect(names(bag)).toEqual(['torch', null, null]); // the answer takes a moment
  await play(() => bag.find('apple') === 1 && things('apple').length === 0);
  chest.move(0, 2, bag);
  await play(() => names(chest)[0] === null && bag.find('gem') === 2);
  bag.move(0, 1);
  await play(() => names(bag).join() === 'apple,torch,gem');
  expect(changes).toEqual([3, 3, 3]);

  bag.pickUp(game.find('Far'));
  chest.drop(1);
  chest.move(0, 0, bag);
  bag.move(0, 9);
  await play(() => refused.length === 4);
  expect(refused).toEqual([
    'pickUp Player: tooFar',
    'drop Chest: notYours',
    'move Chest: gone',
    'move Player: gone',
  ]);

  // In front of the wall, and not in it. What has no prefab is a box with the name of the item.
  bag.drop(0);
  await play(() => things('apple').length === 1);
  const [apple] = things('apple');
  const { x, y, z } = apple!.getPosition();
  expect([x, y, z].map((number) => Number(number.toFixed(2)))).toEqual([0, 0.5, -0.5]);
  expect([apple!.name, apple!.item!.prefab]).toEqual(['New apple', APPLE]);
  bag.drop(1);
  await play(() => things('torch').length === 1 && names(bag).join() === ',,gem');
  expect(things('torch')[0]!.network!.prefab).toBe(BOX);

  bag.pickUp(things('torch')[0]!);
  await play(() => bag.find('torch') === 0);
  quest.reward();
  await play(() => quest.said.length === 6);
  expect(quest.said).toEqual([1, -1, null, 'torch', 3, 1]);
  bag.drop(8);
  await play(() => refused.at(-1) === 'drop Player: gone');

  // Everything around the character, before that is gone.
  quest.die();
  await play(() => things('medal').length === 1 && things('gem').length === 1);
  await play(() => !bag.entity.parent && quest.said.length === 8);
  expect(quest.said.slice(6)).toEqual([0, 'prefabs/Player.prefab.json']);
  const [medal, gem] = ['medal', 'gem'].map((name) => things(name)[0]!.getPosition());
  expect(medal!.distance(gem!)).toBeGreaterThan(0.5);
}

it('works in a game that is played alone, without a connection', async () => {
  const errors = vi.spyOn(console, 'error');
  const sockets = vi.spyOn(globalThis, 'WebSocket');
  await followTheStory(await start(() => undefined));
  expect(sockets).not.toHaveBeenCalled();
  expect(errors).not.toHaveBeenCalled();
});

it.runIf(hasServer)('works the same with a server', async () => {
  const errors = vi.spyOn(console, 'error');
  await ground.startServer();
  await followTheStory(await start((playing) => ground.join(playing)));
  expect(errors).not.toHaveBeenCalled();
  expect(ground.printed).not.toMatch(/error|did nothing/);
});

it.runIf(hasServer)('keeps players from what is not theirs', async () => {
  await ground.startServer();
  const ada = await start((playing) => ground.join(playing));
  const bob = await start((playing) => ground.join(playing));
  const inBob = bob.app.root.find(
    (one) => 'container' in one && !(one as Entity).network!.isOwner,
  ) as Entity[];
  const bagOfAda = inBob.find((one) => one.name === 'Player')!.container!;

  // Both want the same one at the same moment.
  for (const { bag, game } of [ada, bob]) bag.pickUp(game.find('Apple'));
  const apples = (): number => [ada, bob].filter(({ bag }) => bag.find('apple') >= 0).length;
  await play(() => ada.refused.length + bob.refused.length === 1 && apples() === 1);
  const [slow] = [ada, bob].filter(({ refused }) => refused.length > 0);
  expect([slow!.refused, slow!.bag.find('apple')]).toEqual([['pickUp Player: gone'], -1]);

  bob.refused.length = 0;
  bagOfAda.drop(0);
  bagOfAda.move(0, 1, bob.bag);
  bob.bag.move(0, 1, bagOfAda);
  // What only a modified game sends. It saw something else in the slot, or calls what rules call.
  const call = (name: string, ...args: unknown[]): unknown =>
    bob.bag.entity.network!.call(`inventory:container.${name}`, args);
  call('dropNamed', 0, 'gold');
  call('add', { name: 'gold' });
  call('moveNamed', 'a', 'b', 'c', 'd');
  await play(() => bob.refused.length === 4);
  expect(bob.refused).toEqual([
    ...['drop Player: notYours', 'move Player: notYours', 'move Player: notYours'],
    'drop Player: gone',
  ]);
  expect(ground.printed).toContain('“Player” has no such rule');
  expect(ground.printed).toContain('it takes (from: number, to: number, name: string');

  // What someone carries stays in the game, and a chest keeps what is in it.
  const { length } = names(ada.bag).filter((name) => name);
  const lying = (): number => bob.app.root.find((one) => 'item' in one).length;
  const before = lying();
  ada.network.disconnect();
  await play(() => lying() === before + length);
  expect(names(bob.chest)).toEqual(['gem', 'rope']);
});
