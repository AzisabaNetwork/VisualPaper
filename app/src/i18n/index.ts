// 日本語の名前・説明。キーはクラスの完全修飾名、メソッドは「宣言クラス#name(引数の型,...)」。
// 足りないものは英語（javadoc の要約）にフォールバックする。画面が日本語以外のときは使わない。

import { api } from '../api/current';
import { uiLang } from './locale';
import events from './ja/events.json';
import classes from './ja/classes.json';
import methods from './ja/methods.json';

export interface JaEntry {
  name: string;
  desc?: string;
}

const NONE: Record<string, JaEntry> = {};
const JA = uiLang === 'ja';
const EVENTS = JA ? (events as Record<string, JaEntry>) : NONE;
const CLASSES = JA ? (classes as Record<string, JaEntry>) : NONE;
const METHODS = JA ? (methods as Record<string, JaEntry>) : NONE;

export function jaEvent(fqcn: string): JaEntry | undefined {
  return EVENTS[fqcn];
}

export function jaClass(fqcn: string): JaEntry | undefined {
  return CLASSES[fqcn] ?? EVENTS[fqcn];
}

/** メソッドの日本語名。上書きしているメソッド（Player#getName など）は親の型の名前を使う。 */
export function jaMethod(owner: string, key: string): JaEntry | undefined {
  if (!JA) return undefined;
  const own = METHODS[`${owner}#${key}`];
  if (own) return own;
  for (const t of api().ancestors(owner)) {
    const e = METHODS[`${t}#${key}`];
    if (e) return e;
  }
  return undefined;
}
