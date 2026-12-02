// メインスレッド ⇄ Worker のメッセージ型。

export interface SavedAnchorPosition {
  id: string;
  x: number;
  y: number;
  scale: number;
}

/** 監視開始時に、保存済みのアンカー位置(ct.layout)をWorkerに引き継ぐ。 */
export interface InitMessage {
  type: 'init';
  anchors: SavedAnchorPosition[];
}

export interface FrameMessage {
  type: 'frame';
  at: number;
  bitmap: ImageBitmap;
}

export type WorkerInMessage = InitMessage | FrameMessage;

export interface DiffResultMessage {
  type: 'diff-result';
  at: number;
  changed: boolean;
  ratio: number;
}

export interface FoundAnchor {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  score: number;
}

export interface AnchorResultMessage {
  type: 'anchor-result';
  at: number;
  found: FoundAnchor[];
  /** 見つからなかったアンカーのラベル */
  missing: string[];
  /** この回で全体探索を行ったか(既知位置の確認だけで済んだ場合はfalse) */
  searched: boolean;
}

export interface MdNameSighting {
  textKey?: string;
  /** 行末の括弧内のキャラ名が、いまのキャラと一致したか */
  isSelf: boolean;
  /** 一致度(0〜1)。キャラ名が取れなかった場合は null */
  selfScore: number | null;
  /** 指紋の大きさ */
  width: number;
  height: number;
  /** ビットを詰めた指紋 */
  bits: Uint8Array;
  /** 切り出した場所(フレーム座標) */
  x: number;
  y: number;
  /** 前後の固定文言との一致率 */
  score: number;
  /** 一覧に出すための切り抜き画像(RGBA) */
  thumbnail: { width: number; height: number; data: Uint8ClampedArray };
}

export interface MdNameResultMessage {
  type: 'md-name-result';
  at: number;
  sightings: MdNameSighting[];
  /** 基本情報ウィンドウから読み取った、いまのキャラ名の切り抜き */
  currentCharacter: { width: number; height: number; data: Uint8ClampedArray } | null;
  characterPrint: Pick<MdNameSighting, 'width' | 'height' | 'bits'> | null;
  scene?: Uint8Array;
}

export type WorkerOutMessage = DiffResultMessage | AnchorResultMessage | MdNameResultMessage;
