#!/usr/bin/env bash
# Solo pruebas locales: recrea la base "bar" con el esquema y tres usuarios de prueba.
set -euo pipefail
cd "$(dirname "$0")"
PSQL="psql -h /tmp -p 54329 -U postgres -q -v ON_ERROR_STOP=1"
$PSQL -d postgres -c "drop database if exists bar with (force)" -c "create database bar"
$PSQL -d bar -f supabase-stub.sql
$PSQL -d bar -f ../supabase/schema.sql 2>/dev/null
$PSQL -d bar -c "insert into auth.users(email,encrypted_password,created_at) values
  ('dueno@bar.test',crypt('dueno123',gen_salt('bf')), now()-interval '3 min'),
  ('mozo@bar.test',crypt('mozo123',gen_salt('bf')), now()-interval '2 min'),
  ('cocina@bar.test',crypt('cocina123',gen_salt('bf')), now()-interval '1 min');
  update public.profiles set full_name = initcap(split_part(email,'@',1));"
echo "Base lista"
