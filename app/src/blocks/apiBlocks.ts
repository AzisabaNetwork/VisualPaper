// Paper の API を何でも呼べる汎用ブロック：メソッド呼び出し・static・コンストラクタ・定数・型変換。

import * as Blockly from 'blockly/core';
import { api } from '../api/current';
import { ident, qualified } from '../api/kotlinTypes';
import { erase, MethodRef, simpleName } from '../api/registry';
import { PluginGenerator } from '../generator/base';
import { javaCastType, javaGen, JOrder } from '../generator/java';
import { castType, convert, generator, Order } from '../generator/kotlin';
import { typeLabel } from '../generator/lang';
import { jaClass, jaMethod } from '../i18n';
import { ApiField } from './apiField';
import { classLabel, fieldItems, methodItems, methodLabel, signature, typeItems } from './describe';
import { COLOR } from './structure';
import { inputCheckFor, outputCheck, realTarget, typeOfInput } from './types';

type Kind = 'instance' | 'static' | 'ctor';

interface CallState {
  owner?: string;
  key?: string;
}

interface CallBlock extends Blockly.Block {
  state: CallState;
  kind: Kind;
  isStatement: boolean;
  findRef(): MethodRef | undefined;
  updateShape(): void;
}

const PRIMITIVE_LABEL: Record<string, string> = {
  int: '数', long: '数', double: '数', float: '数', short: '数', byte: '数', boolean: 'true / false', char: '文字',
};

/** 引数の欄の名前。型は日本語名があればそちら（String → テキスト など）。 */
function argLabel(name: string, type: string, tp?: string[]): string {
  const t = type.replace('...', '');
  const label = PRIMITIVE_LABEL[t] ?? jaClass(erase(t, tp))?.name ?? simpleName(typeLabel(type, tp));
  return `${name}（${label}${type.endsWith('...') ? '…' : ''}）`;
}

/** 選んだメソッドに合わせて引数の欄と出力の型を作り直す。 */
function updateShape(block: CallBlock) {
  const ref = block.findRef();
  const old: (Blockly.Block | null)[] = [];
  for (let i = 0; block.getInput(`ARG${i}`); i++) {
    old.push(realTarget(block, `ARG${i}`));
    block.removeInput(`ARG${i}`);
  }
  const params = ref?.member.p ?? [];
  params.forEach(([name, type], i) => {
    const input = block.appendValueInput(`ARG${i}`).setAlign(Blockly.inputs.Align.RIGHT);
    input.setCheck(inputCheckFor(type, ref?.member.tp));
    input.appendField(argLabel(name, type, ref?.member.tp));
    const child = old[i];
    if (child?.outputConnection && input.connection) {
      try {
        input.connection.connect(child.outputConnection);
      } catch {
        /* 型が合わなければつながない */
      }
    }
  });
  block.setInputsInline(params.length === 0);
  if (!block.isStatement) {
    const ret = block.kind === 'ctor' ? block.state.owner : ref?.member.t;
    block.setOutput(true, outputCheck(ret));
  }
  // 日本語名（「テレポートさせる」など）は動詞なので「を実行」はいらない
  block.getInput('TAIL')?.setVisible(!(ref && jaMethod(ref.owner, ref.key)));
  block.setWarningText(block.state.key && !ref ? `この Paper バージョンには ${block.state.key} がありません。` : null);
}

function callArgs(block: Blockly.Block, ref: MethodRef, gen: Pick<PluginGenerator, 'valueAs'> = generator): string {
  return (ref.member.p ?? []).map(([, t], i) => gen.valueAs(block, `ARG${i}`, t, ref.member.tp)).join(', ');
}

function callTooltip(block: CallBlock): string {
  const ref = block.findRef();
  if (!ref) return 'メソッドを選んでください。';
  const ja = jaMethod(ref.owner, ref.key);
  return `${ja?.name ?? ref.member.n}\n${signature(ref.member)}\n宣言: ${ref.owner}\n${ja?.desc ?? ref.member.doc ?? ''}`;
}

const callMixin = {
  saveExtraState(this: CallBlock) {
    return { ...this.state };
  },
  loadExtraState(this: CallBlock, state: CallState) {
    this.state = { ...state };
    this.updateShape();
  },
  updateShape(this: CallBlock) {
    updateShape(this);
  },
};

// ---------- インスタンスメソッド ----------

