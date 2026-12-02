import type { MdEntry } from './storage';

interface MdPreset {
  name: string;
  resetMode?: MdEntry['resetMode'];
  resetCount: number;
  minimumHours: number;
  accountLimit?: MdEntry['accountLimit'];
  source?: string;
}

// キャラクターごとの入場条件。weekly は火曜正午（日本時間）に挑戦回数が戻る。
// https://ragnarokonline.gungho.jp/special/episode/bio-labo-edda/
// https://ragnarokonline.gungho.jp/news/information/md-re-entrytime.html
const ro = 'https://ragnarokonline.gungho.jp';
const edda = ro + '/special/episode/bio-labo-edda/';
const isgard = ro + '/special/episode/isgard/';
const prayer = ro + '/special/episode/direction-of-prayer/';
const garden = ro + '/special/episode/ilusion2/';
const ghc = ro + '/special/inferno-himmelmez/';

// 2026年の育成・金策周回例 https://note.com/araraakxx/n/nc771958cc21e
// 公式の通常時の入場条件。共通制限のある難易度は同じ候補に紐付ける。
export const mdCatalog: MdPreset[] = [
  { name: '保安区域（ハード）', resetCount: 1, minimumHours: 0, source: garden },
  { name: '水上植物園（ハード）', resetCount: 1, minimumHours: 0, source: garden },
  { name: '聖域セスルムニル', resetCount: 1, minimumHours: 0, source: prayer },
  { name: 'ゲフェン夜間闘技場', resetCount: 1, minimumHours: 1, source: ro + '/special/hero-vestige/episode09/play.html' },
  { name: '飛行船墜落地', resetCount: 1, minimumHours: 1, source: ro + '/special/hero-vestige/episode08/play.html' },
  { name: '飛行船破壊作戦', resetCount: 1, minimumHours: 1, source: isgard },
  { name: 'シミュレーション戦闘', resetMode: 'weekly', resetCount: 2, minimumHours: 0, source: isgard },
  { name: '欺瞞の別荘', resetMode: 'weekly', resetCount: 2, minimumHours: 0, source: prayer },
  { name: '星座の塔', resetMode: 'weekly', resetCount: 1, minimumHours: 1, accountLimit: { period: 'weekly', count: 15 }, source: ro + '/special/constellation-tower/' },
  { name: 'ファロス燈台地下迷宮', resetMode: 'weekly', resetCount: 1, minimumHours: 3, accountLimit: { period: 'weekly', count: 15 }, source: ro + '/special/pharos-labyrinth/' },
  { name: '特異点 アルデバラン時計塔', resetMode: 'weekly', resetCount: 1, minimumHours: 3, accountLimit: { period: 'weekly', count: 7 }, source: ro + '/special/singularity-clocktower/' },
  { name: '特異点 名もなき島', resetMode: 'weekly', resetCount: 1, minimumHours: 3, accountLimit: { period: 'weekly', count: 7 }, source: ro + '/special/singularity-the-nameless-island/' },
  { name: 'タナトスの記憶', resetMode: 'none', resetCount: 1, minimumHours: 0, accountLimit: { period: 'daily', count: 1, minimumHours: 3 }, source: ro + '/special/inferno-thanatos/' },
  { name: '呪われた次元（3rd）', resetMode: 'none', resetCount: 1, minimumHours: 0, accountLimit: { period: 'daily', count: 1, minimumHours: 3 }, source: ghc },
  { name: '呪われた次元（4th）', resetMode: 'weekly', resetCount: 1, minimumHours: 3, accountLimit: { period: 'weekly', count: 7 }, source: ghc },
  { name: 'フェンリルとサラ', resetCount: 1, minimumHours: 1, source: ro + '/gameguide/worldmap/glast-sara.html' },
  { name: '生体工学研究所の記録（4thモード）', resetMode: 'weekly', resetCount: 2, minimumHours: 0, source: edda },
  { name: '生体工学研究所の記録（戦闘モード）', resetCount: 3, minimumHours: 0, accountLimit: { period: 'daily', count: 5 }, source: edda },
  { name: 'サラの記憶', resetCount: 1, minimumHours: 1, source: ro + '/gameguide/worldmap/memoryofsara.html' },
  { name: '魔神殿', resetCount: 1, minimumHours: 0, source: ro + '/gameguide/worldmap/end-of-morocc.html' },
  { name: '呪いの剣士', resetCount: 1, minimumHours: 1, source: ro + '/gameguide/worldmap/cursedknight.html' },
];

// 以前の候補から登録されたMDには引き続き当時の初期値を適用する。
const legacyPresets: MdPreset[] = [
  { name: '生体工学研究所の記録（会話モード）', resetCount: 1, minimumHours: 1 },
  { name: 'ホラーおもちゃ工場', resetCount: 1, minimumHours: 1 },
  { name: '悪夢のジターバグ', resetCount: 1, minimumHours: 1 },
  { name: '魔神の塔', resetCount: 1, minimumHours: 1 },
  { name: 'ニーズヘッグの巣', resetCount: 3, minimumHours: 4 },
  { name: '禁忌の研究所', resetCount: 3, minimumHours: 4 },
  { name: 'バコナワの棲み処', resetCount: 3, minimumHours: 2 },
];

function key(name: string): string {
  return name.normalize('NFKC').replace(/[\s\u200b\ufeff]/g, '').toLowerCase();
}

const byName = new Map([...mdCatalog, ...legacyPresets].map((preset) => [key(preset.name), preset]));
for (const [base, modes] of [
  ['ファロス燈台地下迷宮', ['ノーマル', 'ハード']],
  ['特異点 名もなき島', ['ノーマル', 'インフェルノ']],
  ['特異点 アルデバラン時計塔', ['ハード', 'チャレンジ']],
] as const) {
  for (const mode of modes) byName.set(key(base + '（' + mode + '）'), byName.get(key(base))!);
}

export function findPreset(name: string) {
  return byName.get(key(name));
}

export function withMdDefaults(md: MdEntry, recognizedName?: string): MdEntry {
  const preset = findPreset(md.catalogName ?? recognizedName ?? md.name);
  if (!preset) return md;
  return {
    ...md, catalogName: preset.name, name: md.name || preset.name,
    resetMode: md.resetMode ?? (md.resetCount === undefined ? preset.resetMode : 'daily') ?? 'daily',
    resetCount: md.resetCount ?? preset.resetCount,
    minimumHours: md.minimumHours ?? preset.minimumHours,
    accountLimit: md.accountLimit === undefined ? preset.accountLimit : md.accountLimit,
  };
}
