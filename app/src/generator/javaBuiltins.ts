// Blockly 標準ブロック（条件・繰り返し・論理・数値・テキスト・変数・リスト）の Java 生成。

import * as Blockly from 'blockly/core';
import { NUMBER_TYPES } from '../api/registry';
import { realTarget, typeOfInput } from '../blocks/types';
import { javaConvert, javaGen, JavaGenerator, javaString, JOrder, loopCondition } from './java';

type Gen = JavaGenerator;

function bool(block: Blockly.Block, name: string, gen: Gen): string {
  return gen.valueAs(block, name, 'boolean');
}

/** 数値の入力を double の式にする。 */
function num(block: Blockly.Block, name: string, gen: Gen, fallback = '0.0'): string {
  if (!realTarget(block, name)) return fallback;
  const code = gen.valueToCode(block, name, JOrder.POSTFIX);
  if (/^-?\d+$/.test(code)) return `${code}.0`;
  if (/^-?\d+\.\d+$/.test(code)) return code;
  return javaConvert(code, typeOfInput(block, name), 'double');
}

function isNumberInput(block: Blockly.Block, name: string): boolean {
  const t = typeOfInput(block, name);
  return !!t && NUMBER_TYPES.has(t);
}

export function registerJavaBuiltinGenerators() {
  // 入れ口の案内（中身が空のしるし）
  javaGen.forBlock['vp_slot'] = () => ['', JOrder.ATOMIC];

  const g = javaGen.forBlock;

  // ---- 条件 ----
  g['controls_if'] = (block, gen) => {
    const k = gen as Gen;
    let code = '';
    let n = 0;
    do {
      const cond = bool(block, `IF${n}`, k);
      code += `${n === 0 ? 'if' : ' else if'} (${cond}) {\n${k.body(block, `DO${n}`)}}`;
      n++;
    } while (block.getInput(`IF${n}`));
    if (block.getInput('ELSE')) code += ` else {\n${k.body(block, 'ELSE')}}`;
    return code + '\n';
  };

  g['logic_compare'] = (block, gen) => {
    const k = gen as Gen;
    const op = { EQ: '==', NEQ: '!=', LT: '<', LTE: '<=', GT: '>', GTE: '>=' }[block.getFieldValue('OP') as string]!;
    if (op === '==' || op === '!=') {
      if (isNumberInput(block, 'A') && isNumberInput(block, 'B')) {
        return [`${num(block, 'A', k)} ${op} ${num(block, 'B', k)}`, JOrder.EQUALITY];
      }
      // Kotlin の == と同じく、中身で比べる
      const a = k.valueToCode(block, 'A', JOrder.NONE) || 'null';
      const b = k.valueToCode(block, 'B', JOrder.NONE) || 'null';
      const eq = `java.util.Objects.equals(${a}, ${b})`;
      return op === '==' ? [eq, JOrder.POSTFIX] : [`!${eq}`, JOrder.PREFIX];
    }
    return [`${num(block, 'A', k)} ${op} ${num(block, 'B', k)}`, JOrder.RELATIONAL];
  };

  g['logic_operation'] = (block, gen) => {
    const k = gen as Gen;
    const and = block.getFieldValue('OP') === 'AND';
    const order = and ? JOrder.LOGICAL_AND : JOrder.LOGICAL_OR;
    return [`${bool(block, 'A', k)} ${and ? '&&' : '||'} ${bool(block, 'B', k)}`, order];
  };

  g['logic_negate'] = (block, gen) => [`!${bool(block, 'BOOL', gen as Gen)}`, JOrder.PREFIX];
  g['logic_boolean'] = (block) => [block.getFieldValue('BOOL') === 'TRUE' ? 'true' : 'false', JOrder.ATOMIC];
  g['logic_null'] = () => ['null', JOrder.ATOMIC];
  g['logic_ternary'] = (block, gen) => {
    const k = gen as Gen;
    const a = k.valueToCode(block, 'THEN', JOrder.NONE) || 'null';
    const b = k.valueToCode(block, 'ELSE', JOrder.NONE) || 'null';
    // 数値と null が混ざったときの自動変換（null で例外）を避けるため Object にそろえる
    return [`(${bool(block, 'IF', k)} ? (Object) (${a}) : (Object) (${b}))`, JOrder.ATOMIC];
  };

  // ---- 繰り返し ----
  g['controls_repeat_ext'] = (block, gen) => {
    const k = gen as Gen;
    const times = k.valueAs(block, 'TIMES', 'int');
    const i = k.unique('i');
    const n = k.unique('n');
    return `for (int ${i} = 1, ${n} = ${times}; ${i} <= ${n}; ${i}++) {\n${k.body(block, 'DO')}}\n`;
  };

  g['controls_whileUntil'] = (block, gen) => {
    const k = gen as Gen;
    const cond = bool(block, 'BOOL', k);
    const until = block.getFieldValue('MODE') === 'UNTIL';
    return `while (${loopCondition(until ? `!(${cond})` : cond)}) {\n${k.body(block, 'DO')}}\n`;
  };

  g['controls_for'] = (block, gen) => {
    const k = gen as Gen;
    const v = k.varName(block.getFieldValue('VAR'));
    const i = k.unique('i');
    const to = k.unique('to');
    const by = k.unique('by');
    return (
      `double ${i} = ${num(block, 'FROM', k)};\n` +
      `double ${to} = ${num(block, 'TO', k)};\n` +
      `double ${by} = ${num(block, 'BY', k, '1.0')};\n` +
      `while (${i} <= ${to}) {\n${k.INDENT}${v} = ${i};\n${k.INDENT}${i} += ${by};\n${k.body(block, 'DO')}}\n`
    );
  };

  g['controls_forEach'] = (block, gen) => {
    const k = gen as Gen;
    const v = k.varName(block.getFieldValue('VAR'));
    const src = typeOfInput(block, 'LIST');
    // 配列はそのまま for で回せる
    const list = src?.endsWith('[]')
      ? k.valueToCode(block, 'LIST', JOrder.POSTFIX)
      : k.valueAs(block, 'LIST', 'java.lang.Iterable<?>');
    const x = k.unique('x');
    return `for (Object ${x} : ${list}) {\n${k.INDENT}${v} = ${x};\n${k.body(block, 'DO')}}\n`;
  };

  g['controls_flow_statements'] = (block) => (block.getFieldValue('FLOW') === 'BREAK' ? 'break;\n' : 'continue;\n');

  // ---- 数値 ----
  g['math_number'] = (block) => {
    const n = Number(block.getFieldValue('NUM'));
    // int に入らない整数は long にする
    const code = Number.isInteger(n) && Math.abs(n) > 2147483647 ? `${n}L` : String(n);
    return [code, n < 0 ? JOrder.PREFIX : JOrder.ATOMIC];
  };

  g['math_arithmetic'] = (block, gen) => {
    const k = gen as Gen;
    const a = num(block, 'A', k);
    const b = num(block, 'B', k);
    switch (block.getFieldValue('OP')) {
      case 'ADD': return [`${a} + ${b}`, JOrder.ADDITIVE];
      case 'MINUS': return [`${a} - ${b}`, JOrder.ADDITIVE];
      case 'MULTIPLY': return [`${a} * ${b}`, JOrder.MULTIPLICATIVE];
      case 'DIVIDE': return [`${a} / ${b}`, JOrder.MULTIPLICATIVE];
      default: return [`Math.pow(${a}, ${b})`, JOrder.POSTFIX];
    }
  };

  g['math_modulo'] = (block, gen) => {
    const k = gen as Gen;
    return [`${num(block, 'DIVIDEND', k)} % ${num(block, 'DIVISOR', k)}`, JOrder.MULTIPLICATIVE];
  };

  g['math_random_int'] = (block, gen) => {
    const k = gen as Gen;
    const from = k.valueAs(block, 'FROM', 'int');
    const to = k.valueAs(block, 'TO', 'int');
    return [`java.util.concurrent.ThreadLocalRandom.current().nextInt(${from}, ${to} + 1)`, JOrder.POSTFIX];
  };

  g['math_round'] = (block, gen) => {
    const k = gen as Gen;
    const n = num(block, 'NUM', k);
    switch (block.getFieldValue('OP')) {
      case 'ROUNDUP': return [`Math.ceil(${n})`, JOrder.POSTFIX];
      case 'ROUNDDOWN': return [`Math.floor(${n})`, JOrder.POSTFIX];
      default: return [`((double) Math.round(${n}))`, JOrder.ATOMIC];
    }
  };

  g['math_change'] = (block, gen) => {
    const k = gen as Gen;
    const v = k.varName(block.getFieldValue('VAR'));
    return `${v} = (${v} instanceof Number ? ((Number) ${v}).doubleValue() : 0.0) + ${num(block, 'DELTA', k, '1.0')};\n`;
  };

  // ---- テキスト ----
  g['text'] = (block) => [javaString(block.getFieldValue('TEXT')), JOrder.ATOMIC];

  g['text_join'] = (block, gen) => {
    const k = gen as Gen;
    const parts: string[] = [];
    for (let i = 0; block.getInput(`ADD${i}`); i++) {
      const c = k.valueToCode(block, `ADD${i}`, JOrder.NONE);
      if (!c) continue;
      parts.push(/^"(?:[^"\\]|\\.)*"$/.test(c) ? c : `(${c})`);
    }
    if (!parts.length) return ['""', JOrder.ATOMIC];
    // 先頭が文字列でないと数値の足し算になるので "" から始める
    if (!parts[0].startsWith('"')) parts.unshift('""');
    return [`(${parts.join(' + ')})`, JOrder.ATOMIC];
  };

  g['text_length'] = (block, gen) => [`${(gen as Gen).valueAs(block, 'VALUE', 'java.lang.String')}.length()`, JOrder.POSTFIX];
  g['text_isEmpty'] = (block, gen) => [`${(gen as Gen).valueAs(block, 'VALUE', 'java.lang.String')}.isEmpty()`, JOrder.POSTFIX];

  // ---- 変数 ----
  g['variables_get'] = (block, gen) => [(gen as Gen).varName(block.getFieldValue('VAR')), JOrder.ATOMIC];
  g['variables_set'] = (block, gen) => {
    const k = gen as Gen;
    const v = k.valueToCode(block, 'VALUE', JOrder.NONE) || 'null';
    return `${k.varName(block.getFieldValue('VAR'))} = ${v};\n`;
  };

  // ---- リスト ----
  g['lists_create_with'] = (block, gen) => {
    const k = gen as Gen;
    const items: string[] = [];
    for (let i = 0; block.getInput(`ADD${i}`); i++) items.push(k.valueToCode(block, `ADD${i}`, JOrder.NONE) || 'null');
    if (!items.length) return ['new java.util.ArrayList<Object>()', JOrder.POSTFIX];
    // 1 個だけのとき、null や配列がそのまま可変長引数の配列として扱われないようにする
    if (items.length === 1) items[0] = `(Object) (${items[0]})`;
    return [`new java.util.ArrayList<Object>(java.util.Arrays.<Object>asList(${items.join(', ')}))`, JOrder.POSTFIX];
  };

  g['lists_length'] = (block, gen) => [`${(gen as Gen).valueAs(block, 'VALUE', 'java.util.Collection<?>')}.size()`, JOrder.POSTFIX];
  g['lists_isEmpty'] = (block, gen) => [`${(gen as Gen).valueAs(block, 'VALUE', 'java.util.Collection<?>')}.isEmpty()`, JOrder.POSTFIX];
}
