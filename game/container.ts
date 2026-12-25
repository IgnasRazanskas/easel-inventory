import { NetworkScript, type ComponentArguments, type NetworkPlayer } from 'easel-net';
import { math, Quat, Vec3, type Asset, type Entity } from 'playcanvas';
import about from '../components/container.json';
import type { Refused, StoredItem } from '../index';
import { pathOf, type Item } from './item';

/** What appears for an item without a prefab of its own. */
const BOX = '__packages/inventory/assets/Item.prefab.json';
/** How far from a container its items are dropped, and how high above its origin, in metres. */
const DROP_DISTANCE = 1;
const DROP_HEIGHT = 0.5;
/** Half the size of a dropped item, about, so that it does not end up in a wall. */
const ITEM_SIZE = 0.2;
/** Between two items that are dropped at once, in degrees. No part of a circle, so none lands on another. */
const TURN = 137.5;

type Slots = (StoredItem | null)[];
type Reason = Refused['reason'];
interface Given {
  name: string;
  prefab?: Asset | string | null;
}
/** What Easel adds to the app, and rules have too. */
interface Physics {
  raycast(
    from: Vec3,
    direction: Vec3,
    distance: number,
    except: Entity,
  ): { distance: number } | null;
}

const itemOf = (entity: Entity | null): Item | undefined => entity?.item as unknown as Item;
const containerOf = (entity: Entity | null): Container | undefined =>
  entity?.container as unknown as Container;

/**
 * A bag or a chest, at `entity.container`. Games ask with `pickUp`, `drop` and `move`, and hear of the
 * answer by the event `change`, or by `refused` of `app.inventory`.
 *
 * The checks here are for players, whose game can ask for anything. Rules of the game that call the same
 * functions have no `caller`, and may do everything.
 *
 * Events: `change` (items).
 */
export class Container extends NetworkScript {
  static override component = about;

  /**
   * What each slot has, or null if it is empty. A new list after every change.
   * @synced
   */
  items: Slots;

  /** How far away its player can pick up items and use containers of nobody, in metres. */
  readonly reach: number;

  constructor(args: ComponentArguments<{ slots: number; items: Given[]; reach: number }>) {
    super(args);
    const { slots, items, reach } = args.data;
    this.reach = reach;
    this.items = Array.from({ length: slots }, (_, slot) => toItem(items[slot]));
  }

  /** How many slots it has. */
  get size(): number {
    return this.items.length;
  }

  /** Whether this player may pick up and drop with it. */
  get isMine(): boolean {
    return this.entity.network?.isOwner === true;
  }

  /** The slot of the first item with a name, or -1. */
  find(name: string): number {
    return this.items.findIndex((item) => item?.name === name);
  }

  itemsChanged(items: Slots): void {
    this.fire('change', items);
  }

  // --- For everyone ------------------------------------------------------------------------------

  /**
   * Picks up an entity with an Item component, into the first free slot.
   * @param entity Null if someone else was faster.
   * @server anyone
   */
  pickUp(entity: Entity | null): void {
    this.attempt('pickUp', (player) => {
      const item = itemOf(entity);
      if (!entity || !item) return 'gone';
      const owner = entity.network!.owner;
      if (player && !this.belongsTo(player)) return 'notYours';
      if (player && owner !== 0 && owner !== player.id) return 'notYours';
      if (player && !this.reaches(entity)) return 'tooFar';
      if (this.add(item) < 0) return 'full';
      entity.destroy();
      return undefined;
    });
  }

  /** Puts what is in a slot on the ground in front of the container. */
  drop(slot: number): void {
    this.dropNamed(slot, this.items[slot]?.name ?? '');
  }

  /**
   * Moves what is in a slot to another slot, also of another container. What is in there comes back.
   */
  move(from: number, to: number, other?: { readonly entity: Entity }): void {
    this.moveNamed(from, to, this.items[from]?.name ?? '', other?.entity ?? this.entity);
  }

  // --- Only for rules ----------------------------------------------------------------------------

  /**
   * Puts an item into the first free slot.
   * @returns The number of the slot, or -1 if none is free.
   */
  add(item: Given): number {
    const free = this.items.indexOf(null);
    if (free >= 0) this.items = this.items.with(free, toItem(item));
    return free;
  }

