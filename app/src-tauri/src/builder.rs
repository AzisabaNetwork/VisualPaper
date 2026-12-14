//! プラグインのビルド：Gradle を使わず、アプリ自身が javac / Kotlin コンパイラを呼んで jar を作る。
//!
//! 1. JDK を用意する（ダウンロード済み → PC に入っている JDK → 無ければ Temurin を取得）
//! 2. paper-api などの依存 jar を Maven から集める（maven.rs。取得済みのものは再利用）
//! 3. javac（Java）か Kotlin コンパイラ（Kotlin）で classes にコンパイルする
//! 4. classes と resources を jar にまとめる

use crate::i18n::tr;
use crate::maven::{Coord, Resolver};
use serde::Deserialize;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

/// ダウンロードする JDK。25 で 21 向けのコンパイルもできるので 1 本で足りる。
pub const JDK_FEATURE_VERSION: u32 = 25;

#[derive(Deserialize, Clone)]
pub struct ProjectFile {
    pub path: String,
    pub content: String,
}

/// ビルドのしかた（フロントエンドがプロジェクト設定から作る）。
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BuildSpec {
    /// jar の名前（<name>-<version>.jar）
    pub name: String,
    pub version: String,
    /// "java" か "kotlin"
    pub language: String,
    /// 出力するクラスファイルの Java バージョン
    pub java_version: u32,
    /// Kotlin のときのコンパイラ・標準ライブラリのバージョン
    #[serde(default)]
    pub kotlin_version: Option<String>,
    /// コンパイル時に使う依存（group:artifact:version）。jar には入れない（compileOnly 相当）
    pub dependencies: Vec<String>,
}

pub type Log<'a> = &'a (dyn Fn(String) + Send + Sync);

pub fn err<E: std::fmt::Display>(context: &str) -> impl FnOnce(E) -> String + '_ {
    move |e| format!("{context}: {e}")
}

/// プロジェクト名をフォルダ名として安全な形にする。
pub fn safe_name(name: &str) -> String {
    let s: String = name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect();
    if s.is_empty() { "plugin".into() } else { s }
}

/// バージョンをファイル名として安全な形にする。
fn safe_version(v: &str) -> String {
    v.chars().map(|c| if c.is_ascii_alphanumeric() || "._+-".contains(c) { c } else { '_' }).collect()
}

/// 生成ファイルを書き込む。前回の生成物（src など）は消してから書く。
pub fn write_project(dir: &Path, files: &[ProjectFile]) -> Result<(), String> {
    let src = dir.join("src");
    if src.exists() {
        std::fs::remove_dir_all(&src).map_err(err(tr("古いソースを消せません", "Cannot remove old sources")))?;
    }
    for f in files {
        if f.path.contains("..") || Path::new(&f.path).is_absolute() {
            return Err(t!("不正なパス: {}", "Invalid path: {}", f.path));
        }
        let target = dir.join(&f.path);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).map_err(err(tr("フォルダを作れません", "Cannot create folder")))?;
        }
        std::fs::write(&target, &f.content).map_err(err(tr("ファイルを書けません", "Cannot write file")))?;
    }
    Ok(())
}

// ---------------- ダウンロード ----------------

/// url を target にダウンロードする。log を渡すと進み具合を出す。
pub async fn download(url: &str, target: &Path, log: Option<Log<'_>>) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .user_agent("VisualPaper")
        .connect_timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(err(tr("HTTP クライアントを作れません", "Cannot create HTTP client")))?;
    let mut resp = client.get(url).send().await.map_err(err(tr("ダウンロードに失敗しました", "Download failed")))?;
    if !resp.status().is_success() {
        return Err(t!("ダウンロードに失敗しました（HTTP {}）: {url}", "Download failed (HTTP {}): {url}", resp.status()));
    }
    if let Some(log) = log {
        log(t!("ダウンロード中: {url}", "Downloading: {url}"));
    }
    let total = resp.content_length();
    let tmp = target.with_extension("part");
    if let Some(parent) = tmp.parent() {
        tokio::fs::create_dir_all(parent).await.map_err(err(tr("フォルダを作れません", "Cannot create folder")))?;
    }
    let mut file = tokio::fs::File::create(&tmp).await.map_err(err(tr("ファイルを作れません", "Cannot create file")))?;
    let mut done: u64 = 0;
    let mut last_report = 0;
    while let Some(chunk) = resp.chunk().await.map_err(err(tr("ダウンロードが途中で止まりました", "Download was interrupted")))? {
        file.write_all(&chunk).await.map_err(err(tr("書き込みに失敗しました", "Write failed")))?;
        done += chunk.len() as u64;
        // 大きいファイル（10 MB 以上）だけ進み具合を出す
        if let (Some(log), Some(total)) = (log, total.filter(|t| *t >= 10 * 1_048_576)) {
            let pct = done * 100 / total.max(1);
            if pct >= last_report + 10 {
                last_report = pct - pct % 10;
                log(format!("  {pct}%（{} / {} MB）", done / 1_048_576, total / 1_048_576));
            }
        }
    }
    file.flush().await.map_err(err(tr("書き込みに失敗しました", "Write failed")))?;
    drop(file);
    tokio::fs::rename(&tmp, target).await.map_err(err(tr("ファイルを移動できません", "Cannot move file")))?;
    Ok(())
}

