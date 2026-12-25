Read the page `inventory/guide` before anything about items, bags, chests or loot. Do not write an
inventory of your own, and never decide in a script who gets an item.

- A bag or chest has the component `inventory:container` (`slots`, `items`, `reach`), and what lies around
  `inventory:item` (`name`, `prefab`). In a game with a server, both also need a `network-object`, on the
  root if it is a prefab.
- Make a prefab for each kind of item, with a collider, a rigidbody, and an `inventory:item` whose `prefab`
  is the path of that prefab itself. Otherwise it is a small box after it was dropped.
- In scripts, use `entity.container.pickUp(entity)`, `drop(slot)` and `move(from, to, other)`, and show
  `items` again on its event `change`. With a server they only ask, so do not change anything yourself
  after calling them. Take input only if `container.isMine`.
- `app.inventory` has the event `refused`, with a `reason`, when something did not happen.
- Code on the server gives, takes and drops items with the functions of the crate `inventory-server`, which
  `server/Cargo.toml` has to list. Call `drop_all` before you despawn a character that died. Leave
  `server/crates/` alone.
