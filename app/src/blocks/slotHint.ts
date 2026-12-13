// 空いている値の入れ口に「▼ 宛先を選ぶ」のような案内を出し、クリックすると
// その入れ口に入れられるブロックの候補を出して、選んだものをつなぐ。

import * as Blockly from 'blockly/core';
import { api } from '../api/current';
import { MethodRef, simpleName } from '../api/registry';
import { jaClass, jaMethod } from '../i18n';
import { openPicker, PickerItem } from '../ui/picker';
import { classLabel, methodLabel, signature } from './describe';
import { nearestContext } from './structure';
import { isSlot, outputCheck, realTarget, SLOT_TYPE } from './types';
import { functionSuggestions } from './functionBlocks';

/** 入れ口ごとの案内（何を入れるところか）。ここにない入れ口は入れられる型から決める。 */
const HINTS: Record<string, Record<string, string>> = {
  vp_send_message: { TARGET: '送る相手', MESSAGE: 'メッセージ' },
  vp_broadcast: { MESSAGE: 'メッセージ' },
  vp_minimessage: { TEXT: 'テキスト' },
  vp_log: { TEXT: 'テキスト' },
  vp_run_later: { SECONDS: '秒数' },
  vp_run_timer: { PERIOD: '間隔（秒）', DELAY: '待ち時間（秒）' },
  vp_call: { TARGET: '対象' },
  vp_call_stmt: { TARGET: '対象' },
  vp_as: { VALUE: '値' },
  vp_is: { VALUE: '値' },
  vp_config_get: { PATH: '設定の名前' },
  vp_config_set: { PATH: '設定の名前', VALUE: '値' },
  vp_list_add: { LIST: 'リスト', ITEM: '追加するもの' },
  vp_list_remove: { LIST: 'リスト', ITEM: '取り除くもの' },
  vp_list_contains: { LIST: 'リスト', ITEM: '探すもの' },
  vp_list_get: { LIST: 'リスト', INDEX: '番号' },
  vp_suggest: { LIST: '候補のリスト' },
  vp_fn_return: { VALUE: '返す値' },
};

/** 案内の下に添える例。 */
const EXAMPLES: Record<string, Record<string, string>> = {
  vp_send_message: { TARGET: 'プレイヤーなど' },
  vp_call: { TARGET: 'プレイヤー・イベントなど' },
  vp_call_stmt: { TARGET: 'プレイヤー・イベントなど' },
};

const FROM_ALIAS: Record<string, string> = {
  String: 'java.lang.String',
  Number: 'java.lang.Number',
  Boolean: 'java.lang.Boolean',
  Array: 'java.util.List',
};

const BASIC_LABEL: Record<string, string> = {
  'java.lang.String': 'テキスト',
  'java.lang.Number': '数',
  'java.lang.Integer': '数',
  'java.lang.Double': '数',
  'java.lang.Boolean': 'true / false',
  'java.util.List': 'リスト',
};

/** 案内ブロックの中の文字。クリックで候補を出す。保存はされない（毎回つけ直す）。 */
class SlotHintField extends Blockly.Field {
  override EDITABLE = true;
  override SERIALIZABLE = false;
  CURSOR = 'pointer';

  override isSerializable() {
    return false;
  }

  constructor() {
    super('▼ 選ぶ');
  }

  override initView() {
    super.initView();
    this.fieldGroup_?.classList.add('vp-slot-hint');
  }

  protected override showEditor_(): void {
    const slot = this.getSourceBlock();
    const parentConn = slot?.outputConnection?.targetConnection;
    const parent = parentConn?.getSourceBlock();
    const input = parent?.inputList.find((i) => i.connection === parentConn);
    if (parent && input) void suggest(parent, input.name);
  }
}

export function registerSlotBlock() {
  Blockly.Blocks[SLOT_TYPE] = {
    init(this: Blockly.Block) {
      this.appendDummyInput().appendField(new SlotHintField(), 'HINT');
      this.setOutput(true, null);
      this.setColour('#ffffff');
      this.setTooltip('ここに入れるものを選ぶ（クリック）。左のツールボックスからブロックを持ってきても入れられる。');
    },
  };
}

// ---------- 候補 ----------

interface Suggestion extends PickerItem {
  state: Blockly.serialization.blocks.State;
  /** つないだあと、このフィールドの選択画面を続けて開く */
  then?: string;
}

function fits(check: string[] | null, type: string | undefined): boolean {
  if (!check) return true;
  const out = outputCheck(type);
  return !out || out.some((t) => check.includes(t));
}

