// プロジェクト設定（plugin.yml の名前・作者・説明などをまとめて決める画面）。
// 左に入力欄、右にできあがる plugin.yml をそのまま見せる。初回起動時は「新しいプラグイン」として出す。

import { ApiVersion } from '../api/registry';
import { PluginSettings, validateSettings } from '../generator/project';
import { M } from '../i18n/messages';

export interface ProjectDialogResult {
  settings: PluginSettings;
  paper: string;
}

export interface ProjectDialogOptions {
  mode: 'new' | 'edit';
  settings: PluginSettings;
  paper: string;
  versions: ApiVersion[];
  /** 右側に出す plugin.yml */
  preview: (settings: PluginSettings, paper: string) => string;
}

type Key = keyof PluginSettings;

interface FieldDef {
  key: Key;
  label: string;
  hint?: string;
  placeholder?: string;
  required?: boolean;
  multiline?: boolean;
  options?: [string, string][];
}

const P = M.project;

const SECTIONS: { title: string; fields: FieldDef[]; advanced?: boolean }[] = [
  {
    title: P.sectionBasic,
    fields: [
      { key: 'name', label: P.name, required: true, placeholder: 'MyPlugin', hint: P.nameHint },
      { key: 'version', label: P.version, required: true, placeholder: '1.0.0' },
      {
        key: 'packageName',
        label: P.packageName,
        required: true,
        placeholder: 'net.azisaba.myplugin',
        hint: P.packageHint,
      },
      {
        key: 'language',
        label: P.language,
        options: [
          ['kotlin', P.kotlinRecommended],
          ['java', 'Java'],
        ],
        hint: P.languageHint,
      },
    ],
  },
  {
    title: P.sectionAbout,
    fields: [
      { key: 'description', label: P.description, multiline: true, placeholder: P.descriptionPlaceholder },
      { key: 'author', label: P.author, placeholder: 'Alex, Steve', hint: P.authorHint },
      { key: 'website', label: P.website, placeholder: 'https://github.com/AzisabaNetwork/MyPlugin' },
    ],
  },
  {
    title: P.sectionLoad,
    advanced: true,
    fields: [
      {
        key: 'load',
        label: P.load,
        options: [
          ['POSTWORLD', P.loadPostWorld],
          ['STARTUP', P.loadStartup],
        ],
      },
      { key: 'prefix', label: P.prefix, placeholder: P.prefixPlaceholder, hint: P.prefixHint },
      { key: 'depend', label: P.depend, placeholder: 'LuckPerms, Vault', hint: P.dependHint },
      { key: 'softDepend', label: P.softDepend, placeholder: 'PlaceholderAPI', hint: P.softDependHint },
      { key: 'loadBefore', label: P.loadBefore, placeholder: 'Essentials', hint: P.loadBeforeHint },
    ],
  },
];

/** プラグイン名からパッケージの最後を作る（MyPlugin → myplugin）。 */
const packagePart = (name: string) => name.toLowerCase().replace(/[^a-z0-9_]/g, '');

