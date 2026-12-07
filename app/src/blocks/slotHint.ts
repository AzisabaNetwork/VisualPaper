// 空いている値の入れ口に「▼ 宛先を選ぶ」のような案内を出し、クリックすると
// その入れ口に入れられるブロックの候補を出して、選んだものをつなぐ。

import * as Blockly from 'blockly/core';
import { api } from '../api/current';
import { MethodRef, simpleName } from '../api/registry';
import { jaMethod } from '../i18n';
import { openPicker, PickerItem } from '../ui/picker';
import { classLabel, methodLabel, signature } from './describe';
import { nearestContext } from './structure';
import { outputCheck } from './types';

/** 入れ口ごとの案内の名前。ここにない入れ口は「値を選ぶ」。 */
const HINTS: Record<string, Record<string, string>> = {
  vp_send_message: { TARGET: '宛先', MESSAGE: 'メッセージ' },
  vp_broadcast: { MESSAGE: 'メッセージ' },
  vp_minimessage: { TEXT: 'テキスト' },
  vp_log: { TEXT: 'テキスト' },
  vp_run_later: { SECONDS: '秒数' },
  vp_run_timer: { PERIOD: '間隔', DELAY: '待ち時間' },
  vp_call: { TARGET: '対象' },
  vp_call_stmt: { TARGET: '対象' },
  vp_as: { VALUE: '値' },
  vp_is: { VALUE: '値' },
};

const FROM_ALIAS: Record<string, string> = {
  String: 'java.lang.String',
  Number: 'java.lang.Number',
  Boolean: 'java.lang.Boolean',
  Array: 'java.util.List',
};

/** 案内の欄。クリックで候補を出す。保存はされない。 */
class SlotHintField extends Blockly.Field<string> {
  override EDITABLE = true;
  override SERIALIZABLE = false;
  CURSOR = 'pointer';

  constructor(readonly inputName: string, label: string) {
    super(`▼ ${label}を選ぶ`);
  }

  override initView() {
    super.initView();
    this.fieldGroup_?.classList.add('vp-slot-hint');
  }

  protected override showEditor_(): void {
    const block = this.getSourceBlock();
    if (block) void suggest(block, this.inputName);
  }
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

  // 変数
  for (const v of block.workspace.getVariableMap().getAllVariables())
    out.push({ id: `var:${v.getId()}`, title: `変数「${v.getName()}」`, subtitle: '変数', state: { type: 'variables_get', fields: { VAR: { id: v.getId() } } } });

  // 文字・数・真偽の欄は「その場で書く」を先頭に、それ以外は文脈の値を先に
  return basic || !check ? [...literals, ...out] : [...out, ...literals];
}

async function suggest(block: Blockly.Block, inputName: string) {
  const conn = block.getInput(inputName)?.connection;
  if (!conn || conn.targetBlock()) return;
  const items = suggestions(block, conn.getCheck());
  const id = await openPicker({
    title: `${hintLabel(block, inputName)}に入れるものを選ぶ`,
    items,
    emptyText: 'ここに入れられる候補が見つかりません。左のツールボックスから探してください。',
  });
  const picked = items.find((it) => it.id === id);
  if (!picked || block.isDisposed() || conn.targetBlock()) return;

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

function hintLabel(block: Blockly.Block, inputName: string): string {
  return HINTS[block.type]?.[inputName] ?? '値';
}

// ---------- 案内の表示・非表示 ----------

function hintOf(input: Blockly.Input): SlotHintField | undefined {
  return input.fieldRow.find((f): f is SlotHintField => f instanceof SlotHintField);
}

/** 自前ブロックの値の入れ口すべてに案内を付け、空いているときだけ見せる。 */
export function syncSlotHints(workspace: Blockly.WorkspaceSvg) {
  for (const block of workspace.getAllBlocks(false)) {
    if (!block.type.startsWith('vp_') || block.isInFlyout || block.isShadow()) continue;
    let changed = false;
    for (const input of block.inputList) {
      if (input.type !== Blockly.inputs.inputTypes.VALUE || !input.connection) continue;
      let hint = hintOf(input);
      if (!hint) {
        hint = new SlotHintField(input.name, hintLabel(block, input.name));
        input.appendField(hint);
        changed = true;
      }
      const show = !input.connection.targetBlock();
      if (hint.isVisible() !== show) {
        hint.setVisible(show);
        changed = true;
      }
    }
    if (changed && block.rendered) (block as Blockly.BlockSvg).queueRender();
  }
}
