import type { AssetData, Bounds } from '../../shared/types';
import type { Point } from './camera';
import {
  boundsOf,
  compareRenderOrder,
  transformItem,
  type Item,
} from './items';
import type { ToolContext } from './tools/tool';

/** How far each paste lands from the last one, in screen pixels. */
const PASTE_STEP_PX = 32;

/**
 * Copied items, with the pictures they use so they can be pasted onto
 * another board.
 */
export interface Clip {
  items: Item[];
  assets: AssetData[];
  bounds: Bounds;
  /** Top-left of the next paste; null for one step from the original. */
  next: Point | null;
}

/** Snapshot items to paste later. `cut` pastes them back where they were. */
export function copyItems(
  ctx: Pick<ToolContext, 'assets'>,
  items: readonly Item[],
  cut = false,
): Clip | null {
  const bounds = boundsOf([...items]);
  if (!bounds) return null;
  const assets = new Map<string, AssetData>();
  for (const item of items) {
    if (item.type !== 'image') continue;
    const asset = ctx.assets.get(item.asset);
    if (asset) assets.set(asset.hash, asset);
  }
  return {
    items: [...items].sort(compareRenderOrder),
    assets: [...assets.values()],
    bounds,
    next: cut ? { x: bounds.minX, y: bounds.minY } : null,
  };
}

/**
 * Add fresh copies of a clip's items as one undoable step, a step below and
 * right of the last paste, or in the middle of the view if that's off
 * screen. Returns the new items.
 */
export function pasteClip(ctx: ToolContext, clip: Clip): Item[] {
  const b = clip.bounds;
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  const step = PASTE_STEP_PX / ctx.camera.zoom;
  let at = clip.next ?? { x: b.minX + step, y: b.minY + step };
  const view = ctx.renderer.viewBounds();
  const cx = at.x + w / 2;
  const cy = at.y + h / 2;
  if (cx < view.minX || cx > view.maxX || cy < view.minY || cy > view.maxY) {
    at = {
      x: (view.minX + view.maxX - w) / 2,
      y: (view.minY + view.maxY - h) / 2,
    };
  }
  clip.next = { x: at.x + step, y: at.y + step };

  for (const asset of clip.assets) ctx.assets.add(asset);
  const shift = { dx: at.x - b.minX, dy: at.y - b.minY, s: 1, ox: 0, oy: 0 };
  // Items are in render order, so fresh z values keep them stacked the same.
  const added = clip.items.map((item) => ({
    ...transformItem(item, shift),
    id: crypto.randomUUID(),
    z: ctx.scene.allocZ(),
  }));
  ctx.history.commit({ added, removed: [] });
  return added;
}
