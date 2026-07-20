# Xling Documentation

Use `xling <command> --help` for flag details and inline examples. The pages
below expand on each workflow.

## Launchers & Prompts

- [`x` – quick launcher](./x.md): Start Claude Code, Codex, or Gemini with resume/yolo controls and passthrough args.
- [`p` – prompt router](./p.md): Send prompts through configured providers or delegate directly to codex/claude/gemini CLIs.
- [`discuss` – roundtable](./discuss.md): Run a multi-model debate via CLI or React 19 Web UI (default port 3000).
- [`council` – model jury](./council.md): Collect answers from multiple models, cross-judge them, and synthesize a winner.

## Proxy

- [`proxy` – OpenAI-compatible gateway](./proxy.md): Start a local API with load balancing, key rotation, and optional access key.

## Shortcuts

- [`sx` – shortcut execute](./sx.md): Run predefined aliases stored in `~/.claude/xling.json`.

## Settings

- [`settings:ui|list|get|set|switch|inspect|sync|auth`](./settings.md): Edit Claude, Codex, Pi, ZCode, and Factory Droid files in a local browser, or inspect and switch CLI-managed configs across scopes.

## Git Workflows

- [`git:prc`](./git-prc.md) - create pull requests
- [`git:prr`](./git-prr.md) - checkout pull requests with gh/git fallback
- [`git:prv`](./git-prv.md) - open pull requests in a browser
- [`git:wta`](./git-wta.md) - add worktrees
- [`git:wtl`](./git-wtl.md) - list worktrees
- [`git:wtp`](./git-wtp.md) - prune stale worktrees
- [`git:wtr`](./git-wtr.md) - remove worktrees
- [`git:wts`](./git-wts.md) - switch to a worktree (path or subshell)
- `git:worktree` - combined list/add/remove/prune entry point (same flags as the dedicated subcommands above)

## Utility

- `version`: print the installed xling version (also available via `xling --version`).
