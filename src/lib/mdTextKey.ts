import { encodeBits } from '../storage';
import type { MdNameSighting } from '../worker/protocol';
import { fingerprintRegion } from './textMask';

/** 入場ログの文字色（実画面では RGB 0,255,156）を使い、背景と切り抜き余白を除く。 */
export function entryTextMask(image: MdNameSighting['thumbnail']) {
  const { width, height, data } = image;
  const mask = new Uint8Array(width * height);
  let count = 0;
  for (let i = 0; i < mask.length; i++) {
    const p = i * 4;
    if (data[p + 3] === 255 && data[p] <= 18 && data[p + 1] >= 237 && Math.abs(data[p + 2] - 156) <= 18) {
      mask[i] = 1;
      count++;
    }
  }
  return { width, height, data: mask, count };
}

export function mdTextKey(image: MdNameSighting['thumbnail']): string | undefined {
  const mask = entryTextMask(image);
  const { width, height, count } = mask;
  if (count < 12) return undefined;
  const text = fingerprintRegion(mask, { x: 0, y: 0, width, height });
  if (!text || text.height < 5 || count > text.width * text.height * 0.75) return undefined;
  return `${text.width}x${text.height}:${encodeBits(text.bits)}`;
}

const thumbnailKeys = new Map<string, string | undefined>();

export function savedMdTextKey(print: { textKey?: string; thumbnail?: string }): string | undefined {
  return print.textKey ?? (print.thumbnail ? thumbnailKeys.get(print.thumbnail) : undefined);
}

/** 旧版の名前画像は初回描画前に読む。保存済みの画像や入場記録は書き換えない。 */
export async function prepareMdThumbnails(prints: { textKey?: string; thumbnail?: string }[]): Promise<void> {
  const pending = new Set(prints.filter((p) => !p.textKey).map((p) => p.thumbnail));
  for (const url of pending) {
    if (!url?.startsWith('data:image/png;base64,') || thumbnailKeys.has(url)) continue;
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.drawImage(image, 0, 0);
      thumbnailKeys.set(url, mdTextKey(ctx.getImageData(0, 0, canvas.width, canvas.height)));
    } catch {
      // 壊れたサムネイルは従来のビット列で照合する。
      thumbnailKeys.set(url, undefined);
    }
  }
}