fn extract(archive: &Path, dest: &Path) -> Result<(), String> {
    std::fs::create_dir_all(dest).map_err(err(tr("フォルダを作れません", "Cannot create folder")))?;
    let name = archive.to_string_lossy().to_lowercase();
    if name.ends_with(".zip") {
        let file = std::fs::File::open(archive).map_err(err(tr("アーカイブを開けません", "Cannot open archive")))?;
        let mut zip = zip::ZipArchive::new(file).map_err(err(tr("zip を読めません", "Cannot read zip")))?;
        zip.extract(dest).map_err(err(tr("zip を展開できません", "Cannot extract zip")))?;
    } else {
        let file = std::fs::File::open(archive).map_err(err(tr("アーカイブを開けません", "Cannot open archive")))?;
        let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(file));
        tar.unpack(dest).map_err(err(tr("tar.gz を展開できません", "Cannot extract tar.gz")))?;
    }
    Ok(())
}

/// dir の直下にある唯一のフォルダ（アーカイブのトップフォルダ）を返す。
fn single_subdir(dir: &Path) -> Option<PathBuf> {
    std::fs::read_dir(dir)
        .ok()?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .find(|p| p.is_dir())
}

fn java_exe(home: &Path) -> PathBuf {
    home.join("bin").join(if cfg!(windows) { "java.exe" } else { "java" })
}

/// JAVA_HOME の release ファイルから、Java のメジャーバージョンを読む。
fn jdk_feature_version(home: &Path) -> Option<u32> {
    let release = std::fs::read_to_string(home.join("release")).ok()?;
    let line = release.lines().find(|l| l.starts_with("JAVA_VERSION="))?;
    let v = line.trim_start_matches("JAVA_VERSION=").trim_matches('"');
    let mut parts = v.split(['.', '-', '+']);
    let first: u32 = parts.next()?.parse().ok()?;
    // 1.8.0 のような古い書き方
    if first == 1 { parts.next()?.parse().ok() } else { Some(first) }
}

fn javac_exe(home: &Path) -> PathBuf {
    home.join("bin").join(if cfg!(windows) { "javac.exe" } else { "javac" })
}

/// PC にすでに入っている JDK（JAVA_HOME か PATH 上の javac）で、min_version 以上のものを探す。
fn find_installed_jdk(min_version: u32) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = vec![];
    if let Some(h) = std::env::var_os("JAVA_HOME") {
        candidates.push(PathBuf::from(h));
    }
    if let Some(path) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path) {
            let javac = javac_exe(dir.parent().unwrap_or(&dir));
            if dir.join(javac.file_name().unwrap()).is_file() {
                // /usr/bin/javac のようなリンクをたどって本当の JDK の場所を得る
                if let Ok(real) = std::fs::canonicalize(dir.join(javac.file_name().unwrap())) {
                    if let Some(home) = real.parent().and_then(|b| b.parent()) {
                        candidates.push(home.to_path_buf());
                    }
                }
            }
        }
    }
    candidates.into_iter().find(|home| {
        java_exe(home).is_file() && javac_exe(home).is_file() && jdk_feature_version(home).is_some_and(|v| v >= min_version)
    })
}

