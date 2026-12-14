// 本格的なプラグインに要るもの：設定ファイル（config.yml）・リスト操作・Tab 補完・権限。

import * as Blockly from 'blockly/core';
import { javaGen, javaString, JOrder } from '../generator/java';
import { generator, kotlinString, Order } from '../generator/kotlin';
import { outputCheck } from './types';
import { M } from '../i18n/messages';

const B = M.projectBlocks;
const C = M.common;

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

const CONFIG_KINDS: [string, string, string, string, string][] = [
  // [表示, 値, Kotlin, 出力の型, Java]
  [C.text, 'STRING', 'config.getString(%) ?: ""', 'java.lang.String', 'getConfig().getString(%, "")'],
  [C.integer, 'INT', 'config.getInt(%)', 'java.lang.Integer', 'getConfig().getInt(%)'],
  [C.decimal, 'DOUBLE', 'config.getDouble(%)', 'java.lang.Double', 'getConfig().getDouble(%)'],
  [C.bool, 'BOOLEAN', 'config.getBoolean(%)', 'java.lang.Boolean', 'getConfig().getBoolean(%)'],
  [C.textList, 'STRING_LIST', 'config.getStringList(%)', 'java.util.List', 'getConfig().getStringList(%)'],
];

const kindOf = (v: string) => CONFIG_KINDS.find(([, k]) => k === v) ?? CONFIG_KINDS[0];

