# ECS Optimized AL2023 Migration

> Historical migration notes. See [AWS ECS Deploy](aws-ecs-deploy.md) for the current FastRunner rollout.

This document records the required migration away from the Amazon ECS Optimized Amazon Linux 2 AMI for the EC2-backed judge cluster.

## Why This Exists

AWS Health reported that the account is still running at least one ECS container instance on the Amazon ECS Optimized Amazon Linux 2 AMI.

AWS announced that the ECS Optimized AL2 AMI reaches end of life on:

```text
2026-06-30
```

After that date, AL2 ECS optimized AMIs should not be used for production judge capacity because security updates and platform support will no longer be the desired baseline.

## Affected Scope

This does not apply to Fargate services.

Likely affected resources:

```text
loj-prod-judge-cluster
judge0-server ECS service
judge0-worker ECS service
EC2 container instances backing the judge cluster
judge EC2 launch template or Auto Scaling Group
```

Likely unaffected resources:

```text
api Fargate service
web Fargate service
orchestrator Fargate service
RDS
S3
ALB
Route 53
```

## Production Snapshot Before Migration

Checked on 2026-04-19.

Judge ECS cluster:

```text
cluster: loj-prod-judge-cluster
registered container instances: 1
running EC2 tasks: 2
capacity provider: Infra-ECS-Cluster-loj-prod-judge-cluster-765f4d00-AsgCapacityProvider-33lgT8aHVHNs
ASG: Infra-ECS-Cluster-loj-prod-judge-cluster-765f4d00-ECSAutoScalingGroup-S5jWMz1AFaPX
```

Current ECS services:

```text
judge0-server
- desired/running: 1/1
- task definition: loj-prod-judge0-server-task:17
- image: 404740456631.dkr.ecr.ap-northeast-2.amazonaws.com/loj/judge0-server:20260419-30
- Service Connect alias: judge0-server:2358

judge0-worker
- desired/running: 1/1
- task definition: loj-prod-judge0-worker-task:10
- image: 404740456631.dkr.ecr.ap-northeast-2.amazonaws.com/loj/judge0-worker:20260419-30
```

Current EC2 container instance:

```text
container instance: arn:aws:ecs:ap-northeast-2:404740456631:container-instance/loj-prod-judge-cluster/bc00e8452186482994c1d004683895a6
EC2 instance: i-0b4715dd60974552e
instance type: c7i-flex.xlarge
subnet: subnet-097107ec8c40921fb
security group: sg-0dff6e831b1cfa9fb
IAM instance profile: arn:aws:iam::404740456631:instance-profile/loj-prod-judge-ec2-role
current AMI: ami-0f9cb5d717ec5b305
current AMI name: amzn2-ami-ecs-hvm-2.0.20260122-x86_64-ebs
ECS OS attribute: amzn_2
```

Current launch template:

```text
launch template id: lt-0c2365441421a413d
launch template name: loj-prod-judge-al2
ASG launch template version: $Latest
current latest version: 2
current default version: 1
active instance version: 2
```

Launch template version 2 settings:

```text
ImageId: ami-0f9cb5d717ec5b305
InstanceType: c7i-flex.xlarge
IAM instance profile: loj-prod-judge-ec2-role
KeyName: loj-prod-judge-key
SecurityGroupIds: sg-0dff6e831b1cfa9fb
Root volume: /dev/xvda, 30 GiB, gp3, 3000 IOPS, 125 MiB/s, DeleteOnTermination=true
UserData: configure ECS_CLUSTER and Docker cgroup namespace mode before starting ECS
```

Current recommended ECS Optimized AL2023 AMI:

```text
AMI: ami-0bfaae2d93de73aad
name: al2023-ami-ecs-hvm-2023.0.20260414-kernel-6.1-x86_64
ecs_agent_version: 1.102.2
docker version: 25.0.14
root volume default: 30 GiB gp3
```

The AL2 support warning was tied to the judge ECS container instance and launch template. Creating a new launch template version from version 2 with only `ImageId` changed to the AL2023 AMI was the smallest safe infrastructure change.

