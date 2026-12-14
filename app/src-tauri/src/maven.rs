//! 小さな Maven 依存解決。Gradle を使わずに、paper-api や Kotlin コンパイラの jar と
//! その推移的な依存を集める。
//!
//! - 取得した jar・pom はアプリのデータフォルダ `maven/`（Maven のローカルリポジトリと同じ並び）に保存し、次からはそれを使う
//! - PC にすでにある `~/.m2/repository` と Gradle のキャッシュ（`~/.gradle/caches/modules-2`）にあれば、ダウンロードせずにそれを使う
//! - 親 pom・プロパティ（`${...}`）・dependencyManagement（BOM の import を含む）・除外・optional・スコープに対応
//! - 競合は Maven と同じく「近いほうが勝つ」（同じ深さなら先に出てきたほう）

use crate::builder::{download, err, Log};
use crate::i18n::tr;
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};

/// 探しに行くリポジトリ（上から順に）。
pub const REPOSITORIES: &[&str] = &[
    "https://repo.maven.apache.org/maven2",
    "https://repo.papermc.io/repository/maven-public",
];

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Coord {
    pub group: String,
    pub artifact: String,
    pub version: String,
}

impl Coord {
    /// `group:artifact:version` を読む。
    pub fn parse(s: &str) -> Result<Coord, String> {
        let p: Vec<&str> = s.trim().split(':').collect();
        if p.len() != 3 || p.iter().any(|x| x.is_empty()) {
            return Err(t!("依存の書き方が正しくありません（group:artifact:version）: {s}", "Invalid dependency (expected group:artifact:version): {s}"));
        }
        Ok(Coord { group: p[0].into(), artifact: p[1].into(), version: p[2].into() })
    }
    fn ga(&self) -> (String, String) {
        (self.group.clone(), self.artifact.clone())
    }
    fn dir(&self) -> String {
        format!("{}/{}/{}", self.group.replace('.', "/"), self.artifact, self.version)
    }
}

impl std::fmt::Display for Coord {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}:{}:{}", self.group, self.artifact, self.version)
    }
}

#[derive(Clone, Debug, Default)]
struct Dep {
    group: String,
    artifact: String,
    version: Option<String>,
    scope: Option<String>,
    kind: Option<String>,
    classifier: Option<String>,
    optional: bool,
    exclusions: Vec<(String, String)>,
}

#[derive(Clone, Debug, Default)]
struct Pom {
    group: String,
    artifact: String,
    version: String,
    packaging: String,
    parent: Option<Coord>,
    properties: HashMap<String, String>,
    managed: Vec<Dep>,
    deps: Vec<Dep>,
}

// ---------------- pom の読み込み ----------------

fn child<'a, 'i>(n: roxmltree::Node<'a, 'i>, name: &str) -> Option<roxmltree::Node<'a, 'i>> {
    n.children().find(|c| c.is_element() && c.tag_name().name() == name)
}

fn text(n: roxmltree::Node, name: &str) -> Option<String> {
    child(n, name).and_then(|c| c.text()).map(|t| t.trim().to_string()).filter(|t| !t.is_empty())
}

fn read_deps(parent: Option<roxmltree::Node>) -> Vec<Dep> {
    let Some(parent) = parent else { return vec![] };
    parent
        .children()
        .filter(|c| c.is_element() && c.tag_name().name() == "dependency")
        .map(|d| Dep {
            group: text(d, "groupId").unwrap_or_default(),
            artifact: text(d, "artifactId").unwrap_or_default(),
            version: text(d, "version"),
            scope: text(d, "scope"),
            kind: text(d, "type"),
            classifier: text(d, "classifier"),
            optional: text(d, "optional").is_some_and(|o| o == "true"),
            exclusions: child(d, "exclusions")
                .map(|ex| {
                    ex.children()
                        .filter(|c| c.is_element() && c.tag_name().name() == "exclusion")
                        .map(|e| (text(e, "groupId").unwrap_or_default(), text(e, "artifactId").unwrap_or_default()))
                        .collect()
                })
                .unwrap_or_default(),
        })
        .collect()
}

