# 自己的卡片和资料包 / Your own cards and packs

**在哪里**：AI 工作台 → **AI 能力与经验** → **写词与经验**。

都是可选的，不装也能正常画图。想试试，点 **推荐添加** 里的 AMB 实测卡，再点 **放进来** 就行，不用自己写。想先知道里面写了什么，点开 **看原文**，AI 读到的就是那些字。

## 自己写一张卡（进阶）

1. 点最下面的 **自己写一张（进阶）** → **打开卡片文件夹**（就是 ComfyUI 的 `user/anomalous/skill_packs`）。
2. 新建一个文本文件，存成 `.md`，比如 `夜景打光.md`，写上你想让 AI 记住的经验。
3. 回到这一页，它就在 **已启用** 里，自带一个开关。

什么格式都不用管也能用：文件名当标题，第一行当说明。想写得更清楚，在最上面加几行：

```
---
title: 夜景打光
about: 画夜景时怎么安排灯
models: anima
---
暖灯只放一盏，在画面右边……
```

- `about` 是 AI 开工时看到的一句话，写清楚“什么时候该看这张卡”。
- `models` 可以不写。写了 `anima` 或 `moss`，画布上是别的模型时，AI 就拿不到这张卡。
- 一张卡别太长：一页大约 1200 个汉字，超出的 AI 要再翻一页。

不想要了，点 **移除**（进回收站），或者直接删掉文件。

## 改一张卡

觉得哪句写得不对，不用去翻文件：选中那张卡，点 **改一改**，改完点 **保存**，AI 下次看它就是新的。在和 AI 的对话里点“看过的卡”的名字，打开的窗口里也有这个按钮。

- AMB 自带的卡，改过以后写着 **你改过**。点 **恢复原样** 就变回 AMB 原来的，你改的那版进回收站。
- AMB 更新了某张卡，只会写 **有新版**，点 **换成新版** 才换。你改过的卡不会被盖掉。
- 能改的只有单张卡。资料包是别人写的，AMB 默认护栏是自带的，这两种只能开关。
- 这里只改正文。标题、说明、给哪个模型用，要到卡片文件夹里改文件最上面那几行。

## 资料包

一整个文件夹的文章。装好以后自己拆成一张张卡片，分好类；原文不改，也不多存一份。

- **AI 怎么用**：它说一句想画什么、哪里画坏了，就拿到最合适的几张，挑一两张读。只给 MOSS 写的卡，在别的模型上不会给它。
- **你也能翻**：点 **翻开看**。左边挑一类，或者搜一句“手画坏了”“水面倒影”。卡片上的大字写着什么时候看它。
- **自己试**：带底色的英文句子点一下就复制，贴进你的提示词里改。
- **让 AI 试**：点 **让 AI 试这张**，写一句想画什么，AI 先读这张卡再动手。
- 卡片里只有文字，没有附图。写着“写给 MOSS-Image”的，换别的模型不一定管用。

推荐的资料包，分类和「什么时候看」是 AMB 写的。你自己放的资料包也会拆成卡片，按文章分类。

装和卸：

- **推荐添加** 里标着 **完整资料包** 的就是。点 **补齐完整版**，确认后才会下载；只留下文字和协议，程序一个都不保留。
- 自己下载的压缩包，解压后整个文件夹放进卡片文件夹也行。
- **更新** 要你点了才去查。你改过或加过东西时，旧的那份进回收站。
- **彻底移除**：没动过的下载包直接删干净；你改过的、自己放的进回收站。开关记录一起清掉。

## 要知道的

- 卡片和资料包是给 AI 的参考，你在任务里说的话优先。
- 隐私任务不读它们。
- 沙盒里能看、能开关，不能下载、更新、移除，也不能改。
- AMB 不替别人的资料打包票；作者和协议写在每个包下面。

---

**English**: AI Workbench → **AI ways & notes** → **Prompt notes**. Everything here is optional. The quick way in is a card under **Recommended**: press **Add** (**Read it** shows its whole text first). To write one yourself, choose **Write your own (advanced)** at the bottom, press **Open the card folder** (`user/anomalous/skill_packs`) and put a `.md` text file in it: it is a card with its own switch; delete the file and it is gone. **Edit** changes the text of a card you have, here or from a card's name in a conversation with the AI; the lines at the top are changed in the file. One of AMB's cards you changed says **Edited**: **Restore** brings AMB's text back and sends yours to the Recycle Bin. A newer text by AMB is only offered (**Take the new one**) and never replaces yours. Packs and AMB's defaults can only be switched on or off. The optional lines between `---` at the top are `title`, `title_en`, `about`, `about_en` (when the AI should read it) and `models` (`anima`, `moss`: refused on a canvas of another model). A folder of `.md` files is a pack. It is cut into cards by itself, the text unchanged: the AI says what it wants to draw or what went wrong and gets the few that fit, without those written for another model. Press **Look through it** to browse them by group or search them yourself; press a tinted English sentence to copy it, or **Let the AI try it** and say what to draw. For a recommended pack the groups and the line on when to read a card are AMB's; a pack of your own is grouped by its files. Recommended packs are downloaded only after you confirm, from GitHub, text and licence only. An untouched pack is deleted when you remove it; one you changed, or put there yourself, goes to the Recycle Bin. Private tasks never read any of them.