function getterItems(refs: MethodRef[], check: string[] | null, prefix: string, target: Blockly.serialization.blocks.State, owner: string): Suggestion[] {
  return refs
    .filter((r) => r.owner !== 'java.lang.Object' && !r.member.p?.length && r.member.t && !r.member.dep && fits(check, r.member.t))
    .map((r) => {
      const ja = jaMethod(r.owner, r.key);
      return {
        id: `get:${prefix}:${r.key}`,
        title: `${prefix}の ${methodLabel(r)}`,
        subtitle: `${signature(r.member)}   [${simpleName(r.owner)}]`,
        description: ja?.desc ?? r.member.doc,
        searchText: r.member.n,
        state: {
          type: 'vp_call',
          fields: { METHOD: r.key },
          extraState: { owner, key: r.key },
          inputs: { TARGET: { block: target } },
        },
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title, 'ja'));
}

function suggestions(block: Blockly.Block, check: string[] | null): Suggestion[] {
  const out: Suggestion[] = [];
  const literals: Suggestion[] = [];
  const main = check?.[0] ? FROM_ALIAS[check[0]] ?? check[0] : undefined;
  const basic = !!main && ['java.lang.String', 'java.lang.Number', 'java.lang.Boolean'].includes(main);

  // イベントの中
  const ev = nearestContext(block, ['vp_event'])?.getFieldValue('EVENT');
  if (ev) {
    const self = { type: 'vp_event_this' };
    if (fits(check, ev))
      out.push({ id: 'event', title: 'このイベント', subtitle: simpleName(ev), description: 'いま起きているイベントそのもの。', state: self });
    out.push(...getterItems(api().instanceMethods(ev), check, 'このイベント', self, ev));
  }

  // コマンドの中
  if (nearestContext(block, ['vp_command'])) {
    const sender = 'org.bukkit.command.CommandSender';
    const player = 'org.bukkit.entity.Player';
    if (fits(check, sender))
      out.push({ id: 'sender', title: 'コマンドの実行者', subtitle: 'CommandSender', description: 'コマンドを打った人（プレイヤーかコンソール）。', state: { type: 'vp_cmd_sender' } });
    if (check && fits(check, player) && !fits(check, sender))
      out.push({
        id: 'sender-as-player',
        title: 'コマンドの実行者（プレイヤーとして扱う）',
        subtitle: 'Player',
        description: 'コマンドを打ったのがプレイヤーのとき用。コンソールから打たれると実行時にエラーになる。',
        state: {
          type: 'vp_as',
          fields: { TYPE: player },
          extraState: { type: player },
          inputs: { VALUE: { block: { type: 'vp_cmd_sender' } } },
        },
      });
    if (fits(check, 'java.lang.String'))
      out.push({ id: 'arg', title: 'コマンドの引数 1 番目', subtitle: 'String', description: '例：/give steve 3 なら "steve"。', state: { type: 'vp_cmd_arg' } });
    if (fits(check, 'java.lang.Integer'))
      out.push({ id: 'argc', title: 'コマンドの引数の数', subtitle: 'Int', state: { type: 'vp_cmd_arg_count' } });
  }

  // その場で書く値
  if (check?.some((t) => ['String', 'java.lang.String'].includes(t)) || !check)
    literals.push({ id: 'text', title: 'テキストを書く', subtitle: 'String', description: '文字をそのまま書く。<green> などで色も付けられる。', state: { type: 'text', fields: { TEXT: '' } } });
  if (check?.some((t) => ['Number', 'java.lang.Number'].includes(t)))
    literals.push({ id: 'number', title: '数を書く', subtitle: 'Number', state: { type: 'math_number', fields: { NUM: 0 } } });
  if (check?.some((t) => ['Boolean', 'java.lang.Boolean'].includes(t)))
    literals.push({ id: 'bool', title: 'true / false', subtitle: 'Boolean', state: { type: 'logic_boolean' } });
  if (check && fits(check, 'net.kyori.adventure.text.Component'))
    literals.push({
      id: 'minimessage',
      title: '装飾テキスト',
      subtitle: 'Component',
      description: '<green> などで色を付けたテキスト。',
      state: { type: 'vp_minimessage', inputs: { TEXT: { shadow: { type: 'text', fields: { TEXT: '<green>' } } } } },
    });

  // サーバー・プラグイン
  if (check && fits(check, 'org.bukkit.Server'))
    out.push({ id: 'server', title: 'サーバー', subtitle: 'Server', description: 'サーバー全体（全員に届く宛先としても使える）。', state: { type: 'vp_server' } });
  if (check && main && !basic)
    out.push(...getterItems(api().instanceMethods('org.bukkit.Server'), check, 'サーバー', { type: 'vp_server' }, 'org.bukkit.Server'));
  if (check && fits(check, 'org.bukkit.plugin.java.JavaPlugin'))
    out.push({ id: 'plugin', title: 'このプラグイン', subtitle: 'JavaPlugin', state: { type: 'vp_plugin' } });

  // 入れ口の型の定数・作成
  if (main && api().get(main)) {
    if (api().staticFields(main).length)
      out.push({
        id: 'const',
        title: `${classLabel(main)} の定数から選ぶ`,
        subtitle: `${simpleName(main)}.…`,
        description: '決まった値（例：Material の DIAMOND）から選ぶ。',
        state: { type: 'vp_constant', fields: { CLASS: main } },
        then: 'FIELD',
      });
    if (api().constructors(main).length)
      out.push({
        id: 'new',
        title: `${classLabel(main)} を新しく作る`,
        subtitle: `${simpleName(main)}(…)`,
        state: { type: 'vp_new', fields: { CLASS: main }, extraState: { owner: main } },
        then: 'METHOD',
      });
  }

  // 処理の引数・処理の結果
  out.push(...functionSuggestions(block, (t) => fits(check, t)));

  // 変数
  for (const v of block.workspace.getVariableMap().getAllVariables())
    out.push({ id: `var:${v.getId()}`, title: `変数「${v.getName()}」`, subtitle: '変数', state: { type: 'variables_get', fields: { VAR: { id: v.getId() } } } });

  // 文字・数・真偽の欄は「その場で書く」を先頭に、それ以外は文脈の値を先に
  return basic || !check ? [...literals, ...out] : [...out, ...literals];
}

async function suggest(block: Blockly.Block, inputName: string) {
  const conn = block.getInput(inputName)?.connection;
  if (!conn || realTarget(block, inputName)) return;
  const items = suggestions(block, conn.getCheck());
  const id = await openPicker({
    title: `「${hintLabel(block, inputName)}」に入れるものを選ぶ`,
    items,
    emptyText: 'ここに入れられる候補が見つかりません。左のツールボックスから探してください。',
  });
  const picked = items.find((it) => it.id === id);
  if (!picked || block.isDisposed() || realTarget(block, inputName)) return;

  Blockly.Events.setGroup(true);
  let child: Blockly.Block | undefined;
  try {
    child = Blockly.serialization.blocks.append(picked.state, block.workspace);
    if (child.outputConnection) conn.connect(child.outputConnection);
  } finally {
    Blockly.Events.setGroup(false);
  }
  if (picked.then && child) {
    const field = child.getField(picked.then) as (Blockly.Field & { showEditor_?: () => void }) | null;
    setTimeout(() => field?.showEditor_?.(), 0);
  }
}

/** 入れ口の名前（「送る相手」「プレイヤー」など）。 */
function hintLabel(block: Blockly.Block, inputName: string): string {
  // ブロック自身が入れ口の名前を知っている場合（処理の引数など）
  const own = (block as Blockly.Block & { slotLabel?: (n: string) => string | undefined }).slotLabel?.(inputName);
  if (own) return own;
  const named = HINTS[block.type]?.[inputName];
  if (named) return named;
  const check = block.getInput(inputName)?.connection?.getCheck();
  const main = check?.[0] ? FROM_ALIAS[check[0]] ?? check[0] : undefined;
  if (!main) return '値';
  if (BASIC_LABEL[main]) return BASIC_LABEL[main];
  return jaClass(main)?.name ?? simpleName(main);
}

function hintText(block: Blockly.Block, inputName: string): string {
  const ex = EXAMPLES[block.type]?.[inputName];
  return `▼ ${hintLabel(block, inputName)}${ex ? `（${ex}）` : ''}を選ぶ`;
}

// ---------- 案内の表示 ----------

/** この入れ口が空のとき、ブロックは何もしない（＝警告を出す）か。 */
const REQUIRED: Record<string, string[]> = {
  vp_send_message: ['TARGET'],
  vp_list_add: ['LIST'],
  vp_list_remove: ['LIST'],
  vp_config_set: ['PATH'],
};

/**
 * 自前ブロックの空いている値の入れ口に案内ブロックを入れる。
 * 案内ブロックは影（shadow）なので、本物のブロックを入れると隠れ、外すと戻る。
 */
export function syncSlotHints(workspace: Blockly.WorkspaceSvg) {
  Blockly.Events.disable();
  try {
    for (const block of workspace.getAllBlocks(false)) {
      if (!block.type.startsWith('vp_') || isSlot(block) || block.isInFlyout || block.isShadow()) continue;
      for (const input of block.inputList) {
        const conn = input.connection;
        if (input.type !== Blockly.inputs.inputTypes.VALUE || !conn) continue;
        const target = conn.targetBlock();
        const text = hintText(block, input.name);
        if (!target) {
          conn.setShadowState({ type: SLOT_TYPE });
        }
        const slot = conn.targetBlock();
        if (isSlot(slot) && slot!.getField('HINT')?.getValue() !== text) slot!.setFieldValue(text, 'HINT');
      }
      const missing = (REQUIRED[block.type] ?? []).filter((n) => !realTarget(block, n));
      block.setWarningText(
        missing.length ? `「${missing.map((n) => hintLabel(block, n)).join('」「')}」が空なので、このブロックは何もしません。` : null,
        'vp-slot',
      );
    }
  } finally {
    Blockly.Events.enable();
  }
}
