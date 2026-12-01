// 画面取り込み方法(ブラウザの画面共有 / ネイティブキャプチャアプリ)を切り替えられるようにする共通インターフェース。

export interface CaptureSession {
  /** その時点での最新フレームを ImageBitmap として取得する */
  getFrame(): Promise<ImageBitmap>;
  /** 取り込みを終了し、リソースを解放する */
  stop(): void;
  /** 取り込みが外部要因(共有停止・アプリ終了など)で止まった時に呼ばれる */
  onEnded?(callback: () => void): void;
}
