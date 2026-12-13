// 本格的なプラグインに要るもの：設定ファイル（config.yml）・リスト操作・Tab 補完・権限。

import * as Blockly from 'blockly/core';
import { generator, kotlinString, Order } from '../generator/kotlin';
import { outputCheck } from './types';

export const SETTINGS_COLOR = '#be185d';
const LIST_COLOR = '#745ba5';
const COMMAND_COLOR = '#b45309';

const LIST_CHECK = ['java.util.Collection', 'java.util.List', 'Array'];

function stmt(block: Blockly.Block, colour: string) {
  block.setColour(colour);
  block.setPreviousStatement(true);
  block.setNextStatement(true);
}

/** コマンドブロックのどの欄（実行時 DO / 補完 SUGGEST）の中にあるか。 */
export function commandSection(block: Blockly.Block): 'DO' | 'SUGGEST' | null {
  let child: Blockly.Block = block;
  let parent = block.getParent();
  while (parent) {
    if (parent.type === 'vp_command') {
      const input = parent.getInputWithBlock(child);
      return input?.name === 'SUGGEST' ? 'SUGGEST' : input?.name === 'DO' ? 'DO' : null;
    }
    // タイマーの中は別の処理なので、コマンドの欄とはみなさない
    if (['vp_run_later', 'vp_run_timer'].includes(parent.type) && parent.getInputWithBlock(child)?.type === Blockly.inputs.inputTypes.STATEMENT)
      return null;
    child = parent;
    parent = parent.getParent();
  }
  return null;
}

// ---------- 設定ファイル（config.yml） ----------

const CONFIG_KINDS: [string, string, string, string][] = [
  // [表示, 値, Kotlin, 出力の型]
  ['テキスト', 'STRING', 'config.getString(%) ?: ""', 'java.lang.String'],
  ['整数', 'INT', 'config.getInt(%)', 'java.lang.Integer'],
  ['小数', 'DOUBLE', 'config.getDouble(%)', 'java.lang.Double'],
  ['true / false', 'BOOLEAN', 'config.getBoolean(%)', 'java.lang.Boolean'],
  ['テキストのリスト', 'STRING_LIST', 'config.getStringList(%)', 'java.util.List'],
];

const kindOf = (v: string) => CONFIG_KINDS.find(([, k]) => k === v) ?? CONFIG_KINDS[0];

function defineConfig() {
  Blockly.Blocks['vp_config_get'] = {
    init(this: Blockly.Block) {
      this.setColour(SETTINGS_COLOR);
      this.appendValueInput('PATH').setCheck(['java.lang.String', 'String']).appendField('設定');
      this.appendDummyInput()
        .appendField('の値（')
        .appendField(
          new Blockly.FieldDropdown(
            CONFIG_KINDS.map(([l, v]) => [l, v]),
            (v) => {
              // 種類に合わせて出力の型を変える（読み込み時も呼ばれる）
              this.setOutput(true, outputCheck(kindOf(v)[3]));
              return v;
            },
          ),
          'KIND',
        )
        .appendField('）');
      this.setInputsInline(true);
      this.setOutput(true, outputCheck('java.lang.String'));
      this.setTooltip('config.yml から値を読む。例：設定 "disabled-worlds" の値（テキストのリスト）。初期値は上の「config.yml」ボタンで書く。');
    },
    // 出力の型は親につなぐ前に決まっている必要があるので、種類を extraState にも持つ
    saveExtraState(this: Blockly.Block) {
      return { kind: this.getFieldValue('KIND') };
    },
    loadExtraState(this: Blockly.Block, state: { kind?: string }) {
      if (state.kind) {
        this.setFieldValue(state.kind, 'KIND');
        this.setOutput(true, outputCheck(kindOf(state.kind)[3]));
      }
    },
    valueType(this: Blockly.Block): string {
      return kindOf(this.getFieldValue('KIND'))[3];
    },
  };
  generator.forBlock['vp_config_get'] = (block) => {
    const kind = kindOf(block.getFieldValue('KIND'));
    const path = generator.valueAs(block, 'PATH', 'java.lang.String');
    return [`(${kind[2].replace('%', path)})`, Order.ATOMIC];
  };

  Blockly.Blocks['vp_config_set'] = {
    init(this: Blockly.Block) {
      stmt(this, SETTINGS_COLOR);
      this.appendValueInput('PATH').setCheck(['java.lang.String', 'String']).appendField('設定');
      this.appendValueInput('VALUE').appendField('を');
      this.appendDummyInput().appendField('にする');
      this.setInputsInline(true);
      this.setTooltip('config.yml の値を変える（メモリ上）。ファイルに残すには「設定ファイルを保存する」も使う。');
    },
  };
  generator.forBlock['vp_config_set'] = (block) => {
    const path = generator.valueAs(block, 'PATH', 'java.lang.String');
    const value = generator.valueToCode(block, 'VALUE', Order.NONE) || 'null';
    return `config.set(${path}, ${value})\n`;
  };

  Blockly.Blocks['vp_config_save'] = {
    init(this: Blockly.Block) {
      stmt(this, SETTINGS_COLOR);
      this.appendDummyInput().appendField('設定ファイルを保存する');
      this.setTooltip('変えた設定を config.yml に書き込む。');
    },
  };
  generator.forBlock['vp_config_save'] = () => 'saveConfig()\n';

  Blockly.Blocks['vp_config_reload'] = {
    init(this: Blockly.Block) {
      stmt(this, SETTINGS_COLOR);
      this.appendDummyInput().appendField('設定ファイルを読み直す');
      this.setTooltip('config.yml を手で書き換えたあと、サーバーを止めずに反映させたいときに使う。');
    },
  };
  generator.forBlock['vp_config_reload'] = () => 'reloadConfig()\n';
}

