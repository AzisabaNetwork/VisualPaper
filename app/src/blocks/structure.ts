// 「〜のとき」ブロック（イベント・コマンド・有効化/無効化）と、その中で使う値・文。

import * as Blockly from 'blockly/core';
import { api } from '../api/current';
import { qualified } from '../api/kotlinTypes';
import { simpleName } from '../api/registry';
import { javaGen, javaString, JOrder } from '../generator/java';
import { generator, kotlinString, Order } from '../generator/kotlin';
import { jaEvent } from '../i18n';
import { ApiField } from './apiField';
import { CheckField } from './checkField';
import { eventItems, eventLabel } from './describe';
import { outputCheck } from './types';
import { commandSection } from './projectBlocks';

export const COLOR = {
  hat: '#c2410c',
  context: '#b45309',
  api: '#2563eb',
  paper: '#0f766e',
  schedule: '#7c3aed',
  code: '#475569',
};

const CONTEXT_TYPES = ['vp_event', 'vp_command', 'vp_on_enable', 'vp_on_disable', 'vp_run_later', 'vp_run_timer', 'vp_function'];

/** 一番近い「文脈」ブロック（イベント・コマンド・タイマーなど）。 */
export function nearestContext(block: Blockly.Block, types = CONTEXT_TYPES): Blockly.Block | null {
  let b: Blockly.Block | null = block.getSurroundParent();
  // 値ブロックはまず親の文ブロックへ
  if (!b && block.outputConnection) b = block.getParent();
  while (b) {
    if (types.includes(b.type)) return b;
    b = b.getSurroundParent();
  }
  return null;
}

function hat(block: Blockly.Block) {
  block.setColour(COLOR.hat);
  block.setDeletable(true);
  (block as Blockly.BlockSvg).hat = 'cap';
}

