#!/bin/bash
# Runs the plugin in the real Obsidian app, with throwaway vaults and profiles.
#
#   tests/run.sh                      all suites, in parallel
#   tests/run.sh splits               one suite
#   APP=/path/to/Obsidian.app tests/run.sh    another Obsidian version
#
# Needs macOS and Node 22 or later.

tests=$(cd "$(dirname "$0")" && pwd)
app=${APP:-/Applications/Obsidian.app}
node=${NODE:-node}
work=$(mktemp -d)

"$node" -e 'process.exit(typeof WebSocket === "undefined" ? 1 : 0)' || {
  echo "Node 22 or later is needed. Set NODE to its path." >&2
  exit 1
}

run() {
  local suite=$1 port=$2 dir=$work/$1
  local plugins=$dir/vault/.obsidian/plugins
  mkdir -p "$dir/profile"
  cp -R "$tests/vault" "$dir/vault"
  mkdir -p "$plugins/vim-markers"
  cp "$tests"/../{src/main.js,manifest.json,styles.css} "$plugins/vim-markers/"
  echo "{\"vaults\":{\"aaaaaaaaaaaaaaaa\":{\"path\":\"$dir/vault\",\"ts\":1,\"open\":true}},\"updateDisabled\":true}" >"$dir/profile/obsidian.json"

  "$app/Contents/MacOS/Obsidian" --user-data-dir="$dir/profile" \
    --remote-debugging-port="$port" >"$dir/log" 2>&1 &
  local obsidian=$!
  for _ in $(seq 60); do
    curl -s "localhost:$port/json" | grep -q app://obsidian.md && break
    sleep 0.25
  done
  sleep 3
  PORT=$port "$node" "$tests/setup.mjs" >"$dir/out" 2>&1 &&
    PORT=$port "$node" "$tests/$suite.mjs" "$dir" >>"$dir/out" 2>&1 &
  local suite_pid=$!
  (sleep 90 && kill $suite_pid) 2>/dev/null &
  local timeout=$!
  wait $suite_pid
  kill $timeout $obsidian 2>/dev/null
  wait $obsidian
}

port=9333
suites=("${@:-}")
[ -n "${suites[0]}" ] || suites=(markers saved-marks splits review-fixes commands)
for suite in "${suites[@]}"; do
  run "$suite" $port 2>/dev/null &
  port=$((port + 1))
done
wait

failed=0
for suite in "${suites[@]}"; do
  out=$work/$suite/out
  echo "$suite: $(grep -c '^PASS' "$out") passed"
  # A suite that stops early never prints its total.
  grep -q '^FAILS 0' "$out" || {
    failed=1
    grep '^FAIL ' "$out" || tail -n 15 "$out"
  }
done
if [ $failed = 0 ]; then rm -rf "$work"; else echo "Details: $work"; fi
exit $failed
