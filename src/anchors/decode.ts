// 実機のスクリーンショットから切り出したテンプレート(輝度値＋マスク)のデコード。
// マスクが1の画素だけを照合に使うので、背景が透ける部分や毎回変わる部分は影響しない。

import type { AnchorTemplate } from '../lib/anchorMatch';

export interface EncodedTemplate {
  id: string;
  label: string;
  width: number;
  height: number;
  gray: string;
  mask: string;
}

function decodeBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function decodeTemplate(encoded: EncodedTemplate): AnchorTemplate {
  return {
    id: encoded.id,
    label: encoded.label,
    width: encoded.width,
    height: encoded.height,
    gray: decodeBytes(encoded.gray),
    mask: decodeBytes(encoded.mask),
  };
}