fn parse_pom(xml: &str) -> Result<Pom, String> {
    let doc = roxmltree::Document::parse(xml).map_err(err(tr("pom を読めません", "Cannot read pom")))?;
    let root = doc.root_element();
    let parent = child(root, "parent").map(|p| Coord {
        group: text(p, "groupId").unwrap_or_default(),
        artifact: text(p, "artifactId").unwrap_or_default(),
        version: text(p, "version").unwrap_or_default(),
    });
    let mut properties = HashMap::new();
    if let Some(props) = child(root, "properties") {
        for p in props.children().filter(|c| c.is_element()) {
            properties.insert(p.tag_name().name().to_string(), p.text().unwrap_or("").trim().to_string());
        }
    }
    Ok(Pom {
        group: text(root, "groupId").or_else(|| parent.as_ref().map(|p| p.group.clone())).unwrap_or_default(),
        artifact: text(root, "artifactId").unwrap_or_default(),
        version: text(root, "version").or_else(|| parent.as_ref().map(|p| p.version.clone())).unwrap_or_default(),
        packaging: text(root, "packaging").unwrap_or_else(|| "jar".into()),
        managed: read_deps(child(root, "dependencyManagement").and_then(|m| child(m, "dependencies"))),
        deps: read_deps(child(root, "dependencies")),
        parent,
        properties,
    })
}

/// `${name}` をプロパティで置き換える（入れ子も何回か展開する）。
fn interpolate(s: &str, props: &HashMap<String, String>) -> String {
    let mut s = s.to_string();
    for _ in 0..10 {
        if !s.contains("${") {
            break;
        }
        let mut out = String::new();
        let mut rest = s.as_str();
        let mut changed = false;
        while let Some(start) = rest.find("${") {
            out.push_str(&rest[..start]);
            let after = &rest[start + 2..];
            match after.find('}') {
                Some(end) => {
                    let key = &after[..end];
                    match props.get(key) {
                        Some(v) => {
                            out.push_str(v);
                            changed = true;
                        }
                        None => out.push_str(&rest[start..start + 3 + end]),
                    }
                    rest = &after[end + 1..];
                }
                None => {
                    out.push_str(&rest[start..]);
                    rest = "";
                }
            }
        }
        out.push_str(rest);
        s = out;
        if !changed {
            break;
        }
    }
    s
}

/// バージョンの範囲（`[1.0,2.0)` など）は、書かれている中で最初のバージョンを使う。
fn pick_version(v: &str) -> String {
    let v = v.trim();
    if v.starts_with('[') || v.starts_with('(') {
        let inner = v.trim_start_matches(['[', '(']).trim_end_matches([']', ')']);
        inner.split(',').map(str::trim).find(|x| !x.is_empty()).unwrap_or(inner).to_string()
    } else {
        v.to_string()
    }
}

// ---------------- 解決 ----------------

pub struct Resolver<'a> {
    /// アプリのデータフォルダの maven/
    cache: PathBuf,
    /// 読み取り専用で使う、PC にすでにあるキャッシュ
    m2: Option<PathBuf>,
    gradle: Option<PathBuf>,
    log: Log<'a>,
    poms: HashMap<Coord, Pom>,
    /// SNAPSHOT の実際のファイル名（タイムスタンプ付き）
    snapshots: HashMap<Coord, Option<String>>,
    offline_warned: bool,
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from)
}

impl<'a> Resolver<'a> {
    pub fn new(data_dir: &Path, log: Log<'a>) -> Self {
        let home = home_dir();
        let m2 = home.as_ref().map(|h| h.join(".m2").join("repository")).filter(|p| p.is_dir());
        let gradle_home = std::env::var_os("GRADLE_USER_HOME")
            .map(PathBuf::from)
            .or_else(|| home.as_ref().map(|h| h.join(".gradle")));
        let gradle = gradle_home
            .map(|g| g.join("caches").join("modules-2").join("files-2.1"))
            .filter(|p| p.is_dir());
        Resolver {
            cache: data_dir.join("maven"),
            m2,
            gradle,
            log,
            poms: HashMap::new(),
            snapshots: HashMap::new(),
            offline_warned: false,
        }
    }

    /// PC にすでにあるファイルを探す（~/.m2 → Gradle のキャッシュ）。
    fn find_existing(&self, c: &Coord, file: &str) -> Option<PathBuf> {
        if let Some(m2) = &self.m2 {
            let p = m2.join(c.dir()).join(file);
            if p.is_file() {
                return Some(p);
            }
        }
        if let Some(g) = &self.gradle {
            let dir = g.join(&c.group).join(&c.artifact).join(&c.version);
            for hash in std::fs::read_dir(dir).ok()?.filter_map(|e| e.ok()) {
                let p = hash.path().join(file);
                if p.is_file() {
                    return Some(p);
                }
            }
        }
        None
    }

