#!/bin/bash
# Narrates script.json with the stock Chatterbox voice; re-takes lines that Whisper flags, with a new seed each round.
M=/d/tree-host/promo/stress-test/make; cd $M; export PYTHONIOENCODING=utf-8
log() { echo "[$(date +%H:%M)] $*" >> $M/narrate-status.log; }
for seed in 11 23 37 51 67 79; do
  (cd /d/TreeHost-Voice && SEED=$seed venv/Scripts/python narrate.py $M/script.json $M/vo >> $M/narrate.log 2>&1)
  python trim_tails.py >> $M/check.log 2>&1
  echo "== seed $seed" >> $M/check.log
  python check_vo.py >> $M/check.log 2>&1 && { log "narration all good (seed $seed)"; exit 0; }
  log "retrying flagged lines (seed $seed done)"
done
log "some lines still flagged after all seeds"
