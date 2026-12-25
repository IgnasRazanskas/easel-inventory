# Inventory

Bags, chests and things that lie around, for one player or several. Its rules decide who gets what. They run in the game of
someone who plays alone, and on the server of the package
[Multiplayer](https://github.com/IgnasRazanskas/easel-multiplayer) when several play. The scripts of the game are the same in both.

## Setup

Add Inventory in **File ▸ Package Manager…**. Easel adds Multiplayer (`easel-net`) with it. That is all: a game for one player
needs no server, and one for several has the rules of Inventory on its server by itself. Nobody has to write or install Rust.

Then give the player a bag:

- **For one player**, with the character placed in the scene: add a **Container** and a **Network Object** with the authority **Owner** to the
  character. With **Server** the character belongs to nobody, and nobody may use its bag.
- **For several players**: add both to the root of the player prefab. Whoever spawns it says whose it is, for example the `playerJoined` of
  [a rule](#in-rules). That works alone too.

## Containers and items

Both are in **Add Component ▸ Inventory**. Their objects also need a **Network Object** (`network-object`), also in a game for one player:
without it, they do nothing and the console says so. In a prefab, both have to be on the root.

**Container** (`inventory:container`) holds items in slots, one in each. Give one to the player prefab, as their bag,
and one to each chest:

```json
{
  "type": "inventory:container",
  "slots": 8,
  "items": [{ "name": "apple", "prefab": "prefabs/Apple.prefab.json" }, { "name": "rope" }]
}
```

| Field   | Default | Meaning                                                                                                                                                                |
| ------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `slots` | `12`    | How many items fit in, from 1 to 200                                                                                                                                   |
| `items` | `[]`    | What is in it at first, from the first slot on. Each has a `name`, and can have a `prefab`, the path of what appears when it is dropped. What does not fit is left out |
| `reach` | `3`     | How far away its player can pick up items and use [containers of nobody](#what-players-can-do), in metres. Of no use on a chest                                        |

**Item** (`inventory:item`) makes an object something to pick up:

```json
{ "type": "inventory:item", "name": "apple", "prefab": "prefabs/Apple.prefab.json" }
```

| Field    | Default  | Meaning                                                                                                                              |
| -------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `name`   | required | What it is in a container. Any text; the package gives it no meaning                                                                 |
| `prefab` | `null`   | What appears when it is dropped. Without it, the prefab that it was spawned from, or `Item`, a small box that comes with the package |

Make a prefab for each kind of item, such as `public/prefabs/Apple.prefab.json`, with a mesh, a **Collider**, a
**Rigidbody** so that it falls, a **Network Object** with the authority **Server**, and an **Item** whose `prefab` is
that prefab itself. Then place it in the scene as often as you like. An item in the scene without `prefab` becomes a box
when it is dropped, because a scene does not say from which file its objects come.

The chest of a scene belongs to nobody, and so does one that a rule spawns without an `owner`.

## In scripts

This script goes on the root of the player prefab, next to its Container. **E** picks up what is nearest, **Q** drops
the first thing in the bag, and **F** takes the first one out of the nearest chest.

```js
// src/scripts/backpack.mjs
import { Script, KEY_E, KEY_F, KEY_Q } from 'playcanvas';

export class Backpack extends Script {
  static scriptName = 'backpack';

  initialize() {
    const { container } = this.entity;
    if (!container.isMine) return; // the bag of another player

    const list = document.createElement('ol');
    list.style.cssText = 'position: fixed; left: 16px; bottom: 0; color: white; background: #000a;';
    document.body.append(list);
    const show = (items) => {
      list.textContent = '';
      for (const item of items) {
        const row = document.createElement('li');
        row.textContent = item?.name ?? '–';
        list.append(row);
      }
    };
    show(container.items);
    container.on('change', show);

    const events = [
      this.app.keyboard.on('keydown', ({ key }) => this.press(key)),
      this.app.inventory.on('refused', ({ reason }) => console.log(`Not possible: ${reason}`)),
    ];
    this.once('destroy', () => {
      list.remove();
      for (const event of events) event.off();
    });
  }

  press(key) {
    const { container } = this.entity;
    if (key === KEY_E) {
      const item = this.nearest((entity) => entity.item);
      if (item) container.pickUp(item);
    }
    if (key === KEY_Q) {
      const slot = container.items.findIndex((item) => item);
      if (slot >= 0) container.drop(slot);
    }
    if (key === KEY_F) {
      // Those of nobody: neither this bag nor that of another player.
      const isChest = (entity) =>
        entity.container && entity !== this.entity && !entity.network?.owner;
      const chest = this.nearest(isChest)?.container;
      const from = chest?.items.findIndex((item) => item) ?? -1;
      const to = container.items.indexOf(null);
      if (from >= 0 && to >= 0) chest.move(from, to, container);
    }
  }

  nearest(isRight) {
    const here = this.entity.getPosition();
    const distance = (entity) => entity.getPosition().distance(here);
    const found = this.app.root.find((entity) => entity.enabled && isRight(entity));
    return found.sort((a, b) => distance(a) - distance(b))[0];
  }
}
```

| Of `entity.container`   | Meaning                                                                                                               |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `items`                 | What each slot has: `{ name, prefab }`, or `null` if it is empty. Only read it. A new list after every change         |
| `size`                  | How many slots there are                                                                                              |
| `find(name)`            | The slot of the first item with that name, or -1                                                                      |
| `isMine`                | Whether this player may pick up and drop with it                                                                      |
| `reach`                 | The field                                                                                                             |
| `pickUp(entity)`        | Puts an entity with an Item into the first free slot, and takes it away from the scene                                |
| `drop(slot)`            | Spawns the item 1 m in front of the container, half a metre above its origin                                          |
| `move(from, to, other)` | Moves an item to the slot `to` of the container `other`, or of the same one without `other`. What is there comes back |
| `on('change', …)`       | After every change, also by other players, with `items`                                                               |

The last three functions only ask, and give nothing back. The change shows up in `items` a moment later, for all players at once. Do not
change `items` yourself.

If something did not happen, `app.inventory` has the event `refused` with
`{ action, reason, container }`, only for the player who asked. `action` is `'pickUp'`, `'drop'` or `'move'`, and
`container` the entity that was asked:

| `reason`     | Why                                                                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `'gone'`     | Someone else was faster, or the slot was empty or does not exist                                                                                             |
| `'tooFar'`   | It is out of the `reach` of the player's container                                                                                                           |
| `'full'`     | No slot is free                                                                                                                                              |
| `'notYours'` | The container or item belongs to another player                                                                                                              |
| `'broken'`   | The prefab of the item cannot be spawned. The item stays, and the server says why. In a game that is played alone, the item is gone and the console says why |

| Of `entity.item` | Meaning                                                                       |
| ---------------- | ----------------------------------------------------------------------------- |
| `name`           | What it is. A small box that was dropped has the name of what was in the slot |
| `prefab`         | What appears when it is dropped, or `null`                                    |

## What players can do

Every player is held to these rules, whatever their game sends:

- They pick up and drop only with containers that they own.
- They pick up items within the `reach` of that container. If an item has an owner, only that player can. The first one
  who asks gets it, and the others are refused with `gone`.
- They move items within and between their own containers and those of nobody, such as chests, that are within the `reach`
  of one of their own. Nobody can use the container of another player.
- Where a player is comes from their own game if the authority of the player prefab is **Owner**. A modified game can
  lie about that, and so reach further.
- When a player leaves, all that they carry is dropped where they were. Containers of the scene keep theirs.

If a rule destroys a character, for example when it dies, what it carries goes away with it. Call [`dropAll()`](#in-rules) before.

## In rules

The game's own [rules](https://github.com/IgnasRazanskas/easel-multiplayer/blob/main/docs/scripts.md) (page `easel-net/scripts` for the AI) can do more than
players: they are not held to the reach or to who owns what. This one gives everyone a character with a torch, lets them open a gate that uses up a
key, and drops what someone carries when they die:

```ts
// src/scripts/quest.ts, on an object of the scene with a Network Object
import { NetworkScript, type NetworkPlayer } from 'easel-net';
import type { Container } from 'inventory';
import type { Entity } from 'playcanvas';

export class Quest extends NetworkScript {
  static scriptName = 'quest';

  /** @attribute */
  playerPrefab: Entity | null = null;

  /** @synced */
  isGateOpen = false;

  playerJoined(player: NetworkPlayer) {
    this.app.network.spawn(this.playerPrefab!, {
      at: this.app.network.nextSpawnPoint(),
      owner: player,
      scripts: {
        'inventory:container': { items: [{ name: 'torch', prefab: 'prefabs/Torch.prefab.json' }] },
      },
    });
  }

  /** The bag of the player who called. */
  private bag() {
    const all = this.app.network.findScripts('inventory:container') as unknown as Container[];
    return all.find(({ entity }) => entity.network!.owner === this.caller!.id);
  }

  /** @server */
  openGate() {
    const bag = this.bag();
    const slot = bag?.find('key') ?? -1;
    if (slot < 0) return;
    bag!.take(slot);
    this.isGateOpen = true;
  }

  /** @server */
  giveUp() {
    const bag = this.bag();
    bag?.dropAll();
    bag?.entity.destroy();
  }
}
```

| Of `entity.container`, in rules                         | What it does                                                                                                           |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `items`, `size`, `find(name)`, `reach`                  | As in games                                                                                                            |
| `add({ name, prefab })`                                 | Puts an item into the first free slot. Gives its number, or -1 if none is free. `prefab` is a path and can be left out |
| `take(slot)`                                            | Takes an item out and gives it, or `null` if there was none. For example to use up a key                               |
| `dropAll()`                                             | Drops everything around the container                                                                                  |
| `pickUp(entity)`, `drop(slot)`, `move(from, to, other)` | As in games, but at once and without the checks above                                                                  |

- `entity.item` has `name` and `prefab` in rules too.
- An object that a rule spawned right now has no `container` yet. Give it its first items with `scripts`, as above. The other fields go there too, such as `slots`.
- `add`, `take` and `dropAll` do nothing in games, outside of rules.

Everyone gets all of `items`, so all players can know what is in every bag and chest, even if the game does not show it.

## What is not possible yet

- Several items in one slot. Each takes its own.
- Values of a single item, such as how much a tool is worn. An item is only its name and its prefab.
- Keeping what is in containers after the server ends.
- Closing a chest, or letting only some players use it. A rule can fill a chest when it should open.
- Containers and items on the children of a prefab.
- An interface that is ready to use. The [script](#in-scripts) shows how to make one.
