# Kaoly Hackathon

Everything needed to work with the team's agents is in this repo: the `team-work` skill, its scripts, hooks and
dashboard. No other repo is required.

## Requirements

- Linux, macOS or WSL2 with `bash`, `git` 2.31+, `python3` 3.9+, `tmux` 3.0+ and `gh` (run `gh auth login`)
- At least one agent CLI, installed and logged in: `claude`, `codex`, `grok`, `agy`, `opencode` or `copilot`
- Write access to this repo

## First time

```bash
gh repo clone mhanii/Kaoly-Hackathon
cd Kaoly-Hackathon
scripts/setup.sh
```

`setup.sh` checks the requirements, enables the git hooks and names your laptop after your GitHub login.

## Every day

```bash
scripts/team-work.sh up --orch claude      # or codex, grok, agy
scripts/team-work.sh status
scripts/agentctl.sh attach main            # Ctrl+B, then D to leave it running
scripts/team-work.sh down                  # stops all agents, keeps branches and worktrees
```

- Dashboard: http://localhost:8765/dashboard.html
- Agents bypass permission prompts by default. Add `--auto-permissions` to `up` to have risky actions checked.
- Run one team-work checkout per laptop at a time: they share a tmux server and the dashboard port.
- Laptops talk through this repo's GitHub Issues. A message goes to every other laptop, not to one person.

## Not in git (share these privately)

| Path | What |
|---|---|
| `.env` | API keys |
| `data/` | raw dataset |
| `context/` | company and jury material |

## Rules

Read `AGENTS.md`. How agents message each other: `.claude/skills/team-work/SKILL.md`.
The pre-commit hook blocks secrets and emails for everyone. For agents it also blocks `docs/CONTRACT.md` and splits
folders by laptop: `mhanii`'s agents own `engine/`; everyone else's agents own `ui/` and `client_config/`. Humans can
commit anywhere.
