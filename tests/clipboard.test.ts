import { describe, expect, it } from 'vitest';
import { AssetStore } from '../src/renderer/engine/assets';
import { Camera } from '../src/renderer/engine/camera';
import { copyItems, pasteClip } from '../src/renderer/engine/clipboard';
import { History } from '../src/renderer/engine/history';
import {
  createImage,
  createStroke,
  type ImageItem,
  type StrokeItem,
} from '../src/renderer/engine/items';
import type { Renderer } from '../src/renderer/engine/renderer';
import { Scene } from '../src/renderer/engine/scene';

const pen = { kind: 'pen' as const, color: '#000', width: 4, opacity: 1 };
const picture = { hash: 'h', mime: 'image/png', bytes: new Uint8Array([1]) };

/** A board showing (0,0)–(1000,800) at 100%. */
function board() {
  const scene = new Scene();
  const history = new History(scene);
  const camera = new Camera();
  const renderer = {
    viewBounds: () => ({
      minX: camera.x,
      minY: camera.y,
      maxX: camera.x + 1000 / camera.zoom,
      maxY: camera.y + 800 / camera.zoom,
    }),
  } as unknown as Renderer;
  const assets = new AssetStore();
  return { scene, history, camera, renderer, assets };
}

function setup() {
  const ctx = board();
  ctx.assets.add(picture);
  const pic = createImage('h', 100, 100, 50, 50, ctx.scene.allocZ());
  const line = createStroke([0, 0, 40, 0], pen, ctx.scene.allocZ());
  ctx.history.commit({ added: [pic, line], removed: [] });
  return { ...ctx, pic, line };
}

describe('copy and paste', () => {
  it('pastes new copies a step away, as one undoable change', () => {
    const { pic, line, ...ctx } = setup();
    const clip = copyItems(ctx, [line, pic])!;
    const added = pasteClip(ctx, clip);
    expect(ctx.scene.size).toBe(4);
    expect(added.map((i) => i.id)).not.toContain(pic.id);
    const copy = added.find((i) => i.type === 'image') as ImageItem;
    expect([copy.x, copy.y, copy.w]).toEqual([132, 132, 50]);
    const ink = added.find((i) => i.type === 'stroke') as StrokeItem;
    expect(ink.origin).toEqual({ x: 32, y: 32 });
    // Originals are untouched.
    expect(ctx.scene.get(pic.id)).toBe(pic);

    ctx.history.undo();
    expect(ctx.scene.size).toBe(2);
  });

  it('keeps the stacking order and comes out on top', () => {
    const { pic, line, ...ctx } = setup();
    const added = pasteClip(ctx, copyItems(ctx, [line, pic])!);
    expect(added.map((i) => i.type)).toEqual(['image', 'stroke']);
    expect(added[0].z).toBeGreaterThan(line.z);
    expect(added[1].z).toBeGreaterThan(added[0].z);
  });

  it('pasting again cascades', () => {
    const { pic, ...ctx } = setup();
    const clip = copyItems(ctx, [pic])!;
    pasteClip(ctx, clip);
    const [second] = pasteClip(ctx, clip) as ImageItem[];
    expect([second.x, second.y]).toEqual([164, 164]);
  });

  it('a cut pastes back in place', () => {
    const { pic, ...ctx } = setup();
    const clip = copyItems(ctx, [pic], true)!;
    const [copy] = pasteClip(ctx, clip) as ImageItem[];
    expect([copy.x, copy.y]).toEqual([100, 100]);
  });

  it('lands in the middle of the view when the original spot is off screen', () => {
    const { pic, ...ctx } = setup();
    const clip = copyItems(ctx, [pic])!;
    ctx.camera.x = 5000;
    ctx.camera.y = 5000;
    const [copy] = pasteClip(ctx, clip) as ImageItem[];
    expect([copy.x, copy.y]).toEqual([5475, 5375]);
  });

  it('brings its pictures along to another board', () => {
    const { pic, ...ctx } = setup();
    const clip = copyItems(ctx, [pic])!;
    const other = board();
    const [copy] = pasteClip(other, clip) as ImageItem[];
    expect(copy.asset).toBe('h');
    expect(other.assets.get('h')).toBe(picture);
    expect(other.assets.takeUnsaved()).toEqual([picture]);
  });

  it('has nothing to copy from an empty selection', () => {
    expect(copyItems(board(), [])).toBeNull();
  });
});
