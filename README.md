# Terminal Wrapped 2026

Your terminal year in review, told as a full-screen story: Git subcommands, signature pipelines, and the commands hiding behind all those `cd … &&` entries. Interactive and delegated shell commands share one leaderboard.

### Run it once

```bash
curl -fsSL https://raw.githubusercontent.com/Lojhan/terminal-wrapped-2026/v0.4.0/run.sh | bash
```

This **executes** the downloaded launcher. Requires Bash, curl, tar, Node.js 20+ and `sha256sum` or `shasum`. No npm, npx, global install, account, or sudo. The launcher downloads a versioned GitHub release to a temporary directory, checks its SHA-256, runs the bundled CLI locally, and cleans up on exit. Only the download needs network access. A checksum supplied by the launcher is an integrity check, not independent verification of the launcher.

**Inside the story:** **→** or **Space** goes forward, **←** goes back, and **Q** exits. Each card types in its text once, then its artwork loops behind block-letter numbers until you move on. On the last card, press **S** for a centered portrait layout: the artwork freezes, the counts finish appearing, and navigation disappears. Take your screenshot, then press **S** again to return, or **Q** to keep the recap in scrollback. For cards without motion, append `-s -- --no-motion` after `bash`. For a plain-text report, use `bash -s -- --plain`. Redirecting output to a file, setting `NO_COLOR=1`, or using `--json` bypasses the story.

Prefer to inspect it first, choose a single history, or save JSON?

```bash
curl -fsSLo run.sh https://raw.githubusercontent.com/Lojhan/terminal-wrapped-2026/v0.4.0/run.sh
less run.sh
bash run.sh --file ~/.zsh_history --year 2026 --json > wrapped.json
```

<img src="docs/recap-example.png" width="360" alt="Example poster: Sieve Operator, 3,902 command mentions, four colored stat tiles, and grep piped into cut as the lead pair.">

*Screenshot mode, using a synthetic history.*

### Your shell profile

Your most-used **command** and **combo** pick their own punchlines. Your profile uses your whole mix: signature tools earn their group 3 points per mention, routine commands earn 1, and each recognized `|`, `&&` or `||` adds 2 points to the left tool’s group and 4 to the right tool’s group. The eight groups cover version control, text processing, builds, system operations, transfers, editors, navigation, and shell housekeeping. Unknown tools don’t vote. `--json` includes every score; these are playful titles, not assessments of skill.

### What counts

`cd repo && git -C src log | grep fix | head` is one entry, four command mentions, one `&&`, and two pipes. Your Git chart gets **log**; your pipelines get **git | grep** and **grep | head**. Quoted `|` characters aren't pipes. The parser follows shell syntax including substitutions, semicolons, newlines, conditional branches and literal `bash/sh/zsh -c` scripts (up to two nested levels). A mention isn't proof a command ran or succeeded; aliases, loops and dynamic scripts aren't expanded. This is shell history, **not** Git commit or contribution history.

Defaults: `~/.zsh_history`, `~/.bash_history` and shell tool calls in `~/.claude/projects/**/*.jsonl` (deduplicated by tool ID). Other application databases, open terminals’ unsaved commands and overlapping session snapshots are not included. Supply repeated `--file PATH` flags to use your own Bash/zsh history files **instead**. Avoid overlapping exports.

Timestamped records are filtered by local calendar year. **Undated records are included and counted separately.** Unsupported syntax and entries over 262,144 JS string units are skipped and counted. Reports contain known command names and totals, not command arguments, branch names, directory names or prompts; unknown command names are grouped as `(other)`.

### Develop

```bash
npm ci
npm test
node cli.mjs --file ~/.zsh_history
```
