# DOMjudge Local Source Build

This directory keeps DOMjudge in a form we can modify and rebuild.

- `source/`: DOMjudge 9.0.0 source tree used as the edit target.
- `packaging/`: upstream DOMjudge Docker packaging repo.
- `build.ps1`: creates `packaging/docker/domjudge.tar.gz` from `source/` and builds local Docker images.
- `docker-compose.yml`: runs MariaDB, domserver, and optionally judgehost.

## Build

```powershell
powershell -ExecutionPolicy Bypass -File infra/domjudge/build.ps1
```

The default images are:

- `local/domjudge/domserver:9.0.0-local`
- `local/domjudge/judgehost:9.0.0-local`

Build only the domserver when you are working on web/API behavior:

```powershell
powershell -ExecutionPolicy Bypass -File infra/domjudge/build.ps1 -DomserverOnly
```

Build only the judgehost after changing judgehost code:

```powershell
powershell -ExecutionPolicy Bypass -File infra/domjudge/build.ps1 -JudgehostOnly
```

The judgehost build creates a chroot in a privileged container, so Docker Desktop must allow privileged Linux containers.

## Run Locally

Start DB and domserver:

```powershell
powershell -ExecutionPolicy Bypass -File infra/domjudge/start.ps1
```

Open `http://localhost:12345` and log in as `admin` with the password printed by the script.

Start with one judgehost after the domserver generated `restapi.secret`:

```powershell
powershell -ExecutionPolicy Bypass -File infra/domjudge/start.ps1 -WithJudgehost
```

Check status:

```powershell
docker compose -f infra/domjudge/docker-compose.yml --env-file infra/domjudge/.env.example --profile judgehost ps
```

Reset the local DOMjudge database and containers:

```powershell
docker compose -f infra/domjudge/docker-compose.yml --env-file infra/domjudge/.env.example down -v
```

Manual compose commands also work:

```powershell
docker compose -f infra/domjudge/docker-compose.yml --env-file infra/domjudge/.env.example up -d mariadb domserver
docker compose -f infra/domjudge/docker-compose.yml --env-file infra/domjudge/.env.example --profile judgehost up -d judgehost-0
```

## Current Status

- Source-based DOMjudge files are kept locally so we can patch them if needed.
- Local compose uses MariaDB/MySQL, matching DOMjudge's upstream-supported database path.
- Local domserver and judgehost images have been rebuilt from this source tree.
- Local e2e has been verified with a C submission to the sample `demo/hello` problem returning `AC`.

## Database

This setup uses MariaDB. Do not reintroduce the PostgreSQL conversion unless we decide to maintain a real DOMjudge database fork.

## Notes

DOMjudge upstream contains sample files and symlinks that are awkward on Windows filesystems. This local tree is generated from Linux and excludes only the two invalid Windows example filenames listed in `.windows-invalid-paths.txt`.

This setup is for evaluation and modification. It is not yet integrated with the existing orchestrator/API.
