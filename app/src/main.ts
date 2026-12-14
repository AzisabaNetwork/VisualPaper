import * as Blockly from 'blockly/core';
import 'blockly/blocks';
import { setApi } from './api/current';
import { ApiRegistry, ApiVersion } from './api/registry';
import { registerApiBlocks } from './blocks/apiBlocks';
import { registerPaperBlocks } from './blocks/paperBlocks';
import { registerStructureBlocks } from './blocks/structure';
import { registerSlotBlock, syncSlotHints } from './blocks/slotHint';
import { registerProjectBlocks } from './blocks/projectBlocks';
import { defsFromJson, defsFromWorkspace, registerFunctionBlocks, setFunctionProvider, syncFunctionCalls } from './blocks/functionBlocks';
import { openTextDialog } from './ui/textDialog';
import { openProjectDialog } from './ui/projectDialog';
import { blockPageZoom, setupWheel } from './ui/wheel';
import { checkForUpdate } from './ui/updateNotice';
import { applyTheme, blocklyThemeFor, loadThemeChoice, ThemeChoice, watchSystemTheme } from './ui/theme';
import { toolboxFor } from './blocks/toolbox';
import { registerBuiltinGenerators } from './generator/builtins';
import { registerJavaBuiltinGenerators } from './generator/javaBuiltins';
import { Lang, LANGS, setLang } from './generator/lang';
import { buildSpec, DEFAULT_SETTINGS, generateMain, generateProjectFiles, PluginSettings, pluginYml, validateSettings } from './generator/project';
import { buildPlugin, exportProject, fileName, isDesktop, openProjectFile, saveProjectFile, syncLocale } from './desktop';
import { simpleName } from './api/registry';
import { jaEvent } from './i18n';
import { openPicker } from './ui/picker';
import { OutlineEntry, PagesPanel, PageView } from './ui/pagesPanel';
import { TEMPLATES } from './templates';
import { applyBlocklyMessages } from './i18n/blocklyMsg';
import { M } from './i18n/messages';
import { setUiLang, UI_LANGS, uiLang, UiLang } from './i18n/locale';

applyBlocklyMessages();
registerStructureBlocks();
registerApiBlocks();
registerPaperBlocks();
registerSlotBlock();
registerProjectBlocks();
registerFunctionBlocks();
registerBuiltinGenerators();
registerJavaBuiltinGenerators();

const STORAGE_KEY = 'visualpaper.project';

type BlocksState = { languageVersion?: number; blocks?: Blockly.serialization.blocks.State[] };
type VariablesState = object[];

/** ブロックを置く 1 枚のページ。大きなプロジェクトは機能ごとにページを分ける。 */
/** 入れ口の案内と、処理（関数）の呼び出しの形を合わせる。 */
function syncWorkspace() {
  syncSlotHints(workspace);
  syncFunctionCalls(workspace);
}

interface Page {
  id: string;
  name: string;
  blocks: BlocksState | null;
}

