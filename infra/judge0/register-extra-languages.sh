#!/bin/sh
set -eu

export PGPASSWORD="${POSTGRES_PASSWORD}"

until psql \
  -h "${POSTGRES_HOST}" \
  -p "${POSTGRES_PORT}" \
  -U "${POSTGRES_USER}" \
  -d "${POSTGRES_DB}" \
  -Atqc "SELECT COUNT(*) || ':' || COALESCE(MAX(id), 0) FROM languages" >/tmp/judge0_languages_state 2>/dev/null
do
  sleep 2
done

until [ "$(cat /tmp/judge0_languages_state)" = "89:89" ]
do
  sleep 2
  psql \
    -h "${POSTGRES_HOST}" \
    -p "${POSTGRES_PORT}" \
    -U "${POSTGRES_USER}" \
    -d "${POSTGRES_DB}" \
    -Atqc "SELECT COUNT(*) || ':' || COALESCE(MAX(id), 0) FROM languages" >/tmp/judge0_languages_state
done

psql \
  -h "${POSTGRES_HOST}" \
  -p "${POSTGRES_PORT}" \
  -U "${POSTGRES_USER}" \
  -d "${POSTGRES_DB}" <<'SQL'
INSERT INTO languages (id, name, source_file, compile_cmd, run_cmd, is_archived)
VALUES (90, 'PyPy 3', 'script.py', NULL, '/usr/bin/pypy3 script.py', false)
ON CONFLICT (id) DO UPDATE
SET
  name = EXCLUDED.name,
  source_file = EXCLUDED.source_file,
  compile_cmd = EXCLUDED.compile_cmd,
  run_cmd = EXCLUDED.run_cmd,
  is_archived = EXCLUDED.is_archived;
SQL