## Required Judge Host Bootstrap

Fast runner mounts the host cgroup v2 tree into the sandbox helper container. Docker must therefore start judge containers in the host cgroup namespace. ECS task definitions do not expose Docker's `--cgroupns=host`, so this must be configured on the EC2 Docker daemon before ECS starts tasks.

Judge launch template user data must include:

```bash
#!/bin/bash
set -euxo pipefail

mkdir -p /etc/ecs /etc/docker /run/loj/fastrunner-work /var/lib/loj/fastrunner/testcase-cache
echo ECS_CLUSTER=loj-prod-judge-cluster >> /etc/ecs/ecs.config
mountpoint -q /run/loj/fastrunner-work || mount -t tmpfs -o size=1600m,mode=1777,exec,nosuid,nodev tmpfs /run/loj/fastrunner-work

python3 - <<'PY'
import json
from pathlib import Path

path = Path("/etc/docker/daemon.json")
data = {}
if path.exists() and path.read_text().strip():
    data = json.loads(path.read_text())
data["default-cgroupns-mode"] = "host"
path.write_text(json.dumps(data, indent=2, sort_keys=True) + "\n")
PY

systemctl restart docker
systemctl restart ecs
```

`npm run deploy:ecs -- -- --services fastrunner ...` also validates judge hosts before rollout. If a newly added host is missing this Docker setting, the deploy script writes it, restarts Docker/ECS on that host, and verifies that a container can move a process into `/sys/fs/cgroup/loj-fastrunner`.

## AL2023 Migration Result

Completed on 2026-04-19.

Launch template:

```text
launch template id: lt-0c2365441421a413d
launch template name: loj-prod-judge-al2
new version: 3
ImageId: ami-0bfaae2d93de73aad
source version: 2
description: ECS optimized AL2023 for DOMjudge
```

Fast runner launch template hardening:

```text
updated on: 2026-04-26
launch template version: 9
default version: 9
ASG launch template version: $Latest
description: Force Docker cgroup namespace host on judge boot
change: user-data now always restarts docker and ecs after writing /etc/docker/daemon.json
```

Instance refresh:

```text
ASG: Infra-ECS-Cluster-loj-prod-judge-cluster-765f4d00-ECSAutoScalingGroup-S5jWMz1AFaPX
instance refresh id: cda33271-7cf4-47be-9349-6ddcd8329e67
result: Successful
```

Current judge capacity after cleanup:

```text
ASG desired/min/max: 1/1/2
active EC2 instance: i-0976e4431ddbc0c1d
active ECS container instance: arn:aws:ecs:ap-northeast-2:404740456631:container-instance/loj-prod-judge-cluster/f66d6405d6844506a6f7d108f8d87f36
instance type: c7i-flex.xlarge
AMI: ami-0bfaae2d93de73aad
ECS OS attribute: amzn_2023
running ECS tasks: 2
```

Current judge service health:

```text
judge0-server desired/running/pending: 1/1/0
judge0-worker desired/running/pending: 1/1/0
```

The old AL2 instance was drained and removed from the Auto Scaling Group. The old launch template version remains available for rollback until the DOMjudge cutover is stable.

## Required Direction

Replace judge EC2 capacity with instances launched from an Amazon ECS Optimized Amazon Linux 2023 AMI.

This should be done by launching new instances, not by trying to upgrade existing AL2 instances in place.

Recommended target:

```text
Amazon ECS Optimized Amazon Linux 2023 AMI
same region: ap-northeast-2
same ECS cluster: loj-prod-judge-cluster unless renaming during DOMjudge cutover
```

## Why This Needs Testing

AL2023 is not guaranteed to be fully backward-compatible with AL2.

Judge workloads are sensitive to OS-level behavior because they often depend on:

```text
privileged containers
cgroups
container runtime behavior
kernel behavior
filesystem permissions
sandbox tooling
network isolation
process and memory limits
```

For that reason, the judgehost workload must be smoke-tested before terminating the AL2 instance.

