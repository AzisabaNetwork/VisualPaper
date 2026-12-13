import * as Blockly from 'blockly/core';
import 'blockly/blocks';
import * as Ja from 'blockly/msg/ja';
import { setApi } from './api/current';
import { ApiRegistry, ApiVersion } from './api/registry';
import { registerApiBlocks } from './blocks/apiBlocks';
import { registerPaperBlocks } from './blocks/paperBlocks';
import { registerStructureBlocks } from './blocks/structure';
import { syncSlotHints } from './blocks/slotHint';
import { toolboxFor } from './blocks/toolbox';
import { registerBuiltinGenerators } from './generator/builtins';
import { registerJavaBuiltinGenerators } from './generator/javaBuiltins';
import { Lang, LANGS, setLang } from './generator/lang';
import { DEFAULT_SETTINGS, generateMain, generateProjectFiles, PluginSettings } from './generator/project';
import { buildPlugin, exportProject, isDesktop } from './desktop';

Blockly.setLocale(Ja as unknown as Record<string, string>);
registerStructureBlocks();
registerApiBlocks();
registerPaperBlocks();
registerBuiltinGenerators();
registerJavaBuiltinGenerators();

const STORAGE_KEY = 'visualpaper.project';

interface SavedProject {
  settings: PluginSettings;
  paper: string;
  workspace: object | null;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const statusEl = $('status');

let workspace: Blockly.WorkspaceSvg;
let versions: ApiVersion[] = [];
let current: ApiVersion;
let settings: PluginSettings = { ...DEFAULT_SETTINGS };

function load(): SavedProject | null {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
  } catch {
    return null;
  }
}

function save() {
  const data: SavedProject = {
    settings,
    paper: current.label,
    workspace: Blockly.serialization.workspaces.save(workspace),
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

function setStatus(text: string) {
  statusEl.textContent = text;
}

async function useVersion(v: ApiVersion) {
  setStatus(`Paper ${v.label} の API を読み込み中…`);
  const registry = await ApiRegistry.load(v);
  setApi(registry);
  current = v;
  setStatus(`Paper ${v.label}（Java ${v.javaVersion}） / クラス ${Object.keys(registry.classes).length} 個`);
}

function refreshCode() {
  const panel = $('code-panel');
  if (panel.classList.contains('hidden')) return;
  try {
    $('code').textContent = generateMain(workspace, settings);
  } catch (e) {
    $('code').textContent = `コードを作れませんでした:\n${e}`;
  }
}

/** ワークスペースを読み込み直す（ブロック上の表示や警告を今の設定で作り直す）。 */
function reloadWorkspace() {
  const state = Blockly.serialization.workspaces.save(workspace);
  workspace.clear();
  Blockly.serialization.workspaces.load(state, workspace);
}

/** 言語に合わせてボタンやコード欄の表示を変える。 */
function updateLangLabels() {
  const l = LANGS[settings.language];
  const hidden = $('code-panel').classList.contains('hidden');
  $('btn-code').textContent = `${l.name} を${hidden ? '表示' : '隠す'}`;
  $('code-title').textContent = `${l.mainFile}（プレビュー）`;
}

function bindSettings() {
  const fields: [keyof PluginSettings, string][] = [
    ['name', 'set-name'],
    ['packageName', 'set-package'],
    ['version', 'set-version'],
  ];
  for (const [key, id] of fields) {
    const input = $<HTMLInputElement>(id);
    input.value = settings[key];
    input.addEventListener('change', () => {
      settings = { ...settings, [key]: input.value.trim() || DEFAULT_SETTINGS[key] };
      input.value = settings[key];
      save();
      refreshCode();
    });
  }
}

function bindLanguage() {
  const select = $<HTMLSelectElement>('set-lang');
  select.value = settings.language;
  select.addEventListener('change', () => {
    settings = { ...settings, language: select.value as Lang };
    setLang(settings.language);
    workspace.updateToolbox(toolboxFor(settings.language));
    reloadWorkspace();
    updateLangLabels();
    save();
    refreshCode();
  });
}

// Java で出力するとき、パッケージ名に使えない予約語
const JAVA_KEYWORDS = new Set(
  ('abstract assert boolean break byte case catch char class const continue default do double else enum extends final ' +
    'finally float for goto if implements import instanceof int interface long native new package private protected ' +
    'public return short static strictfp super switch synchronized this throw throws transient try void volatile while ' +
    'true false null _').split(' '),
);

function validateSettings(): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(settings.name)) return '名前は英数字・_・- だけにしてください。';
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(settings.packageName)) return 'パッケージは com.example.myplugin のような形にしてください。';
  const reserved = settings.packageName.split('.').find((p) => JAVA_KEYWORDS.has(p));
  if (settings.language === 'java' && reserved) return `パッケージに「${reserved}」は使えません（Java の予約語です）。`;
  return null;
}

