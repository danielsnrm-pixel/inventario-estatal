#!/usr/bin/env bash
# Recrea una base local, aplica migraciones + seed y corre las pruebas pgTAP.
# Uso: scripts/test-db.sh [patrón de prueba]
set -euo pipefail
cd "$(dirname "$0")/.."
DB=inventario_test
P="psql -X -q -v ON_ERROR_STOP=1 -U postgres -h localhost"
export PGPASSWORD=${PGPASSWORD:-postgres}
$P -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
$P -d $DB -f supabase/tests/shim/00_supabase_shim.sql >/dev/null
for f in supabase/migrations/*.sql; do $P -d $DB -f "$f" >/dev/null; done
$P -d $DB -f supabase/seed.sql >/dev/null
$P -d $DB -f supabase/tests/helpers.sql >/dev/null
fail=0
for t in supabase/tests/*${1:-}*.test.sql; do
  out=$($P -d $DB -t -A -f "$t" 2>&1) || true
  if echo "$out" | grep -qE '^not ok|ERROR|Looks like'; then echo "FAIL $t"; echo "$out" | grep -E 'not ok|#|ERROR' | head -30; fail=1
  else echo "ok   $t ($(echo "$out" | grep -c '^ok') pruebas)"; fi
done
exit $fail
