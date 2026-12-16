use serde_json::{json, Value};
use tree_sitter::{Node, Parser};
struct Chart<'a> {
    source: &'a str,
    steps: Vec<Value>,
    edges: Vec<Value>,
}
impl Chart<'_> {
    fn step(&mut self, n: Node, kind: &str) -> usize {
        let id = self.steps.len();
        self.steps.push(json!({"line":n.start_position().row+1,"end":n.end_position().row+1,"kind":kind,"text":self.source[n.byte_range()].chars().take(240).collect::<String>()}));
        id
    }
    fn edge(&mut self, i: usize, j: usize, label: &str) {
        self.edges.push(json!([i, j, label]))
    }
    // Build each block backwards so the next statement is known at every branch.
    fn build(
        &mut self,
        n: Node,
        next: usize,
        cycle: Option<(usize, usize)>,
        depth: usize,
    ) -> usize {
        if depth > 80 || self.steps.len() > 200 {
            return next;
        }
        let child = |key| n.child_by_field_name(key);
        match n.kind() {
            "comment" => next,
            "block" | "compound_statement" | "else_clause" => {
                let mut c = n.walk();
                let mut target = next;
                for stmt in n
                    .named_children(&mut c)
                    .collect::<Vec<_>>()
                    .into_iter()
                    .rev()
                {
                    target = self.build(stmt, target, cycle, depth + 1)
                }
                target
            }
            "if_statement" | "elif_clause" => {
                let mut no = next;
                let mut c = n.walk();
                for alt in n
                    .children_by_field_name("alternative", &mut c)
                    .collect::<Vec<_>>()
                    .into_iter()
                    .rev()
                {
                    no = self.build(alt, no, cycle, depth + 1)
                }
                let yes =
                    child("consequence").map_or(next, |v| self.build(v, next, cycle, depth + 1));
                let i = self.step(child("condition").unwrap_or(n), "Branch");
                self.edge(i, yes, "yes");
                self.edge(i, no, "no");
                i
            }
            "while_statement" | "for_statement" | "for_range_loop" => {
                let i = self.step(
                    child("condition").or_else(|| child("right")).unwrap_or(n),
                    "Loop",
                );
                let after =
                    child("alternative").map_or(next, |a| self.build(a, next, cycle, depth + 1));
                let body =
                    child("body").map_or(i, |b| self.build(b, i, Some((i, next)), depth + 1));
                self.edge(i, body, "repeat");
                self.edge(i, after, "done");
                i
            }
            _ => {
                let (target, kind) = match n.kind() {
                    "return_statement" | "co_return_statement" => (0, "Return"),
                    "raise_statement" | "throw_statement" => (0, "Throw"),
                    "break_statement" => (cycle.map_or(next, |v| v.1), "Break"),
                    "continue_statement" => (cycle.map_or(next, |v| v.0), "Continue"),
                    _ if child("body").is_some() || n.kind() == "match_statement" => {
                        (next, "Compound")
                    }
                    _ => (next, "Step"),
                };
                let i = self.step(n, kind);
                self.edge(i, target, "");
                i
            }
        }
    }
}
pub fn diagram(source: &str, python: bool, ordinal: usize) -> Value {
    let mut parser = Parser::new();
    parser
        .set_language(&if python {
            tree_sitter_python::LANGUAGE.into()
        } else {
            tree_sitter_cpp::LANGUAGE.into()
        })
        .unwrap();
    let Some(tree) = parser.parse(source, None) else {
        return Value::Null;
    };
    let mut pending = vec![tree.root_node()];
    let mut count = 0;
    while let Some(n) = pending.pop() {
        if n.kind() == "function_definition" {
            if count == ordinal {
                let Some(body) = n.child_by_field_name("body") else {
                    return Value::Null;
                };
                let mut chart = Chart {
                    source,
                    steps: vec![json!({"line":0,"kind":"Exit","text":"Exit"})],
                    edges: vec![],
                };
                let first = chart.build(body, 0, None, 0);
                if chart.steps.len() > 200 {
                    return json!({"error":"Function exceeds 200 steps"});
                }
                let entry = chart.step(n, "Entry");
                chart.steps[entry]["end"] = json!(n.start_position().row + 1);
                chart.edge(entry, first, "");
                return json!({"steps":chart.steps,"edges":chart.edges,"entry":entry,"last":n.end_position().row+1});
            }
            count += 1
        }
        let mut cur = n.walk();
        pending.extend(
            n.named_children(&mut cur)
                .collect::<Vec<_>>()
                .into_iter()
                .rev(),
        )
    }
    Value::Null
}
#[test]
fn branches() {
    for (s, py) in [
        ("def f(x):\n if x:\n  return 1\n else:\n  return 2", true),
        ("int f(int x){if(x)return 1;else return 2;}", false),
    ] {
        let v = diagram(s, py, 0);
        let e = v["edges"].as_array().unwrap();
        assert_eq!(e.iter().filter(|x| x[1] == 0).count(), 2);
        assert_eq!(
            e.iter().filter(|x| x[2] == "yes" || x[2] == "no").count(),
            2
        )
    }
}
