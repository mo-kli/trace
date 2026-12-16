// Short-lived fingerprints for comparison within one review only.
use serde_json::{json, Value};
use std::hash::{DefaultHasher, Hash, Hasher};
use tree_sitter::Node;

pub fn fingerprint(root: Node, source: &str) -> Value {
    if root.has_error() {
        return Value::Null;
    }
    let mut all = DefaultHasher::new();
    let mut decisions = DefaultHasher::new();
    let mut effects = DefaultHasher::new();
    let mut interface = DefaultHasher::new();
    let mut stack = vec![(root, false, false, false, false)];
    while let Some((n, exit, decision, effect, api)) = stack.pop() {
        let kind = n.kind();
        if kind == "comment" {
            continue;
        }
        let parent = n.parent();
        let field = |key| parent.is_some_and(|p| p.child_by_field_name(key) == Some(n));
        let decision = decision
            || field("condition")
            || matches!(
                kind,
                "comparison_operator"
                    | "boolean_operator"
                    | "conditional_expression"
                    | "case_statement"
                    | "match_statement"
                    | "except_clause"
                    | "catch_clause"
            );
        let effect = effect
            || matches!(
                kind,
                "return_statement"
                    | "raise_statement"
                    | "throw_statement"
                    | "await"
                    | "yield"
                    | "assignment"
                    | "assignment_expression"
                    | "augmented_assignment"
                    | "update_expression"
            )
            || (matches!(kind, "identifier" | "field_identifier") && field("function"));
        let api =
            api || matches!(
                kind,
                "function_declarator"
                    | "parameters"
                    | "decorator"
                    | "base_class_clause"
                    | "type_alias_statement"
            ) || field("return_type")
                || (field("name")
                    && parent.is_some_and(|p| {
                        matches!(p.kind(), "function_definition" | "class_definition")
                    }));
        let text = if !exit && n.child_count() == 0 {
            &source[n.byte_range()]
        } else {
            ""
        };
        let token = (kind, exit, text);
        token.hash(&mut all);
        if decision {
            token.hash(&mut decisions)
        }
        if effect {
            token.hash(&mut effects)
        }
        if api {
            token.hash(&mut interface)
        }
        if !exit && n.child_count() != 0 {
            stack.push((n, true, decision, effect, api));
            for i in (0..n.child_count()).rev() {
                stack.push((n.child(i).unwrap(), false, decision, effect, api))
            }
        }
    }
    json!([
        all.finish(),
        decisions.finish(),
        effects.finish(),
        interface.finish()
    ])
}
pub fn compare(old: &Value, new: &Value) -> Vec<&'static str> {
    if !old.is_array() || !new.is_array() {
        return vec![];
    }
    if old == new {
        return vec!["Same syntax tree"];
    }
    let mut labels = vec![];
    for (i, label) in [
        (1, "Decision logic"),
        (2, "State, calls or outputs"),
        (3, "Declaration or decorator"),
    ] {
        if old[i] != new[i] {
            labels.push(label)
        }
    }
    labels
}
#[cfg(test)]
mod tests {
    use super::*;
    fn digest(s: &str, py: bool) -> Value {
        let mut p = tree_sitter::Parser::new();
        p.set_language(&if py {
            tree_sitter_python::LANGUAGE.into()
        } else {
            tree_sitter_cpp::LANGUAGE.into()
        })
        .unwrap();
        fingerprint(p.parse(s, None).unwrap().root_node(), s)
    }
    #[test]
    fn distinguish_comments_from_logic() {
        let a = digest("def f(x):\n    if x > 2:\n        return x\n", true);
        let b = digest("# test\ndef f(x):\n    if x>2:\n        return x\n", true);
        let c = digest("def f(x):\n    if x >= 2:\n        return x\n", true);
        assert_eq!(compare(&a, &b), ["Same syntax tree"]);
        assert!(compare(&a, &c).contains(&"Decision logic"));
        assert_ne!(
            a,
            digest(
                "def f(x):\n    if x > 2:\n        pass\n    return x\n",
                true
            )
        );
    }
    #[test]
    fn cpp_changes() {
        let a = digest(
            "bool ready(int x) { if(x > 5) return true; return false; }",
            false,
        );
        let b = digest(
            "bool ready(long x) { if(x >= 5) return true; return false; }",
            false,
        );
        let labels = compare(&a, &b);
        assert!(labels.contains(&"Decision logic") && labels.contains(&"Declaration or decorator"));
        assert!(compare(&Value::Null, &Value::Null).is_empty());
    }
}
