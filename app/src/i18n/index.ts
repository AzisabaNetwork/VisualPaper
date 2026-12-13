// 日本語の名前・説明。キーはクラスの完全修飾名、メソッドは「宣言クラス#name(引数の型,...)」。
// 足りないものは英語（javadoc の要約）にフォールバックする。

import { api } from '../api/current';
import events from './ja/events.json';
import classes from './ja/classes.json';
import methods from './ja/methods.json';

export interface JaEntry {
  name: string;
  desc?: string;
}

const EVENTS = events as Record<string, JaEntry>;
const CLASSES = classes as Record<string, JaEntry>;
const METHODS = methods as Record<string, JaEntry>;

export function jaEvent(fqcn: string): JaEntry | undefined {
  return EVENTS[fqcn];
}

export function jaClass(fqcn: string): JaEntry | undefined {
  return CLASSES[fqcn] ?? EVENTS[fqcn];
}

/** メソッドの日本語名。上書きしているメソッド（Player#getName など）は親の型の名前を使う。 */
export function jaMethod(owner: string, key: string): JaEntry | undefined {
  const own = METHODS[`${owner}#${key}`];
  if (own) return own;
  for (const t of api().ancestors(owner)) {
    const e = METHODS[`${t}#${key}`];
    if (e) return e;
  }
  return undefined;
}