/// JDK を用意する。JAVA_HOME を返す。
/// ダウンロード済みのものがあればそれを、無ければ PC に入っている Java {min_version} 以上の JDK を、
/// それも無ければ Adoptium から Temurin を取得して使う。
pub async fn ensure_jdk(data_dir: &Path, min_version: u32, log: Log<'_>) -> Result<PathBuf, String> {
    let base = data_dir.join("jdk").join(format!("temurin-{JDK_FEATURE_VERSION}"));
    let find_home = |base: &Path| -> Option<PathBuf> {
        let top = single_subdir(base)?;
        // macOS は Contents/Home の下が JAVA_HOME
        let mac = top.join("Contents").join("Home");
        let home = if mac.exists() { mac } else { top };
        java_exe(&home).exists().then_some(home)
    };
    if let Some(home) = find_home(&base) {
        return Ok(home);
    }
    if let Some(home) = find_installed_jdk(min_version) {
        log(t!("PC に入っている JDK を使います: {}", "Using the JDK installed on this PC: {}", home.display()));
        return Ok(home);
    }
    let os = match std::env::consts::OS {
        "windows" => "windows",
        "macos" => "mac",
        "linux" => "linux",
        other => return Err(t!("この OS には対応していません: {other}", "This OS is not supported: {other}")),
    };
    let arch = match std::env::consts::ARCH {
        "x86_64" => "x64",
        "aarch64" => "aarch64",
        other => return Err(t!("この CPU には対応していません: {other}", "This CPU is not supported: {other}")),
    };
    log(t!("初回のみ: Java {JDK_FEATURE_VERSION}（Eclipse Temurin）を取得します。", "First time only: downloading Java {JDK_FEATURE_VERSION} (Eclipse Temurin)."));
    let ext = if os == "windows" { "zip" } else { "tar.gz" };
    let url = format!(
        "https://api.adoptium.net/v3/binary/latest/{JDK_FEATURE_VERSION}/ga/{os}/{arch}/jdk/hotspot/normal/eclipse"
    );
    let archive = data_dir.join("downloads").join(format!("temurin-{JDK_FEATURE_VERSION}.{ext}"));
    download(&url, &archive, Some(log)).await?;
    log(tr("展開中…", "Extracting…").into());
    if base.exists() {
        std::fs::remove_dir_all(&base).map_err(err(tr("古い JDK を消せません", "Cannot remove old JDK")))?;
    }
    let (a, b) = (archive.clone(), base.clone());
    tokio::task::spawn_blocking(move || extract(&a, &b)).await.map_err(err(tr("展開に失敗しました", "Extraction failed")))??;
    let _ = std::fs::remove_file(&archive);
    find_home(&base).ok_or_else(|| tr("取得した JDK の中に java が見つかりません", "java was not found in the downloaded JDK").into())
}


// ---------------- ビルド ----------------

/// 外部コマンドを実行し、出力を 1 行ずつ log に流す。終了コードが 0 なら true。
async fn run_logged(mut cmd: tokio::process::Command, what: &str, log: Log<'_>) -> Result<bool, String> {
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped()).stdin(Stdio::null()).kill_on_drop(true);
    #[cfg(windows)]
    {
        // 黒いコンソール窓を出さない
        cmd.creation_flags(0x0800_0000);
    }
    let mut child = cmd.spawn().map_err(err(&t!("{what} を起動できません", "Cannot start {what}")))?;
    let mut out = BufReader::new(child.stdout.take().unwrap());
    let mut errs = BufReader::new(child.stderr.take().unwrap());
    let (mut out_buf, mut err_buf) = (Vec::new(), Vec::new());
    let (mut out_done, mut err_done) = (false, false);
    let emit = |buf: &mut Vec<u8>| {
        let line = String::from_utf8_lossy(buf).trim_end_matches(['\r', '\n']).to_string();
        buf.clear();
        log(line);
    };
    while !(out_done && err_done) {
        tokio::select! {
            n = out.read_until(b'\n', &mut out_buf), if !out_done => match n {
                Ok(0) | Err(_) => out_done = true,
                Ok(_) => emit(&mut out_buf),
            },
            n = errs.read_until(b'\n', &mut err_buf), if !err_done => match n {
                Ok(0) | Err(_) => err_done = true,
                Ok(_) => emit(&mut err_buf),
            },
        }
    }
    let status = child.wait().await.map_err(err(&t!("{what} の終了を待てません", "Cannot wait for {what} to finish")))?;
    Ok(status.success())
}

/// 引数ファイル（@file）用に 1 つの引数をクォートする。javac・java・Kotlin コンパイラで共通に読める形。
fn quote_arg(a: &str) -> String {
    format!("\"{}\"", a.replace('\\', "\\\\").replace('"', "\\\""))
}

