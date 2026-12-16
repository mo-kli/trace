use regex::Regex;
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashMap},
    env,
    io::{BufRead, BufReader, Read, Write},
    path::Path,
    process::{Command, Stdio},
};
use tiny_http::{Header, Response, Server};
use tree_sitter::{Node, Parser};
fn git(a: &[&str]) -> String {
    let r = Command::new("git")
        .arg("--literal-pathspecs")
        .args(a)
        .output()
        .expect("Install Git");
    assert!(r.status.success(), "{}", String::from_utf8_lossy(&r.stderr));
    String::from_utf8_lossy(&r.stdout).into_owned()
}
fn tree(rev: &str) -> BTreeMap<String, String> {
    git(&["ls-tree", "-rz", rev])
        .split_terminator('\0')
        .filter_map(|s| {
            let (meta, path) = s.split_once('\t')?;
            Some((path.to_owned(), meta.split_whitespace().nth(2)?.into()))
        })
        .collect()
}
fn topic_pattern() -> Regex {
    Regex::new(r#"create_(publisher|subscription)\s*(?:<\s*([\w:.]+)\s*>\s*\(|\(\s*([\w:.]+)\s*,)\s*["']([^"']+)["']"#).unwrap()
}
fn walk(
    n: Node,
    s: &str,
    out: &mut Vec<Value>,
    calls: &mut Vec<Value>,
    mut caller: Option<usize>,
    depth: usize,
    ros: &Regex,
    topics: &mut Vec<Value>,
) {
    if depth > 256 {
        return;
    }
    let raw = || &s[n.byte_range()];
    match n.kind() {
        "class_definition" | "class_specifier" | "struct_specifier" | "function_definition" => {
            if let Some(mut name) = n
                .child_by_field_name("name")
                .or_else(|| n.child_by_field_name("declarator"))
            {
                while let Some(d) = name.child_by_field_name("declarator") {
                    name = d
                }
                let sig = &s[n.start_byte()
                    ..n.child_by_field_name("body")
                        .map_or(n.end_byte(), |b| b.start_byte())];
                if n.kind() == "function_definition" {
                    caller = Some(out.len())
                }
                out.push(json!({"name":&s[name.byte_range()],"line":n.start_position().row+1,"signature":sig.trim(),"kind":if n.kind()=="function_definition"{"Function"}else{"Class"}}));
            }
        }
        "call" | "call_expression" => {
            if let Some(f) = n.child_by_field_name("function") {
                let key = s[f.byte_range()].rsplit(['.', ':', '>']).next().unwrap();
                if key.contains("create_publisher")
                    || key.contains("create_subscription")
                    || s[f.byte_range()].contains("create_")
                {
                    if let Some(c) = ros.captures(raw()) {
                        topics.push(json!([
                            &c[1],
                            c.get(2)
                                .or(c.get(3))
                                .unwrap()
                                .as_str()
                                .rsplit([':', '.'])
                                .next()
                                .unwrap(),
                            &c[4],
                            n.start_position().row + 1
                        ]));
                    }
                }
                if !key.is_empty() && key.len() < 256 {
                    calls.push(json!([key, caller, n.start_position().row + 1]));
                }
            }
        }
        _ => {}
    }
    let mut cur = n.walk();
    for child in n.named_children(&mut cur) {
        walk(child, s, out, calls, caller, depth + 1, ros, topics)
    }
}
fn analyze(path: &str, s: &str, ros: &Regex) -> Value {
    let mut symbols = vec![];
    let mut calls = vec![];
    let mut topics = vec![];
    if path.ends_with(".msg") {
        for (i, l) in s.lines().enumerate() {
            let mut parts = l.split('#').next().unwrap().split_whitespace();
            if let (Some(t), Some(name)) = (parts.next(), parts.next()) {
                symbols.push(json!({"name":name,"kind":"Field","signature":t,"line":i+1}))
            }
        }
    } else {
        let mut parser = Parser::new();
        parser
            .set_language(&if path.ends_with(".py") {
                tree_sitter_python::LANGUAGE.into()
            } else {
                tree_sitter_cpp::LANGUAGE.into()
            })
            .unwrap();
        if let Some(t) = parser.parse(s, None) {
            walk(
                t.root_node(),
                s,
                &mut symbols,
                &mut calls,
                None,
                0,
                ros,
                &mut topics,
            )
        }
    }
    json!({"symbols":symbols,"calls":calls,"topics":topics})
}
fn main() {
    let args: Vec<_> = env::args().skip(1).filter(|a| a != "review").collect();
    let range = args.first().map(String::as_str).unwrap_or("HEAD^..HEAD");
    let (a, b) = range
        .split_once("...")
        .or_else(|| range.split_once(".."))
        .expect("Use trace review main...HEAD");
    let resolve = |r: &str| {
        git(&[
            "rev-parse",
            "--verify",
            "--end-of-options",
            &format!("{r}^{{commit}}"),
        ])
        .trim()
        .to_owned()
    };
    let mut base = resolve(a);
    let head = resolve(b);
    if range.contains("...") {
        base = git(&["merge-base", &base, &head]).trim().into()
    }
    env::set_current_dir(git(&["rev-parse", "--show-toplevel"]).trim_end()).unwrap();
    let old = tree(&base);
    let new = tree(&head);
    let mut paths = old.clone();
    paths.extend(new.clone());
    let mut stats = HashMap::new();
    for row in git(&[
        "diff",
        "--no-ext-diff",
        "--no-textconv",
        "--no-renames",
        "--numstat",
        "-z",
        &base,
        &head,
        "--",
    ])
    .split_terminator('\0')
    {
        let mut p = row.splitn(3, '\t');
        let add = p.next().unwrap();
        let del = p.next().unwrap();
        stats.insert(p.next().unwrap().to_string(), json!([add, del]));
    }
    let ros = topic_pattern();
    let mut batch = Command::new("git")
        .args(["cat-file", "--batch"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut reader = BufReader::new(batch.stdout.take().unwrap());
    let mut files = vec![];
    for (path, oid) in &paths {
        let mut data = json!({"symbols":[],"calls":[],"topics":[]});
        let mut before = json!([]);
        if matches!(
            Path::new(path).extension().and_then(|e| e.to_str()),
            Some("py" | "cpp" | "cc" | "cxx" | "h" | "hpp" | "msg")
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
                let info = analyze(path, &String::from_utf8_lossy(&buf[..size]), &ros);
                if id == oid {
                    data = info
                } else {
                    before = info["symbols"].clone()
                }
            }
        }
        data["before"] = before;
        data["path"] = json!(path);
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
        files.push(data);
    }
    drop(batch.stdin.take());
    batch.wait().unwrap();
    let info=json!({"repo":env::current_dir().unwrap().file_name().unwrap().to_string_lossy(),"title":git(&["log","-1","--format=%s",&head]).trim(),"base":base,"head":head,"range":range,"files":files}).to_string();
    let addr = format!(
        "127.0.0.1:{}",
        env::var("TRACE_PORT").unwrap_or("4173".into())
    );
    let server = Server::http(&addr).expect("Could not bind TRACE_PORT");
    println!("Trace ready at http://{addr}");
    for req in server.incoming_requests() {
        if !req.headers().iter().any(|h| {
            h.field.equiv("Host")
                && (h.value.as_str() == addr
                    || h.value.as_str() == addr.replace("127.0.0.1", "localhost"))
        }) {
            let _ = req.respond(Response::empty(403));
            continue;
        }
        let (mime, body) = match req.url() {
            "/" => ("text/html", include_str!("../dist/index.html").to_string()),
            "/app.js" => (
                "text/javascript",
                include_str!("../dist/app.js").to_string(),
            ),
            "/style.css" => ("text/css", include_str!("../dist/style.css").to_string()),
            "/review" => ("application/json", info.clone()),
            url => {
                let Some(file) = url
                    .strip_prefix("/file/")
                    .and_then(|i| i.parse::<usize>().ok())
                    .and_then(|i| files.get(i))
                else {
                    let _ = req.respond(Response::empty(404));
                    continue;
                };
                let p = file["path"].as_str().unwrap();
                let source = if file["stats"][0] == "-" {
                    "Binary file".into()
                } else {
                    match Command::new("git")
                        .args(["cat-file", "blob", &paths[p]])
                        .output()
                    {
                        Ok(r) if r.status.success() && !r.stdout.contains(&0) => {
                            String::from_utf8_lossy(&r.stdout).into_owned()
                        }
                        _ => "Binary file or unavailable blob".into(),
                    }
                };
                let patch = git(&[
                    "diff",
                    "--no-renames",
                    "--no-color",
                    "--no-ext-diff",
                    "--no-textconv",
                    "-U6",
                    &base,
                    &head,
                    "--",
                    p,
                ]);
                (
                    "application/json",
                    json!({"source":source,"patch":patch}).to_string(),
                )
            }
        };
        let _ = req.respond(
            Response::from_string(body)
                .with_header(
                    Header::from_bytes("Content-Type", format!("{mime}; charset=utf-8")).unwrap(),
                )
                .with_header(Header::from_bytes("Cache-Control", "no-store").unwrap())
                .with_header(
                    Header::from_bytes("Cross-Origin-Resource-Policy", "same-origin").unwrap(),
                ),
        );
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn python_calls() {
        let v = analyze(
            "a.py",
            "def run(x):\n    return transform(x)\n",
            &topic_pattern(),
        );
        assert_eq!(v["calls"][0], json!(["transform", 0, 2]));
        assert_eq!(v["symbols"][0]["signature"], "def run(x):");
    }
    #[test]
    fn messages() {
        let v = analyze(
            "Point.msg",
            "# Coordinates\nfloat64 x # meters\n",
            &topic_pattern(),
        );
        assert_eq!(v["symbols"][0]["name"], "x");
        assert_eq!(v["symbols"][0]["line"], 2);
    }
    #[test]
    fn ros() {
        let r = topic_pattern();
        let v = analyze(
            "a.cpp",
            r#"void init(){node->create_publisher<demo::msg::Pose>("/pose", 1);}"#,
            &r,
        );
        assert_eq!(v["topics"][0], json!(["publisher", "Pose", "/pose", 1]));
        let v = analyze(
            "a.py",
            "node.create_subscription(Pose, '/pose', cb, 1)\n",
            &r,
        );
        assert_eq!(v["topics"][0], json!(["subscription", "Pose", "/pose", 1]));
    }
}
