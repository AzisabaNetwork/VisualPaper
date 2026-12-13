// 処理（関数）：同じ処理を何か所からでも使えるようにする。
// 「処理 ○ を定義」で引数（名前と型）と返す値の型を決め、「処理 ▼ を実行」「処理 ▼ の結果」で呼ぶ。
// 定義と呼び出しはどのページにあってもよい。名前を変えても壊れないよう、処理と引数は id で結ぶ。

import * as Blockly from 'blockly/core';
import { simpleName } from '../api/registry';
import { javaCastType, javaGen, JOrder } from '../generator/java';
import { castType, generator, kotlinString, Order } from '../generator/kotlin';
import { jaClass } from '../i18n';
import { PickerItem } from '../ui/picker';
import { ApiField } from './apiField';
import { typeItems } from './describe';
import { nearestContext } from './structure';
import { inputCheckFor, outputCheck, realTarget, typeOfBlock } from './types';

export const FUNCTION_COLOR = '#0369a1';
const OBJECT = 'java.lang.Object';

export interface FnParam {
  id: string;
  name: string;
  /** Java の型。java.lang.Object は「なんでも」 */
  type: string;
}

export interface FnDef {
  id: string;
  name: string;
  params: FnParam[];
  /** 返す値の型。null なら返さない */
  ret: string | null;
}

const newId = () => Math.random().toString(36).slice(2, 10);

// ---------- 定義の一覧（全ページ） ----------

let provider: () => FnDef[] = () => [];

/** 全ページの処理の定義を返す関数を登録する（main から）。 */
export function setFunctionProvider(p: () => FnDef[]) {
  provider = p;
}

export function allFunctions(): FnDef[] {
  return provider();
}

interface DefState {
  id: string;
  params: FnParam[];
  ret: string | null;
}

/** 保存データ（JSON）のトップレベルのブロックから定義を拾う。 */
export function defsFromJson(blocks: Blockly.serialization.blocks.State[] | undefined): FnDef[] {
  return (blocks ?? [])
    .filter((b) => b.type === 'vp_function' && b.extraState)
    .map((b) => {
      const s = b.extraState as DefState;
      return { id: s.id, name: String((b.fields as Record<string, unknown>)?.NAME ?? ''), params: s.params ?? [], ret: s.ret ?? null };
    });
}

/** ワークスペースにある定義。 */
export function defsFromWorkspace(ws: Blockly.Workspace): FnDef[] {
  return ws.getTopBlocks(false).filter((b) => b.type === 'vp_function').map((b) => defOf(b as DefBlock));
}

// ---------- 型の選び方 ----------

const BASIC_TYPES: [string, string, string][] = [
  // [型, 表示名, 説明]
  [OBJECT, 'なんでも', '型を決めない。メソッドを使うときは「〜として扱う」で型を決める。'],
  ['java.lang.String', 'テキスト', '文字列。'],
  ['java.lang.Integer', '整数', '1, 2, 3 … のような数。'],
  ['java.lang.Double', '小数', '1.5 のような数。'],
  ['java.lang.Boolean', 'true / false', '真偽値。'],
  ['java.util.List', 'リスト', ''],
];

export function typeLabel(t: string | null): string {
  if (t === null) return '返さない';
  const basic = BASIC_TYPES.find(([k]) => k === t);
  if (basic) return basic[1];
  return jaClass(t)?.name ?? simpleName(t);
}

function typeChoices(withNone: boolean): PickerItem[] {
  const basics: PickerItem[] = BASIC_TYPES.map(([id, title, description]) => ({ id, title, subtitle: id === OBJECT ? 'Any?' : simpleName(id), description }));
  const none: PickerItem[] = withNone ? [{ id: '__none__', title: '返さない', subtitle: 'Unit', description: '値を返さない処理。' }] : [];
  const basicIds = new Set(BASIC_TYPES.map(([k]) => k));
  return [...none, ...basics, ...typeItems().filter((it) => !basicIds.has(it.id))];
}

/** 引数・返す値の Kotlin の型。 */
function kotlinParamType(t: string): string {
  return t === OBJECT ? 'Any?' : castType(t);
}

/** 渡す値を、その型として受け取れる式にする。 */
function asType(block: Blockly.Block, inputName: string, type: string): string {
  if (type === OBJECT) return generator.valueToCode(block, inputName, Order.NONE) || 'null';
  const v = generator.valueAs(block, inputName, type);
  // 型がわかっている値は valueAs が合わせてくれる。「なんでも」の値だけ型を決めて渡す
  const child = realTarget(block, inputName);
  return child && !typeOfBlock(child) ? `(${v} as ${castType(type)})` : v;
}

