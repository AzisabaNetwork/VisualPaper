// 複数行のテキストを書くダイアログ（config.yml の初期内容など）。

import { M } from '../i18n/messages';

export interface TextDialogOptions {
  title: string;
  value: string;
  help?: string;
  placeholder?: string;
}

/** 保存したら新しい文字列、閉じたら null。 */
export function openTextDialog(opts: TextDialogOptions): Promise<string | null> {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'picker-overlay';
    overlay.innerHTML = `
      <div class="picker text-dialog" role="dialog" aria-modal="true">
        <div class="picker-head"><div class="picker-title"></div></div>
        <p class="text-dialog-help"></p>
        <textarea class="text-dialog-area" spellcheck="false"></textarea>
        <div class="text-dialog-foot">
          <button class="secondary text-dialog-cancel">${M.common.cancel}</button>
          <button class="primary text-dialog-ok">${M.common.save}</button>
        </div>
      </div>`;
    document.body.append(overlay);
    (overlay.querySelector('.picker-title') as HTMLElement).textContent = opts.title;
    const help = overlay.querySelector('.text-dialog-help') as HTMLElement;
    if (opts.help) help.textContent = opts.help;
    else help.remove();
    const area = overlay.querySelector('textarea')!;
    area.value = opts.value;
    area.placeholder = opts.placeholder ?? '';

    const close = (v: string | null) => {
      overlay.remove();
      document.removeEventListener('keydown', onKey, true);
      resolve(v);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(null);
      } else if (e.key === 's' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        close(area.value);
      } else if (e.key === 'Tab' && document.activeElement === area) {
        // Tab で字下げ（YAML は空白 2 つ）
        e.preventDefault();
        area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end');
      }
    };
    document.addEventListener('keydown', onKey, true);
    overlay.querySelector('.text-dialog-cancel')!.addEventListener('click', () => close(null));
    overlay.querySelector('.text-dialog-ok')!.addEventListener('click', () => close(area.value));
    area.focus();
  });
}
