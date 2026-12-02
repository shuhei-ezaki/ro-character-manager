// 入場ログから読めたMD名と登録済みの指紋を照合し、キャラ別に記録する。

import { findMdGroup, groupMds, mdNameKey, recognizeMdName, sameMdPrint } from './lib/mdGroups';
import { findPreset, withMdDefaults } from './mdCatalog';
import { sceneAgreement } from './lib/mapScene';
import {
  decodeBits, encodeBits, storage, type AccountLimit, type CtData, type CharacterEntry, type MdEntry, type RecordEntry,
} from './storage';
import type { MdNameResultMessage, MdNameSighting } from './worker/protocol';

// MD名の再検出と、基本情報の名前欄の連続一致を確認する。
let previousFrame: MdNameResultMessage | null = null;
let deletedCharacterPrint: Fingerprint | null = null;
let deletedSightings: MdNameSighting[] = [];
let lastOutside: { characterId: string; at: number; scene: Uint8Array } | undefined;
const MAX_SCENE_GAP = 65_000; // 読み取り間隔は最大30秒。長い中断をまたいで連続一致にしない。

export function resetMdDetection(): void {
  previousFrame = null;
  deletedCharacterPrint = null;
  deletedSightings = [];
  lastOutside = undefined;
}

type Fingerprint = NonNullable<MdNameResultMessage['characterPrint']>;

function toDataUrl(thumbnail: MdNameSighting['thumbnail']): string | undefined {
  const canvas = document.createElement('canvas');
  canvas.width = thumbnail.width;
  canvas.height = thumbnail.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  // Workerから受け取った配列をそのまま渡せないため、ImageDataが受け付ける形に詰め直す
  const pixels = new Uint8ClampedArray(thumbnail.data.length);
  pixels.set(thumbnail.data);
  ctx.putImageData(new ImageData(pixels, thumbnail.width, thumbnail.height), 0, 0);
  return canvas.toDataURL('image/png');
}

