import type { Entity, EventHandler } from 'playcanvas';

/** What is in a slot of a container. */
export interface StoredItem {
  /** Such as `apple`. */
  readonly name: string;
  /** The prefab that appears when it is dropped, below `public/`. Null for a small box. */
  readonly prefab: string | null;
}

/** Something that players can pick up, at `entity.item`. */
export interface Item extends StoredItem {
  readonly entity: Entity;
}

/**
 * A bag or a chest, at `entity.container`.
 *
 * In games, `pickUp`, `drop` and `move` only ask. The event `change` comes when it happened, and the event
 * `refused` of `app.inventory` if it did not. Rules can call them too, and then they happen at once.
 *
 * Events: `change` (items).
 */
export interface Container extends EventHandler {
  readonly entity: Entity;
  /** What each slot has, or null if it is empty. A new list after every change. */
  readonly items: readonly (StoredItem | null)[];
  /** How many slots it has. */
  readonly size: number;
  /** How far away its player can pick up items and use containers of nobody, in metres. */
  readonly reach: number;
  /** Whether this player may pick up and drop with it. */
  readonly isMine: boolean;
  /** The slot of the first item with a name, or -1. */
  find(name: string): number;
  /** Picks up an entity with an Item component, into the first free slot. */
  pickUp(entity: Entity): void;
  /** Puts what is in a slot on the ground in front of the container. */
  drop(slot: number): void;
  /** Moves an item to another slot, also of another container. What is in there comes back. */
  move(from: number, to: number, other?: Container): void;
  /** Only for rules: puts an item into the first free slot. Gives its number, or -1 if none is free. */
  add(item: { name: string; prefab?: string | null }): number;
  /** Only for rules: takes an item out of its slot, for example to use it up. Null if it was empty. */
  take(slot: number): StoredItem | null;
  /** Only for rules: drops everything around the container, for example before a character is destroyed. */
  dropAll(): void;
}

export interface Refused {
  action: 'pickUp' | 'drop' | 'move';
  /**
   * `gone`: someone else was faster. `notYours`: it belongs to another player. `full`: no slot is free.
   * `broken`: the prefab of the item cannot be spawned.
   */
  reason: 'gone' | 'notYours' | 'tooFar' | 'full' | 'broken';
  /** The entity whose container was asked. Null if it is gone. */
  container: Entity | null;
}

declare module 'playcanvas' {
  interface Entity {
    container?: Container;
    item?: Item;
  }
  interface AppBase {
    /** Events: `refused` ({@link Refused}), when something did not happen that this player asked for. */
    inventory: EventHandler;
  }
}