export function openProjectDialog(opts: ProjectDialogOptions): Promise<ProjectDialogResult | null> {
  return new Promise((resolve) => {
    let draft: PluginSettings = { ...opts.settings };
    let paper = opts.paper;
    const isNew = opts.mode === 'new';

    const overlay = document.createElement('div');
    overlay.className = 'picker-overlay';
    overlay.innerHTML = `
      <div class="picker project-dialog" role="dialog" aria-modal="true">
        <div class="picker-head">
          <div class="picker-title"></div>
          <div class="project-sub"></div>
        </div>
        <div class="project-body">
          <form class="project-form" novalidate></form>
          <div class="project-preview">
            <div class="project-preview-head">${P.preview}</div>
            <pre></pre>
          </div>
        </div>
        <div class="text-dialog-foot">
          <span class="project-error"></span>
          <button type="button" class="secondary project-cancel"></button>
          <button type="button" class="primary project-ok"></button>
        </div>
      </div>`;
    document.body.append(overlay);
    const q = <T extends Element>(sel: string) => overlay.querySelector(sel) as T;
    q<HTMLElement>('.picker-title').textContent = isNew ? P.newTitle : P.editTitle;
    q<HTMLElement>('.project-sub').textContent = isNew ? P.newSub : P.editSub;
    q<HTMLElement>('.project-cancel').textContent = isNew ? P.later : M.common.cancel;
    q<HTMLElement>('.project-ok').textContent = isNew ? P.create : M.common.save;
    const form = q<HTMLFormElement>('.project-form');
    const pre = q<HTMLElement>('.project-preview pre');
    const okBtn = q<HTMLButtonElement>('.project-ok');
    const errorSummary = q<HTMLElement>('.project-error');

    const inputs = new Map<Key, HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>();
    const errors = new Map<Key, HTMLElement>();

    const row = (labelText: string, control: HTMLElement, hint?: string, required?: boolean) => {
      const wrap = document.createElement('label');
      wrap.className = 'project-field';
      const lab = document.createElement('span');
      lab.className = 'project-label';
      lab.textContent = labelText;
      if (required) {
        const star = document.createElement('span');
        star.className = 'project-required';
        star.textContent = ' *';
        lab.append(star);
      }
      const err = document.createElement('span');
      err.className = 'project-field-error';
      wrap.append(lab, control);
      if (hint) {
        const h = document.createElement('span');
        h.className = 'project-hint';
        h.textContent = hint;
        wrap.append(h);
      }
      wrap.append(err);
      return { wrap, err };
    };

    for (const sec of SECTIONS) {
      const box = document.createElement(sec.advanced ? 'details' : 'fieldset');
      box.className = 'project-section';
      const title = document.createElement(sec.advanced ? 'summary' : 'legend');
      title.textContent = sec.title;
      box.append(title);
      // 依存などが既に書かれていれば最初から開いておく
      if (sec.advanced && sec.fields.some((f) => f.key !== 'load' && String(draft[f.key] ?? '').trim()))
        (box as HTMLDetailsElement).open = true;
      if (sec.advanced && draft.load === 'STARTUP') (box as HTMLDetailsElement).open = true;

      for (const f of sec.fields) {
        let control: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
        if (f.options) {
          control = document.createElement('select');
          for (const [v, l] of f.options) control.append(new Option(l, v));
        } else if (f.multiline) {
          control = document.createElement('textarea');
          control.rows = 2;
        } else {
          control = document.createElement('input');
          control.type = 'text';
          control.spellcheck = false;
        }
        if ('placeholder' in control && f.placeholder) control.placeholder = f.placeholder;
        control.value = String(draft[f.key] ?? '');
        control.name = f.key;
        const { wrap, err } = row(f.label, control, f.hint, f.required);
        inputs.set(f.key, control);
        errors.set(f.key, err);
        box.append(wrap);

        // Paper のバージョンは「基本」のバージョンの次に置く
        if (f.key === 'version') {
          const sel = document.createElement('select');
          for (const v of opts.versions) sel.append(new Option(M.common.argLabel(v.label, `Java ${v.javaVersion}`), v.label));
          sel.value = paper;
          sel.addEventListener('change', () => {
            paper = sel.value;
            update();
          });
          box.append(row(P.paperVersion, sel, P.paperVersionHint).wrap);
        }
      }
      form.append(box);
    }

    const update = () => {
      const errs = validateSettings(draft);
      for (const [k, el] of errors) {
        el.textContent = errs[k] ?? '';
        inputs.get(k)?.classList.toggle('invalid', !!errs[k]);
      }
      const n = Object.keys(errs).length;
      okBtn.disabled = n > 0;
      errorSummary.textContent = n ? P.errors(n) : '';
      pre.textContent = opts.preview(draft, paper);
    };

    for (const [key, el] of inputs) {
      el.addEventListener('input', () => {
        const before = draft;
        draft = { ...draft, [key]: key === 'load' ? el.value : el.value.trim() } as PluginSettings;
        // パッケージの最後がプラグイン名のままなら、名前に合わせて付け替える
        if (key === 'name') {
          const pkg = inputs.get('packageName')!;
          const segs = before.packageName.split('.');
          if (segs.length > 1 && segs[segs.length - 1] === packagePart(before.name) && packagePart(draft.name)) {
            segs[segs.length - 1] = packagePart(draft.name);
            draft = { ...draft, packageName: segs.join('.') };
            pkg.value = draft.packageName;
          }
        }
        update();
      });
    }

    const close = (ok: boolean) => {
      if (ok && okBtn.disabled) return;
      overlay.remove();
      document.removeEventListener('keydown', onKey, true);
      resolve(ok ? { settings: draft, paper } : null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(false);
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        close(true);
      }
    };
    document.addEventListener('keydown', onKey, true);
    q('.project-cancel').addEventListener('click', () => close(false));
    okBtn.addEventListener('click', () => close(true));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      close(true);
    });

    update();
    const first = inputs.get('name') as HTMLInputElement;
    first.focus();
    if (isNew) first.select();
  });
}
