<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { startCapture } from '../capture/screenCapture';
  import {
    DEFAULT_NATIVE_CAPTURE_URL,
    getNativeStatus,
    startNativeCapture,
    type NativeStatus,
  } from '../capture/nativeCapture';
  import type { CaptureSession } from '../capture/types';
  import type { FoundAnchor, WorkerOutMessage } from '../worker/protocol';
  import { storage } from '../storage';
  import { registerMdSightings, resetMdDetection } from '../mdRegistry';

  let { onMdAdded }: { onMdAdded?: () => void } = $props();

  const NATIVE_URL_STORAGE_KEY = 'ct.nativeCaptureUrl';

  let session: CaptureSession | null = null;
  let worker: Worker | null = null;
  let timer: number | null = null;

  let captureSource = $state<'native' | 'browser'>('native');

  // ネイティブキャプチャアプリ関連。ウィンドウの選択はアプリ側だけで行い、
  // ここではアプリが今どの状態かを問い合わせて表示するだけにする。
  let nativeUrl = $state(localStorage.getItem(NATIVE_URL_STORAGE_KEY) ?? DEFAULT_NATIVE_CAPTURE_URL);
  let nativeStatus = $state<NativeStatus | null>(null);
  let nativeError = $state<string | null>(null);

  // 監視の共通状態
  let monitoring = $state(false);
  let intervalMs = $state(5000);
  let lastCheckedAt = $state<number | null>(null);
  let lastChanged = $state<boolean | null>(null);
  let lastRatio = $state<number | null>(null);
  let errorMessage = $state<string | null>(null);
  let previewOpen = $state(false);
  let previewCanvas: HTMLCanvasElement | undefined = $state();

  let foundAnchors = $state<FoundAnchor[]>([]);
  let missingAnchors = $state<string[]>([]);
  let lastMdSightings = $state(0);
  let mdAddedCount = $state(0);
  let mdRecordedCount = $state(0);
  let selfSightings = $state(0);
  let bestSelfScore = $state<number | null>(null);
  let characterCanvas: HTMLCanvasElement | undefined = $state();

  function drawCurrentCharacter(
    crop: { width: number; height: number; data: Uint8ClampedArray } | null,
  ): void {
    if (!characterCanvas) return;
    if (!crop) {
      characterCanvas.width = 0;
      characterCanvas.height = 0;
      return;
    }
    characterCanvas.width = crop.width;
    characterCanvas.height = crop.height;
    const ctx = characterCanvas.getContext('2d');
    if (!ctx) return;
    const pixels = new Uint8ClampedArray(crop.data.length);
    pixels.set(crop.data);
    ctx.putImageData(new ImageData(pixels, crop.width, crop.height), 0, 0);
  }

  async function checkNativeStatus(): Promise<void> {
    nativeError = null;
    localStorage.setItem(NATIVE_URL_STORAGE_KEY, nativeUrl);
    try {
      nativeStatus = await getNativeStatus(nativeUrl);
    } catch (e) {
      nativeStatus = null;
      nativeError = e instanceof Error ? e.message : 'キャプチャアプリに接続できませんでした';
    }
  }

  onMount(() => {
    if (captureSource === 'native') void checkNativeStatus();
  });

  async function start(): Promise<void> {
    errorMessage = null;

    if (captureSource === 'native') {
      await checkNativeStatus();
      if (nativeError) {
        errorMessage = nativeError;
        return;
      }
      if (!nativeStatus?.selectedTitle) {
        errorMessage = '先にキャプチャアプリでウィンドウを選択してください';
        return;
      }
    }

    try {
      session = captureSource === 'native' ? startNativeCapture(nativeUrl) : await startCapture();
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : '画面の取り込みを開始できませんでした';
      return;
    }

    worker = new Worker(new URL('../worker/imageWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<WorkerOutMessage>) => {
      const msg = ev.data;
      if (msg.type === 'diff-result') {
        lastCheckedAt = msg.at;
        lastChanged = msg.changed;
        lastRatio = msg.ratio;
        return;
      }
      if (msg.type === 'anchor-result') {
        foundAnchors = msg.found;
        missingAnchors = msg.missing;
        if (msg.searched) {
          saveAnchorLayout(msg.found);
        }
        drawAnchorBoxes();
        return;
      }
      if (msg.type === 'md-name-result') {
        lastMdSightings = msg.sightings.length;
        selfSightings = msg.sightings.filter((s) => s.isSelf).length;
        bestSelfScore = msg.sightings.reduce<number | null>(
          (best, s) => (s.selfScore !== null && (best === null || s.selfScore > best) ? s.selfScore : best),
          null,
        );
        drawCurrentCharacter(msg.currentCharacter);

        const result = registerMdSightings(msg);
        if (result.added.length > 0 || result.recorded.length > 0) {
          mdAddedCount += result.added.length;
          mdRecordedCount += result.recorded.length;
          onMdAdded?.();
        }
      }
    };

    // 前回見つけたアンカー位置を引き継ぐ
    worker.postMessage({
      type: 'init',
      anchors: storage.loadLayout().anchors.map((a) => ({
        id: a.anchorId,
        x: a.x,
        y: a.y,
        scale: a.scale,
      })),
    });

    session.onEnded?.(stop);

    monitoring = true;
    void tick();
    timer = window.setInterval(() => void tick(), intervalMs);
  }

  async function tick(): Promise<void> {
    if (!session || !worker) return;
    try {
      const bitmap = await session.getFrame();
      const at = Date.now();
      if (previewOpen && previewCanvas) {
        previewCanvas.width = bitmap.width;
        previewCanvas.height = bitmap.height;
        previewCanvas.getContext('2d')?.drawImage(bitmap, 0, 0);
      }
      worker.postMessage({ type: 'frame', at, bitmap }, [bitmap]);
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : 'フレーム取得に失敗しました';
    }
  }

  function saveAnchorLayout(anchors: FoundAnchor[]): void {
    storage.saveLayout({
      anchors: anchors.map((a) => ({ anchorId: a.id, x: a.x, y: a.y, scale: a.scale })),
    });
  }

  function drawAnchorBoxes(): void {
    if (!previewOpen || !previewCanvas) return;
    const ctx = previewCanvas.getContext('2d');
    if (!ctx) return;

    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 2;
    ctx.font = '14px sans-serif';
    ctx.fillStyle = '#22c55e';

    for (const a of foundAnchors) {
      ctx.strokeRect(a.x, a.y, a.width, a.height);
      ctx.fillText(a.label, a.x, Math.max(14, a.y - 4));
    }
  }

  function stop(): void {
    monitoring = false;
    drawCurrentCharacter(null);
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    worker?.terminate();
    resetMdDetection();
    worker = null;
    session?.stop();
    session = null;
  }

  async function saveSnapshot(): Promise<void> {
    if (!session) return;
    errorMessage = null;
    try {
      const bitmap = await session.getFrame();
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
      bitmap.close();

      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) {
        errorMessage = 'PNGの生成に失敗しました';
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ro-snapshot-${Date.now()}.png`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : 'スナップショット取得に失敗しました';
    }
  }

  onDestroy(stop);
</script>

<div class="monitor">
  <fieldset class="source" disabled={monitoring}>
    <legend>画面取り込み方法</legend>
    <label>
      <input type="radio" bind:group={captureSource} value="native" />
      Windowsキャプチャアプリ（推奨・共有中の通知が出ない）
    </label>
    <label>
      <input type="radio" bind:group={captureSource} value="browser" />
      ブラウザの画面共有（フォールバック）
    </label>

    {#if captureSource === 'native'}
      <div class="native-setup">
        <label class="url-row">
          接続先
          <input type="text" bind:value={nativeUrl} placeholder={DEFAULT_NATIVE_CAPTURE_URL} />
          <button onclick={checkNativeStatus} type="button">状態を確認</button>
        </label>
        <p class="native-status">
          {#if nativeStatus?.selectedTitle}
            キャプチャアプリの選択中ウィンドウ: {nativeStatus.selectedTitle}
          {:else if nativeStatus}
            キャプチャアプリに接続できましたが、まだウィンドウが選択されていません。アプリ側で選んでください
          {:else}
            キャプチャアプリの状態が未確認です
          {/if}
        </p>
        {#if nativeError}
          <p class="error">{nativeError}</p>
        {/if}
      </div>
    {/if}
  </fieldset>

  <div class="controls">
    {#if !monitoring}
      <button onclick={start}>監視を開始</button>
      <label>
        読み取り間隔
        <select bind:value={intervalMs}>
          <option value={5000}>5秒</option>
          <option value={10000}>10秒</option>
          <option value={30000}>30秒</option>
        </select>
      </label>
    {:else}
      <button onclick={stop}>監視を停止</button>
      <button onclick={saveSnapshot}>スナップショットを保存(等倍PNG)</button>
    {/if}
  </div>

  {#if errorMessage}
    <p class="error">{errorMessage}</p>
  {/if}

  <dl class="status">
    <dt>状態</dt>
    <dd>{monitoring ? '監視中' : '停止中'}</dd>
    <dt>最後に読んだ時刻</dt>
    <dd>{lastCheckedAt ? new Date(lastCheckedAt).toLocaleTimeString() : '-'}</dd>
    <dt>直前との差分</dt>
    <dd>
      {#if lastRatio !== null}
        {(lastRatio * 100).toFixed(1)}% ({lastChanged ? '変化あり' : '変化なし'})
      {:else}
        -
      {/if}
    </dd>
    <dt>いまのキャラ</dt>
    <dd>
      <canvas bind:this={characterCanvas} width="0" height="0" class="character"></canvas>
    </dd>
    <dt>MD名の検出</dt>
    <dd>
      直近 {lastMdSightings} 行{#if mdAddedCount > 0}（一覧に {mdAddedCount} 件追加）{/if}
    </dd>
    <dt>自キャラの入場</dt>
    <dd>
      {selfSightings} 行が一致{#if mdRecordedCount > 0}（{mdRecordedCount} 件を記録）{/if}
      {#if bestSelfScore !== null}
        ／ 最も近い行の一致度 {(bestSelfScore * 100).toFixed(0)}%
      {/if}
    </dd>
    <dt>アンカー検出</dt>
    <dd>
      {#if foundAnchors.length === 0 && missingAnchors.length === 0}
        -
      {:else}
        <ul class="anchor-list">
          {#each foundAnchors as a (a.id)}
            <li>
              {a.label}: ({a.x}, {a.y}) 倍率{a.scale} 一致率{(a.score * 100).toFixed(1)}%
            </li>
          {/each}
          {#each missingAnchors as label (label)}
            <li class="missing">{label}: 未検出</li>
          {/each}
        </ul>
      {/if}
    </dd>
  </dl>

  <label class="preview-toggle">
    <input type="checkbox" bind:checked={previewOpen} />
    プレビューを表示
  </label>
  {#if previewOpen}
    <canvas bind:this={previewCanvas} class="preview"></canvas>
  {/if}
</div>

<style>
  .monitor {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .source {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    border: 1px solid #ccc;
    border-radius: 4px;
    padding: 0.75rem;
  }
  .native-setup {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin-top: 0.25rem;
    padding-left: 1.25rem;
  }
  .url-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .url-row input[type='text'] {
    flex: 1;
    min-width: 200px;
  }
  .native-status {
    margin: 0;
    color: #444;
  }
  .controls {
    display: flex;
    align-items: center;
    gap: 1rem;
  }
  .status {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.25rem 1rem;
    margin: 0;
  }
  .status dt {
    font-weight: bold;
  }
  .error {
    color: #b91c1c;
  }
  .character {
    display: block;
    image-rendering: pixelated;
    transform: scale(1.5);
    transform-origin: left center;
    margin: 0.3rem 0;
  }
  .anchor-list {
    margin: 0;
    padding-left: 1.2rem;
  }
  .anchor-list .missing {
    color: #b45309;
  }
  .preview {
    max-width: 100%;
    border: 1px solid #ccc;
  }
</style>
