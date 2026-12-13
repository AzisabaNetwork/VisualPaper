// テンプレート：よくある小さなプラグインを、すぐ動く形のブロックで用意しておく。
// 中身を読んで書き換えながら覚えられるよう、どれも短く、使い回しやすい形にしている。

import type * as Blockly from 'blockly/core';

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
    title: 'アイテムを捨てられないワールドをコマンドで登録する',
    description:
      '/nodrop add <ワールド> / remove <ワールド> / list で、アイテムを捨てられないワールドを登録します。登録内容は config.yml に保存され、Tab でサブコマンドやワールド名が補完されます。権限 nodrop.bypass を持つ人は制限を受けません。',
    points: 'config.yml・リストの追加/削除・Tab 補完・権限の登録（実際のプラグインに近い形）',
    configYml: '# アイテムを捨てられないワールド\ndisabled-worlds:\n  - world_nether\n',
    blocks: () => {
      const ev = 'org.bukkit.event.player.PlayerDropItemEvent';
      const worlds = () => configGet('disabled-worlds', 'STRING_LIST');
      const W = ['tpl_nodrop_worlds', '登録ワールド'] as const;
      const sub = (name: string, needWorld: boolean, ...body: State[]) =>
        ifThen(
          equals(argAt(1), text(name)),
          ...(needWorld ? [ifThen(compare('LT', argCount(), numBlock(2)), send(sender(), '<red>ワールド名を入れてください'), stop())] : []),
          ...body,
          stop(),
        );
      return [
        permission('nodrop.bypass', 'アイテムを捨てられないワールドでも捨てられる'),
        { ...permission('nodrop.admin', '/nodrop で登録を変えられる'), y: 130 },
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
            send(eventPlayer(ev), '<red>このワールドではアイテムを捨てられません'),
          ),
        ),
        (() => {
          const cmd = command(
            'nodrop',
            'アイテムを捨てられないワールドを設定する',
            40,
            560,
            ifThen(compare('EQ', argCount(), numBlock(0)), send(sender(), '<yellow>使い方: /nodrop add|remove|list [ワールド名]'), stop()),
            setVar(W[0], W[1], worlds()),
            sub('add', true, {
              type: 'controls_if',
              extraState: { hasElse: true },
              inputs: {
                IF0: { block: listOp('vp_list_contains', getVar(...W), argAt(2)) },
                DO0: { block: send(sender(), join('<red>', argAt(2), ' はもう登録されています')) },
                ELSE: {
                  block: chain(
                    listOp('vp_list_add', getVar(...W), argAt(2)),
                    configSet('disabled-worlds', getVar(...W)),
                    { type: 'vp_config_save' },
                    send(sender(), join('<green>', argAt(2), ' を登録しました')),
                  ),
                },
              },
            }),
            sub('remove', true, {
              type: 'controls_if',
              extraState: { hasElse: true },
              inputs: {
                IF0: { block: not(listOp('vp_list_contains', getVar(...W), argAt(2))) },
                DO0: { block: send(sender(), join('<red>', argAt(2), ' は登録されていません')) },
                ELSE: {
                  block: chain(
                    listOp('vp_list_remove', getVar(...W), argAt(2)),
                    configSet('disabled-worlds', getVar(...W)),
                    { type: 'vp_config_save' },
                    send(sender(), join('<green>', argAt(2), ' の登録を外しました')),
                  ),
                },
              },
            }),
            sub('list', false, send(sender(), join('<aqua>登録中のワールド: <white>', getVar(...W)))),
            send(sender(), '<red>add・remove・list のどれかを指定してください'),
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
    title: '参加したプレイヤーにあいさつする',
    description: 'サーバーに入ってきたプレイヤーに、名前入りのメッセージを送ります。全員へのお知らせも出します。',
    points: 'イベント・イベントのプレイヤー・テキストをつなげる',
    blocks: () => {
      const ev = 'org.bukkit.event.player.PlayerJoinEvent';
      const name = () => get(PLAYER, 'getName()', eventPlayer(ev));
      return [
        onEvent(
          ev,
          40,
          40,
          send(eventPlayer(ev), join('<green>ようこそ、', name(), ' さん！')),
          { type: 'vp_broadcast', inputs: { MESSAGE: { block: join('<gray>', name(), ' さんが参加しました') } } },
        ),
      ];
    },
  },
  {
    id: 'no-drop',
    title: '決まったワールドでアイテムを捨てられなくする',
    description: '「world」ワールドでは、権限 nodrop.bypass を持っていない人がアイテムを捨てられないようにします。ワールド名と権限名は書き換えて使ってください。',
    points: '条件（もし〜なら）・権限チェック・イベントのキャンセル',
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
            send(eventPlayer(ev), '<red>このワールドではアイテムを捨てられません'),
          ),
        ),
      ];
    },
  },
  {
    id: 'protect-build',
    title: '権限がない人のブロック破壊・設置を止める',
    description: '権限 build.allow を持っていない人は、ブロックを壊したり置いたりできなくなります。ロビーや展示ワールドの保護に。',
    points: '同じ処理を 2 つのイベントで使う',
    blocks: () => {
      const guard = (ev: string, y: number, what: string) =>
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
              ARG0: { block: { type: 'vp_minimessage', inputs: { TEXT: shadowText(`<red>ここではブロックを${what}ません`) } } },
            },
          }),
        );
      return [guard('org.bukkit.event.block.BlockBreakEvent', 40, '壊せ'), guard('org.bukkit.event.block.BlockPlaceEvent', 300, '置け')];
    },
  },
  {
    id: 'functions',
    title: '同じ処理を「処理」にまとめて使い回す',
    description:
      '「お知らせを送る」「あいさつ文」の 2 つの処理を作り、参加したときと /hello コマンドの両方から呼びます。メッセージの見た目を変えたいときは、処理の中を 1 か所直すだけで済みます。',
    points: '処理の定義・引数・結果を返す・処理を実行',
    blocks: () => {
      const notice: FnSpec = {
        id: 'tpl_notice',
        name: 'お知らせを送る',
        params: [
          { id: 'tpl_to', name: '相手', type: PLAYER },
          { id: 'tpl_msg', name: '内容', type: STRING },
        ],
        ret: null,
      };
      const greeting: FnSpec = { id: 'tpl_greet', name: 'あいさつ文', params: [{ id: 'tpl_name', name: '名前', type: STRING }], ret: STRING };
      const ev = 'org.bukkit.event.player.PlayerJoinEvent';
      return [
        fnDef(notice, 40, 40, send(fnParam(notice, 0), join('<gold>[お知らせ] <white>', fnParam(notice, 1)))),
        fnDef(greeting, 40, 220, fnReturn(join('ようこそ、', fnParam(greeting, 0), ' さん！'))),
        onEvent(ev, 520, 40, fnCall(notice, [eventPlayer(ev), fnCall(greeting, [get(PLAYER, 'getName()', eventPlayer(ev))], true)])),
        command(
          'hello',
          'あいさつを送る',
          520,
          240,
          ifThen(isPlayer(sender()), fnCall(notice, [asPlayer(sender()), text('こんにちは！')])),
        ),
      ];
    },
  },
  {
    id: 'heal',
    title: '/heal コマンドで体力を回復する',
    description: 'コマンドを打ったプレイヤーの体力を 20（満タン）にします。コンソールから打たれたときはエラーにせず、メッセージを返します。',
    points: 'コマンド・実行者がプレイヤーか調べる・「プレイヤーとして扱う」',
    blocks: () => [
      command(
        'heal',
        '体力を回復する',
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
                send(sender(), '<green>体力を回復しました'),
              ),
            },
            ELSE: { block: send(sender(), '<red>このコマンドはプレイヤーだけが使えます') },
          },
        },
      ),
    ],
  },
  {
    id: 'announce',
    title: '一定時間ごとにお知らせを流す',
    description: 'プラグインが動き始めてから 1 分後、そのあと 5 分ごとに全員へお知らせを送ります。',
    points: '有効になったとき・〜秒ごとに繰り返す',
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
                DO: { block: { type: 'vp_broadcast', inputs: { MESSAGE: shadowText('<gold>[お知らせ] <white>ルールを守って楽しく遊びましょう！') } } },
              },
            },
          },
        },
      },
    ],
  },
  {
    id: 'empty-command',
    title: '引数つきのコマンドのひな形',
    description: '/mycmd <名前> のように、引数を 1 つ受け取るコマンドです。引数がないときは使い方を表示します。',
    points: 'コマンドの引数・引数の数・ここで処理をやめる',
    blocks: () => [
      command(
        'mycmd',
        '自分のコマンド',
        40,
        40,
        ifThen(
          { type: 'logic_compare', fields: { OP: 'EQ' }, inputs: { A: { block: { type: 'vp_cmd_arg_count' } }, B: { block: { type: 'math_number', fields: { NUM: 0 } } } } },
          send(sender(), '<yellow>使い方: /mycmd <名前>'),
          { type: 'vp_return' },
        ),
        send(sender(), join('<green>受け取った名前: ', { type: 'vp_cmd_arg', fields: { INDEX: 1 } })),
      ),
    ],
  },
];
