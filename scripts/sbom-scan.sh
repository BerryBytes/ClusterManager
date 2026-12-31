#!/usr/bin/env bash
# Builds a CycloneDX SBOM for every service in this monorepo and scans it with Trivy
# for HIGH and CRITICAL vulnerabilities.
# Usage: scripts/sbom-scan.sh <new-or-empty-output-dir>
#
# A service is any directory with a tracked package-lock.json, go.mod or requirements.txt,
# so new services are picked up automatically.
set -uo pipefail

out=${1:?Usage: scripts/sbom-scan.sh <new-or-empty-output-dir>}
# The Python requirements need at least 3.10
python_version=${PYTHON_VERSION:-3.12}

mkdir -p "$out" || exit 1
if [ -n "$(ls -A "$out")" ]; then
  echo "::error::$out is not empty; old reports could be mistaken for new ones"
  exit 1
fi
out=$(cd "$out" && pwd) || exit 1
cd "$(dirname "$0")/.." || exit 1
work=$(mktemp -d) || exit 1
trap 'rm -rf "${work:?}"' EXIT

scan_service() {
  local dir=$1 name=$2 stage="$work/$2" file
  mkdir -p "$stage" || return 1

  for file in package-lock.json go.mod go.sum; do
    if [ -f "$dir/$file" ]; then cp "$dir/$file" "$stage/" || return 1; fi
  done

  # Trivy only reads exact "==" pins, so resolve ranges and indirect packages first
  if [ -f "$dir/requirements.txt" ]; then
    uv pip compile --quiet --no-header --python-version "$python_version" \
      "$dir/requirements.txt" --output-file "$stage/requirements.txt" >/dev/null || return 1
  fi

  trivy fs --quiet --format cyclonedx --output "$out/$name.cdx.json" "$stage" || return 1
  trivy sbom --quiet --severity HIGH,CRITICAL --format json \
    --output "$work/$name.report.json" "$out/$name.cdx.json" || return 1
  mv "$work/$name.report.json" "$out/$name.report.json"
}

mapfile -t dirs < <(
  git ls-files -- package-lock.json go.mod requirements.txt \
    '*/package-lock.json' '*/go.mod' '*/requirements.txt' | xargs -r -n1 dirname | sort -u
)
if [ ${#dirs[@]} -eq 0 ]; then
  echo "::error::No services with dependency files were found"
  exit 1
fi

status=0
for dir in "${dirs[@]}"; do
  name=${dir//\//-}
  [ "$dir" = . ] && name=root
  if scan_service "$dir" "$name"; then
    echo "Scanned $dir"
  else
    echo "::error::Could not scan $dir"
    echo "$name" >>"$out/failed.txt"
    status=1
  fi
done
exit $status
