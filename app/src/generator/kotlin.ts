// Kotlin コードジェネレータの本体と、型変換の共通処理。

import * as Blockly from 'blockly/core';
import { api } from '../api/current';
import { kotlinType } from '../api/kotlinTypes';
import { boxed, erase, NUMBER_TYPES } from '../api/registry';
import { realTarget, typeOfBlock } from '../blocks/types';

/** Kotlin の演算子の優先順位（小さいほど強く結びつく）。 */
export const Order = {
  ATOMIC: 0,
  POSTFIX: 1,      // a.b  a()  a!!
  PREFIX: 2,       // !a  -a
  AS: 3,           // a as T
  MULTIPLICATIVE: 4,
  ADDITIVE: 5,
  RANGE: 6,
  INFIX: 7,
  ELVIS: 8,
  NAMED_CHECKS: 9, // in  is
  COMPARISON: 10,
  EQUALITY: 11,
  CONJUNCTION: 12,
  DISJUNCTION: 13,
  NONE: 99,
} as const;

const NUMBER_KOTLIN: Record<string, string> = {
  'java.lang.Integer': 'Int', 'java.lang.Long': 'Long', 'java.lang.Double': 'Double', 'java.lang.Float': 'Float',
  'java.lang.Short': 'Short', 'java.lang.Byte': 'Byte', 'java.lang.Number': 'Double',
};

export interface Sections {
  enable: string[];
  disable: string[];
  handlers: string[];
  helpers: Map<string, string>;
}

export class KotlinGenerator extends Blockly.CodeGenerator {
  sections: Sections = { enable: [], disable: [], handlers: [], helpers: new Map() };
  private varNames = new Map<string, string>();
  private counter = 0;

  constructor() {
    super('Kotlin');
    this.INDENT = '    ';
    // a.b().c() のように続けて呼ぶときは括弧がいらない
    this.ORDER_OVERRIDES = [
      [Order.POSTFIX, Order.POSTFIX],
      [Order.AS, Order.POSTFIX],
    ];
  }

  override init(workspace: Blockly.Workspace): void {
    super.init(workspace);
    this.sections = { enable: [], disable: [], handlers: [], helpers: new Map() };
    this.varNames = new Map();
    this.counter = 0;
    const used = new Set<string>();
    for (const v of workspace.getVariableMap().getAllVariables()) {
      let base = 'v_' + v.getName().replace(/[^\p{L}\p{N}_]/gu, '_');
      let name = base;
      let i = 2;
      while (used.has(name)) name = `${base}${i++}`;
      used.add(name);
      this.varNames.set(v.getId(), name);
    }
    this.isInitialized = true;
  }

  /** ワークスペースの変数（クラスのプロパティとして宣言する）。 */
  variableDeclarations(): string[] {
    return [...this.varNames.values()].map((n) => `var ${n}: Any? = null`);
  }

  varName(id: string): string {
    return this.varNames.get(id) ?? 'v_unknown';
  }

  /** 生成コード内で重複しない名前。 */
  unique(prefix: string): string {
    return `${prefix}${++this.counter}`;
  }

  override scrub_(block: Blockly.Block, code: string, thisOnly?: boolean): string {
    const next = block.nextConnection?.targetBlock();
    if (!next || thisOnly) return code;
    return code + this.blockToCode(next);
  }

  override finish(code: string): string {
    return code;
  }

  /** 文の中身を、指定のインデントなしで取り出す（statementToCode は INDENT を付ける）。 */
  body(block: Blockly.Block, name: string): string {
    return this.statementToCode(block, name);
  }

  /**
   * 入力の値を、指定した Java の型として使える Kotlin の式にする。
   * つながっていない場合は型に応じた既定値。
   */
  valueAs(block: Blockly.Block, name: string, javaType: string | undefined, typeParams: string[] = []): string {
    const child = realTarget(block, name);
    const target = javaType ? boxed(erase(javaType.replace('...', ''), typeParams)) : 'java.lang.Object';
    if (!child) return defaultValue(target);
    const code = this.valueToCode(block, name, Order.POSTFIX) || defaultValue(target);
    return convert(code, typeOfBlock(child), javaType?.replace('...', ''), typeParams);
  }

  /** statementToCode が付けたインデントを 1 段外す。 */
  dedent(code: string): string {
    return code
      .split('\n')
      .map((l) => (l.startsWith(this.INDENT) ? l.slice(this.INDENT.length) : l))
      .join('\n');
  }

  /** 生成コード全体で 1 回だけ入れる補助関数。 */
  helper(name: string, code: string) {
    this.sections.helpers.set(name, code);
  }
}

export function defaultValue(target: string): string {
  if (NUMBER_TYPES.has(target)) return NUMBER_KOTLIN[target] === 'Double' ? '0.0' : `0.to${NUMBER_KOTLIN[target]}()`;
  if (target === 'java.lang.Boolean') return 'false';
  if (target === 'java.lang.String') return '""';
  return 'null';
}

/** src 型の式 code を、Java の型 javaType として渡せる形に変換する。 */
export function convert(code: string, srcType: string | undefined, javaType: string | undefined, typeParams: string[] = []): string {
  if (!javaType) return code;
  const target = boxed(erase(javaType, typeParams));
  if (target === 'java.lang.Object') return code;
  const src = srcType ? boxed(erase(srcType)) : undefined;

  if (NUMBER_TYPES.has(target)) {
    const k = NUMBER_KOTLIN[target];
    if (src === target && target !== 'java.lang.Number') return code;
    if (target === 'java.lang.Number' && src && NUMBER_TYPES.has(src)) return code;
    if (src && NUMBER_TYPES.has(src)) return `${code}.to${k}()`;
    return `(${code} as Number).to${k}()`;
  }
  if (target === 'java.lang.Boolean') {
    return src === target ? code : `(${code} as Boolean)`;
  }
  if (target === 'java.lang.String') {
    return src === target ? code : `${code}.toString()`;
  }
  if (src && api().isAssignable(src, target)) return code;
  return `(${code} as ${castType(javaType, typeParams)})`;
}

/** キャストに使う Kotlin の型。型変数は * にする。 */
export function castType(javaType: string, typeParams: string[] = []): string {
  const k = kotlinType(javaType, typeParams);
  if (k === 'Any?') return 'Any?';
  // 総称型の引数を省いた型には、型パラメータの数だけ * を付ける
  if (!k.includes('<')) {
    const c = api().get(javaType);
    if (c?.tp?.length) return `${k}<${c.tp.map(() => '*').join(', ')}>`;
  }
  return k;
}

export function kotlinString(text: string): string {
  return '"' + text
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t') + '"';
}

export const generator = new KotlinGenerator();
