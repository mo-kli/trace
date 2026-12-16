"""Build a Trace stack from exact Git blobs. Preview unless explicitly invoked."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile


def git(*args, data=None, env=None):
    return subprocess.check_output(["git", "--literal-pathspecs", *args],
                                   input=data, env=env)


def oid(ref):
    return git("rev-parse", "--verify", "--end-of-options", ref).decode().strip()


def validate(plan):
    base, head = plan["base"], plan["head"]
    for rev in (base, head):
        if not re.fullmatch(r"[a-f0-9]{40}|[a-f0-9]{64}", rev) or oid(rev+"^{commit}") != rev:
            raise ValueError("Expected a complete local commit ID")
    paths = git("diff", "--no-renames", "--ignore-submodules=none", "--name-only",
                "-z", base, head, "--").decode().split("\0")[:-1]
    layers = plan["layers"]
    if not layers or any(not l["paths"] or not l["title"].strip() for l in layers):
        raise ValueError("Every layer needs a title and paths")
    if sorted(paths) != sorted(p for layer in layers for p in layer["paths"]):
        raise ValueError("Stack must cover every changed path exactly once")
    return layers


def build(plan, prefix):
    layers = validate(plan)
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._/-]*", prefix):
        raise ValueError("Invalid branch prefix")
    refs = [f"refs/heads/{prefix}-{i+1:02}" for i in range(len(layers))]
    for ref in refs:
        git("check-ref-format", ref)
    parent = plan["base"]
    updates = []
    with tempfile.TemporaryDirectory() as tmp:
        env = dict(os.environ, GIT_INDEX_FILE=str(Path(tmp)/"index"))
        git("read-tree", parent, env=env)
        for ref, layer in zip(refs, layers):
            names = b"".join(p.encode()+b"\0" for p in layer["paths"])
            git("restore", "--staged", "--source="+plan["head"], "--pathspec-from-file=-",
                "--pathspec-file-nul", data=names, env=env)
            tree = git("write-tree", env=env).decode().strip()
            parent = git("commit-tree", tree, "-p", parent,
                         data=(layer["title"]+"\n").encode()).decode().strip()
            updates.append(f"create {ref} {parent}\n")
        if tree != oid(plan["head"]+"^{tree}"):
            raise ValueError("Final tree differs from the reviewed head")
    git("update-ref", "--stdin", data="".join(updates).encode())
    return [ref.removeprefix("refs/heads/") for ref in refs]


def draft(layer):
    return "Changed paths\n\n"+"\n".join("- "+p for p in layer["paths"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("plan", type=Path)
    parser.add_argument("--create", metavar="PREFIX")
    parser.add_argument("--publish", metavar="GITHUB_BASE")
    args = parser.parse_args()
    plan = json.loads(args.plan.read_text())
    os.chdir(git("rev-parse", "--show-toplevel").decode().rstrip("\n"))
    layers = validate(plan)
    for i, layer in enumerate(layers):
        print(i+1, layer["title"], draft(layer), sep="\n")
    if args.publish:
        if not args.create or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._/-]*", args.publish):
            parser.error("--publish requires --create PREFIX and a valid base branch")
        actual = git("ls-remote", "--refs", "origin", "refs/heads/"+args.publish).decode().split()
        if not actual or actual[0] != plan["base"]:
            parser.error("Remote base must match the reviewed base exactly")
    if not args.create:
        return
    branches = build(plan, args.create)
    print("Created", *branches)
    if args.publish:
        refs = ["refs/heads/"+b for b in branches]
        git("push", "--atomic", *["--force-with-lease="+r+":" for r in refs],
            "origin", *[r+":"+r for r in refs])
        base = args.publish
        for branch, layer in zip(branches, layers):
            subprocess.run(["gh", "pr", "create", "--draft", "--base", base,
                            "--head", branch, "--title", layer["title"], "--body-file", "-"],
                           input=draft(layer).encode(), check=True)
            base = branch


if __name__ == "__main__":
    main()
