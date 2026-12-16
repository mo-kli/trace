#!/bin/sh
set -eu
root=$(mktemp -d)/rover-stack
git init -q -b main "$root"
cd "$root"
git config user.name "Trace demo"
git config user.email "demo@example.org"
mkdir perception interfaces navigation safety sensors tests
cat > sensors/lidar.py <<'PY'
from rclpy.node import Node
from sensor_msgs.msg import LaserScan

class LidarDriver(Node):
    def __init__(self):
        super().__init__('lidar')
        self.scan = self.create_publisher(LaserScan, '/scan', 10)
PY
cat > interfaces/Obstacle.msg <<'MSG'
std_msgs/Header header
geometry_msgs/Point center
float32 radius
MSG
cat > perception/detector.cpp <<'CPP'
#include <rclcpp/rclcpp.hpp>
#include <sensor_msgs/msg/laser_scan.hpp>
#include <interfaces/msg/obstacle.hpp>

using Scan = sensor_msgs::msg::LaserScan;
using interfaces::msg::Obstacle;

class ObstacleDetector : public rclcpp::Node {
 public:
  ObstacleDetector() : Node("detector") {
    output = create_publisher<Obstacle>(
        "/obstacles", 10);
    input = create_subscription<Scan>(
        "/scan", 10, [this](Scan::SharedPtr msg) {
          detect(*msg);
        });
  }

  void detect(const Scan& scan) {
    if (scan.ranges.empty()) return;
    Obstacle obstacle;
    obstacle.header = scan.header;
    obstacle.center.x = scan.ranges.front();
    obstacle.radius = 0.25f;
    output->publish(obstacle);
  }

 private:
  rclcpp::Publisher<Obstacle>::SharedPtr output;
  rclcpp::Subscription<Scan>::SharedPtr input;
};
CPP
cat > navigation/planner.py <<'PY'
from interfaces.msg import Obstacle
from rclpy.node import Node

class PathPlanner(Node):
    def __init__(self):
        super().__init__('planner')
        self.create_subscription(Obstacle, '/obstacles', self.update, 10)

    def update(self, obstacle):
        self.margin = obstacle.radius + 0.1
PY
sed 's/PathPlanner/SafetyMonitor/g;s/planner/safety/g' navigation/planner.py > safety/monitor.py
echo 'minimum_points: 3' > perception/config.yaml
git add .
git commit -qm "Initial perception pipeline"
git switch -qc feature/obstacle-bounds
sed -i 's/float32 radius/float32 width\nfloat32 length\nfloat32 confidence/' interfaces/Obstacle.msg
sed -i 's/obstacle.radius = 0.25f;/obstacle.width = 0.5f;\n    obstacle.length = 0.8f;\n    obstacle.confidence = 0.9f;/' perception/detector.cpp
sed -i 's/obstacle.radius/obstacle.width \/ 2/' navigation/planner.py
echo 'minimum_points: 5' > perception/config.yaml
echo 'def test_margin():
    from navigation.clearance import margin
    assert margin(0.5) == 0.35' > tests/test_clearance.py
echo 'def margin(width):
    return width / 2 + 0.1' > navigation/clearance.py
sed -i '1i from navigation.clearance import margin' navigation/planner.py
sed -i 's/obstacle.width \/ 2 + 0.1/margin(obstacle.width)/' navigation/planner.py
git add .
git commit -qm "Add obstacle dimensions and confidence scoring"
echo "$root"