  /** Takes an item out of its slot, which is empty then. */
  take(slot: number): StoredItem | null {
    const item = this.items[slot] ?? null;
    if (item) this.items = this.items.with(slot, null);
    return item;
  }

  /** Drops everything around the container. For a character that dies, before it is destroyed. */
  dropAll(): void {
    let turn = 0;
    for (const [slot, item] of this.items.entries()) {
      if (!item || !this.place(item, turn)) continue;
      this.take(slot);
      turn += TURN;
    }
  }

  /** What players carry stays in the game. A container of the scene stays itself. */
  override playerLeft(player: NetworkPlayer): void {
    if (this.belongsTo(player) && this.entity.network!.prefab) this.dropAll();
  }

  // --- What drop and move ask --------------------------------------------------------------------

  /**
   * @param name What the player saw in the slot. Someone else can have changed that since.
   * @server anyone
   */
  private dropNamed(slot: number, name: string): void {
    this.attempt('drop', (player) => {
      if (player && !this.belongsTo(player)) return 'notYours';
      const item = this.items[slot];
      if (!item || item.name !== name) return 'gone';
      if (!this.place(item)) return 'broken';
      this.take(slot);
      return undefined;
    });
  }

  /** @server anyone */
  private moveNamed(from: number, to: number, name: string, entity: Entity | null): void {
    this.attempt('move', (player) => {
      const other = containerOf(entity);
      if (!other) return 'gone';
      const why = player && (this.whyNot(player) ?? other.whyNot(player));
      if (why) return why;
      const item = this.items[from];
      if (!item || item.name !== name || !(to in other.items)) return 'gone';
      const back = other.items[to]!;
      this.items = this.items.with(from, back);
      other.items = other.items.with(to, item);
      return undefined;
    });
  }

  /** Does what someone asked for, or tells the player why not. */
  private attempt(
    action: Refused['action'],
    rule: (player: NetworkPlayer | null) => Reason | undefined,
  ): void {
    const { caller } = this;
    const reason = rule(caller);
    if (!reason || !caller) return;
    const why: Refused = { action, reason, container: this.entity };
    this.app.network.tell(caller, 'inventory:refused', why);
  }

  private belongsTo(player: NetworkPlayer): boolean {
    return this.entity.network!.owner === player.id;
  }

  /** Players use their own containers, and those of nobody that one of their own is near. */
  private whyNot(player: NetworkPlayer): Reason | undefined {
    if (this.belongsTo(player)) return undefined;
    if (this.entity.network!.owner !== 0) return 'notYours';
    const all = this.app.network.findScripts<Container>(about.type);
    const isNear = all.some((own) => own.belongsTo(player) && own.reaches(this.entity));
    return isNear ? undefined : 'tooFar';
  }

  private reaches(entity: Entity): boolean {
    return this.entity.getPosition().distance(entity.getPosition()) <= this.reach;
  }

  /**
   * Puts an item next to the container, but not into a wall.
   * @param turn Around the container, in degrees. 0 is in front of it.
   * @returns False if its prefab cannot be used.
   */
  private place({ name, prefab }: StoredItem, turn = 0): boolean {
    const { app, entity } = this;
    const { physics } = app as unknown as { physics: Physics };
    const rotation = entity.getRotation().clone();
    rotation.mul(new Quat().setFromAxisAngle(Vec3.UP, turn));
    const direction = rotation.transformVector(Vec3.FORWARD, new Vec3());
    const position = entity.getPosition().clone();
    position.y += DROP_HEIGHT;
    const hit = physics.raycast(position, direction, DROP_DISTANCE + ITEM_SIZE, entity);
    const free = hit ? hit.distance - ITEM_SIZE : DROP_DISTANCE;
    position.add(direction.mulScalar(math.clamp(free, 0, DROP_DISTANCE)));
    try {
      app.network.spawn(prefab ?? BOX, { position, scripts: { 'inventory:item': { name } } });
      return true;
    } catch (error) {
      console.error(`Could not drop “${name}”:`, error);
      return false;
    }
  }
}

function toItem(item: Given | undefined): StoredItem | null {
  return item ? { name: item.name, prefab: pathOf(item.prefab) } : null;
}
