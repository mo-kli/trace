#!/bin/sh
set -eu
root=$(mktemp -d)/controller
git init -q -b main "$root"
cd "$root"
git config user.name "Trace demo"
git config user.email "demo@example.org"
cat > planner.py <<'PY'
class Planner:
    def plan(self, state):
        return state
PY
cat > drive.py <<'PY'
class Motor:
    def move(self, path):
        print(path)
PY
cat > controller.py <<'PY'
from planner import Planner
from drive import Motor

class Controller:
    def __init__(self):
        self.planner = Planner()
        self.motor = Motor()

    def tick(self, state):
        self.motor.move(self.planner.plan(state))
PY
git add .
git commit -qm "Send the planned path directly to the motor"
git switch -qc guard
cat > safety.py <<'PY'
class Safety:
    def check(self, path):
        if not path:
            raise ValueError("Empty path")
        return path
PY
cat > controller.py <<'PY'
from planner import Planner
from drive import Motor
from safety import Safety

class Controller:
    def __init__(self):
        self.planner = Planner()
        self.motor = Motor()
        self.safety = Safety()

    def tick(self, state):
        self.motor.move(self.safety.check(self.planner.plan(state)))
PY
git add .
git commit -qm "Validate paths before sending them to the motor"
echo "$root"