fn write_argfile(path: &Path, args: &[String]) -> Result<(), String> {
    let body: Vec<String> = args.iter().map(|a| quote_arg(a)).collect();
    std::fs::write(path, body.join("\n")).map_err(err(tr("引数ファイルを書けません", "Cannot write argument file")))
}

fn join_classpath(paths: &[PathBuf]) -> String {
    let sep = if cfg!(windows) { ";" } else { ":" };
    paths.iter().map(|p| p.to_string_lossy().into_owned()).collect::<Vec<_>>().join(sep)
}

/// dir の下にある、拡張子 ext のファイルをすべて集める。
fn walk(dir: &Path, ext: Option<&str>, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let mut entries: Vec<PathBuf> = rd.filter_map(|e| e.ok()).map(|e| e.path()).collect();
    entries.sort();
    for p in entries {
        if p.is_dir() {
            walk(&p, ext, out);
        } else if ext.is_none_or(|e| p.extension().is_some_and(|x| x == e)) {
            out.push(p);
        }
    }
}

/// classes と resources のフォルダの中身を 1 つの jar にまとめる。
fn write_jar(jar: &Path, roots: &[PathBuf]) -> Result<(), String> {
    use zip::write::SimpleFileOptions;
    if let Some(parent) = jar.parent() {
        std::fs::create_dir_all(parent).map_err(err(tr("フォルダを作れません", "Cannot create folder")))?;
    }
    let tmp = jar.with_extension("jar.part");
    let file = std::fs::File::create(&tmp).map_err(err(tr("jar を作れません", "Cannot create jar")))?;
    let mut zip = zip::ZipWriter::new(file);
    let opts = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    zip.add_directory("META-INF/", opts).map_err(err(tr("jar に書けません", "Cannot write to jar")))?;
    zip.start_file("META-INF/MANIFEST.MF", opts).map_err(err(tr("jar に書けません", "Cannot write to jar")))?;
    zip.write_all(b"Manifest-Version: 1.0\r\nCreated-By: VisualPaper\r\n\r\n").map_err(err(tr("jar に書けません", "Cannot write to jar")))?;
    let mut seen = std::collections::HashSet::new();
    seen.insert("META-INF/MANIFEST.MF".to_string());
    for root in roots {
        let mut files = vec![];
        walk(root, None, &mut files);
        for f in files {
            let rel = f.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/");
            if !seen.insert(rel.clone()) {
                continue;
            }
            zip.start_file(rel, opts).map_err(err(tr("jar に書けません", "Cannot write to jar")))?;
            let data = std::fs::read(&f).map_err(err(tr("ファイルを読めません", "Cannot read file")))?;
            zip.write_all(&data).map_err(err(tr("jar に書けません", "Cannot write to jar")))?;
        }
    }
    zip.finish().map_err(err(tr("jar を書き終えられません", "Cannot finish writing jar")))?;
    std::fs::rename(&tmp, jar).map_err(err(tr("jar を移動できません", "Cannot move jar")))?;
    Ok(())
}