    /// SNAPSHOT の、リポジトリ上のファイル名に使うバージョン（タイムスタンプ付き）を調べる。
    async fn snapshot_value(&mut self, c: &Coord) -> Option<String> {
        if let Some(v) = self.snapshots.get(c) {
            return v.clone();
        }
        let local = self.cache.join(c.dir()).join("maven-metadata-visualpaper.xml");
        let mut xml = None;
        for repo in REPOSITORIES {
            let url = format!("{repo}/{}/maven-metadata.xml", c.dir());
            if download(&url, &local, None).await.is_ok() {
                xml = std::fs::read_to_string(&local).ok();
                break;
            }
        }
        // ネットにつながらなければ前回のものを使う
        let xml = xml.or_else(|| std::fs::read_to_string(&local).ok());
        let value = xml.and_then(|xml| {
            let doc = roxmltree::Document::parse(&xml).ok()?;
            let sv = doc
                .descendants()
                .filter(|n| n.is_element() && n.tag_name().name() == "snapshotVersion")
                .find(|n| text(*n, "extension").as_deref() == Some("jar") && text(*n, "classifier").is_none())
                .and_then(|n| text(n, "value"));
            sv.or_else(|| {
                let snap = doc.descendants().find(|n| n.is_element() && n.tag_name().name() == "snapshot")?;
                let base = c.version.trim_end_matches("-SNAPSHOT");
                Some(format!("{base}-{}-{}", text(snap, "timestamp")?, text(snap, "buildNumber")?))
            })
        });
        self.snapshots.insert(c.clone(), value.clone());
        value
    }

    /// group:artifact:version の拡張子 ext（classifier 付きも可）のファイルを用意する。
    async fn fetch(&mut self, c: &Coord, classifier: Option<&str>, ext: &str) -> Result<PathBuf, String> {
        let suffix = classifier.map(|cl| format!("-{cl}")).unwrap_or_default();
        let plain = format!("{}-{}{suffix}.{ext}", c.artifact, c.version);
        let snapshot = c.version.ends_with("-SNAPSHOT");
        let remote_name = if snapshot {
            match self.snapshot_value(c).await {
                Some(v) => format!("{}-{v}{suffix}.{ext}", c.artifact),
                None => plain.clone(),
            }
        } else {
            plain.clone()
        };
        let target = self.cache.join(c.dir()).join(&remote_name);
        if target.is_file() {
            return Ok(target);
        }
        if !snapshot {
            if let Some(p) = self.find_existing(c, &plain) {
                return Ok(p);
            }
        }
        let mut last_err = String::new();
        for repo in REPOSITORIES {
            let url = format!("{repo}/{}/{remote_name}", c.dir());
            match download(&url, &target, if ext == "jar" { Some(self.log) } else { None }).await {
                Ok(()) => return Ok(target),
                Err(e) => last_err = e,
            }
        }
        // SNAPSHOT で取得に失敗したら、前に取ったもの（どのタイムスタンプでも）を使う
        if snapshot {
            if let Some(p) = self.find_existing(c, &plain).or_else(|| self.any_cached(c, &suffix, ext)) {
                return Ok(p);
            }
        }
        if !self.offline_warned && !last_err.contains("HTTP") {
            self.offline_warned = true;
            (self.log)(tr("インターネットにつながらないようです。ダウンロード済みのものだけで続けます。", "No internet connection. Continuing with already downloaded files only.").into());
        }
        Err(t!("{c} の {ext} が見つかりません（{last_err}）", "{ext} of {c} not found ({last_err})"))
    }

    fn any_cached(&self, c: &Coord, suffix: &str, ext: &str) -> Option<PathBuf> {
        let mut found: Vec<PathBuf> = std::fs::read_dir(self.cache.join(c.dir()))
            .ok()?
            .filter_map(|e| e.ok())
            .map(|e| e.path())
            .filter(|p| {
                let n = p.file_name().unwrap_or_default().to_string_lossy().to_string();
                n.starts_with(&c.artifact) && n.ends_with(&format!("{suffix}.{ext}"))
            })
            .collect();
        found.sort();
        found.pop()
    }

