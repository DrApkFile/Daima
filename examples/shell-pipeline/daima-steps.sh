# daima-steps.sh: make a shell job movable by Daima. Source it at the top of your script:
#
#   . ./daima-steps.sh
#   step  fetch    ./download.sh            # runs once; skipped when Daima resumes the job after it finished
#   each  work     items.txt  ./process.sh  # runs ./process.sh LINE for every line; resumes mid-list
#   step  report   ./summarise.sh
#
# Progress lives in steps.done/ inside the job folder, so Daima copies it to the Sprite with your files.
# Daima sets DAIMA_RESUME=1 when it restarts the job from a checkpoint; without it, old progress is cleared.
# Needs only POSIX sh, mv and sync.

DAIMA_STEPS_DIR="${DAIMA_STEPS_DIR:-steps.done}"
if [ "${DAIMA_RESUME:-0}" != "1" ]; then rm -rf "$DAIMA_STEPS_DIR"; fi
mkdir -p "$DAIMA_STEPS_DIR"

_daima_where() { echo "${DAIMA_WHERE:-local}"; }

# step NAME CMD [ARGS...]: run CMD unless step NAME already finished. Stops the script if CMD fails.
step() {
  _name="$1"; shift
  if [ -f "$DAIMA_STEPS_DIR/$_name" ]; then
    echo "[$(_daima_where)] step $_name: already done, skipping"
    return 0
  fi
  echo "[$(_daima_where)] step $_name: running"
  "$@" || { _rc=$?; echo "[$(_daima_where)] step $_name failed with code $_rc"; exit "$_rc"; }
  # The marker is written to a temp name and renamed, so it exists only if the step really finished.
  echo "done on $(_daima_where)" > "$DAIMA_STEPS_DIR/$_name.tmp"
  sync "$DAIMA_STEPS_DIR/$_name.tmp" 2>/dev/null || true
  mv "$DAIMA_STEPS_DIR/$_name.tmp" "$DAIMA_STEPS_DIR/$_name"
}

# each NAME LIST CMD [ARGS...]: run `CMD ARGS... ITEM` for every line ITEM of LIST that is not done yet.
# CMD's standard output for each item is kept in steps.done/NAME.out as "ITEM<tab>output" lines;
# that file is also the record of what is done, so an item is never counted twice.
each() {
  _name="$1"; _list="$2"; shift 2
  _out="$DAIMA_STEPS_DIR/$_name.out"
  if [ -f "$DAIMA_STEPS_DIR/$_name" ]; then
    echo "[$(_daima_where)] each $_name: already done, skipping"
    return 0
  fi
  touch "$_out"
  # A power cut can leave half a line at the end: drop it, and that item runs again.
  if [ -s "$_out" ] && [ -n "$(tail -c 1 "$_out")" ]; then sed -i '$ d' "$_out"; fi
  # What is done is read from the output itself, so the record and the results can never disagree.
  cut -f 1 "$_out" > "$DAIMA_STEPS_DIR/$_name.keys"
  _done=$(wc -l < "$_out" | tr -d ' ')
  echo "[$(_daima_where)] each $_name: $_done item(s) already done"
  while IFS= read -r _item || [ -n "$_item" ]; do
    if grep -q -F -x -e "$_item" "$DAIMA_STEPS_DIR/$_name.keys" 2>/dev/null; then continue; fi
    _res=$("$@" "$_item") || { _rc=$?; echo "[$(_daima_where)] each $_name failed on $_item with code $_rc"; exit "$_rc"; }
    printf '%s\t%s\n' "$_item" "$_res" >> "$_out"
  done < "$_list"
  sync "$_out" 2>/dev/null || true
  echo "done on $(_daima_where)" > "$DAIMA_STEPS_DIR/$_name.tmp"
  mv "$DAIMA_STEPS_DIR/$_name.tmp" "$DAIMA_STEPS_DIR/$_name"
}
