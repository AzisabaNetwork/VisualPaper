// ひと目でチェックボックスとわかるフィールド。
// Blockly 標準のチェックボックスはオフのとき白い四角だけになり、文字を書く欄と見分けがつかないため、
// いつも「✔ はい / ✕ いいえ」を出し、見た目も文字の欄と変える（☐ は字体によって「ロ」に見えるので使わない）。値は標準と同じ 'TRUE' / 'FALSE'。

import * as Blockly from 'blockly/core';
import { M } from '../i18n/messages';

export class CheckField extends Blockly.Field {
  override EDITABLE = true;
  override SERIALIZABLE = true;
  CURSOR = 'pointer';

  constructor(value: 'TRUE' | 'FALSE' = 'FALSE') {
    super(value);
  }

  override initView() {
    super.initView();
    this.fieldGroup_?.classList.add('vp-check');
    this.updateClass();
  }

  protected override doClassValidation_(v?: unknown): string | null {
    if (v === true || v === 'TRUE' || v === 'true') return 'TRUE';
    if (v === false || v === 'FALSE' || v === 'false') return 'FALSE';
    return null;
  }

  protected override doValueUpdate_(v: unknown) {
    super.doValueUpdate_(v);
    this.updateClass();
  }

  private updateClass() {
    this.fieldGroup_?.classList.toggle('vp-check-on', this.getValue() === 'TRUE');
  }

  protected override getText_(): string {
    return this.getValue() === 'TRUE' ? M.check.yes : M.check.no;
  }

  protected override showEditor_(): void {
    this.setValue(this.getValue() === 'TRUE' ? 'FALSE' : 'TRUE');
  }
}
