// デスクトップ（Tauri / Rust 側）とのやりとり。

import { invoke, Channel } from '@tauri-apps/api/core';
import { ProjectFile } from './generator/project';

export function isDesktop(): boolean {
  return '__TAURI_INTERNALS__' in window;
}

/** 生成したプロジェクトをアプリのデータフォルダに書き出し、フォルダを開く。 */
export async function exportProject(name: string, files: ProjectFile[]): Promise<string> {
  return invoke<string>('export_project', { name, files, reveal: true });
}

/** JDK・Gradle を必要なら自動で取得し、プラグインの jar をビルドする。 */
export async function buildPlugin(name: string, files: ProjectFile[], javaVersion: number, onLog: (line: string) => void): Promise<string> {
  const channel = new Channel<string>();
  channel.onmessage = onLog;
  return invoke<string>('build_plugin', { name, files, javaVersion, onLog: channel });
}
