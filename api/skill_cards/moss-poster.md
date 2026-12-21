---
title: MOSS 氛围与精确文字海报
title_en: "MOSS-Image: mood and posters with exact text"
about: 写 MOSS-Image 时怎么控光，海报上的文字怎么排得准。
about_en: writing for MOSS-Image (light by amounts, posters with text in boxes)
models: moss
---
# MOSS 氛围与精确文字海报

来源：AMB 用 MOSS 1.1 出的同种子对比和一张四处文字的海报。写法思路参考 prompt-craft（Luxvanyu，MIT）。样本不多，当建议用；用户自己的词和要求优先。

## 通用
- 不写画质词，不写画师串，负向留空。只写画面里有什么。
- 普通画面用一整段英文描述，人物动作写一个，别写五个。
- 用数量控光，像调曝光：
  - 暗、中、亮各占多少：over one third … in shadow, about half … mid tones, under one tenth … glow。
  - 光比：均衡 key to fill five to one；低暗调 eight to one。
  - 光只落在三个具体的地方，再写往哪边暗下去。
- 最亮的地方留给天光、窗、灯。别把它给不发光的小道具，会像自带灯泡；写 a tiny glint, not glowing。

## 要清楚的文字、多格，或东西必须严格错开时：用方框
1. 整个提示词是一行 JSON：
   {"summary":{"canvas":"single","caption":"整体画面和光"},"items":[…],"bbox_coord_space":"abs_centralized","bbox_format":"yxyx"}
2. items 每项一个框：
   {"label":"character 或 object","caption":"…","bbox":[…]}
   {"label":"text","text":"BLUE HOUR","caption":"字体、颜色、位置","bbox":[…]}
3. bbox 是 [上, 左, 下, 右]，单位像素，以画面正中为 0。由左上角坐标换算：上下减高的一半，左右减宽的一半。例：1088×1632 的画面，左上角坐标 左72 上118 右760 下290，写成 [-698,-472,-526,216]。
4. 每处文字单独一个框，写它真正的字，框之间留空。
5. 人物中心避开画面正中（宽度的 0.42 到 0.58），标题放在另一侧的干净天空或墙面上。
6. 宽和高都用 16 的倍数，在画布的尺寸节点里设好，并告诉用户是多大：提示词里不带尺寸。

## 接 3D 导演
layout.json 里的框是 0 到 1 的比例，顺序 [左, 上, 右, 下]。先乘画面宽高得到像素，再按第 3 条换算。人物用 visible_bbox，不用另接 ControlNet。
- 要控人物姿势时，优先用 MOSS 骨架控制 LoRA（喂含手指的 `pose_hands.png`，正负都过 `TextEncodeMOSSImageEdit` `ai-toolkit` + VAE），衣服自然、约 4 分钟出图；出图后放大数重叠手的手指。
- 别把简模 3D 深度图喂给 MOSS 深度 LoRA：开头几步就把瘦管子焊死了（降力度或提前松手也一样）。深度 LoRA 只适合真实照片或穿好宽松衣服的精模深度图。
