import { NetworkScript, type ComponentArguments } from 'easel-net';
import type { Asset } from 'playcanvas';
import about from '../components/item.json';

/** The path of a prefab, from a field of a component or from what a rule gave. */
export const pathOf = (prefab: Asset | string | null | undefined): string | null =>
  (typeof prefab === 'string' ? prefab : prefab?.name) || null;

/** Something that players can pick up, at `entity.item`. */
export class Item extends NetworkScript {
  static override component = about;

  /**
   * What it is in a container, such as `apple`. One that was dropped can have another name than its prefab.
   * @synced
   */
  name: string;

  private readonly own: string | null;

  constructor(args: ComponentArguments<{ name: string; prefab: Asset | string | null }>) {
    super(args);
    this.name = args.data.name;
    this.own = pathOf(args.data.prefab);
  }

  /** What appears when it is dropped. Null for a small box. */
  get prefab(): string | null {
    return this.own ?? this.entity.network?.prefab ?? null;
  }
}