    /// 親 pom を反映し、プロパティを展開した pom を返す。
    async fn effective_pom(&mut self, c: &Coord, depth: usize) -> Result<Pom, String> {
        {
            if let Some(p) = self.poms.get(c) {
                return Ok(p.clone());
            }
            if depth > 20 {
                return Err(t!("{c} の親 pom が深すぎます", "Parent pom chain of {c} is too deep"));
            }
            let path = self.fetch(c, None, "pom").await?;
            let xml = std::fs::read_to_string(&path).map_err(err(tr("pom を読めません", "Cannot read pom")))?;
            let mut pom = parse_pom(&xml)?;

            // 親を反映
            let mut props: HashMap<String, String> = HashMap::new();
            let mut managed = vec![];
            let mut deps = vec![];
            if let Some(parent) = pom.parent.clone() {
                match Box::pin(self.effective_pom(&parent, depth + 1)).await {
                    Ok(pp) => {
                        props = pp.properties.clone();
                        props.insert("project.parent.version".into(), pp.version.clone());
                        props.insert("project.parent.groupId".into(), pp.group.clone());
                        props.insert("parent.version".into(), pp.version.clone());
                        managed = pp.managed;
                        deps = pp.deps;
                    }
                    Err(e) => (self.log)(t!("  注意: {parent}（{c} の親）を読めませんでした: {e}", "  Warning: could not read {parent} (parent of {c}): {e}")),
                }
            }
            props.extend(pom.properties.drain());
            for (k, v) in [
                ("project.version", &pom.version),
                ("pom.version", &pom.version),
                ("version", &pom.version),
                ("project.groupId", &pom.group),
                ("pom.groupId", &pom.group),
                ("groupId", &pom.group),
                ("project.artifactId", &pom.artifact),
                ("artifactId", &pom.artifact),
            ] {
                props.insert(k.into(), v.clone());
            }
            let fix = |d: &mut Dep| {
                d.group = interpolate(&d.group, &props);
                d.artifact = interpolate(&d.artifact, &props);
                d.version = d.version.as_ref().map(|v| pick_version(&interpolate(v, &props)));
                d.scope = d.scope.as_ref().map(|v| interpolate(v, &props));
                d.classifier = d.classifier.as_ref().map(|v| interpolate(v, &props));
            };
            let mut own_managed = std::mem::take(&mut pom.managed);
            own_managed.iter_mut().for_each(fix);
            let mut own_deps = std::mem::take(&mut pom.deps);
            own_deps.iter_mut().for_each(fix);

            // dependencyManagement：自分のものが親より優先。BOM（scope import）は展開する。
            let mut merged: Vec<Dep> = vec![];
            let mut imported: Vec<Dep> = vec![];
            for d in own_managed {
                if d.scope.as_deref() == Some("import") && d.kind.as_deref() == Some("pom") {
                    if let Some(v) = &d.version {
                        let bom = Coord { group: d.group.clone(), artifact: d.artifact.clone(), version: v.clone() };
                        match Box::pin(self.effective_pom(&bom, depth + 1)).await {
                            Ok(b) => imported.extend(b.managed),
                            Err(e) => (self.log)(t!("  注意: BOM {bom} を読めませんでした: {e}", "  Warning: could not read BOM {bom}: {e}")),
                        }
                    }
                } else {
                    merged.push(d);
                }
            }
            merged.extend(imported);
            merged.extend(managed);
            deps.extend(own_deps);

            pom.properties = props;
            pom.managed = merged;
            pom.deps = deps;
            self.poms.insert(c.clone(), pom.clone());
            Ok(pom)
        }
    }

