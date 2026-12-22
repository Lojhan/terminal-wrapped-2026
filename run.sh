#!/usr/bin/env bash
# One-shot launcher. Keep the invocation last so a truncated download cannot
# start fetching/extracting a half-defined release.
wrapped_main() (
  set -eu
  if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)'; then
    echo 'Terminal Wrapped needs Node.js 20+; nothing was installed.' >&2
    exit 1
  fi
  umask 077
  local dir url digest actual
  dir=$(mktemp -d "${TMPDIR:-/tmp}/terminal-wrapped.XXXXXXXX")
  trap 'rm -rf -- "$dir"' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  url='https://github.com/Lojhan/terminal-wrapped-2026/releases/download/v0.1.0/terminal-wrapped-2026-0.1.0.tgz'
  digest='5fb9126d42b5e121ba7e73d9dffc9f3af62dee24b50fd5548fc535e50a747bc1'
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
  node "$dir/package/cli.mjs" "$@"
)
wrapped_main "$@"
