// Look for outputs that meet inside a single expression. Track only simple
// assignments in the same straight-line block, never across control flow.
use serde_json::{json, Value};
use std::collections::HashMap;
use tree_sitter::Node;

type Locals<'a> = HashMap<&'a str, &'a str>;

fn inputs<'a>(expr: Node, source: &'a str, locals: &Locals<'a>) -> Vec<&'a str> {
    let mut found = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut pending = vec![expr];
    let mut budget = 256;
    while let Some(node) = pending.pop() {
        if budget == 0 || found.len() >= 6 {
            break;
        }
        budget -= 1;
        match node.kind() {
            "call" | "call_expression" => {
                if let Some(name) = node.child_by_field_name("function") {
                    if let Some(args) = node.child_by_field_name("arguments") {
                        // Only look inside an outer call once. A chain f(g(x))
                        // produces one value, not two independent inputs.
                        if node == expr {
                            for child in (0..args.named_child_count().min(64)).rev() {
                                pending.push(args.named_child(child).unwrap());
                            }
                        }
                    }
                    if pending.is_empty() || node != expr {
                        let label = &source[name.byte_range()];
                        if label.len() < 96 {
                            found.push(label);
                        }
                    }
                }
            }
            "identifier" => {
                let id = &source[node.byte_range()];
                if !seen.insert(id) {
                    continue;
                }
                if let Some(name) = locals.get(id) {
                    found.push(*name);
                }
            }
            "attribute"
            | "field_expression"
            | "lambda"
            | "lambda_expression"
            | "function_definition" => {}
            _ => {
                for child in (0..node.named_child_count().min(64)).rev() {
                    pending.push(node.named_child(child).unwrap());
                }
            }
        }
    }
    found
}

fn record(rows: &mut Vec<Value>, kind: &str, node: Node, source: &str, locals: &Locals) {
    if rows.len() >= 64 {
        return;
    }
    let sources = inputs(node, source, locals);
    if kind == "Combine" && sources.len() < 2 {
        return;
    }
    let kind = if kind == "Output" && sources.len() >= 2 {
        "Combine"
    } else {
        kind
    };
    let text = &source[node.byte_range()];
    let snippet: String = text.chars().take(180).collect();
    rows.push(
        json!({"kind":kind,"line":node.start_position().row+1,"text":snippet,"inputs":sources}),
    );
}

fn block(body: Node, source: &str, rows: &mut Vec<Value>, depth: usize) {
    if depth > 40 || rows.len() >= 64 {
        return;
    }
    let mut locals = Locals::new();
    let mut cursor = body.walk();
    for stmt in body.named_children(&mut cursor) {
        if rows.len() >= 64 {
            break;
        }
        if stmt.kind() == "comment" {
            continue;
        }
        let expr = if matches!(stmt.kind(), "expression_statement" | "declaration") {
            stmt.child_by_field_name("declarator")
                .or_else(|| stmt.named_child(0))
                .unwrap_or(stmt)
        } else {
            stmt
        };
        match expr.kind() {
            "if_statement" | "elif_clause" | "while_statement" | "switch_statement"
            | "match_statement" | "for_statement" | "for_range_loop" => {
                branch(expr, source, rows, &locals, depth);
                locals.clear();
            }
            "return_statement" | "co_return_statement" | "throw_statement" | "raise_statement" => {
                if let Some(value) = expr.named_child(0) {
                    record(rows, "Output", value, source, &locals);
                }
                locals.clear();
            }
            "assignment" | "assignment_expression" | "init_declarator" => {
                if let Some(rhs) = expr
                    .child_by_field_name("right")
                    .or_else(|| expr.child_by_field_name("value"))
                {
                    record(rows, "Combine", rhs, source, &locals);
                    if let Some(var) = expr
                        .child_by_field_name("left")
                        .or_else(|| expr.child_by_field_name("declarator"))
                        .filter(|v| v.kind() == "identifier")
                    {
                        let name = &source[var.byte_range()];
                        locals.remove(name);
                        if matches!(rhs.kind(), "call" | "call_expression") {
                            if let Some(f) = rhs
                                .child_by_field_name("function")
                                .filter(|f| f.byte_range().len() < 96)
                            {
                                locals.insert(name, &source[f.byte_range()]);
                            }
                        }
                    } else {
                        locals.clear()
                    }
                } else {
                    locals.clear()
                }
            }
            "call" | "call_expression" => record(rows, "Combine", expr, source, &locals),
            _ => {
                locals.clear();
                if matches!(expr.kind(), "block" | "compound_statement") {
                    block(expr, source, rows, depth + 1)
                }
            }
        }
    }
}
fn branch(stmt: Node, source: &str, rows: &mut Vec<Value>, locals: &Locals, depth: usize) {
    if depth > 40 {
        return;
    }
    if let Some(test) = ["condition", "subject", "right"]
        .iter()
        .find_map(|k| stmt.child_by_field_name(k))
    {
        record(rows, "Decision", test, source, locals);
    }
    let mut c = stmt.walk();
    for n in stmt.named_children(&mut c) {
        match n.kind() {
            "block" | "compound_statement" | "else_clause" => block(n, source, rows, depth + 1),
            "elif_clause" | "if_statement" => branch(n, source, rows, &Locals::new(), depth + 1),
            "return_statement" => {
                if let Some(value) = n.named_child(0) {
                    record(rows, "Output", value, source, locals)
                }
            }
            _ => {}
        }
    }
}
pub fn sites(body: Node, source: &str) -> Vec<Value> {
    let mut rows = Vec::new();
    block(body, source, &mut rows, 0);
    rows
}