/// プロジェクトをビルドし、できた jar を output フォルダに置いてそのパスを返す。
pub async fn build(data_dir: &Path, project_dir: &Path, spec: &BuildSpec, log: Log<'_>) -> Result<PathBuf, String> {
    let kotlin = spec.language == "kotlin";
    let started = std::time::Instant::now();
    let java_home = ensure_jdk(data_dir, spec.java_version, log).await?;

    log(tr("依存ライブラリを確認しています…", "Checking dependencies…").into());
    let mut resolver = Resolver::new(data_dir, log);
    let roots = spec.dependencies.iter().map(|d| Coord::parse(d)).collect::<Result<Vec<_>, _>>()?;
    let mut classpath = resolver.resolve(&roots, false).await?;

    let work = project_dir.join("build").join("visualpaper");
    let classes = work.join("classes");
    if work.exists() {
        std::fs::remove_dir_all(&work).map_err(err(tr("前回のビルド結果を消せません", "Cannot remove previous build output")))?;
    }
    std::fs::create_dir_all(&classes).map_err(err(tr("フォルダを作れません", "Cannot create folder")))?;
    let argfile = work.join("args.txt");
    let main = project_dir.join("src").join("main");

    if kotlin {
        let kv = spec.kotlin_version.clone().ok_or(tr("Kotlin のバージョンが指定されていません", "Kotlin version is not specified"))?;
        let compiler = resolver
            .resolve(&[Coord::parse(&format!("org.jetbrains.kotlin:kotlin-compiler-embeddable:{kv}"))?], true)
            .await?;
        classpath.extend(resolver.resolve(&[Coord::parse(&format!("org.jetbrains.kotlin:kotlin-stdlib:{kv}"))?], false).await?);
        let mut sources = vec![];
        walk(&main.join("kotlin"), Some("kt"), &mut sources);
        walk(&main.join("java"), Some("java"), &mut sources);
        if sources.is_empty() {
            return Err(tr("コンパイルするソースがありません", "There are no sources to compile").into());
        }
        log(t!("Kotlin {kv} でコンパイル中…", "Compiling with Kotlin {kv}…"));
        let mut args: Vec<String> = vec![
            "-no-stdlib".into(),
            "-no-reflect".into(),
            "-jvm-target".into(),
            spec.java_version.to_string(),
            "-jdk-home".into(),
            java_home.to_string_lossy().into_owned(),
            "-module-name".into(),
            safe_name(&spec.name),
            "-d".into(),
            classes.to_string_lossy().into_owned(),
            "-classpath".into(),
            join_classpath(&classpath),
        ];
        args.extend(sources.iter().map(|p| p.to_string_lossy().into_owned()));
        write_argfile(&argfile, &args)?;
        let jvm_args = work.join("jvm-args.txt");
        let mut jvm: Vec<String> = vec!["-Xss8m".into(), "-Dstdout.encoding=UTF-8".into(), "-Dstderr.encoding=UTF-8".into()];
        if jdk_feature_version(&java_home).is_some_and(|v| v >= 24) {
            // コンパイラが使う JDK 内部 API についての警告を出さない（JDK 24 以降のオプション）
            jvm.push("--enable-native-access=ALL-UNNAMED".into());
            jvm.push("--sun-misc-unsafe-memory-access=allow".into());
        }
        jvm.extend(["-cp".into(), join_classpath(&compiler), "org.jetbrains.kotlin.cli.jvm.K2JVMCompiler".into()]);
        write_argfile(&jvm_args, &jvm)?;
        let mut cmd = tokio::process::Command::new(java_exe(&java_home));
        cmd.arg(format!("@{}", jvm_args.display()))
            .arg(format!("@{}", argfile.display()))
            .env("JAVA_HOME", &java_home)
            .current_dir(project_dir);
        if !run_logged(cmd, tr("Kotlin コンパイラ", "Kotlin compiler"), log).await? {
            return Err(tr("コンパイルに失敗しました。上のログのエラーを確認してください。", "Compilation failed. Check the errors in the log above.").into());
        }
    } else {
        let mut sources = vec![];
        walk(&main.join("java"), Some("java"), &mut sources);
        if sources.is_empty() {
            return Err(tr("コンパイルするソースがありません", "There are no sources to compile").into());
        }
        log(t!("javac でコンパイル中…（Java {}）", "Compiling with javac… (Java {})", spec.java_version));
        let mut args: Vec<String> = vec![
            "--release".into(),
            spec.java_version.to_string(),
            "-encoding".into(),
            "UTF-8".into(),
            "-proc:none".into(),
            "-d".into(),
            classes.to_string_lossy().into_owned(),
            "-classpath".into(),
            join_classpath(&classpath),
        ];
        args.extend(sources.iter().map(|p| p.to_string_lossy().into_owned()));
        write_argfile(&argfile, &args)?;
        let mut cmd = tokio::process::Command::new(javac_exe(&java_home));
        cmd.arg("-J-Dstdout.encoding=UTF-8")
            .arg("-J-Dstderr.encoding=UTF-8")
            .arg(format!("@{}", argfile.display()))
            .env("JAVA_HOME", &java_home)
            .current_dir(project_dir);
        if !run_logged(cmd, "javac", log).await? {
            return Err(tr("コンパイルに失敗しました。上のログのエラーを確認してください。", "Compilation failed. Check the errors in the log above.").into());
        }
    }

    log(tr("jar にまとめています…", "Packing the jar…").into());
    let jar = project_dir
        .join("output")
        .join(format!("{}-{}.jar", safe_name(&spec.name), safe_version(&spec.version)));
    write_jar(&jar, &[classes, main.join("resources")])?;
    log(t!("（{:.1} 秒）", "({:.1} s)", started.elapsed().as_secs_f32()));
    Ok(jar)
}