function defineInstanceCall(type: string, isStatement: boolean) {
  Blockly.Blocks[type] = {
    ...callMixin,
    init(this: CallBlock) {
      this.state = {};
      this.kind = 'instance';
      this.isStatement = isStatement;
      this.setColour(COLOR.api);
      this.appendValueInput('TARGET');
      this.appendDummyInput('HEAD')
        .appendField('の')
        .appendField(
          new ApiField({
            title: isStatement ? 'することを選ぶ' : '取り出すものを選ぶ',
            placeholder: isStatement ? 'することを選ぶ' : '何を取り出すか選ぶ',
            emptyText: '左に値をつなぐと、その値で使えるメソッドが出ます。型がわからない値は「〜として扱う」で型を決めてください。',
            items: (b) => {
              const t = typeOfInput(b, 'TARGET');
              const refs = t ? api().instanceMethods(t) : [];
              return methodItems(isStatement ? refs : refs.filter((r) => r.member.t));
            },
            label: (_v, b) => {
              const ref = (b as CallBlock).findRef();
              return ref ? methodLabel(ref) : `⚠ ${(b as CallBlock).state.key}`;
            },
            onChange: (v, b) => {
              const cb = b as CallBlock;
              cb.state = { owner: typeOfInput(b, 'TARGET'), key: v };
              cb.updateShape();
            },
          }),
          'METHOD',
        );
      if (isStatement) {
        this.appendDummyInput('TAIL').appendField('を実行');
        this.setPreviousStatement(true);
        this.setNextStatement(true);
      } else {
        this.setOutput(true, null);
      }
      this.setInputsInline(true);
      this.setTooltip(() => callTooltip(this));
    },
    findRef(this: CallBlock) {
      const { owner, key } = this.state;
      if (!owner || !key) return undefined;
      return api().findMethod(owner, key, 'instance');
    },
    onchange(this: CallBlock, e: Blockly.Events.Abstract) {
      if (this.isInFlyout || e.type === Blockly.Events.UI) return;
      const t = typeOfInput(this, 'TARGET');
      const ref = this.findRef();
      if (!realTarget(this, 'TARGET')) this.setWarningText('左に値をつないでください。');
      else if (ref && t && !api().isAssignable(t, ref.owner) && t !== 'java.lang.Object')
        this.setWarningText(`つないだ値（${simpleName(t)}）には ${ref.member.n} がありません。`);
      else if (!ref && this.state.key) this.setWarningText(`この Paper バージョンには ${this.state.key} がありません。`);
      else this.setWarningText(null);
    },
  };
  generator.forBlock[type] = (block) => {
    const b = block as CallBlock;
    const ref = b.findRef();
    if (!ref) return isStatement ? '' : ['null', Order.ATOMIC];
    const targetCode = generator.valueToCode(block, 'TARGET', Order.POSTFIX) || 'null';
    const target = convert(targetCode, typeOfInput(block, 'TARGET'), ref.owner);
    const code = `${target}.${ident(ref.member.n)}(${callArgs(block, ref)})`;
    return isStatement ? code + '\n' : [code, Order.POSTFIX];
  };
  javaGen.forBlock[type] = (block) => {
    const b = block as CallBlock;
    const ref = b.findRef();
    if (!ref) return isStatement ? '' : ['null', JOrder.ATOMIC];
    const target = javaGen.receiver(block, 'TARGET', ref.owner);
    const code = javaGen.guard(ref.member, `${target}.${ref.member.n}(${callArgs(block, ref, javaGen)})`, isStatement);
    return isStatement ? code + ';\n' : [code, JOrder.POSTFIX];
  };
}

// ---------- static メソッド・コンストラクタ ----------

function hasStatic(fqcn: string) {
  return (api().classes[fqcn].m ?? []).some((m) => m.s);
}