export interface RegisterResult {
  characterId?: string;
  characterAdded: boolean;
  imageAdded: boolean;
  exited: boolean;
  added: MdEntry[];
  known: number;
  /** 自キャラの入場として新しく記録したMD */
  recorded: MdEntry[];
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// 日本時間の午前5時は UTC の前日20時。端末のタイムゾーンに依存しない。
function dailyResetAfter(at: number): number {
  return (Math.floor((at + 4 * HOUR) / DAY) + 1) * DAY - 4 * HOUR;
}

function weeklyResetAfter(at: number): number {
  const week = 7 * DAY;
  const tuesdayNoon = Date.UTC(1970, 0, 6, 3);
  return tuesdayNoon + (1 + Math.floor((at - tuesdayNoon) / week)) * week;
}

export function nextEntryAt(md: MdEntry, at: number, entries: RecordEntry[] = []): number {
  const minimum = at + (md.minimumHours ?? 0) * HOUR;
  if (md.resetMode === 'none') return minimum;
  if (md.resetMode === 'threeDays') return Math.max(at + 3 * DAY, minimum);
  if (md.resetMode === 'weekly') {
    const reset = weeklyResetAfter(at);
    const used = entries.filter((r) => r.at >= reset - 7 * DAY && r.at <= at).length;
    return used >= (md.resetCount ?? 1) ? Math.max(reset, minimum) : minimum;
  }
  return Math.max(dailyResetAfter(at) + ((md.resetCount ?? 1) - 1) * DAY, minimum);
}

function characterAccounts(data: CtData): Map<string, string> {
  const accounts = new Map(Object.entries(data.archivedAccounts ?? {}));
  for (const c of data.characters) accounts.set(c.id, c.account ?? '');
  return accounts;
}

function accountSlotReturnsAt(period: AccountLimit['period'], enteredAt: number): number {
  if (period === 'weekly') return weeklyResetAfter(enteredAt);
  if (period === 'threeDays') return enteredAt + 3 * DAY;
  return dailyResetAfter(enteredAt);
}

function accountUsage(rule: AccountLimit, records: RecordEntry[], at: number) {
  const times = records.filter((r) => r.at <= at).map((r) => r.at).sort((a, b) => a - b);
  const pending = times.map((t) => accountSlotReturnsAt(rule.period, t)).filter((reset) => reset > at);
  const remaining = Math.max(0, rule.count - pending.length);
  // 保存済みの上限を下げた場合、使用数が上限を下回るまで次回入場を待つ。
  const quotaReset = remaining ? 0 : pending[pending.length - rule.count];
  const last = times.at(-1);
  return {
    remaining, limit: rule.count,
    availableAt: Math.max(quotaReset, last !== undefined && rule.minimumHours ? last + rule.minimumHours * HOUR : 0),
    refreshAt: pending.at(0),
  };
}

function sameCharacter(a: Fingerprint | null | undefined, b: Fingerprint | null): boolean {
  return !!a && !!b && a.width === b.width && a.height === b.height &&
    a.bits.length === b.bits.length && a.bits.every((byte, i) => byte === b.bits[i]);
}

export function registerMdSightings(frame: MdNameResultMessage): RegisterResult {
  const { sightings, at, characterPrint, currentCharacter } = frame;
  const previous = previousFrame;
  const confirmedName = sameCharacter(previous?.characterPrint, characterPrint);
  previousFrame = frame;
  const data = storage.loadData();
  const prints = storage.loadPrints();
  const added: MdEntry[] = [];
  const recorded: MdEntry[] = [];
  let known = 0;
  let newCharacter = false;
  let imageAdded = false;
  let exited = false;
  let sceneChanged = false;
  let character: CharacterEntry | undefined;
  if (!sameCharacter(deletedCharacterPrint, characterPrint)) deletedCharacterPrint = null;
  deletedSightings = deletedSightings.filter((old) => sightings.some((s) => sameMdPrint(old, s)));
  if (characterPrint && !deletedCharacterPrint) {
    const { width, height, bits } = characterPrint;
    const encoded = encodeBits(bits);
    // 基本情報欄どうしの比較では、似た別名をまとめないよう文字の形を厳密に照合する。
    const print = prints.characterPrints.find((p) => p.width === width && p.height === height && p.bits === encoded);
    character = print && data.characters.find((c) => c.printId === print.id);
    if (!character && (confirmedName || sightings.some((s) => s.isSelf))) {
      const id = crypto.randomUUID();
      let number = data.characters.length + 1;
      while (data.characters.some((c) => c.name === `キャラ${number}`)) number++;
      character = { id, printId: print?.id ?? id, name: `キャラ${number}`, nameRegistered: false };
      data.characters.push(character);
      if (!print) {
        prints.characterPrints.push({
          id, width, height, bits: encoded,
          thumbnail: currentCharacter ? toDataUrl(currentCharacter) : undefined,
        });
      }
      newCharacter = true;
    }
  }
  const visible = new Set<string>();
  const continuous = confirmedName && previous && previous.at < at && at - previous.at <= MAX_SCENE_GAP;
  if (lastOutside && (at - lastOutside.at > MAX_SCENE_GAP || at < lastOutside.at ||
      (character && character.id !== lastOutside.characterId))) lastOutside = undefined;
  const detectedMds = new Set<string>();
  const groups = sightings.length ? groupMds(data.mds, prints.mdPrints) : [];

  // チャットは下ほど新しい。複数の入場が同じフレームにあれば最後のMDを入場中にする。
  for (const sighting of [...sightings].sort((a, b) => a.y - b.y)) {
    if (deletedSightings.some((old) => sameMdPrint(old, sighting))) continue;
    const name = recognizeMdName(sighting);
    let group = findMdGroup(groups, sighting, name);
    if (group) {
      known++;
      if (!group.prints.some((p) => p.entry.thumbnail)) {
        const thumbnail = toDataUrl(sighting.thumbnail);
        if (thumbnail) {
          if (group.prints.length) {
            group.prints[0].entry.thumbnail = thumbnail;
          } else {
            const entry = {
              id: crypto.randomUUID(), width: sighting.width, height: sighting.height,
              bits: encodeBits(sighting.bits), textKey: sighting.textKey, thumbnail,
            };
            prints.mdPrints.push(entry);
            const mdId = group.md.id;
            data.mds.find((m) => m.id === mdId)!.printId = entry.id;
            group.prints.push({ entry, fingerprint: sighting });
          }
          imageAdded = true;
        }
      }
    } else {
      // 同じフレームの基本情報と入場者名が一致すれば、次の読み取りまで行が残る必要はない。
      const confirmedSelfEntry = !!character && sighting.isSelf;
      if (!confirmedSelfEntry && !previous?.sightings.some((s) => sameMdPrint(s, sighting))) continue;
      const id = crypto.randomUUID();
      const entry = {
        id, textKey: sighting.textKey, bits: encodeBits(sighting.bits), width: sighting.width,
        height: sighting.height, thumbnail: toDataUrl(sighting.thumbnail),
      };
      prints.mdPrints.push(entry);
      const md: MdEntry = { id, name: name ?? '', printId: id, recordOn: 'enter' };
      group = { md: withMdDefaults(md), ids: new Set([id]), prints: [{ entry, fingerprint: sighting }] };
      groups.push(group);
      data.mds.push(md);
      added.push(md);
    }
    const { md, ids } = group;
    for (const id of ids) detectedMds.add(id);
    if (!character || !sighting.isSelf || visible.has(md.id)) continue;
    visible.add(md.id);
    if (character.visibleMdIds?.some((id) => ids.has(id))) continue;

    const entries = data.records.filter((r) => r.targetType === 'md' && ids.has(r.targetId) && r.characterId === character.id);
    const last = entries.reduce((latest, r) => Math.max(latest, r.at), -Infinity);
    // 同じ攻略中にログを開き直しても、残りの週枠をもう一度消費しない。
    const activeVisit = entries.find((r) => r.id === character.activeMd?.recordId);
    if (activeVisit && md.resetMode === 'weekly' && at < weeklyResetAfter(activeVisit.at)) continue;
    if (activeVisit && md.resetMode === 'none' &&
        (!md.accountLimit || at < accountSlotReturnsAt(md.accountLimit.period, activeVisit.at))) continue;
    if (entries.length && nextEntryAt(md, last, entries) > at) continue;
    if (md.accountLimit) {
      const accounts = characterAccounts(data);
      const account = character.account ?? '';
      const shared = data.records.filter((r) => r.targetType === 'md' && ids.has(r.targetId) &&
        (accounts.get(r.characterId) ?? '') === account);
      if (accountUsage(md.accountLimit, shared, at).availableAt > at) continue;
    }
    const recordId = crypto.randomUUID();
    data.records.push({
      id: recordId, at, characterId: character.id,
      targetId: md.id, targetType: 'md', source: 'auto',
    });
    const entrance = !character.activeMd && lastOutside?.characterId === character.id ? lastOutside.scene : undefined;
    character.activeMd = { recordId, entranceScene: entrance && encodeBits(entrance) };
    data.mds.find((m) => m.id === md.id)!.hasEntered = true;
    recorded.push(md);
  }
  if (character) {
    const visit = character.activeMd;
    if (visit) {
      lastOutside = undefined;
      if (visit.entranceScene && continuous && previous.scene && frame.scene) {
        const entrance = decodeBits(visit.entranceScene);
        const before = sceneAgreement(entrance, previous.scene);
        const now = sceneAgreement(entrance, frame.scene);
        if (visit.sawInterior && before >= 0.85 && now >= 0.85) {
          const entry = data.records.find((r) => r.id === visit.recordId);
          if (entry) entry.exit = { source: 'scene', at };
          delete character.activeMd;
          exited = true;
        } else if (!visit.sawInterior && before <= 0.3 && now <= 0.3) {
          // 入場直後に景色が変わったことを確認する。後から町を歩いただけで判定を開始しない。
          const entry = data.records.find((r) => r.id === visit.recordId);
          if (entry && previous.at >= entry.at && at - entry.at <= 2 * MAX_SCENE_GAP) {
            visit.sawInterior = true;
            sceneChanged = true;
          }
        }
      }
    } else if (continuous && previous.scene && frame.scene && sceneAgreement(previous.scene, frame.scene) >= 0.85) {
      lastOutside = { characterId: character.id, at, scene: frame.scene };
    }
  }
  let visibilityChanged = false;
  for (const c of data.characters) {
    const oldIds = c.visibleMdIds ?? [];
    // 別キャラを操作中でも、チャットから消えた行は次の入場として再検出できる。
    const ids = c === character ? [...visible] : oldIds.filter((id) => detectedMds.has(id));
    if (ids.length !== oldIds.length || ids.some((id) => !oldIds.includes(id))) {
      c.visibleMdIds = ids;
      visibilityChanged = true;
    }
  }
  if (newCharacter || added.length || imageAdded) storage.savePrints(prints);
  if (newCharacter || added.length || imageAdded || recorded.length || visibilityChanged || exited || sceneChanged) storage.saveData(data);
  return { characterId: character?.id, characterAdded: newCharacter, imageAdded, exited, added, known, recorded };
}

export function deleteMd(id: string): void {
  const data = storage.loadData();
  const prints = storage.loadPrints();
  const groups = groupMds(data.mds, prints.mdPrints);
  const group = groups.find((g) => g.ids.has(id));
  if (!group) return;
  for (const s of previousFrame?.sightings ?? []) {
    if (findMdGroup(groups, s, recognizeMdName(s)) === group) deletedSightings.push(s);
  }

  const name = group.md.name || `未識別MD ${groups.indexOf(group) + 1}`;
  const thumbnail = group.md.name ? undefined : group.prints.find((p) => p.entry.thumbnail)?.entry.thumbnail;
  const recordedIds = new Set(data.records.filter((r) => r.targetType === 'md').map((r) => r.targetId));
  for (const member of group.ids) {
    if (recordedIds.has(member)) (data.archivedMds ??= {})[member] = { name, thumbnail };
  }
  for (const c of data.characters) {
    if (c.visibleMdIds) c.visibleMdIds = c.visibleMdIds.filter((member) => !group.ids.has(member));
    if (c.activeMd && data.records.some((r) => r.id === c.activeMd?.recordId && group.ids.has(r.targetId))) delete c.activeMd;
  }
  data.mds = data.mds.filter((m) => !group.ids.has(m.id));
  const removed = new Set(group.prints.map((p) => p.entry.id));
  for (const md of data.mds) if (md.printId) removed.delete(md.printId);
  prints.mdPrints = prints.mdPrints.filter((p) => !removed.has(p.id));
  storage.saveData(data);
  storage.savePrints(prints);
}

export function saveMdSettings(id: string, name: string, resetCount: number, minimumHours: number,
  resetMode?: MdEntry['resetMode'], catalogName?: string, accountLimit?: AccountLimit | null): boolean {
  if (!Number.isSafeInteger(resetCount) || resetCount < 1 ||
      !Number.isFinite(minimumHours) || minimumHours < 0) return false;
  if (accountLimit && (!Number.isSafeInteger(accountLimit.count) || accountLimit.count < 1 ||
      !Number.isFinite(new Date(Date.now() + (accountLimit.minimumHours ?? 0) * HOUR).getTime()) ||
      (accountLimit.minimumHours ?? 0) < 0)) return false;
  const data = storage.loadData();
  const groups = groupMds(data.mds, storage.loadPrints().mdPrints);
  const edited = groups.find((g) => g.ids.has(id));
  if (!edited) return false;
  if (!Number.isFinite(new Date(nextEntryAt({ ...edited.md, resetMode: 'daily', resetCount, minimumHours }, Date.now())).getTime())) return false;
  const catalog = catalogName || edited.md.catalogName || findPreset(name)?.name;
  const key = catalog ?? mdNameKey(name);
  for (const group of groups) {
    if (group !== edited && (!key || key !== (group.md.catalogName ?? mdNameKey(group.md.name)))) continue;
    for (const md of data.mds.filter((m) => group.ids.has(m.id))) {
      md.name = name.trim();
      md.resetCount = resetCount;
      md.minimumHours = minimumHours;
      if (catalog) md.catalogName = catalog;
      if (resetMode) md.resetMode = resetMode;
      if (accountLimit !== undefined) md.accountLimit = accountLimit;
    }
  }
  storage.saveData(data);
  return true;
}

export function setCharacterAccount(id: string, account: string): void {
  const data = storage.loadData();
  const character = data.characters.find((c) => c.id === id);
  if (!character) return;
  character.account = account.trim();
  storage.saveData(data);
}

export function saveCharacterSettings(id: string, name: string, jobName: string, memo: string): void {
  const data = storage.loadData();
  const character = data.characters.find((c) => c.id === id);
  if (!character || !name.trim()) return;
  Object.assign(character, { name: name.trim(), nameRegistered: true, jobName: jobName.trim(), memo: memo.trim() });
  storage.saveData(data);
}

export function deleteCharacter(id: string): void {
  const data = storage.loadData();
  const character = data.characters.find((c) => c.id === id);
  if (!character) return;
  if (data.records.some((r) => r.characterId === id)) (data.archivedCharacters ??= {})[id] = character.name;
  if (character.account) (data.archivedAccounts ??= {})[id] = character.account;
  data.characters = data.characters.filter((c) => c.id !== id);
  const prints = storage.loadPrints();
  const current = previousFrame?.characterPrint;
  const print = prints.characterPrints.find((p) => p.id === character.printId);
  if (current && print && current.width === print.width && current.height === print.height &&
      encodeBits(current.bits) === print.bits) deletedCharacterPrint = current;
  if (!data.characters.some((c) => c.printId === character.printId))
    prints.characterPrints = prints.characterPrints.filter((p) => p.id !== character.printId);
  if (character.jobPrintId && !data.characters.some((c) => c.jobPrintId === character.jobPrintId))
    prints.jobPrints = prints.jobPrints.filter((p) => p.id !== character.jobPrintId);
  storage.saveData(data);
  storage.savePrints(prints);
}

export function cancelEntry(recordId: string): void {
  const data = storage.loadData();
  const record = data.records.find((r) => r.id === recordId && r.targetType === 'md');
  if (!record) return;
  const character = data.characters.find((c) => c.activeMd?.recordId === recordId);
  if (character) delete character.activeMd;
  data.records = data.records.filter((r) => r.id !== recordId || r.targetType !== 'md');
  if (!data.records.some((r) => r.targetType === 'md' && r.targetId === record.targetId)) {
    const md = data.mds.find((m) => m.id === record.targetId);
    if (md) md.hasEntered = true;
  }
  storage.saveData(data);
}

export function leaveMd(recordId: string): void {
  const data = storage.loadData();
  const character = data.characters.find((c) => c.activeMd?.recordId === recordId);
  if (!character) return;
  const entry = data.records.find((r) => r.id === recordId);
  if (entry) entry.exit = { source: 'manual', at: Date.now() };
  delete character.activeMd;
  storage.saveData(data);
}

interface CharacterRow {
  id: string;
  name: string;
  thumbnail?: string;
  jobName?: string;
  memo?: string;
  record?: RecordEntry;
  nextAt?: number;
  inside?: boolean;
  quota?: ReturnType<typeof accountUsage>;
}

export interface MdListItem {
  md: MdEntry;
  thumbnail?: string;
  rows: CharacterRow[];
}

export function loadMdOverview(at = Date.now()) {
  const data = storage.loadData();
  const prints = storage.loadPrints();
  const activeRecords = new Set(data.characters.map((c) => c.activeMd?.recordId));
  const mdRecords = data.records.filter((r) => r.targetType === 'md');
  const entrantIds = new Set(mdRecords.map((r) => r.characterId));
  const accounts = characterAccounts(data);
  const characters = data.characters.map(({ id, name, printId, jobName, memo, nameRegistered, account }) => {
    // 旧版ではプロフィール保存時に職業とメモを空欄でも書き込んでいた。
    const registered = nameRegistered ?? (!!name.trim() && (!/^キャラ\d+$/.test(name) || memo !== undefined));
    return {
      id, name, jobName, memo, account, nameRegistered: registered,
      thumbnail: registered ? undefined : prints.characterPrints.find((p) => p.id === printId)?.thumbnail,
    };
  });
  const enteredCharacters = characters.filter((c) => entrantIds.has(c.id));
  const mdLabels = new Map<string, { name: string; thumbnail?: string }>();
  for (const [id, archived] of Object.entries(data.archivedMds ?? {})) {
    // 旧版の削除済みMDには登録名の横にも画像が保存されていた。
    mdLabels.set(id, /^未識別MD \d+$/.test(archived.name) ? archived : { name: archived.name });
  }
  const items = groupMds(data.mds, prints.mdPrints).map(({ md, ids, prints: groupPrints }, i) => {
    const label = md.name || `未識別MD ${i + 1}`;
    const thumbnail = md.name ? undefined : groupPrints.find((p) => p.entry.thumbnail)?.entry.thumbnail;
    for (const id of ids) mdLabels.set(id, { name: label, thumbnail });
    const rows = new Map<string, CharacterRow>();
    const recordsByCharacter = new Map<string, RecordEntry[]>();
    for (const r of mdRecords) {
      if (!ids.has(r.targetId)) continue;
      const records = recordsByCharacter.get(r.characterId);
      if (records) records.push(r);
      else recordsByCharacter.set(r.characterId, [r]);
    }
    for (const c of enteredCharacters) rows.set(c.id, { ...c });
    for (const [id, records] of recordsByCharacter) {
      if (data.archivedCharacters?.[id]) continue;
      const row = rows.get(id) ?? { id, name: 'キャラ不明（過去の記録）' };
      row.record = records.reduce((a, b) => a.at > b.at ? a : b);
      row.inside = activeRecords.has(row.record.id);
      row.nextAt = nextEntryAt(md, row.record.at, records);
      rows.set(id, row);
    }
    if (md.accountLimit) {
      const byAccount = new Map<string, RecordEntry[]>();
      for (const [id, records] of recordsByCharacter) {
        const account = accounts.get(id) ?? '';
        byAccount.set(account, (byAccount.get(account) ?? []).concat(records));
      }
      const quotas = new Map<string, ReturnType<typeof accountUsage>>();
      for (const row of rows.values()) {
        const account = accounts.get(row.id) ?? '';
        const quota = quotas.get(account) ?? accountUsage(md.accountLimit, byAccount.get(account) ?? [], at);
        quotas.set(account, quota);
        row.quota = quota;
        if (row.record || quota.availableAt > at) row.nextAt = Math.max(row.nextAt ?? 0, quota.availableAt);
      }
    }
    return {
      md, thumbnail, label,
      entered: recordsByCharacter.size > 0 || data.mds.some((m) => ids.has(m.id) && m.hasEntered),
      rows: [...rows.values()],
    };
  });
  const names = new Map(Object.entries(data.archivedCharacters ?? {}));
  for (const c of characters) names.set(c.id, c.name);
  const history = mdRecords.sort((a, b) => b.at - a.at).map((record) => ({
    record, character: names.get(record.characterId) ?? 'キャラ不明',
    md: mdLabels.get(record.targetId) ?? { name: 'MD不明' },
  }));
  return { characters, enteredCharacters, items, history };
}

export type MdOverview = ReturnType<typeof loadMdOverview>;
