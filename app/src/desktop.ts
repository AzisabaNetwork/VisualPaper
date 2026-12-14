// デスクトップ（Tauri / Rust 側）とのやりとり。

import { invoke, Channel } from '@tauri-apps/api/core';
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { BuildSpec, ProjectFile } from './generator/project';
import { uiLang } from './i18n/locale';
import { M } from './i18n/messages';

export function isDesktop(): boolean {
  return '__TAURI_INTERNALS__' in window;
}

/** 画面の言語を Rust 側（ビルドログ・エラー）に伝える。 */
export async function syncLocale(): Promise<void> {
  if (isDesktop()) await invoke('set_locale', { lang: uiLang });
}

/** 生成したプロジェクトをアプリのデータフォルダに書き出し、フォルダを開く。 */
export async function exportProject(name: string, files: ProjectFile[]): Promise<string> {
  return invoke<string>('export_project', { name, files, reveal: true });
}

/** JDK・依存ライブラリを必要なら自動で取得し、アプリ自身でプラグインの jar をビルドする（Gradle は使わない）。 */
export async function buildPlugin(files: ProjectFile[], spec: BuildSpec, onLog: (line: string) => void): Promise<string> {
  const channel = new Channel<string>();
  channel.onmessage = onLog;
  return invoke<string>('build_plugin', { name: spec.name, files, spec, onLog: channel });
}

// ---------------- プロジェクトファイル（.vpproj） ----------------

export const PROJECT_EXT = 'vpproj';
const FILTERS = [{ name: M.desktop.fileType, extensions: [PROJECT_EXT] }];

/** パスからファイル名だけを取り出す。 */
export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/**
 * プロジェクトを .vpproj に保存する。path が無ければ保存先を選んでもらう。
 * 保存したパスを返す（キャンセルされたら null）。ブラウザ版ではダウンロードする。
 */
export async function saveProjectFile(content: string, path: string | null, suggestedName: string): Promise<string | null> {
  if (!isDesktop()) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
    a.download = `${suggestedName}.${PROJECT_EXT}`;
    a.click();
    URL.revokeObjectURL(a.href);
    return a.download;
  }
  let target = path;
  if (!target) {
    target = await saveDialog({ title: M.desktop.saveTitle, defaultPath: `${suggestedName}.${PROJECT_EXT}`, filters: FILTERS });
    if (!target) return null;
    if (!target.toLowerCase().endsWith(`.${PROJECT_EXT}`)) target += `.${PROJECT_EXT}`;
  }
  await invoke('save_project_file', { path: target, content });
  return target;
}

/** .vpproj を選んで読む。キャンセルされたら null。 */
export async function openProjectFile(): Promise<{ path: string; content: string } | null> {
  if (!isDesktop()) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = `.${PROJECT_EXT},application/json`;
      input.onchange = async () => {
        const f = input.files?.[0];
        resolve(f ? { path: f.name, content: await f.text() } : null);
      };
      input.oncancel = () => resolve(null);
      input.click();
    });
  }
  const path = await openDialog({ title: M.desktop.openTitle, multiple: false, directory: false, filters: FILTERS });
  if (!path) return null;
  return { path, content: await invoke<string>('load_project_file', { path }) };
}
