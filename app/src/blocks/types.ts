// ブロックの「型」まわり。Blockly の接続チェックに Java の型名を使う。
// Blockly 標準ブロックの 'String' / 'Number' / 'Boolean' / 'Array' とも相互につながるよう別名を足す。

import * as Blockly from 'blockly/core';
import { api } from '../api/current';
import { boxed, erase, inputCheck, NUMBER_TYPES } from '../api/registry';

/** 空いている入れ口に入る、案内だけのブロックの型。 */
export const SLOT_TYPE = 'vp_slot';

/** 案内ブロックかどうか。案内ブロックは「空いている」として扱う。 */
export function isSlot(block: Blockly.Block | null | undefined): boolean {
  return block?.type === SLOT_TYPE;
}

/** 入力につながっている本物のブロック（案内ブロックは無視）。 */
export function realTarget(block: Blockly.Block, inputName: string): Blockly.Block | null {
  const t = block.getInputTargetBlock(inputName);
  return isSlot(t) ? null : t;
}

const ALIAS_OF: Record<string, string> = {
  'java.lang.String': 'String',
  'java.lang.Number': 'Number',
  'java.lang.Boolean': 'Boolean',
  'java.util.List': 'Array',
};

const FROM_ALIAS: Record<string, string> = {
  String: 'java.lang.String',
  Number: 'java.lang.Number',
  Boolean: 'java.lang.Boolean',
  Array: 'java.util.List',
};

/** 値ブロックの出力チェック：型そのもの＋全ての親型＋標準ブロック用の別名。 */
export function outputCheck(type: string | undefined): string[] | null {
  if (!type) return null;
  const e = boxed(erase(type));
  if (e === 'java.lang.Object') return null;
  const list = [...api().ancestors(e)];
  if (NUMBER_TYPES.has(e) && !list.includes('java.lang.Number')) list.push('java.lang.Number');
  for (const t of [...list]) if (ALIAS_OF[t]) list.push(ALIAS_OF[t]);
  return list;
}

/** 入力欄のチェック（引数の型）。 */
export function inputCheckFor(type: string | undefined, typeParams: string[] = []): string[] | null {
  const c = inputCheck(type?.replace('...', ''), typeParams);
  if (!c) return null;
  const extra = c.flatMap((t) => (ALIAS_OF[t] ? [ALIAS_OF[t]] : []));
  if (['java.util.Collection', 'java.lang.Iterable'].includes(c[0])) extra.push('Array');
  return [...c, ...extra];
}

/** 値ブロックの型（出力チェックの先頭）。わからなければ undefined。 */
export function typeOfBlock(block: Blockly.Block | null | undefined): string | undefined {
  const own = (block as (Blockly.Block & { valueType?: () => string | undefined }) | null | undefined)?.valueType?.();
  if (own) return own;
  const check = block?.outputConnection?.getCheck();
  if (!check || !check.length) return undefined;
  return FROM_ALIAS[check[0]] ?? check[0];
}

/** 入力につながっている値ブロックの型。 */
export function typeOfInput(block: Blockly.Block, inputName: string): string | undefined {
  return typeOfBlock(realTarget(block, inputName));
}
