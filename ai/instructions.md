Read the page `inventory/guide` before anything about items, bags, chests or loot. Do not write an
inventory of your own, and never decide in a script who gets an item.

- A bag or chest has the component `inventory:container` (`slots`, `items`, `reach`), and what lies around
  `inventory:item` (`name`, `prefab`). Both also need a `network-object` on the same object, also in single
  player. In a prefab that is the root.
- A character that is placed in the scene of a game for one player needs `"authority": "owner"` in its
  `network-object`, or it belongs to nobody and cannot pick up anything. With several players, a rule spawns
  the character with an `owner`.
- Make a prefab for each kind of item, with a collider, a rigidbody, and an `inventory:item` whose `prefab`
  is the path of that prefab itself. Otherwise it is a small box after it was dropped.
- In scripts, use `entity.container.pickUp(entity)`, `drop(slot)` and `move(from, to, other)`, and show
  `items` again on its event `change`. They only ask, also in single player, so do not change anything
  yourself after calling them. Take input only if `container.isMine`.
- `app.inventory` has the event `refused`, with a `reason`, when something did not happen.
- Rules of the game (`NetworkScript`, page `easel-net/scripts`) give and take items with `entity.container.add({ name, prefab })` and
  `take(slot)`. Call `dropAll()` before you destroy a character that died. Inventory needs no Rust.
