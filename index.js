import { EventHandler } from 'playcanvas';

/** The name of the package, which its calls and variables on the server have in front. */
const PACKAGE = 'inventory';
/** What appears for an item without a prefab of its own. */
const BOX = '__packages/inventory/assets/Item.prefab.json';
/** How far in front of a container its items are dropped, and how high above it, in metres. */
const DROP_DISTANCE = 1;
const DROP_HEIGHT = 0.5;

/** The path of a prefab in a field of a component. */
const pathOf = (asset) => asset?.name ?? null;

/** Something that players can pick up, at `entity.item`. */
export class Item {
  /** What it was dropped as, while there is no server. */
  dropped = null;
  /** The prefab that it was added from, if there is one. */
  source = null;

  constructor(entity, { name, prefab }) {
    this.entity = entity;
    this.fields = { name, prefab: pathOf(prefab) };
  }

  /** What it is in a container, such as `apple`. */
  get name() {
    const shared = this.entity.network?.scope(PACKAGE).get('name');
    return shared ?? this.dropped ?? this.fields.name;
  }

  /** What appears when it is dropped. Null for a small box. */
  get prefab() {
    return this.fields.prefab ?? this.source;
  }
}

/**
 * A bag or a chest, at `entity.container`. In a game with a server, its functions only ask that, and
 * `change` comes when it said yes.
 *
 * Events: `change` (items).
 */
export class Container extends EventHandler {
  /** Listens to the server. */
  listener = null;

  constructor(inventory, entity, { slots, items, reach }) {
    super();
    this.inventory = inventory;
    this.entity = entity;
    this.reach = reach;
    const toItem = ({ name, prefab }) => ({ name, prefab: pathOf(prefab) });
    /** What is in it while there is no server. */
    this.own = Array.from({ length: slots }, (_, i) => (items[i] ? toItem(items[i]) : null));
    this.listen();
  }

  /** What each slot has: `{ name, prefab }`, or null if it is empty. Only to read. */
  get items() {
    return (this.isShared && this.entity.network.scope(PACKAGE).get('slots')) || this.own;
  }

  /** How many slots it has. */
  get size() {
    return this.items.length;
  }

  /** Whether the server has it, so that all players see the same. */
  get isShared() {
    return this.entity.network?.isSpawned === true;
  }

  /** Whether this player may pick up and drop with it. Also true without a server. */
  get isMine() {
    return !this.isShared || this.entity.network.isOwner;
  }

  /** The slot of the first item with a name, or -1. */
  find(name) {
    return this.items.findIndex((item) => item?.name === name);
  }

  /**
   * Picks up an entity with an Item component, into the first free slot.
   * @returns {boolean} False if that is not possible, or the server was not asked.
   */
  pickUp(entity) {
    const { item } = entity;
    if (!item) throw new Error(`"${entity.name}" has no Item component.`);
    if (this.isShared) {
      return this.knows(entity) && this.ask('pickUp', { item: entity.network.id });
    }
    if (!this.reaches(entity)) return this.refuse('pickUp', 'tooFar');
    const free = this.own.indexOf(null);
    if (free < 0) return this.refuse('pickUp', 'full');
    const { name, prefab } = item;
    entity.destroy();
    this.put([[this, free, { name, prefab }]]);
    return true;
  }

  /**
   * Puts what is in a slot on the ground in front of the container.
   * @returns {boolean} False if that is not possible, or the server was not asked.
   */
  drop(slot) {
    const item = this.items[slot];
    if (!item) return this.refuse('drop', 'gone');
    if (this.isShared) return this.ask('drop', { slot, name: item.name });
    this.put([[this, slot, null]]);
    this.inventory.spawn(this.entity, item).catch((error) => {
      console.error(`Could not drop "${item.name}":`, error);
      if (!this.own[slot]) this.put([[this, slot, item]]);
      this.refuse('drop', 'broken');
    });
    return true;
  }

  /**
   * Moves what is in a slot to another slot, also of another container. What is in there comes back.
   * @returns {boolean} False if that is not possible, or the server was not asked.
   */
  move(from, to, other = this) {
    const item = this.items[from];
    if (!item || !(to in other.items)) return this.refuse('move', 'gone');
    if (this.isShared || other.isShared) {
      if (!this.knows(other.entity) || !other.knows(this.entity)) return false;
      const about = { from, to, other: other.entity.network.id, name: item.name };
      return this.ask('move', about);
    }
    if (!this.reaches(other.entity) && !other.reaches(this.entity)) {
      return this.refuse('move', 'tooFar');
    }
    this.put([
      [this, from, other.own[to]],
      [other, to, item],
    ]);
    return true;
  }

  // --- For the package ---------------------------------------------------------------------------

  /** Fires `change` for what the server says, once it knows the entity. */
  listen() {
    const { network } = this.entity;
    if (!network || this.listener) return;
    this.listener = network.scope(PACKAGE).on('var:slots', () => this.changed());
  }

  changed() {
    this.fire('change', this.items);
  }

  /** Changes slots at once, and tells of it when all of them are as they should be. */
  put(changes) {
    for (const [container, slot, item] of changes) {
      container.own = container.own.map((old, i) => (i === slot ? item : old));
    }
    for (const container of new Set(changes.map(([container]) => container))) container.changed();
  }

  reaches(entity) {
    return this.entity.getPosition().distance(entity.getPosition()) <= this.reach;
  }

  /** Whether the server knows something too, which this container is about to use. */
  knows(entity) {
    if (entity.network?.isSpawned) return true;
    console.warn(`The server does not know "${entity.name}", as it has no Network Object.`);
    return false;
  }

  ask(action, args) {
    const scope = this.entity.network.scope(PACKAGE);
    if (scope.hasServerCode) return scope.call(action, args);
    console.warn(
      'The server of this game is without the code of Inventory. Start it again from Easel.',
    );
    return false;
  }

  refuse(action, reason) {
    this.inventory.fire('refused', { action, reason, container: this.entity });
    return false;
  }

  destroy() {
    this.listener?.off();
    this.off();
  }
}

/**
 * What the package has for the whole game, at `app.inventory`.
 *
 * Events: `refused` ({ action, reason, container }), when something did not happen that this player
 * asked for. The reasons are `gone`, `notYours`, `tooFar`, `full` and `broken`.
 */
export class Inventory extends EventHandler {
  /** @param game What Easel gives the package, to load and add prefabs with. */
  constructor(app, game) {
    super();
    this.game = game;
    app.network.on('spawn', (entity) => {
      entity.container?.listen();
      entity.container?.changed();
    });
    app.network.scope(PACKAGE).on('rpc:refused', ({ container, ...why }) => {
      this.fire('refused', { ...why, container: app.network.find(container) });
    });
  }

  /** Adds what was dropped, without a server. */
  async spawn(container, { name, prefab }) {
    const position = container.forward.clone().mulScalar(DROP_DISTANCE);
    position.add(container.getPosition());
    position.y += DROP_HEIGHT;
    const loaded = await this.game.loadPrefab(prefab ?? BOX);
    return this.game.addPrefab(loaded, {
      position,
      prepare: (root) => {
        if (root.item) root.item.dropped = name;
      },
    });
  }
}
