// よく使う処理の便利ブロック（メッセージ・サーバー・タイマー・Kotlin / Java コード直書き）。

import * as Blockly from 'blockly/core';
import { javaConvert, javaGen, JOrder } from '../generator/java';
import { convert, generator, Order } from '../generator/kotlin';
import { Lang, lang, LANGS } from '../generator/lang';
import { COLOR, nearestContext } from './structure';
import { outputCheck, typeOfInput } from './types';
import { api } from '../api/current';
import { M } from '../i18n/messages';

const P = M.paper;

const COMPONENT = 'net.kyori.adventure.text.Component';
const AUDIENCE = 'net.kyori.adventure.audience.Audience';

/** 値をメッセージ（Component）にする。文字列なら MiniMessage として解釈する。 */
function componentCode(block: Blockly.Block, name: string): string {
  const t = typeOfInput(block, name);
  const code = generator.valueToCode(block, name, Order.NONE) || '""';
  if (t && api().isAssignable(t, COMPONENT)) return code;
  generator.helper(
    'toComponent',
    `private fun toComponent(value: Any?): ${COMPONENT} =\n` +
      `    if (value is ${COMPONENT}) value\n` +
      `    else net.kyori.adventure.text.minimessage.MiniMessage.miniMessage().deserialize(value.toString())`,
  );
  return `toComponent(${code})`;
}

function javaComponentCode(block: Blockly.Block, name: string): string {
  const t = typeOfInput(block, name);
  const code = javaGen.valueToCode(block, name, JOrder.NONE) || '""';
  if (t && api().isAssignable(t, COMPONENT)) return code;
  javaGen.helper(
    'toComponent',
    `private static ${COMPONENT} toComponent(Object value) {\n` +
      `    if (value instanceof ${COMPONENT} component) return component;\n` +
      '    return net.kyori.adventure.text.minimessage.MiniMessage.miniMessage().deserialize(String.valueOf(value));\n' +
      '}',
  );
  return `toComponent(${code})`;
}

/** 「〜秒ごとに繰り返す」ブロックごとの、Java のラムダ引数の名前（入れ子でも重ならないように）。 */
const javaTaskNames = new Map<string, string>();

function stmt(block: Blockly.Block, colour: string) {
  block.setColour(colour);
  block.setPreviousStatement(true);
  block.setNextStatement(true);
}

