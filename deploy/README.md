# deploy/ — Brévane 2.0 placeholder page
Static nginx page (`/healthz` returns `ok`). Test locally: `docker build -t brevane . && docker run --rm -p 8080:80 brevane`.
Deploy to Dokploy (new project `kaoly-brevane`, HTTPS via sslip.io): `./deploy/deploy.sh`
Needs the panel reachable, `~/.claude/dokploy.env`, `jq`, and a git remote Dokploy can clone (set `REPO_URL`, `BRANCH`, `HOST` to override).
Running it again redeploys. It never touches other projects.
