// クリックすると検索ダイアログが開くフィールド。値は文字列（クラス名・メソッドのキーなど）。

import * as Blockly from 'blockly/core';
import { openPicker, PickerItem } from '../ui/picker';

export interface ApiFieldOptions {
  title: string;
  placeholder: string;
  items: (block: Blockly.Block) => PickerItem[];
  label: (value: string, block: Blockly.Block) => string;
  emptyText?: string;
  onChange?: (value: string, block: Blockly.Block) => void;
}

export class ApiField extends Blockly.Field {
  override EDITABLE = true;
  override SERIALIZABLE = true;
  CURSOR = 'pointer';

  constructor(private readonly opts: ApiFieldOptions, value = '') {
    super(value);
  }

  protected override showEditor_(): void {
    const block = this.getSourceBlock();
    if (!block) return;
    openPicker({
      title: this.opts.title,
      items: this.opts.items(block),
      current: this.getValue() ?? undefined,
      emptyText: this.opts.emptyText,
    }).then((v) => {
      if (v === null || v === this.getValue()) return;
      Blockly.Events.setGroup(true);
      this.setValue(v);
      this.opts.onChange?.(v, block);
      Blockly.Events.setGroup(false);
    });
  }

  protected override doClassValidation_(newValue?: unknown): string | null {
    return typeof newValue === 'string' ? newValue : null;
  }

  protected override getText_(): string {
    const v = this.getValue();
    const block = this.getSourceBlock();
    if (!v || !block) return `▼ ${this.opts.placeholder}`;
    return `▼ ${this.opts.label(v, block)}`;
  }
}
