#!/bin/bash
# Full regression for My Smart Assistant. Needs: python3 + playwright (+ Pillow, python-docx optional), chromium.
# Usage: bash .github/dev-tools/run-all.sh            (motion off, the default for tests)
#        MSA_MOTION=full bash .github/dev-tools/run-all.sh   (animations on, what users get)
# The embedded-browser test (el1.js) needs Electron + xvfb; see the header of tests/el1.js.
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"; python3 -m http.server 8765 >/dev/null 2>&1 & SRV=$!
sleep 1
mkdir -p /tmp/bdimg && python3 - <<'PY'
from PIL import Image
for i in range(8): Image.new('RGB',(160+i*10,120+i*8),(30*i%255,90,200-20*i)).save('/tmp/bdimg/i%d.png'%i)
PY
pkill -f mock_supabase.py 2>/dev/null
cd "$ROOT/.github/dev-tools/tests"; : > /tmp/reg.log
for t in f1 f2 f3 f4_static f5 f6 f7 f8 f9 r_syncfast f10 f11 f12 f13 f14 f15 f16 f17 f18 f19 r_motion r_media r_net r_growth r_cell r_views r_sched r_notif r_biz2 r_files r_multi r_routine r_emoji r_sel2 r_delconfirm r_sites r_rc r_lrn r_note r_pin r_ctx r_backup r_changelog r_removed nlp_test ex1 ex2; do
  if [ "$t" = "nlp_test" ] || [ "$t" = "smart_test" ]; then r=$(timeout 60 node $t.js 2>&1 | grep -E "passed|FAIL" | head -4 | tr '\n' ' '); else r=$(timeout 280 python3 $t.py 2>&1 | grep -E "passed|FAIL|Traceback" | head -4 | tr '\n' ' '); fi; echo "$t: $r" | tee -a /tmp/reg.log
done
kill $SRV 2>/dev/null
echo "---- anything not 'N/N passed' is a problem:"; grep -v -E ": ([0-9]+)/\1 passed *$" /tmp/reg.log || echo none
