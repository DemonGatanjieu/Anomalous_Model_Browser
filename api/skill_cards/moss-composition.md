---
title: MOSS 构图：词写全，再加坐标框
title_en: "MOSS-Image: full words, then boxes"
about: 要管住人物的位置、大小、谁拿什么时看：先把词写全（带颜色），再加坐标框；3D 片场和草稿是试验中的辅助；画坏了怎么救。
about_en: placing people and things in MOSS-Image (full words with colours plus boxes first; 3D scenes and drafts as beta helpers; what a repaint can save)
models: moss
---
# MOSS 构图：词写全，再加坐标框

来源：AMB 用 MOSS 1.1 做的同种子对比，又让另一个 AI 复核过。每种做法 2 到 3 个种子，样本不多，当建议用；用户自己的词和要求优先。

## 先这样做
1. **词写全，带颜色。** 每个人、每样东西各写一行：在画面哪边、朝哪、哪只手拿什么、是什么颜色。墙、地面、天空也各写一句颜色。
2. **加坐标框。** 管位置、大小和画面里的字。

普通画面做到第 1 步就够，要摆准再加第 2 步。贴脸鱼眼、俯拍这类夸张镜头，框不太准。

## 坐标框怎么写
- 一行 JSON：`{"summary":{"canvas":"single","caption":"…"},"items":[{"label":"character","caption":"…","bbox":[上,左,下,右]}],"bbox_coord_space":"abs_centralized","bbox_format":"yxyx"}`。单位像素，画面正中为 0：上下减高的一半，左右减宽的一半。
- 总述里写清数量：Exactly 2 people, 1 cat。
- 写进画布上的提示词框时，花括号要写成 `\{` `\}`，竖线写成 `\|`：ComfyUI 页面会把不加斜杠的当成随机词吃掉。直接交接口的任务不用。

## 辅助工具（Beta，试验阶段）
3D 片场（异常片场 Anomalous Stage 的灰色人偶）和 SVG 草稿，不是必经的一步。怎么用看 `get_toolbox(skill="drafts")`。
- **主要拿来量坐标框**：放上画布时 AMB 自己量、自己写进提示词，不用你算（图也会一起接成参考）。灰模量得更准。
- **姿势用词实在说不清时**，才给 MOSS 当参考图。参考图的颜色会染进成图：词里没写颜色的东西会跟着变灰，道具直接画成它该有的颜色。手工接线：`TextEncodeMOSSImageEdit`，`ai-toolkit`，`image_strength` 1.0，不接 `vae`，只连正向，负向留空。
- **MOSS 别拿色块当底稿**（`VAEEncode` 打底）：位置是准，画面容易发平。

## 画坏了怎么救（样本不多）
- 小错，比如一截颜色不对、指尖串色：同一个模型局部重绘，`VAEEncode` 加羽化的 `SetLatentNoiseMask`，denoise 0.45。别处不会动。
- 多出来的实心东西，或者整张发平发呆：重绘救不活，直接回初稿，改词或换种子。

出图后放大数一遍手和道具：多一只手、多一只猫，缩略图里看不出来。