    /// roots と、その推移的な依存の jar を集める。
    /// runtime が false ならコンパイル用（compile スコープだけ）、true なら実行用（runtime スコープも含む）。
    pub async fn resolve(&mut self, roots: &[Coord], runtime: bool) -> Result<Vec<PathBuf>, String> {
        let wanted = |scope: Option<&str>| match scope.unwrap_or("compile") {
            "compile" => true,
            "runtime" => runtime,
            _ => false,
        };
        // (座標, 除外, 深さ)
        let mut queue: VecDeque<(Coord, HashSet<(String, String)>, usize)> =
            roots.iter().map(|c| (c.clone(), HashSet::new(), 0)).collect();
        let mut chosen: HashSet<(String, String)> = HashSet::new();
        let mut jars = vec![];
        while let Some((c, excl, depth)) = queue.pop_front() {
            if !chosen.insert(c.ga()) {
                continue; // もっと近い（か先に出た）バージョンがすでに選ばれている
            }
            let pom = match self.effective_pom(&c, 0).await {
                Ok(p) => Some(p),
                Err(e) if depth == 0 => return Err(e),
                Err(e) => {
                    (self.log)(t!("  注意: {c} の pom を読めません（依存は飛ばします）: {e}", "  Warning: cannot read the pom of {c} (skipping its dependencies): {e}"));
                    None
                }
            };
            let packaging = pom.as_ref().map(|p| p.packaging.as_str()).unwrap_or("jar");
            if packaging != "pom" {
                match self.fetch(&c, None, "jar").await {
                    Ok(p) => jars.push(p),
                    Err(e) if depth == 0 => return Err(e),
                    Err(e) => (self.log)(t!("  注意: {e}", "  Warning: {e}")),
                }
            }
            let Some(pom) = pom else { continue };
            for d in &pom.deps {
                if d.optional || d.group.is_empty() || d.artifact.is_empty() {
                    continue;
                }
                let m = pom.managed.iter().find(|m| m.group == d.group && m.artifact == d.artifact);
                let scope = d.scope.clone().or_else(|| m.and_then(|m| m.scope.clone()));
                if !wanted(scope.as_deref()) {
                    continue;
                }
                if d.kind.as_deref().is_some_and(|k| k != "jar" && k != "bundle") || d.classifier.is_some() {
                    continue; // test-jar やネイティブなどは使わない
                }
                if excl.contains(&(d.group.clone(), d.artifact.clone()))
                    || excl.contains(&(d.group.clone(), "*".into()))
                    || excl.contains(&("*".into(), "*".into()))
                {
                    continue;
                }
                let Some(version) = d.version.clone().or_else(|| m.and_then(|m| m.version.clone())) else {
                    (self.log)(t!("  注意: {}:{} のバージョンがわかりません（{c} の依存）", "  Warning: unknown version of {}:{} (dependency of {c})", d.group, d.artifact));
                    continue;
                };
                if version.contains("${") {
                    (self.log)(t!("  注意: {}:{}:{version} のバージョンを展開できません", "  Warning: cannot resolve the version {}:{}:{version}", d.group, d.artifact));
                    continue;
                }
                let mut ex = excl.clone();
                ex.extend(d.exclusions.iter().cloned());
                ex.extend(m.map(|m| m.exclusions.clone()).unwrap_or_default());
                queue.push_back((
                    Coord { group: d.group.clone(), artifact: d.artifact.clone(), version },
                    ex,
                    depth + 1,
                ));
            }
        }
        Ok(jars)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn interpolates_nested_properties() {
        let mut p = HashMap::new();
        p.insert("a".to_string(), "${b}.1".to_string());
        p.insert("b".to_string(), "2".to_string());
        assert_eq!(interpolate("v${a}-${missing}", &p), "v2.1-${missing}");
    }

    #[test]
    fn picks_lower_bound_of_range() {
        assert_eq!(pick_version("[1.2,2.0)"), "1.2");
        assert_eq!(pick_version("3.0"), "3.0");
    }

    #[test]
    fn parses_pom() {
        let pom = parse_pom(
            r#"<project xmlns="http://maven.apache.org/POM/4.0.0">
              <parent><groupId>g</groupId><artifactId>p</artifactId><version>1</version></parent>
              <artifactId>a</artifactId>
              <properties><x.version>2</x.version></properties>
              <dependencies>
                <dependency><groupId>g</groupId><artifactId>x</artifactId><version>${x.version}</version>
                  <exclusions><exclusion><groupId>e</groupId><artifactId>f</artifactId></exclusion></exclusions>
                </dependency>
                <dependency><groupId>g</groupId><artifactId>y</artifactId><optional>true</optional></dependency>
              </dependencies>
            </project>"#,
        )
        .unwrap();
        assert_eq!(pom.group, "g");
        assert_eq!(pom.version, "1");
        assert_eq!(pom.deps.len(), 2);
        assert_eq!(pom.deps[0].exclusions, vec![("e".to_string(), "f".to_string())]);
        assert!(pom.deps[1].optional);
    }
}
