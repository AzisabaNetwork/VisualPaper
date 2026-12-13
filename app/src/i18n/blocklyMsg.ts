// Blockly 標準ブロックの日本語のうち、直訳っぽくて読みにくいものを言い換える。

import * as Blockly from 'blockly/core';

const OVERRIDES: Record<string, string> = {
  // 条件
  CONTROLS_IF_MSG_THEN: 'なら',
  CONTROLS_IF_MSG_ELSEIF: 'そうでなく、もし',
  LOGIC_TERNARY_CONDITION: 'もし',
  LOGIC_TERNARY_IF_TRUE: 'なら',
  LOGIC_TERNARY_IF_FALSE: 'でなければ',
  // 繰り返し
  CONTROLS_REPEAT_INPUT_DO: 'する',
  CONTROLS_FOREACH_TITLE: 'リスト %2 の中身を 1 つずつ %1 に入れて',
  CONTROLS_FOREACH_INPUT_DO: 'する',
  CONTROLS_WHILEUNTIL_OPERATOR_WHILE: '次の条件の間くり返す',
  CONTROLS_WHILEUNTIL_OPERATOR_UNTIL: '次の条件になるまでくり返す',
  CONTROLS_WHILEUNTIL_INPUT_DO: 'する',
  CONTROLS_FOR_TITLE: '%1 を %2 から %3 まで %4 ずつ増やしながら',
  CONTROLS_FOR_INPUT_DO: 'する',
  CONTROLS_FLOW_STATEMENTS_OPERATOR_BREAK: 'くり返しをやめる',
  CONTROLS_FLOW_STATEMENTS_OPERATOR_CONTINUE: '次の回へ進む',
  // テキスト・リスト
  TEXT_JOIN_TITLE_CREATEWITH: 'テキストをつなげる',
  TEXT_LENGTH_TITLE: '%1 の文字数',
  TEXT_ISEMPTY_TITLE: '%1 が空か',
  LISTS_CREATE_WITH_INPUT_WITH: 'リストを作る',
  LISTS_LENGTH_TITLE: '%1 の個数',
  LISTS_ISEMPTY_TITLE: '%1 が空か',
  // 変数
  VARIABLES_SET: '%1 を %2 にする',
  VARIABLES_DEFAULT_NAME: '変数',
  NEW_VARIABLE: '変数を作る…',
  RENAME_VARIABLE: '変数「%1」の名前を変える',
  DELETE_VARIABLE: '変数「%1」を削除',
};

export function applyBlocklyMessages() {
  Object.assign(Blockly.Msg, OVERRIDES);
}
