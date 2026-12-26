# shinazabu-usage <app> <deadline in seconds>
# Ask an agent program what is left of its subscription and print its one line of answer. None of this is a model turn, and
# nothing may ever become one: Kiro only over ACP (`kiro-cli chat /usage` can reach the model), Antigravity only from 1.1.11 on.
# Exit: 0 answered; 1 no answer; 3 too old or signed out; 127 not installed.
app=$1
end=$(($(date +%s) + $2))
case $app in
  claude) prog=claude ;;
  codex) prog=codex ;;
  antigravity) prog=agy ;;
  kiro) prog=kiro-cli ;;
  *) exit 127 ;;
esac

pid=
dir=$(mktemp -d "${TMPDIR:-/tmp}/shinazabu-usage.XXXXXX") || exit 1
dir=$(cd "$dir" && pwd -P)
mkdir "$dir/empty" && cd "$dir/empty" || exit 1

family() { # $1 and all it started
  for child in $(ps -A -o pid= -o ppid= | awk -v p="$1" '$2 == p { print $1 }'); do family "$child"; done
  echo "$1"
}
stop() {
  [ -n "$pid" ] || return 0
  all=$(family "$pid")
  kill $all 2>/dev/null
  n=0
  while [ "$n" -lt 10 ] && kill -0 $all 2>/dev/null; do sleep 0.1; n=$((n + 1)); done
  kill -KILL $all 2>/dev/null
  wait "$pid" 2>/dev/null
  pid=
}
session=
forget() { # leave no Kiro session in the person's list, however this ends
  [ -n "$session" ] || return 0
  gone=$session; session=
  end=$(($(date +%s) + 5))
  kiro-cli chat --delete-session "$gone" </dev/null >/dev/null 2>&1 & pid=$!
  finish
}
trap 'stop; forget; cd /; rm -rf "$dir"' EXIT
trap 'exit 1' HUP INT TERM
trap : PIPE

in_time() { [ "$(date +%s)" -lt "$end" ]; }
running() { kill -0 "$pid" 2>/dev/null; }
finish() { # wait until the program ends by itself
  while running; do in_time || { stop; return 1; }; sleep 0.1; done
  wait "$pid"; code=$?; pid=; return "$code"
}

if ! command -v "$prog" >/dev/null 2>&1; then
  # as for hired agents: a core started from the desktop may lack the person's own PATH. All of it: a program may need an
  # interpreter from another folder
  s=$SHELL; [ -x "$s" ] || s=/bin/sh
  "$s" -lic /usr/bin/env </dev/null >"$dir/env" 2>/dev/null &
  pid=$!; finish || in_time || exit 1
  found=$(sed -n 's/^PATH=//p' "$dir/env" | tail -n 1)
  [ -n "$found" ] || exit 1
  PATH=$found:$PATH; export PATH
  command -v "$prog" >/dev/null 2>&1 || exit 127
fi

out=$dir/out
: >"$out"
answer() { grep -E "$1" "$out" 2>/dev/null | grep -E "$2" | head -n 1; }
wait_for() { # a line with both patterns, or no answer
  while :; do
    line=$(answer "$1" "$2"); [ -n "$line" ] && return 0
    running && in_time || { line=$(answer "$1" "$2"); [ -n "$line" ]; return; }
    sleep 0.1
  done
}
reply() { wait_for "\"id\": ?$1[,}]" '"(result|error)"'; }
talk() { # start a program that reads its requests from fd 3
  mkfifo "$dir/in" || exit 1
  "$@" <"$dir/in" >"$out" 2>/dev/null &
  pid=$!
  exec 3>"$dir/in"
}
say() { printf '%s\n' "$1" >&3 2>/dev/null; }

case $app in
  claude)
    echo '{"type":"control_request","request_id":"usage","request":{"subtype":"get_usage","skip_behaviors":true}}' >"$dir/in"
    claude -p --safe-mode --no-session-persistence --input-format stream-json --output-format stream-json --verbose <"$dir/in" >"$out" 2>/dev/null &
    pid=$!
    wait_for '"control_response"' . || exit 1
    ;;
  codex)
    talk codex app-server
    say '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"clientInfo":{"name":"shinazabu","version":"1"}}}'
    reply 1 || exit 1
    say '{"jsonrpc":"2.0","method":"initialized"}'
    say '{"jsonrpc":"2.0","id":2,"method":"account/rateLimits/read","params":{}}'
    reply 2 || exit 1
    ;;
  antigravity)
    agy --version </dev/null >"$out" 2>/dev/null & pid=$!
    finish || exit 3
    # the lowest version it names: an old one may announce a newer
    version=$(sed -n 's/^[^0-9]*\([0-9]*\)\.\([0-9]*\)\.\([0-9]*\).*/\1 \2 \3/p' "$out" | awk '{ v = $1 * 1000000 + $2 * 1000 + $3; if (NR == 1 || v < low) low = v } END { print low + 0 }')
    [ "${version:-0}" -ge 1001011 ] || exit 3
    # signed out, `-p` would start a sign-in; `models` only fails
    agy --log-file "$dir/log" models </dev/null >"$out" 2>/dev/null & pid=$!
    finish || exit 3
    agy -p /usage --output-format json --log-file "$dir/log" </dev/null >"$out" 2>/dev/null & pid=$!
    wait_for '^\{.*"status"' . || exit 1
    ;;
  kiro)
    talk kiro-cli acp --agent-engine v2
    say '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":1,"clientCapabilities":{},"clientInfo":{"name":"shinazabu","version":"1"}}}'
    reply 1 || exit 1
    say "{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"session/new\",\"params\":{\"cwd\":\"$(pwd -P)\",\"mcpServers\":[]}}"
    reply 2 || exit 1
    session=$(printf '%s' "$line" | sed -n 's/.*"sessionId": *"\([A-Za-z0-9_-]*\)".*/\1/p')
    [ -n "$session" ] || exit 1
    say "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"_kiro.dev/commands/execute\",\"params\":{\"sessionId\":\"$session\",\"command\":{\"command\":\"usage\",\"args\":{}}}}"
    reply 3; got=$?; kept=$line
    exec 3>&-
    stop
    forget
    line=$kept
    [ "$got" = 0 ] || exit 1
    ;;
esac
printf '%s\n' "$line"