const ident = (s: string) => s.replace(/[^\p{L}\p{N}_]/gu, '_') || '_';

export function fnIdent(def: FnDef): string {
  return `fn_${ident(def.name)}`;
}

function paramIdents(def: FnDef): Map<string, string> {
  const used = new Set<string>();
  const out = new Map<string, string>();
  for (const p of def.params) {
    let n = `a_${ident(p.name)}`;
    let i = 2;
    while (used.has(n)) n = `a_${ident(p.name)}${i++}`;
    used.add(n);
    out.set(p.id, n);
  }
  return out;
}

// ---------- 押すと何かする欄（＋ 引数を追加 など） ----------

/** 値は extraState に持つので、欄としては保存しない（Blockly の警告も出さない）。 */
function noSave(field: Blockly.Field) {
  field.isSerializable = () => false;
}

class ClickField extends Blockly.Field {
  override EDITABLE = true;
  override SERIALIZABLE = false;
  CURSOR = 'pointer';

  override isSerializable() {
    return false;
  }

  constructor(text: string, private readonly onClick: (block: Blockly.Block) => void) {
    super(text);
  }

  override initView() {
    super.initView();
    this.fieldGroup_?.classList.add('vp-click');
  }

  protected override showEditor_(): void {
    const b = this.getSourceBlock();
    if (b && !b.isInFlyout) this.onClick(b);
  }
}

/** 形を変える操作を、元に戻せる・保存される変更として記録する。 */
function mutate(block: Blockly.Block, change: () => void) {
  const before = JSON.stringify(block.saveExtraState?.());
  change();
  const after = JSON.stringify(block.saveExtraState?.());
  if (before !== after) {
    const Change = Blockly.Events.get(Blockly.Events.BLOCK_CHANGE);
    Blockly.Events.fire(new Change(block, 'mutation', null, before, after));
  }
}

// ---------- 定義ブロック ----------

interface DefBlock extends Blockly.Block {
  state: DefState;
  updateShape(): void;
}

function defOf(b: DefBlock): FnDef {
  return { id: b.state.id, name: String(b.getFieldValue('NAME') ?? ''), params: b.state.params.map((p) => ({ ...p })), ret: b.state.ret };
}

function updateDefShape(block: DefBlock) {
  for (const input of [...block.inputList]) if (/^PARAM\d+$/.test(input.name) || ['ADD', 'RET'].includes(input.name)) block.removeInput(input.name);

  block.state.params.forEach((p, i) => {
    const name = new Blockly.FieldTextInput(p.name, (v) => {
      const clean = v.trim().replace(/\s+/g, '_');
      if (!clean) return null;
      const param = block.state.params.find((x) => x.id === p.id);
      if (param) param.name = clean;
      return clean;
    });
    name.SERIALIZABLE = false;
    noSave(name);
    const type = new ApiField(
      {
        title: `引数「${p.name}」の型を選ぶ`,
        placeholder: '型を選ぶ',
        items: () => typeChoices(false),
        label: (v) => typeLabel(v),
        onChange: (v) => {
          const param = block.state.params.find((x) => x.id === p.id);
          if (param) param.type = v;
        },
      },
      p.type,
    );
    type.SERIALIZABLE = false;
    noSave(type);
    block
      .appendDummyInput(`PARAM${i}`)
      .appendField('引数')
      .appendField(name, `PNAME${i}`)
      .appendField('型')
      .appendField(type, `PTYPE${i}`)
      .appendField(
        new ClickField('✕', (b) =>
          mutate(b, () => {
            const d = b as DefBlock;
            d.state.params = d.state.params.filter((x) => x.id !== p.id);
            d.updateShape();
          }),
        ),
      );
  });

  block.appendDummyInput('ADD').appendField(
    new ClickField('＋ 引数を追加', (b) =>
      mutate(b, () => {
        const d = b as DefBlock;
        let n = d.state.params.length + 1;
        while (d.state.params.some((x) => x.name === `引数${n}`)) n++;
        d.state.params.push({ id: newId(), name: `引数${n}`, type: OBJECT });
        d.updateShape();
      }),
    ),
  );

  const ret = new ApiField(
    {
      title: '返す値の型を選ぶ',
      placeholder: '返さない',
      items: () => typeChoices(true),
      label: (v) => typeLabel(v === '__none__' ? null : v),
      onChange: (v) =>
        mutate(block, () => {
          block.state.ret = v === '__none__' ? null : v;
        }),
    },
    block.state.ret ?? '__none__',
  );
  ret.SERIALIZABLE = false;
  noSave(ret);
  block.appendDummyInput('RET').appendField('返す値').appendField(ret, 'RETTYPE');

  for (const name of [...block.state.params.map((_, i) => `PARAM${i}`), 'ADD', 'RET']) block.moveInputBefore(name, 'DO');
}

