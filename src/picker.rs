use super::*;
use repository::{Index, Store};
use std::path::PathBuf;
type Result<T> = std::result::Result<T, String>;
fn run(c: &mut Command, args: &[&str]) -> Result<String> {
    let output = c
        .args(args)
        .stdin(Stdio::null())
        .output()
        .map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned());
    }
    Ok(String::from_utf8_lossy(&output.stdout)
        .trim_end_matches(['\n', '\r'])
        .to_owned())
}
fn root(path: &str) -> Result<Store> {
    let mut cmd = Command::new("git");
    cmd.current_dir(path);
    let top = run(&mut cmd, &["rev-parse", "--show-toplevel"])?;
    let dir = run(
        Command::new("git").current_dir(&top),
        &["rev-parse", "--path-format=absolute", "--git-common-dir"],
    )?;
    Ok(Store {
        root: top.into(),
        dir: dir.into(),
        other: None,
    })
}
fn resolve(repo: &Store, name: &str) -> Result<String> {
    if name.is_empty() || name.contains(':') || name.contains("..") {
        return Err("Choose a branch, tag or commit".into());
    }
    run(
        &mut repo.git(),
        &[
            "rev-parse",
            "--verify",
            "--end-of-options",
            &format!("{name}^{{commit}}"),
        ],
    )
}
fn pair(p: &Value) -> Result<(Store, String, String)> {
    let path = p["root"].as_str().unwrap_or(".");
    let base_path = p["baseRoot"].as_str().unwrap_or(".");
    let mut repo = root(path)?;
    let left = if path == base_path {
        repo.clone()
    } else {
        root(base_path)?
    };
    let mut a = resolve(&left, p["base"].as_str().unwrap_or("HEAD^"))?;
    let b = resolve(&repo, p["head"].as_str().unwrap_or("HEAD"))?;
    if left.dir != repo.dir {
        repo.other = Some(left.dir)
    }
    if p["merge"] == true {
        a = run(&mut repo.git(), &["merge-base", &a, &b])
            .map_err(|_| "No common ancestor. Choose direct comparison.")?
    }
    Ok((repo, a, b))
}
pub struct Review {
    pub index: Index,
    pub info: String,
}
pub fn build(p: &Value) -> Result<Review> {
    let (repo, base, head) = pair(p)?;
    let title = run(&mut repo.git(), &["log", "-1", "--format=%s", &head])?;
    let index = Index::build(&repo, &base, &head)?;
    let commits = run(
        &mut repo.git(),
        &["rev-list", "--count", &format!("{base}..{head}")],
    )?
    .parse::<usize>()
    .unwrap_or(1);
    let info=json!({"commits":commits,"repo":repo.root.file_name().unwrap_or_default().to_string_lossy(),"root":repo.root,"baseRoot":p["baseRoot"],"title":title,"base":base,"head":head,"range":p["range"],"files":index.files,"modules":index.modules}).to_string();
    Ok(Review { index, info })
}
pub fn initial(range: &str) -> Result<Review> {
    let (a, b) = range
        .split_once("...")
        .or_else(|| range.split_once(".."))
        .ok_or("Use base..head")?;
    let path = root(".")?.root;
    build(
        &json!({"root":path,"baseRoot":path,"base":a,"head":b,"range":range,"merge":range.contains("...")}),
    )
}
pub fn request(p: &Value) -> Result<Value> {
    let op = p["op"].as_str().unwrap_or("");
    let path = p["root"].as_str().filter(|s| !s.is_empty()).unwrap_or(".");
    let page = p["page"].as_u64().unwrap_or(0).min(100000) as usize;
    let query = p["query"].as_str().unwrap_or("").to_lowercase();
    if op == "folders" {
        let dir = PathBuf::from(path)
            .canonicalize()
            .map_err(|e| e.to_string())?;
        let mut dirs = std::fs::read_dir(&dir)
            .map_err(|e| e.to_string())?
            .flatten()
            .filter(|e| {
                e.file_name() != ".git"
                    && e.file_name()
                        .to_string_lossy()
                        .to_lowercase()
                        .contains(&query)
                    && e.file_type().is_ok_and(|t| t.is_dir())
            })
            .map(|e| e.path())
            .collect::<Vec<_>>();
        dirs.sort();
        let total = dirs.len();
        let rows=dirs.into_iter().skip(page*50).take(50).map(|d|json!({"repo":d.join(".git").exists(),"name":d.file_name().unwrap_or_default().to_string_lossy(),"path":d})).collect::<Vec<_>>();
        return Ok(
            json!({"path":dir,"parent":dir.parent(),"rows":rows,"total":total,"home":env::var("HOME").or_else(|_|env::var("USERPROFILE")).ok()}),
        );
    }
    if op == "preview" {
        let (repo, a, b) = pair(p)?;
        let stats = run(
            &mut repo.git(),
            &[
                "diff",
                "--no-ext-diff",
                "--no-textconv",
                "--no-renames",
                "--numstat",
                "-z",
                &a,
                &b,
                "--",
            ],
        )?;
        let (mut count, mut plus, mut minus) = (0, 0u64, 0u64);
        let mut paths = Vec::new();
        for row in stats.split_terminator('\0') {
            let mut parts = row.splitn(3, '\t');
            count += 1;
            plus += parts
                .next()
                .and_then(|x| x.parse::<u64>().ok())
                .unwrap_or(0);
            minus += parts
                .next()
                .and_then(|x| x.parse::<u64>().ok())
                .unwrap_or(0);
            if count <= 6 {
                paths.push(parts.next().unwrap_or(""))
            }
        }
        return Ok(
            json!({"count":count,"plus":plus,"minus":minus,"paths":paths,"base":a,"head":b}),
        );
    }
    let repo = root(path)?;
    if op == "root" {
        let head = resolve(&repo, "HEAD")?;
        let parent = resolve(&repo, "HEAD^").unwrap_or_else(|_| head.clone());
        let branch = run(&mut repo.git(), &["branch", "--show-current"])?;
        let modules=run(&mut repo.git(),&["ls-files","--stage","-z"])?.split_terminator('\0').filter(|s|s.starts_with("160000 ")).filter_map(|s|s.split_once('\t')).map(|(_,name)|json!({"name":name,"path":repo.root.join(name),"available":repo.root.join(name).join(".git").exists()})).collect::<Vec<_>>();
        let parent_root = run(
            &mut repo.git(),
            &["rev-parse", "--show-superproject-working-tree"],
        )
        .unwrap_or_default();
        return Ok(
            json!({"path":repo.root,"head":head,"parent":parent,"branch":branch,"modules":modules,"super":parent_root}),
        );
    }
    let mut rows = Vec::new();
    if op == "tree" {
        let id = resolve(&repo, p["start"].as_str().unwrap_or("HEAD"))?;
        let sub = p["sub"].as_str().unwrap_or("");
        let spec = format!("{id}:{sub}");
        let listing = run(&mut repo.git(), &["ls-tree", "-z", &spec])?;
        for row in listing
            .split_terminator('\0')
            .filter(|r| r.to_lowercase().contains(&query))
            .skip(page * 12)
            .take(13)
        {
            if let Some((meta, name)) = row.split_once('\t') {
                let parts = meta.split_whitespace().collect::<Vec<_>>();
                rows.push(json!({"name":name,"id":parts[2],"kind":parts[1]}))
            }
        }
    } else if op == "commits" {
        let start = resolve(&repo, p["start"].as_str().unwrap_or("HEAD"))?;
        let log = run(
            &mut repo.git(),
            &[
                "log",
                "--no-show-signature",
                "--format=%H%x09%cs%x09%an%x09%s",
                "-13",
                &format!("--skip={}", page * 12),
                "--fixed-strings",
                &format!("--grep={query}"),
                "-i",
                &start,
                "--",
            ],
        )?;
        for line in log.lines() {
            let v = line.splitn(4, '\t').collect::<Vec<_>>();
            if v.len() == 4 {
                rows.push(json!({"id":v[0],"name":v[3],"author":v[2],"date":v[1]}))
            }
        }
    } else if op == "resolve" {
        return Ok(json!({"id":resolve(&repo,p["query"].as_str().unwrap_or(""))?}));
    } else {
        let prefix = match op {
            "tags" => "refs/tags/",
            "remote" => "refs/remotes/",
            "branches" => "refs/heads/",
            _ => return Err("Unknown request".into()),
        };
        let mut cmd = repo.git();
        cmd.arg("for-each-ref");
        if query.is_empty() {
            cmd.arg(format!("--count={}", page * 12 + 13));
        }
        let refs=run(&mut cmd,&["--sort=-creatordate","--format=%(refname:strip=2)%09%(objectname)%09%(*objectname)%09%(creatordate:short)%09%(subject)",prefix])?;
        for line in refs
            .lines()
            .filter(|s| {
                s.split('\t')
                    .next()
                    .unwrap_or("")
                    .to_lowercase()
                    .contains(&query)
            })
            .skip(page * 12)
            .take(13)
        {
            let v = line.splitn(5, '\t').collect::<Vec<_>>();
            if v.len() == 5 {
                rows.push(json!({"name":v[0],"id":if v[2].is_empty(){v[1]}else{v[2]},"date":v[3],"subject":v[4]}))
            }
        }
    }
    Ok(json!({"more":rows.len()>12,"rows":rows.into_iter().take(12).collect::<Vec<_>>()}))
}
