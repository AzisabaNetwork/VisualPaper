// 「〜のとき」ブロック（イベント・コマンド・有効化/無効化）と、その中で使う値・文。

import * as Blockly from 'blockly/core';
import { api } from '../api/current';
import { qualified } from '../api/kotlinTypes';
import { simpleName } from '../api/registry';
import { javaGen, javaString, JOrder } from '../generator/java';
import { generator, kotlinString, Order } from '../generator/kotlin';
import { jaEvent } from '../i18n';
import { M } from '../i18n/messages';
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
  const S = M.structure;
  Blockly.Blocks['vp_event'] = {
    init(this: Blockly.Block) {
      hat(this);
      // イベント名はもともと「〜とき」で終わるので、後ろに「が起きたとき」は付けない
      this.appendDummyInput()
        .appendField(S.event)
        .appendField(
          new ApiField({
            title: S.pickEvent,
            placeholder: S.pickEventPlaceholder,
            items: () => eventItems(),
            label: (v) => jaEvent(v)?.name ?? eventLabel(v),
          }),
          'EVENT',
        );
      this.appendDummyInput()
        .appendField(S.priority)
        .appendField(
          new Blockly.FieldDropdown(
            (['NORMAL', 'HIGH', 'HIGHEST', 'LOW', 'LOWEST', 'MONITOR'] as const).map((p) => [S.priorities[p], p]),
          ),
          'PRIORITY',
        )
        .appendField(S.ignoreCancelled)
        .appendField(new CheckField('FALSE'), 'IGNORE_CANCELLED');
      this.appendStatementInput('DO');
      this.setTooltip(() => {
        const ev = this.getFieldValue('EVENT');
        if (!ev) return S.pickEventFirst;
        const c = api().get(ev);
        const ja = jaEvent(ev);
        return `${ja?.name ?? simpleName(ev)}\n${ja?.desc ?? c?.doc ?? ''}\n${c?.cancel ? S.canCancel : S.cannotCancel}`;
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
        .appendField(S.commandPre)
        .appendField(new Blockly.FieldTextInput('hello', (v) => v.toLowerCase().replace(/[^a-z0-9_-]/g, '') || null), 'NAME')
        .appendField(S.commandPost);
      this.appendDummyInput().appendField(S.description).appendField(new Blockly.FieldTextInput(S.commandDescDefault), 'DESC');
      this.appendDummyInput()
        .appendField(S.permission)
        .appendField(new Blockly.FieldTextInput(''), 'PERMISSION')
        .appendField(S.permissionNote);
      this.appendStatementInput('DO');
      this.appendStatementInput('SUGGEST').appendField(S.suggestInput);
      this.setTooltip(S.commandTip);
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
    ['vp_on_enable', S.onEnable, 'enable', S.onEnableTip],
    ['vp_on_disable', S.onDisable, 'disable', S.onDisableTip],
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
      this.appendDummyInput().appendField(S.eventThis);
      this.setOutput(true, null);
      this.setTooltip(S.eventThisTip);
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
      this.setWarningText(ctx ? null : S.useInEvent);
    },
  };
  generator.forBlock['vp_event_this'] = () => ['event', Order.ATOMIC];
  javaGen.forBlock['vp_event_this'] = () => ['event', JOrder.ATOMIC];

  Blockly.Blocks['vp_cancel_event'] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.context);
      this.appendDummyInput()
        .appendField(S.cancelPre)
        .appendField(new Blockly.FieldDropdown([[S.cancelTrue, 'TRUE'], [S.cancelFalse, 'FALSE']]), 'VALUE');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setTooltip(S.cancelTip);
    },
    onchange(this: Blockly.Block) {
      if (this.isInFlyout) return;
      const ctx = nearestContext(this, ['vp_event']);
      const ev = ctx?.getFieldValue('EVENT');
      if (!ctx) this.setWarningText(S.useInEvent);
      else if (ev && !api().get(ev)?.cancel) this.setWarningText(S.notCancellable);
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
      this.appendDummyInput().appendField(S.sender);
      this.setOutput(true, outputCheck('org.bukkit.command.CommandSender'));
      this.setTooltip(S.senderTip);
    },
  };
  generator.forBlock['vp_cmd_sender'] = () => ['source.sender', Order.POSTFIX];
  javaGen.forBlock['vp_cmd_sender'] = () => ['source.getSender()', JOrder.POSTFIX];

  Blockly.Blocks['vp_cmd_arg'] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.context);
      this.appendDummyInput()
        .appendField(S.argPre)
        .appendField(new Blockly.FieldNumber(1, 1, 99, 1), 'INDEX')
        .appendField(S.argPost);
      this.setOutput(true, outputCheck('java.lang.String'));
      this.setTooltip(S.argTip);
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
      this.appendDummyInput().appendField(S.argCount);
      this.setOutput(true, outputCheck('java.lang.Integer'));
    },
  };
  generator.forBlock['vp_cmd_arg_count'] = () => ['args.size', Order.POSTFIX];
  javaGen.forBlock['vp_cmd_arg_count'] = () => ['args.length', JOrder.POSTFIX];

  // ---- 共通 ----

  Blockly.Blocks['vp_return'] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.context);
      this.appendDummyInput().appendField(S.stop);
      this.setPreviousStatement(true);
      this.setTooltip(S.stopTip);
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
      return `throw IllegalStateException(${kotlinString(M.gen.noReturnValue)})\n`;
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
