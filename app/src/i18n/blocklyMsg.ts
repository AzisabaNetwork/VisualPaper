// Blockly 標準ブロックの文言。画面の言語の Blockly の訳を読み込み、直訳っぽくて読みにくいものを言い換える。

import * as Blockly from 'blockly/core';
import * as En from 'blockly/msg/en';
import * as Ja from 'blockly/msg/ja';
import { uiLang, UiLang } from './locale';
import { M } from './messages';

const BLOCKLY_LOCALES: Record<UiLang, unknown> = { ja: Ja, en: En };

export function applyBlocklyMessages() {
  Blockly.setLocale(BLOCKLY_LOCALES[uiLang] as Record<string, string>);
  Object.assign(Blockly.Msg, M.blockly);
}