function defineConfig() {
  Blockly.Blocks['vp_config_get'] = {
    init(this: Blockly.Block) {
      this.setColour(SETTINGS_COLOR);
      this.appendValueInput('PATH').setCheck(['java.lang.String', 'String']).appendField(B.configPre);
      this.appendDummyInput()
        .appendField(B.configKindPre)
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
        .appendField(B.configKindPost);
      this.setInputsInline(true);
      this.setOutput(true, outputCheck('java.lang.String'));
      this.setTooltip(B.configGetTip);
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
  javaGen.forBlock['vp_config_get'] = (block) => {
    const kind = kindOf(block.getFieldValue('KIND'));
    return [kind[4].replace('%', javaGen.valueAs(block, 'PATH', 'java.lang.String')), JOrder.POSTFIX];
  };

  Blockly.Blocks['vp_config_set'] = {
    init(this: Blockly.Block) {
      stmt(this, SETTINGS_COLOR);
      this.appendValueInput('PATH').setCheck(['java.lang.String', 'String']).appendField(B.configSetPre);
      this.appendValueInput('VALUE').appendField(B.configSetMid);
      this.appendDummyInput().appendField(B.configSetPost);
      this.setInputsInline(true);
      this.setTooltip(B.configSetTip);
    },
  };
  generator.forBlock['vp_config_set'] = (block) => {
    const path = generator.valueAs(block, 'PATH', 'java.lang.String');
    const value = generator.valueToCode(block, 'VALUE', Order.NONE) || 'null';
    return `config.set(${path}, ${value})\n`;
  };
  javaGen.forBlock['vp_config_set'] = (block) => {
    const path = javaGen.valueAs(block, 'PATH', 'java.lang.String');
    const value = javaGen.valueToCode(block, 'VALUE', JOrder.NONE) || 'null';
    return `getConfig().set(${path}, ${value});\n`;
  };

  Blockly.Blocks['vp_config_save'] = {
    init(this: Blockly.Block) {
      stmt(this, SETTINGS_COLOR);
      this.appendDummyInput().appendField(B.configSave);
      this.setTooltip(B.configSaveTip);
    },
  };
  generator.forBlock['vp_config_save'] = () => 'saveConfig()\n';
  javaGen.forBlock['vp_config_save'] = () => 'saveConfig();\n';

  Blockly.Blocks['vp_config_reload'] = {
    init(this: Blockly.Block) {
      stmt(this, SETTINGS_COLOR);
      this.appendDummyInput().appendField(B.configReload);
      this.setTooltip(B.configReloadTip);
    },
  };
  generator.forBlock['vp_config_reload'] = () => 'reloadConfig()\n';
  javaGen.forBlock['vp_config_reload'] = () => 'reloadConfig();\n';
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
      this.appendDummyInput().appendField(B.permPre).appendField(new Blockly.FieldTextInput('myplugin.use'), 'NAME').appendField(B.permPost);
      this.appendDummyInput().appendField(M.structure.description).appendField(new Blockly.FieldTextInput(B.permDescDefault), 'DESC');
      this.appendDummyInput()
        .appendField(B.permDefault)
        .appendField(
          new Blockly.FieldDropdown([
            [B.permOp, 'op'],
            [B.permAll, 'true'],
            [B.permNone, 'false'],
            [B.permNotOp, 'not op'],
          ]),
          'DEFAULT',
        );
      this.setTooltip(B.permTip);
    },
  };
  generator.forBlock['vp_permission'] = () => '';
  javaGen.forBlock['vp_permission'] = () => '';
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
  // Java：変数は Object なので、一度 Object を通してからリストとして扱う
  const jList = (block: Blockly.Block, type = 'java.util.List') =>
    `((${type}<Object>) (Object) ${javaGen.valueToCode(block, 'LIST', JOrder.PREFIX) || 'new java.util.ArrayList<Object>()'})`;
  const jItem = (block: Blockly.Block) => javaGen.valueToCode(block, 'ITEM', JOrder.NONE) || 'null';
  javaGen.forBlock['vp_list_add'] = (block) => `${jList(block)}.add(${jItem(block)});\n`;
  javaGen.forBlock['vp_list_remove'] = (block) => `${jList(block)}.remove((Object) ${jItem(block)});\n`;
  javaGen.forBlock['vp_list_contains'] = (block) => [`${jList(block, 'java.util.Collection')}.contains(${jItem(block)})`, JOrder.POSTFIX];
  javaGen.forBlock['vp_list_get'] = (block) => {
    javaGen.helper(
      'listGet',
      M.gen.listGet + '\n' +
        'private static Object listGet(Object list, int index) {\n' +
        '    java.util.List<?> l = (java.util.List<?>) list;\n' +
        '    return index >= 1 && index <= l.size() ? l.get(index - 1) : null;\n' +
        '}',
    );
    const list = javaGen.valueToCode(block, 'LIST', JOrder.NONE) || 'null';
    return [`listGet(${list}, ${javaGen.valueAs(block, 'INDEX', 'int')})`, JOrder.POSTFIX];
  };
  javaGen.forBlock['vp_list_empty'] = () => ['new java.util.ArrayList<Object>()', JOrder.POSTFIX];

  Blockly.Blocks['vp_list_add'] = {
    init(this: Blockly.Block) {
      stmt(this, LIST_COLOR);
      this.appendValueInput('LIST').setCheck(LIST_CHECK).appendField(B.listPre);
      this.appendValueInput('ITEM').appendField(B.addMid);
      this.appendDummyInput().appendField(B.addPost);
      this.setInputsInline(true);
      this.setTooltip(B.addTip);
    },
  };
  generator.forBlock['vp_list_add'] = (block) => `(${listCode(block)} as MutableList<Any?>).add(${itemCode(block)})\n`;

  Blockly.Blocks['vp_list_remove'] = {
    init(this: Blockly.Block) {
      stmt(this, LIST_COLOR);
      this.appendValueInput('LIST').setCheck(LIST_CHECK).appendField(B.listPre);
      this.appendValueInput('ITEM').appendField(B.removeMid);
      this.appendDummyInput().appendField(B.removePost);
      this.setInputsInline(true);
      this.setTooltip(B.removeTip);
    },
  };
  generator.forBlock['vp_list_remove'] = (block) => `(${listCode(block)} as MutableList<Any?>).remove(${itemCode(block)})\n`;

  Blockly.Blocks['vp_list_contains'] = {
    init(this: Blockly.Block) {
      this.setColour(LIST_COLOR);
      this.appendValueInput('LIST').setCheck(LIST_CHECK).appendField(B.listPre);
      this.appendValueInput('ITEM').appendField(B.containsMid);
      this.appendDummyInput().appendField(B.containsPost);
      this.setInputsInline(true);
      this.setOutput(true, outputCheck('java.lang.Boolean'));
      this.setTooltip(B.containsTip);
    },
  };
  generator.forBlock['vp_list_contains'] = (block) => [`(${listCode(block)} as Collection<Any?>).contains(${itemCode(block)})`, Order.POSTFIX];

  Blockly.Blocks['vp_list_get'] = {
    init(this: Blockly.Block) {
      this.setColour(LIST_COLOR);
      this.appendValueInput('LIST').setCheck(LIST_CHECK).appendField(B.listPre);
      this.appendValueInput('INDEX').setCheck(['java.lang.Number', 'Number']).appendField(B.getMid);
      this.appendDummyInput().appendField(B.getPost);
      this.setInputsInline(true);
      this.setOutput(true, null);
      this.setTooltip(B.getTip);
    },
  };
  generator.forBlock['vp_list_get'] = (block) => {
    const index = generator.valueAs(block, 'INDEX', 'int');
    return [`(${listCode(block)} as List<Any?>).getOrNull(${index} - 1)`, Order.POSTFIX];
  };

  Blockly.Blocks['vp_list_empty'] = {
    init(this: Blockly.Block) {
      this.setColour(LIST_COLOR);
      this.appendDummyInput().appendField(B.emptyList);
      this.setOutput(true, outputCheck('java.util.List'));
      this.setTooltip(B.emptyListTip);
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
      this.appendValueInput('LIST').setCheck(LIST_CHECK).appendField(B.suggestPre);
      this.appendDummyInput().appendField(B.suggestPost);
      this.setInputsInline(true);
      this.setTooltip(B.suggestTip);
    },
    onchange(this: Blockly.Block) {
      if (this.isInFlyout) return;
      this.setWarningText(commandSection(this) === 'SUGGEST' ? null : B.suggestOutside);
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
  javaGen.forBlock['vp_suggest'] = (block) => {
    const list = javaGen.valueToCode(block, 'LIST', JOrder.NONE) || 'null';
    javaGen.helper(
      'suggestions',
      M.gen.suggestions + '\n' +
        'private static java.util.Collection<String> suggestions(Object values, String[] args) {\n' +
        '    String typing = args.length > 0 ? args[args.length - 1] : "";\n' +
        '    java.util.List<String> out = new java.util.ArrayList<>();\n' +
        '    if (values instanceof Iterable<?> it)\n' +
        '        for (Object v : it)\n' +
        '            if (String.valueOf(v).regionMatches(true, 0, typing, 0, typing.length())) out.add(String.valueOf(v));\n' +
        '    return out;\n' +
        '}',
    );
    return `return suggestions(${list}, args);\n`;
  };

  for (const [type, label, code, tip, jCode] of [
    [
      'vp_online_names',
      B.onlineNames,
      'server.onlinePlayers.map { it.name }',
      B.onlineNamesTip,
      'getServer().getOnlinePlayers().stream().map(org.bukkit.entity.Player::getName)',
    ],
    [
      'vp_world_names',
      B.worldNames,
      'server.worlds.map { it.name }',
      B.worldNamesTip,
      'getServer().getWorlds().stream().map(org.bukkit.World::getName)',
    ],
  ] as const) {
    javaGen.forBlock[type] = () => [`${jCode}.collect(java.util.stream.Collectors.toCollection(java.util.ArrayList::new))`, JOrder.POSTFIX];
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
        .appendField(B.textList)
        .appendField(new Blockly.FieldTextInput('add, remove, list'), 'ITEMS');
      this.setOutput(true, outputCheck('java.util.List'));
      this.setTooltip(B.textListTip);
    },
  };
  generator.forBlock['vp_text_list'] = (block) => {
    const items = String(block.getFieldValue('ITEMS') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return [`mutableListOf<Any?>(${items.map(kotlinString).join(', ')})`, Order.POSTFIX];
  };
  javaGen.forBlock['vp_text_list'] = (block) => {
    const items = String(block.getFieldValue('ITEMS') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return [`new java.util.ArrayList<Object>(java.util.List.of(${items.map(javaString).join(', ')}))`, JOrder.POSTFIX];
  };
}

export function registerProjectBlocks() {
  defineConfig();
  definePermission();
  defineLists();
  defineCommandExtras();
}