export function registerStructureBlocks() {
  Blockly.Blocks['vp_event'] = {
    init(this: Blockly.Block) {
      hat(this);
      // イベント名はもともと「〜とき」で終わるので、後ろに「が起きたとき」は付けない
      this.appendDummyInput()
        .appendField('イベント')
        .appendField(
          new ApiField({
            title: 'イベントを選ぶ',
            placeholder: 'いつ動くか選ぶ',
            items: () => eventItems(),
            label: (v) => jaEvent(v)?.name ?? eventLabel(v),
          }),
          'EVENT',
        );
      this.appendDummyInput()
        .appendField('優先度')
        .appendField(
          new Blockly.FieldDropdown([
            ['普通', 'NORMAL'], ['高い', 'HIGH'], ['最高', 'HIGHEST'], ['低い', 'LOW'], ['最低', 'LOWEST'], ['監視のみ', 'MONITOR'],
          ]),
          'PRIORITY',
        )
        .appendField('すでにキャンセルされていたら動かない')
        .appendField(new CheckField('FALSE'), 'IGNORE_CANCELLED');
      this.appendStatementInput('DO');
      this.setTooltip(() => {
        const ev = this.getFieldValue('EVENT');
        if (!ev) return 'イベントを選んでください。';
        const c = api().get(ev);
        const ja = jaEvent(ev);
        return `${ja?.name ?? simpleName(ev)}\n${ja?.desc ?? c?.doc ?? ''}\n${c?.cancel ? '（キャンセルできる）' : '（キャンセルできない）'}`;
      });
    },
  };
  generator.forBlock['vp_event'] = (block, gen) => {
    const ev = block.getFieldValue('EVENT');
    if (!ev) return '';
    const g = gen as typeof generator;
    const fn = g.unique(`on${simpleName(ev)}`);
    const body = g.body(block, 'DO');
    g.sections.handlers.push(
      `@EventHandler(priority = EventPriority.${block.getFieldValue('PRIORITY')}, ignoreCancelled = ${block.getFieldValue('IGNORE_CANCELLED') === 'TRUE'})\n` +
        `fun ${fn}(event: ${qualified(ev)}) {\n${body}}`,
    );
    return '';
  };
  javaGen.forBlock['vp_event'] = (block, gen) => {
    const ev = block.getFieldValue('EVENT');
    if (!ev) return '';
    const g = gen as typeof javaGen;
    const fn = g.unique(`on${simpleName(ev)}`);
    const body = g.body(block, 'DO');
    g.sections.handlers.push(
      `@EventHandler(priority = EventPriority.${block.getFieldValue('PRIORITY')}, ignoreCancelled = ${block.getFieldValue('IGNORE_CANCELLED') === 'TRUE'})\n` +
        `public void ${fn}(${ev} event) {\n${body}}`,
    );
    return '';
  };

  Blockly.Blocks['vp_command'] = {
    init(this: Blockly.Block) {
      hat(this);
      this.appendDummyInput()
        .appendField('コマンド /')
        .appendField(new Blockly.FieldTextInput('hello', (v) => v.toLowerCase().replace(/[^a-z0-9_-]/g, '') || null), 'NAME')
        .appendField('が実行されたとき');
      this.appendDummyInput().appendField('説明').appendField(new Blockly.FieldTextInput('（コマンドの説明）'), 'DESC');
      this.appendDummyInput()
        .appendField('使える権限')
        .appendField(new Blockly.FieldTextInput(''), 'PERMISSION')
        .appendField('（空なら誰でも）');
      this.appendStatementInput('DO');
      this.appendStatementInput('SUGGEST').appendField('Tab で出す候補');
      this.setTooltip(
        'プレイヤーやコンソールがこのコマンドを実行したときに動く。中では「コマンドの実行者」「コマンドの引数」が使える。\n' +
          '「Tab で出す候補」に「候補として … を出す」を入れると、入力中に Tab で候補が出る。',
      );
    },
  };
  generator.forBlock['vp_command'] = (block, gen) => {
    const g = gen as typeof generator;
    const T = 'io.papermc.paper.command.brigadier';
    const body = g.body(block, 'DO');
    const suggest = g.body(block, 'SUGGEST');
    const perm = String(block.getFieldValue('PERMISSION') ?? '').trim();
    const I = g.INDENT;
    let code =
      `registerCommand(${kotlinString(block.getFieldValue('NAME'))}, ${kotlinString(block.getFieldValue('DESC'))}, object : ${T}.BasicCommand {\n` +
      `${I}override fun execute(source: ${T}.CommandSourceStack, args: Array<String>) {\n${g.prefixLines(body, I)}${I}}\n`;
    if (suggest.trim())
      code +=
        `\n${I}override fun suggest(source: ${T}.CommandSourceStack, args: Array<String>): Collection<String> {\n` +
        `${g.prefixLines(suggest, I)}${I}${I}return emptyList()\n${I}}\n`;
    if (perm) code += `\n${I}override fun permission(): String = ${kotlinString(perm)}\n`;
    g.sections.enable.push(code + '})');
    return '';
  };
  javaGen.forBlock['vp_command'] = (block, gen) => {
    const g = gen as typeof javaGen;
    const T = 'io.papermc.paper.command.brigadier';
    const body = g.body(block, 'DO');
    const suggest = g.body(block, 'SUGGEST');
    const perm = String(block.getFieldValue('PERMISSION') ?? '').trim();
    const I = g.INDENT;
    let code =
      `registerCommand(${javaString(block.getFieldValue('NAME'))}, ${javaString(block.getFieldValue('DESC'))}, new ${T}.BasicCommand() {\n` +
      `${I}@Override\n${I}public void execute(${T}.CommandSourceStack source, String[] args) {\n${g.prefixLines(body, I)}${I}}\n`;
    if (suggest.trim())
      code +=
        `\n${I}@Override\n${I}public java.util.Collection<String> suggest(${T}.CommandSourceStack source, String[] args) {\n` +
        `${g.prefixLines(suggest, I)}${I}${I}return java.util.Collections.emptyList();\n${I}}\n`;
    if (perm) code += `\n${I}@Override\n${I}public String permission() {\n${I}${I}return ${javaString(perm)};\n${I}}\n`;
    g.sections.enable.push(code + '});');
    return '';
  };

  for (const [type, label, section, tip] of [
    ['vp_on_enable', 'プラグインが有効になったとき', 'enable', 'サーバー起動時やリロード時、プラグインが読み込まれた直後に 1 回動く。'],
    ['vp_on_disable', 'プラグインが無効になるとき', 'disable', 'サーバー停止時など、プラグインが止まる直前に 1 回動く。'],
  ] as const) {
    Blockly.Blocks[type] = {
      init(this: Blockly.Block) {
        hat(this);
        this.appendDummyInput().appendField(label);
        this.appendStatementInput('DO');
        this.setTooltip(tip);
      },
    };
    generator.forBlock[type] = (block, gen) => {
      const g = gen as typeof generator;
      g.sections[section].push(g.dedent(g.body(block, 'DO')));
      return '';
    };
    javaGen.forBlock[type] = (block, gen) => {
      const g = gen as typeof javaGen;
      g.sections[section].push(g.dedent(g.body(block, 'DO')));
      return '';
    };
  }

  // ---- イベントの中で使うもの ----

  Blockly.Blocks['vp_event_this'] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.context);
      this.appendDummyInput().appendField('このイベント');
      this.setOutput(true, null);
      this.setTooltip('いま起きているイベント。「〜の … を呼ぶ」ブロックにつなぐと、イベントの情報（プレイヤー・ブロックなど）を取り出せる。');
    },
    valueType(this: Blockly.Block): string {
      return nearestContext(this, ['vp_event'])?.getFieldValue('EVENT') || 'org.bukkit.event.Event';
    },
    onchange(this: Blockly.Block) {
      if (this.isInFlyout) return;
      const ctx = nearestContext(this, ['vp_event']);
      const ev = ctx?.getFieldValue('EVENT') || undefined;
      const check = outputCheck(ev ?? 'org.bukkit.event.Event');
      const cur = this.outputConnection?.getCheck();
      if (JSON.stringify(cur) !== JSON.stringify(check)) this.setOutput(true, check);
      this.setWarningText(ctx ? null : '「イベント」ブロックの中で使ってください。');
    },
  };
  generator.forBlock['vp_event_this'] = () => ['event', Order.ATOMIC];
  javaGen.forBlock['vp_event_this'] = () => ['event', JOrder.ATOMIC];

  Blockly.Blocks['vp_cancel_event'] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.context);
      this.appendDummyInput()
        .appendField('イベントを')
        .appendField(new Blockly.FieldDropdown([['キャンセルする', 'TRUE'], ['キャンセルしない', 'FALSE']]), 'VALUE');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setTooltip('キャンセルすると、その出来事自体が起きなかったことになる（例：ブロックが壊れない、チャットが送られない）。');
    },
    onchange(this: Blockly.Block) {
      if (this.isInFlyout) return;
      const ctx = nearestContext(this, ['vp_event']);
      const ev = ctx?.getFieldValue('EVENT');
      if (!ctx) this.setWarningText('「イベント」ブロックの中で使ってください。');
      else if (ev && !api().get(ev)?.cancel) this.setWarningText('このイベントはキャンセルできません。');
      else this.setWarningText(null);
    },
  };
  generator.forBlock['vp_cancel_event'] = (block) => `event.isCancelled = ${block.getFieldValue('VALUE') === 'TRUE'}\n`;
  javaGen.forBlock['vp_cancel_event'] = (block) =>
    `((org.bukkit.event.Cancellable) (Object) event).setCancelled(${block.getFieldValue('VALUE') === 'TRUE'});\n`;

  // ---- コマンドの中で使うもの ----

  Blockly.Blocks['vp_cmd_sender'] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.context);
      this.appendDummyInput().appendField('コマンドの実行者');
      this.setOutput(true, outputCheck('org.bukkit.command.CommandSender'));
      this.setTooltip('コマンドを実行した人（プレイヤーかコンソール）。プレイヤーとして使うには「〜として扱う」でプレイヤーにする。');
    },
  };
  generator.forBlock['vp_cmd_sender'] = () => ['source.sender', Order.POSTFIX];
  javaGen.forBlock['vp_cmd_sender'] = () => ['source.getSender()', JOrder.POSTFIX];

  Blockly.Blocks['vp_cmd_arg'] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.context);
      this.appendDummyInput()
        .appendField('コマンドの引数')
        .appendField(new Blockly.FieldNumber(1, 1, 99, 1), 'INDEX')
        .appendField('番目');
      this.setOutput(true, outputCheck('java.lang.String'));
      this.setTooltip('例：/give steve 3 なら 1 番目が "steve"、2 番目が "3"。無ければ null。');
    },
  };
  generator.forBlock['vp_cmd_arg'] = (block) => [`args.getOrNull(${Number(block.getFieldValue('INDEX')) - 1})`, Order.POSTFIX];
  javaGen.forBlock['vp_cmd_arg'] = (block) => {
    const i = Number(block.getFieldValue('INDEX')) - 1;
    return [`(args.length > ${i} ? args[${i}] : null)`, JOrder.ATOMIC];
  };

  Blockly.Blocks['vp_cmd_arg_count'] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.context);
      this.appendDummyInput().appendField('コマンドの引数の数');
      this.setOutput(true, outputCheck('java.lang.Integer'));
    },
  };
  generator.forBlock['vp_cmd_arg_count'] = () => ['args.size', Order.POSTFIX];
  javaGen.forBlock['vp_cmd_arg_count'] = () => ['args.length', JOrder.POSTFIX];

  // ---- 共通 ----

  Blockly.Blocks['vp_return'] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.context);
      this.appendDummyInput().appendField('ここで処理をやめる');
      this.setPreviousStatement(true);
      this.setTooltip('このブロックより後の処理を行わずに終わる。');
    },
  };
  generator.forBlock['vp_return'] = (block) => {
    const ctx = nearestContext(block);
    if (ctx?.type === 'vp_command') return commandSection(block) === 'SUGGEST' ? 'return emptyList()\n' : 'return\n';
    if (ctx?.type === 'vp_function') {
      // 値を返す処理を途中でやめるときは、返す値がないので null（なんでも）か例外
      const ret = (ctx as Blockly.Block & { state?: { ret: string | null } }).state?.ret;
      if (!ret) return 'return\n';
      if (ret === 'java.lang.Object') return 'return null\n';
      return 'throw IllegalStateException("処理が値を返さずに終わりました")\n';
    }
    const label: Record<string, string> = {
      vp_run_later: '@Runnable',
      vp_run_timer: '@Consumer',
    };
    return `return${ctx ? label[ctx.type] ?? '' : ''}\n`;
  };
  // Java ではラムダの中でも return だけでよい
  javaGen.forBlock['vp_return'] = (block) => {
    const ctx = nearestContext(block);
    if (ctx?.type === 'vp_command' && commandSection(block) === 'SUGGEST') return 'return java.util.Collections.emptyList();\n';
    // 値を返す処理の途中でやめるときは null を返す
    if (ctx?.type === 'vp_function' && (ctx as Blockly.Block & { state?: { ret: string | null } }).state?.ret) return 'return null;\n';
    return 'return;\n';
  };
}
