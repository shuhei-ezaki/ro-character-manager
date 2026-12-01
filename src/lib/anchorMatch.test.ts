import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { anchorTemplates } from '../anchors';
import {
  downscaleFrame,
  downscaleTemplate,
  findAnchor,
  scaleTemplate,
  scoreAt,
  type AnchorTemplate,
} from './anchorMatch';
import type { GrayFrame } from './frameDiff';

function solidTemplate(width: number, height: number, value: number): AnchorTemplate {
  return {
    id: 'test',
    label: 'test',
    width,
    height,
    gray: new Uint8Array(width * height).fill(value),
    mask: new Uint8Array(width * height).fill(1),
  };
}

function solidFrame(width: number, height: number, value: number): GrayFrame {
  return { width, height, data: new Uint8Array(width * height).fill(value) };
}

describe('scoreAt', () => {
  it('完全に一致すれば1', () => {
    const frame = solidFrame(10, 10, 200);
    const template = solidTemplate(4, 4, 200);
    expect(scoreAt(frame, 3, 3, template)).toBe(1);
  });

  it('範囲外なら0', () => {
    const frame = solidFrame(10, 10, 200);
    const template = solidTemplate(4, 4, 200);
    expect(scoreAt(frame, 8, 8, template)).toBe(0);
  });

  it('マスクが0の画素は一致率に影響しない', () => {
    const frame = solidFrame(10, 10, 200);
    const template = solidTemplate(4, 4, 200);
    // 1画素だけ全く違う値にし、その画素をマスクで除外する
    template.gray[5] = 0;
    expect(scoreAt(frame, 0, 0, template)).toBeLessThan(1);

    template.mask[5] = 0;
    expect(scoreAt(frame, 0, 0, template)).toBe(1);
  });
});

describe('downscaleFrame / downscaleTemplate', () => {
  it('指定倍率で縮小する', () => {
    const frame = solidFrame(8, 8, 100);
    const small = downscaleFrame(frame, 4);
    expect(small.width).toBe(2);
    expect(small.height).toBe(2);
    expect(Array.from(small.data)).toEqual([100, 100, 100, 100]);
  });

  it('除外画素を含むブロックはまるごと除外する', () => {
    const template = solidTemplate(4, 4, 100);
    template.mask[0] = 0;
    const small = downscaleTemplate(template, 2);
    expect(small.width).toBe(2);
    expect(Array.from(small.mask)).toEqual([0, 1, 1, 1]);
  });
});

describe('scaleTemplate', () => {
  it('倍率1ならそのまま返す', () => {
    const template = solidTemplate(4, 4, 100);
    expect(scaleTemplate(template, 1)).toBe(template);
  });

  it('2倍にすると幅と高さが倍になる', () => {
    const scaled = scaleTemplate(solidTemplate(4, 4, 100), 2);
    expect(scaled.width).toBe(8);
    expect(scaled.height).toBe(8);
  });
});

describe('findAnchor', () => {
  it('埋め込んだテンプレートを正しい位置で見つける', () => {
    const frame = solidFrame(80, 80, 30);
    const template = solidTemplate(8, 8, 220);
    // (24, 16) にテンプレートを埋め込む
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        frame.data[(16 + y) * frame.width + (24 + x)] = 220;
      }
    }

    const match = findAnchor(frame, template, { coarseFactor: 4 });
    expect(match).not.toBeNull();
    expect(match!.x).toBe(24);
    expect(match!.y).toBe(16);
    expect(match!.score).toBe(1);
  });

  it('存在しなければ null を返す', () => {
    const frame = solidFrame(80, 80, 30);
    const template = solidTemplate(8, 8, 220);
    expect(findAnchor(frame, template, { coarseFactor: 4 })).toBeNull();
  });
});

describe('実機フレームでのアンカー検出', () => {
  function loadFixture(name: string): GrayFrame {
    const path = resolve(process.cwd(), `src/lib/__fixtures__/${name}`);
    return { width: 400, height: 300, data: new Uint8Array(readFileSync(path)) };
  }

  const template = anchorTemplates.find((a) => a.id === 'toolbar-gear')!;

  it('アンカー作成元とは別タイミングのフレームから、期待位置で検出する', () => {
    const match = findAnchor(loadFixture('toolbar-region-400x300.gray'), template);

    expect(match).not.toBeNull();
    // 切り出し元の全体画像では (16, 191)。フィクスチャは y=100 からの切り出しなので (16, 91)
    expect(match!.x).toBe(16);
    expect(match!.y).toBe(91);
    expect(match!.score).toBeGreaterThanOrEqual(0.95);
  });

  it('Windows Graphics Captureで取り込んだフレームからも検出する', () => {
    // 取り込み方式を変えると画像サイズと原点がずれるため、座標ではなく
    // 「見つかること」と一致率を確かめる。
    const match = findAnchor(loadFixture('toolbar-region-wgc-400x300.gray'), template);

    expect(match).not.toBeNull();
    expect(match!.score).toBeGreaterThanOrEqual(0.95);
  });
});