// ---------- 権限（plugin.yml） ----------

export interface PermissionDecl {
  name: string;
  description: string;
  default: string;
}

function definePermission() {
  Blockly.Blocks['vp_permission'] = {
    init(this: Blockly.Block) {
      this.setColour(SETTINGS_COLOR);
      this.appendDummyInput().appendField('権限').appendField(new Blockly.FieldTextInput('myplugin.use'), 'NAME').appendField('を登録');
      this.appendDummyInput().appendField('説明').appendField(new Blockly.FieldTextInput('（権限の説明）'), 'DESC');
      this.appendDummyInput()
        .appendField('最初から持っている人')
        .appendField(
          new Blockly.FieldDropdown([
            ['OP だけ', 'op'],
            ['全員', 'true'],
            ['誰も持たない', 'false'],
            ['OP 以外の全員', 'not op'],
          ]),
          'DEFAULT',
        );
      this.setTooltip('plugin.yml に権限を登録する。LuckPerms などで付け外しでき、「権限を持っているか」で調べられる。どこに置いてもよい（つながなくてよい）。');
    },
  };
  generator.forBlock['vp_permission'] = () => '';
}

/** ワークスペースにある「権限を登録」ブロック。 */
export function collectPermissions(ws: Blockly.Workspace): PermissionDecl[] {
  const out = new Map<string, PermissionDecl>();
  for (const b of ws.getTopBlocks(true)) {
    if (b.type !== 'vp_permission' || !b.isEnabled()) continue;
    const name = String(b.getFieldValue('NAME') ?? '').trim();
    if (!name) continue;
    out.set(name, { name, description: String(b.getFieldValue('DESC') ?? ''), default: b.getFieldValue('DEFAULT') });
  }
  return [...out.values()];
}

// ---------- リスト ----------

function defineLists() {
  const listCode = (block: Blockly.Block) => generator.valueToCode(block, 'LIST', Order.AS) || 'mutableListOf<Any?>()';
  const itemCode = (block: Blockly.Block) => generator.valueToCode(block, 'ITEM', Order.NONE) || 'null';

  Blockly.Blocks['vp_list_add'] = {
    init(this: Blockly.Block) {
      stmt(this, LIST_COLOR);
      this.appendValueInput('LIST').setCheck(LIST_CHECK);
      this.appendValueInput('ITEM').appendField('に');
      this.appendDummyInput().appendField('を追加する');
      this.setInputsInline(true);
      this.setTooltip('リストの最後に追加する。');
    },
  };
  generator.forBlock['vp_list_add'] = (block) => `(${listCode(block)} as MutableList<Any?>).add(${itemCode(block)})\n`;

  Blockly.Blocks['vp_list_remove'] = {
    init(this: Blockly.Block) {
      stmt(this, LIST_COLOR);
      this.appendValueInput('LIST').setCheck(LIST_CHECK);
      this.appendValueInput('ITEM').appendField('から');
      this.appendDummyInput().appendField('を取り除く');
      this.setInputsInline(true);
      this.setTooltip('リストから同じものを 1 つ取り除く。なければ何もしない。');
    },
  };
  generator.forBlock['vp_list_remove'] = (block) => `(${listCode(block)} as MutableList<Any?>).remove(${itemCode(block)})\n`;

  Blockly.Blocks['vp_list_contains'] = {
    init(this: Blockly.Block) {
      this.setColour(LIST_COLOR);
      this.appendValueInput('LIST').setCheck(LIST_CHECK);
      this.appendValueInput('ITEM').appendField('に');
      this.appendDummyInput().appendField('が入っているか');
      this.setInputsInline(true);
      this.setOutput(true, outputCheck('java.lang.Boolean'));
      this.setTooltip('リストに入っていれば true。');
    },
  };
  generator.forBlock['vp_list_contains'] = (block) => [`(${listCode(block)} as Collection<Any?>).contains(${itemCode(block)})`, Order.POSTFIX];

  Blockly.Blocks['vp_list_get'] = {
    init(this: Blockly.Block) {
      this.setColour(LIST_COLOR);
      this.appendValueInput('LIST').setCheck(LIST_CHECK);
      this.appendValueInput('INDEX').setCheck(['java.lang.Number', 'Number']).appendField('の');
      this.appendDummyInput().appendField('番目');
      this.setInputsInline(true);
      this.setOutput(true, null);
      this.setTooltip('リストの何番目か（1 から数える）。なければ null。');
    },
  };
  generator.forBlock['vp_list_get'] = (block) => {
    const index = generator.valueAs(block, 'INDEX', 'int');
    return [`(${listCode(block)} as List<Any?>).getOrNull(${index} - 1)`, Order.POSTFIX];
  };

  Blockly.Blocks['vp_list_empty'] = {
    init(this: Blockly.Block) {
      this.setColour(LIST_COLOR);
      this.appendDummyInput().appendField('空のリスト');
      this.setOutput(true, outputCheck('java.util.List'));
      this.setTooltip('中身のないリスト。変数に入れてから「追加する」で増やす。');
    },
  };
  generator.forBlock['vp_list_empty'] = () => ['mutableListOf<Any?>()', Order.POSTFIX];
}

