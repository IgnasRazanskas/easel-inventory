import type { ComponentArguments } from 'easel-net';
import { EventHandler, type AppBase, type Entity } from 'playcanvas';
import { Container } from './container';
import { Item } from './item';

/** What this package needs of what Easel gives to `setup`. */
interface Game {
  addToApp(name: string, value: unknown): void;
  addComponent(type: string, hooks: object): void;
}

/** Adds `app.inventory`, `entity.container` and `entity.item`. Multiplayer is there already. */
export function setup(app: AppBase, game: Game): void {
  // It has the event `refused`, for what did not happen that this player asked for.
  const inventory = new EventHandler();
  game.addToApp('inventory', inventory);
  app.network.on('rpc:inventory:refused', (why: object) => inventory.fire('refused', why));

  for (const Type of [Container, Item]) {
    game.addComponent(Type.component.type, {
      add: (entity: Entity, data: ComponentArguments<never>['data']) =>
        new Type({ app, entity, data }),
      // The rules go by the scene file, so a change in Easel during Play counts from the next one on.
      update: () => undefined,
      remove: (component: Container | Item) => component.off(),
    });
  }
}
