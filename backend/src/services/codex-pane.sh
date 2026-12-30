# shinazabu-codex-pane
# Keep the foreground PID and TTY for Herdr. The private server belongs to
# this terminal, not to the Office backend (which may restart independently).
standalone() {
  echo 'Shin Azabu: private Codex server unavailable, using standalone Codex.' >&2
  exec codex --no-daemon -c check_for_update_on_startup=false "$@"
}

# Only signal our own child. A stalled server must not block fallback or teardown.
stop_child() {
  kill "$1" 2>/dev/null || return 0
  remaining=$2
  while kill -0 "$1" 2>/dev/null; do
    if [ "$remaining" -le 0 ]; then
      kill -KILL "$1" 2>/dev/null
      return 0
    fi
    remaining=$((remaining - 1))
    sleep 0.05
  done
  wait "$1" 2>/dev/null || :
}

[ -n "$HOME" ] || standalone "$@"
root="$HOME/.cache/agent-remote/codex"
(umask 077; mkdir -p "$root") || standalone "$@"
dir=$(mktemp -d "$root/pane.XXXXXXXX") || standalone "$@"
socket="$dir/control.sock"
# Whose server it is: the hub (hub/src/codex.js) finds this person by it.
(umask 077; printf '%s\n' "$HC_TERMINAL_ID" > "$dir/terminal")
terminal=$$
(
  trap '' INT QUIT
  cleanup() {
    trap '' HUP TERM
    if [ -n "$server" ]; then
      stop_child "$server" 20
    fi
    rm -f "$socket" "$dir/terminal"
    rmdir "$dir" 2>/dev/null
  }
  server=
  trap cleanup EXIT
  trap 'exit 1' HUP TERM
  codex app-server -c check_for_update_on_startup=false --listen "unix://$socket" &
  server=$!
  while kill -0 "$terminal" 2>/dev/null && kill -0 "$server" 2>/dev/null; do
    sleep 1
  done
) </dev/null >/dev/null 2>&1 &
guard=$!

# Never replay a failed interactive session. Only fall back before TUI startup.
tries=0
while [ ! -S "$socket" ]; do
  if ! kill -0 "$guard" 2>/dev/null || [ "$tries" -ge 100 ]; then
    # Allow for the guardian's one-second sleep plus the server's grace period.
    stop_child "$guard" 60
    standalone "$@"
  fi
  tries=$((tries + 1))
  sleep 0.05
done
exec codex --remote "unix://$socket" -c check_for_update_on_startup=false "$@"
