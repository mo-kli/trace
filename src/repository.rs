use super::*;
use std::collections::BTreeSet;
use std::path::{Component, PathBuf};

#[derive(Default, Clone)]
struct Tree {
    modes: BTreeMap<String, String>,
    blobs: BTreeMap<String, String>,
    links: BTreeMap<String, String>,
}
pub struct Index {
    pub files: Vec<Value>,
    pub modules: BTreeMap<String, Value>,
    locations: Vec<Location>,
}
#[derive(Clone)]
pub struct Store {
    pub root: PathBuf,
    pub dir: PathBuf,
    pub other: Option<PathBuf>,
}
impl Store {
    pub fn git(&self) -> Command {
        let mut c = Command::new("git");
        c.current_dir(&self.root)
            .env("GIT_NO_LAZY_FETCH", "1")
            .env("GIT_OPTIONAL_LOCKS", "0")
            .env_remove("GIT_INDEX_FILE")
            .arg("--literal-pathspecs");
        if let Some(other) = &self.other {
            c.env(
                "GIT_ALTERNATE_OBJECT_DIRECTORIES",
                serde_json::to_string(&other.join("objects")).unwrap(),
            );
        }
        c
    }
}
struct Location {
    dir: Store,
    base: String,
    head: String,
    path: String,
    oid: String,
}
fn command(dir: &Store) -> Command {
    let mut c = dir.git();
    // A deinitialized module can have a missing core.worktree. Only read objects.
    c.arg("--literal-pathspecs")
        .arg("--git-dir")
        .arg(&dir.dir)
        .arg("--work-tree=.")
        .env("GIT_NO_LAZY_FETCH", "1")
        .env_remove("GIT_INDEX_FILE");
    c
}
fn read(dir: &Store, a: &[&str]) -> Result<String, String> {
    let r = command(dir)
        .args(a)
        .stdin(Stdio::null())
        .output()
        .map_err(|e| e.to_string())?;
    if !r.status.success() {
        return Err(String::from_utf8_lossy(&r.stderr).into_owned());
    }
    Ok(String::from_utf8_lossy(&r.stdout).into_owned())
}
fn tree(dir: &Store, id: &str) -> Result<Tree, String> {
    let mut t = Tree::default();
    for s in read(dir, &["ls-tree", "-rz", id])?.split_terminator('\0') {
        let Some((meta, path)) = s.split_once('\t') else {
            continue;
        };
        t.modes
            .insert(path.into(), meta.split_whitespace().next().unwrap().into());
        let entries = if meta.starts_with("160000 ") {
            &mut t.links
        } else {
            &mut t.blobs
        };
        entries.insert(path.into(), meta.split_whitespace().nth(2).unwrap().into());
    }
    Ok(t)
}
fn names(dir: &Store, rev: &str) -> HashMap<String, String> {
    read(
        dir,
        &[
            "config",
            "--no-includes",
            "-z",
            "--blob",
            &format!("{rev}:.gitmodules"),
            "--get-regexp",
            r"^submodule\..*\.path$",
        ],
    )
    .unwrap_or_default()
    .split_terminator('\0')
    .filter_map(|line| {
        let (k, v) = line.split_once('\n')?;
        Some((
            v.to_owned(),
            k.strip_prefix("submodule.")?
                .strip_suffix(".path")?
                .to_owned(),
        ))
    })
    .collect()
}
fn safe(s: &str) -> bool {
    !s.is_empty()
        && Path::new(s)
            .components()
            .all(|c| matches!(c, Component::Normal(_)))
}
fn candidates(dir: &Store, full: &str, names: &[&str]) -> Vec<PathBuf> {
    let mut dirs = vec![];
    if safe(full) {
        if let Ok(p) = dir.root.join(full).canonicalize() {
            if p.starts_with(&dir.root) {
                let dot = p.join(".git");
                if let Ok(g) = read(
                    dir,
                    &["rev-parse", "--resolve-git-dir", &dot.to_string_lossy()],
                ) {
                    dirs.push(PathBuf::from(g.trim_end()))
                }
            }
        }
    }
    for name in names {
        if safe(name) {
            let p = dir.dir.join("modules").join(name);
            if p.is_dir() && !dirs.contains(&p) {
                dirs.push(p)
            }
        }
    }
    dirs
}
fn substores(
    dir: &Store,
    full: &str,
    path: &str,
    before: &HashMap<String, String>,
    after: &HashMap<String, String>,
) -> Vec<Store> {
    candidates(
        dir,
        full,
        &[
            after.get(path).map_or(path, String::as_str),
            before.get(path).map_or(path, String::as_str),
            path,
        ],
    )
    .into_iter()
    .map(|sub| {
        let alt = dir.other.as_ref().and_then(|d| {
            [before.get(path).map_or(path, String::as_str), path]
                .into_iter()
                .filter(|n| safe(n))
                .map(|n| d.join("modules").join(n))
                .find(|p| p.is_dir())
        });
        Store {
            root: dir.root.clone(),
            dir: sub,
            other: alt,
        }
    })
    .collect()
}
fn empty_tree(dir: &Store, a: Option<&str>, b: Option<&str>) -> Result<String, String> {
    let empty = if a.is_none() || b.is_none() {
        read(dir, &["hash-object", "-t", "tree", "--stdin"])?
            .trim()
            .to_owned()
    } else {
        String::new()
    };
    Ok(empty)
}
#[derive(Default)]
struct Totals {
    count: usize,
    plus: u64,
    minus: u64,
    paths: Vec<String>,
    rows: Vec<Value>,
    partial: bool,
}
pub fn preview(dir: &Store, a: &str, b: &str) -> Result<Value, String> {
    let mut t = Totals::default();
    t.visit(dir, "", Some(a), Some(b), 0)?;
    Ok(
        json!({"base":a,"head":b,"count":t.count,"plus":t.plus,"minus":t.minus,"paths":t.paths,"breakdown":t.rows,"partial":t.partial}),
    )
}
impl Totals {
    // One Git diff per changed repository. Never walk unchanged trees or parse source.
    fn visit(
        &mut self,
        dir: &Store,
        prefix: &str,
        a: Option<&str>,
        b: Option<&str>,
        depth: usize,
    ) -> Result<(), String> {
        if depth > 32 {
            return Err("Submodule nesting limit reached".into());
        }
        let empty = empty_tree(dir, a, b)?;
        let base = a.unwrap_or(&empty);
        let head = b.unwrap_or(&empty);
        let output = read(
            dir,
            &[
                "diff",
                "--no-ext-diff",
                "--no-textconv",
                "--no-renames",
                "--ignore-submodules=none",
                "--raw",
                "--no-abbrev",
                "--numstat",
                "-z",
                base,
                head,
                "--",
            ],
        )?;
        let mut rows = output.split_terminator('\0').peekable();
        let mut links = BTreeMap::new();
        while rows.peek().is_some_and(|s| s.starts_with(':')) {
            let mut fields = rows.next().unwrap()[1..].split_whitespace();
            let old = fields.next() == Some("160000");
            let new = fields.next() == Some("160000");
            let path = rows.next().ok_or("Missing Git path")?;
            if old || new {
                links.insert(
                    path,
                    (fields.next().filter(|_| old), fields.next().filter(|_| new)),
                );
            }
        }
        let (mut count, mut plus, mut minus) = (0, 0u64, 0u64);
        for row in rows {
            let mut parts = row.splitn(3, '\t');
            let add = parts.next().unwrap_or("");
            let del = parts.next().unwrap_or("");
            let path = parts.next().ok_or("Invalid Git numstat")?;
            if links.contains_key(path) {
                continue;
            }
            count += 1;
            plus += add.parse::<u64>().unwrap_or_default();
            minus += del.parse::<u64>().unwrap_or_default();
            if self.paths.len() < 6 {
                self.paths.push(format!("{prefix}{path}"))
            }
        }
        self.count += count;
        self.plus += plus;
        self.minus += minus;
        self.rows.push(json!({"path":prefix.trim_end_matches('/'),"count":count,"plus":plus,"minus":minus,"available":true}));
        if links.is_empty() {
            return Ok(());
        }
        let before = names(dir, base);
        let after = names(dir, head);
        for (path, (from, to)) in links {
            let full = format!("{prefix}{path}");
            if !substores(dir, &full, path, &before, &after)
                .into_iter()
                .any(|s| {
                    self.visit(&s, &format!("{full}/"), from, to, depth + 1)
                        .is_ok()
                })
            {
                self.partial = true;
                self.rows.push(json!({"path":full,"available":false}));
            }
        }
        Ok(())
    }
}