interface SavedProject {
  settings: PluginSettings;
  paper: string;
  pages?: Page[];
  activePage?: string;
  /** 変数は全ページ共通 */
  variables?: VariablesState;
  /** 旧形式（ページが 1 枚だけだったころ） */
  workspace?: { blocks?: BlocksState; variables?: VariablesState } | null;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const statusEl = $('status');

/** index.html の文言を画面の言語にする。 */
function localizeHtml() {
  const A = M.app;
  document.documentElement.lang = uiLang;
  const text = (id: string, t: string, title?: string) => {
    $(id).textContent = t;
    if (title !== undefined) $(id).title = title;
  };
  text('btn-file', A.fileMenu, A.fileMenuTitle);
  const menu: Record<string, string> = { new: A.newProject, open: A.open, save: M.common.save, saveAs: A.saveAs };
  for (const b of $('file-menu').querySelectorAll<HTMLButtonElement>('button[data-act]')) {
    const kbd = b.querySelector('kbd');
    b.textContent = menu[b.dataset.act ?? ''] ?? b.textContent;
    if (kbd) b.append(kbd);
  }
  $('btn-project').title = A.projectTitle;
  text('btn-template', A.template);
  $('btn-config').title = A.configTitle;
  text('btn-export', A.export);
  text('btn-build', A.build);
  text('btn-view', A.viewMenu, A.viewMenuTitle);
  text('view-theme-label', A.theme);
  const themes: Record<string, string> = { system: A.themeSystem, light: A.themeLight, dark: A.themeDark };
  for (const b of $('view-menu').querySelectorAll<HTMLButtonElement>('button[data-theme]')) b.textContent = themes[b.dataset.theme ?? ''] ?? b.textContent;
  text('view-lang-label', A.language, A.languageTitle);
  const empty = $('empty-text');
  empty.textContent = A.emptyHint[0];
  for (const line of A.emptyHint.slice(1)) empty.append(document.createElement('br'), line);
  text('btn-template-empty', A.startFromTemplate);
  text('btn-copy', A.copy);
  text('log-title', A.buildLog);
  text('btn-log-close', A.close);

  for (const [value, label] of Object.entries(UI_LANGS)) {
    const b = document.createElement('button');
    b.role = 'menuitemradio';
    b.dataset.lang = value;
    b.textContent = label;
    b.setAttribute('aria-checked', String(value === uiLang));
    b.addEventListener('click', () => {
      if (value === uiLang) return;
      // 読み込み直す前に今の状態を保存しておく
      if (workspace) save();
      setUiLang(value as UiLang);
    });
    $('view-langs').append(b);
  }
}
localizeHtml();

let workspace: Blockly.WorkspaceSvg;
let versions: ApiVersion[] = [];
let current: ApiVersion;
let settings: PluginSettings = { ...DEFAULT_SETTINGS };
let pages: Page[] = [];
let activePage = '';
let variables: VariablesState = [];
let panel: PagesPanel;

const newId = () => Math.random().toString(36).slice(2, 10);
const pageOf = (id: string) => pages.find((p) => p.id === id);

function load(): SavedProject | null {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
  } catch {
    return null;
  }
}

/** 表示中のページの中身を pages に書き戻す。 */
function captureActive() {
  if (!pageOf(activePage)) return;
  const state = Blockly.serialization.workspaces.save(workspace) as { blocks?: BlocksState; variables?: VariablesState };
  const page = pageOf(activePage);
  if (page) page.blocks = state.blocks ?? null;
  variables = state.variables ?? [];
}

function projectData(): SavedProject {
  captureActive();
  return { settings, paper: current.label, pages, activePage, variables };
}

function save() {
  if (replacing) return;
  const json = JSON.stringify(projectData());
  localStorage.setItem(STORAGE_KEY, json);
  updateTitle(json);
}

// ---------------- ファイルへの保存・読み込み ----------------

/** 最後にファイルへ保存した（または開いた）ときの、ファイルの場所と中身。 */
const FILE_KEY = 'visualpaper.file';
const FILE_FORMAT = 'visualpaper-project';
interface FileState {
  path: string;
  /** そのときの projectData() の JSON（変更があるかの判定用） */
  snapshot: string;
}
let fileState: FileState | null = null;
/** 別のプロジェクトに入れ替え中（再読み込みまで自動保存しない） */
let replacing = false;

function loadFileState(): FileState | null {
  try {
    return JSON.parse(localStorage.getItem(FILE_KEY) ?? 'null');
  } catch {
    return null;
  }
}

function setFileState(st: FileState | null) {
  fileState = st;
  if (st) localStorage.setItem(FILE_KEY, JSON.stringify(st));
  else localStorage.removeItem(FILE_KEY);
  updateTitle();
}

/** ファイルに保存していない変更があるか。 */
function isDirty(json = JSON.stringify(projectData())): boolean {
  if (fileState) return fileState.snapshot !== json;
  // まだファイルに保存したことがない：ブロックが 1 つでもあれば「未保存」
  return pages.some((p) => (p.blocks?.blocks?.length ?? 0) > 0) || workspace.getTopBlocks(false).length > 0;
}

function updateTitle(json?: string) {
  if (!workspace) return;
  const name = fileState ? fileName(fileState.path) : M.app.unsavedFile;
  document.title = `${isDirty(json) ? '● ' : ''}${name} - VisualPaper`;
}

async function saveToFile(saveAs: boolean) {
  const data = projectData();
  const json = JSON.stringify(data);
  const content = JSON.stringify({ format: FILE_FORMAT, formatVersion: 1, ...data }, null, 2) + '\n';
  try {
    const path = await saveProjectFile(content, saveAs || !isDesktop() ? null : (fileState?.path ?? null), settings.name);
    if (!path) return;
    setFileState({ path, snapshot: json });
    setStatus(M.app.saved(fileName(path)));
  } catch (e) {
    alert(M.app.saveFailed(e));
  }
}

