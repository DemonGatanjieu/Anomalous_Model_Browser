---
title: MOSS 构图技巧：坐标框、3D 和草稿
title_en: "MOSS-Image: composing with boxes, 3D and drafts"
about: 要管住人物的位置、姿势、大小、谁拿什么时看：几种技巧各管什么，怎么接，怎么叠加。
about_en: placing people and things in MOSS-Image (boxes, grey 3D reference, drawn props, a draft as base)
models: moss
---
# MOSS 构图技巧：坐标框、3D 和草稿

来源：AMB 用 MOSS 1.1 同一种画风做的对比，两个题目，每种做法 2 到 3 个种子。样本不多，当建议用；用户自己的词和要求优先。

## 各管什么（不分高下，可单用可叠加）
- **写全位置**：谁在哪边、朝哪、哪只手拿什么。普通画面这样就够。只写一句短话，下面几种也救不回数量和朝向。
- **坐标框**：管位置、大小、画面里的字。贴脸鱼眼、俯拍这类夸张镜头不太准。
- **灰色 3D 参考图**：管姿势和谁在哪，管不住大小。
- **道具画进参考图**：管道具的样子和颜色，SVG 画的就行。
- **彩色草稿打底**：连大小和明暗一起照搬；草稿里人小、光暗，成图也一样。

## 参考图
- 接进 `TextEncodeMOSSImageEdit`：`ai-toolkit`、`image_strength` 1.0、不接 `vae`，只连正向，负向留空。接到负向容易多出身体；2.0 会把灰人偶画进图里。
- 人物留灰（异常片场 Anomalous Stage 的 `shaded.png`），天空用浅色。没有 3D，平涂草稿也行。
- 参考图的颜色会染进成图。肤色、发色、眼睛、每件衣服都写进词；漏写肤色，人会变深。
- 道具直接画成想要的颜色。大件画成灰的，词里写了红也压不住；要么上真颜色，要么别画。

## 让 AMB 代劳
`get_toolbox(skill="drafts")` 教怎么画 SVG 草稿、叠在 3D 场景上、放上画布。每个部件的坐标框 AMB 自己量、自己写进提示词，不用你算。下面的写法留给手工接线时用。

## 坐标框
- 一行 JSON：`{"summary":{"canvas":"single","caption":"…"},"items":[{"label":"character","caption":"…","bbox":[上,左,下,右]}],"bbox_coord_space":"abs_centralized","bbox_format":"yxyx"}`。单位像素，画面正中为 0：上下减高的一半，左右减宽的一半。
- 异常片场的 `moss.json` 已有人、脸、手、脚的框。按这幅画改写每个框的词，再给每件道具加框，放在最后那个全画面框前面。
- 写进画布上的提示词框时，花括号要写成 `\{` `\}`，竖线写成 `\|`：ComfyUI 页面会把不加斜杠的当成随机词吃掉。直接交接口的任务不用。
- 框和参考图要对得上。总述里写清数量：Exactly 2 people, 1 cat。

## 打底
`VAEEncode` 接采样器，denoise 0.75 左右。更低像贴纸，0.92 开始跑偏。

## 一起用
参考图放灰色 3D 人物加真颜色道具，提示词用坐标框。双人递灯的 3 张里人物、道具都对，大小也接近框。代价是词很长。

## 还不够准：控制 LoRA
正负都过 `TextEncodeMOSSImageEdit` 加 VAE。真实照片或穿好衣服的精细 3D 用深度（`moss_image_sft_depth_control_lora`）；光秃秃的简模会被焊成瘦管子，改用骨架（`moss_image_sft_pose_control_lora` 加含手指的 `pose_hands.png`）。

出图后放大数一遍手和道具：多一只手、多一只猫，缩略图里看不出来。
