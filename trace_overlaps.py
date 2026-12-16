"""Find review intersections without generating every pair of groups."""
from collections import defaultdict


def overlaps(plan, questions=None):
    files = defaultdict(lambda: defaultdict(set))
    lines = defaultdict(set)
    topics = defaultdict(lambda: defaultdict(set))
    records = {f["path"]: f for layer in plan["layers"]
               for f in layer.get("evidence", [])}

    def add(number, path, line=0):
        files[path][number].add("direct")
        if line:
            lines[path, line].add(number)
        record = records.get(path, {})
        for edge in record.get("related", []):
            files[edge["path"]][number].add(f"{path} · {edge['label']}")
        for role, kind, topic, at in record.get("topics", []):
            if topic:
                topics[topic][number].add(f"{role} {kind} · {path}:{at}")

    if questions is None:
        for i, layer in enumerate(plan["layers"], 1):
            for path in set(layer["paths"]) | {f["path"] for f in layer.get("evidence", [])}:
                add(i, path)
    else:
        for i, group in enumerate(questions, 1):
            for item in group["items"]:
                add(i, item["path"], item.get("line", 0))

    results = []
    for (path, line), ids in lines.items():
        if len(ids) > 1:
            results.append(dict(kind="same line", path=path, line=line, groups=sorted(ids),
                                suggestion="Compare the checks for duplicate intent before combining."))
    for path, refs in files.items():
        direct = sorted(i for i, labels in refs.items() if "direct" in labels)
        if len(direct) > 1:
            results.append(dict(kind="same file", path=path, groups=direct,
                                suggestion="Inspect the hunks. Keep independent behaviors separate."))
    for kind, table, hint in [
        ("ROS topic", topics, "Check endpoint types and publisher/subscriber compatibility together."),
        ("linked file", files, "Inspect this dependency across groups. Share it as context if relevant."),
    ]:
        for key, refs in table.items():
            if len(refs) < 2 or (kind == "linked file" and
                                 all("direct" in labels for labels in refs.values())):
                continue
            ids = sorted(refs)
            results.append(dict(kind=kind, target=key, groups=ids, suggestion=hint,
                                evidence={i: sorted(refs[i])[:3] for i in ids[:8]}))
    return sorted(results, key=lambda r: (["same line", "same file", "ROS topic", "linked file"].index(r["kind"]),
                                          len(r["groups"]), r.get("path", r.get("target")), r.get("line", 0)))