impl Index {
    pub fn build(dir: &Store, base: &str, head: &str) -> Result<Self, String> {
        let mut index = Self {
            files: vec![],
            locations: vec![],
            modules: BTreeMap::new(),
        };
        index.scan(dir, "", Some(base), Some(head), 0, &topic_pattern())?;
        Ok(index)
    }
    pub fn content(&self, i: usize) -> Value {
        let l = &self.locations[i];
        let source = if self.files[i]["stats"][0] == "-" {
            "Binary file".into()
        } else {
            read(&l.dir, &["cat-file", "blob", &l.oid])
                .ok()
                .filter(|s| !s.contains('\0'))
                .unwrap_or_else(|| "Binary file or unavailable blob".into())
        };
        let patch = if self.files[i]["stats"].is_null() {
            String::new()
        } else {
            read(
                &l.dir,
                &[
                    "diff",
                    "--no-renames",
                    "--no-color",
                    "--no-ext-diff",
                    "--no-textconv",
                    "-U6",
                    &l.base,
                    &l.head,
                    "--",
                    &l.path,
                ],
            )
            .unwrap_or_else(|e| format!("Patch unavailable: {e}"))
        };
        json!({"source":source,"patch":patch})
    }
    fn scan(
        &mut self,
        dir: &Store,
        prefix: &str,
        a: Option<&str>,
        b: Option<&str>,
        depth: usize,
        ros: &Regex,
    ) -> Result<(), String> {
        if depth > 32 {
            return Err("Submodule nesting limit reached".into());
        }
        let empty = empty_tree(dir, a, b)?;
        let base = a.unwrap_or(&empty);
        let head = b.unwrap_or(&empty);
        let left = tree(dir, base)?;
        let right = if base == head {
            left.clone()
        } else {
            tree(dir, head)?
        };
        let old = left.blobs;
        let new = right.blobs;
        let mut paths = old.clone();
        paths.extend(new.clone());
        let mut stats = HashMap::new();
        for row in read(
            dir,
            &[
                "diff",
                "--no-ext-diff",
                "--no-textconv",
                "--no-renames",
                "--ignore-submodules=none",
                "--numstat",
                "-z",
                &base,
                &head,
                "--",
            ],
        )?
        .split_terminator('\0')
        {
            let mut p = row.splitn(3, '\t');
            let add = p.next().unwrap();
            let del = p.next().unwrap();
            stats.insert(p.next().unwrap().to_string(), json!([add, del]));
        }

        let mut batch = command(dir)
            .args(["cat-file", "--batch"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut reader = BufReader::new(batch.stdout.take().unwrap());

        for (path, oid) in &paths {
            let mut data = json!({"symbols":[],"calls":[],"topics":[]});
            let mut before = json!([]);
            if matches!(
                Path::new(path).extension().and_then(|e| e.to_str()),
                Some("py" | "cpp" | "cc" | "cxx" | "h" | "hpp" | "hh" | "hxx" | "msg")
            ) {
                for id in std::iter::once(oid).chain(old.get(path).filter(|x| *x != oid)) {
                    writeln!(batch.stdin.as_mut().unwrap(), "{id}").unwrap();
                    let mut line = String::new();
                    reader.read_line(&mut line).unwrap();
                    let Some(size) = line
                        .split_whitespace()
                        .nth(2)
                        .and_then(|x| x.parse::<usize>().ok())
                    else {
                        continue;
                    };
                    if size > 2_000_000 {
                        std::io::copy(
                            &mut reader.by_ref().take(size as u64 + 1),
                            &mut std::io::sink(),
                        )
                        .unwrap();
                        continue;
                    }
                    let mut buf = vec![0; size + 1];
                    reader.read_exact(&mut buf).unwrap();
                    let mut info = analyze_blob(
                        path,
                        &String::from_utf8_lossy(&buf[..size]),
                        ros,
                        old.contains_key(path)
                            && new.contains_key(path)
                            && stats.contains_key(path),
                        stats.contains_key(path),
                    );
                    let digest = info.as_object_mut().unwrap().remove("digest").unwrap();
                    if id == oid {
                        data = info;
                        data["digest"] = digest;
                    } else {
                        data["signals"] = json!(signals::compare(&digest, &data["digest"]));
                        before = info["symbols"].clone();
                        data["prior"] = json!({"calls":info["calls"],"aliases":info["aliases"],"topics":info["topics"],"imports":info["imports"]});
                    }
                }
            }
            data.as_object_mut().unwrap().remove("digest");
            data["before"] = before;
            data["path"] = json!(format!("{prefix}{path}"));
            if stats.contains_key(path) {
                data["revision"] = json!([new.get(path), right.modes.get(path)]);
            }
            data["stats"] = json!(stats.get(path));
            data["status"] = json!(if !new.contains_key(path) {
                "Deleted"
            } else if !old.contains_key(path) {
                "Added"
            } else if stats.contains_key(path) {
                "Modified"
            } else {
                "Unchanged"
            });
            self.files.push(data);
            self.locations.push(Location {
                dir: dir.clone(),
                path: path.clone(),
                base: base.into(),
                head: head.into(),
                oid: oid.clone(),
            });
        }
        drop(batch.stdin.take());
        batch.wait().unwrap();
        let links: BTreeSet<_> = left.links.keys().chain(right.links.keys()).collect();
        if links.is_empty() {
            return Ok(());
        }
        let before = names(dir, base);
        let after = if base == head {
            before.clone()
        } else {
            names(dir, head)
        };
        for path in links {
            let full = format!("{prefix}{path}");
            let from = left.links.get(path).map(String::as_str);
            let to = right.links.get(path).map(String::as_str);
            let mut available = false;
            for sub in substores(dir, &full, path, &before, &after) {
                if self
                    .scan(&sub, &format!("{full}/"), from, to, depth + 1, ros)
                    .is_ok()
                {
                    available = true;
                    break;
                }
            }
            self.modules.insert(
                full.clone(),
                json!({"base":from,"head":to,"available":available}),
            );
            if !available {
                eprintln!("Submodule unavailable — {full}. Initialize it and fetch both pinned commits locally, then restart Trace.");
            }
        }
        Ok(())
    }
}
