import { describe, expect, it } from 'vitest';
import { hammingDistance, hammingRatio, packBits } from './hamming';

describe('packBits', () => {
  it('8bit単位でパックする', () => {
    const bits = [true, false, true, false, false, false, false, false];
    const packed = packBits(bits);
    expect(packed.length).toBe(1);
    expect(packed[0]).toBe(0b00000101);
  });
});

describe('hammingDistance / hammingRatio', () => {
  it('同じ指紋なら距離0・比率0', () => {
    const a = new Uint8Array([0b10110010, 0b00001111]);
    const b = new Uint8Array([0b10110010, 0b00001111]);
    expect(hammingDistance(a, b)).toBe(0);
    expect(hammingRatio(a, b)).toBe(0);
  });

  it('1ビットだけ違えば距離1', () => {
    const a = new Uint8Array([0b00000000]);
    const b = new Uint8Array([0b00000001]);
    expect(hammingDistance(a, b)).toBe(1);
    expect(hammingRatio(a, b)).toBeCloseTo(1 / 8, 5);
  });

  it('しきい値3%未満の判定に使える比率が出る', () => {
    // 100bit中2bit違い → 2%
    const bits = 100;
    const a = packBits(Array.from({ length: bits }, (_, i) => i % 3 === 0));
    const bArr = Array.from({ length: bits }, (_, i) => i % 3 === 0);
    bArr[0] = !bArr[0];
    bArr[1] = !bArr[1];
    const b = packBits(bArr);
    expect(hammingRatio(a, b)).toBeLessThan(0.03);
  });

  it('長さが違えば比較不能として1を返す', () => {
    const a = new Uint8Array([1, 2]);
    const b = new Uint8Array([1]);
    expect(hammingRatio(a, b)).toBe(1);
  });
});
