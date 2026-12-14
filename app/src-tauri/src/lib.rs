#[macro_use]
mod i18n;
mod builder;
mod maven;

use builder::{BuildSpec, ProjectFile};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

fn data_dir(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    app.path().app_data_dir().map_err(|e| t!("データフォルダが見つかりません: {e}", "App data folder not found: {e}"))
}

fn project_dir(app: &AppHandle, name: &str) -> Result<std::path::PathBuf, String> {
    Ok(data_dir(app)?.join("projects").join(builder::safe_name(name)))
}

/// 生成したプロジェクトを書き出す（必要ならフォルダを開く）。書き出し先を返す。
#[tauri::command]
fn export_project(app: AppHandle, name: String, files: Vec<ProjectFile>, reveal: bool) -> Result<String, String> {
    let dir = project_dir(&app, &name)?;
    builder::write_project(&dir, &files)?;
    if reveal {
        let _ = app.opener().reveal_item_in_dir(dir.join("build.gradle.kts"));
    }
    Ok(dir.to_string_lossy().into_owned())
}

/// プロジェクトを書き出してビルドする。ログは on_log に 1 行ずつ流す。できた jar のパスを返す。
#[tauri::command]
async fn build_plugin(
    app: AppHandle,
    name: String,
    files: Vec<ProjectFile>,
    spec: BuildSpec,
    on_log: Channel<String>,
) -> Result<String, String> {
    let log = move |line: String| {
        let _ = on_log.send(line);
    };
    if spec.java_version > builder::JDK_FEATURE_VERSION {
        return Err(t!(
            "この Paper には Java {} が必要ですが、VisualPaper は Java {} までしか用意できません。",
            "This Paper version needs Java {}, but VisualPaper can only provide up to Java {}.",
            spec.java_version,
            builder::JDK_FEATURE_VERSION
        ));
    }
    let data = data_dir(&app)?;
    let dir = project_dir(&app, &name)?;
    builder::write_project(&dir, &files)?;
    log(t!("プロジェクト: {}", "Project: {}", dir.display()));
    let jar = builder::build(&data, &dir, &spec, &log).await?;
    let _ = app.opener().reveal_item_in_dir(&jar);
    Ok(jar.to_string_lossy().into_owned())
}

/// 画面の言語を伝える（ビルドログ・エラーの言語になる）。
#[tauri::command]
fn set_locale(lang: String) {
    i18n::set_locale(&lang);
}

/// プロジェクトファイルの拡張子。
const PROJECT_EXT: &str = "vpproj";

fn check_project_path(path: &str) -> Result<std::path::PathBuf, String> {
    let p = std::path::PathBuf::from(path);
    if p.extension().and_then(|e| e.to_str()) != Some(PROJECT_EXT) {
        return Err(t!("VisualPaper のプロジェクト（.{PROJECT_EXT}）ではありません: {path}", "Not a VisualPaper project (.{PROJECT_EXT}): {path}"));
    }
    Ok(p)
}

/// プロジェクトをファイルに保存する（パスは保存ダイアログで選んだもの）。
#[tauri::command]
fn save_project_file(path: String, content: String) -> Result<(), String> {
    let p = check_project_path(&path)?;
    // 書きかけで壊れないよう、一時ファイルに書いてから置き換える
    let tmp = p.with_extension(format!("{PROJECT_EXT}.part"));
    std::fs::write(&tmp, content).map_err(|e| t!("保存できません: {e}", "Cannot save: {e}"))?;
    std::fs::rename(&tmp, &p).map_err(|e| t!("保存できません: {e}", "Cannot save: {e}"))
}

/// プロジェクトファイルを読む（パスは開くダイアログで選んだもの）。
#[tauri::command]
fn load_project_file(path: String) -> Result<String, String> {
    let p = check_project_path(&path)?;
    std::fs::read_to_string(&p).map_err(|e| t!("開けません: {e}", "Cannot open: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![set_locale, export_project, build_plugin, save_project_file, load_project_file])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::builder;

    /// 実際に JDK・依存を取得してビルドする統合テスト（時間がかかるので明示的に実行する）:
    ///   VP_TEST_PROJECT=<書き出したプロジェクトのフォルダ> VP_TEST_SPEC=<BuildSpec の JSON ファイル> \
    ///   cargo test -- --ignored --nocapture
    #[tokio::test]
    #[ignore]
    async fn builds_generated_project() {
        let project = std::env::var("VP_TEST_PROJECT").expect("VP_TEST_PROJECT を指定してください");
        let project = std::path::Path::new(&project);
        let spec: builder::BuildSpec =
            serde_json::from_str(&std::fs::read_to_string(std::env::var("VP_TEST_SPEC").unwrap()).unwrap()).unwrap();
        let data = std::env::temp_dir().join("visualpaper-test-data");
        let log = |l: String| println!("{l}");
        let jar = builder::build(&data, project, &spec, &log).await.unwrap();
        assert!(jar.exists());
    }
}
