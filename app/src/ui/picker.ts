// 検索つきの選択ダイアログ（イベント・クラス・メソッドなどを選ぶ）。

import { M } from '../i18n/messages';

export interface PickerItem {
  id: string;
  title: string;          // 一番大きく出す名前（日本語名があればそれ）
  subtitle?: string;      // 英語名・シグネチャなど
  description?: string;   // 説明文
  badge?: string;         // 「キャンセル可」「非推奨」など
  deprecated?: boolean;
  searchText?: string;    // 追加の検索対象
}

export interface PickerOptions {
  title: string;
  items: PickerItem[];
  current?: string;
  emptyText?: string;
  /** 「非推奨も表示」を出さない（非推奨という考えがない一覧用） */
  noDeprecatedToggle?: boolean;
}

const MAX_SHOWN = 300;

export function openPicker(opts: PickerOptions): Promise<string | null> {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'picker-overlay';
    overlay.innerHTML = `
      <div class="picker" role="dialog" aria-modal="true">
        <div class="picker-head">
          <div class="picker-title"></div>
          <input class="picker-search" type="search" placeholder="${M.picker.search}" />
          <label class="picker-dep"><input type="checkbox" /> ${M.picker.showDeprecated}</label>
        </div>
        <div class="picker-body">
          <ul class="picker-list"></ul>
          <div class="picker-detail"></div>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const titleEl = overlay.querySelector('.picker-title') as HTMLElement;
    const search = overlay.querySelector('.picker-search') as HTMLInputElement;
    const depBox = overlay.querySelector('.picker-dep input') as HTMLInputElement;
    const list = overlay.querySelector('.picker-list') as HTMLUListElement;
    const detail = overlay.querySelector('.picker-detail') as HTMLElement;
    titleEl.textContent = opts.title;
    if (opts.noDeprecatedToggle) (overlay.querySelector('.picker-dep') as HTMLElement).remove();

    let shown: PickerItem[] = [];
    let active = 0;

    const close = (value: string | null) => {
      overlay.remove();
      document.removeEventListener('keydown', onKey, true);
      resolve(value);
    };

    const showDetail = (item: PickerItem | undefined) => {
      detail.innerHTML = '';
      if (!item) return;
      const h = document.createElement('h3');
      h.textContent = item.title;
      const sub = document.createElement('code');
      sub.textContent = item.subtitle ?? '';
      const p = document.createElement('p');
      p.textContent = item.description ?? M.picker.noDescription;
      detail.append(h, sub, p);
      if (item.badge) {
        const b = document.createElement('div');
        b.className = 'picker-badge';
        b.textContent = item.badge;
        detail.append(b);
      }
    };

    const render = () => {
      const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
      const matches = opts.items.filter((it) => {
        if (it.deprecated && !depBox.checked) return false;
        const hay = `${it.title} ${it.subtitle ?? ''} ${it.searchText ?? ''} ${it.description ?? ''}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      });
      shown = matches.slice(0, MAX_SHOWN);
      list.innerHTML = '';
      if (!shown.length) {
        const li = document.createElement('li');
        li.className = 'picker-empty';
        li.textContent = opts.emptyText ?? M.picker.notFound;
        list.append(li);
        showDetail(undefined);
        return;
      }
      shown.forEach((it, i) => {
        const li = document.createElement('li');
        li.className = 'picker-item' + (it.deprecated ? ' deprecated' : '');
        const t = document.createElement('div');
        t.className = 'picker-item-title';
        t.textContent = it.title;
        const s = document.createElement('div');
        s.className = 'picker-item-sub';
        s.textContent = it.subtitle ?? '';
        li.append(t, s);
        li.addEventListener('mouseenter', () => setActive(i));
        li.addEventListener('click', () => close(it.id));
        list.append(li);
      });
      if (matches.length > MAX_SHOWN) {
        const li = document.createElement('li');
        li.className = 'picker-empty';
        li.textContent = M.picker.more(matches.length - MAX_SHOWN);
        list.append(li);
      }
      const cur = shown.findIndex((it) => it.id === opts.current);
      setActive(cur >= 0 ? cur : 0);
    };

    const setActive = (i: number) => {
      active = Math.max(0, Math.min(i, shown.length - 1));
      list.querySelectorAll('.picker-item').forEach((el, idx) => el.classList.toggle('active', idx === active));
      (list.querySelectorAll('.picker-item')[active] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' });
      showDetail(shown[active]);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(null);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive(active + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive(active - 1);
      } else if (e.key === 'Enter' && shown[active]) {
        e.preventDefault();
        close(shown[active].id);
      }
    };

    document.addEventListener('keydown', onKey, true);
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) close(null);
    });
    search.addEventListener('input', render);
    depBox.addEventListener('change', render);
    render();
    search.focus();
  });
}