export function registerPaperBlocks() {
  Blockly.Blocks['vp_send_message'] = {
    init(this: Blockly.Block) {
      stmt(this, COLOR.paper);
      this.appendValueInput('TARGET').setCheck([AUDIENCE]).appendField(P.sendTo);
      this.appendValueInput('MESSAGE').appendField(P.sendMessage);
      this.appendDummyInput().appendField(P.sendPost);
      this.setInputsInline(true);
      this.setTooltip(P.sendTip);
    },
  };
  generator.forBlock['vp_send_message'] = (block) => {
    const code = generator.valueToCode(block, 'TARGET', Order.POSTFIX);
    if (!code) return M.gen.noRecipient + '\n';
    const target = convert(code, typeOfInput(block, 'TARGET'), AUDIENCE);
    return `${target}.sendMessage(${componentCode(block, 'MESSAGE')})\n`;
  };
  javaGen.forBlock['vp_send_message'] = (block) => {
    const code = javaGen.valueToCode(block, 'TARGET', JOrder.POSTFIX);
    if (!code) return M.gen.noRecipient + '\n';
    const target = javaConvert(code, typeOfInput(block, 'TARGET'), AUDIENCE);
    return `${target}.sendMessage(${javaComponentCode(block, 'MESSAGE')});\n`;
  };

  Blockly.Blocks['vp_broadcast'] = {
    init(this: Blockly.Block) {
      stmt(this, COLOR.paper);
      this.appendValueInput('MESSAGE').appendField(P.broadcastPre);
      this.appendDummyInput().appendField(P.broadcastPost);
      this.setInputsInline(true);
      this.setTooltip(P.broadcastTip);
    },
  };
  generator.forBlock['vp_broadcast'] = (block) => `server.broadcast(${componentCode(block, 'MESSAGE')})\n`;
  javaGen.forBlock['vp_broadcast'] = (block) => `getServer().broadcast(${javaComponentCode(block, 'MESSAGE')});\n`;

  Blockly.Blocks['vp_minimessage'] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.paper);
      this.appendValueInput('TEXT').appendField(P.styled);
      this.setOutput(true, outputCheck(COMPONENT));
      this.setTooltip(P.styledTip);
    },
  };
  generator.forBlock['vp_minimessage'] = (block) => {
    const text = generator.valueAs(block, 'TEXT', 'java.lang.String');
    return [`net.kyori.adventure.text.minimessage.MiniMessage.miniMessage().deserialize(${text})`, Order.POSTFIX];
  };
  javaGen.forBlock['vp_minimessage'] = (block) => {
    const text = javaGen.valueAs(block, 'TEXT', 'java.lang.String');
    return [`net.kyori.adventure.text.minimessage.MiniMessage.miniMessage().deserialize(${text})`, JOrder.POSTFIX];
  };

  Blockly.Blocks['vp_log'] = {
    init(this: Blockly.Block) {
      stmt(this, COLOR.paper);
      this.appendValueInput('TEXT').appendField(P.logPre);
      this.appendDummyInput().appendField(P.logPost);
      this.setInputsInline(true);
      this.setTooltip(P.logTip);
    },
  };
  generator.forBlock['vp_log'] = (block) => `logger.info(${generator.valueAs(block, 'TEXT', 'java.lang.String')})\n`;
  javaGen.forBlock['vp_log'] = (block) => `getLogger().info(${javaGen.valueAs(block, 'TEXT', 'java.lang.String')});\n`;

  Blockly.Blocks['vp_server'] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.paper);
      this.appendDummyInput().appendField(P.server);
      this.setOutput(true, outputCheck('org.bukkit.Server'));
      this.setTooltip(P.serverTip);
    },
  };
  generator.forBlock['vp_server'] = () => ['server', Order.ATOMIC];
  javaGen.forBlock['vp_server'] = () => ['getServer()', JOrder.POSTFIX];

  Blockly.Blocks['vp_plugin'] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.paper);
      this.appendDummyInput().appendField(P.plugin);
      this.setOutput(true, outputCheck('org.bukkit.plugin.java.JavaPlugin'));
    },
  };
  generator.forBlock['vp_plugin'] = () => ['this@PluginMain', Order.ATOMIC];
  javaGen.forBlock['vp_plugin'] = () => ['PluginMain.this', JOrder.POSTFIX];

  // ---- タイマー ----

  Blockly.Blocks['vp_run_later'] = {
    init(this: Blockly.Block) {
      stmt(this, COLOR.schedule);
      this.appendValueInput('SECONDS').setCheck(['java.lang.Number', 'Number']).appendField(P.laterPre);
      this.appendDummyInput().appendField(P.laterPost);
      this.appendStatementInput('DO');
      this.setInputsInline(true);
      this.setTooltip(P.laterTip);
    },
  };
  generator.forBlock['vp_run_later'] = (block) => {
    const sec = generator.valueAs(block, 'SECONDS', 'double');
    const body = generator.body(block, 'DO');
    return `server.scheduler.runTaskLater(this@PluginMain, Runnable {\n${body}}, (${sec} * 20).toLong())\n`;
  };
  javaGen.forBlock['vp_run_later'] = (block) => {
    const sec = javaGen.valueAs(block, 'SECONDS', 'double');
    const body = javaGen.body(block, 'DO');
    return `getServer().getScheduler().runTaskLater(this, () -> {\n${body}}, (long) (${sec} * 20));\n`;
  };

  Blockly.Blocks['vp_run_timer'] = {
    init(this: Blockly.Block) {
      stmt(this, COLOR.schedule);
      this.appendValueInput('PERIOD').setCheck(['java.lang.Number', 'Number']).appendField(P.timerPre);
      this.appendDummyInput().appendField(P.timerMid);
      this.appendValueInput('DELAY').setCheck(['java.lang.Number', 'Number']);
      this.appendDummyInput().appendField(P.timerPost);
      this.appendStatementInput('DO');
      this.setInputsInline(true);
      this.setTooltip(P.timerTip);
    },
  };
  generator.forBlock['vp_run_timer'] = (block) => {
    const period = generator.valueAs(block, 'PERIOD', 'double');
    const delay = generator.valueAs(block, 'DELAY', 'double');
    const body = generator.body(block, 'DO');
    return (
      `server.scheduler.runTaskTimer(this@PluginMain, java.util.function.Consumer<org.bukkit.scheduler.BukkitTask> { task ->\n${body}}, ` +
      `(${delay} * 20).toLong(), (${period} * 20).toLong())\n`
    );
  };
  javaGen.forBlock['vp_run_timer'] = (block) => {
    const period = javaGen.valueAs(block, 'PERIOD', 'double');
    const delay = javaGen.valueAs(block, 'DELAY', 'double');
    const task = javaGen.unique('task');
    javaTaskNames.set(block.id, task);
    const body = javaGen.body(block, 'DO');
    return (
      `getServer().getScheduler().runTaskTimer(this, (java.util.function.Consumer<org.bukkit.scheduler.BukkitTask>) ${task} -> {\n${body}}, ` +
      `(long) (${delay} * 20), (long) (${period} * 20));\n`
    );
  };

  Blockly.Blocks['vp_timer_stop'] = {
    init(this: Blockly.Block) {
      stmt(this, COLOR.schedule);
      this.appendDummyInput().appendField(P.timerStop);
      this.setTooltip(P.timerStopTip);
    },
    onchange(this: Blockly.Block) {
      if (this.isInFlyout) return;
      this.setWarningText(nearestContext(this, ['vp_run_timer']) ? null : P.timerStopOutside);
    },
  };
  generator.forBlock['vp_timer_stop'] = () => 'task.cancel()\n';
  javaGen.forBlock['vp_timer_stop'] = (block) => {
    const timer = nearestContext(block, ['vp_run_timer']);
    const task = timer && javaTaskNames.get(timer.id);
    return task ? `${task}.cancel();\n` : M.gen.timerStopOutside + '\n';
  };

  // ---- Kotlin / Java を直接書く ----
  defineCodeBlocks('kotlin', 'println("hello")', '1 + 1');
  defineCodeBlocks('java', 'System.out.println("hello");', '1 + 1');
}

