// Java コードジェネレータの本体と、型変換の共通処理。
//
// Kotlin と違って Java では次の点に気を付ける。
// - 文の終わりに ; が要る。
// - プリミティブ（int・double など）の値にはメソッドを呼べないので、必要なら箱に入れる。
// - 型が合わないキャスト（String を Player に、など）はコンパイルエラーになるので、一度 Object を通す。
// - 検査例外を投げるメソッドはそのまま呼べないので、unchecked(...) で包む。
// - ラムダの中から使うローカル変数は変更できない（変数はフィールドにしているので問題ない）。

import * as Blockly from 'blockly/core';
import { api } from '../api/current';
import { boxed, erase, MemberData, NUMBER_TYPES } from '../api/registry';
import { typeOfBlock } from '../blocks/types';
import { PluginGenerator } from './base';

/** Java の演算子の優先順位（小さいほど強く結びつく）。 */
export const JOrder = {
  ATOMIC: 0,
  POSTFIX: 1,        // a.b  a()  a[i]  new A()
  PREFIX: 2,         // !a  -a  (T) a
  MULTIPLICATIVE: 3,
  ADDITIVE: 4,
  RELATIONAL: 5,     // <  >  instanceof
  EQUALITY: 6,
  LOGICAL_AND: 7,
  LOGICAL_OR: 8,
  CONDITIONAL: 9,
  NONE: 99,
} as const;

/** 数値の型（箱型）→ Number から取り出すメソッドと、リテラルの書き方。 */
const NUMBER_JAVA: Record<string, { value: string; literal: (n: string) => string }> = {
  'java.lang.Integer': { value: 'intValue', literal: (n) => (/\./.test(n) ? `(int) ${n}` : n) },
  'java.lang.Long': { value: 'longValue', literal: (n) => (/\./.test(n) ? `(long) ${n}` : `${n}L`) },
  'java.lang.Double': { value: 'doubleValue', literal: (n) => (/\./.test(n) ? n : `${n}.0`) },
  'java.lang.Float': { value: 'floatValue', literal: (n) => `${n}f` },
  'java.lang.Short': { value: 'shortValue', literal: (n) => `(short) ${/\./.test(n) ? `(int) ${n}` : n}` },
  'java.lang.Byte': { value: 'byteValue', literal: (n) => `(byte) ${/\./.test(n) ? `(int) ${n}` : n}` },
  'java.lang.Number': { value: 'doubleValue', literal: (n) => n },
};

/** プリミティブの箱型（この型の値にはメソッドを呼ぶ前に箱に入れる必要があるかもしれない）。 */
const BOXES = new Set([...Object.keys(NUMBER_JAVA), 'java.lang.Boolean', 'java.lang.Character']);

export class JavaGenerator extends PluginGenerator {
  constructor() {
    super('Java');
    this.INDENT = '    ';
    // a.b().c() のように続けて呼ぶときは括弧がいらない
    this.ORDER_OVERRIDES = [[JOrder.POSTFIX, JOrder.POSTFIX]];
  }

  variableDeclarations(): string[] {
    return [...this.varNames.values()].map((n) => `private Object ${n} = null;`);
  }

  valueAs(block: Blockly.Block, name: string, javaType: string | undefined, typeParams: string[] = []): string {
    const child = block.getInputTargetBlock(name);
    const type = javaType?.replace('...', '');
    if (!child) return javaDefaultValue(type, typeParams);
    const code = this.valueToCode(block, name, JOrder.POSTFIX) || javaDefaultValue(type, typeParams);
    return javaConvert(code, typeOfBlock(child), type, typeParams);
  }

  /** メソッドを呼ぶ対象にする式。プリミティブかもしれない値は箱に入れる。 */
  receiver(block: Blockly.Block, name: string, owner: string): string {
    const code = this.valueToCode(block, name, JOrder.POSTFIX) || 'null';
    const src = typeOfBlock(block.getInputTargetBlock(name));
    const s = src ? boxed(erase(src)) : undefined;
    if (s && BOXES.has(s) && api().isAssignable(s, owner)) return `((${s}) (${code}))`;
    return javaConvert(code, src, owner);
  }

