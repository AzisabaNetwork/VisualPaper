// 表示テーマ（ライト・ダーク・システムに合わせる）。アプリの設定なのでプロジェクトとは別に保存する。

import * as Blockly from 'blockly/core';

export type ThemeChoice = 'system' | 'light' | 'dark';

const KEY = 'visualpaper.theme';
const media = window.matchMedia('(prefers-color-scheme: dark)');

const light = Blockly.Theme.defineTheme('vp-light', {
  name: 'vp-light',
  base: Blockly.Themes.Classic,
  componentStyles: {
    workspaceBackgroundColour: '#ffffff',
    toolboxBackgroundColour: '#e2e8f0',
    toolboxForegroundColour: '#1f2937',
    flyoutBackgroundColour: '#cbd5e1',
    flyoutForegroundColour: '#1f2937',
    flyoutOpacity: 0.95,
    scrollbarColour: '#94a3b8',
    insertionMarkerColour: '#000000',
    insertionMarkerOpacity: 0.25,
  },
});

const dark = Blockly.Theme.defineTheme('vp-dark', {
  name: 'vp-dark',
  base: Blockly.Themes.Classic,
  componentStyles: {
    workspaceBackgroundColour: '#0f172a',
    toolboxBackgroundColour: '#111827',
    toolboxForegroundColour: '#e2e8f0',
    flyoutBackgroundColour: '#1e293b',
    flyoutForegroundColour: '#e2e8f0',
    flyoutOpacity: 0.95,
    scrollbarColour: '#475569',
    insertionMarkerColour: '#ffffff',
    insertionMarkerOpacity: 0.3,
    cursorColour: '#f8fafc',
  },
});

export function loadThemeChoice(): ThemeChoice {
  const v = localStorage.getItem(KEY);
  return v === 'light' || v === 'dark' ? v : 'system';
}

function resolve(choice: ThemeChoice): 'light' | 'dark' {
  return choice === 'system' ? (media.matches ? 'dark' : 'light') : choice;
}

/** 起動直後（ワークスペースを作る前）に画面の色だけ先に合わせる。 */
export function blocklyThemeFor(choice: ThemeChoice): Blockly.Theme {
  return resolve(choice) === 'dark' ? dark : light;
}

/** テーマを当てる。ワークスペースがあれば Blockly 側も切り替える。 */
export function applyTheme(choice: ThemeChoice, workspace?: Blockly.WorkspaceSvg) {
  localStorage.setItem(KEY, choice);
  const mode = resolve(choice);
  document.documentElement.dataset.theme = mode;
  if (workspace && workspace.getTheme() !== blocklyThemeFor(choice)) workspace.setTheme(blocklyThemeFor(choice));
}

/** 「システムに合わせる」のとき、OS の設定が変わったら追いかける。 */
export function watchSystemTheme(getChoice: () => ThemeChoice, workspace: Blockly.WorkspaceSvg) {
  media.addEventListener('change', () => {
    if (getChoice() === 'system') applyTheme('system', workspace);
  });
}
