import { decodeBits, type MdEntry, type PrintEntry } from '../storage';
import { mdNameTemplates } from '../anchors/mdNames';
import { withMdDefaults } from '../mdCatalog';
import { savedMdTextKey } from './mdTextKey';
import type { TextFingerprint } from './textMask';

type Fingerprint = Pick<TextFingerprint, 'width' | 'height' | 'bits'> & { textKey?: string };

// 名前全体と8px幅の区間の両方を比較する。長い名前の末尾だけが違う場合も区別する。
function matchesAt(a: Fingerprint, b: Fingerprint, dx: number, dy: number): boolean {
  let ink = 0;
  let differences = 0;
  let largestGlyphChange = 0;
  const endX = Math.max(a.width, b.width + dx);
  const endY = Math.max(a.height, b.height + dy);
  for (let start = Math.min(0, dx); start < endX; start += 8) {
    let localInk = 0;
    let localDiff = 0;
    let missingInk = 0;
    for (let y = Math.min(0, dy); y < endY; y++) {
      for (let x = start; x < Math.min(start + 8, endX); x++) {
        const left = pixel(a, x, y);
        const right = pixel(b, x - dx, y - dy);
        localInk += left | right;
        localDiff += left ^ right;
        missingInk += left & (1 - right);
      }
    }
    // 半透明のチャット背景は、一方の画像にだけ点を足すことがある。
    // 双方で文字の線が入れ替わっている区間は、別の文字として扱う。
    if (missingInk >= 4 && localDiff - missingInk >= 4 && localDiff > localInk * 0.45) {
      largestGlyphChange = Math.max(largestGlyphChange, localDiff);
    }
    ink += localInk;
    differences += localDiff;
  }
  return ink > 0 && differences <= ink * 0.18 &&
    (largestGlyphChange === 0 || largestGlyphChange < differences * 0.3);
}

function pixel(print: Fingerprint, x: number, y: number): number {
  if (x < 0 || x >= print.width || y < 0 || y >= print.height) return 0;
  const i = y * print.width + x;
  return (print.bits[i >> 3] >> (i & 7)) & 1;
}

export function sameMdPrint(a: Fingerprint, b: Fingerprint): boolean {
  if (a.textKey && a.textKey === b.textKey) return true;
  if (Math.abs(a.width - b.width) > 2 || Math.abs(a.height - b.height) > 2) return false;
  if (identicalPrint(a, b)) return true;
  for (const dy of [0, -1, 1]) {
    for (const dx of [0, -1, 1]) {
      if (matchesAt(a, b, dx, dy)) return true;
    }
  }
  return false;
}

function identicalPrint(a: Fingerprint, b: Fingerprint): boolean {
  return a.width === b.width && a.height === b.height && a.bits.length === b.bits.length &&
    a.bits.some((byte) => byte !== 0) && a.bits.every((byte, i) => byte === b.bits[i]);
}

export function recognizeMdName(fingerprint: Fingerprint): string | undefined {
  const exact = mdNameTemplates.find((template) => fingerprint.textKey === template.textKey);
  if (exact) return exact.name;
  return mdNameTemplates.find((template) => sameMdPrint(template, fingerprint))?.name;
}

function canonicalMdName(name: string): string | undefined {
  const compact = name.normalize('NFKC').replace(/[\s\u200b\ufeff]/g, '').toLowerCase();
  return mdNameTemplates.find((template) => template.name.normalize('NFKC').toLowerCase() === compact)?.name;
}

export function mdNameKey(name: string): string {
  return canonicalMdName(name) ?? name.normalize('NFKC').replace(/[\u200b\ufeff]/g, '').trim().replace(/\s+/g, ' ');
}

export interface MdGroup {
  md: MdEntry;
  ids: Set<string>;
  prints: { entry: PrintEntry; fingerprint: Fingerprint }[];
}

