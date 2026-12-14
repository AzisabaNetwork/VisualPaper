// テンプレート：よくある小さなプラグインを、すぐ動く形のブロックで用意しておく。
// 中身を読んで書き換えながら覚えられるよう、どれも短く、使い回しやすい形にしている。

import type * as Blockly from 'blockly/core';
import { M } from './i18n/messages';

const L = M.templates;

type State = Blockly.serialization.blocks.State;

export interface Template {
  id: string;
  title: string;
  description: string;
  /** 一覧に出す補足（何が学べるか） */
  points: string;
  blocks: () => State[];
  /** config.yml に足す初期内容 */
  configYml?: string;
}

const PLAYER = 'org.bukkit.entity.Player';
const WORLD = 'org.bukkit.World';

// ---------- 組み立て用の小さな関数 ----------

const text = (t: string): State => ({ type: 'text', fields: { TEXT: t } });
const shadowText = (t: string) => ({ shadow: text(t) });
const num = (n: number) => ({ shadow: { type: 'math_number', fields: { NUM: n } } });
const eventThis = (): State => ({ type: 'vp_event_this' });

/** 値を取り出す「〜の …」ブロック。owner はつないだ値の型。 */
function get(owner: string, key: string, target: State, args: State[] = []): State {
  const inputs: Record<string, { block: State }> = { TARGET: { block: target } };
  args.forEach((a, i) => (inputs[`ARG${i}`] = { block: a }));
  return { type: 'vp_call', fields: { METHOD: key }, extraState: { owner, key }, inputs };
}

/** 何かをする「〜の …」ブロック（文）。 */
function run(owner: string, key: string, target: State, args: State[] = []): State {
  return { ...get(owner, key, target, args), type: 'vp_call_stmt' };
}

/** イベントのプレイヤー（PlayerEvent の getPlayer）。 */
const eventPlayer = (event: string) => get(event, 'getPlayer()', eventThis());

function send(target: State, message: State | string): State {
  return {
    type: 'vp_send_message',
    inputs: { TARGET: { block: target }, MESSAGE: typeof message === 'string' ? shadowText(message) : { block: message } },
  };
}

function join(...parts: (State | string)[]): State {
  const inputs: Record<string, { block: State }> = {};
  parts.forEach((p, i) => (inputs[`ADD${i}`] = { block: typeof p === 'string' ? text(p) : p }));
  return { type: 'text_join', extraState: { itemCount: parts.length }, inputs };
}

const not = (v: State): State => ({ type: 'logic_negate', inputs: { BOOL: { block: v } } });
const and = (a: State, b: State): State => ({ type: 'logic_operation', fields: { OP: 'AND' }, inputs: { A: { block: a }, B: { block: b } } });
const equals = (a: State, b: State): State => ({ type: 'logic_compare', fields: { OP: 'EQ' }, inputs: { A: { block: a }, B: { block: b } } });
const hasPermission = (player: State, perm: string) => get(PLAYER, 'hasPermission(java.lang.String)', player, [text(perm)]);

/** 文を上から順につなぐ。 */
function chain(...stmts: State[]): State {
  const [first, ...rest] = stmts;
  let cur = first;
  for (const s of rest) {
    cur.next = { block: s };
    cur = s;
  }
  return first;
}

function ifThen(cond: State, ...body: State[]): State {
  return { type: 'controls_if', inputs: { IF0: { block: cond }, DO0: { block: chain(...body) } } };
}

function onEvent(event: string, x: number, y: number, ...body: State[]): State {
  return {
    type: 'vp_event',
    x,
    y,
    fields: { EVENT: event, PRIORITY: 'NORMAL', IGNORE_CANCELLED: 'FALSE' },
    inputs: body.length ? { DO: { block: chain(...body) } } : undefined,
  };
}

function command(name: string, desc: string, x: number, y: number, ...body: State[]): State {
  return { type: 'vp_command', x, y, fields: { NAME: name, DESC: desc }, inputs: { DO: { block: chain(...body) } } };
}

