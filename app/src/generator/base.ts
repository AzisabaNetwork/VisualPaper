// Kotlin・Java のコードジェネレータに共通する部分。

import * as Blockly from 'blockly/core';

export interface Sections {
  enable: string[];
  disable: string[];
  handlers: string[];
  helpers: Map<string, string>;
}

export abstract class PluginGenerator extends Blockly.CodeGenerator {
  sections: Sections = { enable: [], disable: [], handlers: [], helpers: new Map() };
  protected varNames = new Map<string, string>();
  private counter = 0;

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

  /** ワークスペースの変数（クラスのフィールド・プロパティとして宣言する）。 */
  abstract variableDeclarations(): string[];

  /**
   * 入力の値を、指定した Java の型として使える式にする。
   * つながっていない場合は型に応じた既定値。
   */
  abstract valueAs(block: Blockly.Block, name: string, javaType: string | undefined, typeParams?: string[]): string;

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

  /** 文の中身を取り出す（INDENT 1 段つき）。 */
  body(block: Blockly.Block, name: string): string {
    return this.statementToCode(block, name);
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
