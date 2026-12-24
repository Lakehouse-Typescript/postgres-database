#!/bin/bash
# Records which functions the processes of a server use, for tools/parts.txt:
#
#   node tools/build.ts --test --profile        (an engine that writes them down)
#   tools/profile/run.sh BIN OUT                (BIN has psql, pgbench, pg_dump ...)
#   node tools/profile/parts.mjs OUT [OUT2 ...]
#   node tools/build.ts
#
# Other work can be added: run it with PROFILE_DIR set to a folder of its own,
# and name that folder too. The build is right with any list; a good list makes
# threads small.
set -e; B=$(realpath "$1"); mkdir -p "$2"; export PROFILE_DIR=$(realpath "$2"); here=$(realpath "$(dirname "$0")"); O=$here/../../bin; T=$(mktemp -d); mkdir "$T/s" "$T/wal"; export PGHOST=$T/s PGUSER=postgres PGPORT=5475; set +e
start() { # folder port options
  node "$O/postgres.mjs" -D "$1" -p "$2" -k "$T/s" -c listen_addresses=localhost "${@:3}" >> "$1.log" 2>&1 & last=$!; for _ in $(seq 1 300); do "$B/pg_isready" -q -p "$2" && break; sleep 0.2; done
}
stop() { kill "-$1" "$2"; wait "$2"; }
q() { "$B/psql" -X -q "$@" >> "$T/out" 2>&1; }

# everything on: archive, standby, logical decoding, what programs and tools do
node "$O/initdb.mjs" -D "$T/d" -U postgres --auth trust --no-sync > "$T/out"; printf "wal_level = logical\narchive_mode = on\narchive_command = 'cp %%p $T/wal/%%f'\nautovacuum_naptime = 2s\ncheckpoint_timeout = 30s\n" >> "$T/d/postgresql.conf"
start "$T/d" 5475; first=$last; "$B/createdb" app; q -d app -f "$here/app.sql"
"$B/pgbench" -i -s 1 -q app >> "$T/out" 2>&1; for m in simple extended prepared; do "$B/pgbench" -n -M $m -t 200 -c 2 app >> "$T/out" 2>&1; done; "$B/pgbench" -n -S -t 200 app >> "$T/out" 2>&1
for c in '\d' '\dt+' '\d+ pgbench_accounts' '\l' '\du' '\df' '\di' '\dn' '\dv' '\ds'; do q -d app -c "$c"; done
"$B/pg_dump" app > "$T/dump.sql"; "$B/createdb" app2; q -d app2 -f "$T/dump.sql"
"$B/pg_basebackup" -D "$T/standby" -R -c fast -X stream; start "$T/standby" 5476; q -d app -c "create table more as select generate_series(1, 20000) i" -c vacuum -c checkpoint; kill -HUP $first; sleep 10; q -p 5476 -d app -c "select count(*) from more"; stop INT $last; stop INT $first

# as it comes out of initdb, with a crash
rm -r "$T/d"; node "$O/initdb.mjs" -D "$T/d" -U postgres --auth trust --no-sync >> "$T/out"; start "$T/d" 5475; q -c "create table a as select generate_series(1, 5000) i" -c "select count(*) from a" -c '\d'; sleep 8; q -c "alter system set autovacuum_naptime = '1s'" -c "select pg_reload_conf()"; sleep 4
q -c "insert into a select generate_series(1, 5000) i"; stop KILL $last; start "$T/d" 5475 -c wal_level=minimal -c max_wal_senders=0 -c log_connections=on; q -c "select pg_switch_wal()" -c checkpoint; sleep 3; stop TERM $last
start "$T/d" 5475 -c logging_collector=on -c summarize_wal=on; q -c "select pg_terminate_backend(pg_backend_pid())"; sleep 4; kill -HUP $last; sleep 1; stop INT $last; rm -r "$T"
