#!/usr/bin/env bash
# 把姿勢辨識（MediaPipe）的程式與模型放進自己的網站：public/vendor/mediapipe。
# 學校網路可能擋外部網址，所以不在學生的瀏覽器裡向外部下載。這個資料夾不進 git，每次建置時重新抓。
# 抓不到不會讓建置失敗：網頁找不到這些檔案時會改用外部網址。
set -uo pipefail
VER="0.10.14"
MODEL_URL="https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task"
HAND_URL="https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/public/vendor/mediapipe"
# 標題字型：WDXL 滑油字（SIL OFL 1.1），切成小塊，只會下載用到的字。抓不到就改用 Google Fonts。
FONT="$ROOT/public/vendor/font"
if [ ! -f "$FONT/title.css" ] || [ "${FORCE:-0}" = "1" ]; then
  FT="$(mktemp -d)"
  ( set -e; cd "$FT"; npm pack "@fontsource/wdxl-lubrifont-tc@5.3.2" --silent >/dev/null; tar -xzf ./*.tgz; rm -rf "$FONT"; mkdir -p "$FONT/files"; cp package/files/*-400-normal.woff2 "$FONT/files/"; cp package/LICENSE "$FONT/"; sed -E "s/, url\([^)]*\.woff\) format\('woff'\)//" package/400.css > "$FONT/title.css" ) && echo "font fetched: $(du -sh "$FONT" | cut -f1)" || { echo "font fetch failed; the page will use Google Fonts"; rm -rf "$FONT"; }
  rm -rf "$FT"
fi
if [ -f "$OUT/vision_bundle.mjs" ] && [ -f "$OUT/pose_landmarker_lite.task" ] && [ -f "$OUT/hand_landmarker.task" ] && [ "${FORCE:-0}" != "1" ]; then echo "mediapipe already fetched, skipping"; exit 0; fi
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
(
  set -e
  cd "$TMP"
  npm pack "@mediapipe/tasks-vision@$VER" --silent >/dev/null
  tar -xzf mediapipe-tasks-vision-*.tgz
  curl -fsSL --retry 3 -o pose_landmarker_lite.task "$MODEL_URL"
  curl -fsSL --retry 3 -o hand_landmarker.task "$HAND_URL"
  [ "$(wc -c < pose_landmarker_lite.task)" -gt 1000000 ] && [ "$(wc -c < hand_landmarker.task)" -gt 1000000 ]
  rm -rf "$OUT"; mkdir -p "$OUT/wasm"
  cp package/vision_bundle.mjs "$OUT/"
  cp package/wasm/vision_wasm_internal.js package/wasm/vision_wasm_internal.wasm package/wasm/vision_wasm_nosimd_internal.js package/wasm/vision_wasm_nosimd_internal.wasm "$OUT/wasm/"
  cp pose_landmarker_lite.task hand_landmarker.task "$OUT/"
) && echo "mediapipe fetched: $(du -sh "$OUT" | cut -f1)" || { echo "mediapipe fetch failed; the page will fall back to the CDN"; rm -rf "$OUT"; }
exit 0