/** 今の作業を捨ててよいか確かめる。 */
function confirmDiscard(message: string): boolean {
  if (!isDirty()) return true;
  return confirm(message);
}

/** 保存データを入れ替えて読み込み直す（起動時と同じ流れで復元する）。 */
function replaceProject(data: SavedProject | null, file: FileState | null) {
  replacing = true;
  if (data) localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  else localStorage.removeItem(STORAGE_KEY);
  if (file) localStorage.setItem(FILE_KEY, JSON.stringify(file));
  else localStorage.removeItem(FILE_KEY);
  location.reload();
}

async function openFromFile() {
  if (!confirmDiscard(M.app.discardOpen)) return;
  let picked: { path: string; content: string } | null;
  try {
    picked = await openProjectFile();
  } catch (e) {
    alert(M.app.openFailed(e));
    return;
  }
  if (!picked) return;
  let raw: Partial<SavedProject> & { format?: string; formatVersion?: number };
  try {
    raw = JSON.parse(picked.content);
  } catch {
    alert(M.app.notJson);
    return;
  }
  if (raw.format !== FILE_FORMAT || !raw.settings || !Array.isArray(raw.pages)) {
    alert(M.app.notProject);
    return;
  }
  if ((raw.formatVersion ?? 1) > 1) {
    alert(M.app.tooNew);
    return;
  }
  const data: SavedProject = {
    settings: { ...DEFAULT_SETTINGS, ...raw.settings },
    paper: raw.paper ?? current.label,
    pages: raw.pages,
    activePage: raw.activePage,
    variables: raw.variables ?? [],
  };
  if (!versions.some((v) => v.label === data.paper)) {
    alert(M.app.paperUnavailable(data.paper, versions[versions.length - 1].label));
  }
  // 開いた直後は「変更なし」。起動時の復元と同じ形で比べるため、スナップショットは読み込み後に取り直す
  replaceProject(data, { path: isDesktop() ? picked.path : '', snapshot: '' });
}

function newProject() {
  if (!confirmDiscard(M.app.discardNew)) return;
  replaceProject(null, null);
}

/** 「表示」メニュー（テーマ・画面の言語）。 */
function setupViewMenu(getTheme: () => ThemeChoice, setTheme: (c: ThemeChoice) => void) {
  const menu = $('view-menu');
  const mark = () => {
    for (const b of menu.querySelectorAll<HTMLButtonElement>('button[data-theme]')) b.setAttribute('aria-checked', String(b.dataset.theme === getTheme()));
  };
  mark();
  $('btn-view').addEventListener('click', (e) => {
    e.stopPropagation();
    menu.classList.toggle('hidden');
  });
  document.addEventListener('click', () => menu.classList.add('hidden'));
  menu.addEventListener('click', (e) => {
    const theme = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-theme]')?.dataset.theme;
    if (theme) {
      setTheme(theme as ThemeChoice);
      mark();
    }
    menu.classList.add('hidden');
  });
}

function setupFileMenu() {
  const menu = $('file-menu');
  const close = () => menu.classList.add('hidden');
  $('btn-file').addEventListener('click', (e) => {
    e.stopPropagation();
    menu.classList.toggle('hidden');
  });
  document.addEventListener('click', close);
  menu.addEventListener('click', (e) => {
    const act = (e.target as HTMLElement).closest('button')?.dataset.act;
    close();
    if (act === 'new') newProject();
    if (act === 'open') void openFromFile();
    if (act === 'save') void saveToFile(false);
    if (act === 'saveAs') void saveToFile(true);
  });
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === 's') {
      e.preventDefault();
      void saveToFile(e.shiftKey);
    } else if (k === 'o') {
      e.preventDefault();
      void openFromFile();
    }
  });
}