  /** 検査例外を投げるメソッドの呼び出しを包む。 */
  guard(member: MemberData, call: string, isStatement: boolean): string {
    if (!member.x) return call;
    this.helper(
      'unchecked',
      '@FunctionalInterface\n' +
        'private interface ThrowingSupplier<T> {\n    T get() throws Exception;\n}\n\n' +
        '@FunctionalInterface\n' +
        'private interface ThrowingRunnable {\n    void run() throws Exception;\n}\n\n' +
        '/** 検査例外を投げるメソッドを呼ぶ（例外は RuntimeException に包んで投げ直す）。 */\n' +
        'private static <T> T unchecked(ThrowingSupplier<T> body) {\n' +
        '    try {\n        return body.get();\n    } catch (RuntimeException e) {\n        throw e;\n' +
        '    } catch (Exception e) {\n        throw new RuntimeException(e);\n    }\n}\n\n' +
        'private static void uncheckedRun(ThrowingRunnable body) {\n' +
        '    try {\n        body.run();\n    } catch (RuntimeException e) {\n        throw e;\n' +
        '    } catch (Exception e) {\n        throw new RuntimeException(e);\n    }\n}',
    );
    return isStatement ? `uncheckedRun(() -> ${call})` : `unchecked(() -> ${call})`;
  }
}

/** 数値リテラル（括弧つきの負の数も）なら、その数字部分。 */
function numberLiteral(code: string): string | undefined {
  const m = /^\(?(-?\d+(?:\.\d+)?)\)?$/.exec(code.trim());
  return m?.[1];
}

/** キャストに使う型（総称型の引数は省いた raw 型。プリミティブは箱型に）。 */
export function javaCastType(javaType: string, typeParams: string[] = []): string {
  const e = erase(javaType.replace('...', ''), typeParams);
  return e.endsWith('[]') ? e : boxed(e);
}

export function javaDefaultValue(javaType: string | undefined, typeParams: string[] = []): string {
  if (!javaType) return 'null';
  const target = boxed(erase(javaType, typeParams));
  if (NUMBER_JAVA[target]) return NUMBER_JAVA[target].literal('0');
  if (target === 'java.lang.Boolean') return 'false';
  if (target === 'java.lang.String') return '""';
  if (target === 'java.lang.Character') return "'\\0'";
  if (target === 'java.lang.Object') return 'null';
  // 型を書いておくと、同じ名前のメソッドが複数あっても選べる
  return `(${javaCastType(javaType, typeParams)}) null`;
}

/** src 型の式 code を、Java の型 javaType として渡せる形に変換する。 */
export function javaConvert(code: string, srcType: string | undefined, javaType: string | undefined, typeParams: string[] = []): string {
  if (!javaType) return code;
  const target = boxed(erase(javaType, typeParams));
  if (target === 'java.lang.Object') return code;
  // 型を書いておくと、同じ名前のメソッドが複数あっても選べる
  if (code === 'null') return `(${javaCastType(javaType, typeParams)}) null`;
  const src = srcType ? boxed(erase(srcType)) : undefined;

  const num = NUMBER_JAVA[target];
  if (num) {
    const lit = numberLiteral(code);
    if (lit !== undefined && target !== 'java.lang.Number') return num.literal(lit);
    if (src === target && target !== 'java.lang.Number') return code;
    if (src && NUMBER_TYPES.has(src)) return target === 'java.lang.Number' ? code : `((Number) (${code})).${num.value}()`;
    if (target === 'java.lang.Number') return `((Number) (Object) (${code}))`;
    return `((Number) (Object) (${code})).${num.value}()`;
  }
  if (target === 'java.lang.Boolean') {
    return src === target ? code : `((Boolean) (Object) (${code}))`;
  }
  if (target === 'java.lang.String') {
    return src === target ? code : `java.util.Objects.toString(${code})`;
  }
  if (src && api().isAssignable(src, target)) return code;
  return `((${javaCastType(javaType, typeParams)}) (Object) (${code}))`;
}

export function javaString(text: string): string {
  return '"' + text
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t') + '"';
}

/** while の条件がコンパイル時定数だと、Java は到達できない文をエラーにするので、定数でなくする。 */
export function loopCondition(cond: string): string {
  const stripped = cond.replace(/\b(true|false)\b/g, '');
  return /[A-Za-z_$"']/.test(stripped) ? cond : `Boolean.valueOf(${cond})`;
}

export const javaGen = new JavaGenerator();
