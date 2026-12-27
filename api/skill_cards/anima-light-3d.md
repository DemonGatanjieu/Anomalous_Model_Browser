---
title: Anima 补光润色与 3D 联动
title_en: "Anima: a line of light, and 3D scenes"
about: 写 Anima 提示词时怎么补一句光影、避开会画坏的说法，怎么用草稿定构图，和 3D 场景怎么配合。
about_en: writing a prompt for Anima (a closing line of light, words to avoid, a draft as base, left/right with a 3D scene)
models: anima
---
# Anima 补光润色与 3D 联动

来源：AMB 用 Kirazuri v4（Anima 2B）+ VACE 深度 + LLLite 骨架做的同种子对比，傍晚单人、白天单人、阴天双人三个场景。写法思路参考 prompt-craft（Luxvanyu，MIT）。样本不多，当建议用；用户自己的词和要求优先。

## 怎么写
1. 底子不动：画质词、标签、完整的场景句子都留着。只剩标签会明显变差。
2. 结尾补一句光影，按四格填：
   - 没做完的动作，加上眼睛看着哪里；
   - 唯一的主光从哪来，照到哪几处，哪里暗下去；
   - 画面另一侧具体有什么（街道、房子、树、窗）；
   - 一点材质或微风，克制一些。
3. 例子：She has paused halfway through turning the page, her eyes on the empty seat at the left; the only warm light is the amber window behind her, a thin edge along her hair and shoulder, while on the left the wet street runs back into cold blue dusk past dark housefronts, one distant lamp faint on the paving stones.

## 别这么写
- `negative space`，或“这边留空”：会涂成一整块颜色。写那里有什么。
- `head turned away`：脸会转没。写侧脸，再写她在看什么。
- `camera` 这个词（camera left 等）：可能画出相机。写 on the left / right of the picture。
- “耀眼的针尖高光”：会画成漫画星星。写 a soft glint。
- “不要某某”“没有某某”：没用，还可能把它画出来。写想要的样子。

## 配合 3D 场景（深度图 + 骨架，Beta）
- 左右一律按画面说，不按人物自己的左右手说。
- 双人时四只手逐只写清：在画面哪边，拿什么，什么颜色。每件衣服和道具都写明是谁的。
- 两人长相差别大：先只靠写词，不开遮罩，快一倍，光影也统一。
- 三人以上、撞脸、同款衣服或抱在一起真的串色时，才给每人一张遮罩；这时全局提示词必须接背景遮罩，不然人会被擦掉或画小。
- 杯子、手机这类小东西，靠写词就够；剑、花束这类有大轮廓的，放进深度图更准。

## 用草稿定构图（谁拿什么、朝哪边、有几个；Beta）
在 MiaoMiao Harem Anima 1.5 上试过两个题目，各 3 个种子。
- 彩色草稿接 `VAEEncode` 打底，denoise 0.60。双人递灯里“谁拿着灯笼”，只写词 3 张全错，打底 3 张全对。0.75 开始出错，0.85 基本不听草稿。
- 画草稿和放上画布看 `get_toolbox(skill="drafts")`，denoise 会一起设好。
- 草稿不用精美，SVG 就能画：比例、位置、主光对了就行。人要画大，光要给足，这两样会照搬进成图。
- 提示词照样写全。小动作（手搭在猫上）容易丢，出图后看一眼。
- 线稿 LLLite 在这里没跟住，别指望它定构图。
