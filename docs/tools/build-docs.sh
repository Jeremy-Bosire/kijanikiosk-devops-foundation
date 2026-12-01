#!/usr/bin/env bash
# Regenerates the rendered documents from their sources:
#
#   docs/tools/architecture.py  -> docs/architecture.svg, docs/architecture.png
#   docs/project-scope.md       -> docs/project-scope.pdf   (must stay one page)
#   docs/slides/slides.html     -> docs/slides/kijanikiosk-capstone-slides.pdf
#   docs/reflection.md          -> docs/reflection.pdf
#
# Runs in a container, so nothing has to be installed on the host.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
IMAGE="kijanikiosk/docs-tools:local"

docker build -q -t "$IMAGE" "$ROOT/docs/tools" >/dev/null
docker run --rm --user "$(id -u):$(id -g)" -v "$ROOT:/work" -w /work/docs "$IMAGE" sh -ec '
  python3 tools/architecture.py architecture.svg
  rsvg-convert -w 2080 architecture.svg -o architecture.png
  echo "architecture.png: rendered"
  python3 tools/render.py project-scope.md project-scope.pdf --compact
  python3 tools/render.py slides/slides.html slides/kijanikiosk-capstone-slides.pdf
  python3 tools/render.py reflection.md reflection.pdf
'
