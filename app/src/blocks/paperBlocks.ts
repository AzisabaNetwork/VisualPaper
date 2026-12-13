// よく使う処理の便利ブロック（メッセージ・サーバー・タイマー・Kotlin コード直書き）。

import * as Blockly from 'blockly/core';
import { convert, generator, Order } from '../generator/kotlin';
import { COLOR, nearestContext } from './structure';
import { outputCheck, typeOfInput } from './types';
import { api } from '../api/current';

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

function stmt(block: Blockly.Block, colour: string) {
  block.setColour(colour);
  block.setPreviousStatement(true);
  block.setNextStatement(true);
}

export function registerPaperBlocks() {
  Blockly.Blocks['vp_send_message'] = {
    init(this: Blockly.Block) {
      stmt(this, COLOR.paper);
      this.appendValueInput('TARGET').setCheck([AUDIENCE]);
      this.appendValueInput('MESSAGE').appendField('に');
      this.appendDummyInput().appendField('とメッセージを送る');
      this.setInputsInline(true);
      this.setTooltip('プレイヤーなどにチャットでメッセージを送る。テキストは MiniMessage 形式で色を付けられる（例：<red>赤い文字、<bold>太字）。');
    },
  };
  generator.forBlock['vp_send_message'] = (block) => {
    const code = generator.valueToCode(block, 'TARGET', Order.POSTFIX);
    if (!code) return '// ⚠ 「送る相手」が空なので、メッセージは送られません\n';
    const target = convert(code, typeOfInput(block, 'TARGET'), AUDIENCE);
    return `${target}.sendMessage(${componentCode(block, 'MESSAGE')})\n`;
  };

  Blockly.Blocks['vp_broadcast'] = {
    init(this: Blockly.Block) {
      stmt(this, COLOR.paper);
      this.appendValueInput('MESSAGE').appendField('全員に');
      this.appendDummyInput().appendField('とメッセージを送る');
      this.setInputsInline(true);
      this.setTooltip('オンラインの全員とコンソールにメッセージを送る。');
    },
  };
  generator.forBlock['vp_broadcast'] = (block) => `server.broadcast(${componentCode(block, 'MESSAGE')})\n`;

  Blockly.Blocks['vp_minimessage'] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.paper);
      this.appendValueInput('TEXT').appendField('装飾テキスト');
      this.setOutput(true, outputCheck(COMPONENT));
      this.setTooltip('MiniMessage 形式の文字列から、色つきのテキスト（Component）を作る。例：<gold>ようこそ <bold>サーバーへ');
    },
  };
  generator.forBlock['vp_minimessage'] = (block) => {
    const text = generator.valueAs(block, 'TEXT', 'java.lang.String');
    return [`net.kyori.adventure.text.minimessage.MiniMessage.miniMessage().deserialize(${text})`, Order.POSTFIX];
  };

  Blockly.Blocks['vp_log'] = {
    init(this: Blockly.Block) {
      stmt(this, COLOR.paper);
      this.appendValueInput('TEXT').appendField('コンソールに');
      this.appendDummyInput().appendField('と記録する');
      this.setInputsInline(true);
      this.setTooltip('サーバーのコンソール（ログ）に文字を出す。動作確認に便利。');
    },
  };
  generator.forBlock['vp_log'] = (block) => `logger.info(${generator.valueAs(block, 'TEXT', 'java.lang.String')})\n`;

  Blockly.Blocks['vp_server'] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.paper);
      this.appendDummyInput().appendField('サーバー');
      this.setOutput(true, outputCheck('org.bukkit.Server'));
      this.setTooltip('サーバー全体。オンラインのプレイヤー一覧やワールドの取得に使う。');
    },
  };
  generator.forBlock['vp_server'] = () => ['server', Order.ATOMIC];

  Blockly.Blocks['vp_plugin'] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.paper);
      this.appendDummyInput().appendField('このプラグイン');
      this.setOutput(true, outputCheck('org.bukkit.plugin.java.JavaPlugin'));
    },
  };
  generator.forBlock['vp_plugin'] = () => ['this@PluginMain', Order.ATOMIC];

  // ---- タイマー ----

  Blockly.Blocks['vp_run_later'] = {
    init(this: Blockly.Block) {
      stmt(this, COLOR.schedule);
      this.appendValueInput('SECONDS').setCheck(['java.lang.Number', 'Number']);
      this.appendDummyInput().appendField('秒後に');
      this.appendStatementInput('DO');
      this.setInputsInline(true);
      this.setTooltip('指定した秒数だけ待ってから中の処理を 1 回行う（1 秒 = 20 tick）。');
    },
  };
  generator.forBlock['vp_run_later'] = (block) => {
    const sec = generator.valueAs(block, 'SECONDS', 'double');
    const body = generator.body(block, 'DO');
    return `server.scheduler.runTaskLater(this@PluginMain, Runnable {\n${body}}, (${sec} * 20).toLong())\n`;
  };

  Blockly.Blocks['vp_run_timer'] = {
    init(this: Blockly.Block) {
      stmt(this, COLOR.schedule);
      this.appendValueInput('PERIOD').setCheck(['java.lang.Number', 'Number']);
      this.appendDummyInput().appendField('秒ごとに繰り返す（最初は');
      this.appendValueInput('DELAY').setCheck(['java.lang.Number', 'Number']);
      this.appendDummyInput().appendField('秒後）');
      this.appendStatementInput('DO');
      this.setInputsInline(true);
      this.setTooltip('一定の間隔で中の処理を繰り返す。止めるには中で「この繰り返しを止める」を使う。');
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

  Blockly.Blocks['vp_timer_stop'] = {
    init(this: Blockly.Block) {
      stmt(this, COLOR.schedule);
      this.appendDummyInput().appendField('この繰り返しを止める');
      this.setTooltip('「〜秒ごとに繰り返す」の中で使う。');
    },
    onchange(this: Blockly.Block) {
      if (this.isInFlyout) return;
      this.setWarningText(nearestContext(this, ['vp_run_timer']) ? null : '「〜秒ごとに繰り返す」の中で使ってください。');
    },
  };
  generator.forBlock['vp_timer_stop'] = () => 'task.cancel()\n';

  // ---- Kotlin を直接書く ----

  Blockly.Blocks['vp_kotlin_stmt'] = {
    init(this: Blockly.Block) {
      stmt(this, COLOR.code);
      this.appendDummyInput().appendField('Kotlin').appendField(new Blockly.FieldTextInput('println("hello")'), 'CODE');
      this.setTooltip('Kotlin のコードをそのまま書く（上級者向け）。');
    },
  };
  generator.forBlock['vp_kotlin_stmt'] = (block) => block.getFieldValue('CODE') + '\n';

  Blockly.Blocks['vp_kotlin_expr'] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.code);
      this.appendDummyInput().appendField('Kotlin 式').appendField(new Blockly.FieldTextInput('1 + 1'), 'CODE');
      this.setOutput(true, null);
      this.setTooltip('Kotlin の式をそのまま書く（上級者向け）。');
    },
  };
  generator.forBlock['vp_kotlin_expr'] = (block) => [`(${block.getFieldValue('CODE')})`, Order.ATOMIC];
}
