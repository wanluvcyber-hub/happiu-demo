#!/usr/bin/env bash
# Render every pose loop (72 frames) then encode web assets into img/mascot/.
# Usage: tools/mascot3d/render_all.sh [res=480] [samples=32] [poses...]
set -euo pipefail
D="$(cd "$(dirname "$0")" && pwd)"
RES="${1:-480}"; SAMPLES="${2:-32}"; shift 2 || true
POSES=${@:-rest wave search celebrate confused think stop}
for pose in $POSES; do
  # frames already on disk are skipped (resume); delete out/anim/<pose> to force a re-render
  t0=$(date +%s)
  flatpak run --filesystem=home org.blender.Blender -b -P "$D/build_mascot.py" -- \
    --pose "$pose" --mode anim --res "$RES" --samples "$SAMPLES" --out "$D/out/anim/$pose" \
    > "$D/out/anim-$pose.log" 2>&1 || { echo "FAILED $pose (see out/anim-$pose.log)"; exit 1; }
  "$D/encode.sh" "$pose" "$RES"
  echo "done $pose in $(( $(date +%s) - t0 ))s"
done