function defineFunction() {
  Blockly.Blocks['vp_function'] = {
    init(this: DefBlock) {
      this.state = { id: newId(), params: [], ret: null };
      this.setColour(FUNCTION_COLOR);
      (this as unknown as Blockly.BlockSvg).hat = 'cap';
      this.appendDummyInput('HEAD')
        .appendField('処理')
        .appendField(new Blockly.FieldTextInput('処理の名前', (v) => v.trim() || null), 'NAME')
        .appendField('を定義');
      this.appendStatementInput('DO');
      updateDefShape(this);
      this.setTooltip(
        '同じ処理を何か所かで使うときに、ここにまとめて名前を付ける。\n' +
          '「処理 ▼ を実行」「処理 ▼ の結果」で、どのページからでも呼べる。中では「引数 ▼」で渡された値が使える。',
      );
    },
    saveExtraState(this: DefBlock) {
      return { id: this.state.id, params: this.state.params.map((p) => ({ ...p })), ret: this.state.ret };
    },
    loadExtraState(this: DefBlock, s: DefState) {
      this.state = { id: s.id ?? newId(), params: (s.params ?? []).map((p) => ({ ...p })), ret: s.ret ?? null };
      updateDefShape(this);
    },
    updateShape(this: DefBlock) {
      updateDefShape(this);
    },
    onchange(this: DefBlock, e: Blockly.Events.Abstract) {
      if (this.isInFlyout || e.isUiEvent) return;
      const name = this.getFieldValue('NAME');
      const dup = allFunctions().some((d) => d.id !== this.state.id && d.name === name);
      const params = this.state.params.map((p) => p.name);
      const dupParam = params.find((p, i) => params.indexOf(p) !== i);
      this.setWarningText(
        dup ? `「${name}」という処理がほかにもあります。名前を変えてください。` : dupParam ? `引数「${dupParam}」が 2 つあります。` : null,
      );
    },
  };
  generator.forBlock['vp_function'] = (block, gen) => {
    const g = gen as typeof generator;
    const def = defOf(block as DefBlock);
    const ids = paramIdents(def);
    const params = def.params.map((p) => `${ids.get(p.id)}: ${kotlinParamType(p.type)}`).join(', ');
    const ret = def.ret ? `: ${kotlinParamType(def.ret)}` : '';
    let body = g.body(block, 'DO');
    const last = body.trimEnd().split('\n').pop()?.trim() ?? '';
    if (def.ret && !/^(return|throw)\b/.test(last)) {
      // 「結果として … を返す」を通らずに最後まで来たとき
      body += def.ret === OBJECT ? `${g.INDENT}return null\n` : `${g.INDENT}throw IllegalStateException(${kotlinString(`処理「${def.name}」が値を返さずに終わりました`)})\n`;
    }
    g.sections.handlers.push(`// 処理「${def.name}」\nfun ${fnIdent(def)}(${params})${ret} {\n${body}}`);
    return '';
  };
}

/** そのブロックを囲んでいる定義。 */
function enclosingDef(block: Blockly.Block): FnDef | null {
  const ctx = nearestContext(block, ['vp_function']);
  return ctx ? defOf(ctx as DefBlock) : null;
}

/** 生成用：ワークスペース（全ページ）から id で定義を探す。見つからなければ呼び出し側の控え。 */
function findDef(ws: Blockly.Workspace, id: string): FnDef | undefined {
  const b = ws.getTopBlocks(false).find((x) => x.type === 'vp_function' && (x as DefBlock).state.id === id);
  return b ? defOf(b as DefBlock) : allFunctions().find((d) => d.id === id);
}

// ---------- 引数の値・結果を返す ----------

