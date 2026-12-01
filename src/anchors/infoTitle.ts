import { decodeTemplate } from './decode';

// 基本情報のタイトルバー両端のボタン。名前やプレイヤーのステータスは含まない。
const shape = {
  width: 11,
  height: 11,
  mask: 'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQ==',
};

export const infoTitleLeft = decodeTemplate({
  ...shape, id: 'info-title-left', label: '基本情報タイトルバー左端',
  gray: '1tbW1tbW1tbW1tbFxcWBUUFRgcXFxcbGYXHU5tRxYMbGrnNIg5qimoNIc667Tk5eam9qXk5Ou7M/ZpKcmpySZj+zzmJ4oqu7q6J4Ys7Em2asu8a7rGabxN3dm3isw6x4m93d19fXkniBeJLX19fw8PDw8PDw8PDw8A==',
});

export const infoTitleRight = decodeTemplate({
  ...shape, id: 'info-title-right', label: '基本情報タイトルバー右端',
  gray: '1tbW1tbW1tbW1tTFxcWBUUFRgcXFwsbGYXHU5tRxYcbGrnNIi6KknIhIc6u7TlmChaOkgWFOtrM/gVkgICAgkj+zzmKLlIuQi4ucYsvEm2q7z97UxnGbw93dm3isw6x4m93b19fXkniBeJLX19Lw8PDw8PDw8PDw6Q==',
});