const cancel = (): State => ({ type: 'vp_cancel_event', fields: { VALUE: 'TRUE' } });
const sender = (): State => ({ type: 'vp_cmd_sender' });
const asPlayer = (v: State): State => ({ type: 'vp_as', fields: { TYPE: PLAYER }, extraState: { type: PLAYER }, inputs: { VALUE: { block: v } } });
const isPlayer = (v: State): State => ({ type: 'vp_is', fields: { TYPE: PLAYER }, inputs: { VALUE: { block: v } } });

const configGet = (path: string, kind = 'STRING'): State => ({
  type: 'vp_config_get',
  fields: { KIND: kind },
  extraState: { kind },
  inputs: { PATH: shadowText(path) },
});
const configSet = (path: string, value: State): State => ({ type: 'vp_config_set', inputs: { PATH: shadowText(path), VALUE: { block: value } } });
const argAt = (i: number): State => ({ type: 'vp_cmd_arg', fields: { INDEX: i } });
const argCount = (): State => ({ type: 'vp_cmd_arg_count' });
const numBlock = (n: number): State => ({ type: 'math_number', fields: { NUM: n } });
const compare = (op: string, a: State, b: State): State => ({ type: 'logic_compare', fields: { OP: op }, inputs: { A: { block: a }, B: { block: b } } });
const varRef = (id: string, name: string) => ({ id, name, type: '' });
const setVar = (id: string, name: string, v: State): State => ({ type: 'variables_set', fields: { VAR: varRef(id, name) }, inputs: { VALUE: { block: v } } });
const getVar = (id: string, name: string): State => ({ type: 'variables_get', fields: { VAR: varRef(id, name) } });
const listOp = (type: string, list: State, item: State): State => ({ type, inputs: { LIST: { block: list }, ITEM: { block: item } } });
const stop = (): State => ({ type: 'vp_return' });
const suggest = (list: State): State => ({ type: 'vp_suggest', inputs: { LIST: { block: list } } });
const permission = (name: string, desc: string, def = 'op'): State => ({ type: 'vp_permission', fields: { NAME: name, DESC: desc, DEFAULT: def } });

// ---------- テンプレート ----------

// 処理（関数）
interface FnSpec {
  id: string;
  name: string;
  params: { id: string; name: string; type: string }[];
  ret: string | null;
}
const STRING = 'java.lang.String';
function fnDef(def: FnSpec, x: number, y: number, ...body: State[]): State {
  return { type: 'vp_function', x, y, fields: { NAME: def.name }, extraState: { ...def }, inputs: body.length ? { DO: { block: chain(...body) } } : undefined };
}
const fnParam = (def: FnSpec, i: number): State => ({ type: 'vp_fn_param', fields: { PARAM: def.params[i].id }, extraState: { type: def.params[i].type } });
const fnReturn = (v: State): State => ({ type: 'vp_fn_return', inputs: { VALUE: { block: v } } });
function fnCall(def: FnSpec, args: State[], asValue = false): State {
  return {
    type: asValue ? 'vp_fn_call_value' : 'vp_fn_call',
    fields: { FN: def.id },
    extraState: { fn: def.id, def },
    inputs: Object.fromEntries(args.map((a, i) => [`ARG${i}`, { block: a }])),
  };
}

