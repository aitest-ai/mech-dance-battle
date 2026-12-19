# 機甲街舞大賽（mech-dance-battle）

國小高年級的程式編舞平台。學生對著視訊鏡頭擺姿勢，機甲像照鏡子一樣學起來，存成舞步；再用 Scratch 的「舞蹈」積木把舞步排進音樂的拍子。按「試跳」，3D 機甲跟著音樂跳，系統算出節拍準度、舞步豐富度、編排結構、穩定完成四項分數。

從 [Scratch 機甲研究所](https://github.com/aitest-ai/scratch-mech-lab) 拆出來的獨立專案。

**完整規格、進度與接手說明：[`docs/SPEC.md`](docs/SPEC.md)**

## 本機開發

```bash
node tests/dance.test.mjs          # 單元測試
bash scripts/build-editor.sh       # 建置 Scratch 編輯器（第一次要做，很久）
bash scripts/fetch-vendor.sh       # 下載姿勢辨識的程式與模型
node scripts/dev.mjs 8630          # 開 http://127.0.0.1:8630/
```

部署在 Vercel，`main` 分支就是正式站。

## 授權與來源

- 內嵌的 Scratch 編輯器來自 [scratchfoundation/scratch-editor](https://github.com/scratchfoundation/scratch-editor)（AGPL-3.0），不修改上游原始碼，固定 commit 見 `scripts/build-editor.sh`。本專案也以 AGPL-3.0 公開。
- Scratch 名稱與標誌是 Scratch Foundation 的商標，本專案不使用、也不以此背書。
- 姿勢辨識使用 [MediaPipe](https://github.com/google-ai-edge/mediapipe)（Apache-2.0）。學生的影像只在自己的瀏覽器裡處理，不會上傳。
- 機甲為原創 Blender 模型，與 Scratch 機甲研究所共用。
