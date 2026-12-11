#!/bin/sh
# Writes the 128 px WebP derivatives of the pinned characters' portraits to
# public/faces/<id>.webp (used for avatars of a few dozen px; the full portrait
# stays where the room shows it large). Needs cwebp. Run after `npm run
# characters`, then commit public/faces/. The pinned export is not edited.
set -eu
app=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$app/public/faces"
for f in "$app"/public/cast/characters/*/face.jpg; do
  id=$(basename "$(dirname "$f")")
  cwebp -quiet -q 82 -resize 128 128 "$f" -o "$app/public/faces/$id.webp"
done
ls -l "$app/public/faces"
