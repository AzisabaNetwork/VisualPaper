//! プラグインのビルド：JDK と Gradle を必要なら自動で取得し、生成されたプロジェクトを Gradle でビルドする。

use serde::Deserialize;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

/// Gradle のバージョン（Java 25 で動き、Kotlin 2.5 に対応するもの）。
pub const GRADLE_VERSION: &str = "9.9.3";
/// ビルドに使う JDK。25 で 21 向けのコンパイルもできるので 1 本で足りる。
pub const JDK_FEATURE_VERSION: u32 = 25;

#[derive(Deserialize, Clone)]
pub struct ProjectFile {
    pub path: String,
    pub content: String,
}

pub type Log<'a> = &'a (dyn Fn(String) + Send + Sync);

fn err<E: std::fmt::Display>(context: &str) -> impl FnOnce(E) -> String + '_ {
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

/// 生成ファイルを書き込む。前回の生成物（src など）は消してから書く。
pub fn write_project(dir: &Path, files: &[ProjectFile]) -> Result<(), String> {
    let src = dir.join("src");
    if src.exists() {
        std::fs::remove_dir_all(&src).map_err(err("古いソースを消せません"))?;
    }
    for f in files {
        if f.path.contains("..") || Path::new(&f.path).is_absolute() {
            return Err(format!("不正なパス: {}", f.path));
        }
        let target = dir.join(&f.path);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).map_err(err("フォルダを作れません"))?;
        }
        std::fs::write(&target, &f.content).map_err(err("ファイルを書けません"))?;
    }
    Ok(())
}

// ---------------- ダウンロード ----------------

async fn download(url: &str, target: &Path, log: Log<'_>) -> Result<(), String> {
    log(format!("ダウンロード中: {url}"));
    let client = reqwest::Client::builder()
        .user_agent("VisualPaper")
        .build()
        .map_err(err("HTTP クライアントを作れません"))?;
    let mut resp = client.get(url).send().await.map_err(err("ダウンロードに失敗しました"))?;
    if !resp.status().is_success() {
        return Err(format!("ダウンロードに失敗しました（HTTP {}）: {url}", resp.status()));
    }
    let total = resp.content_length();
    let tmp = target.with_extension("part");
    if let Some(parent) = tmp.parent() {
        tokio::fs::create_dir_all(parent).await.map_err(err("フォルダを作れません"))?;
    }
    let mut file = tokio::fs::File::create(&tmp).await.map_err(err("ファイルを作れません"))?;
    let mut done: u64 = 0;
    let mut last_report = 0;
    while let Some(chunk) = resp.chunk().await.map_err(err("ダウンロードが途中で止まりました"))? {
        file.write_all(&chunk).await.map_err(err("書き込みに失敗しました"))?;
        done += chunk.len() as u64;
        if let Some(total) = total {
            let pct = done * 100 / total.max(1);
            if pct >= last_report + 10 {
                last_report = pct - pct % 10;
                log(format!("  {pct}%（{} / {} MB）", done / 1_048_576, total / 1_048_576));
            }
        }
    }
    file.flush().await.map_err(err("書き込みに失敗しました"))?;
    drop(file);
    tokio::fs::rename(&tmp, target).await.map_err(err("ファイルを移動できません"))?;
    Ok(())
}

