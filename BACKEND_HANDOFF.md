# 后端交接（留给 12 月 3 日后接棒的人）

前端走查时发现、但不该在前端硬改的后端痛点。每条写清：点什么会慢、现在怎么取数据、希望一次拿到什么。只写量过的。

## 1. 提示词页“我存的”：一条提示词一个请求

- 点什么：打开提示词页（或停在画布旁的提示词抽屉），以及之后每 30 秒、窗口切回来时的同步。
- 现在：`web/modules/prompt_material_source.js` 的 `loadPromptSourceCards` 先拿 `GET /anomalous/materials?category=prompts&limit=100&page=N`（列表里没有正文），再对每一条**依次**发 `GET /anomalous/material_full?include_workflow=0&filename=…` 取正向 / 反向文字。前端按 `filename|timestamp` 缓存，所以同一次打开里只取一回，但刷新页面后全部重来。
- 量到的（2026-12-01，CPU 实验环境，10 条存下的提示词）：打开到卡片画好约 160 毫秒，其中 10 个 `material_full` 各 2–4 毫秒、一个接一个。条数多时按条数线性变长（几百条就是几百个串行请求）。实验环境规模下不卡，所以没动。
- 希望：`materials?category=prompts` 直接在每条里带上 `positive` / `negative` 正文（或一个 `prompt_texts=1` 开关），一个请求拿全；正文较长时可只带前若干字，卡片上只显示开头几个词，点开或加入时再取全文。文件格式不用变。
