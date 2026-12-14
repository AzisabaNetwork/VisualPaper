// 画面に出す文言。M.main.saved(name) のように使う。
// 各言語の文言は locales/ にあり、ja.ts の形（Messages）にそろえる（足りないとコンパイルエラーになる）。

import { uiLang, UiLang } from './locale';
import ja from './locales/ja';
import en from './locales/en';

export type { Messages } from './locales/ja';

const ALL = { ja, en } satisfies Record<UiLang, typeof ja>;

export const M = ALL[uiLang];