## Recommended Migration Steps

1. Identify the current judge ECS container instance.
2. Identify the source that launches it:
   - launch template,
   - Auto Scaling Group,
   - capacity provider,
   - or manually launched EC2 instance.
3. Create a new launch template version using the ECS Optimized AL2023 AMI.
4. Keep the existing IAM instance profile.
5. Keep the same VPC, subnet, security group, and EBS settings unless intentionally changing them.
6. Ensure user data still writes the correct ECS cluster name and Docker cgroup namespace mode:

```bash
mkdir -p /etc/ecs /etc/docker
echo ECS_CLUSTER=loj-prod-judge-cluster >> /etc/ecs/ecs.config
python3 - <<'PY'
import json
from pathlib import Path

path = Path("/etc/docker/daemon.json")
data = {}
if path.exists() and path.read_text().strip():
    data = json.loads(path.read_text())
data["default-cgroupns-mode"] = "host"
path.write_text(json.dumps(data, indent=2, sort_keys=True) + "\n")
PY
```

7. Launch one new AL2023 judge instance.
8. Confirm it registers into the ECS cluster.
9. Place judge services on the new instance.
10. Run smoke submissions.
11. Drain the old AL2 ECS container instance.
12. Terminate the old AL2 EC2 instance.

## Smoke Checks

Before removing the old instance, verify:

```text
ECS container instance registered
judge service desired/running counts are healthy
judgehost can start
one accepted C++ submission works
one wrong-answer C++ submission works
one compile-error submission works
one time-limit submission works
testcase count greater than 50 works
runtime and memory are recorded
logs are visible in CloudWatch
```

If migrating to DOMjudge at the same time, run the equivalent DOMjudge judgehost smoke tests instead of Judge0-only tests.

## DOMjudge Cutover Note

The AL2023 migration should be combined with the DOMjudge judgehost cutover if possible.

Preferred combined direction:

```text
old:
AL2 EC2 instance
judge0-server
judge0-worker
Judge0 Redis/Valkey

new:
AL2023 EC2 instance
DOMjudge server or judgehost placement as required
DOMjudge MariaDB/MySQL
Judge0 Redis/Valkey removed if no longer needed
```

Combining the work avoids spending time validating Judge0 on AL2023 if Judge0 is going to be removed soon.

## Rollback Plan

Keep the AL2 launch template version and old ECS service configuration until AL2023 judge smoke tests pass.

Rollback options:

```text
scale down new AL2023 judge capacity
scale old AL2 capacity back up
switch ECS service placement back to old capacity
reuse previous Judge0 task definitions
```

Do not delete the old launch template version until the AL2023 or DOMjudge path has been stable in production.

## AWS CLI Commands To Inspect

List container instances:

```bash
aws --region ap-northeast-2 ecs list-container-instances \
  --cluster loj-prod-judge-cluster
```

Describe container instances:

```bash
aws --region ap-northeast-2 ecs describe-container-instances \
  --cluster loj-prod-judge-cluster \
  --container-instances <container-instance-arn>
```

Describe EC2 instance:

```bash
aws --region ap-northeast-2 ec2 describe-instances \
  --instance-ids <instance-id>
```

Describe launch templates:

```bash
aws --region ap-northeast-2 ec2 describe-launch-templates
```

Describe launch template versions:

```bash
aws --region ap-northeast-2 ec2 describe-launch-template-versions \
  --launch-template-id <launch-template-id>
```

Find the latest recommended ECS Optimized AL2023 AMI from SSM Parameter Store:

```bash
aws --region ap-northeast-2 ssm get-parameters \
  --names /aws/service/ecs/optimized-ami/amazon-linux-2023/recommended
```

## Open Decisions

```text
Whether to keep the current judge cluster name or rename it during DOMjudge cutover.
Whether judgehost should remain ECS on EC2 or move to manually managed EC2.
Whether to migrate to upstream DOMjudge MariaDB/MySQL or keep the PostgreSQL port.
Whether to keep or delete Judge0-specific Valkey after DOMjudge is live.
```
