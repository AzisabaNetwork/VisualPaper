// ワークスペースから、Gradle（Kotlin DSL）のプラグインプロジェクト一式を作る。
// プラグイン本体は Kotlin か Java で出力する（Gradle の設定ファイルはどちらも Kotlin DSL）。

import * as Blockly from 'blockly/core';
import { ApiVersion } from '../api/registry';
import { PluginGenerator } from './base';
import { javaGen } from './java';
import { generator } from './kotlin';
import { Lang } from './lang';

export const KOTLIN_VERSION = '2.5.0';

export interface PluginSettings {
  name: string;          // プラグイン名（英数字）
  version: string;
  packageName: string;
  description: string;
  author: string;
  language: Lang;        // 出力する言語
}

export const DEFAULT_SETTINGS: PluginSettings = {
  name: 'MyPlugin',
  version: '1.0.0',
  packageName: 'com.example.myplugin',
  description: 'VisualPaper で作ったプラグイン',
  author: '',
  language: 'kotlin',
};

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
    if (['vp_event', 'vp_command', 'vp_on_enable', 'vp_on_disable'].includes(block.type)) {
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

export interface ProjectFile {
  path: string;
  content: string;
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
    `    compileOnly("io.papermc.paper:paper-api:${version.paperVersion}")\n` +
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

function pluginYml(settings: PluginSettings, version: ApiVersion): string {
  return (
    `name: ${settings.name}\n` +
    `version: '${settings.version}'\n` +
    `main: ${settings.packageName}.PluginMain\n` +
    `api-version: '${version.label}'\n` +
    (settings.description ? `description: '${settings.description.replace(/'/g, "''")}'\n` : '') +
    (settings.author ? `author: '${settings.author.replace(/'/g, "''")}'\n` : '') +
    // Kotlin の標準ライブラリはサーバーに入っていないので、Paper に読み込んでもらう
    (settings.language === 'java' ? '' : 'libraries:\n' + `  - org.jetbrains.kotlin:kotlin-stdlib:${KOTLIN_VERSION}\n`)
  );
}

/** Gradle プロジェクト一式（gradle wrapper 本体は Rust 側で用意する）。 */
export function generateProjectFiles(ws: Blockly.Workspace, settings: PluginSettings, version: ApiVersion): ProjectFile[] {
  const pkgPath = settings.packageName.replace(/\./g, '/');
  const java = settings.language === 'java';
  return [
    { path: 'settings.gradle.kts', content: `rootProject.name = "${settings.name}"\n` },
    { path: 'build.gradle.kts', content: java ? javaBuildScript(settings, version) : kotlinBuildScript(settings, version) },
    { path: 'src/main/resources/plugin.yml', content: pluginYml(settings, version) },
    java
      ? { path: `src/main/java/${pkgPath}/PluginMain.java`, content: generateMainJava(ws, settings) }
      : { path: `src/main/kotlin/${pkgPath}/PluginMain.kt`, content: generateMainKotlin(ws, settings) },
  ];
}
