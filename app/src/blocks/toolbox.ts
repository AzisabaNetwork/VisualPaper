// ツールボックス（左のブロック一覧）。

import { Lang, LANGS } from '../generator/lang';
import { M } from '../i18n/messages';

const T = M.toolbox;

const num = (n: number) => ({ shadow: { type: 'math_number', fields: { NUM: n } } });
const txt = (t: string) => ({ shadow: { type: 'text', fields: { TEXT: t } } });

/** 出力する言語に合わせたツールボックス（コード直書きのブロックだけが変わる）。 */
export const toolboxFor = (lang: Lang) => ({
  kind: 'categoryToolbox',
  contents: [
    {
      kind: 'category',
      name: T.when,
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
      name: T.eventsCommands,
      colour: '#b45309',
      contents: [
        { kind: 'label', text: T.inEvent },
        { kind: 'block', type: 'vp_event_this' },
        {
          kind: 'block',
          type: 'vp_call',
          inputs: { TARGET: { block: { type: 'vp_event_this' } } },
        },
        { kind: 'block', type: 'vp_cancel_event' },
        { kind: 'label', text: T.inCommand },
        { kind: 'block', type: 'vp_cmd_sender' },
        { kind: 'block', type: 'vp_cmd_arg' },
        { kind: 'block', type: 'vp_cmd_arg_count' },
        { kind: 'label', text: T.inSuggest },
        { kind: 'block', type: 'vp_suggest', inputs: { LIST: { block: { type: 'vp_text_list' } } } },
        { kind: 'block', type: 'vp_online_names' },
        { kind: 'block', type: 'vp_world_names' },
        { kind: 'label', text: T.common },
        { kind: 'block', type: 'vp_return' },
      ],
    },
    {
      kind: 'category',
      name: 'Paper API',
      colour: '#2563eb',
      contents: [
        { kind: 'label', text: T.useValue },
        { kind: 'block', type: 'vp_call' },
        { kind: 'block', type: 'vp_call_stmt' },
        { kind: 'label', text: T.fromClass },
        { kind: 'block', type: 'vp_static' },
        { kind: 'block', type: 'vp_static_stmt' },
        { kind: 'block', type: 'vp_new' },
        { kind: 'block', type: 'vp_constant' },
        { kind: 'label', text: T.types },
        { kind: 'block', type: 'vp_as' },
        { kind: 'block', type: 'vp_is' },
      ],
    },
    {
      kind: 'category',
      name: T.messages,
      colour: '#0f766e',
      contents: [
        { kind: 'block', type: 'vp_send_message', inputs: { MESSAGE: txt(T.hello) } },
        { kind: 'block', type: 'vp_broadcast', inputs: { MESSAGE: txt(T.notice) } },
        { kind: 'block', type: 'vp_minimessage', inputs: { TEXT: txt(T.redText) } },
        { kind: 'block', type: 'vp_log', inputs: { TEXT: txt(T.itWorked) } },
        { kind: 'block', type: 'vp_server' },
        { kind: 'block', type: 'vp_online_names' },
        { kind: 'block', type: 'vp_world_names' },
        { kind: 'block', type: 'vp_plugin' },
      ],
    },
    {
      kind: 'category',
      name: T.timers,
      colour: '#7c3aed',
      contents: [
        { kind: 'block', type: 'vp_run_later', inputs: { SECONDS: num(3) } },
        { kind: 'block', type: 'vp_run_timer', inputs: { PERIOD: num(1), DELAY: num(0) } },
        { kind: 'block', type: 'vp_timer_stop' },
      ],
    },
    {
      kind: 'category',
      name: T.configPerms,
      colour: '#be185d',
      contents: [
        { kind: 'label', text: T.configLabel },
        { kind: 'block', type: 'vp_config_get', inputs: { PATH: txt('message') } },
        { kind: 'block', type: 'vp_config_set', inputs: { PATH: txt('message') } },
        { kind: 'block', type: 'vp_config_save' },
        { kind: 'block', type: 'vp_config_reload' },
        { kind: 'label', text: T.permLabel },
        { kind: 'block', type: 'vp_permission' },
      ],
    },
    {
      kind: 'category',
      name: T.functions,
      colour: '#0369a1',
      contents: [
        { kind: 'label', text: T.functionsLabel },
        { kind: 'block', type: 'vp_function' },
        { kind: 'block', type: 'vp_fn_call' },
        { kind: 'block', type: 'vp_fn_call_value' },
        { kind: 'label', text: T.inFunction },
        { kind: 'block', type: 'vp_fn_param' },
        { kind: 'block', type: 'vp_fn_return' },
      ],
    },
    { kind: 'sep' },
    {
      kind: 'category',
      name: T.logic,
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
      name: T.loops,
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
      name: T.math,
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
      name: T.text,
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
      name: T.lists,
      categorystyle: 'list_category',
      contents: [
        { kind: 'block', type: 'vp_list_empty' },
        { kind: 'block', type: 'vp_text_list' },
        { kind: 'block', type: 'lists_create_with' },
        { kind: 'block', type: 'vp_list_add' },
        { kind: 'block', type: 'vp_list_remove' },
        { kind: 'block', type: 'vp_list_contains' },
        { kind: 'block', type: 'vp_list_get', inputs: { INDEX: num(1) } },
        { kind: 'block', type: 'lists_length' },
        { kind: 'block', type: 'lists_isEmpty' },
      ],
    },
    { kind: 'category', name: T.variables, categorystyle: 'variable_category', custom: 'VARIABLE' },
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
