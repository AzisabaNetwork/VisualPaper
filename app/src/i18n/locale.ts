// 画面の言語。起動時に 1 回だけ決める（切り替えたら読み込み直す）。
// 言語を増やすときは UI_LANGS と locales/ に足し、messages.ts の表に登録する。

export const UI_LANGS = { ja: '日本語', en: 'English' } as const;
export type UiLang = keyof typeof UI_LANGS;

const KEY = 'visualpaper.uiLang';

function isUiLang(v: unknown): v is UiLang {
  return typeof v === 'string' && v in UI_LANGS;
}

/** 保存した設定、なければ OS（ブラウザ）の言語。どれにも当たらなければ英語。 */
function detect(): UiLang {
  const saved = localStorage.getItem(KEY);
  if (isUiLang(saved)) return saved;
  for (const tag of navigator.languages ?? [navigator.language]) {
    const base = tag.toLowerCase().split('-')[0];
    if (isUiLang(base)) return base;
  }
  return 'en';
}

export const uiLang: UiLang = detect();

/** 言語を保存して、画面を読み込み直す。 */
export function setUiLang(lang: UiLang) {
  localStorage.setItem(KEY, lang);
  location.reload();
}
