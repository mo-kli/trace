"""Integration test using local Git repositories, without network or ROS."""
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import urllib.request
from contextlib import contextmanager

BINARY = Path(__file__).resolve().parents[1] / "target/debug/trace"


def git(repo, *args):
    return subprocess.check_output(
        ["git", "-c", "protocol.file.allow=always", "-c", "user.name=Test",
         "-c", "user.email=test@example.org", "-c", "commit.gpgsign=false", *args],
        cwd=repo, text=True,
    ).strip()


def commit(repo, title):
    git(repo, "add", ".")
    git(repo, "commit", "-qm", title)
    return git(repo, "rev-parse", "HEAD")


@contextmanager
def review(repo, revisions):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    with subprocess.Popen([BINARY, revisions], cwd=repo, stdout=subprocess.PIPE,
                          env=dict(os.environ, TRACE_PORT=str(port))) as process:
        try:
            url = process.stdout.readline().decode().strip().split()[-1]
            def get(path):
                with urllib.request.urlopen(url + path, timeout=5) as r:
                    return json.load(r)
            info = get("/review")
            files = {f["path"]: dict(f, **get(f"/file/{i}"))
                     for i, f in enumerate(info["files"])}
            yield info["modules"], files, url
        finally:
            process.terminate()


def test(root):
    git(root, "init", "-q")
    (root / "app.py").write_text("def run():\n    return compute()\n")
    start = commit(root, "start")
    sub = root / "vendor/robot kit"
    leaf = sub / "msgs"
    leaf.mkdir(parents=True)
    for repo in (sub, leaf):
        git(repo, "init", "-q")
    (leaf / "Pose.msg").write_text("float32 x\n")
    commit(leaf, "initial message")
    git(sub, "submodule", "add", "-q", "--name", "contracts", "./msgs", "msgs")
    (sub / "math.py").write_text("def compute():\n    return 1\n")
    (sub / "fixed.py").write_text("def stable(): pass\n")
    pin = commit(sub, "library")
    git(root, "submodule", "add", "-q", "--name", "kit", "./kit", "vendor/robot kit")
    git(root, "submodule", "absorbgitdirs")
    base = commit(root, "add library")
    (leaf / "Pose.msg").write_text("float64 x\n")
    commit(leaf, "change type")
    (sub / "math.py").write_text("def compute():\n    return 2\n")
    commit(sub, "update library")
    head = commit(root, "bump pins")
    (sub / "math.py").write_text("dirty worktree\n")
    path = "vendor/robot kit/"
    with review(root, base+"..."+head) as (mods, files, url):
        assert mods[path[:-1]]["base"] == pin
        assert mods[path+"msgs"]["available"]
        assert files[path+"math.py"]["source"].endswith("return 2\n")
        assert files[path+"fixed.py"]["stats"] is None
        assert "+float64 x" in files[path+"msgs/Pose.msg"]["patch"]
        assert files[path+"msgs/Pose.msg"]["before"][0]["signature"] == "float32"
        assert path[:-1] not in files
        if os.getenv("TRACE_BROWSER_TEST"):
            from playwright.sync_api import sync_playwright
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.environ["TRACE_BROWSER_TEST"])
                page = browser.new_page()
                page.set_default_timeout(4000)
                page.goto(url)
                assert page.locator(".moduleTag").count() == 2
                page.get_by_text("robot kit", exact=True).click()
                assert not page.locator("aside").get_by_text("Pose.msg", exact=True).is_visible()
                page.get_by_text("robot kit", exact=True).click()
                page.get_by_label("Files to show").select_option("all")
                page.get_by_text("fixed.py", exact=True).click()
                page.locator(".code").get_by_text("stable").wait_for()
                page.locator("aside").get_by_text("math.py", exact=True).click()
                page.get_by_label("Show unchanged neighbors").click()
                page.locator(".card").filter(has_text="app").click()
                page.locator(".code").get_by_text("run").wait_for()
                browser.close()
    assert (sub / "math.py").read_text() == "dirty worktree\n"
    git(root, "submodule", "deinit", "-f", "--all")
    for rev, status in [(start+".."+head,"Added"), (head+".."+start,"Deleted"),
                        (base+".."+head,"Modified"), (head+".."+head,"Unchanged")]:
        with review(root, rev) as (_, files, _):
            assert files[path+"msgs/Pose.msg"]["status"] == status
    (root / ".git/modules").rename(root / ".git/offline")
    with review(root, base+".."+head) as (mods, files, _):
        assert not mods[path[:-1]]["available"]
        assert "app.py" in files


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        test(Path(tmp))
    print("Submodule checks passed")