/** ページを開く（今のページは保存してから入れ替える）。 */
function openPage(id: string, focusBlock?: string) {
  if (id !== activePage) {
    captureActive();
    activePage = id;
    const page = pageOf(id);
    workspace.clear();
    try {
      Blockly.serialization.workspaces.load({ blocks: page?.blocks ?? undefined, variables } as object, workspace);
    } catch (e) {
      console.error(e);
      setStatus(M.app.pageLoadFailed);
    }
    workspace.clearUndo();
    syncWorkspace();
    const first = workspace.getTopBlocks(true)[0];
    if (!focusBlock && first) workspace.scroll(-first.getRelativeToSurfaceXY().x * workspace.scale + 40, -first.getRelativeToSurfaceXY().y * workspace.scale + 40);
    save();
  }
  if (focusBlock) {
    const b = workspace.getBlockById(focusBlock);
    if (b) {
      workspace.centerOnBlock(focusBlock);
      (b as Blockly.BlockSvg).select();
    }
  }
  renderPanel();
}

/** 全ページのブロックを 1 つにまとめた、画面に出さないワークスペース（コード生成用）。 */
function withAllPages<T>(fn: (ws: Blockly.Workspace) => T): T {
  captureActive();
  const ws = new Blockly.Workspace();
  try {
    Blockly.Events.disable();
    const blocks = pages.flatMap((p) => p.blocks?.blocks ?? []);
    Blockly.serialization.workspaces.load({ blocks: { languageVersion: 0, blocks }, variables } as object, ws);
  } finally {
    Blockly.Events.enable();
  }
  try {
    return fn(ws);
  } finally {
    ws.dispose();
  }
}

function outlineOf(page: Page): OutlineEntry[] {
  const out: OutlineEntry[] = [];
  for (const b of page.blocks?.blocks ?? []) {
    const f = (b.fields ?? {}) as Record<string, string>;
    const off = b.enabled === false || (b as { disabledReasons?: string[] }).disabledReasons?.length ? M.app.outlineDisabled : '';
    if (!b.id) continue;
    if (b.type === 'vp_event') {
      const ev = f.EVENT;
      out.push({ blockId: b.id, kind: 'event', label: (ev ? jaEvent(ev)?.name ?? simpleName(ev) : M.app.outlineNoEvent) + off });
    } else if (b.type === 'vp_command') {
      out.push({ blockId: b.id, kind: 'command', label: `/${f.NAME ?? ''}` + off });
    } else if (b.type === 'vp_on_enable') {
      out.push({ blockId: b.id, kind: 'lifecycle', label: M.app.outlineEnable + off });
    } else if (b.type === 'vp_on_disable') {
      out.push({ blockId: b.id, kind: 'lifecycle', label: M.app.outlineDisable + off });
    } else if (b.type === 'vp_function') {
      out.push({ blockId: b.id, kind: 'function', label: M.app.outlineFunction(f.NAME ?? '') + off });
    } else if (b.type === 'vp_permission') {
      out.push({ blockId: b.id, kind: 'other', label: M.app.outlinePermission(f.NAME ?? '') + off });
    }
  }
  return out;
}

/** テンプレートを選んで置く。今のページが空ならそこに、そうでなければ新しいページに置く。 */
async function useTemplate() {
  const id = await openPicker({
    title: M.app.pickTemplate,
    noDeprecatedToggle: true,
    items: TEMPLATES.map((t) => ({ id: t.id, title: t.title, subtitle: M.app.templateUses(t.points), description: t.description })),
  });
  const t = TEMPLATES.find((x) => x.id === id);
  if (!t) return;
  if (t.configYml) {
    const firstKey = t.configYml.match(/^([\w-]+):/m)?.[1];
    const cur = settings.configYml.trim();
    if (!cur) settings = { ...settings, configYml: t.configYml };
    else if (firstKey && !new RegExp(`^${firstKey}:`, 'm').test(cur)) settings = { ...settings, configYml: `${cur}\n\n${t.configYml}` };
    updateConfigButton();
  }
  if (workspace.getTopBlocks(false).length === 0) {
    Blockly.Events.setGroup(true);
    try {
      for (const b of t.blocks()) Blockly.serialization.blocks.append(b, workspace);
    } finally {
      Blockly.Events.setGroup(false);
    }
    syncWorkspace();
  } else {
    captureActive();
    const page = addPage(pages.some((p) => p.name === t.title) ? uniquePageName(t.title) : t.title);
    page.blocks = { languageVersion: 0, blocks: t.blocks() };
    openPage(page.id);
  }
  // 大きさの違うブロックが重ならないよう、縦に並べ直す
  workspace.cleanUp();
  workspace.scroll(0, 0);
  setStatus(M.app.templatePlaced(t.title));
  refreshCode();
}