function defineClassCall(type: string, kind: 'static' | 'ctor', isStatement: boolean) {
  Blockly.Blocks[type] = {
    ...callMixin,
    init(this: CallBlock) {
      this.state = {};
      this.kind = kind;
      this.isStatement = isStatement;
      this.setColour(COLOR.api);
      const head = this.appendDummyInput('HEAD');
      head.appendField(
        new ApiField({
          title: kind === 'ctor' ? '作るもの（クラス）を選ぶ' : 'クラスを選ぶ',
          placeholder: 'クラスを選ぶ',
          items: () =>
            typeItems((n) => {
              const c = api().classes[n];
              return kind === 'ctor' ? !!c.c?.length && c.k === 'c' && !c.abs : hasStatic(n);
            }),
          label: (v) => classLabel(v),
          onChange: (v, b) => {
            const cb = b as CallBlock;
            cb.state = { owner: v, key: undefined };
            cb.setFieldValue('', 'METHOD');
            cb.updateShape();
          },
        }),
        'CLASS',
      );
      head.appendField(kind === 'ctor' ? 'を新しく作る' : 'の');
      head.appendField(
        new ApiField({
          title: kind === 'ctor' ? '作り方（コンストラクタ）を選ぶ' : '使う機能（メソッド）を選ぶ',
          placeholder: kind === 'ctor' ? '作り方を選ぶ' : '機能を選ぶ',
          emptyText: '先にクラスを選んでください。',
          items: (b) => {
            const owner = (b as CallBlock).state.owner;
            if (!owner) return [];
            const refs = kind === 'ctor' ? api().constructors(owner) : api().staticMethods(owner);
            return methodItems(isStatement || kind === 'ctor' ? refs : refs.filter((r) => r.member.t));
          },
          label: (_v, b) => {
            const ref = (b as CallBlock).findRef();
            if (!ref) return `⚠ ${(b as CallBlock).state.key}`;
            return kind === 'ctor' ? signature(ref.member, false) : methodLabel(ref);
          },
          onChange: (v, b) => {
            const cb = b as CallBlock;
            cb.state = { owner: cb.state.owner, key: v };
            cb.updateShape();
          },
        }),
        'METHOD',
      );
      if (isStatement) {
        this.appendDummyInput('TAIL').appendField('を実行');
        this.setPreviousStatement(true);
        this.setNextStatement(true);
      } else {
        this.setOutput(true, null);
      }
      this.setInputsInline(true);
      this.setTooltip(() => callTooltip(this));
    },
    findRef(this: CallBlock) {
      const { owner, key } = this.state;
      if (!owner || !key) return undefined;
      return api().findMethod(owner, key, kind);
    },
  };
  generator.forBlock[type] = (block) => {
    const b = block as CallBlock;
    const ref = b.findRef();
    if (!ref) return isStatement ? '' : ['null', Order.ATOMIC];
    const args = callArgs(block, ref);
    let code: string;
    if (kind === 'ctor') {
      const c = api().get(ref.owner);
      const targs = c?.tp?.length ? `<${c.tp.map(() => 'Any?').join(', ')}>` : '';
      code = `${qualified(ref.owner)}${targs}(${args})`;
    } else {
      code = `${qualified(ref.owner)}.${ident(ref.member.n)}(${args})`;
    }
    return isStatement ? code + '\n' : [code, Order.POSTFIX];
  };
  javaGen.forBlock[type] = (block) => {
    const b = block as CallBlock;
    const ref = b.findRef();
    if (!ref) return isStatement ? '' : ['null', JOrder.ATOMIC];
    const args = callArgs(block, ref, javaGen);
    // 総称型のクラスは raw 型で作る（型引数は Kotlin 版の Any? と同じく決めない）
    const call = kind === 'ctor' ? `new ${ref.owner}(${args})` : `${ref.owner}.${ref.member.n}(${args})`;
    const code = javaGen.guard(ref.member, call, isStatement);
    return isStatement ? code + ';\n' : [code, JOrder.POSTFIX];
  };
}

// ---------- 定数（static フィールド・enum） ----------

function defineConstant() {
  Blockly.Blocks['vp_constant'] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.api);
      this.appendDummyInput()
        .appendField(
          new ApiField({
            title: '定数を持つクラスを選ぶ（Material・Sound など）',
            placeholder: 'クラスを選ぶ',
            items: () => typeItems((n) => api().staticFields(n).length > 0),
            label: (v) => classLabel(v),
            onChange: (_v, b) => {
              b.setFieldValue('', 'FIELD');
              b.setOutput(true, null);
            },
          }),
          'CLASS',
        )
        .appendField('の')
        .appendField(
          new ApiField({
            title: '定数を選ぶ',
            placeholder: '定数を選ぶ',
            emptyText: '先にクラスを選んでください。',
            items: (b) => {
              const owner = b.getFieldValue('CLASS');
              return owner ? fieldItems(owner, api().staticFields(owner)) : [];
            },
            label: (v) => v,
            onChange: (v, b) => {
              const owner = b.getFieldValue('CLASS');
              const f = api().staticFields(owner).find((x) => x.n === v);
              b.setOutput(true, outputCheck(f?.t));
            },
          }),
          'FIELD',
        );
      this.setOutput(true, null);
      this.setTooltip('クラスに用意されている決まった値（例：Material の DIAMOND、GameMode の CREATIVE）。');
    },
    saveExtraState(this: Blockly.Block) {
      return { owner: this.getFieldValue('CLASS'), field: this.getFieldValue('FIELD') };
    },
    loadExtraState(this: Blockly.Block, state: { owner?: string; field?: string }) {
      if (!state.owner || !state.field) return;
      const f = api().staticFields(state.owner).find((x) => x.n === state.field);
      this.setOutput(true, outputCheck(f?.t));
      this.setWarningText(f ? null : `この Paper バージョンには ${simpleName(state.owner)}.${state.field} がありません。`);
    },
  };
  generator.forBlock['vp_constant'] = (block) => {
    const owner = block.getFieldValue('CLASS');
    const field = block.getFieldValue('FIELD');
    if (!owner || !field) return ['null', Order.ATOMIC];
    return [`${qualified(owner)}.${ident(field)}`, Order.POSTFIX];
  };
  javaGen.forBlock['vp_constant'] = (block) => {
    const owner = block.getFieldValue('CLASS');
    const field = block.getFieldValue('FIELD');
    if (!owner || !field) return ['null', JOrder.ATOMIC];
    return [`${owner}.${field}`, JOrder.POSTFIX];
  };
}

