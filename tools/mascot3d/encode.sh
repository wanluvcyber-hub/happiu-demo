#!/usr/bin/env bash
# Encode one pose's Blender PNG frames (tools/mascot3d/out/anim/<pose>/f_0001.png ...)
# into web assets with transparency:
#   img/mascot/elephant-<pose>.webm       VP9 + alpha (Chrome/Firefox/Edge, smallest)
#   img/mascot/elephant-<pose>-anim.webp  animated WebP (Safari fallback, smaller size)
#   img/mascot/elephant-<pose>.webp       static first frame (poster / reduced motion)
# Usage: tools/mascot3d/encode.sh <pose> [size_px=480]
set -euo pipefail
cd "$(dirname "$0")/../.."
POSE="${1:?pose name}"
SIZE="${2:-480}"
IN="tools/mascot3d/out/anim/$POSE/f_%04d.png"
OUT="img/mascot"
mkdir -p "$OUT"

ffmpeg -y -v error -framerate 24 -i "$IN" \
  -vf "scale=${SIZE}:-1:flags=lanczos,format=yuva420p" \
  -c:v libvpx-vp9 -b:v 0 -crf 36 -pix_fmt yuva420p -auto-alt-ref 0 -row-mt 1 \
  "$OUT/elephant-$POSE.webm"

ffmpeg -y -v error -framerate 24 -i "$IN" \
  -vf "fps=16,scale=320:-1:flags=lanczos" \
  -c:v libwebp_anim -lossless 0 -quality 62 -compression_level 6 -loop 0 \
  "$OUT/elephant-$POSE-anim.webp"

ffmpeg -y -v error -i "tools/mascot3d/out/anim/$POSE/f_0001.png" \
  -vf "scale=${SIZE}:-1:flags=lanczos" -c:v libwebp -quality 85 \
  "$OUT/elephant-$POSE.webp"

ls -la "$OUT"/elephant-"$POSE"*
