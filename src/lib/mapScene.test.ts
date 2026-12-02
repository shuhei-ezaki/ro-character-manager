import { expect, it } from 'vitest';
import { mapScene, sceneAgreement } from './mapScene';

it('単色のロード画面を除外し、チャットが動いてもプレイ領域の色配置を比較する', () => {
  const width = 400, height = 300;
  const data = new Uint8ClampedArray(width * height * 4);
  const scene = () => mapScene({ width, height, data });
  expect(scene()).toBeUndefined();
  for (let i = 0; i < width * height; i++) data[i * 4] = (i % width) * 255 / width;
  const outside = scene()!;
  expect(outside).toHaveLength(96);
  data.fill(255, Math.floor(height * 0.72) * width * 4);
  expect(sceneAgreement(outside, scene()!)).toBe(1);
  for (let i = 0; i < width * height; i++) data[i * 4 + 1] = 125;
  expect(sceneAgreement(outside, scene()!)).toBe(0);
});
