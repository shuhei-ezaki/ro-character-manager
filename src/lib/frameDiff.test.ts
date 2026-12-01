import { describe, expect, it } from 'vitest';
import { diffRatio, toGrayscale, type RGBAFrame } from './frameDiff';

function solidFrame(width: number, height: number, rgba: [number, number, number, number]): RGBAFrame {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = rgba[0];
    data[i + 1] = rgba[1];
    data[i + 2] = rgba[2];
    data[i + 3] = rgba[3];
  }
  return { width, height, data };
}

describe('toGrayscale', () => {
  it('白は255、黒は0になる', () => {
    const white = toGrayscale(solidFrame(2, 2, [255, 255, 255, 255]));
    const black = toGrayscale(solidFrame(2, 2, [0, 0, 0, 255]));
    expect(Array.from(white.data)).toEqual([255, 255, 255, 255]);
    expect(Array.from(black.data)).toEqual([0, 0, 0, 0]);
  });
});

describe('diffRatio', () => {
  it('同じ画像なら差分0', () => {
    const a = toGrayscale(solidFrame(4, 4, [120, 120, 120, 255]));
    const b = toGrayscale(solidFrame(4, 4, [120, 120, 120, 255]));
    expect(diffRatio(a, b)).toBe(0);
  });

  it('白と黒なら差分1', () => {
    const white = toGrayscale(solidFrame(4, 4, [255, 255, 255, 255]));
    const black = toGrayscale(solidFrame(4, 4, [0, 0, 0, 255]));
    expect(diffRatio(white, black)).toBeCloseTo(1, 5);
  });

  it('サイズが違えば1を返す', () => {
    const a = toGrayscale(solidFrame(2, 2, [0, 0, 0, 255]));
    const b = toGrayscale(solidFrame(3, 3, [0, 0, 0, 255]));
    expect(diffRatio(a, b)).toBe(1);
  });
});
