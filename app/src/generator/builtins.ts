// Blockly 標準ブロック（条件・繰り返し・論理・数値・テキスト・変数・リスト）の Kotlin 生成。

import * as Blockly from 'blockly/core';
import { api } from '../api/current';
import { NUMBER_TYPES } from '../api/registry';
import { realTarget, typeOfInput } from '../blocks/types';
import { convert, generator, KotlinGenerator, kotlinString, Order } from './kotlin';

type Gen = KotlinGenerator;

function bool(block: Blockly.Block, name: string, gen: Gen): string {
  return gen.valueAs(block, name, 'boolean');
}

function num(block: Blockly.Block, name: string, gen: Gen, fallback = '0.0'): string {
  if (!realTarget(block, name)) return fallback;
  const code = gen.valueToCode(block, name, Order.POSTFIX);
  if (/^-?\d+$/.test(code)) return `${code}.0`;
  if (/^-?\d+\.\d+$/.test(code)) return code;
  return convert(code, typeOfInput(block, name), 'double');
}

function isNumberInput(block: Blockly.Block, name: string): boolean {
  const t = typeOfInput(block, name);
  return !!t && NUMBER_TYPES.has(t);
}

export function registerBuiltinGenerators() {
  const g = generator.forBlock;

  // 空いている入れ口の案内（コードには何も出さない）
  g['vp_slot'] = () => ['', Order.ATOMIC];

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
        return [`${num(block, 'A', k)} ${op} ${num(block, 'B', k)}`, Order.EQUALITY];
      }
      const ta = typeOfInput(block, 'A');
      const tb = typeOfInput(block, 'B');
      if (ta && tb && (api().isAssignable(ta, tb) || api().isAssignable(tb, ta))) {
        const a = k.valueToCode(block, 'A', Order.EQUALITY) || 'null';
        const b = k.valueToCode(block, 'B', Order.EQUALITY) || 'null';
        return [`${a} ${op} ${b}`, Order.EQUALITY];
      }
      const a = k.valueToCode(block, 'A', Order.AS) || 'null';
      const b = k.valueToCode(block, 'B', Order.AS) || 'null';
      return [`(${a} as Any?) ${op} (${b} as Any?)`, Order.EQUALITY];
    }
    return [`${num(block, 'A', k)} ${op} ${num(block, 'B', k)}`, Order.COMPARISON];
  };

  g['logic_operation'] = (block, gen) => {
    const k = gen as Gen;
    const and = block.getFieldValue('OP') === 'AND';
    const order = and ? Order.CONJUNCTION : Order.DISJUNCTION;
    return [`${bool(block, 'A', k)} ${and ? '&&' : '||'} ${bool(block, 'B', k)}`, order];
  };

  g['logic_negate'] = (block, gen) => [`!${bool(block, 'BOOL', gen as Gen)}`, Order.PREFIX];
  g['logic_boolean'] = (block) => [block.getFieldValue('BOOL') === 'TRUE' ? 'true' : 'false', Order.ATOMIC];
  g['logic_null'] = () => ['null', Order.ATOMIC];
  g['logic_ternary'] = (block, gen) => {
    const k = gen as Gen;
    const a = k.valueToCode(block, 'THEN', Order.NONE) || 'null';
    const b = k.valueToCode(block, 'ELSE', Order.NONE) || 'null';
    return [`(if (${bool(block, 'IF', k)}) ${a} else ${b})`, Order.ATOMIC];
  };

  // ---- 繰り返し ----
  g['controls_repeat_ext'] = (block, gen) => {
    const k = gen as Gen;
    const times = k.valueAs(block, 'TIMES', 'int');
    const i = k.unique('i');
    return `for (${i} in 1..${times}) {\n${k.body(block, 'DO')}}\n`;
  };

  g['controls_whileUntil'] = (block, gen) => {
    const k = gen as Gen;
    const cond = bool(block, 'BOOL', k);
    const until = block.getFieldValue('MODE') === 'UNTIL';
    return `while (${until ? `!(${cond})` : cond}) {\n${k.body(block, 'DO')}}\n`;
  };

  g['controls_for'] = (block, gen) => {
    const k = gen as Gen;
    const v = k.varName(block.getFieldValue('VAR'));
    const i = k.unique('i');
    const to = k.unique('to');
    const by = k.unique('by');
    return (
      `var ${i} = ${num(block, 'FROM', k)}\n` +
      `val ${to} = ${num(block, 'TO', k)}\n` +
      `val ${by} = ${num(block, 'BY', k, '1.0')}\n` +
      `while (${i} <= ${to}) {\n${k.INDENT}${v} = ${i}\n${k.INDENT}${i} += ${by}\n${k.body(block, 'DO')}}\n`
    );
  };

  g['controls_forEach'] = (block, gen) => {
    const k = gen as Gen;
    const v = k.varName(block.getFieldValue('VAR'));
    const list = k.valueAs(block, 'LIST', 'java.lang.Iterable<?>');
    const x = k.unique('x');
    return `for (${x} in ${list}) {\n${k.INDENT}${v} = ${x}\n${k.body(block, 'DO')}}\n`;
  };

  g['controls_flow_statements'] = (block) => (block.getFieldValue('FLOW') === 'BREAK' ? 'break\n' : 'continue\n');

  // ---- 数値 ----
  g['math_number'] = (block) => {
    const n = Number(block.getFieldValue('NUM'));
    const code = Number.isInteger(n) ? String(n) : String(n);
    return [code, n < 0 ? Order.PREFIX : Order.ATOMIC];
  };

  g['math_arithmetic'] = (block, gen) => {
    const k = gen as Gen;
    const a = num(block, 'A', k);
    const b = num(block, 'B', k);
    switch (block.getFieldValue('OP')) {
      case 'ADD': return [`${a} + ${b}`, Order.ADDITIVE];
      case 'MINUS': return [`${a} - ${b}`, Order.ADDITIVE];
      case 'MULTIPLY': return [`${a} * ${b}`, Order.MULTIPLICATIVE];
      case 'DIVIDE': return [`${a} / ${b}`, Order.MULTIPLICATIVE];
      default: return [`Math.pow(${a}, ${b})`, Order.POSTFIX];
    }
  };

  g['math_modulo'] = (block, gen) => {
    const k = gen as Gen;
    return [`${num(block, 'DIVIDEND', k)} % ${num(block, 'DIVISOR', k)}`, Order.MULTIPLICATIVE];
  };

  g['math_random_int'] = (block, gen) => {
    const k = gen as Gen;
    const from = k.valueAs(block, 'FROM', 'int');
    const to = k.valueAs(block, 'TO', 'int');
    return [`kotlin.random.Random.nextInt(${from}, ${to} + 1)`, Order.POSTFIX];
  };

  g['math_round'] = (block, gen) => {
    const k = gen as Gen;
    const n = num(block, 'NUM', k);
    const fn = { ROUND: 'Math.round', ROUNDUP: 'Math.ceil', ROUNDDOWN: 'Math.floor' }[block.getFieldValue('OP') as string]!;
    return [`${fn}(${n}).toDouble()`, Order.POSTFIX];
  };

  g['math_change'] = (block, gen) => {
    const k = gen as Gen;
    const v = k.varName(block.getFieldValue('VAR'));
    return `${v} = (${v} as? Number ?: 0).toDouble() + ${num(block, 'DELTA', k, '1.0')}\n`;
  };

  // ---- テキスト ----
  g['text'] = (block) => [kotlinString(block.getFieldValue('TEXT')), Order.ATOMIC];

  g['text_join'] = (block, gen) => {
    const k = gen as Gen;
    const parts: string[] = [];
    for (let i = 0; block.getInput(`ADD${i}`); i++) {
      const c = k.valueToCode(block, `ADD${i}`, Order.NONE);
      if (!c) continue;
      parts.push(/^"(?:[^"\\]|\\.)*"$/.test(c) ? c.slice(1, -1) : `\${${c}}`);
    }
    return [`"${parts.join('')}"`, Order.ATOMIC];
  };

  g['text_length'] = (block, gen) => [`${(gen as Gen).valueAs(block, 'VALUE', 'java.lang.String')}.length`, Order.POSTFIX];
  g['text_isEmpty'] = (block, gen) => [`${(gen as Gen).valueAs(block, 'VALUE', 'java.lang.String')}.isEmpty()`, Order.POSTFIX];

  // ---- 変数 ----
  g['variables_get'] = (block, gen) => [(gen as Gen).varName(block.getFieldValue('VAR')), Order.ATOMIC];
  g['variables_set'] = (block, gen) => {
    const k = gen as Gen;
    const v = k.valueToCode(block, 'VALUE', Order.NONE) || 'null';
    return `${k.varName(block.getFieldValue('VAR'))} = ${v}\n`;
  };

  // ---- リスト ----
  g['lists_create_with'] = (block, gen) => {
    const k = gen as Gen;
    const items: string[] = [];
    for (let i = 0; block.getInput(`ADD${i}`); i++) items.push(k.valueToCode(block, `ADD${i}`, Order.NONE) || 'null');
    return [`mutableListOf<Any?>(${items.join(', ')})`, Order.POSTFIX];
  };

  g['lists_length'] = (block, gen) => [`${(gen as Gen).valueAs(block, 'VALUE', 'java.util.Collection<?>')}.size`, Order.POSTFIX];
  g['lists_isEmpty'] = (block, gen) => [`${(gen as Gen).valueAs(block, 'VALUE', 'java.util.Collection<?>')}.isEmpty()`, Order.POSTFIX];
}
