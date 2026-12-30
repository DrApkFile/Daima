#!/bin/sh
# A three-step shell job made movable with daima-steps.sh:
#   1. make the work list,  2. fingerprint every item (the slow part, resumable item by item),
#   3. write a report. Run it with:  daima run -- sh run.sh
# Deterministic on purpose (no random numbers, sha256sum only), so a run that was cut off and moved
# ends with exactly the same report as one left alone.
set -eu
. ./daima-steps.sh

ITEMS="${PIPELINE_ITEMS:-300}"
ROUNDS="${PIPELINE_ROUNDS:-20}"
PAUSE="${PIPELINE_SLEEP:-0}"

make_list() { mkdir -p data; seq 1 "$ITEMS" | awk '{ printf "doc-%04d\n", $1 }' > data/items.txt; }

# The slow part: a chain of sha256 rounds per item, standing in for real per-item work.
fingerprint() {
  h="$1"; i=0
  while [ "$i" -lt "$ROUNDS" ]; do h=$(printf '%s' "$h" | sha256sum | cut -c 1-64); i=$((i + 1)); done
  [ "$PAUSE" = "0" ] || sleep "$PAUSE"
  echo "$h"
}

report() {
  mkdir -p results
  sort steps.done/fingerprint.out > results/fingerprints.tsv
  n=$(wc -l < results/fingerprints.tsv | tr -d ' ')
  all=$(cut -f 2 results/fingerprints.tsv | sha256sum | cut -c 1-64)
  printf 'items %s\nrounds %s\ndigest %s\n' "$n" "$ROUNDS" "$all" > results/report.txt
}

step make-list make_list
each fingerprint data/items.txt fingerprint
step report report
echo "[${DAIMA_WHERE:-local}] pipeline done: $(cat results/report.txt | tr '\n' ' ')"
