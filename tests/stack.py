import os
import sys
import tempfile
from pathlib import Path
import subprocess
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from trace_stack import git, oid, build

with tempfile.TemporaryDirectory() as temp:
    os.chdir(temp)
    git("init","-q")
    git("config","user.name","Test")
    git("config","user.email","test@example.org")
    Path("old").write_text("a")
    git("add",".")
    git("commit","-qm","old")
    base=oid("HEAD")
    Path("old").unlink()
    Path("with space").write_bytes(b"\0data")
    git("add","-A")
    git("commit","-qm","new")
    head=oid("HEAD")
    Path("dirty").write_text("staged")
    git("add","dirty")
    before=git("status","--porcelain")
    plan=dict(base=base,head=head,layers=[dict(title=p,paths=[p]) for p in ["old","with space"]])
    build(plan,"stack")
    assert oid("stack-02^{tree}")==oid("HEAD^{tree}") and oid("stack-02^^")==base
    assert git("status","--porcelain")==before and oid("HEAD")==head
    try:
        build(plan,"stack")
    except subprocess.CalledProcessError:
        pass
    else:
        raise AssertionError("existing branches overwritten")
