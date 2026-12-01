// 画面共有の開始とフレーム取得(ブラウザ単体で完結するフォールバック経路)。
// MediaStreamTrackProcessor (Insertable Streams) が使える場合はそれを使い、
// 使えない環境向けに <video> + canvas の方式にフォールバックする。
//
// 既定の取り込み方法はネイティブキャプチャアプリ(nativeCapture.ts)。
// こちらはgetDisplayMediaを使うため、Chromeの「画面を共有しています」通知が
// 常時表示されてしまう。ネイティブアプリを使えない環境向けの代替手段として残す。

import type { CaptureSession } from './types';

// MediaStreamTrackProcessor は環境によって lib.dom.d.ts に型がないため最小限の型を補う。
interface MediaStreamTrackProcessorLike {
  readable: ReadableStream<VideoFrame>;
}
declare const MediaStreamTrackProcessor:
  | { new (init: { track: MediaStreamTrack }): MediaStreamTrackProcessorLike }
  | undefined;

export async function startCapture(): Promise<CaptureSession> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  const [track] = stream.getVideoTracks();

  if (typeof MediaStreamTrackProcessor !== 'undefined') {
    return startProcessorCapture(stream, track);
  }
  return startVideoElementCapture(stream);
}

function startProcessorCapture(stream: MediaStream, track: MediaStreamTrack): CaptureSession {
  const processor = new MediaStreamTrackProcessor!({ track });
  const reader = processor.readable.getReader();
  let latest: VideoFrame | null = null;
  let stopped = false;

  (async () => {
    while (!stopped) {
      const { done, value } = await reader.read();
      if (done) break;
      latest?.close();
      latest = value;
    }
  })();

  return {
    async getFrame(): Promise<ImageBitmap> {
      if (!latest) {
        throw new Error('まだフレームを受信していません');
      }
      return createImageBitmap(latest);
    },
    stop(): void {
      stopped = true;
      reader.cancel().catch(() => {});
      latest?.close();
      latest = null;
      stream.getTracks().forEach((t) => t.stop());
    },
    onEnded(callback: () => void): void {
      track.addEventListener('ended', callback);
    },
  };
}

function startVideoElementCapture(stream: MediaStream): CaptureSession {
  const video = document.createElement('video');
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  void video.play();
  const [track] = stream.getVideoTracks();

  return {
    async getFrame(): Promise<ImageBitmap> {
      return createImageBitmap(video);
    },
    stop(): void {
      stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    },
    onEnded(callback: () => void): void {
      track.addEventListener('ended', callback);
    },
  };
}