// ---------- コマンドの補完 ----------

function defineCommandExtras() {
  Blockly.Blocks['vp_suggest'] = {
    init(this: Blockly.Block) {
      this.setColour(COMMAND_COLOR);
      this.setPreviousStatement(true);
      this.appendValueInput('LIST').setCheck(LIST_CHECK).appendField('候補として');
      this.appendDummyInput().appendField('を出す');
      this.setInputsInline(true);
      this.setTooltip('Tab を押したときの候補を出す。入力中の文字で始まるものだけに自動で絞り込む。「Tab で出す候補」の中で使う。');
    },
    onchange(this: Blockly.Block) {
      if (this.isInFlyout) return;
      this.setWarningText(commandSection(this) === 'SUGGEST' ? null : 'コマンドの「Tab で出す候補」の中で使ってください。');
    },
  };
  generator.forBlock['vp_suggest'] = (block) => {
    const list = generator.valueToCode(block, 'LIST', Order.NONE) || 'emptyList<String>()';
    generator.helper(
      'suggestions',
      'private fun suggestions(values: Any?, args: Array<String>): Collection<String> {\n' +
        '    val typing = args.lastOrNull() ?: ""\n' +
        '    val all = (values as? Iterable<*>)?.map { it.toString() } ?: emptyList()\n' +
        '    return all.filter { it.startsWith(typing, ignoreCase = true) }\n' +
        '}',
    );
    return `return suggestions(${list}, args)\n`;
  };

  for (const [type, label, code, tip] of [
    ['vp_online_names', 'オンラインのプレイヤー名の一覧', 'server.onlinePlayers.map { it.name }', '今サーバーにいるプレイヤーの名前のリスト。'],
    ['vp_world_names', 'ワールド名の一覧', 'server.worlds.map { it.name }', '読み込まれているワールドの名前のリスト（world、world_nether など）。'],
  ] as const) {
    Blockly.Blocks[type] = {
      init(this: Blockly.Block) {
        this.setColour('#0f766e');
        this.appendDummyInput().appendField(label);
        this.setOutput(true, outputCheck('java.util.List'));
        this.setTooltip(tip);
      },
    };
    generator.forBlock[type] = () => [`(${code})`, Order.ATOMIC];
  }

  Blockly.Blocks['vp_text_list'] = {
    init(this: Blockly.Block) {
      this.setColour(LIST_COLOR);
      this.appendDummyInput()
        .appendField('リスト')
        .appendField(new Blockly.FieldTextInput('add, remove, list'), 'ITEMS');
      this.setOutput(true, outputCheck('java.util.List'));
      this.setTooltip('カンマ区切りで書いた文字のリスト。サブコマンドの候補などに。');
    },
  };
  generator.forBlock['vp_text_list'] = (block) => {
    const items = String(block.getFieldValue('ITEMS') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return [`mutableListOf<Any?>(${items.map(kotlinString).join(', ')})`, Order.POSTFIX];
  };
}

export function registerProjectBlocks() {
  defineConfig();
  definePermission();
  defineLists();
  defineCommandExtras();
}
