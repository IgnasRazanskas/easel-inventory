# Inventory

Bags, chests and things that lie around, for one player or several. With a server of the package
[Multiplayer](https://github.com/IgnasRazanskas/easel-multiplayer), that decides who gets what. The scripts of the
game are the same with and without one.

## Setup

1. Add Inventory in **File ▸ Package Manager…**. Easel adds Multiplayer (`easel-net`) with it. Choose **Allow** when
   Easel asks whether Inventory may run code on this computer: that is its part of the game's server. Without that,
   the server cannot decide anything about items.
2. For several players, choose **File ▸ Add Multiplayer Server…** if the project has no server yet. The next **Start
   Server** has the code of Inventory. It says `With the code of Inventory 1.0.0` in the **Server Console**.

A game for one player needs no server and no Rust.

## Containers and items

Both are in **Add Component ▸ Inventory**. In a game with a server, their objects also need a **Network Object**
(`network-object`), or only this game knows them. Only the root of a prefab can have them there.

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

The chest of a scene belongs to nobody, and so does one that the server spawns without an owner. The prefab in
`playerPrefab` of `server.json` belongs to its player.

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
| `isMine`                | Whether this player may pick up and drop with it. Also true without a server                                          |
| `isShared`              | Whether the server has it, so that all players see the same                                                           |
| `reach`                 | The field                                                                                                             |
| `pickUp(entity)`        | Puts an entity with an Item into the first free slot, and takes it away from the scene                                |
| `drop(slot)`            | Spawns the item 1 m in front of the container, half a metre above its origin                                          |
| `move(from, to, other)` | Moves an item to the slot `to` of the container `other`, or of the same one without `other`. What is there comes back |
| `on('change', …)`       | After every change, also by other players, with `items`                                                               |

The three functions give `false` if it was clear at once that nothing will happen. With a server, `true` only means that it
was asked: the change shows up in `items` a moment later, for all players at once.

If something did not happen, `app.inventory` has the event `refused` with
`{ action, reason, container }`, only for the player who asked. `action` is `'pickUp'`, `'drop'` or `'move'`, and
`container` the entity that was asked:

| `reason`     | Why                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------- |
| `'gone'`     | Someone else was faster, or the slot was empty or does not exist                            |
| `'tooFar'`   | It is out of the `reach` of the player's container                                          |
| `'full'`     | No slot is free                                                                             |
| `'notYours'` | The container or item belongs to another player                                             |
| `'broken'`   | The prefab of the item cannot be loaded. The item stays, and the console or server says why |

| Of `entity.item` | Meaning                                                                       |
| ---------------- | ----------------------------------------------------------------------------- |
| `name`           | What it is. A small box that was dropped has the name of what was in the slot |
| `prefab`         | What appears when it is dropped, or `null`                                    |

## What players can do

The server holds every player to these rules, whatever their game sends:

- They pick up and drop only with containers that they own.
- They pick up items within the `reach` of that container. If an item has an owner, only that player can. The first one
  who asks gets it, and the others are refused with `gone`.
- They move items within and between their own containers and those of nobody, such as chests, that are within the `reach`
  of one of their own. Nobody can use the container of another player.
- Where a player is comes from their own game if the authority of the player prefab is **Owner**. A modified game can
  lie about that, and so reach further.
- When a player leaves, all that they carry is dropped where they were. Containers of the scene keep theirs.

If a character is despawned by the game, for example when it dies, what it carries goes away with it. Call
[`drop_all`](#in-the-code-of-the-server) before.

Without a server, one player has all containers. The reach counts in the same way, but it is enough if one of the two
containers reaches the other.

## In the code of the server

The game's own server code, and that of other packages, can do more than players: it is not held to the reach or to who
owns what. Add the crate to `server/Cargo.toml` of the game:

```toml
[dependencies]
inventory-server = { path = "crates/inventory-server" }
```

Then a game can give everyone something, and drop what someone carries when they die:

```rust
// server/src/main.rs
use easel_net_server::{App, Game, PlayerId, Value, World};
use inventory_server::Item;
use std::process::ExitCode;

struct Quest;

impl Game for Quest {
    fn joined(&mut self, world: &mut World, player: PlayerId) {
        let Ok(character) = world.spawn_player(player) else {
            return;
        };
        let torch = Item::new("torch").with_prefab("prefabs/Torch.prefab.json");
        let _ = inventory_server::add(world, character, torch);
    }

    fn rpc(&mut self, world: &mut World, from: PlayerId, name: &str, _args: &Value) {
        if name == "die" {
            for character in world.objects_of(from) {
                inventory_server::drop_all(world, character);
                world.despawn(character);
            }
            let _ = world.spawn_player(from);
        }
    }
}

fn main() -> ExitCode {
    App::new(|| Quest).run()
}
```

| Function                                     | What it does                                                                      |
| -------------------------------------------- | --------------------------------------------------------------------------------- |
| `slots(world, container)`                    | What each slot has: a list of `Option<Item>`. Empty if the object is no container |
| `add(world, container, item)`                | Puts an item into the first free slot. Gives its number, or the `Refusal`         |
| `take(world, container, slot)`               | Takes an item out, as an `Option<Item>`. For example to use up a key              |
| `move_item(world, (from, slot), (to, slot))` | Moves an item, and what is in the other slot back                                 |
| `pick_up(world, container, object)`          | Puts an object with an Item into the container, and despawns it                   |
| `drop_item(world, container, slot)`          | Spawns the item in front of the container. Gives the new object                   |
| `drop_all(world, container)`                 | Drops everything around the container                                             |
| `item_of(world, object)`                     | What an object with an Item is, as an `Option<Item>`                              |

`Item` has a `name` and an optional `prefab`. `Refusal` is `Gone`, `NotYours`, `TooFar`, `Full` or `Broken`, and `as_str()`
gives it as scripts have it.

Do not write to the variable `inventory/slots` yourself. Everyone gets all of it, so all players can know what is in every
bag and chest, even if the game does not show it.

## What is not possible yet

- Several items in one slot. Each takes its own.
- Values of a single item, such as how much a tool is worn. An item is only its name and its prefab.
- Keeping what is in containers after the server ends.
- Closing a chest, or letting only some players use it. The code of the server can fill a chest when it should open.
- An interface that is ready to use. The [script](#in-scripts) shows how to make one.
