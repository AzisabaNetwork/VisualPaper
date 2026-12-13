// 出力する言語（Kotlin / Java）。エディタ全体で 1 つ。

import { kotlinType } from '../api/kotlinTypes';

export type Lang = 'kotlin' | 'java';

export const LANGS: Record<Lang, { name: string; mainFile: string }> = {
  kotlin: { name: 'Kotlin', mainFile: 'PluginMain.kt' },
  java: { name: 'Java', mainFile: 'PluginMain.java' },
};

let current: Lang = 'kotlin';

export function lang(): Lang {
  return current;
}

export function setLang(l: Lang) {
  current = l;
}

/** 画面に出す型の表記（今の言語に合わせる）。 */
export function typeLabel(javaType: string, typeParams: string[] = []): string {
  return current === 'java' ? javaType : kotlinType(javaType, typeParams);
}
