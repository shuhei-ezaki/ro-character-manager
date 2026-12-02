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
  import { registerMdSightings, resetMdDetection, type MdOverview } from '../mdRegistry';

  let { characters, onListChanged, monitoring = $bindable(false) }: {
    characters: MdOverview['characters']; onListChanged?: () => void; monitoring?: boolean;
  } = $props();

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
  let characterId = $state<string>();
  const currentCharacter = $derived(characters.find((c) => c.id === characterId));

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
        characterId = result.characterId;
        if (result.characterAdded || result.imageAdded || result.exited || result.added.length > 0 || result.recorded.length > 0) {
          mdAddedCount += result.added.length;
          mdRecordedCount += result.recorded.length;
          onListChanged?.();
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
    characterId = undefined;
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

<section class="monitor" aria-labelledby="monitor-heading">
  <header class="heading">
    <h2 id="monitor-heading">画面監視</h2>
    <div class="actions">
      {#if monitoring}
        <button onclick={saveSnapshot} type="button">スナップショットを保存</button>
        <button onclick={stop} type="button">監視を停止</button>
      {:else}
        <button onclick={start} type="button" class="primary">監視を開始</button>
      {/if}
    </div>
  </header>

  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}

  <dl class="summary">
    <div><dt>取り込み対象</dt><dd>{captureSource === 'native' ? nativeStatus?.selectedTitle || '未選択' : 'ブラウザの画面共有'}</dd></div>
    <div><dt>いまのキャラ</dt><dd>
      {#if currentCharacter?.nameRegistered}{currentCharacter.name}{/if}
      <span hidden={currentCharacter?.nameRegistered}>
        <canvas bind:this={characterCanvas} width="0" height="0" class="character" aria-label="検出したキャラ名"></canvas>
        <span class="no-character">未検出</span>
      </span>
    </dd></div>
    <div><dt>読み取り間隔</dt><dd><span class="number">{intervalMs / 1000}</span> 秒</dd></div>
    <div><dt>最終取得</dt><dd class="number">{lastCheckedAt ? new Date(lastCheckedAt).toLocaleTimeString('ja-JP', { hour12: false }) : '—'}</dd></div>
  </dl>

  <fieldset class="source" disabled={monitoring}>
    <legend>画面取り込み設定</legend>
    <div class="sources">
      <label><input type="radio" bind:group={captureSource} value="native" /> Windowsキャプチャアプリ</label>
      <label><input type="radio" bind:group={captureSource} value="browser" /> ブラウザの画面共有</label>
    </div>
    <div class="fields">
      {#if captureSource === 'native'}
        <label class="url">接続先<input type="text" bind:value={nativeUrl} placeholder={DEFAULT_NATIVE_CAPTURE_URL} /></label>
        <button onclick={checkNativeStatus} type="button">状態を確認</button>
      {/if}
      <label>読み取り間隔
        <select bind:value={intervalMs}>
          <option value={5000}>5秒</option><option value={10000}>10秒</option><option value={30000}>30秒</option>
        </select>
      </label>
    </div>
    {#if captureSource === 'native'}
      {#if nativeError}
        <p class="error">{nativeError}</p>
      {:else if nativeStatus && !nativeStatus.selectedTitle}
        <p>キャプチャアプリで取り込み対象のウィンドウを選んでください。</p>
      {:else if !nativeStatus}
        <p>接続状態は未確認です。</p>
      {/if}
    {/if}
  </fieldset>

  <section class="detection" aria-labelledby="detection-heading">
    <h3 id="detection-heading">検出結果</h3>
    <dl class="readings">
      <div><dt>MD名</dt><dd>直近 {lastMdSightings} 行{#if mdAddedCount > 0}（一覧に {mdAddedCount} 件追加）{/if}</dd></div>
      <div><dt>自キャラの入場</dt><dd>{selfSightings} 行が一致{#if mdRecordedCount > 0}（{mdRecordedCount} 件を記録）{/if}
        {#if bestSelfScore !== null} ／ 最高一致度 {(bestSelfScore * 100).toFixed(0)}%{/if}
      </dd></div>
      <div><dt>直前との差分</dt><dd>{lastRatio === null ? '—' : (lastRatio * 100).toFixed(1) + '%（' + (lastChanged ? '変化あり' : '変化なし') + '）'}</dd></div>
      <div><dt>アンカー検出</dt><dd>
        {#if foundAnchors.length || missingAnchors.length}
          <ul>
            {#each foundAnchors as a (a.id)}<li>{a.label}（{a.x}, {a.y}） 倍率 {a.scale} ／ 一致率 {(a.score * 100).toFixed(1)}%</li>{/each}
            {#each missingAnchors as label (label)}<li class="missing">{label}：未検出</li>{/each}
          </ul>
        {:else}—{/if}
      </dd></div>
    </dl>
  </section>

  <label class="preview-toggle"><input type="checkbox" bind:checked={previewOpen} /> プレビューを表示</label>
  {#if previewOpen}<canvas bind:this={previewCanvas} class="preview" aria-label="取り込み画面のプレビュー"></canvas>{/if}
</section>

<style>
  .monitor { display: grid; gap: 1.4rem; }
  .heading, .actions, .fields, .sources { display: flex; align-items: center; flex-wrap: wrap; gap: .65rem; }
  .heading { justify-content: space-between; }
  .summary { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 1px; background: var(--line); border: 1px solid var(--line); }
  .summary > div { background: var(--panel); padding: 1rem 1.2rem; }
  dt, .fields label, fieldset p { color: var(--soft); font-size: .85rem; }
  dd { overflow-wrap: anywhere; }
  .summary dd { margin-top: .35rem; font-size: 1.1rem; font-weight: 600; }
  .number, .url input { font-family: var(--numbers); font-variant-numeric: tabular-nums; }
  .character { vertical-align: middle; image-rendering: pixelated; zoom: 1.5; }
  .character[width="0"], .character:not([width="0"]) + .no-character { display: none; }
  .source { min-width: 0; margin: 0; padding: .85rem 1rem 1rem; border: 1px solid var(--line); }
  legend, h3 { font-size: .95rem; font-weight: 650; }
  legend { padding: 0 .3rem; }
  .sources { gap: .6rem 1.2rem; }
  .sources label, .preview-toggle { display: inline-flex; align-items: center; gap: .35rem; }
  .fields { align-items: end; margin-top: 1rem; }
  .fields label { display: grid; gap: .25rem; }
  .fields input, .fields select { font-size: 1rem; }
  .url { width: min(22rem,100%); }
  .url input { width: 100%; min-width: 0; }
  fieldset p { margin-top: .75rem; overflow-wrap: anywhere; }
  .error { color: var(--error); }
  h3 { margin-bottom: .5rem; }
  .readings { border-top: 1px solid var(--line); font-variant-numeric: tabular-nums; }
  .readings > div { display: grid; grid-template-columns: minmax(7rem, 11rem) minmax(0, 1fr); gap: .5rem; align-items: baseline; padding: .55rem .2rem; border-bottom: 1px solid var(--line); }
  .readings ul { margin: 0; padding-left: 1rem; }
  .missing { color: var(--wait); }
  .preview-toggle { width: fit-content; }
  .preview { max-width: 100%; height: auto; border: 1px solid var(--line); }
  @media (max-width: 500px) {
    .summary > div { padding: .75rem; }
    .readings > div { grid-template-columns: 7rem minmax(0, 1fr); }
    .fields .url { flex-basis: 100%; }
  }
</style>
