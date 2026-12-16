from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from trace_overlaps import overlaps


def record(path, role):
    return dict(path=path, topics=[[role, "Pose", "/pose", 5]],
                related=[dict(path="shared.hpp", label="include")])


plan = dict(layers=[dict(paths=[p], evidence=[record(p, role)])
                    for p, role in [("a", "publisher"), ("b", "subscription")]])
rows = overlaps(plan)
assert [r["kind"] for r in rows] == ["ROS topic", "linked file"]
assert rows[1]["target"] == "shared.hpp"
assert overlaps(plan, [dict(items=[dict(path="a", line=4)]*2)]) == []
questions = [dict(items=[dict(path="controller", line=n)]) for n in [0, 0, 1, 2, 2]]
line, file = overlaps(plan, questions)
assert line["line"] == 2 and line["groups"] == [4, 5]
assert file["groups"] == [1, 2, 3, 4, 5]
