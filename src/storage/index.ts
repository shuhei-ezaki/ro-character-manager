// 仕様書「データ保存」節の4キー構成。書き込みは呼び出し側が変更があった時だけ行う。

export interface CharacterEntry {
  id: string;
  name: string;
  nameRegistered?: boolean;
  jobName?: string;
  account?: string;
  memo?: string;
  printId: string;
  jobPrintId?: string;
  /** チャットに残っている入場行。取り消し後も同じ行を再記録しない。 */
  visibleMdIds?: string[];
  /** 自キャラが最後に入場し、まだ退出を確認していない記録。 */
  activeMd?: { recordId: string; entranceScene?: string; sawInterior?: boolean };
}

export interface AccountLimit {
  period: 'daily' | 'weekly' | 'threeDays';
  count: number;
  minimumHours?: number;
}

export interface MdEntry {
  id: string;
  name: string;
  printId?: string;
  recordOn: 'enter' | 'clear' | 'leave';
  catalogName?: string;
  resetMode?: 'daily' | 'weekly' | 'threeDays' | 'none';
  accountLimit?: AccountLimit | null;
  hasEntered?: boolean;
  resetCount?: number;
  minimumHours?: number;
}

export interface QuestEntry {
  id: string;
  name: string;
  triggerImageId?: string;
}

export interface RecordEntry {
  id: string;
  at: number;
  exit?: { at: number; source: 'scene' | 'manual' };
  characterId: string;
  targetId: string;
  targetType: 'md' | 'quest';
  source: 'auto' | 'manual';
}

export interface CtData {
  characters: CharacterEntry[];
  mds: MdEntry[];
  quests: QuestEntry[];
  records: RecordEntry[];
  archivedCharacters?: Record<string, string>;
  archivedAccounts?: Record<string, string>;
  archivedMds?: Record<string, { name: string; thumbnail?: string }>;
}

export interface PrintEntry {
  /** MD入場行の文字色から取り出した、背景を含まない名前のキー。 */
  textKey?: string;
  id: string;
  /** ビット列指紋をBase64化したもの */
  bits: string;
  width: number;
  height: number;
  /** 表示用の小さな切り抜き画像(PNG data URL) */
  thumbnail?: string;
}

export interface CtPrints {
  characterPrints: PrintEntry[];
  jobPrints: PrintEntry[];
  mdPrints: PrintEntry[];
  triggerImages: PrintEntry[];
}

export interface AnchorLayout {
  anchorId: string;
  x: number;
  y: number;
  scale: number;
}

export interface CtLayout {
  anchors: AnchorLayout[];
}

export interface PendingReview {
  id: string;
  at: number;
  kind: 'new-character' | 'uncertain-md' | 'unmatched-trigger';
  thumbnail?: string;
}

export interface HistoryItem {
  id: string;
  at: number;
  summary: string;
  source: 'auto' | 'manual';
}

export interface CtLog {
  history: HistoryItem[];
  pending: PendingReview[];
}

const KEYS = {
  data: 'ct.data',
  prints: 'ct.prints',
  layout: 'ct.layout',
  log: 'ct.log',
} as const;

const EMPTY_DATA: CtData = { characters: [], mds: [], quests: [], records: [] };
const EMPTY_PRINTS: CtPrints = { characterPrints: [], jobPrints: [], mdPrints: [], triggerImages: [] };
const EMPTY_LAYOUT: CtLayout = { anchors: [] };
const EMPTY_LOG: CtLog = { history: [], pending: [] };
const MAX_LOG_ENTRIES = 200;

function load<T>(key: string, fallback: T): T {
  const raw = localStorage.getItem(key);
  if (!raw) return structuredClone(fallback);
  try {
    return JSON.parse(raw) as T;
  } catch {
    return structuredClone(fallback);
  }
}

function save<T>(key: string, value: T): void {
  localStorage.setItem(key, JSON.stringify(value));
}

export const storage = {
  loadData: (): CtData => load(KEYS.data, EMPTY_DATA),
  saveData: (value: CtData): void => save(KEYS.data, value),

  loadPrints: (): CtPrints => load(KEYS.prints, EMPTY_PRINTS),
  savePrints: (value: CtPrints): void => save(KEYS.prints, value),

  loadLayout: (): CtLayout => load(KEYS.layout, EMPTY_LAYOUT),
  saveLayout: (value: CtLayout): void => save(KEYS.layout, value),

  loadLog: (): CtLog => load(KEYS.log, EMPTY_LOG),
  saveLog: (value: CtLog): void => save(KEYS.log, value),
};

export function pushHistory(item: HistoryItem): void {
  const log = storage.loadLog();
  log.history.unshift(item);
  if (log.history.length > MAX_LOG_ENTRIES) {
    log.history.length = MAX_LOG_ENTRIES;
  }
  storage.saveLog(log);
}

export function encodeBits(bits: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bits.length; i++) {
    binary += String.fromCharCode(bits[i]);
  }
  return btoa(binary);
}

export function decodeBits(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function pushPending(item: PendingReview): void {
  const log = storage.loadLog();
  log.pending.unshift(item);
  storage.saveLog(log);
}