export function findMdGroup(groups: MdGroup[], fingerprint: Fingerprint, recognizedName?: string): MdGroup | undefined {
  if (recognizedName) {
    const named = groups.find((g) => (g.md.catalogName ?? mdNameKey(g.md.name)) === recognizedName);
    if (named) return named;
  }
  if (fingerprint.textKey) {
    const exactText = groups.find((g) => g.prints.some((p) => p.fingerprint.textKey === fingerprint.textKey));
    if (exactText) return exactText;
  }
  const match = groups.find((g) => g.prints.some((p) => identicalPrint(p.fingerprint, fingerprint))) ??
    groups.find((g) => g.prints.some((p) => sameMdPrint(p.fingerprint, fingerprint)));
  if (match || !recognizedName) return match;
  const aliases = groups.filter((g) => g.prints.some((p) => recognizeMdName(p.fingerprint) === recognizedName));
  return aliases.length === 1 ? aliases[0] : undefined;
}

/** 保存データに手を加えず、同一名の登録とその画像のバリエーションをひとつの列にする。 */
export function groupMds(mds: MdEntry[], prints: PrintEntry[]): MdGroup[] {
  const byId = new Map(prints.map((print) => [print.id, print]));
  const byName = new Map<string, MdGroup>();
  const byMd = new Map<string, MdGroup>();
  const groups: MdGroup[] = [];
  // 手入力の異なる名前を画像の類似だけでまとめないよう、名前付きのものを先に扱う。
  const entries = mds.map((md) => {
    const entry = md.printId ? byId.get(md.printId) : undefined;
    const fingerprint = entry && {
      width: entry.width, height: entry.height, bits: decodeBits(entry.bits), textKey: savedMdTextKey(entry),
    };
    const explicit = !!mdNameKey(md.name);
    const recognized = fingerprint && recognizeMdName(fingerprint);
    const name = explicit ? canonicalMdName(md.name) ?? md.name : recognized ?? '';
    const resolved = withMdDefaults({ ...md, name }, recognized);
    return { md: resolved, explicit, recognized, entry, fingerprint };
  });
  // 登録済みの名前とリセット設定を代表にし、次に自動で読めた名前、最後に未識別の画像を照合する。
  const named = entries.filter((e) => e.explicit);
  const ordered = [...named.filter((e) => e.md.catalogName && mdNameKey(e.md.name) !== e.md.catalogName),
    ...named.filter((e) => !e.md.catalogName || mdNameKey(e.md.name) === e.md.catalogName), ...entries.filter((e) => !e.explicit && e.md.name),
    ...entries.filter((e) => !e.explicit && !e.md.name)];
  const namedByPrint = new Map<string, Set<MdGroup>>();
  for (const { md, entry, fingerprint, explicit, recognized } of ordered) {
    const key = md.catalogName ?? mdNameKey(md.name);
    let group = byName.get(key);
    if (!group && !explicit && recognized) {
      const aliases = namedByPrint.get(recognized);
      if (aliases?.size === 1) group = [...aliases][0];
    }
    if (!key && fingerprint) {
      // A・Cを先に読み、双方に一致するBを最後に読んでも、AとCを別々の列に残さない。
      const matches = groups.filter((g) => g.prints.some((p) => sameMdPrint(p.fingerprint, fingerprint)));
      group = findMdGroup(matches, fingerprint);
      if (group && matches.length > 1 && matches.filter((g) => mdNameKey(g.md.name)).length <= 1) {
        group = matches.find((g) => mdNameKey(g.md.name)) ?? group;
        for (const other of matches) {
          if (other === group) continue;
          for (const memberId of other.ids) {
            group.ids.add(memberId);
            byMd.set(memberId, group);
          }
          group.prints.push(...other.prints);
          groups.splice(groups.indexOf(other), 1);
        }
      }
    }
    if (!group) {
      group = { md, ids: new Set(), prints: [] };
      groups.push(group);
      if (key) byName.set(key, group);
    }
    group.ids.add(md.id);
    if (recognized && explicit) {
      const aliases = namedByPrint.get(recognized) ?? new Set<MdGroup>();
      aliases.add(group);
      namedByPrint.set(recognized, aliases);
    }
    if (entry && fingerprint) group.prints.push({ entry, fingerprint });
    byMd.set(md.id, group);
  }
  return [...new Set(mds.map((md) => byMd.get(md.id)!))];
}