// ---------- 型として扱う / 型か調べる ----------

function defineTypeBlocks() {
  const typeField = (onChange?: (v: string, b: Blockly.Block) => void) =>
    new ApiField({
      title: '型を選ぶ',
      placeholder: '型を選ぶ',
      items: () => typeItems(),
      label: (v) => classLabel(v),
      onChange,
    });

  Blockly.Blocks['vp_as'] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.api);
      this.appendValueInput('VALUE');
      this.appendDummyInput()
        .appendField('を')
        .appendField(typeField((v, b) => b.setOutput(true, outputCheck(v))), 'TYPE')
        .appendField('として扱う');
      this.setInputsInline(true);
      this.setOutput(true, null);
      this.setTooltip('値の型を決める。変数に入れた値や「コマンドの実行者」をプレイヤーとして使いたいときなどに使う。違う型だったら実行時にエラーになる。');
    },
    saveExtraState(this: Blockly.Block) {
      return { type: this.getFieldValue('TYPE') };
    },
    loadExtraState(this: Blockly.Block, state: { type?: string }) {
      if (state.type) this.setOutput(true, outputCheck(state.type));
    },
  };
  generator.forBlock['vp_as'] = (block) => {
    const t = block.getFieldValue('TYPE');
    const v = generator.valueToCode(block, 'VALUE', Order.AS) || 'null';
    if (!t) return [v, Order.AS];
    return [`(${v} as ${castType(t)})`, Order.ATOMIC];
  };
  javaGen.forBlock['vp_as'] = (block) => {
    const t = block.getFieldValue('TYPE');
    const v = javaGen.valueToCode(block, 'VALUE', JOrder.NONE) || 'null';
    if (!t) return [v, JOrder.NONE];
    // 一度 Object にすると、どんな型からでもキャストできる（違えば実行時にエラー）
    return [`((${javaCastType(t)}) (Object) (${v}))`, JOrder.ATOMIC];
  };

  Blockly.Blocks['vp_is'] = {
    init(this: Blockly.Block) {
      this.setColour(COLOR.api);
      this.appendValueInput('VALUE');
      this.appendDummyInput().appendField('が').appendField(typeField(), 'TYPE').appendField('か');
      this.setInputsInline(true);
      this.setOutput(true, outputCheck('java.lang.Boolean'));
      this.setTooltip('値がその型なら true。例：「コマンドの実行者」がプレイヤーか調べる。');
    },
  };
  generator.forBlock['vp_is'] = (block) => {
    const t = block.getFieldValue('TYPE');
    const v = generator.valueToCode(block, 'VALUE', Order.NAMED_CHECKS) || 'null';
    if (!t) return ['false', Order.ATOMIC];
    return [`(${v} is ${castType(erase(t))})`, Order.ATOMIC];
  };
  javaGen.forBlock['vp_is'] = (block) => {
    const t = block.getFieldValue('TYPE');
    const v = javaGen.valueToCode(block, 'VALUE', JOrder.NONE) || 'null';
    if (!t) return ['false', JOrder.ATOMIC];
    return [`((Object) (${v}) instanceof ${javaCastType(t)})`, JOrder.ATOMIC];
  };
}

export function registerApiBlocks() {
  defineInstanceCall('vp_call', false);
  defineInstanceCall('vp_call_stmt', true);
  defineClassCall('vp_static', 'static', false);
  defineClassCall('vp_static_stmt', 'static', true);
  defineClassCall('vp_new', 'ctor', false);
  defineConstant();
  defineTypeBlocks();
}