function updateConfigButton() {
  $('btn-config').classList.toggle('has-content', !!settings.configYml.trim());
}

function updateEmptyHint() {
  $('empty-hint').classList.toggle('hidden', workspace.getTopBlocks(false).length > 0);
}

function renderPanel() {
  updateEmptyHint();
  const views: PageView[] = pages.map((p) => ({ id: p.id, name: p.name, count: p.blocks?.blocks?.length ?? 0, outline: outlineOf(p) }));
  panel.render(views, activePage);
}

function uniquePageName(base: string): string {
  let n = pages.length + 1;
  let name = `${base} ${n}`;
  while (pages.some((p) => p.name === name)) name = `${base} ${++n}`;
  return name;
}

function addPage(name = uniquePageName(M.app.pageBase)): Page {
  const page: Page = { id: newId(), name, blocks: null };
  pages.push(page);
  return page;
}

/** ブロック（とその下につながっているブロック）を別のページへ移す。 */
async function moveBlockToPage(block: Blockly.BlockSvg) {
  const others = pages.filter((p) => p.id !== activePage);
  const NEW = '__new__';
  const id = await openPicker({
    title: M.app.pickPage,
    noDeprecatedToggle: true,
    items: [
      ...others.map((p) => ({ id: p.id, title: p.name, subtitle: M.app.groups(p.blocks?.blocks?.length ?? 0) })),
      { id: NEW, title: M.app.newPageAndMove, subtitle: '' },
    ],
  });
  if (!id || block.isDisposed()) return;
  const target = id === NEW ? addPage() : pageOf(id);
  if (!target) return;
  captureActive();
  const state = Blockly.serialization.blocks.save(block, { addCoordinates: true }) as Blockly.serialization.blocks.State | null;
  if (!state) return;
  const list = target.blocks?.blocks ?? [];
  const maxY = list.reduce((m, b) => Math.max(m, b.y ?? 0), -Infinity);
  state.x = 40;
  state.y = Number.isFinite(maxY) ? maxY + 400 : 40;
  target.blocks = { languageVersion: 0, blocks: [...list, state] };
  block.dispose(false);
  save();
  renderPanel();
  setStatus(M.app.moved(target.name));
}

function registerContextMenu() {
  const reg = Blockly.ContextMenuRegistry.registry;
  if (reg.getItem('vp_move_page')) return;
  reg.register({
    id: 'vp_move_page',
    scopeType: Blockly.ContextMenuRegistry.ScopeType.BLOCK,
    weight: 100,
    displayText: M.app.moveToPage,
    preconditionFn: (scope) => (scope.block && !scope.block.isShadow() && !scope.block.isInFlyout ? 'enabled' : 'hidden'),
    callback: (scope) => {
      if (scope.block) void moveBlockToPage(scope.block);
    },
  });
}

function setStatus(text: string) {
  statusEl.textContent = text;
  statusEl.title = text;
}

async function useVersion(v: ApiVersion) {
  setStatus(M.app.loadingApi(v.label));
  const registry = await ApiRegistry.load(v);
  setApi(registry);
  current = v;
  setStatus(M.app.apiLoaded(v.label, v.javaVersion, Object.keys(registry.classes).length));
}

function refreshCode() {
  const panel = $('code-panel');
  if (panel.classList.contains('hidden')) return;
  try {
    $('code').textContent = withAllPages((ws) => generateMain(ws, settings));
  } catch (e) {
    $('code').textContent = M.app.codeFailed(e);
  }
}

/** 上のバーのプロジェクト名の表示。 */
function updateProjectChip() {
  $('chip-name').textContent = settings.name;
  $('chip-meta').textContent = `${settings.version} · Paper ${current.label} · ${LANGS[settings.language].name}`;
}

/** Paper のバージョンを切り替え、今のページをそのバージョンの API で読み直す。 */
async function changeVersion(label: string) {
  if (label === current.label) return;
  captureActive();
  await useVersion(versions.find((v) => v.label === label)!);
  const keep = activePage;
  activePage = '';
  openPage(keep);
}

