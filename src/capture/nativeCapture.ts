// ネイティブキャプチャアプリ(capture-app)との通信。
// アプリ側は localhost 上の小さなHTTPサーバーで、ウィンドウ一覧・選択・
// 現在のフレーム配信だけを行う。判定ロジックはすべてこちら側(Webアプリ)に置く。

import type { CaptureSession } from './types';

export const DEFAULT_NATIVE_CAPTURE_URL = 'http://127.0.0.1:51739';

export interface NativeWindowInfo {
  handle: string;
  title: string;
}

export interface NativeStatus {
  port: number;
  selectedHandle: string | null;
  selectedTitle: string | null;
}

async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    return body.error ?? `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

export async function listNativeWindows(baseUrl: string): Promise<NativeWindowInfo[]> {
  const res = await fetch(`${baseUrl}/windows`, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`ウィンドウ一覧を取得できませんでした: ${await parseErrorMessage(res)}`);
  }
  return (await res.json()) as NativeWindowInfo[];
}

export async function selectNativeWindow(baseUrl: string, handle: string): Promise<string> {
  const res = await fetch(`${baseUrl}/select`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ handle }),
  });
  if (!res.ok) {
    throw new Error(`ウィンドウを選択できませんでした: ${await parseErrorMessage(res)}`);
  }
  const body = (await res.json()) as { title: string };
  return body.title;
}

export async function getNativeStatus(baseUrl: string): Promise<NativeStatus> {
  const res = await fetch(`${baseUrl}/status`, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`キャプチャアプリの状態を取得できませんでした: ${await parseErrorMessage(res)}`);
  }
  return (await res.json()) as NativeStatus;
}

export function startNativeCapture(baseUrl: string): CaptureSession {
  return {
    async getFrame(): Promise<ImageBitmap> {
      const res = await fetch(`${baseUrl}/frame`, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`キャプチャアプリからフレームを取得できませんでした: ${await parseErrorMessage(res)}`);
      }
      const blob = await res.blob();
      return createImageBitmap(blob);
    },
    stop(): void {
      // クライアント側で保持するリソースはないため何もしない
    },
  };
}
