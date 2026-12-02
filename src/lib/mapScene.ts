// チャット・ミニマップ・ショートカットを避け、プレイ領域の色の配置を記録する。
// 各区画の平均を取るため、キャラやエフェクトの一部が動いても比較できる。
export function mapScene(image: Pick<ImageData, 'width' | 'height' | 'data'>): Uint8Array | undefined {
  const { width, height, data } = image;
  if (width < 320 || height < 240) return;
  const columns = 8, rows = 4;
  const colors = new Uint8Array(columns * rows * 3);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const sum = [0, 0, 0];
      for (let y = 0; y < 5; y++) {
        for (let x = 0; x < 5; x++) {
          const px = Math.floor(width * (0.2 + 0.6 * (col + (x + 0.5) / 5) / columns));
          const py = Math.floor(height * (0.24 + 0.42 * (row + (y + 0.5) / 5) / rows));
          const i = (py * width + px) * 4;
          for (let c = 0; c < 3; c++) sum[c] += data[i + c];
        }
      }
      colors.set(sum.map((v) => Math.round(v / 25)), (row * columns + col) * 3);
    }
  }
  // 暗転や単色に近い背景は、退出先を識別する情報が少ない。
  const diverse = [0, 1, 2].some((channel) => {
    const values = colors.filter((_, i) => i % 3 === channel).sort();
    return values[values.length - 4] - values[3] >= 32;
  });
  return diverse ? colors : undefined;
}

export function sceneAgreement(a: Uint8Array, b: Uint8Array): number {
  if (!a.length || a.length !== b.length) return 0;
  let matches = 0;
  for (let i = 0; i < a.length; i += 3) {
    if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) <= 16) matches++;
  }
  return matches / (a.length / 3);
}
