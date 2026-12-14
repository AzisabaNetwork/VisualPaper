// ワークスペースから、Gradle（Kotlin DSL）のプラグインプロジェクト一式を作る。
// プラグイン本体は Kotlin か Java で出力する（Gradle の設定ファイルはどちらも Kotlin DSL）。

import * as Blockly from 'blockly/core';
import { ApiVersion } from '../api/registry';
import { PluginGenerator } from './base';
import { javaGen } from './java';
import { generator } from './kotlin';
import { collectPermissions } from '../blocks/projectBlocks';
import { Lang } from './lang';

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
  /** 出力する言語 */
  language: Lang;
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
  language: 'kotlin',
};

// Java で出力するとき、パッケージ名に使えない予約語
const JAVA_KEYWORDS = new Set(
  ('abstract assert boolean break byte case catch char class const continue default do double else enum extends final ' +
    'finally float for goto if implements import instanceof int interface long native new package private protected ' +
    'public return short static strictfp super switch synchronized this throw throws transient try void volatile while ' +
    'true false null _').split(' '),
);

/** 設定のおかしいところ（項目ごと）。空ならビルドできる。 */
export function validateSettings(s: PluginSettings): Partial<Record<keyof PluginSettings, string>> {
  const err: Partial<Record<keyof PluginSettings, string>> = {};
  if (!/^[A-Za-z0-9_-]+$/.test(s.name)) err.name = '英数字・_・- だけで書いてください（例：MyPlugin）。';
  if (!/^[A-Za-z0-9._+-]+$/.test(s.version)) err.version = '1.0.0 のように書いてください。';
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(s.packageName))
    err.packageName = '小文字の英数字をドットでつなぎます（例：net.azisaba.myplugin）。';
  const reserved = s.packageName.split('.').find((p) => JAVA_KEYWORDS.has(p));
  if (s.language === 'java' && reserved && !err.packageName) err.packageName = `「${reserved}」は Java の予約語なので、パッケージには使えません。`;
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
  // Kotlin の標準ライブラリはサーバーに入っていないので、Paper に読み込んでもらう
  if (settings.language !== 'java') lines.push('libraries:', `  - org.jetbrains.kotlin:kotlin-stdlib:${KOTLIN_VERSION}`);
  return lines.join('\n') + '\n' + (ws ? permissionsYaml(ws) : '');
}

function indent(text: string, spaces: number): string {
  const pad = ' '.repeat(spaces);
  return text
    .split('\n')
    .map((l) => (l.trim() ? pad + l : l))
    .join('\n');
}

/** 「〜のとき」ブロックからコードを作り、gen.sections に集める。 */
function collect(gen: Pick<PluginGenerator, 'init' | 'blockToCode'>, ws: Blockly.Workspace) {
  gen.init(ws);
  for (const block of ws.getTopBlocks(true)) {
    if (!block.isEnabled()) continue;
    if (['vp_event', 'vp_command', 'vp_on_enable', 'vp_on_disable', 'vp_function'].includes(block.type)) {
      gen.blockToCode(block, true);
    }
  }
}

/** 文のリストを、メソッドの中身として 4 文字下げて並べる。 */
function methodBody(stmts: string[]): string {
  return stmts.map((c) => indent(c.replace(/\n$/, ''), 4)).join('\n') + (stmts.length ? '\n' : '');
}

/** プラグイン本体（PluginMain.kt / PluginMain.java）の中身。 */
export function generateMain(ws: Blockly.Workspace, settings: PluginSettings): string {
  return settings.language === 'java' ? generateMainJava(ws, settings) : generateMainKotlin(ws, settings);
}

/** PluginMain.java の中身。 */
export function generateMainJava(ws: Blockly.Workspace, settings: PluginSettings): string {
  collect(javaGen, ws);
  const s = javaGen.sections;
  const members: string[] = [];
  const vars = javaGen.variableDeclarations();
  if (vars.length) members.push('// ---- 変数 ----\n' + vars.join('\n'));
  members.push(
    '@Override\npublic void onEnable() {\n' +
      (settings.configYml.trim() ? '    saveDefaultConfig();\n' : '') +
      '    getServer().getPluginManager().registerEvents(this, this);\n' +
      methodBody(s.enable) +
      '}',
  );
  members.push('@Override\npublic void onDisable() {\n' + methodBody(s.disable) + '}');
  members.push(...s.handlers);
  members.push(...s.helpers.values());

  return (
    `package ${settings.packageName};\n\n` +
    'import org.bukkit.event.EventHandler;\n' +
    'import org.bukkit.event.EventPriority;\n' +
    'import org.bukkit.event.Listener;\n' +
    'import org.bukkit.plugin.java.JavaPlugin;\n\n' +
    '// このファイルは VisualPaper が自動で作ったものです。\n' +
    '@SuppressWarnings({"unchecked", "rawtypes", "deprecation", "removal"})\n' +
    'public class PluginMain extends JavaPlugin implements Listener {\n\n' +
    members.map((m) => indent(m, 4)).join('\n\n') +
    '\n}\n'
  );
}

