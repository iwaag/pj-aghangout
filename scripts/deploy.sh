#!/bin/sh
# Builds aghangout from a committed revision and installs it where the agdev
# origin serves it (/hangout/), without touching agdevworld.
#
#   scripts/deploy.sh [<commit>]     build that commit (default HEAD), install, make it current
#   scripts/deploy.sh status         the current release and the ones kept
#   scripts/deploy.sh activate <commit>   make an installed release current again (rollback)
#
# Where it installs: AGDEV_DEPLOY_DIR (the agdev role contract for conversation-page and
# dialogue-renderer: `wfe summon apply` sets it to <area>/hangout), else AGHANGOUT_DEPLOY_DIR,
# else deploy.env (AGHANGOUT_DEPLOY_DIR=…)
# in the workspace folder beside this checkout (<workspace>/source; a run's
# envelope receives a copy: project.yaml workspace.run-files), in
# $AGDEV_WORKSPACE, or in the workspace AGHANGOUT_WORKSPACE names. Layout:
#   <dir>/releases/<commit>/   the built bundle (dist/) and RELEASE.json
#   <dir>/current -> releases/<commit>
#   <dir>/renderer/<commit>/   the character dialogue renderer (renderer/, with the release's
#                              app/cast.json and app/public/cast/characters.json); not served
#   <dir>/renderer-current -> renderer/<commit>   (WFE's conversations.json "dialogue".renderer
#                              names <dir>/renderer-current/renderer/render.ts)
# The web server mounts <dir> read-only and serves current/; switching the
# links is the whole activation, so a page reload shows it.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
env_file=""
for d in "$(dirname "$here")" "${AGDEV_WORKSPACE:-}" "${AGHANGOUT_WORKSPACE:-}"; do [ -n "$d" ] && [ -f "$d/deploy.env" ] && { env_file="$d/deploy.env"; break; }; done
[ -n "$env_file" ] && . "$env_file"
DIR=${AGDEV_DEPLOY_DIR:-${AGHANGOUT_DEPLOY_DIR:?set AGDEV_DEPLOY_DIR or AGHANGOUT_DEPLOY_DIR, or write it in deploy.env beside the checkout}}
mkdir -p "$DIR/releases"

case "${1:-}" in
  status)
    echo "current: $(readlink "$DIR/current" 2>/dev/null || echo none)"
    echo "renderer-current: $(readlink "$DIR/renderer-current" 2>/dev/null || echo none)"
    ls -1t "$DIR/releases"
    exit 0 ;;
  activate)
    c=${2:?activate <commit>}
    [ -f "$DIR/releases/$c/index.html" ] || { echo "no installed release $c" >&2; exit 1; }
    ln -sfn "releases/$c" "$DIR/current.new" && mv -fh "$DIR/current.new" "$DIR/current" 2>/dev/null || mv -fT "$DIR/current.new" "$DIR/current"
    echo "current: releases/$c"
    if [ -f "$DIR/renderer/$c/renderer/render.ts" ]; then
      ln -sfn "renderer/$c" "$DIR/renderer-current.new" && { mv -fh "$DIR/renderer-current.new" "$DIR/renderer-current" 2>/dev/null || mv -fT "$DIR/renderer-current.new" "$DIR/renderer-current"; }
      echo "renderer-current: renderer/$c"
    else echo "renderer-current: unchanged (release $c has no renderer)"; fi
    exit 0 ;;
esac

rev=$(git -C "$here" rev-parse "${1:-HEAD}")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git -C "$here" archive "$rev" app renderer | tar -x -C "$work"
cd "$work/app"
npm ci --silent --no-audit --no-fund
npm run check
out="$DIR/releases/$rev"
rm -rf "$out.partial"
cp -R dist "$out.partial"
printf '{"commit":"%s","built":"%s"}\n' "$rev" "$(date -u +%FT%TZ)" > "$out.partial/RELEASE.json"
rm -rf "$out"
mv "$out.partial" "$out"
# The renderer, with the cast and character export it was built with.
r="$DIR/renderer/$rev"
rm -rf "$r.partial" && mkdir -p "$r.partial/app/public/cast" "$DIR/renderer"
cp -R "$work/renderer" "$r.partial/renderer"
cp "$work/app/cast.json" "$r.partial/app/cast.json"
cp "$work/app/public/cast/characters.json" "$r.partial/app/public/cast/characters.json"
node "$r.partial/renderer/render.ts" describe > "$r.partial/DESCRIBE.json"
rm -rf "$r" && mv "$r.partial" "$r"
ln -sfn "releases/$rev" "$DIR/current.new" && { mv -fh "$DIR/current.new" "$DIR/current" 2>/dev/null || mv -fT "$DIR/current.new" "$DIR/current"; }
echo "current: releases/$rev"
ln -sfn "renderer/$rev" "$DIR/renderer-current.new" && { mv -fh "$DIR/renderer-current.new" "$DIR/renderer-current" 2>/dev/null || mv -fT "$DIR/renderer-current.new" "$DIR/renderer-current"; }
echo "renderer-current: renderer/$rev ($(cat "$r/DESCRIBE.json" | sed -E 's/.*"renderer":"([^"]*)".*"model":"([^"]*)".*/\1, \2/'))"
