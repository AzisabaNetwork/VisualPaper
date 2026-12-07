// 選択ダイアログに出す項目と、ブロック上の表示名を作る。

import { api } from '../api/current';
import { kotlinType } from '../api/kotlinTypes';
import { MemberData, MethodRef, simpleName } from '../api/registry';
import { jaClass, jaEvent, jaMethod } from '../i18n';
import { PickerItem } from '../ui/picker';

export function eventLabel(fqcn: string): string {
  const ja = jaEvent(fqcn);
  return ja ? `${ja.name}（${simpleName(fqcn)}）` : simpleName(fqcn);
}

export function classLabel(fqcn: string): string {
  const ja = jaClass(fqcn);
  return ja ? `${ja.name}（${simpleName(fqcn)}）` : simpleName(fqcn);
}

export function eventItems(): PickerItem[] {
  return api().events().map((fqcn) => {
    const c = api().classes[fqcn];
    const ja = jaEvent(fqcn);
    return {
      id: fqcn,
      title: ja?.name ?? simpleName(fqcn),
      subtitle: `${simpleName(fqcn)}  —  ${fqcn.slice(0, fqcn.lastIndexOf('.'))}`,
      description: ja?.desc ?? c.doc,
      badge: [c.cancel ? 'キャンセルできる' : 'キャンセルできない', c.dep ? '非推奨' : ''].filter(Boolean).join(' / '),
      deprecated: !!c.dep,
      searchText: fqcn,
    };
  });
}

const KIND_JA: Record<string, string> = { c: 'クラス', i: 'インタフェース', e: '列挙型', r: 'レコード', a: 'アノテーション' };

export function typeItems(filter?: (fqcn: string) => boolean): PickerItem[] {
  return api()
    .allTypes()
    .filter((n) => !filter || filter(n))
    .map((fqcn) => {
      const c = api().classes[fqcn];
      const ja = jaClass(fqcn);
      return {
        id: fqcn,
        title: ja ? `${ja.name}（${simpleName(fqcn)}）` : simpleName(fqcn),
        subtitle: `${KIND_JA[c.k]}  ${fqcn}`,
        description: ja?.desc ?? c.doc,
        deprecated: !!c.dep,
        searchText: fqcn,
      };
    })
    .sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
}

/** 日本語訳があるものを先に、あとは名前順。 */
function sortKey(it: PickerItem): string {
  return (/[ぁ-んァ-ヶ一-龠]/.test(it.title) ? '0' : '1') + it.title;
}

export function signature(m: MemberData, withReturn = true): string {
  const params = (m.p ?? []).map(([n, t]) => `${n}: ${kotlinType(t, m.tp)}`).join(', ');
  const name = m.n === '<init>' ? '' : m.n;
  const ret = withReturn && m.t ? ` → ${kotlinType(m.t, m.tp)}` : '';
  return `${name}(${params})${ret}`;
}

export function methodLabel(ref: MethodRef): string {
  const ja = jaMethod(ref.owner, ref.key);
  return ja ? ja.name : `${ref.member.n === '<init>' ? simpleName(ref.owner) : ref.member.n}`;
}

export function methodItems(refs: MethodRef[]): PickerItem[] {
  return refs
    .map((r) => {
      const ja = jaMethod(r.owner, r.key);
      return {
        id: r.key,
        title: ja ? `${ja.name}  ${r.member.n === '<init>' ? '' : r.member.n}` : r.member.n === '<init>' ? `${simpleName(r.owner)} を作る` : r.member.n,
        subtitle: `${signature(r.member)}   [${simpleName(r.owner)}]`,
        description: ja?.desc ?? r.member.doc,
        deprecated: !!r.member.dep,
        searchText: r.owner,
        badge: r.member.dep ? '非推奨' : undefined,
      };
    })
    .sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
}

export function fieldItems(owner: string, fields: MemberData[]): PickerItem[] {
  return fields.map((f) => ({
    id: f.n,
    title: f.n,
    subtitle: `${simpleName(owner)}.${f.n}: ${kotlinType(f.t ?? 'java.lang.Object')}`,
    description: f.doc,
    deprecated: !!f.dep,
  }));
}