async function main() {
  versions = await ApiRegistry.listVersions();
  const saved = load();
  if (saved) settings = { ...DEFAULT_SETTINGS, ...saved.settings };
  if (!(settings.language in LANGS)) settings.language = DEFAULT_SETTINGS.language;
  setLang(settings.language);
  const initial = versions.find((v) => v.label === saved?.paper) ?? versions[versions.length - 1];
  await useVersion(initial);

  const select = $<HTMLSelectElement>('set-paper');
  for (const v of versions) {
    const opt = document.createElement('option');
    opt.value = v.label;
    opt.textContent = `${v.label}（Java ${v.javaVersion}）`;
    select.append(opt);
  }
  select.value = current.label;
  select.addEventListener('change', async () => {
    const state = Blockly.serialization.workspaces.save(workspace);
    await useVersion(versions.find((v) => v.label === select.value)!);
    workspace.clear();
    Blockly.serialization.workspaces.load(state, workspace);
    save();
    refreshCode();
  });

  bindSettings();
  bindLanguage();
  updateLangLabels();

  workspace = Blockly.inject('blockly', {
    toolbox: toolboxFor(settings.language),
    grid: { spacing: 24, length: 3, colour: '#e2e8f0', snap: true },
    zoom: { controls: true, wheel: true, startScale: 0.9 },
    trashcan: true,
    renderer: 'zelos',
    move: { scrollbars: true, drag: true, wheel: false },
  });

  if (import.meta.env.DEV) {
    // 開発時の確認用
    (window as unknown as Record<string, unknown>).__vp = { Blockly, workspace, generateProjectFiles, settings: () => settings, version: () => current };
  }

  if (saved?.workspace) {
    try {
      Blockly.serialization.workspaces.load(saved.workspace, workspace);
    } catch (e) {
      console.error(e);
      setStatus('保存されたブロックの一部を読み込めませんでした');
    }
  }

  syncSlotHints(workspace);
  workspace.addChangeListener((e) => {
    if (!e.isUiEvent) syncSlotHints(workspace);
  });

  let timer: number | undefined;
  workspace.addChangeListener((e) => {
    if (e.isUiEvent || workspace.isDragging()) return;
    save();
    clearTimeout(timer);
    timer = window.setTimeout(refreshCode, 300);
  });

  $('btn-code').addEventListener('click', () => {
    const panel = $('code-panel');
    panel.classList.toggle('hidden');
    updateLangLabels();
    Blockly.svgResize(workspace);
    refreshCode();
  });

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
    const err = validateSettings();
    if (err) {
      alert(err);
      return;
    }
    if (!isDesktop()) {
      alert('書き出しとビルドはデスクトップアプリ版で使えます（pnpm tauri dev）。');
      return;
    }
    const files = generateProjectFiles(workspace, settings, current);
    openLog();
    const buttons = [$<HTMLButtonElement>('btn-export'), $<HTMLButtonElement>('btn-build')];
    buttons.forEach((b) => (b.disabled = true));
    try {
      if (kind === 'export') {
        const dir = await exportProject(settings.name, files);
        log(`書き出しました: ${dir}`);
      } else {
        const jar = await buildPlugin(settings.name, files, current.javaVersion, log);
        log(`\n✔ ビルド成功: ${jar}`);
      }
    } catch (e) {
      log(`\n✘ ${e}`);
    } finally {
      buttons.forEach((b) => (b.disabled = false));
    }
  };
  $('btn-export').addEventListener('click', () => run('export'));
  $('btn-build').addEventListener('click', () => run('build'));
}

main().catch((e) => {
  console.error(e);
  setStatus(`起動できませんでした: ${e}`);
});