function defineParamAndReturn() {
  Blockly.Blocks['vp_fn_param'] = {
    init(this: Blockly.Block) {
      this.setColour(FUNCTION_COLOR);
      this.appendDummyInput()
        .appendField('引数')
        .appendField(
          new ApiField({
            title: '使う引数を選ぶ',
            placeholder: '引数を選ぶ',
            emptyText: '「処理 ○ を定義」の中に置くと、その処理の引数が選べます。',
            items: (b) =>
              (enclosingDef(b)?.params ?? []).map((p) => ({ id: p.id, title: p.name, subtitle: typeLabel(p.type) })),
            label: (v, b) => enclosingDef(b)?.params.find((p) => p.id === v)?.name ?? '?',
            onChange: (v, b) => {
              const p = enclosingDef(b)?.params.find((x) => x.id === v);
              b.setOutput(true, outputCheck(p?.type));
            },
          }),
          'PARAM',
        );
      this.setOutput(true, null);
      this.setTooltip('処理に渡された値。「処理 ○ を定義」の中で使う。');
    },
    saveExtraState(this: Blockly.Block) {
      const p = enclosingDef(this)?.params.find((x) => x.id === this.getFieldValue('PARAM'));
      return { type: p?.type ?? (this as Blockly.Block & { savedType?: string }).savedType ?? OBJECT };
    },
    loadExtraState(this: Blockly.Block & { savedType?: string }, s: { type?: string }) {
      this.savedType = s.type;
      this.setOutput(true, outputCheck(s.type));
    },
    valueType(this: Blockly.Block & { savedType?: string }): string | undefined {
      const p = enclosingDef(this)?.params.find((x) => x.id === this.getFieldValue('PARAM'));
      const t = p?.type ?? this.savedType;
      return t === OBJECT ? undefined : t;
    },
    onchange(this: Blockly.Block & { savedType?: string }, e: Blockly.Events.Abstract) {
      if (this.isInFlyout || e.isUiEvent) return;
      const def = enclosingDef(this);
      const p = def?.params.find((x) => x.id === this.getFieldValue('PARAM'));
      if (!def) this.setWarningText('「処理 ○ を定義」の中で使ってください。');
      else if (!p) this.setWarningText('引数を選んでください（消された引数かもしれません）。');
      else {
        this.setWarningText(null);
        if (p.type !== this.savedType) {
          this.savedType = p.type;
          this.setOutput(true, outputCheck(p.type));
        }
      }
    },
  };
  generator.forBlock['vp_fn_param'] = (block) => {
    const def = enclosingDef(block);
    const name = def && paramIdents(def).get(block.getFieldValue('PARAM'));
    return [name ?? 'null', Order.ATOMIC];
  };

  Blockly.Blocks['vp_fn_return'] = {
    init(this: Blockly.Block) {
      this.setColour(FUNCTION_COLOR);
      this.setPreviousStatement(true);
      this.appendValueInput('VALUE').appendField('結果として');
      this.appendDummyInput().appendField('を返す');
      this.setInputsInline(true);
      this.setTooltip('処理の結果を返して、処理を終える。「返す値」の型を決めた処理の中で使う。');
    },
    onchange(this: Blockly.Block, e: Blockly.Events.Abstract) {
      if (this.isInFlyout || e.isUiEvent) return;
      const def = enclosingDef(this);
      this.setWarningText(
        !def ? '「処理 ○ を定義」の中で使ってください。' : def.ret === null ? 'この処理は「返す値：返さない」です。定義の「返す値」で型を選んでください。' : null,
      );
      const check = def?.ret && def.ret !== OBJECT ? inputCheckFor(def.ret) : null;
      const conn = this.getInput('VALUE')!.connection!;
      if (JSON.stringify(conn.getCheck()) !== JSON.stringify(check)) conn.setCheck(check);
    },
  };
  generator.forBlock['vp_fn_return'] = (block) => {
    const def = enclosingDef(block);
    if (!def?.ret) return 'return\n';
    return `return ${asType(block, 'VALUE', def.ret)}\n`;
  };
}

// ---------- 呼び出し ----------

interface CallState {
  fn?: string;
  /** 定義の控え（定義が別ページにあっても形を作れるように） */
  def?: FnDef;
}

interface CallBlock extends Blockly.Block {
  state: CallState;
  isStatement: boolean;
  updateShape(): void;
  slotLabel(inputName: string): string | undefined;
}