/** プロジェクト設定の画面を開き、保存されたら反映する。 */
async function openSettings(mode: 'new' | 'edit') {
  const r = await openProjectDialog({
    mode,
    settings,
    paper: current.label,
    versions,
    preview: (s, paper) =>
      withAllPages((ws) => pluginYml(s, versions.find((v) => v.label === paper) ?? current, ws)),
  });
  if (!r) return false;
  const prevLang = settings.language;
  settings = r.settings;
  await changeVersion(r.paper);
  if (settings.language !== prevLang) changeLanguage(settings.language);
  save();
  updateProjectChip();
  refreshCode();
  setStatus(M.app.settingsSaved);
  return true;
}

/** 出力する言語を切り替える（ツールボックスとブロックの表示を作り直す）。 */
function changeLanguage(l: Lang) {
  setLang(l);
  workspace.updateToolbox(toolboxFor(l));
  captureActive();
  const keep = activePage;
  activePage = '';
  openPage(keep);
  updateLangLabels();
}

/** 言語に合わせてボタンやコード欄の表示を変える。 */
function updateLangLabels() {
  const l = LANGS[settings.language];
  const hidden = $('code-panel').classList.contains('hidden');
  $('btn-code').textContent = hidden ? M.app.showCode(l.name) : M.app.hideCode(l.name);
  $('code-title').textContent = M.app.preview(l.mainFile);
}

