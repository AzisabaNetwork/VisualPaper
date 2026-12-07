mod builder;

use builder::ProjectFile;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

fn data_dir(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    app.path().app_data_dir().map_err(|e| format!("データフォルダが見つかりません: {e}"))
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
    java_version: u32,
    on_log: Channel<String>,
) -> Result<String, String> {
    let log = move |line: String| {
        let _ = on_log.send(line);
    };
    if java_version > builder::JDK_FEATURE_VERSION {
        return Err(format!(
            "この Paper には Java {java_version} が必要ですが、VisualPaper は Java {} までしか用意できません。",
            builder::JDK_FEATURE_VERSION
        ));
    }
    let data = data_dir(&app)?;
    let dir = project_dir(&app, &name)?;
    builder::write_project(&dir, &files)?;
    log(format!("プロジェクト: {}", dir.display()));
    let jar = builder::build(&data, &dir, &log).await?;
    let _ = app.opener().reveal_item_in_dir(&jar);
    Ok(jar.to_string_lossy().into_owned())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![export_project, build_plugin])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::builder;

    /// 実際に JDK・Gradle を取得してビルドする統合テスト（時間がかかるので明示的に実行する）:
    ///   VP_TEST_PROJECT=<生成済みプロジェクトのフォルダ> cargo test -- --ignored --nocapture
    #[tokio::test]
    #[ignore]
    async fn builds_generated_project() {
        let project = std::env::var("VP_TEST_PROJECT").expect("VP_TEST_PROJECT を指定してください");
        let data = std::env::temp_dir().join("visualpaper-test-data");
        let log = |l: String| println!("{l}");
        let jar = builder::build(&data, std::path::Path::new(&project), &log).await.unwrap();
        assert!(jar.exists());
    }
}
