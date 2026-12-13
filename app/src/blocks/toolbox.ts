// ツールボックス（左のブロック一覧）。

import { Lang, LANGS } from '../generator/lang';

const num = (n: number) => ({ shadow: { type: 'math_number', fields: { NUM: n } } });
const txt = (t: string) => ({ shadow: { type: 'text', fields: { TEXT: t } } });

/** 出力する言語に合わせたツールボックス（コード直書きのブロックだけが変わる）。 */
export const toolboxFor = (lang: Lang) => ({
  kind: 'categoryToolbox',
  contents: [
    {
      kind: 'category',
      name: 'いつ動くか',
      colour: '#c2410c',
      contents: [
        { kind: 'block', type: 'vp_event' },
        { kind: 'block', type: 'vp_command' },
        { kind: 'block', type: 'vp_on_enable' },
        { kind: 'block', type: 'vp_on_disable' },
      ],
    },
    {
      kind: 'category',
      name: 'イベント・コマンド',
      colour: '#b45309',
      contents: [
        { kind: 'label', text: 'イベントの中で' },
        { kind: 'block', type: 'vp_event_this' },
        {
          kind: 'block',
          type: 'vp_call',
          inputs: { TARGET: { block: { type: 'vp_event_this' } } },
        },
        { kind: 'block', type: 'vp_cancel_event' },
        { kind: 'label', text: 'コマンドの中で' },
        { kind: 'block', type: 'vp_cmd_sender' },
        { kind: 'block', type: 'vp_cmd_arg' },
        { kind: 'block', type: 'vp_cmd_arg_count' },
        { kind: 'label', text: '共通' },
        { kind: 'block', type: 'vp_return' },
      ],
    },
    {
      kind: 'category',
      name: 'Paper API',
      colour: '#2563eb',
      contents: [
        { kind: 'label', text: '値の機能を使う（つないだ値の型に合わせて一覧が出る）' },
        { kind: 'block', type: 'vp_call' },
        { kind: 'block', type: 'vp_call_stmt' },
        { kind: 'label', text: 'クラスから使う' },
        { kind: 'block', type: 'vp_static' },
        { kind: 'block', type: 'vp_static_stmt' },
        { kind: 'block', type: 'vp_new' },
        { kind: 'block', type: 'vp_constant' },
        { kind: 'label', text: '型' },
        { kind: 'block', type: 'vp_as' },
        { kind: 'block', type: 'vp_is' },
      ],
    },
    {
      kind: 'category',
      name: 'メッセージ・サーバー',
      colour: '#0f766e',
      contents: [
        { kind: 'block', type: 'vp_send_message', inputs: { MESSAGE: txt('<green>こんにちは！') } },
        { kind: 'block', type: 'vp_broadcast', inputs: { MESSAGE: txt('<gold>お知らせ') } },
        { kind: 'block', type: 'vp_minimessage', inputs: { TEXT: txt('<red>赤い文字') } },
        { kind: 'block', type: 'vp_log', inputs: { TEXT: txt('動きました') } },
        { kind: 'block', type: 'vp_server' },
        { kind: 'block', type: 'vp_plugin' },
      ],
    },
    {
      kind: 'category',
      name: 'タイマー',
      colour: '#7c3aed',
      contents: [
        { kind: 'block', type: 'vp_run_later', inputs: { SECONDS: num(3) } },
        { kind: 'block', type: 'vp_run_timer', inputs: { PERIOD: num(1), DELAY: num(0) } },
        { kind: 'block', type: 'vp_timer_stop' },
      ],
    },
    { kind: 'sep' },
    {
      kind: 'category',
      name: '条件',
      categorystyle: 'logic_category',
      contents: [
        { kind: 'block', type: 'controls_if' },
        { kind: 'block', type: 'logic_compare' },
        { kind: 'block', type: 'logic_operation' },
        { kind: 'block', type: 'logic_negate' },
        { kind: 'block', type: 'logic_boolean' },
        { kind: 'block', type: 'logic_null' },
        { kind: 'block', type: 'logic_ternary' },
      ],
    },
    {
      kind: 'category',
      name: '繰り返し',
      categorystyle: 'loop_category',
      contents: [
        { kind: 'block', type: 'controls_repeat_ext', inputs: { TIMES: num(10) } },
        { kind: 'block', type: 'controls_whileUntil' },
        { kind: 'block', type: 'controls_for', inputs: { FROM: num(1), TO: num(10), BY: num(1) } },
        { kind: 'block', type: 'controls_forEach' },
        { kind: 'block', type: 'controls_flow_statements' },
      ],
    },
    {
      kind: 'category',
      name: '数値',
      categorystyle: 'math_category',
      contents: [
        { kind: 'block', type: 'math_number' },
        { kind: 'block', type: 'math_arithmetic', inputs: { A: num(1), B: num(1) } },
        { kind: 'block', type: 'math_modulo', inputs: { DIVIDEND: num(10), DIVISOR: num(3) } },
        { kind: 'block', type: 'math_round', inputs: { NUM: num(3.1) } },
        { kind: 'block', type: 'math_random_int', inputs: { FROM: num(1), TO: num(100) } },
      ],
    },
    {
      kind: 'category',
      name: 'テキスト',
      categorystyle: 'text_category',
      contents: [
        { kind: 'block', type: 'text' },
        { kind: 'block', type: 'text_join' },
        { kind: 'block', type: 'text_length', inputs: { VALUE: txt('abc') } },
        { kind: 'block', type: 'text_isEmpty', inputs: { VALUE: txt('') } },
      ],
    },
    {
      kind: 'category',
      name: 'リスト',
      categorystyle: 'list_category',
      contents: [
        { kind: 'block', type: 'lists_create_with' },
        { kind: 'block', type: 'lists_length' },
        { kind: 'block', type: 'lists_isEmpty' },
      ],
    },
    { kind: 'category', name: '変数', categorystyle: 'variable_category', custom: 'VARIABLE' },
    { kind: 'sep' },
    {
      kind: 'category',
      name: LANGS[lang].name,
      colour: '#475569',
      contents: [
        { kind: 'block', type: `vp_${lang}_stmt` },
        { kind: 'block', type: `vp_${lang}_expr` },
      ],
    },
  ],
});
