// ワークスペースから、Gradle（Kotlin DSL）のプラグインプロジェクト一式を作る。

import * as Blockly from 'blockly/core';
import { ApiVersion } from '../api/registry';
import { generator } from './kotlin';
import { collectPermissions } from '../blocks/projectBlocks';

export const KOTLIN_VERSION = '2.5.0';

export interface PluginSettings {
  name: string;          // プラグイン名（英数字）
  version: string;
  packageName: string;
  description: string;
  /** 作者（カンマ区切りで複数） */
  author: string;
  website: string;
  /** ログの前置き（空ならプラグイン名） */
  prefix: string;
  /** 読み込むタイミング */
  load: 'POSTWORLD' | 'STARTUP';
  /** 必須の依存プラグイン（カンマ区切り） */
  depend: string;
  /** 任意の依存プラグイン（カンマ区切り） */
  softDepend: string;
  /** このプラグインより後に読み込ませたいプラグイン（カンマ区切り） */
  loadBefore: string;
  /** config.yml の初期内容（空なら config.yml を同梱しない） */
  configYml: string;
}

export const DEFAULT_SETTINGS: PluginSettings = {
  name: 'MyPlugin',
  version: '1.0.0',
  packageName: 'com.example.myplugin',
  description: 'VisualPaper で作ったプラグイン',
  author: '',
  website: '',
  prefix: '',
  load: 'POSTWORLD',
  depend: '',
  softDepend: '',
  loadBefore: '',
  configYml: '',
};

/** 設定のおかしいところ（項目ごと）。空ならビルドできる。 */
export function validateSettings(s: PluginSettings): Partial<Record<keyof PluginSettings, string>> {
  const err: Partial<Record<keyof PluginSettings, string>> = {};
  if (!/^[A-Za-z0-9_-]+$/.test(s.name)) err.name = '英数字・_・- だけで書いてください（例：MyPlugin）。';
  if (!/^[A-Za-z0-9._+-]+$/.test(s.version)) err.version = '1.0.0 のように書いてください。';
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(s.packageName))
    err.packageName = '小文字の英数字をドットでつなぎます（例：net.azisaba.myplugin）。';
  if (s.website && !/^https?:\/\/\S+$/.test(s.website)) err.website = 'https:// から始まる URL を書いてください。';
  for (const k of ['depend', 'softDepend', 'loadBefore'] as const)
    if (splitList(s[k]).some((n) => !/^[A-Za-z0-9_.-]+$/.test(n))) err[k] = 'プラグイン名をカンマ区切りで書いてください。';
  return err;
}