function updateCallShape(block: CallBlock) {
  const def = block.state.def;
  const old: (Blockly.Block | null)[] = [];
  for (let i = 0; block.getInput(`ARG${i}`); i++) {
    old.push(realTarget(block, `ARG${i}`));
    block.removeInput(`ARG${i}`);
  }
  (def?.params ?? []).forEach((p, i) => {
    const input = block.appendValueInput(`ARG${i}`).setAlign(Blockly.inputs.Align.RIGHT);
    input.setCheck(p.type === OBJECT ? null : inputCheckFor(p.type));
    input.appendField(`${p.name}（${typeLabel(p.type)}）`);
    const child = old[i];
    if (child?.outputConnection && input.connection) {
      try {
        input.connection.connect(child.outputConnection);
      } catch {
        /* 型が合わなければつながない */
      }
    }
  });
  if (block.getInput('TAIL')) block.moveInputBefore('TAIL', null);
  block.setInputsInline(!def?.params.length);
  if (!block.isStatement) block.setOutput(true, def?.ret && def.ret !== OBJECT ? outputCheck(def.ret) : null);
}

function defineCalls() {
  for (const [type, isStatement] of [
    ['vp_fn_call', true],
    ['vp_fn_call_value', false],
  ] as const) {
    Blockly.Blocks[type] = {
      init(this: CallBlock) {
        this.state = {};
        this.isStatement = isStatement;
        this.setColour(FUNCTION_COLOR);
        this.appendDummyInput('HEAD')
          .appendField('処理')
          .appendField(
            new ApiField({
              title: isStatement ? '実行する処理を選ぶ' : '結果を使う処理を選ぶ',
              placeholder: '処理を選ぶ',
              emptyText: '処理がまだありません。「処理」カテゴリの「処理 ○ を定義」で作ってください。',
              items: () =>
                allFunctions()
                  .filter((d) => isStatement || d.ret !== null)
                  .map((d) => ({
                    id: d.id,
                    title: d.name,
                    subtitle: `(${d.params.map((p) => `${p.name}: ${typeLabel(p.type)}`).join(', ')})${d.ret ? ` → ${typeLabel(d.ret)}` : ''}`,
                  })),
              label: (_v, b) => (b as CallBlock).state.def?.name ?? '?',
              onChange: (v, b) => {
                const cb = b as CallBlock;
                cb.state = { fn: v, def: allFunctions().find((d) => d.id === v) };
                cb.updateShape();
              },
            }),
            'FN',
          );
        this.appendDummyInput('TAIL').appendField(isStatement ? 'を実行' : 'の結果');
        if (isStatement) {
          this.setPreviousStatement(true);
          this.setNextStatement(true);
        } else {
          this.setOutput(true, null);
        }
        this.setInputsInline(true);
        this.setTooltip('「処理 ○ を定義」で作った処理を呼ぶ。');
      },
      saveExtraState(this: CallBlock) {
        return { ...this.state };
      },
      loadExtraState(this: CallBlock, s: CallState) {
        this.state = { ...s };
        // 控えがなければ、ほかのページの定義から探す（つながっている値を落とさないため）
        if (this.state.fn && !this.state.def) this.state.def = allFunctions().find((d) => d.id === this.state.fn);
        this.updateShape();
      },
      updateShape(this: CallBlock) {
        updateCallShape(this);
      },
      slotLabel(this: CallBlock, inputName: string) {
        const m = /^ARG(\d+)$/.exec(inputName);
        return m ? this.state.def?.params[Number(m[1])]?.name : undefined;
      },
      valueType(this: CallBlock): string | undefined {
        const r = this.state.def?.ret;
        return r && r !== OBJECT ? r : undefined;
      },
    };
    generator.forBlock[type] = (block) => {
      const b = block as unknown as CallBlock;
      const def = b.state.fn ? findDef(block.workspace, b.state.fn) : undefined;
      if (!def) return isStatement ? '' : ['null', Order.ATOMIC];
      const args = def.params.map((p, i) => asType(block, `ARG${i}`, p.type)).join(', ');
      const code = `${fnIdent(def)}(${args})`;
      return isStatement ? code + '\n' : [code, Order.POSTFIX];
    };
  }
}

