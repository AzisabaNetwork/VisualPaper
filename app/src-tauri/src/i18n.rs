//! ビルドログ・エラーの言語。フロントエンドが起動時に set_locale で画面の言語を伝える。
//! 文言は呼ぶ側に日本語と英語を並べて書く（tr / t!）。

use std::sync::atomic::{AtomicBool, Ordering};

static ENGLISH: AtomicBool = AtomicBool::new(false);

/// 画面の言語（"ja" / "en" …）を設定する。日本語以外は英語にする。
pub fn set_locale(lang: &str) {
    ENGLISH.store(!lang.starts_with("ja"), Ordering::Relaxed);
}

pub fn is_en() -> bool {
    ENGLISH.load(Ordering::Relaxed)
}

/// 決まった文言。
pub fn tr(ja: &'static str, en: &'static str) -> &'static str {
    if is_en() { en } else { ja }
}

/// 値を埋め込む文言: t!("{x} がありません", "{x} not found")。
#[macro_export]
macro_rules! t {
    ($ja:literal, $en:literal $(, $arg:expr)* $(,)?) => {
        if $crate::i18n::is_en() { format!($en $(, $arg)*) } else { format!($ja $(, $arg)*) }
    };
}
