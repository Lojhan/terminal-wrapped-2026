#!/usr/bin/env bash
# One-shot launcher. Keep the invocation last so a truncated download cannot
# start fetching/extracting a half-defined release.
wrapped_main() {
  set -eu
  if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)'; then
    echo 'Terminal Wrapped needs Node.js 20+; nothing was installed.' >&2
    exit 1
  fi
  umask 077
  local url digest actual
  dir=$(mktemp -d "${TMPDIR:-/tmp}/terminal-wrapped.XXXXXXXX")
  trap 'rm -rf -- "$dir"' EXIT
  trap 'if [[ -n ${child:-} ]]; then kill -TERM "$child" 2>/dev/null || :; wait "$child" || :; fi; exit 130' INT
  trap 'if [[ -n ${child:-} ]]; then kill -TERM "$child" 2>/dev/null || :; wait "$child" || :; fi; exit 143' TERM
  child=''
  url='https://github.com/Lojhan/terminal-wrapped-2026/releases/download/v0.2.1/terminal-wrapped-2026-0.2.1.tgz'
  digest='d2e8cca6e39efeb0c77a7068ad8bb17eb2beb210c44bac199d40cfe589e96c55'
  curl --proto '=https' --proto-redir '=https' -fsSL "$url" -o "$dir/bundle.tgz"
  if command -v sha256sum >/dev/null; then
    actual=$(sha256sum < "$dir/bundle.tgz")
  else
    actual=$(shasum -a 256 < "$dir/bundle.tgz")
  fi
  if [[ ${actual%% *} != "$digest" ]]; then
    echo 'Release checksum mismatch; refusing to run.' >&2
    exit 1
  fi
  tar -xzf "$dir/bundle.tgz" -C "$dir"
  # A piped launcher reads its source from stdin. Give the story keyboard
  # input from the controlling terminal, but never force interactive output.
  if [[ ! -t 0 && -t 1 ]] && (: </dev/tty) 2>/dev/null; then
    node "$dir/package/cli.mjs" "$@" </dev/tty &
  else
    node "$dir/package/cli.mjs" "$@" <&0 &
  fi
  child=$!
  wait "$child"
}
wrapped_main "$@"
