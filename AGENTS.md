# Rules for every agent

Kaoly Hackathon, Saturday 19 December 2026, 9:00-21:00. Several people, one laptop each, identified by
GitHub login. Setup for a new teammate: `README.md`.

- **Spec first.** No code until `docs/SPEC.md` and `docs/CONTRACT.md` are frozen.
  Read both before any task. Company and jury material goes in `context/` (ignored by git:
  it may be missing on your laptop, so ask your human instead of guessing).
- **The contract is read-only.** To change it, post a `blocker`; a human edits it after agreeing.

- **Git.** One branch and worktree per worker (`agent/<alias>`). Humans merge to `main`.
- **Talking.** Your own subagents: native tools only. Other apps on this laptop: `scripts/agentctl.sh`.
  The other laptop: `scripts/gh_bus.sh`. Details: `.claude/skills/team-work/SKILL.md`.
- **Launching other models/apps** ("run an agent on codex/grok/another model", blind or parallel agents):
  invoke the `team-work` skill FIRST and use `scripts/agentctl.sh spawn --tool <claude|codex|grok|agy|...> --model M`.
  The built-in Agent tool only offers Claude models. Models here: codex = `gpt-6.3-astra`, grok = `gemini-4-neon`
  ("neon"), claude = `opus`/`sonnet`. Check `scripts/agentctl.sh usage` first.
  **Before the first spawn, be `main`:** run `scripts/agentctl.sh list` and `scripts/team-work.sh status`. If `main` is
  missing/DEAD or the router is stopped, run `scripts/team-work.sh up --orch-external=claude --detach` yourself (no need
  to ask). Without it worker reports, timers and the other laptop's mail go nowhere. Mail hooks bind at session start,
  so after registering mid-session tell the human to open a fresh session, and use `scripts/agentctl.sh inbox` meanwhile.
  Full how-to and alternatives: the "Be `main` before you spawn" section of the `team-work` skill.
- **`tmux`** in your shell is your own private server (isolated via `TMUX_TMPDIR`): use it as you like;
  even `tmux kill-server` cannot reach the team or your own session. Give nested sub-agents their own
  `TMUX_TMPDIR` if they run destructive `tmux` tests. Other agents are only reached with `scripts/agentctl.sh`.
- **No secrets or personal data** in code, commits, history, issues or messages. Keys go in `.env`,
  the raw dataset in `data/` (both ignored by git). Final audit at 18:30.

## What the jury looks for

- Fleuret AI: no secrets, no personal data leaks, validated endpoints.
- Leadbay: ROI in numbers, taken from the real dataset.
- Murmell and the CEO: a truly AI-native product, careful UI, smooth demo.
- CEO of Kaoly
- Some security guys, mainly CEO

-- UX IS VERY VERY IMPORTANT.