/** 定義が変わったら、表示中のページの呼び出しの形を合わせる。 */
export function syncFunctionCalls(ws: Blockly.WorkspaceSvg) {
  const defs = allFunctions();
  for (const block of ws.getAllBlocks(false)) {
    if (block.isInFlyout || (block.type !== 'vp_fn_call' && block.type !== 'vp_fn_call_value')) continue;
    const b = block as unknown as CallBlock;
    if (!b.state.fn) {
      b.setWarningText('呼ぶ処理を選んでください。', 'vp-fn');
      continue;
    }
    const def = defs.find((d) => d.id === b.state.fn);
    if (!def) {
      b.setWarningText(`処理「${b.state.def?.name ?? '?'}」が見つかりません（消されたかもしれません）。`, 'vp-fn');
      continue;
    }
    if (!b.isStatement && def.ret === null) b.setWarningText(`処理「${def.name}」は値を返しません。「を実行」の方を使ってください。`, 'vp-fn');
    else b.setWarningText(null, 'vp-fn');
    if (JSON.stringify(def) !== JSON.stringify(b.state.def) || b.getFieldValue('FN') !== def.id) {
      Blockly.Events.disable();
      try {
        b.state = { fn: def.id, def };
        b.updateShape();
        if (b.getFieldValue('FN') !== def.id) b.getField('FN')?.setValue(def.id);
        b.getField('FN')?.forceRerender();
      } finally {
        Blockly.Events.enable();
      }
    }
  }
}

/** 候補（空いている入れ口をクリックしたとき）：使える引数と、結果を返す処理。 */
export function functionSuggestions(block: Blockly.Block, fits: (type: string | undefined) => boolean) {
  const out: { id: string; title: string; subtitle: string; state: Blockly.serialization.blocks.State }[] = [];
  const def = enclosingDef(block);
  for (const p of def?.params ?? [])
    if (fits(p.type === OBJECT ? undefined : p.type))
      out.push({ id: `param:${p.id}`, title: `引数「${p.name}」`, subtitle: typeLabel(p.type), state: { type: 'vp_fn_param', fields: { PARAM: p.id }, extraState: { type: p.type } } });
  for (const d of allFunctions())
    if (d.ret && fits(d.ret === OBJECT ? undefined : d.ret))
      out.push({
        id: `fn:${d.id}`,
        title: `処理「${d.name}」の結果`,
        subtitle: typeLabel(d.ret),
        state: { type: 'vp_fn_call_value', fields: { FN: d.id }, extraState: { fn: d.id, def: d } },
      });
  return out;
}

// ---------- Java ----------

function registerJava() {
  const jType = (t: string) => (t === OBJECT ? 'Object' : javaCastType(t));
  const jArg = (block: Blockly.Block, name: string, type: string) =>
    type === OBJECT ? javaGen.valueToCode(block, name, JOrder.NONE) || 'null' : javaGen.valueAs(block, name, type);

  javaGen.forBlock['vp_function'] = (block, gen) => {
    const g = gen as typeof javaGen;
    const def = defOf(block as DefBlock);
    const ids = paramIdents(def);
    const params = def.params.map((p) => `${jType(p.type)} ${ids.get(p.id)}`).join(', ');
    let body = g.body(block, 'DO');
    const last = body.trimEnd().split('\n').pop()?.trim() ?? '';
    if (def.ret && !/^(return|throw)\b/.test(last)) {
      // 「結果として … を返す」を通らずに最後まで来たら null。
      // if で包むのは、中がすべて return で終わっていても後ろの return が「到達できない文」にならないため
      body = `${g.INDENT}if (true) {\n${g.prefixLines(body, g.INDENT)}${g.INDENT}}\n${g.INDENT}return null;\n`;
    }
    g.sections.handlers.push(`// 処理「${def.name}」\nprivate ${def.ret ? jType(def.ret) : 'void'} ${fnIdent(def)}(${params}) {\n${body}}`);
    return '';
  };
  javaGen.forBlock['vp_fn_param'] = (block) => {
    const def = enclosingDef(block);
    const name = def && paramIdents(def).get(block.getFieldValue('PARAM'));
    return [name ?? 'null', JOrder.ATOMIC];
  };
  javaGen.forBlock['vp_fn_return'] = (block) => {
    const def = enclosingDef(block);
    if (!def?.ret) return 'return;\n';
    return `return ${jArg(block, 'VALUE', def.ret)};\n`;
  };
  for (const isStatement of [true, false]) {
    javaGen.forBlock[isStatement ? 'vp_fn_call' : 'vp_fn_call_value'] = (block) => {
      const b = block as unknown as CallBlock;
      const def = b.state.fn ? findDef(block.workspace, b.state.fn) : undefined;
      if (!def) return isStatement ? '' : ['null', JOrder.ATOMIC];
      const code = `${fnIdent(def)}(${def.params.map((p, i) => jArg(block, `ARG${i}`, p.type)).join(', ')})`;
      return isStatement ? code + ';\n' : [code, JOrder.POSTFIX];
    };
  }
}

export function registerFunctionBlocks() {
  registerJava();
  defineFunction();
  defineParamAndReturn();
  defineCalls();
}
