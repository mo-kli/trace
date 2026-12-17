use regex::Regex;
use serde_json::{json, Value};
use std::hash::{DefaultHasher, Hasher};
use std::{
    collections::{BTreeMap, HashMap},
    env,
    io::{BufRead, BufReader, Read, Write},
    path::Path,
    process::{Command, Stdio},
};
use tiny_http::{Header, Response, Server};
use tree_sitter::{Node, Parser};
mod flow;
mod logic;
mod picker;
mod repository;
mod signals;
fn topic_pattern() -> Regex {
    Regex::new(r#"create_(publisher|subscription)\s*(?:<\s*([\w:.]+)\s*>\s*\(|\(\s*([\w:.]+)\s*,)\s*["']([^"']+)["']"#).unwrap()
}
// Limit local data flow to adjacent statements. A write, branch, or nested
// expression between producer and consumer breaks the inference.
fn next_consumer<'a>(call: Node, source: &'a str) -> Option<&'a str> {
    let assignment = call.parent()?;
    let var = match assignment.kind() {
        "assignment" | "assignment_expression" => assignment.child_by_field_name("left")?,
        "init_declarator" => assignment.child_by_field_name("declarator")?,
        _ => return None,
    };
    if var.kind() != "identifier" {
        return None;
    }
    let statement = assignment.parent()?;
    if !matches!(statement.kind(), "expression_statement" | "declaration") {
        return None;
    }
    let next = statement.next_named_sibling()?;
    if !matches!(next.kind(), "return_statement" | "expression_statement") {
        return None;
    }
    let consumer = next.named_child(0)?;
    if !matches!(consumer.kind(), "call" | "call_expression") {
        return None;
    }
    let args = consumer.child_by_field_name("arguments")?;
    let mut cursor = args.walk();
    if !args
        .named_children(&mut cursor)
        .any(|a| a.kind() == "identifier" && source[a.byte_range()] == source[var.byte_range()])
    {
        return None;
    }
    Some(&source[consumer.child_by_field_name("function")?.byte_range()])
}
fn walk(
    n: Node,
    s: &str,
    out: &mut Vec<Value>,
    calls: &mut Vec<Value>,
    mut caller: Option<usize>,
    mut class_index: Option<usize>,
    depth: usize,
    ros: &Regex,
    topics: &mut Vec<Value>,
    imports: &mut Vec<String>,
    accesses: &mut Vec<Value>,
    aliases: &mut Vec<(String, String)>,
    collect_logic: bool,
) {
    if depth > 256 {
        return;
    }
    let raw = || &s[n.byte_range()];
    match n.kind() {
        "if_statement"
        | "elif_clause"
        | "match_statement"
        | "switch_statement"
        | "conditional_expression"
        | "for_statement"
        | "for_range_loop"
        | "while_statement" => {
            if let Some(i) = caller {
                out[i]["decisions"] = json!(out[i]["decisions"].as_u64().unwrap_or(0) + 1);
            }
        }
        "assignment" | "field_declaration" => {
            let pair = if n.kind() == "assignment" {
                n.child_by_field_name("left").zip(
                    n.child_by_field_name("right")
                        .filter(|r| r.kind() == "call")
                        .and_then(|r| r.child_by_field_name("function")),
                )
            } else {
                n.child_by_field_name("declarator")
                    .zip(n.child_by_field_name("type"))
            };
            if let Some((field, ty)) = pair {
                let name = &s[field.byte_range()];
                let class = &s[ty.byte_range()];
                if (name.starts_with("self.") || n.kind() == "field_declaration")
                    && name.len() < 128
                    && class.len() < 128
                {
                    if let Some(owner) = class_index.and_then(|i| out.get_mut(i)) {
                        if owner.get("bindings").is_none() {
                            owner["bindings"] = json!([]);
                        }
                        owner["bindings"]
                            .as_array_mut()
                            .unwrap()
                            .push(json!([name.trim_start_matches("self."), class]));
                    }
                }
            }
        }
        "field_expression" | "attribute" => {
            if let Some(field) = n
                .child_by_field_name("field")
                .or_else(|| n.child_by_field_name("attribute"))
            {
                accesses.push(json!([
                    &s[field.byte_range()],
                    field.start_position().row + 1
                ]))
            }
        }

        "preproc_include" => {
            if let Some(path) = n.child_by_field_name("path") {
                if matches!(path.kind(), "string_literal" | "system_lib_string") {
                    imports.push(s[path.byte_range()].to_owned());
                }
            }
        }
        "import_statement" | "import_from_statement" => {
            let module = n
                .child_by_field_name("module_name")
                .map(|m| &s[m.byte_range()])
                .unwrap_or("");
            if !module.trim_matches('.').is_empty() {
                imports.push(module.to_owned())
            }
            let mut cursor = n.walk();
            for entry in n.children_by_field_name("name", &mut cursor) {
                let name = entry.child_by_field_name("name").unwrap_or(entry);
                let separator = if module.is_empty() || module.ends_with('.') {
                    ""
                } else {
                    "."
                };
                let path = format!("{module}{separator}{}", &s[name.byte_range()]);
                let alias = entry
                    .child_by_field_name("alias")
                    .map(|a| &s[a.byte_range()]);
                let raw = &s[name.byte_range()];
                let local = alias.unwrap_or_else(|| raw.split('.').next().unwrap_or(raw));
                let binding = if module.is_empty() && alias.is_none() {
                    local
                } else {
                    &path
                };
                aliases.push((local.into(), binding.into()));
                imports.push(path);
            }
        }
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
                } else {
                    class_index = Some(out.len());
                    caller = None;
                }
                out.push(json!({"name":&s[name.byte_range()],"line":n.start_position().row+1,"end":n.end_position().row+1,"signature":sig.trim(),"kind":if n.kind()=="function_definition"{"Function"}else{"Class"}}));
                if n.kind() == "function_definition" {
                    if let Some(body) = n.child_by_field_name("body") {
                        if collect_logic {
                            let sites = logic::sites(body, s);
                            if !sites.is_empty() {
                                out.last_mut().unwrap()["logic"] = json!(sites);
                            }
                        }
                        let mut hash = DefaultHasher::new();
                        hash.write(&s.as_bytes()[body.byte_range()]);
                        out.last_mut().unwrap()["bodyId"] = json!(format!("{:x}", hash.finish()));
                    }
                }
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
                    let mut call = json!([key, caller, n.start_position().row + 1]);
                    let target = &s[f.byte_range()];
                    // A direct argument such as save(plan(x)) carries a value between calls.
                    let outer = n
                        .parent()
                        .filter(|a| a.kind() == "argument_list")
                        .and_then(|a| a.parent())
                        .filter(|a| matches!(a.kind(), "call" | "call_expression"))
                        .and_then(|a| a.child_by_field_name("function"))
                        .map(|a| &s[a.byte_range()])
                        .or_else(|| next_consumer(n, s))
                        .filter(|t| t.len() < 256);
                    if target != key || outer.is_some() {
                        call.as_array_mut()
                            .unwrap()
                            .push(json!(if target.len() < 256 { target } else { "?" }));
                        if let Some(name) = outer {
                            call.as_array_mut().unwrap().push(json!(name));
                        }
                    }
                    calls.push(call);
                }
            }
        }
        _ => {}
    }
    let mut cur = n.walk();
    for child in n.named_children(&mut cur) {
        walk(
            child,
            s,
            out,
            calls,
            caller,
            class_index,
            depth + 1,
            ros,
            topics,
            imports,
            accesses,
            aliases,
            collect_logic,
        )
    }
}
#[cfg(test)]
fn analyze(path: &str, s: &str, ros: &Regex) -> Value {
    analyze_blob(path, s, ros, false, true)
}
fn analyze_blob(path: &str, s: &str, ros: &Regex, compare: bool, collect_logic: bool) -> Value {
    let mut digest = Value::Null;
    let mut symbols = vec![];
    let mut calls = vec![];
    let mut topics = vec![];
    let mut imports = vec![];
    let mut accesses = vec![];
    let mut aliases = vec![];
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
            if compare {
                digest = signals::fingerprint(t.root_node(), s)
            }
            walk(
                t.root_node(),
                s,
                &mut symbols,
                &mut calls,
                None,
                None,
                0,
                ros,
                &mut topics,
                &mut imports,
                &mut accesses,
                &mut aliases,
                collect_logic,
            )
        }
    }
    json!({"symbols":symbols,"calls":calls,"topics":topics,"accesses":if topics.is_empty(){vec![]}else{accesses},"imports":imports,"aliases":aliases,"digest":digest})
}
fn main() {
    let args: Vec<_> = env::args().skip(1).filter(|a| a != "review").collect();
    let range = args.first().map(String::as_str).unwrap_or("HEAD^..HEAD");
    let mut active = if range == "--browse" {
        None
    } else {
        match picker::initial(range) {
            Ok(r) => Some(r),
            Err(e) => {
                eprintln!("{e}");
                None
            }
        }
    };
    let mut session = 0u64;
    let addr = format!(
        "127.0.0.1:{}",
        env::var("TRACE_PORT").unwrap_or("4173".into())
    );
    let server = Server::http(&addr).expect("Could not bind TRACE_PORT");
    println!("Trace ready at http://{addr}");
    for mut req in server.incoming_requests() {
        if !req.headers().iter().any(|h| {
            h.field.equiv("Host")
                && (h.value.as_str() == addr
                    || h.value.as_str() == addr.replace("127.0.0.1", "localhost"))
        }) {
            let _ = req.respond(Response::empty(403));
            continue;
        }
        let url = req.url().to_string();
        let (mime, body) = match url.as_str() {
            "/picker" => {
                if req.method() != &tiny_http::Method::Post
                    || !req
                        .headers()
                        .iter()
                        .any(|h| h.field.equiv("X-Trace") && h.value.as_str() == "picker")
                    || !req.headers().iter().any(|h| {
                        h.field.equiv("Origin")
                            && (h.value.as_str() == format!("http://{addr}")
                                || h.value.as_str()
                                    == format!("http://{}", addr.replace("127.0.0.1", "localhost")))
                    })
                {
                    let _ = req.respond(Response::empty(403));
                    continue;
                }
                let result = serde_json::from_reader::<_, Value>(req.as_reader().take(65536))
                    .map_err(|e| e.to_string())
                    .and_then(|p| {
                        if p["op"] == "open" {
                            let next = picker::build(&p)?;
                            active = Some(next);
                            session += 1;
                            Ok(json!({"ok":true}))
                        } else {
                            picker::request(&p)
                        }
                    });
                (
                    "application/json",
                    result.unwrap_or_else(|e| json!({"error":e})).to_string(),
                )
            }
            "/" => ("text/html", include_str!("../dist/index.html").to_string()),
            "/app.js" => (
                "text/javascript",
                include_str!("../dist/app.js").to_string(),
            ),
            "/style.css" => ("text/css", include_str!("../dist/style.css").to_string()),
            "/review" => (
                "application/json",
                active
                    .as_ref()
                    .map(|r| format!("{{\"session\":{session},{}", &r.info[1..]))
                    .unwrap_or_else(|| "null".into()),
            ),
            path => {
                let Some(review) = &active else {
                    let _ = req.respond(Response::empty(404));
                    continue;
                };
                let index = &review.index;
                let path = path.strip_prefix(&format!("/r/{session}")).unwrap_or(path);
                match path {
                    url if url.starts_with("/flow/") => {
                        let Some((i, k)) = url[6..]
                            .split_once('/')
                            .and_then(|(i, k)| {
                                Some((i.parse::<usize>().ok()?, k.parse::<usize>().ok()?))
                            })
                            .filter(|(i, _)| *i < index.files.len())
                        else {
                            let _ = req.respond(Response::empty(404));
                            continue;
                        };
                        let data = index.content(i);
                        let code = data["source"].as_str().unwrap_or("");
                        let mut value = if code.len() <= 2_000_000 {
                            flow::diagram(
                                code,
                                index.files[i]["path"].as_str().unwrap().ends_with(".py"),
                                k,
                            )
                        } else {
                            Value::Null
                        };
                        if value.is_object() {
                            value["patch"] = data["patch"].clone()
                        }
                        ("application/json", value.to_string())
                    }
                    url => {
                        let Some(i) = url
                            .strip_prefix("/file/")
                            .and_then(|i| i.parse::<usize>().ok())
                            .filter(|i| *i < index.files.len())
                        else {
                            let _ = req.respond(Response::empty(404));
                            continue;
                        };
                        ("application/json", index.content(i).to_string())
                    }
                }
            }
        };
        let _ = req.respond(
            Response::from_string(body)
                .with_header(Header::from_bytes("X-Frame-Options", "DENY").unwrap())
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
    fn static_imports() {
        let r = topic_pattern();
        let cpp = analyze(
            "a.cpp",
            "#include <pkg/a.h>\n// #include <fake.h>\n#include HEADER\n",
            &r,
        );
        assert_eq!(cpp["imports"], json!(["<pkg/a.h>"]));
        let py = analyze(
            "a.py",
            "import lib as l, core\nfrom . import x\nfrom ..api import item as y\n",
            &r,
        );
        assert_eq!(
            py["imports"],
            json!(["lib", "core", ".x", "..api", "..api.item"])
        );
    }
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
    fn boundary_evidence() {
        let v = analyze("a.py", "import numpy as np\nfrom math import sqrt\ndef run(x):\n    if x: return np.dot(x,x)\n", &topic_pattern());
        assert_eq!(
            v["aliases"],
            json!([["np", "numpy"], ["sqrt", "math.sqrt"]])
        );
        assert_eq!(v["symbols"][0]["decisions"], 1);
    }
    #[test]
    fn class_receivers() {
        for (file, code) in [
            (
                "a.py",
                "class Robot:\n    def __init__(self):\n        self.planner = Planner()",
            ),
            ("a.cpp", "class Robot { Planner planner; };"),
        ] {
            let v = analyze(file, code, &topic_pattern());
            assert_eq!(
                v["symbols"][0]["bindings"][0],
                json!(["planner", "Planner"])
            );
        }
    }
    #[test]
    fn logic_sites() {
        for (file,code) in [("a.py","def f():\n a=plan()\n b=cost()\n if a > b:\n  return a\n return merge(left(),right())"),("a.cpp","int f(){auto a=plan();auto b=cost();if(a>b){return a;}return merge(left(),right());}")]{
            let v=analyze(file,code,&topic_pattern());
            let sites=&v["symbols"][0]["logic"];
            assert_eq!(sites[0]["kind"],"Decision");
            assert_eq!(sites[0]["inputs"],json!(["plan","cost"]));
            assert_eq!(sites[2]["kind"],"Combine");
            assert_eq!(sites[2]["inputs"],json!(["left","right"]));
        }
    }
    #[test]
    fn adjacent_results() {
        for (file, code) in [
            ("a.py", "def run():\n    x = plan()\n    save(x)"),
            ("a.cpp", "void run(){auto x = plan();save(x);}"),
        ] {
            let v = analyze(file, code, &topic_pattern());
            assert_eq!(v["calls"][0][4], "save");
        }
        let v = analyze(
            "a.cpp",
            "void run(){auto x=plan();x=other();save(x);}",
            &topic_pattern(),
        );
        assert!(v["calls"][0].get(4).is_none());
    }
    #[test]
    fn nested_calls() {
        for (file, code) in [
            ("a.py", "def run():\n    store(self.plan())"),
            ("a.cpp", "void run(){store(this->plan());}"),
        ] {
            let v = analyze(file, code, &topic_pattern());
            assert_eq!(v["calls"][1][4], "store");
            assert!(v["calls"][1][3].as_str().unwrap().ends_with("plan"));
            assert!(v["symbols"][0]["bodyId"].is_string());
        }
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