async function main() {
  await syncLocale().catch((e) => console.error(e));
  versions = await ApiRegistry.listVersions();
  const saved = load();
  if (saved) settings = { ...DEFAULT_SETTINGS, ...saved.settings };
  if (!(settings.language in LANGS)) settings.language = DEFAULT_SETTINGS.language;
  setLang(settings.language);
  const initial = versions.find((v) => v.label === saved?.paper) ?? versions[versions.length - 1];
  await useVersion(initial);

  // テーマは描画の前に当てておく（ちらつかないように）
  let themeChoice: ThemeChoice = loadThemeChoice();
  applyTheme(themeChoice);

  workspace = Blockly.inject('blockly', {
    toolbox: toolboxFor(settings.language),
    theme: blocklyThemeFor(themeChoice),
    grid: { spacing: 24, length: 3, colour: '#e2e8f0', snap: true },
    // ホイール・ピンチは setupWheel で扱う（スクロールで移動、ピンチ / Ctrl+ホイールで拡大）
    zoom: { controls: true, wheel: false, startScale: 0.9 },
    trashcan: true,
    renderer: 'zelos',
    move: { scrollbars: true, drag: true, wheel: false },
  });
  setupWheel(workspace);
  blockPageZoom();

  setupViewMenu(() => themeChoice, (c) => {
    themeChoice = c;
    applyTheme(themeChoice, workspace);
  });
  watchSystemTheme(() => themeChoice, workspace);

  updateProjectChip();
  updateLangLabels();
  $('btn-project').addEventListener('click', () => void openSettings('edit'));

  if (import.meta.env.DEV) {
    // 開発時の確認用
    (window as unknown as Record<string, unknown>).__vp = {
      Blockly,
      workspace,
      generateProjectFiles,
      settings: () => settings,
      openSettings,
      version: () => current,
      pages: () => pages,
      openPage,
      code: () => withAllPages((ws) => generateMain(ws, settings)),
      templates: TEMPLATES,
      generateMain,
    };
  }

  // ページ（旧形式の保存データは 1 枚目のページにする）
  if (saved?.pages?.length) {
    pages = saved.pages;
    variables = saved.variables ?? [];
  } else {
    pages = [{ id: newId(), name: M.app.firstPage, blocks: saved?.workspace?.blocks ?? null }];
    variables = saved?.workspace?.variables ?? [];
  }
  const startPage = pageOf(saved?.activePage ?? '')?.id ?? pages[0].id;

  // 処理（関数）の定義は全ページから集める（表示中のページはワークスペースから）
  setFunctionProvider(() => [
    ...pages.filter((p) => p.id !== activePage).flatMap((p) => defsFromJson(p.blocks?.blocks)),
    ...defsFromWorkspace(workspace),
  ]);
  registerContextMenu();
  panel = new PagesPanel($('pages'), {
    open: (id) => openPage(id),
    jump: (id, blockId) => openPage(id, blockId),
    add: () => {
      const p = addPage();
      openPage(p.id);
      refreshCode();
    },
    rename: (id, name) => {
      const p = pageOf(id);
      if (p) p.name = name;
      save();
      renderPanel();
    },
    remove: (id) => {
      const p = pageOf(id);
      if (!p) return;
      if (pages.length === 1) {
        alert(M.app.cannotRemoveLastPage);
        return;
      }
      captureActive();
      const n = p.blocks?.blocks?.length ?? 0;
      if (n && !confirm(M.app.confirmRemovePage(p.name, n))) return;
      pages = pages.filter((x) => x !== p);
      if (activePage === id) {
        activePage = '';
        openPage(pages[0].id);
      } else {
        save();
        renderPanel();
      }
      refreshCode();
    },
    move: (id, beforeId) => {
      const p = pageOf(id);
      if (!p) return;
      pages = pages.filter((x) => x !== p);
      const at = beforeId ? pages.findIndex((x) => x.id === beforeId) : -1;
      if (at < 0) pages.push(p);
      else pages.splice(at, 0, p);
      save();
      renderPanel();
      refreshCode();
    },
  });
  openPage(startPage);
  // ファイルから開いた直後なら、今の状態を「保存済み」とする（ブラウザ版はパスを持たない）
  fileState = loadFileState();
  if (fileState && !fileState.snapshot) {
    setFileState(fileState.path ? { path: fileState.path, snapshot: JSON.stringify(projectData()) } : null);
    setStatus(fileState ? M.app.opened(fileName(fileState.path)) : M.app.openedProject);
  }
  updateTitle();
  setupFileMenu();
  workspace.addChangeListener((e) => {
    if (!e.isUiEvent) syncWorkspace();
  });

  let timer: number | undefined;
  workspace.addChangeListener((e) => {
    if (e.isUiEvent || workspace.isDragging()) return;
    save();
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      refreshCode();
      renderPanel();
    }, 300);
  });

  $('btn-code').addEventListener('click', () => {
    const panel = $('code-panel');
    panel.classList.toggle('hidden');
    updateLangLabels();
    Blockly.svgResize(workspace);
    refreshCode();
  });

  $('btn-template').addEventListener('click', () => void useTemplate());
  $('btn-config').addEventListener('click', async () => {
    const v = await openTextDialog({
      title: M.app.configDialogTitle,
      value: settings.configYml,
      help: M.app.configDialogHelp(settings.name),
      placeholder: M.app.configDialogPlaceholder,
    });
    if (v === null) return;
    settings = { ...settings, configYml: v };
    save();
    refreshCode();
    updateConfigButton();
  });
  updateConfigButton();
  $('btn-template-empty').addEventListener('click', () => void useTemplate());

  $('btn-copy').addEventListener('click', () => navigator.clipboard.writeText($('code').textContent ?? ''));

  const log = (line: string) => {
    const el = $('log');
    el.textContent += line + '\n';
    el.scrollTop = el.scrollHeight;
  };
  const openLog = () => {
    $('log').textContent = '';
    $('log-panel').classList.remove('hidden');
    Blockly.svgResize(workspace);
  };
  $('btn-log-close').addEventListener('click', () => {
    $('log-panel').classList.add('hidden');
    Blockly.svgResize(workspace);
  });

  const run = async (kind: 'export' | 'build') => {
    if (Object.keys(validateSettings(settings)).length) {
      setStatus(M.app.fixSettings);
      if (!(await openSettings('edit'))) return;
      if (Object.keys(validateSettings(settings)).length) return;
    }
    if (!isDesktop()) {
      alert(M.app.desktopOnly);
      return;
    }
    const files = withAllPages((ws) => generateProjectFiles(ws, settings, current));
    openLog();
    const buttons = [$<HTMLButtonElement>('btn-export'), $<HTMLButtonElement>('btn-build')];
    buttons.forEach((b) => (b.disabled = true));
    try {
      if (kind === 'export') {
        const dir = await exportProject(settings.name, files);
        log(M.app.exported(dir));
      } else {
        const jar = await buildPlugin(files, buildSpec(settings, current), log);
        log(`\n${M.app.buildSucceeded(jar)}`);
      }
    } catch (e) {
      log(`\n✘ ${e}`);
    } finally {
      buttons.forEach((b) => (b.disabled = false));
    }
  };
  $('btn-export').addEventListener('click', () => run('export'));
  $('btn-build').addEventListener('click', () => run('build'));

  void checkForUpdate(statusEl);

  // 初めて開いたときは、まずプラグインの名前などを決めてもらう
  if (!saved) {
    save();
    void openSettings('new');
  }
}

main().catch((e) => {
  console.error(e);
  setStatus(M.app.startFailed(e));
});
