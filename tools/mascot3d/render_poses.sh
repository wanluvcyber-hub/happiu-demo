#!/usr/bin/env bash
# Preview stills for every pose -> out/poses/<pose>_NNN.png + contact sheet.
# Usage: tools/mascot3d/render_poses.sh [res=320] [samples=16] [poses...]
set -euo pipefail
D="$(cd "$(dirname "$0")" && pwd)"
RES="${1:-320}"; SAMPLES="${2:-16}"; shift 2 || true
POSES=("${@:-rest wave search celebrate confused think stop}")
for pose in ${POSES[@]}; do
  flatpak run --filesystem=home org.blender.Blender -b -P "$D/build_mascot.py" -- \
    --pose "$pose" --mode still --frames 1,19,37,55 --res "$RES" --samples "$SAMPLES" \
    --out "$D/out/poses/$pose" >/dev/null 2>&1 || { echo "FAILED $pose"; exit 1; }
  echo "rendered $pose"
done
