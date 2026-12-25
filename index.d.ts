import type { AppBase, Entity, EventHandler } from 'playcanvas';

/** What is in a slot of a container. */
export interface StoredItem {
  /** Such as `apple`. */
  readonly name: string;
  /** The prefab that appears when it is dropped, below `public/`. Null for a small box. */
  readonly prefab: string | null;
}

/** Something that players can pick up, at `entity.item`. */
export class Item implements StoredItem {
  /** What it is in a container. */
  readonly name: string;
  readonly prefab: string | null;
  readonly entity: Entity;
}

/**
 * A bag or a chest, at `entity.container`. In a game with a server, its functions only ask that, and
 * the event `change` comes when it said yes. If it says no, `app.inventory` has the event `refused`.
 *
 * Events: `change` (items).
 */
export class Container extends EventHandler {
  readonly entity: Entity;
  /** What each slot has, or null if it is empty. A new list after every change. */
  readonly items: readonly (StoredItem | null)[];
  /** How many slots it has. */
  readonly size: number;
  /** How far away its player can pick up items and use containers of nobody, in metres. */
  readonly reach: number;
  /** Whether the server has it, so that all players see the same. */
  readonly isShared: boolean;
  /** Whether this player may pick up and drop with it. Also true without a server. */
  readonly isMine: boolean;
  /** The slot of the first item with a name, or -1. */
  find(name: string): number;
  /** Picks up an entity with an Item component, into the first free slot. False if it cannot be. */
  pickUp(entity: Entity): boolean;
  /** Puts what is in a slot on the ground in front of the container. False if it cannot be. */
  drop(slot: number): boolean;
  /** Moves an item to another slot, also of another container. What is in there comes back. */
  move(from: number, to: number, other?: Container): boolean;
}

export interface Refused {
  action: 'pickUp' | 'drop' | 'move';
  /**
   * `gone`: someone else was faster. `notYours`: it belongs to another player. `full`: no slot is free.
   * `broken`: the prefab of the item cannot be loaded.
   */
  reason: 'gone' | 'notYours' | 'tooFar' | 'full' | 'broken';
  /** The entity whose container was asked. Null if it is gone. */
  container: Entity | null;
}

/** At `app.inventory`. Events: `refused` ({@link Refused}). */
export class Inventory extends EventHandler {
  /** Only this package makes one. */
  constructor(app: AppBase, game: object);
}

declare module 'playcanvas' {
  interface Entity {
    container?: Container;
    item?: Item;
  }
  interface AppBase {
    inventory: Inventory;
  }
}
