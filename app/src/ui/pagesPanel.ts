// 左の「ページ」一覧。ページごとに中の「〜のとき」ブロック（目次）も出す。

import { M } from '../i18n/messages';

export interface OutlineEntry {
  blockId: string;
  label: string;
  kind: 'event' | 'command' | 'lifecycle' | 'function' | 'other';
}

export interface PageView {
  id: string;
  name: string;
  count: number;
  outline: OutlineEntry[];
}

export interface PagesPanelHandlers {
  open(pageId: string): void;
  jump(pageId: string, blockId: string): void;
  add(): void;
  rename(pageId: string, name: string): void;
  remove(pageId: string): void;
  move(pageId: string, beforeId: string | null): void;
}

export class PagesPanel {
  private list: HTMLUListElement;
  private filter: HTMLInputElement;
  private last: { pages: PageView[]; active: string } = { pages: [], active: '' };

  constructor(root: HTMLElement, private readonly h: PagesPanelHandlers) {
    root.innerHTML = `
      <div class="pages-head">
        <span>${M.pages.title}</span>
        <button class="pages-add secondary" title="${M.pages.addTitle}">${M.pages.add}</button>
      </div>
      <input class="pages-filter" type="search" placeholder="${M.pages.filter}" />
      <ul class="pages-list"></ul>
      <div class="pages-foot">${M.pages.foot}</div>`;
    this.list = root.querySelector('.pages-list')!;
    this.filter = root.querySelector('.pages-filter')!;
    root.querySelector('.pages-add')!.addEventListener('click', () => h.add());
    this.filter.addEventListener('input', () => this.render(this.last.pages, this.last.active));
  }

  render(pages: PageView[], active: string) {
    this.last = { pages, active };
    const q = this.filter.value.trim().toLowerCase();
    this.list.innerHTML = '';
    for (const p of pages) {
      const outline = q ? p.outline.filter((o) => o.label.toLowerCase().includes(q)) : p.outline;
      if (q && !outline.length && !p.name.toLowerCase().includes(q)) continue;

      const li = document.createElement('li');
      li.className = 'page' + (p.id === active ? ' active' : '');
      li.draggable = true;

      const head = document.createElement('div');
      head.className = 'page-head';
      const name = document.createElement('span');
      name.className = 'page-name';
      name.textContent = p.name;
      name.title = M.pages.nameTitle;
      const count = document.createElement('span');
      count.className = 'page-count';
      count.textContent = String(p.count);
      count.title = M.pages.countTitle;
      const del = document.createElement('button');
      del.className = 'page-del';
      del.textContent = '×';
      del.title = M.pages.removeTitle;
      head.append(name, count, del);
      li.append(head);

      head.addEventListener('click', (e) => {
        if (e.target === del) return;
        this.h.open(p.id);
      });
      name.addEventListener('dblclick', () => this.startRename(name, p));
      del.addEventListener('click', () => this.h.remove(p.id));

      li.addEventListener('dragstart', (e) => {
        e.dataTransfer?.setData('text/vp-page', p.id);
        li.classList.add('dragging');
      });
      li.addEventListener('dragend', () => li.classList.remove('dragging'));
      li.addEventListener('dragover', (e) => {
        if (e.dataTransfer?.types.includes('text/vp-page')) {
          e.preventDefault();
          li.classList.add('drop');
        }
      });
      li.addEventListener('dragleave', () => li.classList.remove('drop'));
      li.addEventListener('drop', (e) => {
        li.classList.remove('drop');
        const id = e.dataTransfer?.getData('text/vp-page');
        if (id && id !== p.id) this.h.move(id, p.id);
      });

      if (outline.length) {
        const ul = document.createElement('ul');
        ul.className = 'outline';
        for (const o of outline) {
          const item = document.createElement('li');
          item.className = `outline-item outline-${o.kind}`;
          item.textContent = o.label;
          item.title = o.label;
          item.addEventListener('click', () => this.h.jump(p.id, o.blockId));
          ul.append(item);
        }
        li.append(ul);
      }
      this.list.append(li);
    }
    // 一番下に落とすと末尾へ
    const end = document.createElement('li');
    end.className = 'page-end';
    end.addEventListener('dragover', (e) => {
      if (e.dataTransfer?.types.includes('text/vp-page')) e.preventDefault();
    });
    end.addEventListener('drop', (e) => {
      const id = e.dataTransfer?.getData('text/vp-page');
      if (id) this.h.move(id, null);
    });
    this.list.append(end);
  }

  private startRename(el: HTMLElement, p: PageView) {
    const input = document.createElement('input');
    input.className = 'page-rename';
    input.value = p.name;
    el.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (commit: boolean) => {
      if (done) return;
      done = true;
      const v = input.value.trim();
      if (commit && v && v !== p.name) this.h.rename(p.id, v);
      else this.render(this.last.pages, this.last.active);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') finish(true);
      else if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
  }
}
