#!/usr/bin/env bash
# Generates local secrets into ~/.kijanikiosk-ci (outside the repo, mode 600).
# Existing files are kept, so re-running is safe.
set -euo pipefail

dir="${HOME}/.kijanikiosk-ci"
mkdir -p "$dir"
chmod 700 "$dir"

for name in jenkins_admin_password; do
  if [[ ! -s "$dir/$name" ]]; then
    # Alphanumeric only: no characters that need escaping in YAML, shell or URLs.
    # (`|| true`: head closing the pipe early makes tr exit with SIGPIPE under pipefail)
    pw="$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 24 || true)"
    printf '%s' "$pw" >"$dir/$name"
    echo "created $dir/$name"
  else
    echo "kept    $dir/$name"
  fi
  chmod 600 "$dir/$name"
done

# Receipt store credentials, delivered to kk-payments as a Kubernetes Secret by
# Ansible. The local S3 emulator accepts exactly one key pair, S3RVER / S3RVER,
# which is a public constant of the tool and not a secret. It is still handled
# as a secret file so that pointing an environment at real AWS means replacing
# these two files, with no change to the playbook or the manifests.
for name in receipts_s3_access_key_id receipts_s3_secret_access_key; do
  if [[ ! -s "$dir/$name" ]]; then
    printf '%s' "S3RVER" >"$dir/$name"
    echo "created $dir/$name (local emulator default)"
  else
    echo "kept    $dir/$name"
  fi
  chmod 600 "$dir/$name"
done