export const TEMPLATES: Template[] = [
  {
    id: 'no-drop-config',
    title: L.noDropConfig.title,
    description: L.noDropConfig.description,
    points: L.noDropConfig.points,
    configYml: `${L.noDropConfig.configComment}\ndisabled-worlds:\n  - world_nether\n`,
    blocks: () => {
      const ev = 'org.bukkit.event.player.PlayerDropItemEvent';
      const worlds = () => configGet('disabled-worlds', 'STRING_LIST');
      const T = L.noDropConfig;
      const W = ['tpl_nodrop_worlds', T.worldsVar] as const;
      const sub = (name: string, needWorld: boolean, ...body: State[]) =>
        ifThen(
          equals(argAt(1), text(name)),
          ...(needWorld ? [ifThen(compare('LT', argCount(), numBlock(2)), send(sender(), T.needWorld), stop())] : []),
          ...body,
          stop(),
        );
      return [
        permission('nodrop.bypass', T.bypassDesc),
        { ...permission('nodrop.admin', T.adminDesc), y: 130 },
        onEvent(
          ev,
          40,
          260,
          ifThen(
            and(
              listOp('vp_list_contains', worlds(), get(WORLD, 'getName()', get(PLAYER, 'getWorld()', eventPlayer(ev)))),
              not(hasPermission(eventPlayer(ev), 'nodrop.bypass')),
            ),
            cancel(),
            send(eventPlayer(ev), T.cannotDrop),
          ),
        ),
        (() => {
          const cmd = command(
            'nodrop',
            T.commandDesc,
            40,
            560,
            ifThen(compare('EQ', argCount(), numBlock(0)), send(sender(), T.usage), stop()),
            setVar(W[0], W[1], worlds()),
            sub('add', true, {
              type: 'controls_if',
              extraState: { hasElse: true },
              inputs: {
                IF0: { block: listOp('vp_list_contains', getVar(...W), argAt(2)) },
                DO0: { block: send(sender(), join('<red>', argAt(2), T.alreadyAdded)) },
                ELSE: {
                  block: chain(
                    listOp('vp_list_add', getVar(...W), argAt(2)),
                    configSet('disabled-worlds', getVar(...W)),
                    { type: 'vp_config_save' },
                    send(sender(), join('<green>', argAt(2), T.added)),
                  ),
                },
              },
            }),
            sub('remove', true, {
              type: 'controls_if',
              extraState: { hasElse: true },
              inputs: {
                IF0: { block: not(listOp('vp_list_contains', getVar(...W), argAt(2))) },
                DO0: { block: send(sender(), join('<red>', argAt(2), T.notAdded)) },
                ELSE: {
                  block: chain(
                    listOp('vp_list_remove', getVar(...W), argAt(2)),
                    configSet('disabled-worlds', getVar(...W)),
                    { type: 'vp_config_save' },
                    send(sender(), join('<green>', argAt(2), T.removed)),
                  ),
                },
              },
            }),
            sub('list', false, send(sender(), join(T.listPrefix, getVar(...W)))),
            send(sender(), T.pickSub),
          );
          cmd.fields = { ...cmd.fields, PERMISSION: 'nodrop.admin' };
          cmd.inputs = {
            ...cmd.inputs,
            // 1 つ目の引数ならサブコマンド、2 つ目ならワールド名を出す
            SUGGEST: {
              block: {
                type: 'controls_if',
                extraState: { elseIfCount: 2 },
                inputs: {
                  IF0: { block: compare('LTE', argCount(), numBlock(1)) },
                  DO0: { block: suggest({ type: 'vp_text_list', fields: { ITEMS: 'add, remove, list' } }) },
                  IF1: { block: equals(argAt(1), text('add')) },
                  DO1: { block: suggest({ type: 'vp_world_names' }) },
                  IF2: { block: equals(argAt(1), text('remove')) },
                  DO2: { block: suggest(worlds()) },
                },
              },
            },
          };
          return cmd;
        })(),
      ];
    },
  },
  {
    id: 'welcome',
    title: L.welcome.title,
    description: L.welcome.description,
    points: L.welcome.points,
    blocks: () => {
      const T = L.welcome;
      const ev = 'org.bukkit.event.player.PlayerJoinEvent';
      const name = () => get(PLAYER, 'getName()', eventPlayer(ev));
      return [
        onEvent(
          ev,
          40,
          40,
          send(eventPlayer(ev), join(T.greetBefore, name(), T.greetAfter)),
          { type: 'vp_broadcast', inputs: { MESSAGE: { block: join(T.joinedBefore, name(), T.joinedAfter) } } },
        ),
      ];
    },
  },
  {
    id: 'no-drop',
    title: L.noDrop.title,
    description: L.noDrop.description,
    points: L.noDrop.points,
    blocks: () => {
      const ev = 'org.bukkit.event.player.PlayerDropItemEvent';
      const worldName = get(WORLD, 'getName()', get(PLAYER, 'getWorld()', eventPlayer(ev)));
      return [
        onEvent(
          ev,
          40,
          40,
          ifThen(
            and(equals(worldName, text('world')), not(hasPermission(eventPlayer(ev), 'nodrop.bypass'))),
            cancel(),
            send(eventPlayer(ev), L.noDropConfig.cannotDrop),
          ),
        ),
      ];
    },
  },
  {
    id: 'protect-build',
    title: L.protectBuild.title,
    description: L.protectBuild.description,
    points: L.protectBuild.points,
    blocks: () => {
      const guard = (ev: string, y: number, message: string) =>
        onEvent(
          ev,
          40,
          y,
          ifThen(not(hasPermission(eventPlayer(ev), 'build.allow')), cancel(), {
            type: 'vp_call_stmt',
            fields: { METHOD: 'sendActionBar(net.kyori.adventure.text.Component)' },
            extraState: { owner: PLAYER, key: 'sendActionBar(net.kyori.adventure.text.Component)' },
            inputs: {
              TARGET: { block: eventPlayer(ev) },
              ARG0: { block: { type: 'vp_minimessage', inputs: { TEXT: shadowText(message) } } },
            },
          }),
        );
      return [guard('org.bukkit.event.block.BlockBreakEvent', 40, L.protectBuild.cannotBreak), guard('org.bukkit.event.block.BlockPlaceEvent', 300, L.protectBuild.cannotPlace)];
    },
  },
  {
    id: 'functions',
    title: L.functions.title,
    description: L.functions.description,
    points: L.functions.points,
    blocks: () => {
      const T = L.functions;
      const notice: FnSpec = {
        id: 'tpl_notice',
        name: T.notice,
        params: [
          { id: 'tpl_to', name: T.to, type: PLAYER },
          { id: 'tpl_msg', name: T.message, type: STRING },
        ],
        ret: null,
      };
      const greeting: FnSpec = { id: 'tpl_greet', name: T.greeting, params: [{ id: 'tpl_name', name: T.name, type: STRING }], ret: STRING };
      const ev = 'org.bukkit.event.player.PlayerJoinEvent';
      return [
        fnDef(notice, 40, 40, send(fnParam(notice, 0), join(T.noticePrefix, fnParam(notice, 1)))),
        fnDef(greeting, 40, 220, fnReturn(join(T.greetBefore, fnParam(greeting, 0), T.greetAfter))),
        onEvent(ev, 520, 40, fnCall(notice, [eventPlayer(ev), fnCall(greeting, [get(PLAYER, 'getName()', eventPlayer(ev))], true)])),
        command(
          'hello',
          T.helloDesc,
          520,
          240,
          ifThen(isPlayer(sender()), fnCall(notice, [asPlayer(sender()), text(T.hello)])),
        ),
      ];
    },
  },
  {
    id: 'heal',
    title: L.heal.title,
    description: L.heal.description,
    points: L.heal.points,
    blocks: () => [
      command(
        'heal',
        L.heal.commandDesc,
        40,
        40,
        {
          type: 'controls_if',
          extraState: { hasElse: true },
          inputs: {
            IF0: { block: isPlayer(sender()) },
            DO0: {
              block: chain(
                run(PLAYER, 'setHealth(double)', asPlayer(sender()), [{ type: 'math_number', fields: { NUM: 20 } }]),
                send(sender(), L.heal.healed),
              ),
            },
            ELSE: { block: send(sender(), L.heal.playersOnly) },
          },
        },
      ),
    ],
  },
  {
    id: 'announce',
    title: L.announce.title,
    description: L.announce.description,
    points: L.announce.points,
    blocks: () => [
      {
        type: 'vp_on_enable',
        x: 40,
        y: 40,
        inputs: {
          DO: {
            block: {
              type: 'vp_run_timer',
              inputs: {
                PERIOD: num(300),
                DELAY: num(60),
                DO: { block: { type: 'vp_broadcast', inputs: { MESSAGE: shadowText(L.announce.message) } } },
              },
            },
          },
        },
      },
    ],
  },
  {
    id: 'empty-command',
    title: L.emptyCommand.title,
    description: L.emptyCommand.description,
    points: L.emptyCommand.points,
    blocks: () => [
      command(
        'mycmd',
        L.emptyCommand.commandDesc,
        40,
        40,
        ifThen(
          { type: 'logic_compare', fields: { OP: 'EQ' }, inputs: { A: { block: { type: 'vp_cmd_arg_count' } }, B: { block: { type: 'math_number', fields: { NUM: 0 } } } } },
          send(sender(), L.emptyCommand.usage),
          { type: 'vp_return' },
        ),
        send(sender(), join(L.emptyCommand.received, { type: 'vp_cmd_arg', fields: { INDEX: 1 } })),
      ),
    ],
  },
];