/** その言語のコードをそのまま書くブロック。違う言語で出力するときは使えない。 */
function defineCodeBlocks(l: Lang, stmtExample: string, exprExample: string) {
  const name = LANGS[l].name;
  const warn = (b: Blockly.Block) => {
    if (b.isInFlyout) return;
    b.setWarningText(lang() === l ? null : P.otherLang(name, LANGS[lang()].name));
  };
  const skipped = (b: Blockly.Block) => `${M.gen.otherLangCode(name)}${b.getFieldValue('CODE')}\n`;

  Blockly.Blocks[`vp_${l}_stmt`] = {
    init(this: Blockly.Block) {
      stmt(this, COLOR.code);
      this.appendDummyInput().appendField(name).appendField(new Blockly.FieldTextInput(stmtExample), 'CODE');
      this.setTooltip(P.codeTip(name));
    },
    onchange(this: Blockly.Block) {
      warn(this);
    },
  };
  Blockly.Blocks[`vp_${l}_expr`] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.code);
      this.appendDummyInput().appendField(P.expr(name)).appendField(new Blockly.FieldTextInput(exprExample), 'CODE');
      this.setOutput(true, null);
      this.setTooltip(P.exprTip(name));
    },
    onchange(this: Blockly.Block) {
      warn(this);
    },
  };

  // ATOMIC（0）は Kotlin・Java で同じ
  type ForBlock = Record<string, (block: Blockly.Block) => string | [string, number] | null>;
  const own = (l === 'kotlin' ? generator.forBlock : javaGen.forBlock) as ForBlock;
  const other = (l === 'kotlin' ? javaGen.forBlock : generator.forBlock) as ForBlock;
  own[`vp_${l}_stmt`] = (block) => block.getFieldValue('CODE') + '\n';
  own[`vp_${l}_expr`] = (block) => [`(${block.getFieldValue('CODE')})`, Order.ATOMIC];
  other[`vp_${l}_stmt`] = (block) => skipped(block);
  other[`vp_${l}_expr`] = () => ['null', Order.ATOMIC];
}
