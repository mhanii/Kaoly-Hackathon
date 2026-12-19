#!/usr/bin/env bash
# One-command deploy of deploy/ to Dokploy as NEW project "kaoly-brevane". Never touches existing projects.
# Needs ~/.claude/dokploy.env (DOKPLOY_URL, DOKPLOY_API_KEY). Optional: REPO_URL (git URL Dokploy can clone), BRANCH, HOST.
# Redeploy: run again (reuses the project/app if they already exist).
set -euo pipefail
. "${DOKPLOY_ENV:-$HOME/.claude/dokploy.env}"
REPO_URL=${REPO_URL:-$(git -C "$(dirname "$0")" remote get-url origin)}
BRANCH=${BRANCH:-agent/deploy2}
HOST=${HOST:-brevane.95.111.248.108.sslip.io}
api(){ local m=$1 p=$2; shift 2; curl -fsS -m 20 -X "$m" "$DOKPLOY_URL/api/$p" -H "x-api-key: $DOKPLOY_API_KEY" -H 'content-type: application/json' "$@"; }
curl -s -m 8 -o /dev/null "$DOKPLOY_URL" || { echo "Panel unreachable at $DOKPLOY_URL"; exit 1; }

pid=$(api GET project.all | jq -r '.[]|select(.name=="kaoly-brevane")|.projectId' | head -1)
if [ -z "$pid" ]; then
  api POST project.create -d '{"name":"kaoly-brevane","description":"Kaoly hackathon skeleton"}' >/dev/null
  pid=$(api GET project.all | jq -r '.[]|select(.name=="kaoly-brevane")|.projectId' | head -1)
fi
eid=$(api GET project.one?projectId=$pid | jq -r '.environments[0].environmentId // empty')
aid=$(api GET project.one?projectId=$pid | jq -r '[.. | objects | select(.name=="brevane" and .applicationId)][0].applicationId // empty')
if [ -z "$aid" ]; then
  body=$(jq -n --arg p "$pid" --arg e "$eid" '{name:"brevane",appName:"brevane",projectId:$p} + (if $e!="" then {environmentId:$e} else {} end)')
  aid=$(api POST application.create -d "$body" | jq -r '.applicationId')
  api POST application.saveGitProvider -d "$(jq -n --arg a "$aid" --arg u "$REPO_URL" --arg b "$BRANCH" '{applicationId:$a,customGitUrl:$u,customGitBranch:$b,customGitBuildPath:"deploy",watchPaths:[],enableSubmodules:false}')" >/dev/null
  api POST application.saveBuildType -d "$(jq -n --arg a "$aid" '{applicationId:$a,buildType:"dockerfile",dockerfile:"Dockerfile",dockerContextPath:"",dockerBuildStage:""}')" >/dev/null
  api POST domain.create -d "$(jq -n --arg a "$aid" --arg h "$HOST" '{applicationId:$a,host:$h,port:80,https:true,certificateType:"letsencrypt",domainType:"application"}')" >/dev/null
fi
api POST application.deploy -d "{\"applicationId\":\"$aid\"}" >/dev/null
echo "Deploying; waiting for https://$HOST/healthz"
for i in $(seq 40); do curl -fsS -m 5 "https://$HOST/healthz" && { echo "OK https://$HOST"; exit 0; }; sleep 6; done
echo "Not up yet; check the Dokploy panel logs"; exit 1
