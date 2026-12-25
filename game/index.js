import { Container, Inventory, Item } from '../index.js';

/** Adds `app.inventory`, `entity.container` and `entity.item`. Multiplayer is there already. */
export function setup(app, game) {
  const inventory = new Inventory(app, game);
  game.addToApp('inventory', inventory);

  game.addComponent('inventory:container', {
    add: (entity, data) => new Container(inventory, entity, data),
    remove: (container) => container.destroy(),
  });
  game.addComponent('inventory:item', { add: (entity, data) => new Item(entity, data) });

  game.onEntities(({ kind, path, root }) => {
    if (kind === 'prefab' && root.item) root.item.source = path;
  });
}
