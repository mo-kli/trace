"""Integration checks for the local picker. No remotes or credentials required."""
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from submodules import BINARY, git, commit


def check(root):
    left, right = root / "base repo", root / "compare"
    left.mkdir()
    git(left, "init", "-q", "-b", "main")
    (left / "module.py").write_text("value = 1\n")
    shared = commit(left, "initial")
    git(left, "tag", "-a", "v1", "-m", "stable")
    git(root, "clone", "-q", str(left), str(right))
    (left / "module.py").write_text("value = 2\n")
    base = commit(left, "left only")
    (right / "module.py").write_text("value = 3\n")
    head = commit(right, "right only")
    (right / "module.py").write_text("dirty\n")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    with subprocess.Popen([BINARY, "--browse"], cwd=root, stdout=subprocess.PIPE,
                          env=dict(os.environ, TRACE_PORT=str(port))) as server:
        try:
            url = server.stdout.readline().decode().strip().split()[-1]
            def api(op, origin=url, **kw):
                request = Request(url+"/picker", json.dumps(dict(op=op, **kw)).encode(),
                                  headers={"Origin": origin, "X-Trace": "picker"})
                with urlopen(request, timeout=5) as response:
                    return json.load(response)
            try:
                api("folders", origin="https://example.org")
            except HTTPError as e:
                assert e.code == 403
            else:
                raise AssertionError("Foreign origin accepted")
            assert api("folders")["total"] == 2
            assert api("tags", root=str(left))["rows"][0]["id"] == shared
            assert api("commits", root=str(right))["rows"][0]["id"] == head
            assert api("tree", root=str(right))["rows"][0]["name"] == "module.py"
            pair = dict(root=str(right), baseRoot=str(left), base=base, head=head)
            assert api("preview", **pair, merge=True)["base"] == shared
            preview = api("preview", **pair)
            assert (preview["plus"], preview["minus"], preview["count"]) == (1, 1, 1)
            assert api("open", **pair, range="left..right")["ok"]
            assert "error" in api("open", root=str(right), head="--help")
            with urlopen(url+"/r/1/file/0", timeout=5) as response:
                patch = json.load(response)["patch"]
                assert "-value = 2" in patch and "+value = 3" in patch
            assert (right/"module.py").read_text() == "dirty\n"
        finally:
            server.terminate()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        check(Path(tmp))
    print("Picker checks passed")
