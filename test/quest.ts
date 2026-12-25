// The rules of a game that uses this package, in TypeScript like any other.
import { NetworkScript, type NetworkPlayer } from 'easel-net';
import { Vec3 } from 'playcanvas';
import type { Container } from '../index';

const PLAYER = 'prefabs/Player.prefab.json';

export class Quest extends NetworkScript {
  static override scriptName = 'quest';

  /** @synced */
  said: unknown[] = [];

  override playerJoined(player: NetworkPlayer): void {
    this.app.network.spawn(PLAYER, {
      ...{ owner: player, position: new Vec3(0, 0, 0) },
      scripts: { 'inventory:container': { items: [{ name: 'torch' }] } },
    });
  }

  private bagOf(player: NetworkPlayer): Container {
    const all = this.app.network.findScripts('inventory:container') as unknown as Container[];
    return all.find(({ entity }) => entity.network!.owner === player.id)!;
  }

  /** @server */
  reward(): void {
    const bag = this.bagOf(this.caller!);
    this.said.push(bag.add({ name: 'medal', prefab: 'prefabs/Apple.prefab.json' }));
    this.said.push(bag.add({ name: 'one too many' }), bag.take(9), bag.take(0)?.name, bag.size);
    this.said.push(bag.find('medal'));
  }

  /** @server */
  die(): void {
    const { container, network } = this.bagOf(this.caller!).entity;
    container!.dropAll();
    this.said.push(container!.items.filter((item) => item).length, network!.prefab);
    container!.entity.destroy();
  }
}