/** PluginMain.kt の中身。 */
export function generateMainKotlin(ws: Blockly.Workspace, settings: PluginSettings): string {
  collect(generator, ws);
  const s = generator.sections;
  const members: string[] = [];
  const vars = generator.variableDeclarations();
  if (vars.length) members.push('// ---- 変数 ----\n' + vars.join('\n'));
  members.push(
    'override fun onEnable() {\n' +
      (settings.configYml.trim() ? '    saveDefaultConfig()\n' : '') +
      '    server.pluginManager.registerEvents(this, this)\n' +
      methodBody(s.enable) +
      '}',
  );
  members.push('override fun onDisable() {\n' + methodBody(s.disable) + '}');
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

/** コンパイル時だけ使う依存（jar には入れない）。build.gradle.kts とアプリ内ビルドで共通。 */
export function compileOnlyDependencies(version: ApiVersion): string[] {
  return [`io.papermc.paper:paper-api:${version.paperVersion}`];
}

/** アプリ内ビルド（Rust 側）に渡す設定。 */
export interface BuildSpec {
  name: string;
  version: string;
  language: Lang;
  javaVersion: number;
  kotlinVersion?: string;
  dependencies: string[];
}

export function buildSpec(settings: PluginSettings, version: ApiVersion): BuildSpec {
  return {
    name: settings.name,
    version: settings.version,
    language: settings.language,
    javaVersion: version.javaVersion,
    kotlinVersion: settings.language === 'kotlin' ? KOTLIN_VERSION : undefined,
    dependencies: compileOnlyDependencies(version),
  };
}

function repositoriesAndDependencies(settings: PluginSettings, version: ApiVersion): string {
  return (
    `group = "${settings.packageName}"\n` +
    `version = "${settings.version}"\n\n` +
    'repositories {\n' +
    '    mavenCentral()\n' +
    '    maven("https://repo.papermc.io/repository/maven-public/")\n' +
    '}\n\n' +
    'dependencies {\n' +
    compileOnlyDependencies(version).map((d) => `    compileOnly("${d}")\n`).join('') +
    '}\n\n'
  );
}

function kotlinBuildScript(settings: PluginSettings, version: ApiVersion): string {
  const javaVersion = version.javaVersion;
  return (
    'import org.jetbrains.kotlin.gradle.dsl.JvmTarget\n\n' +
    'plugins {\n' +
    `    kotlin("jvm") version "${KOTLIN_VERSION}"\n` +
    '}\n\n' +
    repositoriesAndDependencies(settings, version) +
    'java {\n' +
    `    sourceCompatibility = JavaVersion.VERSION_${javaVersion}\n` +
    `    targetCompatibility = JavaVersion.VERSION_${javaVersion}\n` +
    '}\n\n' +
    'kotlin {\n' +
    '    compilerOptions {\n' +
    `        jvmTarget.set(JvmTarget.JVM_${javaVersion})\n` +
    '    }\n' +
    '}\n'
  );
}

function javaBuildScript(settings: PluginSettings, version: ApiVersion): string {
  return (
    'plugins {\n' +
    '    java\n' +
    '}\n\n' +
    repositoriesAndDependencies(settings, version) +
    'tasks.withType<JavaCompile>().configureEach {\n' +
    '    // ソースに日本語のコメントがあるので、OS によらず UTF-8 で読む\n' +
    '    options.encoding = "UTF-8"\n' +
    `    options.release.set(${version.javaVersion})\n` +
    '}\n'
  );
}

/** Gradle プロジェクト一式。アプリ内のビルドは Gradle を使わないが、IntelliJ IDEA などで開けるように書き出す。 */
export function generateProjectFiles(ws: Blockly.Workspace, settings: PluginSettings, version: ApiVersion): ProjectFile[] {
  const pkgPath = settings.packageName.replace(/\./g, '/');
  const java = settings.language === 'java';
  return [
    { path: 'settings.gradle.kts', content: `rootProject.name = "${settings.name}"\n` },
    { path: 'build.gradle.kts', content: java ? javaBuildScript(settings, version) : kotlinBuildScript(settings, version) },
    { path: 'src/main/resources/plugin.yml', content: pluginYml(settings, version, ws) },
    ...(settings.configYml.trim() ? [{ path: 'src/main/resources/config.yml', content: settings.configYml.replace(/\s*$/, '\n') }] : []),
    java
      ? { path: `src/main/java/${pkgPath}/PluginMain.java`, content: generateMainJava(ws, settings) }
      : { path: `src/main/kotlin/${pkgPath}/PluginMain.kt`, content: generateMainKotlin(ws, settings) },
  ];
}