/** カンマ・読点・空白区切りの一覧。 */
export function splitList(text: string): string[] {
  return text
    .split(/[,、\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

const yamlStr = (v: string) => `'${v.replace(/'/g, "''")}'`;
const yamlList = (items: string[]) => `[${items.map(yamlStr).join(', ')}]`;

/** plugin.yml の中身。ワークスペースがあれば「権限を登録」ブロックも書く。 */
export function pluginYml(settings: PluginSettings, version: ApiVersion, ws?: Blockly.Workspace): string {
  // 作者名には空白が入ることがあるので、カンマ・読点だけで区切る
  const authors = settings.author.split(/[,、]/).map((a) => a.trim()).filter(Boolean);
  const lines = [
    `name: ${settings.name}`,
    `version: ${yamlStr(settings.version)}`,
    `main: ${settings.packageName}.PluginMain`,
    `api-version: ${yamlStr(version.label)}`,
  ];
  if (settings.description) lines.push(`description: ${yamlStr(settings.description)}`);
  if (authors.length === 1) lines.push(`author: ${yamlStr(authors[0])}`);
  if (authors.length > 1) lines.push(`authors: ${yamlList(authors)}`);
  if (settings.website) lines.push(`website: ${yamlStr(settings.website)}`);
  if (settings.prefix) lines.push(`prefix: ${yamlStr(settings.prefix)}`);
  if (settings.load === 'STARTUP') lines.push('load: STARTUP');
  const depend = splitList(settings.depend);
  const soft = splitList(settings.softDepend);
  const before = splitList(settings.loadBefore);
  if (depend.length) lines.push(`depend: ${yamlList(depend)}`);
  if (soft.length) lines.push(`softdepend: ${yamlList(soft)}`);
  if (before.length) lines.push(`loadbefore: ${yamlList(before)}`);
  lines.push('libraries:', `  - org.jetbrains.kotlin:kotlin-stdlib:${KOTLIN_VERSION}`);
  return lines.join('\n') + '\n' + (ws ? permissionsYaml(ws) : '');
}

function indent(text: string, spaces: number): string {
  const pad = ' '.repeat(spaces);
  return text
    .split('\n')
    .map((l) => (l.trim() ? pad + l : l))
    .join('\n');
}

/** PluginMain.kt の中身。 */
export function generateMainKotlin(ws: Blockly.Workspace, settings: PluginSettings): string {
  generator.init(ws);
  for (const block of ws.getTopBlocks(true)) {
    if (!block.isEnabled()) continue;
    if (['vp_event', 'vp_command', 'vp_on_enable', 'vp_on_disable', 'vp_function'].includes(block.type)) {
      generator.blockToCode(block, true);
    }
  }
  const s = generator.sections;
  const members: string[] = [];
  const vars = generator.variableDeclarations();
  if (vars.length) members.push('// ---- 変数 ----\n' + vars.join('\n'));
  members.push(
    'override fun onEnable() {\n' +
      (settings.configYml.trim() ? '    saveDefaultConfig()\n' : '') +
      '    server.pluginManager.registerEvents(this, this)\n' +
      s.enable.map((c) => indent(c.replace(/\n$/, ''), 4)).join('\n') +
      (s.enable.length ? '\n' : '') +
      '}',
  );
  members.push('override fun onDisable() {\n' + s.disable.map((c) => indent(c.replace(/\n$/, ''), 4)).join('\n') + (s.disable.length ? '\n' : '') + '}');
  members.push(...s.handlers);
  members.push(...s.helpers.values());

  return (
    `package ${settings.packageName}\n\n` +
    'import org.bukkit.event.EventHandler\n' +
    'import org.bukkit.event.EventPriority\n' +
    'import org.bukkit.event.Listener\n' +
    'import org.bukkit.plugin.java.JavaPlugin\n\n' +
    '// このファイルは VisualPaper が自動で作ったものです。\n' +
    '@Suppress("UNCHECKED_CAST", "USELESS_CAST", "UNUSED_VARIABLE", "DEPRECATION", "PLATFORM_CLASS_MAPPED_TO_KOTLIN", "RedundantSuppression")\n' +
    'class PluginMain : JavaPlugin(), Listener {\n\n' +
    members.map((m) => indent(m, 4)).join('\n\n') +
    '\n}\n'
  );
}

const yamlString = (v: string) => `'${v.replace(/'/g, "''")}'`;

/** 「権限を登録」ブロックから plugin.yml の permissions を作る。 */
function permissionsYaml(ws: Blockly.Workspace): string {
  const perms = collectPermissions(ws);
  if (!perms.length) return '';
  return (
    'permissions:\n' +
    perms
      .map((p) => `  ${yamlString(p.name)}:\n    description: ${yamlString(p.description)}\n    default: ${p.default === 'not op' ? "'not op'" : p.default}\n`)
      .join('')
  );
}

export interface ProjectFile {
  path: string;
  content: string;
}

/** Gradle プロジェクト一式（gradle wrapper 本体は Rust 側で用意する）。 */
export function generateProjectFiles(ws: Blockly.Workspace, settings: PluginSettings, version: ApiVersion): ProjectFile[] {
  const pkgPath = settings.packageName.replace(/\./g, '/');
  const javaVersion = version.javaVersion;
  return [
    { path: 'settings.gradle.kts', content: `rootProject.name = "${settings.name}"\n` },
    {
      path: 'build.gradle.kts',
      content:
        'import org.jetbrains.kotlin.gradle.dsl.JvmTarget\n\n' +
        'plugins {\n' +
        `    kotlin("jvm") version "${KOTLIN_VERSION}"\n` +
        '}\n\n' +
        `group = "${settings.packageName}"\n` +
        `version = "${settings.version}"\n\n` +
        'repositories {\n' +
        '    mavenCentral()\n' +
        '    maven("https://repo.papermc.io/repository/maven-public/")\n' +
        '}\n\n' +
        'dependencies {\n' +
        `    compileOnly("io.papermc.paper:paper-api:${version.paperVersion}")\n` +
        '}\n\n' +
        'java {\n' +
        `    sourceCompatibility = JavaVersion.VERSION_${javaVersion}\n` +
        `    targetCompatibility = JavaVersion.VERSION_${javaVersion}\n` +
        '}\n\n' +
        'kotlin {\n' +
        '    compilerOptions {\n' +
        `        jvmTarget.set(JvmTarget.JVM_${javaVersion})\n` +
        '    }\n' +
        '}\n',
    },
    { path: 'src/main/resources/plugin.yml', content: pluginYml(settings, version, ws) },
    ...(settings.configYml.trim() ? [{ path: 'src/main/resources/config.yml', content: settings.configYml.replace(/\s*$/, '\n') }] : []),
    { path: `src/main/kotlin/${pkgPath}/PluginMain.kt`, content: generateMainKotlin(ws, settings) },
  ];
}
