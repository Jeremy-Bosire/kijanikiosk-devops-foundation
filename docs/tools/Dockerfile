# Renders the documents in docs/ to PDF and the architecture diagram to PNG.
# Used by docs/tools/build-docs.sh. Not part of the running system.
FROM python:3.13-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends libpango-1.0-0 libpangoft2-1.0-0 libharfbuzz-subset0 librsvg2-bin fonts-dejavu-core fonts-liberation2 \
 && rm -rf /var/lib/apt/lists/* \
 && pip install --no-cache-dir weasyprint==66.0 markdown==3.9

ENV HOME=/tmp
WORKDIR /work/docs