fn extract(archive: &Path, dest: &Path) -> Result<(), String> {
    std::fs::create_dir_all(dest).map_err(err("フォルダを作れません"))?;
    let name = archive.to_string_lossy().to_lowercase();
    if name.ends_with(".zip") {
        let file = std::fs::File::open(archive).map_err(err("アーカイブを開けません"))?;
        let mut zip = zip::ZipArchive::new(file).map_err(err("zip を読めません"))?;
        zip.extract(dest).map_err(err("zip を展開できません"))?;
    } else {
        let file = std::fs::File::open(archive).map_err(err("アーカイブを開けません"))?;
        let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(file));
        tar.unpack(dest).map_err(err("tar.gz を展開できません"))?;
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

/// アプリ専用の JDK を用意する（無ければ Adoptium から Temurin を取得）。JAVA_HOME を返す。
pub async fn ensure_jdk(data_dir: &Path, log: Log<'_>) -> Result<PathBuf, String> {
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
    let os = match std::env::consts::OS {
        "windows" => "windows",
        "macos" => "mac",
        "linux" => "linux",
        other => return Err(format!("この OS には対応していません: {other}")),
    };
    let arch = match std::env::consts::ARCH {
        "x86_64" => "x64",
        "aarch64" => "aarch64",
        other => return Err(format!("この CPU には対応していません: {other}")),
    };
    log(format!("初回のみ: Java {JDK_FEATURE_VERSION}（Eclipse Temurin）を取得します。"));
    let ext = if os == "windows" { "zip" } else { "tar.gz" };
    let url = format!(
        "https://api.adoptium.net/v3/binary/latest/{JDK_FEATURE_VERSION}/ga/{os}/{arch}/jdk/hotspot/normal/eclipse"
    );
    let archive = data_dir.join("downloads").join(format!("temurin-{JDK_FEATURE_VERSION}.{ext}"));
    download(&url, &archive, log).await?;
    log("展開中…".into());
    if base.exists() {
        std::fs::remove_dir_all(&base).map_err(err("古い JDK を消せません"))?;
    }
    let (a, b) = (archive.clone(), base.clone());
    tokio::task::spawn_blocking(move || extract(&a, &b)).await.map_err(err("展開に失敗しました"))??;
    let _ = std::fs::remove_file(&archive);
    find_home(&base).ok_or_else(|| "取得した JDK の中に java が見つかりません".into())
}

/// アプリ専用の Gradle を用意する。gradle 実行ファイルのパスを返す。
pub async fn ensure_gradle(data_dir: &Path, log: Log<'_>) -> Result<PathBuf, String> {
    let base = data_dir.join("gradle");
    let exe = base
        .join(format!("gradle-{GRADLE_VERSION}"))
        .join("bin")
        .join(if cfg!(windows) { "gradle.bat" } else { "gradle" });
    if exe.exists() {
        return Ok(exe);
    }
    log(format!("初回のみ: Gradle {GRADLE_VERSION} を取得します。"));
    let url = format!("https://services.gradle.org/distributions/gradle-{GRADLE_VERSION}-bin.zip");
    let archive = data_dir.join("downloads").join(format!("gradle-{GRADLE_VERSION}.zip"));
    download(&url, &archive, log).await?;
    log("展開中…".into());
    let (a, b) = (archive.clone(), base.clone());
    tokio::task::spawn_blocking(move || extract(&a, &b)).await.map_err(err("展開に失敗しました"))??;
    let _ = std::fs::remove_file(&archive);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755));
    }
    if exe.exists() { Ok(exe) } else { Err("取得した Gradle の中に実行ファイルが見つかりません".into()) }
}

// ---------------- ビルド ----------------

/// Gradle でビルドし、できた jar を output フォルダにコピーしてそのパスを返す。
pub async fn build(data_dir: &Path, project_dir: &Path, log: Log<'_>) -> Result<PathBuf, String> {
    let java_home = ensure_jdk(data_dir, log).await?;
    let gradle = ensure_gradle(data_dir, log).await?;

    log("ビルド中…（初回は依存ライブラリの取得で時間がかかります）".into());
    let mut cmd = tokio::process::Command::new(&gradle);
    cmd.args(["build", "--console=plain", "--warning-mode=summary"])
        .current_dir(project_dir)
        .env("JAVA_HOME", &java_home)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    {
        // 黒いコンソール窓を出さない
        cmd.creation_flags(0x0800_0000);
    }
    let mut child = cmd.spawn().map_err(err("Gradle を起動できません"))?;
    let stdout = BufReader::new(child.stdout.take().unwrap());
    let stderr = BufReader::new(child.stderr.take().unwrap());

    let mut out_lines = stdout.lines();
    let mut err_lines = stderr.lines();
    // 出力の終わり（EOF）ではなく、Gradle 本体の終了を待つ。
    // Gradle が起動したデーモンが出力のパイプを持ち続けるため、EOF は来ないことがある。
    let (mut out_done, mut err_done) = (false, false);
    let status = loop {
        tokio::select! {
            line = out_lines.next_line(), if !out_done => match line {
                Ok(Some(l)) => log(l),
                _ => out_done = true,
            },
            line = err_lines.next_line(), if !err_done => match line {
                Ok(Some(l)) => log(l),
                _ => err_done = true,
            },
            status = child.wait() => break status.map_err(err("Gradle の終了を待てません"))?,
        }
    };
    // 終了後に残っている出力を少しだけ読む
    let drain = async {
        loop {
            tokio::select! {
                line = out_lines.next_line(), if !out_done => match line {
                    Ok(Some(l)) => log(l),
                    _ => out_done = true,
                },
                line = err_lines.next_line(), if !err_done => match line {
                    Ok(Some(l)) => log(l),
                    _ => err_done = true,
                },
                else => break,
            }
        }
    };
    let _ = tokio::time::timeout(std::time::Duration::from_millis(500), drain).await;
    if !status.success() {
        return Err("ビルドに失敗しました。上のログのエラーを確認してください。".into());
    }

    let libs = project_dir.join("build").join("libs");
    let jar = std::fs::read_dir(&libs)
        .map_err(err("build/libs が見つかりません"))?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .find(|p| {
            let n = p.file_name().unwrap_or_default().to_string_lossy();
            n.ends_with(".jar") && !n.ends_with("-sources.jar") && !n.ends_with("-javadoc.jar")
        })
        .ok_or("jar ができていません")?;
    let out_dir = project_dir.join("output");
    std::fs::create_dir_all(&out_dir).map_err(err("output フォルダを作れません"))?;
    let dest = out_dir.join(jar.file_name().unwrap());
    std::fs::copy(&jar, &dest).map_err(err("jar をコピーできません"))?;
    Ok(dest)
}
