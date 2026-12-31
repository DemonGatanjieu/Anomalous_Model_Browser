# 📈 Anomalous Model Browser Changelog

## Unreleased

- **拉线拉到一半，按 Tab 就接上**：从一个口拉出线，左键别松，拉到空地方按 Tab。手上那根线收走，该接的节点就半透明地画在鼠标那里，松手也不会消失；再按 Tab 才放上，线接好，VAE 这类别的线也顺手接上。只说你拉的这一个口：从输出口拉，出来的是接在后面的，已经接着别处也行，另开一条分支；从输入口拉，出来的是给它供线的。你存的搭配能接在这里的，排在前面。↑↓ 换一个，Esc 不要，Ctrl+Z 一步撤销。没有可推荐的，线还在你手上，接着拉或者松手用 ComfyUI 自己的搜索都行。没按 Tab 就松手，跟以前一模一样。
- **你怎么连线，Tab 学得会**：同一种接法亲手连过两次，下次按 Tab 就排到前面，不用先存工作流；只试过一次的不会乱插队，后来习惯变了，顺序也跟着变。打开别人的工作流、放搭配、AI 改画布带来的线不算，马上拔掉或撤销的也不算。只记“什么节点的哪个口接到什么节点”，存在这台电脑上；提示词、模型名、图片名和你起的标题都不记，不联网。
- **Tab 的单子更短更准**：以前点大模型按 Tab，会混进检测、抠图、姿势识别这类一般出图用不上的节点。现在只有个别专门流程才那样接的不列了，常接的最多四个；你自己接过的照样列。
- **和 Lora-Manager 一起用，封面也会自动遮了**：ComfyUI-Lora-Manager 存的封面，以前 AMB 不知道是什么分级，开着安全盾也照样露出来。现在会看它给这张封面记的分级，该模糊的模糊，该藏的藏；鼠标停在小眼睛上写着是它标的，不对就点「改分级」。只读它的记录，不改它的文件；它没记分级的，还是算未分级。
- **Tab 的单子不再挡住节点**：以前单子只躲开选中的那个，旁边、下面的节点会被它压住。现在画布上有的、虚线画的，都不压：下面有东西就换到旁边最近的空处；实在没空处，画面缩小一点腾出来。
- **Tab 的单子跟着 ComfyUI 的语言走**：ComfyUI 是中文，单子就是中文。有些节点 ComfyUI 自己没翻译，一直是英文，常用的三十多个补上了中文名，脸部精修、分块放大、GGUF 这几个常用插件的也有。要你自己接的那个口也写中文了。两个采样偏移，后面直接写是哪一种。插件作者没起中文名的节点，还是英文。
- **想看英文，设置里能换**：设置 → 外观与交互 → 画布：Tab 和右键菜单，打开「Tab 的单子用英文」，节点用 ComfyUI 的英文原名，照着英文教程接线对得上。
- **Tab 补线不会再绕成一圈**：给采样器补缺的东西时，少数情况会挑中它自己后面出来的那根线，接成一圈放不上去。现在不会了。

## v1.71.0 (Characters Beta, Home Quick Draw, Tab Wiring & Simpler Workspace) — 2026-12-29

- **新的「设定集」（Beta）：把喜欢的角色留下来**：在「工作流」页的第二个标签。挑一张图、起个名字，她就在了；头发、眼睛这些词从图里自己认，不对再改。点开一张卡，全都摊在眼前：人设小传、每次都带的核心提示词（能一个个加减，也能直接改原文）、她自己的模型和 LoRA，每个都能写一句避坑注释，比如“超 0.85 会崩眼”。LoRA 的触发词写在它的卡上，点一下写进核心提示词并打上勾，再点一下拿掉。鼠标放到模型卡上，点「更换」就换，强度不变，能撤销；从节点存的卡也一样，节点和数值不动。有负面提示词的，在核心提示词下面多一行，直接改。再往下是装配台：服装、动作、画风、场景，各点一张，左边就列出这次选了什么。还没有衣服时，先摆出她的图，点一张就存成一套；只写个名字也行；某套衣服有专门的 LoRA，就配在那套衣服上，选到它才用。动作能绑素材库里的骨架、深度图或草稿。选好以后从右上角带走：「放到画布」变成一组接好线的节点，「交给 AI」把整张卡交给你的 AI，先给你看清给了什么。这一页只管存和配，不在里面画图；想写一句就画，用主页的「想画什么？」。选了别家底模的画风会提醒，不替你换。「AI 看图提炼」让 AI 看着封面把特征写下来，你点了才填进去，能撤销。画出来的图鼠标移上去就能设为封面、存成服装或动作。画风和场景也一样存。封面和参考图都另存一份，清图库不会丢。以前存的搭配都还在「搭配」页，内容不变；其实是角色的，在卡片的 ⋯ 里点一下就放过来。
- **点开搭配不再把节点又列一遍**：模型和提示词本来就在页面上。里面还有别的节点存着步数、CFG 这类数值时，最下面才多一行，点开看。有输入要接、缺节点，照旧在上面提醒。
- **从图里存卡**：挑一张满意的图，勾上属于这个角色（或画风、场景）的词，存成一张卡。明显是的词先替你勾好，LoRA 带着图里的强度，这张图就是封面。图库里的收藏菜单也能存。
- **点开一张卡，左边是图**：大封面下面是用它出过的图，右边是备注、提示词和模型。封面点两下就能换。模型的词包在它的卡上，点一下加进提示词；LoRA 的强度能直接改。
- **按 Tab，下一个节点自己接上**：画布上点一下最后那个节点，按 Tab，接下来该接的节点就半透明地画在画布上，样子和数值都跟放上后一样；再按 Tab 才放上，线也接好，接着按能一路接到存图。↑↓ 换一个，Esc 不要，Ctrl+Z 撤销。接什么看的是你自己存过的工作流和 ComfyUI 自带的模板，不联网、不用 AI。还能一下加上 LoRA、放大、照着照片的姿势或深度画，缺插件或模型时写明缺什么。打字的框里 Tab 不受影响，不想要可以在设置里关。
- **按 Tab，你存的搭配排在前面**：存过一套 LoRA 的话，点主模型按 Tab，整套连着强度插进线里；两句提示词、一段图片收尾也一样，自己找到该接的地方，数值一个不改。点一下空白处（空画布也行）按 Tab，就能从一整套搭配或载入模型开始。
- **ComfyUI 自己存的工作流，也在工作流页里了**：和 AMB 的卡片排在一起，上面「全部 / AMB / ComfyUI」一按就分开。有出过的图就用图当封面，没有就画一张节点小草图，名字乱也分得清。点开直接看模型、参数、出图和缺什么，不用先存；「新画布打开」打开的就是原来那个文件，改完照常 Ctrl+S。等你加标签、存预设或换封面时，AMB 才另存一份自己的，并告诉你一声，ComfyUI 里的不动。反过来，卡片的 ⋯ 里有「存一份到 ComfyUI」。两边不会自动同步，也从不盖掉同名的。同一个工作流只摆一张卡，在 AMB 里换过模型、改过数值也一样。
- **工作流换封面，点两下就行**：鼠标停在卡片的封面上，点右下角的「换封面」，再点一张图就换上。窗口里的图裁成和封面一样的形状，看到什么样，换上就什么样；它出过的图排在最前面，也能从整个图库或电脑里选。竖着的图留上面一截，不再把头裁掉。没设过封面的，自动用它最近出的图。
- **名称和封面在一个窗口里改**：⋯ 里的「改名称和封面」，左边是封面，点一下就能换，右边是名称、标签和备注，按「保存」一起存，「取消」什么都没动。以前的编辑窗口连封面都看不到。⋯ 里别的几项也说人话了：「ComfyUI 里也存一份」「打包发给别人」。
- **工作流里的提示词，能看中文意思了**：提示词旁边按「中文意思」，意思写在原文下面，原文不动。翻过的存在这台电脑上，下次打开直接看得到，断网也行；提示词改了才要再按一次。
- **在 ComfyUI 里改过的，卡片上会说**：两边都有的工作流，在 ComfyUI 里又改过，不再摆成两张，卡片上标「ComfyUI 里改过」。点开看「版本」，写着哪里不一样，能打开那份，也能「换成那份」，现在的样子留成一版。
- **工作流缺哪个模型，一眼看得出**：打开工作流的「参数」，缺的模型排在最前面，黄框加一块「缺」，标题上直接写它的名字；点顶上那句「缺 1 个模型」就跳过去。本机有同一个文件的，按一下「换上它」就换好。以前换扩散模型（diffusion_models 里的）会报错存不进去，也修好了。
- **小图上的遮挡不再糊一脸字**：很小的封面被遮住时，只留一只小眼睛，不再往里塞「敏感 / 改分级」。
- **版本页的话说清楚了**：点开旧版时，顶上写「你点开的旧版：缺 1 个模型」，不再标红，免得以为刚换好的又缺了；旧版的卡写明「旧版」，按钮叫「打开这个旧版」。旧版只差一个已经不在的模型文件时，不再摆一个没用的「换回这一版」。
- **工作流多了，列表视图不再挤扁**：一屏放不下时，每行照常高，往下滚。
- **两处小毛病**：AMB 或 AI 放上「载入图片」后，等图出来节点会变大，被 ComfyUI 算成又一步，要按两次 Ctrl+Z 才退得回；现在一次就行。没装别家 LoRA 节点时，挑 LoRA 的窗口底下会多出一个「null」，去掉了。
- **经验卡写得不对，自己就能改**：选中一张卡，点「改一改」，改完保存，AI 下次看就是新的；从对话里「看过的卡」点开也能改。AMB 自带的卡改过会写着「你改过」，「恢复原样」一键变回来，你改的那版在回收站。AMB 以后更新了卡只提醒你，不会盖掉你写的。
- **左边只剩七个地方**：主页、模型、图库、工作流、提示词、姿势、AI 工作台，谁的电脑上都一样，不用再挑哪个钉在左边。「更多」没有了，功能一个没少，都放到用得着它的那一页：「设定集」「搭配」和「存档」是工作流页顶上的标签，「模型检查」是工作流页上面的按钮，「扫描模型」在模型页最上面，「当前节点」选中节点就出来，记录在主页最下面。装了 Anomalous_TTS 的，最后多一个「角色语音」。数字键 1–7 按新的顺序走。以前钉在左边的不再起作用。
- **模型页腾出地方给模型**：卡片上面原来有四排按钮，现在是两排，一屏能完整看到的模型从 7 个变成 14 个。「整理」和「来源」成了页面顶上的标签；VAE、CLIP、放大这些不常逛的类型收进「其他」；那一排 C 站标签（anime、style 这些）不摆在外面了，要用时在「筛选」里，「补标签」也在那里；「展开全部版本」和「显示文件名」在「显示」里。
- **模型名字看得全了**：卡片上的名字占两行。开头的“[Anima]”如果只是把左上角的底模又说一遍，就不显示，也按后面的名字排序；鼠标停在名字上，能看到完整的名字和文件名。只是显示，文件和你起的名字都没动。
- **标签里不再混着模型类型**：「筛选」的 C 站标签里，anima、krea 2、lora、moss image 这些只把类型或底模又说一遍的词不列了，页面上的类型和底模按钮本来就能点。在标签搜索框里打字，照样找得到。
- **扫描页上那排封面不再糊成一片灰**：开着安全盾时，被遮的封面直接不放上去，后面的补上来；全都被遮时整排收起来。你自己设了「藏封面」「模糊」「不显示」的模型，封面也不会再出现在那里和「挑选模型扫描…」的列表里。
- **空文件夹不占地方了**：模型页左边不再列一个模型都没有的文件夹，最下面一行「还有几个空文件夹」点开就能看到。文件夹都还在。
- **任务单跑完，打开就是图**：以前图上面压着进度条、两行字、两个大按钮和一排切换，图又小。现在跑完只留标题旁一句「跑完了 · 出图 10 张」，下面直接是大图，一排两张占满宽度，「改一改再跑」「新开一单」固定在最底下。每组写明白这一格改了什么，比如“步数 12”，以前改的是设置时也写成「照画布原样」。「定稿」改叫「选中」，点星星就行。图后来移走或删掉了，直接说「2 张图已不在」，不再留空框。
- **任务单写词那一半也清爽了**：每格只占一行，只写它跟别的格不一样的词，几十格也能一眼看完。点哪格，哪格展开，左边的提示词页跟着换过去，改过的词标着颜色，没改的框就写「和第 1 格一样」。挪动、单独改次数、删掉收进「⋯」；跑几次、歇几秒、每格改哪些框，都在最底下点开那一行。写过的词都在，不用重写。
- **关掉任务单再打开，接着写下一单**：直接是写词那一半，「开始」旁边的「看上次的结果」能回去看上一单的图。写到一半的词不会被「改一改再跑」悄悄换掉，会先问一句。
- **图跑完，AI 自己接着看（要自己打开）**：在 AI 工作台的「先问我 → 逐项设置 → 等跑图」里选「跑完自动接着」。AI 说一声在跑就收工，图跑完，它的软件把它叫醒，自己接着看图，不用你复制一句话过去，等的时候也不花额度。Claude Code 和 Antigravity 实测可以；叫不醒的软件，一分半后照样有「复制一句提醒」。默认还是跑完叫你。
- **「逐项设置」分成三组**：13 项原来排成一长列，现在是「哪些事先问我」「怎么等」「画布和隐私」，一项没少。
- **图跑完了，AI 知不知道，写明白了**：AI 没等到的那次，以前跑完还写着「AI 在想下一步」，两分钟后才能复制提醒。现在直接写「图跑完了，AI 还不知道」，旁边就是「复制一句提醒」。跑半个多小时的图也会一直跟到跑完，以前三十分钟就不跟了。
- **刷新页面后第一次打开任务单，提示词页也会自己出来了**：以前要再点一次「打开提示词栏」。点「宽屏看图」时，AMB 窗口会让开，不再把图挡住。
- **「补标签」不再把“模型没了”说成“连不上”**：C 站上已经删掉或下架的模型，现在直接说“在 C 站上已经没有了”，也不再算进「补标签」的数字。真连不上时才说连不上；C 站的一个地址没反应，会再试另一个。
- **设置页一屏就看完，还能搜**：以前「外观与交互」一个标签就要翻六屏。现在每个标签先摆常改的，其余收成一行行，写着里面有什么，点开就地展开。最上面多了搜索框，打「代理」「梯子」「主题」「备份」直接找到，当场就能改。说明只写一句，想细看点「?」。功能一个没少。
- **新手只看一张「起步清单」**：以前新手引导有六套，各说各的，现在只剩主页最上面这一张：看看电脑、认一遍模型、打开一个能跑的工作流、给 AI 配上经验卡、出第一张图。每一步看实际发生了什么自动打勾，可以一项项点，也可以点「让 AI 帮我做完」，AI 照着走，要你拿主意才停下来问一句；没连过 AI 的话，画布旁会先教你怎么连。办完就没有了，想再看，主页最下面一行和设置「备份与帮助」里能打开。用过 AMB 的人不会突然看到它。
- **主页写一句就能画**：主页最上面多了「想画什么？」。写一句，中文也行，点「直接画」，图就出在下面，不用连 AI，也不用懂画布。用哪个模型能换，也能用自己存过的工作流。满意了点「存起来下次用」。想让 AI 来，同一句话点「交给 AI」。
- **MOSS 也能直接画了**：「想画什么？」里现在列得出 MOSS，编码器和 VAE 自己配好，不用先搭工作流。工作流页的「示例与模板」也多了一张 MOSS 文生图。
- **草稿到出图，一条路走到底**：「想画什么？」的框里能放一张草稿，写一句，图就照着它的构图画出来，不用自己接线，画布空着也行。草稿可以是你自己的图，也可以让 AI 先画一张。在控制素材库里选中草稿，点「写一句，照它画」也会到这里。
- **主页看得到自己攒了什么**：四张介绍功能的大卡换成「我攒下的」六格：草稿和姿势、提示词、模型、设定集、工作流、出过的图。每格有数量和最近几张小图，点开就能再用；还没有的那格，写着第一件怎么来。点进去以后，标题左边有「← 主页」，一点就回来，还停在刚才的地方。
- **主页清爽了**：别的工具都在自己那一页里，主页不再重复列一遍；「跑我存的预设」搬到了工作流页。
- **AI 工作台现在能直接在里面干活**：左边是任务，右边是对话，像聊天软件一样。点一个任务，就在窗口里打开，不再关掉窗口跳到画布旁。想看着画布，点「到画布旁」，同一个任务在画布右边接着看；点变大又回到窗口里。任务按今天、昨天、更早分好，带小图，多了还能搜名字。单独的全屏模式拿掉了，这一页就是它。
- **开新任务，不用先想好写什么**：原来只有一个空框，AI 能做什么全藏着。现在框下面八张小卡片直接写明：照我说的出图、改一张图、放大变清楚、再出几张同款、用我的工作流跑一批、问问我的模型、发剧本配音、隐私出图。点一张，话就替你写好了，能改。最近出的图排成一行，点一张就带上。框里多了「我的模型和工作流」：开头就能指定用你自己的哪个模型、LoRA、搭配或工作流。
- **挑东西给 AI，点一下就行**：「给 AI 的素材」窗口里，点一张卡片就带上，再点一下放下，不用再找小圆圈。右边一栏列着「这次带上的」，每样下面写一句让 AI 用它做什么。想看清楚点「详情」。模型都写名字，不再摆文件名；工作流和工作流页是同一张封面。
- **工作流点开，先看图，再挑哪一套**：「阅读」和「参数」现在一个样子：左边是它出的图，往下翻也一直在旁边；右边最先看到预设，每个预设一张小卡片，带着它出的图，直接写改了什么，比如“1344×768”“步数 12”“正面提示词改了”，不用挨个点开找。点一张，图、模型、参数、提示词全跟着变，改了的标橙。右上角的按钮也跟着变，「新画布打开「水墨版」」一按，就是带着这组参数打开，不用再套一次。「阅读」里终于有提示词了，点一下就复制。
- **参数页看得懂了**：每个节点一行，左边是节点，右边是它的值，上下对齐，不再是一堆大小不一的格子。值都说中文：步数、放大倍数、一次几张、文件名开头，不再是 steps、scale_by 这些。种子直接写“每次随机换”还是“固定”。提示词算正面还是负面，就在它自己那格上改。新建预设的页面也一样。
- **版本页一眼看出哪一版好**：以前只写“更新工作流结构或默认参数”，看不到图，对比出来一堆英文。现在一版一张卡片：那一版出的图、哪天几点、那次改了什么（步数 35 改成 28，换了哪个 LoRA，提示词加了哪些词，多了哪个节点）。点一版，左边就是它出的图，写着换回去会变什么。想先看看就「新画布打开」，想回去就「换回这一版」，现在的样子会先存成一版。模型文件只是挪了文件夹或改了名，会直说模型没变，旧记录里没存指纹、但名字和 C 站上的对得上的，说多半是同一个；换回去会缺模型的，按之前就告诉你。编辑窗口里原来还折着另一份旧版本列表，去掉了。
- **改了工作流，直接存回去**：从存好的工作流打开画布，随手一改，下面就出现一条，写着改了哪几处。「存回去」「多存一套预设」「不要了」，按哪个都行；点开还能只退回其中一处。以前要先点编辑、载入画布、再回来更新，忘了就多出一份一样的。没改就没有这一条，不按就什么都不存。
- **工作流页上，点哪改哪**：不用载到画布，也不用进编辑页。「参数」和「阅读」里点一下步数就能改，模型旁边按「换一个」就能换，本机有新版会提一句。改完页面底下出来同一条：「存回去」「多存一套预设」「不要了」，还能先「跑一张看看」，用同一个种子，改之前改之后上下对着看。没存也不会丢，下次回来还在。换掉一个用它出过图的模型时，会问原来那个还要不要接着用；导入的工作流缺模型，换上就是，不问。
- **比一比：哪套更好，看图说话**：工作流页多了「比一比」。改了两处，它用同一个种子出 4 张：原来的、各改一处的、都改的，并排摆着，图上面只写哪里不一样，一眼看出是哪处起的作用。存过的预设也能拿来比。要跑几张先告诉你，按了才跑，出过的不重跑。怕自己偏心，就「两张两张比」：先不说是哪一套，每次两张挑一张，最后揭晓，喜欢哪套直接按「用这一套」。
- **换了种子，也认得出是哪套参数出的图**：以前只认 K 采样器里的种子。种子放在别的节点里的工作流（Flux 常用的「随机噪波」、rgthree 的种子节点、各种在线出图节点），每跑一次就被当成换了一套参数，页面上总说「还没出过图」，存回去还会多出只差种子的版本。现在都认得出，以前出的图也找得回来，不用重存。
- **带「子图」的工作流也能好好用了**：子图就是把几个节点打包成一个，ComfyUI 自带的示例里大约三成是这样。以前这种工作流存进 AMB 后，点「新画布打开」会失败；改了子图里面的数值，预设、版本、保存条和「参数对比」也看不出来，打开预设时里面的数值没有跟着变。现在都和普通工作流一样。以前存的不用重存，直接就能打开。
- **提示词页直接看得到这个模型的词包**：「能加的词」一打开就是「这个模型」：画布上的主模型和 LoRA 有几套词包就列几套，点一下加上，再点一下拿掉，加进去的词圈在一起，一眼认得出。以前主模型的词包在这页看不到，LoRA 也只露一套。还没有词包的，点「＋ 词包」当场存一套。你存的提示词和常用的那几张，各在旁边一页，不再挤成一长列。
- **提示词页写字的地方大多了**：写字的框排在最前面，占满整块地方，词块的字也大了。直接接着词块往下写，回车加上；写完没按回车就去点别的，也会自动加上，不会漏。打中文翻成英文要等几秒，这时框头写着「翻译中…」。以前框底下那块空的虚线框没了。能加的词在右边一栏；停在画布旁或窗口窄的时候只在下面留一条，写字的框用满整个面板的宽度。词块/整段、意思、翻译、撤销收成一行，翻译不再单独占一条底。
- **词是哪个词包里的，圈起来写明白**：提示词框里，同一个词包的词圈在一起，圈上写着词包的名字和模型的名字，带着模型的封面；你自己存的写你起的名字，模型自带的写「自带触发词」。点圈上的 ×，整个词包一起拿掉；里面的词还是能单独改、单独删。删掉一个词，圈还在，写着「少 1 个词，补上」，点一下就补回来，以前少一个词就整套都认不出了。
- **哪些模型的词加进去了，看封面就知道**：窗口窄或停在画布旁时，提示词框底下只留一排封面，封面下面写着加了哪个词包：加上了的打绿勾，没加的、没有词包的、停用了还留着词的也写明；点一张封面才展开它的词包，再点收起来。以前那里常开着一大块，占掉快一半高度。
- **「已从画布移除」不再乱说**：开过别的工作流再切回来，提示词页会把那边的 LoRA 说成「已从画布移除，词还留着」，其实这张画布上从来没有它。现在每个工作流各记各的。masterpiece、best quality 这类谁都会写的画质词，也不再算成某个 LoRA 留下的。
- **别的节点包里的 LoRA 也认得**：以前只认 ComfyUI 自带的和 rgthree 的 Power Lora Loader。现在看的是格子里装的是不是 LoRA，不看是谁家的节点：rgthree 的 Stack、Comfyroll、Easy-Use、Efficiency 这些一个节点装好几个的，每个都列出来，关掉的也看得出。连线太绕、看不出去了哪的，照样列出来，不会说它没了。控制模型（比如 LLLite）不再被当成主模型摆进来。
- **提示词从别的节点连过来，改的就是那边**：文字写在单独的文字节点里、再连进 CLIP 文本框的工作流，以前提示词页显示的是 CLIP 框里剩下的旧字，改了也不进图。现在顺着线找到写字的那个节点，直接改那里，上面写明改的是哪个。路上拼接或改写过的，会说明在这里改没用，并列出写字的节点，点一下就过去。拖词卡、点词包、任务单和 AI 填提示词也一样，不再写进没用的框。
- **认不出是正面还是负面，你说了算**：连线太绕、用了无线传送之类的节点，AMB 看不出一个文本框是正面还是负面，或者认错了，在画布上右键那个节点，在 AMB 里选「标成正面提示词」或「标成负面提示词」就行，还能选「忽略这段提示词」，让 AMB 别碰它；想改回来就选「恢复自动识别正负面」。一个节点有几个文本框就分开标。标记跟着工作流一起存，不影响出图。标过的，提示词页、拖词卡、加 LoRA 顺手换词、任务单和 AI 填词都听你的。
- **静音的那一段不再搅乱正负**：一个提示词同时连着在跑的和静音的采样器，以前会把静音的也算上，现在只看在跑的。
- **自带触发词分得更清楚**：C 站给一个模型写了好几段整句触发词的，提示词页里每段算一套，点哪套加哪套；以前全混成一套，一点全加进去。带括号的写法（比如「(红发, 长发:1.2)」）加进去以后也认得出来了，以前一直显示没加。
- **正面、负面放在一起改**：以前选中哪个提示词节点就只看得到哪个。现在正面和负面两个框一起出来，正面在上，框头写着是画布上几号节点，不用回画布来回点。「撤销」两个框一起管。任务单里点词包，也会自动切到正向那个框，看得见词进了哪里。
- **开一整天也不会越来越沉**：「主页」和「搭配」每打开一次，旧的那一页都留在内存里没清掉。现在离开就清。
- **设置文件坏了，里面的东西不会再丢**：以前这个文件要是坏了（断电写坏、手改时多了个逗号），AMB 当它是空的，随便存一项设置，C 站密钥、翻译密钥、代理和文件夹设置就全没了。现在坏的那份会另存在旁边，并告诉你它叫什么。操作记录、节点使用记录、AI 的各种开关也一样。
- **给模型改文件名，不会再改到一半**：以前新名字要是被别的封面或备注占着，模型改了名，封面和备注却留在老名字上，对不上了。现在先看清楚再动手：要么模型、封面、备注一起改，要么一样都不动，并告诉你是哪个文件占着。两个同名不同格式的模型（比如 .safetensors 和 .gguf），改其中一个，两个都还有封面和备注。只改大小写也能改了。
- **扫描时开「改文件名」，不会再碰坏别的模型**（这个开关默认是关的）：以前新名字上要是有别的模型留下的封面和备注，会被直接盖掉；C 站的名字和你的文件名只差大小写时，还会把这个模型当成重复的扔进回收站。现在名字被占就不改，并在结果里说明。改一个记一个，扫描中途停了也能撤销；撤销时也不会盖掉后来放进来的文件。
- **「当前节点」清爽了，提示词也能在这里换**：选中一个节点，最上面就是它的名字、它在哪一步，下面只列它用得上的。选中提示词节点，下面列着你存过的提示词，提示词页「我存的」也在里面，直接看得到词：从和现在不一样的地方写起，现在已经有的词是灰的，点「换成这段」就换上，能撤销。以前卡片上只写“改了 1 项参数”，看不出是什么。模型节点的封面变大，换模型、看档案、加 LoRA 都在封面旁边。画布上改了提示词或换了模型，这里跟着变，不用按刷新。
- **摆骨架，可以一整条胳膊一起动了**：以前只能一个点一个点地拖。现在画面左边有一列部位：全身、头、上半身、两条手臂、两条腿，点一下就整个选中，拖框是移动，拖圆钮是转，拖角是变大变小。想自己挑几个关节，按住 Shift 点，或者拉个框。
- **骨架能换体型了**：自带的骨架都是普通身材，画小个子会被拉高，画壮汉会被压瘦。编辑姿势时点「体型」，有「原样」「长腿」「二次元女孩」「小个子」「大块头」，也能自己拉腿长、肩宽、胯宽、头和个头；姿势不变，叉腰、牵手的手还贴在原处。我们出图试过：SDXL 用二次元专用的骨架模型（NoobAI OpenPose）时会照着画个头和肩宽，腿长不照；Anima 的身材只看角色，不看骨架。双人姿势可以一人一种。点「以后都用这个体型」，自带的姿势就都换成它，你自己存的不动。
- **二次元底模摆姿势更听话**：Illustrious 底模以前自动先用通用的 SDXL 骨架模型，试下来连举手都可能不照做。现在装了 NoobAI 的骨架模型就先用它，没装还用原来的；你自己选过的不变。
- **腿掰得下来了**：膝盖抬到胸口以后，往下拖常常拖到一半就卡住。原因有两个：拖膝盖时小腿整段跟着平移；人物缩小以后，外面有一圈看不见的边挡着。现在拖膝盖、手肘，脚和手会尽量留在原地；人缩小了，手脚也能伸到整张图的边。脚抬高时，膝盖会自己往外让，不再折到胸口上。
- **姿势存没存，一眼看得到**：编辑时名字就在最上面，点一下就能改，旁边写着「未保存」还是「已保存」。右边就一个保存按钮，Ctrl+S 也行，存完不弹窗，接着改。改完退回列表，不用再打开也能直接存。
- **放到画布上的骨架，拿回来接着改**：右键画布上那张骨架图，选「改这个姿势」，或者在控制素材库点「改画布上的」。改好按「换成这个」，还是放回那个节点，连线不动。以前放上去的、原来那条已经删了的，也能拿回来改。
- **从头摆一个新骨架**：控制素材库顶上多了「新建骨架」，打开就是一个站着的骨架，随便摆，满意了再存。
- **骨架外面的灰色小人可以关掉**：点「人形」，卡片、大图和编辑时一起关，再点就回来，下次打开还记得。
- **视频封面看不见就停**：以前从模型详情去图库、主页，或者点开编辑、作品，后面的视频还在播，还带着声音。现在离开就停，回来从停的地方接着播；你自己按了暂停的，不会又响起来。「当前节点」的视频封面多了播放和暂停按钮，平时停在第一帧，鼠标放上去才播（设置里「视频封面」选了「一直播放」的照旧自己播）。编辑窗口、贴链接补全里的视频封面也是鼠标放上去才播。
- **从哪进去，就从左上角退回来**：看一个模型的全部作品、给模型从图库挑封面、点开大图，左上角都有「← 返回」。作品那一页不再盖住左边的图标栏，写的是模型的名字，不是文件名；挑封面那条绿色横幅换成了「← 返回编辑」。
- **收起文件夹栏，不再留一块空白**：模型页和配音页把左边的文件夹栏收起来，以前那块地方还空着，现在让给右边。
- **骨架库一眼看得懂，挑一个就能出图**：每个骨架底下画了一个灰色小人，是坐是站、手放哪，不用再猜火柴棍（小人只给你看，不会进图里）。点一张，右边固定一栏就是它的大图和用法，不用再去页面最底下找按钮。最省事的是「写一句，照它画」：直接写要画什么，出来的人就摆这个动作，控制模型自动接好，画布空着也行；改过的姿势、深度图一样能用。想放到画布上，按钮会先说清楚按下去会怎样。再点一次选中的卡不会取消了，方向键能换着看。电脑上还没有控制模型的，会直接带你去下载。
- **拖骨架，人不会变形了**：控制素材库里「改姿势」，以前拖脖子、肩膀、胳膊肘，骨头会被拉长压短。现在骨头长短不变，拖哪里都像在动一个真人：拖胯是蹲下和站起，脚踩在原地；拖脖子是弯腰；头整个一起歪，歪到脖子的极限就停；肩膀往里拖像在侧身。手要伸向镜头这种骨头该画短的姿势，点「自由拉长」，就只动你拖的那一个点。以前拉歪了的，点「理顺比例」，骨头恢复正常长短，姿势不变，能撤销。
- **ComfyUI 打开得更快**：以前要等 AMB 把所有模型的信息读完，页面才出来；模型越多等得越久，3000 个模型要多等 5 秒多。现在页面先出来，AMB 在后面自己读。
- **缺节点直接说缺哪些**：「模型检查」以前只看模型，模型齐了就说“可以直接运行”，其实可能还缺节点。现在模型和节点分开说，缺的节点一个个列出来，点「去 Manager 找」就能去装。工作流页也直接写出缺的节点叫什么，不用把鼠标放上去猜；两处用同一个缺的模型，只算缺 1 个。
- **复制按钮不再点一下就没了**：工作流页里点了复制，那个小图标以前会消失，现在会回来。
- **做完的任务能接着说**：以前任务一结束，就只能回 AI 软件重新开头。现在直接在下面写「第三张再亮一点」，发出去，点一下就打开 AI 接着做，换一个 AI 也行：它知道是哪个任务，也收得到你刚说的话。AI 半路没声了，也是点一下叫一个来接。
- **看图更清楚，话不说两遍**：对话里的图不再裁成方块，竖图横图都完整。AI 问你的话只出现一次，就在回答的按钮上面；它总结时不再把刚出的图又摆一遍。
- **桌面小窗不再自己消失**：以前一打开 AMB 窗口，小窗就没了。现在它一直浮在别的软件上面，你照样用 AMB；在 AMB 窗口里开的新任务，窗口和小窗两边都看得到。
- **AI 在图上画的标记又有颜色了**：红、绿、蓝、黄、紫的标记之前都丢了颜色。
- **「交给 AI」只有一个框**：不管交的是模型、图、工作流、搭配、画布还是报错，都进同一个输入框：东西是一枚小标签，话先替你写好一句，改完按回车才发。AI 正在做别的任务时，点「发给它」就能接着交给它。AI 页原来的六张起手卡和整页表单，只留下确实要多填几样的三张：选从哪开始、隐私出图、发剧本配音，别的说一句就行。
- **一键打开 AI 软件**：交给 AI 以后，点「打开 Claude」「打开 Codex」「打开 Antigravity」或「打开 OpenCode」，电脑就弹出那个软件，新对话开好了，话也填好了，你按发送就行，不用再复制、找窗口、粘贴。电脑上装了哪个才显示哪个，上次用的排在最前。用过一次以后，再交东西时它自己弹出来；不想要，取消那个勾。「连接 AI」里也有这些按钮，还多了 Antigravity、OpenCode 和 DeepSeek Harness 的手动写法。别的 AI 软件还是复制那句话。
- **拿掉了一个点了没反应的小勾**：AI 给的图左上角原来有个「勾两张对比」，对比条早就没了，勾了也没用。想对比参数，点图上的 ⇄。
- **「AI 能力与经验」一看就懂**：点开一个出图方法，先看一条小图：给它什么、中间怎么弄、出来什么，28 个方法每个都有。下面写着什么时候用、画布上会多出什么，还有一句「跟 AI 这样说」，复制过去就能用。小图是示意图，不是真出的图。
- **资料库装好就拆成卡片，按「哪里不对」来找**：在「AI 能力与经验 → 写词与经验」里装好 prompt-craft，它会自己拆成四百多张卡片，按画坏了怎么办、人物、动作、构图、光影、配色、材质、场景、画风、海报、写提示词、照图反推分好。每张最上面用大白话写着什么时候看它，比如「人总是在正中间」「倒影像真东西躺在水上」。AI 说一句想画什么、哪里画坏了，就拿到最合适的几张，不用再从 39 篇长文里挑；只适合 MOSS 的卡，别的模型用不到。你也能按「翻开看」自己翻、自己搜，英文句子点一下就复制，或者按「让 AI 试这张」。AMB 自己试出问题的卡，正文前面有一条提醒，比如那段开头模板照抄会把画面画成黑白。原文一个字没改，只在你自己电脑里拆。
- **经验卡能先看再放**：每张卡都能点开「看原文」，AI 读到的就是那些字。
- **控制素材库多了「草稿」：先定构图，再出图**：不会画画也行，让 AI 画一张草稿，你看着说“伞再大一点”“她站左边”，它重画一张，满意了再拿去出图。旧的一张都不会丢。会画的人可以把 PS 等软件导出的图或 SVG 拖进来用。还没有草稿时，这一页会用两张小图讲清草稿是干什么的，再给三张卡：让 AI 画一张、用自己的图、用 3D 搭镜头，点一下就开始。
- **一键放上画布**：一般的底模拿草稿当底稿，在上面画；MOSS 还能选「给 MOSS 参考」，它看着草稿从头画，每样东西的位置自动写进提示词。接好的都是普通节点，Ctrl+Z 一步退回。
- **接上异常片场，让 AI 用 3D 搭镜头（选装）**：[异常片场（Anomalous Stage）](https://github.com/DemonGatanjieu/Anomalous_Stage) 是另一个免费的开源项目，AI 用灰色人偶和方块搭好镜头，灰色人物图、位置框、遮罩、深度图、骨架一次送进 AMB。AI 可以在上面直接画道具，还能让道具躲到人身后。草稿页右上角点「异常片场」，把里面那段话发给你的 AI，它会自己装好、接上；第一个场景送到，窗口里就变绿。不装，其他功能照常用。
- **AI 拿图来问你，画布上的小挂牌直接显示图**：以前收成小挂牌时只看得到问题，要展开才看得到图。现在图就在问题下面，点一下看大图，还能直接写哪里要改。
- **AI 看过哪张经验卡，看得见了**：副驾驶里写着卡名，出好的图下面也有一行「画之前看过的卡」。鼠标停上去能预览，点一下看全文；觉得它写错了，当场就能关掉。以前只写「看了出图方法」，不知道是哪张。
- **AI 更会控 MOSS 的构图**：先把词写全、每样东西带上颜色，再给每样东西一个坐标框，试下来这样最稳。小错用同一个模型局部重绘就好，多出来的东西和发平的图直接重画。3D 片场和 SVG 草稿都留着，标上了 Beta：主要拿来自动量坐标框，或者姿势说不清时参考。草稿放给 MOSS 时默认当参考，不再当底稿。
- **新的实测卡「MOSS 构图技巧」**：坐标框、灰色 3D 参考图、画好颜色的道具、彩色草稿打底，各管什么、怎么接、怎么叠加，写成一张卡。Anima 那张也补了怎么用草稿定构图。在「AI 能力与经验 → 写词与经验」的推荐添加里点一下就能用；以前加过 Anima 或 MOSS 海报卡的，先移除再加一次才是新版。
- **说明变短了，细节另放一本手册**：README 现在只讲 AMB 是什么、怎么装、帮你做什么，图也全换成新界面。每个页面怎么用，写在[使用手册](docs/guides/handbook.md)里；接上的 AI 读的也是这本。

- **New, Characters (beta): keep someone you like**: the second tab of Workflows. Pick a picture, give a name, and they are there; words such as hair and eyes are found in the picture. Open a card and all of it is in sight: who they are, the core prompt that goes into every picture (word by word, or as text), their own models and LoRAs with a note on each, such as "eyes break above 0.85". A LoRA's trigger words are on its card: a press puts them into the core prompt and ticks them, another takes them out. Point at a model and press "Change" to use another one: the strength stays and Undo brings the old one back, also on a card kept from nodes, whose nodes and values stay as they are. A negative prompt stands under the core prompt when the card has one, to be changed there. Below is the stage: outfits, poses, styles and scenes; press one of each, and the left side lists what is chosen. While there is no outfit yet, the pictures of the card are there to make one of with a press; a name alone makes an outfit too, a LoRA made for one outfit goes with that outfit, and a pose can have a skeleton, a depth map or a draft of the library. Take it along from the top right: "Put on canvas" lays out one wired group of nodes, "Hand to AI" gives the card to your AI and shows you first what it gets. The page keeps and combines and does not draw; for a picture from one sentence there is "What shall we draw?" on Home. You are told when a style is for another base model, and nothing is changed for you. "Let AI look at the picture" has it write down the traits from the cover, which go in only when you press and come out with Undo. Point at a drawn picture to make it the cover, an outfit or a pose. Styles and scenes are kept the same way. Covers and references are copies of their own, so clearing the gallery does not lose them. Combos you saved before are untouched on the Combos page; one that is really a character comes over from its card's ⋯.
- **An opened combo no longer lists its nodes a second time**: models and prompts are on the page already. Only when other nodes hold values, such as steps and CFG, a folded line at the foot lists them. Inputs to wire and missing nodes are still said above.
- **A card from a picture**: pick a picture you like, tick the words of its character (or style, or scene), and save them as a card. Words that surely belong are ticked already, LoRAs keep the strength they had, and the picture is the cover. The gallery's keep menu does it too.
- **An opened card starts with its picture**: under the large cover are the pictures made with it; on the right your note, the prompt and the models. Changing the cover takes two presses, a model's word packs are on its card, and a LoRA's strength can be changed there.
- **Tab adds the next node, wired**: Click the last node on the canvas and press Tab: what usually comes next shows half clear, looking just as it will once it is there. Tab again puts it on with its wires, and pressing on takes you all the way to the saved picture. ↑↓ changes the choice, Esc leaves, Ctrl+Z undoes. What comes next is counted from the workflows you saved and ComfyUI's own templates; nothing goes online and no AI is used. It also adds a LoRA, an upscale, or a picture whose pose or depth to follow, and says which pack or model is missing. In text boxes Tab stays as it is, and it can be turned off in Settings.
- **Tab puts your own combos first**: Kept a set of LoRAs? Click the main model, press Tab, and the whole set goes into the line with its strengths. Two prompts or a few steps that finish a picture find their place the same way, and no value is changed. Click an empty spot (an empty canvas too) and press Tab to begin with a whole set of yours or a model loader.
- **ComfyUI's own workflows are on the Workflows page**: They stand among AMB's cards, and "All / AMB / ComfyUI" above tells them apart. Each has the newest picture made with it, or a small sketch of its nodes, so that names like "Unsaved Workflow (3)" can be told apart. Press one to see its models, values, pictures and what is missing, with nothing to save first; "Open in New Canvas" opens that very file, and Ctrl+S saves it as always. Only when you add a tag, a preset or a cover does AMB keep a copy of its own, and it says so; ComfyUI's file stays as it is. The other way, a card's ⋯ has "Copy to ComfyUI". Nothing is kept in step between the two, and a file of the same name is never written over. One workflow has one card, also after you gave it another model or other values in AMB.
- **Changing a workflow's cover takes two clicks**: Point at a card's cover and press "Change the cover" in its corner, then click a picture. The pictures there have the very shape of the cover; the ones made with it come first, and the whole gallery and your computer are there too. A tall picture keeps its upper part, so a head is no longer cut off. A workflow whose cover was never set shows the newest picture made with it.
- **One window for a workflow's name and cover**: "Name and cover" under ⋯ has the cover at the left, to press and change, and the name, tags and notes at the right; Save keeps them all, Cancel leaves everything as it was. The old editing window did not show the cover at all. The other entries under ⋯ say what they do: "Copy to ComfyUI", "Pack it for others".
- **What a workflow's prompts say**: "In English" beside a prompt in another language (中文意思 on a Chinese page) puts the meaning under it; the prompt stays as it is. What was translated is kept on this computer and is there the next time you open the workflow, offline too.
- **What was changed in ComfyUI is told on the card**: a workflow you have in both lists and changed in ComfyUI no longer stands there twice. Its one card says "Changed in ComfyUI"; under Versions you see what is different, open that file, or take it over, and how the card was stays a version.
- **Which model a workflow lacks is plain to see**: On a workflow's Values page the missing models come first, in a yellow frame marked "Missing", and the title names them; press "1 model missing" at the top to go there. Where this computer has the very same file, "Use it" puts it in with one press. Putting in a diffusion model used to end in an error; that is fixed.
- **No more words squeezed onto small covered pictures**: A tiny cover keeps only a small eye, without the "Sensitive / Change Rating" box.
- **The versions page says plainly which version it means**: With an older version open, the top reads "The older version you opened: 1 model missing", no longer in red; older cards say "Older" and the button is "Open this older version". Where an older version differs only by a model file that is gone, there is no pointless button to put it back.
- **Many workflows as a list**: The rows no longer get squashed when there are more than fit.
- **Two small faults**: When AMB or the AI put a Load Image node on, it grew once the picture came, ComfyUI took that for a step of its own, and it took two Ctrl+Z to undo; now one does. Without other LoRA packs installed, the LoRA window showed a stray "null" at its foot; it is gone.
- **A card that is wrong can be put right by you**: choose it, press "Edit", save, and the AI gets the new text the next time it reads it. A card opened from "Cards read" in a conversation can be edited too. One of AMB's you changed says "Edited"; "Restore" brings AMB's text back, with yours in the Recycle Bin. When AMB updates a card you are told; what you wrote is never replaced by itself.
- **Settings fit on one screen, and can be searched**: Look & Interaction alone used to be six screens long. Each tab now shows what you change most; the rest is one line each, says what is in it, and opens in place. The search box on top finds a setting on any tab by its name or by what you would call it (proxy, dark, font, backup), ready to change right there. Help texts are one sentence, with the rest behind “?”. Nothing was removed.
- **One list for someone new: Getting started**: There were six different guides, each with its own story. Now one list on Home does it: look at this computer, get to know your models, open a workflow that runs, give the AI its experience cards, draw the first picture. Each step is ticked by what really happened. Press them one by one, or press "Let an AI finish it" and the AI goes through them, stopping only for a decision that is yours; if you never connected an AI, the box beside the canvas shows how first. Done, it is gone; Home's last line and Settings → Backup & Help bring it back. If you already used AMB, it does not pop up.
- **One sentence on Home makes a picture**: "What shall we draw?" is now at the top of Home. Write a sentence in any language, press "Draw it", and the picture comes out below, with no AI app and no canvas to know. Change the model, or use a workflow you saved. Press "Keep for next time" when you like it. For an AI, the same sentence goes with "Hand to AI".
- **MOSS draws at a press too**: "What shall we draw?" now offers your MOSS models, with their text encoder and VAE set for you, no workflow to build first. "Examples & templates" on the Workflows page has a MOSS text to picture as well.
- **From a draft to the picture, all the way**: Put a draft into the box on Home, write a sentence, and the picture follows its layout: nothing to wire, even with an empty canvas. The draft is a picture of your own, or one the AI draws first. In the Control Library, "Write a line and draw" on a draft leads there too.
- **Home shows what you have gathered**: The four cards about features are now six tiles of your own things: drafts and poses, prompts, models, characters, workflows, pictures made. Each has a count and the latest few, one press from being used again; an empty one says how the first comes in. The page it opens has "← Home" before its title, back to where you were.
- **Seven places on the left**: Home, Models, Gallery, Workflows, Prompts, Poses and the AI workbench, the same for everybody, with nothing to pin any more. "More" is gone and no function with it; each is on the page where you need it: Characters, Combos and Saves are tabs at the top of Workflows, Model Check is a button there, Scan models is at the top of Models, Current node comes with the node you select, and the activity is at the foot of Home. With Anomalous_TTS installed, Voices comes last. The keys 1–7 follow the new order. What you had pinned no longer applies.
- **The Models page gives its room to the models**: two rows of buttons above the cards instead of four, so 14 whole cards fit on a screen where 7 did. Tidy and Sources are tabs at the top of the page; the types you seldom browse (VAE, CLIP, upscalers…) are under Other; the row of Civitai tags (anime, style…) is gone from the page and waits in Filter, Fill in tags with it; Open all versions and Show file names are in Display.
- **Model names you can read**: a card's name takes two lines. A leading "[Anima]" that only repeats the base model's badge is left out, and names sort by what follows it; the full name and the file name show when you point at it. Display only: no file and no name of yours is changed.
- **No model types among the tags**: the Civitai tags in Filter leave out words that only repeat the type or the base model (anima, krea 2, lora, moss image); the page has buttons for those. Typing in the tag search still finds them.
- **The covers on the scan page no longer turn into one grey sheet**: with the shield on, a covered picture is left out and the next one takes its place; when all are covered, the row folds away. A model whose cover you hid, blurred or set to never show is no longer pictured there or in the list for picking models to scan either.
- **Empty folders stay out of the way**: the folder list leaves out folders with no model in them; one line at its foot shows them. The folders are all still there.
- **"Fetch tags" tells a missing model from a lost connection**: Models that Civitai has deleted or taken down are now said to be no longer there and leave the button's count. "Unreachable" is said only when it is; when one Civitai address does not answer, the other is tried.
- **A calmer Home**: The other tools are on their own pages and no longer listed twice; "Run my preset" moved to the Workflows page.
- **The AI workbench is a place to work now**: Your tasks at the left, the conversation at the right, as in a chat app. Press a task and it opens right there; AMB's window no longer closes and jumps to the canvas. To watch the canvas, press "Beside the canvas" and the same task goes on there; the bigger button brings it back. Tasks are sorted by day, each with a small picture, and can be found by name. The separate full screen is gone: this page does its job.
- **The AI goes on by itself when the run is done (yours to turn on)**: choose "AI comes back" in the AI workbench's "Ask first → Each setting → Waiting for runs". The AI says it is running and ends its turn; when the pictures are there its own app wakes it and it looks at them, with nothing for you to copy over and nothing spent while it waits. Tried with Claude Code and Antigravity; for an app that does not wake, "Copy a nudge" is there after a minute and a half. The default is still that you tell it.
- **"Each setting" is in three groups**: thirteen settings in one long column are now "What to ask me first", "How it waits" and "Canvas and privacy"; none is gone.
- **Whether the AI knows of a finished run is said**: after a run it did not wait for, the line went on saying "The AI is thinking of the next step", and the nudge came two minutes later. Now it says "The run is over; the AI does not know yet", with "Copy a nudge" beside it. Runs of more than half an hour are followed to their end too; it used to stop at thirty minutes.
- **Start a task without knowing what to write**: There was one empty box, and what an AI can do was hidden. Now eight small cards under it say so: draw what I describe, change a picture, enlarge and sharpen, more like this one, run a batch of my workflows, ask about my models, voice a script, draw privately. Press one and the sentence is written for you to change. Your newest pictures stand in a row, one press to bring along. "My models and workflows" in the box says from the start which model, LoRA, combo or workflow of yours to use.
- **One press to give the AI something**: In "Materials for the AI" a press on a card takes it along and another puts it back: no small circle to find. The column at the right lists what is going, each with a line for what the AI should do with it; "Details" shows a thing in full. Models go by name, not by file, and a workflow has the cover it has on the Workflows page.
- **A workflow opens on its pictures, then which preset**: Read and Values look alike now. The pictures are at the left and stay there while you scroll; at the right the presets come first, each a small card with a picture it made and what it changes in words, such as "1344×768" or "Steps 12", so you need not open each to find out. Press one and the pictures, models, values and prompts follow it, changes in orange. The button at the top follows too: "Open “Ink” in a new canvas" opens the workflow with those values in one press. Read shows the prompts at last, each copied with one press.
- **The versions page shows which one was good**: it used to say only “Workflow or its default values updated”, without a picture, and comparing gave a wall of raw fields. Now each version is a card: a picture it made, when, and what was changed then (steps 35 to 28, another LoRA, words added to the prompt, a new node). Press one: its pictures at the left, and what putting it back would change. Open it on a new canvas to have a look, or put it back; how the workflow is now is kept as a version first. A model file that only moved or was renamed is said as that, not as another model (as likely the same, where an old record has only the name Civitai has it under), and a version that would lack a model says so before you put it back. The second list of versions folded away in the edit window is gone.
- **Change a workflow and save it back**: Open a saved workflow on the canvas and change something: a bar comes up under it with what you changed. "Save back", "Save as one more preset" or "Discard", one press each; open the list to take back only one of them. It used to be edit, load on the canvas, come back and update, and whoever forgot had a second copy. Nothing changed, no bar; nothing pressed, nothing saved.
- **Change a workflow right on its page**: no canvas and no edit page needed. In Values and Reading, press the steps and type; "Change" beside a model picks another one, and a newer version on this computer is mentioned. The same bar comes up at the bottom: "Save back", "Save as one more preset", "Discard", and "Try one picture" first, from the same seed, with before and after one above the other. Unsaved changes are still there when you come back. Swapping out a model that has made pictures asks whether you still want it; filling in a model an imported workflow lacks does not ask.
- **Compare: see which values are better**: a workflow's page has "Compare". Change two things and it makes four pictures from the same seed: as it was, each change alone, and all changes, side by side with only what differs written over them, so you see which change did it. Saved presets can be compared too. It says how many pictures it will make, starts only when pressed, and never makes one twice. Afraid of favouring your own? "Two at a time" shows pairs without saying which is which; you pick, and hear at the end. "Use this one" keeps the winner.
- **Pictures are found whichever node holds the seed**: only the KSampler's own seed was known. A workflow with its seed elsewhere (RandomNoise, as Flux workflows have it, rgthree's Seed, the online image nodes) counted as other values after every run, so its page said no picture had been made, and saving back kept versions that differed by the seed alone. All of them are known now, pictures made before are found too, and nothing has to be saved again.
- **Workflows with subgraphs work like any other**: about a third of ComfyUI's own examples pack nodes into one. Saved in AMB, such a workflow failed to open on the canvas; a value changed inside the subgraph was missed by presets, versions, the save bar and the parameter comparison, and opening a preset left what was inside as it was. All of it counts now, and the ones saved before open without being saved again.
- **The Prompts page shows the model's word packs**: the words to add open at "This model": every pack of the main model and the LoRAs on the canvas, one press to add it, another to take it out, its words framed in the box. The main model's packs were not on this page before, and a LoRA showed one only. A model without a pack gets one with "+ Pack". Your saved prompts and the common ones are a tab each instead of one long list.
- **A frame says which pack words are from**: in a prompt box the words of one pack stand in one frame with the pack's name, the model's name and its cover; your own packs by the name you gave, a model's own words as "Triggers". The × on the frame takes the whole pack out; each word can still be changed or removed by itself. Remove one and the frame stays, saying "1 missing, add", and a press puts it back where it was. A pack short of one word used not to be recognised at all.
- **Covers show whose words are in the prompt**: in a narrow window or docked beside the canvas, one row of covers stays under the prompt boxes, each with the pack that is in named under it: a green tick on those whose words are in, "Not in", "No pack" and "Words left" on the others; a press opens that model's packs, another folds them. That place used to stay open and take almost half the height.
- **Trigger words kept apart**: when Civitai lists several whole prompts as a model's trigger words, each is a set of its own on the Prompts page. They used to be one set that put them all in at once. Words in brackets, such as "(red hair, long hair:1.2)", are recognised once they are in; they used to stay "not added".
- **Much more room to write on the Prompts page**: the box comes first and fills the page, its words are larger. Typing goes on right after the last tag, Enter adds it, and words left typed are added when you leave the box, so none is missing. While Chinese is being translated, the box says so. The empty dashed area under the tags is gone. The words to add are at the right, or one row under the boxes when docked beside the canvas or in a narrow window, where the boxes have the whole width. Tags or text, meanings, translation and Undo are one line now.
- **Positive and negative together**: picking a prompt node used to show that node only. Now both boxes of the same sampler are there, positive first, each with its node's number, and Undo covers both. In a job sheet a pressed word pack also brings the positive box into view.
- **A calmer Current node, and saved prompts in it**: the node's name and place come first, then only what that node can use. A prompt node lists the prompts you saved, those of the Prompts page too, with their words: from the first that differs from now, the ones it has already in grey; "Use this one" puts one in, with Undo. The cards used to say only "1 value changed". A model node has a larger cover with Change model, Model page and Add a LoRA beside it. It follows the canvas: change the prompt or the model there and it shows here, no refresh button.
- **Move a whole arm of a skeleton at once**: beside the figure is a column of parts: whole body, head, upper body, each arm and leg. Press one to choose it all; drag the box to move, the knob to turn, a corner to size. Shift-click, or drag a box with Shift, to choose joints of your own.
- **Skeletons with another build**: AMB's own are of ordinary build, which makes a small character taller and a burly one thinner. "Build" in the pose editor has "As drawn", "Long legs", "Anime girl", "Small" and "Big", with sliders for legs, shoulders, hips, head and height; the pose stays, and hands on hips or held stay where they were. In our own pictures SDXL with the anime pose model (NoobAI OpenPose) followed the height and the shoulders but not the length of the legs; with Anima the character decides, not the skeleton. Two people can each have their own. "Use for every pose" brings all of AMB's own poses in it and leaves your saved ones alone.
- **Poses hold better on anime models**: on Illustrious, AMB used to take the general SDXL pose model first, which in our pictures let even a raised arm go. The NoobAI pose model now comes first when it is installed, else the same one as before; a model you chose yourself stays.
- **Legs that come down again**: a knee pulled up to the chest often stuck half way down, because the shin went along with it and a smaller figure had an edge round it that nobody saw. The foot or hand now stays about where it is while you drag a knee or elbow, a smaller figure reaches all over the picture, and a foot pulled up high keeps its knee out of the way of the body.
- **Whether a pose is saved is plain to see**: its name is at the top, typed over in place, with "Not saved" or "Saved" beside it and one button to save (Ctrl+S too). No form, and you go on where you were. A changed pose can be saved from the list as well.
- **Take a skeleton back off the canvas**: right-click its picture and choose "Edit this pose", or press "Edit the canvas's" in the control library. The change goes back into the same node, wires kept, even when the pose it came from has been deleted.
- **A new skeleton of your own**: "New skeleton" in the control library opens someone standing, to pose from scratch.
- **The grey figure can be switched off**: "Body" hides it on the cards, the large picture and the editor alike, and stays that way.
- **No heavier after a day**: every visit to Home and Combos left the page before it in memory. It is let go now.
- **A damaged settings file no longer loses what is in it**: when it could not be read (power cut while saving, a comma too many in a hand edit), AMB took it for empty, and saving any one setting wiped the Civitai key, the translation key, the proxy and the folder settings. The damaged file is now kept beside the new one and you are told its name. The same goes for the activity record, the usage record and the AI's switches.
- **Renaming a model's file never stops half way**: when a cover or notes already had the new name, the model was renamed and its own cover and notes stayed behind under the old one. AMB now looks first: the model, its cover and its notes are renamed together, or nothing is, and you are told which file is in the way. Of two models with one name (.safetensors and .gguf), renaming one leaves both with their cover and notes. Changing only upper and lower case works too.
- **Renaming files during a scan leaves other models alone** (that switch is off unless you turn it on): a cover or notes another model had under the new name were written over, and when Civitai's name differed from yours in upper and lower case alone, the model was taken for a copy of itself and sent to the Recycle Bin. A name in use now means no rename, and the result says so. Each rename is written down at once, so a scan stopped half way can be undone, and undoing never writes over a newer file.
- **A video cover stops when you can't see it**: going from a model's details to the Gallery or Home, or opening the editor or the model's outputs, left the video playing behind, with its sound. Now it stops, and goes on where it was when you come back; one you paused yourself stays paused. The cover in Current node has a play and pause button: it rests on its first frame and plays while the pointer is on it (with Settings → Video covers on "Always play" it still plays by itself). Covers in the editor and in Fetch from a link also play only under the pointer.
- **The way back is at the top left**: all of a model's outputs, choosing a cover from the gallery and the large picture each have "← Back" there. The outputs no longer cover the icon rail and go by the model's name, not its file's; the green bar for choosing a cover is now "← Back to editing".
- **Folding the folder list leaves no gap**: on the Models and Voice-over pages its room stayed empty; the page takes it now.
- **The skeleton library reads at a glance, and one pick makes a picture**: every skeleton is drawn on a grey figure, so you see who sits, who stands and where the hands are (the figure is only for you; it never gets into a picture). Click one, and a column on the right has it large with what you can do, no more looking for a button at the bottom of the page. The short way is "Write a line and draw": say what to draw, and the person takes that pose, the control model wired for you, with nothing on the canvas; a pose you changed and a depth map work the same. For the canvas, the button first says what it will do there. Pressing a chosen card again keeps it, and the arrow keys look through them. With no control model on this computer yet, it takes you to one.
- **Dragging a skeleton no longer bends it out of shape**: in the Control Library's pose editor, pulling the neck, a shoulder or an elbow used to stretch the bones. They keep their length now, and every joint moves as a body does: the hips crouch and get up with the feet where they stand, the neck bends the waist, the head tilts as one piece as far as a neck goes, and a shoulder pulled inwards turns the body. For a hand reaching at the viewer, **Pull freely** moves just the point you drag. **Even out** gives stretched bones a normal length again and keeps the pose; it can be undone.
- **ComfyUI opens sooner**: its page used to wait until AMB had read every model's information, over 5 seconds with 3,000 models. Now the page comes first and AMB reads behind it.
- **Missing nodes are named**: Model Check looked only at models, and with all of them there it said the workflow can run, even without the nodes it needs. It now says both apart and lists each missing node with a way to get it ("Find in Manager"). The workflow page names them too, with no hovering; one missing model that two nodes use counts once.
- **Values you can read at a glance**: One row for each node, the node at the left and its values at the right, lined up, instead of boxes of all sizes. They go by plain names: Steps, Scale, Batch, not steps, scale_by, batch_size. A seed says whether it is new every run or fixed. Whether a prompt is the positive or the negative one is set right on it. The page for a new preset speaks the same way.
- **The copy button stays**: On the Workflows page its small icon was gone after one press; now it comes back.
- **A finished task goes on**: write under it what to change, send it, and one press opens an AI app that goes on with it. Any AI app will do: the line names the task, and what you just wrote reaches it. The same card comes when an AI has gone quiet halfway.
- **Pictures whole, words once**: pictures in the conversation keep their shape instead of being cut square. A question stands once, over its answers, and the AI's summary no longer shows again the pictures right above it.
- **The desktop window stays**: Opening AMB's window used to close it. Now it stays over your other apps while you use AMB, and a task started in AMB's window gets both: the page and the small window.
- **The AI's marks on pictures have their colours back**: Red, green, blue, yellow and purple marks had all lost their colour.
- **Hand to AI, one box for everything**: Hand over a model, a picture, a workflow, a combo, the canvas or an error and it always lands in the same box: the thing as a small chip, a sentence ready to change, nothing sent until you press Enter. If the AI is busy with a task, **Hand it over** adds it to that one. The six starter cards on the AI page and their forms are down to the three that need more than a box: what to build from, private pictures and voicing a script. Everything else starts with one sentence.
- **Open your AI app in one press**: After handing something over, press "Open Claude", "Open Codex", "Open Antigravity" or "Open OpenCode": the app comes up on a new conversation with the line already in it, and you press Send. No more copying, looking for the window and pasting. Only the apps on your computer are shown, the one you used last first. From then on it comes up by itself with the next thing you hand over; untick that if you would rather not. "Connect an AI" has the same buttons, and now how to add Antigravity, OpenCode and DeepSeek Harness by hand. For any other AI app, copy the line as before.
- **A tick that did nothing is gone**: Pictures from the AI had a "tick two to compare" in the corner, but the bar it belonged to was long gone. To compare settings, press ⇄ on the picture.
- **AI ways & notes, clear at a glance**: Open a way and a row of small drawings shows what you give it, what happens and what comes out; all 28 ways have one. Under them: when to use it, what lands on the canvas, and a sentence to say to the AI, ready to copy. They are sketches, not real results.
- **A library cut into cards, found by what went wrong**: Install prompt-craft in "AI ways & notes → Prompt notes" and it is cut into more than four hundred cards by itself, in groups: when a picture went wrong, people, action, composition, light, colour, materials, places, styles, posters, wording, and from a picture back to words. Each says in plain Chinese when to read it. The AI says what it wants to draw or what went wrong and gets the few cards that fit, instead of choosing among 39 long chapters; cards only for MOSS are left out on other models. Press "Look through it" to browse and search them yourself, press an English sentence to copy it, or press "Let the AI try it". Where AMB tried a card and found a trap, a note stands before the text: copying one opening template, for example, turned a picture black and white. The author's text is unchanged, and it is cut only on your own computer.
- **Read a card before you add it**: Every card unfolds to its whole text, which is exactly what the AI gets.
- **Drafts in the Control Library: settle the composition first**: No drawing skills needed. The AI draws a draft, you look and say "a bigger umbrella" or "put her on the left", and it draws another until you like it; no earlier one is lost. If you do draw, drop in an SVG or a picture exported from Photoshop or any other program. Before your first draft, the page shows in two small drawings what a draft is for, with three cards to start from: let the AI draw one, use your own picture, or build the shot in 3D.
- **One press onto the canvas**: Most models paint over the draft. MOSS can also be shown it as a reference: it paints afresh with the draft in view, and the place of each thing is written into the prompt for you. It is all ordinary nodes, and one Ctrl+Z takes it back.
- **Anomalous Stage: the AI builds the shot in 3D (optional)**: [Anomalous Stage](https://github.com/DemonGatanjieu/Anomalous_Stage) is a free, open-source program of its own. The AI builds a shot from grey figures and blocks, and the grey view, its boxes and masks, the depth map and the skeleton arrive in AMB together. The AI can draw props right on it, even behind a person. Press **Anomalous Stage** at the top right of the Drafts tab and send your AI the sentence there: it installs and connects it, and the window turns green with the first scene. Without it everything else works as before.
- **When the AI asks about a picture, the small card on the canvas shows it**: Folded, it used to show only the question. Now the picture is under it, opens large on a press, and you can write right there what to change.
- **You can see which cards the AI read**: The co-pilot names them, and under each picture there is a line with the cards read before it was drawn. Rest on a name for a preview, press it for the whole text, and turn a wrong one off right there. Before, it only said that the AI had looked at ways to make pictures.
- **The AI is better at composing with MOSS**: It writes full words first, every thing with its colour, then gives each a box: the steadiest way we found. A small fault is repainted locally with the same model; a thing too many or a flat picture is drawn again. 3D scenes and SVG drafts stay, marked Beta: mainly for the boxes measured from them, or for a pose words cannot say. A draft given to MOSS is now its reference by default, not its base.
- **A new tried card, composing with MOSS**: Boxes, a grey 3D reference, props drawn in their real colours and a colour draft as the base: what each one controls, how to wire it and how to combine them. The Anima card now also says how to compose from a draft. Add it under **AI ways & notes → Prompt notes**; if you added the Anima or MOSS poster card before, remove it and add it again for the new text.
- **A shorter README, and a handbook**: The README now says what AMB is, how to install it and what it does for you, with new pictures. Every page in detail is in the [handbook](docs/guides/handbook.en.md), which a connected AI reads too.

## v1.70.0 (Control Library, Prompt Notes & MOSS Support) — 2026-12-21

- **「姿势骨架库」变成「控制素材库」，多了深度图**：顶上两个标签「姿势」「深度」，用法一样：搜索、拖进画布、原地换图、一键接好控制、存为搭配、删除进回收站。深度图会自动接上核验过的 Depth ControlNet、Union 或 Anima LLLite，底模对不上就不接。
- **从图片里提取姿势和深度图**：选一张、拖进来或粘贴都行；图库右键和画布「加载图像」右键也有「提取为可编辑姿势」「提取深度图入库」。在后台单独跑，不动你的画布，能取消。第一次要下载模型会先问你，写明大小；缺节点包会告诉你装哪个。
- **跑过的结果直接收**：姿势或深度节点跑完后，右键「结果收进控制素材库」，不用再跑一遍。
- **提取方式能换成自己的**：点「提取方式」，把自带的放到新画布上改好、存成工作流，再选它就行。
- **姿势编辑器能垫原图、能改多个人**：提取来的姿势下面垫着半透明原图，也能自己选一张图照着摆；原图只在编辑时看得到，不会存进姿势。「人物」里能加人、删人（1–8 人），也能把其中一个人整个移动、缩放。新增四个双人姿势：背靠背、拥抱、一坐一站、面对面。
- **导入更宽容**：关节稍微出画（1% 以内）会贴回边上，不再整份读不进来；人太多时留最大的 8 个并告诉你。
- **遮挡跟着走**：从你设了「模糊」或「不显示」的图里提取的素材一样遮着，「不显示」的 AI 也看不到。
- **AI 也能用你的深度图**：和姿势一样按名字找、放上画布并接好；隐私任务看不到个人素材。工具数量不变。
- **安全盾第 4 行「手动遮挡」说清楚了**：三个按钮改成「全显示」「全模糊」「按设定」，鼠标停上去各有一句说明，不再和上面三行撞词。效果没变。
- **修复**：在姿势编辑里按 Ctrl+Z，画布不再跟着悄悄退一步。
- **自己的卡片和资料包**：把想让 AI 记住的经验写成一个文本文件，放进卡片文件夹，AI 就能用；删掉文件就没了。在「AI 能力与经验 → 写词与经验」里，每张都有自己的开关。还能一键添加两张 AMB 实测卡（Anima 的补光和 3D 配合、MOSS 的海报文字）和推荐的 prompt-craft 资料库（作者 Luxvanyu，MIT）：你点了确认才下载，只留文字，能更新，也能彻底移除。卡片只给对应的模型用，不会串；隐私任务不读。用法见 `docs/guides/cards.md`。
- **「AI 能用的出图方法」改叫「AI 能力与经验」，一眼就懂**：分成「出图方法」「写词与经验」两个标签，各有一行话告诉你平时不用管。左边只有名字，点哪个右边才说哪个；怎么搭的、实测数据收在「更多」里。出图方法收成四类，「控姿势与构图」旁边能直接打开控制素材库；「写词与经验」先给你看能一键放进来的实测卡，自己写卡放到最下面。「管理」改叫「批量开关」。
- **四个容易搞混的出图方法改了名**：「从照片提姿势来画」「用现成骨架画」「从照片提深度来画」「用现成深度图画」，一看就知道要准备什么。用法没变。
- **配齐同风格小插画和列表小图标**：新增 14 张透明底柔和蓝绿黄圆角贴纸，装进「出图方法」「写词与经验」「深度库空页」和「提取方式」；左边列表每行加上了对应的类别小图标，深浅色都清楚、扫一眼就能分清。
- **AI 认识 MOSS-Image**：知道它要哪两个配套文件，6 GB 显卡怎么省显存，以及 MOSS 控制 LoRA 选法（深度控制力极强，适合照片或穿衣精模；简模人物优先用骨架控制 LoRA）；Anima 用深度图加骨架、给每个人加遮罩时怎么接，也会提醒。

- **Pose Library is now Control Library, with depth maps**: Two tabs, **Pose** and **Depth**, that work the same way: search, drag onto the canvas, swap in place, wire the control in one press, save as a combo, delete to the recycle bin. Depth maps wire themselves to a verified depth ControlNet, Union or Anima LLLite, and only for the matching base model.
- **Read a pose or a depth map out of a picture**: Choose, drop or paste one, or right-click a Gallery picture or a Load Image node. It runs by itself in the background, never touches your canvas and can be cancelled. Before a first-time model download it asks and gives the size; a missing node pack is named.
- **Keep a result you already have**: Right-click a pose or depth node that has run to keep its result in the library, with no new run.
- **Read pictures your own way**: Under **How it reads**, open the built-in one on a new canvas, change it, save it as a workflow and choose it.
- **The pose editor traces and handles several people**: The picture a pose was read from lies see-through under the figure, or choose one of your own to pose after; it is only seen while editing and never saved in the pose. **People** adds and deletes people (1 to 8) and moves or scales one of them as a whole. Four more two-person poses: back to back, embrace, one seated and one standing, face to face.
- **More forgiving imports**: Joints up to 1% outside the picture go back to its edge instead of failing the whole file; of too many people, the 8 largest are kept and you are told.
- **Covers carry over**: What you read from a picture set to **Blur** or **Never show** stays covered, and the AI never sees the latter.
- **The AI can use your depth maps**: Found by name, placed and wired like poses; private tasks do not see personal ones. The number of tools stays the same.
- **Safety Shield row 4, Manual rules, is clearer**: Its buttons now read **Show all**, **Blur all** and **Apply rules**, each with a line saying what it does when you point at it. They work as before.
- **Fixed**: Ctrl+Z in the pose editor no longer takes back a step of the canvas behind it.
- **Your own cards and packs**: Write what the AI should remember in a text file, put it in the card folder and the AI can use it; delete the file and it is gone. Each has its own switch under **AI ways & notes → Prompt notes**. Two cards from AMB's own tests (light and 3D scenes for Anima, posters with text for MOSS) and the recommended prompt-craft library (by Luxvanyu, MIT) can be added with a press: it downloads only after you confirm, keeps only the text, and can be updated or removed completely. A card for one model is not given on another; private tasks read none. See `docs/guides/cards.md`.
- **Ways the AI may use is now AI ways & notes, and easier to take in**: Two tabs, **Ways** and **Prompt notes**, each with a line saying nothing here needs doing. Only the name you press tells about itself, with how it is built and how it was tried under **More**. The ways stand in four groups, with the Control Library one press away beside **Pose & layout**; **Prompt notes** starts with tested cards you can add in one press, and writing your own is at the bottom. **Manage** is now **Switches**.
- **Four ways that were easy to mix up have new names**: **Pose from a photo**, **Use a saved skeleton**, **Depth from a photo** and **Use a saved depth map** say what you need to have ready. They work as before.
- **Matching flat illustrations and list icons**: Added 14 transparent soft blue, teal and yellow rounded stickers across **Ways**, **Prompt notes**, the empty **Depth** library and **How it reads**, plus quiet category icons on the list rows so everything reads clearly in dark and light themes.
- **The AI knows MOSS-Image**: which two files go with it, how to spare a 6 GB card, and MOSS Control LoRA selection (depth LoRA follows contours strictly — great for real photos or detailed clothed 3D models; prefer the pose LoRA for bare 3D mannequins); for Anima, how to connect a depth map with a skeleton and a mask per person.

## v1.69.2 (AI Start Page, Speed & Safety Shield Polish) — 2026-12-20

- **副驾驶起手页重排：先给输入框，再给提示**：打开就能写、拖图、粘贴截图、回车发出。还没有 AI 接过任务的人，框下面看到“先试一次”“照我说的出图”“改一张图”等起手方式，每行带一句现成的话；用过以后只剩输入框、照着眼前画布的几个小按钮和「接着做」。
- **打 `/` 选起手方式**：框里打 `/`（中文键盘的 `、` 也行）或点「起手方式」，中文英文都能搜，上下键选、回车用、Esc 关，上次用过的排第一。选中的起手方式会跟着话一起发出去：“照我说的出图”“改一张图”这些在新标签页里做，开着的画布不动。
- **看着画布给建议**：画布刚出错时第一个是「修刚出的错」，跑不起来被拒绝的（缺模型、没接线）也算；画布上有图时是「放大这张」「改这张」「再出 4 张」，自动带上最新那张图。只在页面里看，不改画布；隐私模式开着时不把报错原话写进去。画布上的小卡片用同一套建议。
- **AI 页**：一个任务都没有时直接显示六张起手卡；有任务以后，从「在画布旁开个新任务」旁边的小箭头打开。每张卡直接写明它保证什么。
- **「第一张图，跟着做」**：第一次用 AI 的人，起手页上多一张四步小卡：连上 AI、说一句、贴给 AI、看图。一次只说眼前这一步，做完自己打勾，随时能跳过，第一张图出来后就不再出现。六步的介绍不再盖住第一个任务，改到出图以后。
- **新手模式**：审查面板（Ctrl+Shift+Alt+G）最上面，整个 AMB 换成刚装好的样子，连 AI 也是假的：点一下走一步，不用真的开 AI 就能从连接一直走到第一张图。退出后你的设置、任务和画布原样恢复。面板会自己让开输入框。
- **修复**：起手页上任务有新消息时不再整页重画，打到一半的字和光标都留在原处。
- **隐私、沙盒、遮罩与稳定性加固**：隐藏 LoRA 的自定义词包（`user_prompt_words` / `user_word_packs`）纳入脱敏封存；补齐 MCP `move_model` 沙盒守卫与用量账本跨沙盒写保护（含世代串行刷盘）；`get_model(recent_outputs=true)`、模型详情「兼容模型」及图库大图查看器全面遵守「不显示 / 护盾」遮罩并防止提前请求原图或 XSS 拼接，详情页补齐请求取消与监听器清理、图库补齐计数空值守卫；修复 Windows 跨盘扫库崩溃与软链模型 sidecar 缓存不失效，预览尺寸读取移出事件循环并支持非 PNG 图头，视频首帧抽取改为带超时的隔离低优先级子进程；补齐 `model_edit_lock` 与畸形 `Host`/`Origin` 安全拒绝。
- **AI 起手页与新手模式打磨**：新手模式与工作台演练互为排斥并去除沙箱新任务的演练标记，避免浮卡误判；`/` 起手菜单在矮视口自动向上翻转（`.is-up`）并限制高度，全处输入框补齐中文输入法 `keyCode === 229` 防误发；隔离无归属画布报错防止跨标签串台，浮卡关闭时自动释放画布观察定时器；提升暗色次级文字与亮色琥珀警示的 WCAG AA 对比度（≥ 4.5:1），适配窄浮卡 4 步进度条与 `+` 菜单滚屏，新人首屏默认折叠多余起手行，浮卡起手页对齐副驾驶支持仅附件发送与简洁隐私开关，并统一中英文术语。
- **首屏加载提速**：后端新增 `GET /anomalous/styles.css` 按 `web/styles.css` 顺序在内存合并 87 个样式表为单次带 ETag / `304` 校验的响应（保留原路径兜底与实时改完即生效，并修正 5 条相对资源地址）；将 `browser.js` 与 `ui_browser_navigation.js` 中的音频、扫描、提示词工坊、医生、图库查看器、模型编辑、配方与笔记本等非首屏重模块改为带竞争取消与关闭零加载守卫的按需动态 `import()`（`browser.js` 直接静态导入 43 → 23）。
- **架构收口与防膨胀**：预拆 5 个触及 600 行上限的核心模块（`backup.py` → `backup_routes.py`、`mcp_tools.py` → `mcp_tool_registry.py`、`ai_tasks.py` → `ai_task_results.py`、`ui_tts_import.js` → `ui_tts_import_flow.js`、`ui_copilot.js` → `ui_copilot_sync.js`，MCP 工具数保持 52 不变）；新增 `app_graph_hook.js` 统一 `app.loadGraphData` 单一订阅钩子，防止沙箱与记录互相覆盖；在 `ui_dom.js` 增加 `el()`/`button()` 空值安全辅助函数并清理 `ui_notebook_editor.js` 冗余语言回退与 `innerHTML`；结构门禁 `check_structure.mjs` 新增 CSS 600 行棘轮与架构文档反向死链校验（并修正 `frontend.md` 过时引用）。
- **原生引擎多核批处理隔离通道**：`amb-engine` 新增独立 `bulk` NDJSON 管道通道（不阻塞默认前台查询）与 4 MiB 单帧上限；新增多核 `gallery_facts` 与 `folder_trees` 原生算子（含 `.amb` 跳过、联接与循环防护），引擎缺失或不支持算子时自动透明回退到 Python 实现。
- **修复图库模糊跳回顶部与提示条遮挡右上角按钮**：单图「模糊 / 取消模糊」改为原地局部更新（不重载图库、不闪屏、不跳滚动条），隐藏或标签变更引发的 `keepScroll` 重载也会自动续载至当前已浏览页数并恢复 `scrollTop`；操作提示条移至底部居中（`.anomalous-mixer-toast` 及保留搭配提示同步适配窄屏），避免遮挡右上角关闭/护盾/筛选/多选按钮，连点即时替换不堆叠，默认时长缩短为 1.8s / 3.6s（移开鼠标 1.2s 收起）并在带操作提示上提供 `×` 关闭与聚焦暂停。
- **图库遮挡精简为两档、按页面区分盾牌文案、固定右对齐弹窗 & 修复盾牌/管理规则闪屏**：图库右键、多选栏与「手动遮挡」页精简为「模糊 / 不显示」两档（模型库保留「模糊 / 藏封面 / 不显示」三档），消除图库「隐藏」与「不显示」的重叠并让所有藏起来的图统一在盾牌右下角「不显示的 · N」找回，旧版图库「隐藏」记录自动按「不显示」兼容；安全等级继续全站共用，但弹窗按当前页面显示对应文案（模型页「藏封面」、图库页「不显示」、设置页「屏蔽」），且盾牌浮层固定右对齐按钮展开（`align: 'end'`）不再左右跳动；打开「管理规则」触发的无变化 `loadVeils(true)` 不再派发变更事件闪刷列表；切换安全等级若服务端筛选结果不变（如关闭 ↔ 轻度、自定义显示 ↔ 模糊），直接在原地复用缓存分级重算遮罩，不重载图库也不重新请求分级；需要重载时先拉齐所有已浏览页再原子替换 DOM，并按可见卡片锚点恢复滚动位置（快速连续切换也不会丢失页数与滚动位置）。
- **安全盾新增第 4 行「手动遮挡」（仅影响自己界面，AI 仍严格看不到）、「不显示」视图彻底隔离 & 筛选体检修复**：安全等级面板新增第 4 行「手动遮挡」（关闭：自己界面全显方便使用；轻度：模糊可偷看；标准：按设定生效；绿色：全部屏蔽不可偷看；自定义：单独选），后端 `hidden_model` / `hidden_output` 保持原样，AI/MCP 工具始终看不到手动「不显示」的模型和图片（远端设备也不能通过 `include_hidden` 或 `/anomalous/gone_models` 查看隐藏项）；在「关闭」档添加手动遮挡时会提示并附「切到标准」快捷按钮。模型页与图库页的「不显示」视图彻底隔离：进出自动暂存/恢复正常页搜索、标签、底模与筛选条件，顶部增加醒目横幅与「返回正常列表」按钮；模型页新增跨分类 `/anomalous/gone_models` 接口与分类筛选条，不再因切到空分类被静默踢出或找不到入口，正常页其他分类芯片与侧栏文件夹数量扣掉隐藏模型不再穿帮，切到「绿色」立即退出模型「不显示」视图。顺手修复图库「不显示」按分级筛会吞图、多选模式点模糊图正中间误偷看、切「绿色」丢失第 2 页滚动位置、标签统计缓存不随手动遮挡失效、模型搜索/筛选空状态缺清除按钮、模型页搜索补齐备注与版本名、图库搜索支持匹配子文件夹名、节点选模型弹窗接口报错误放行、以及图库「手动遮挡」页补充“只匹配我的标签，不匹配提示词”说明（新增 `ui_model_gone.js` 与 `83-shield-gone.css`）。

- **The co-pilot's start page puts the box first**: Type, drop a picture, paste a screenshot and press Enter right away. If no AI has ever taken a task, the starters (**Try it once**, **Draw what I describe**, **Change a picture**…) come under the box, each with a ready sentence. After that the page is only the box, a few suggestions for the canvas in front and **Go on with**.
- **Type `/` for the starters**: Type `/` in the box (`、` on a Chinese keyboard works too) or press **Starters**; search in English or Chinese, arrows to move, Enter to take, Esc to close, the last one used on top. The starter travels with your words: **Draw what I describe** and the like work on a new tab and leave your open canvas alone.
- **Suggestions that fit the canvas**: Right after a failure the first one is **Fix what just failed**, runs ComfyUI refused (a missing model, an input nothing feeds) included; with a picture on the canvas they are **Enlarge this picture**, **Change this picture** and **Make 4 more**, the newest picture attached for you. It only looks at the page and changes nothing on the canvas, and in privacy mode the error text is not quoted. The small card on the canvas offers the same.
- **AI page**: With no task yet it shows the six starter cards; after that they open from the small arrow beside **New task beside the canvas**. Each card says what it makes sure of.
- **Your first picture, step by step**: Someone new to the AI gets a small four-step card on the start page: **Connect**, **Say it**, **Paste it**, **See it**. It only says the step you are on, ticks itself, can be skipped at any time and is gone after the first picture. The six-step introduction no longer covers the first task; it comes after the picture.
- **Newcomer mode**: At the top of the review panel (Ctrl+Shift+Alt+G), it shows AMB as if just installed, now with a pretend AI: one press per step takes you from connecting to the first picture with no real AI running. Leaving puts your settings, tasks and canvas back. The panel steps aside from the box by itself.
- **Fixed**: News about a task no longer redraws the start page, so half-typed words and the caret stay put.
- **Privacy, sandbox, veil & reliability hardening**: Sealed custom word packs (`user_prompt_words` / `user_word_packs`) on hidden LoRAs; enforced sandbox guards on MCP `move_model` and serialized usage-ledger writes across sandbox switches to prevent cross-store overwrites; applied hidden-media veil guards across `get_model(recent_outputs=true)`, model-detail compatible models (also replacing `innerHTML` with safe DOM, abortable fetch and listener cleanup), and the gallery lightbox viewer (preventing eager fetches under `hide`/`sfw`), plus null guards on gallery search counters; fixed Windows cross-drive scan crashes and symlink sidecar cache staleness, moved output-preview header probing off the event loop (with non-PNG header parsing), isolated video poster extraction with a timeout, and added `model_edit_lock` plus malformed `Host`/`Origin` guards.
- **AI start page & newcomer mode polish**: Made newcomer mode and workbench rehearsal mutually exclusive and dropped the `_preview` tag from sandbox-created tasks so the floating card treats them normally; flipped the `/` starter menu upward (`.is-up`) with real max-height on short viewports and added `keyCode === 229` IME guards across send handlers; stopped unattributed canvas errors from leaking across named tabs and released floating-start canvas observers on unmount; raised dark-theme muted copy and light-theme amber warning contrast to WCAG AA (≥ 4.5:1), adapted the 4-step progress strip for narrow floating cards and constrained the `+` menu height, folded extra starter rows on newcomer first view, aligned the floating start card's attachments and compact privacy switch with the co-pilot, and unified bilingual terminology.
- **Faster cold start**: Added zero-build, mtime-cached `GET /anomalous/styles.css` to concatenate all 87 stylesheets listed in `web/styles.css` into one ETag/`304`-validated response (with safe relative asset URL rewriting and automatic fallback to `web/styles.css`), and converted heavy non-initial modules (audio/scripts, scan, prompt studio, doctor, gallery viewer, model editor, recipes, notebooks) in `browser.js` and `ui_browser_navigation.js` to cached dynamic `import()` loaders with stale-switch cancellation and zero-import `close()` cleanup (`browser.js` direct static imports: 43 → 23).
- **Architecture hardening & guardrails**: Split 5 files pinned at the 600-line ceiling (`backup.py` → `backup_routes.py`, `mcp_tools.py` → `mcp_tool_registry.py`, `ai_tasks.py` → `ai_task_results.py`, `ui_tts_import.js` → `ui_tts_import_flow.js`, `ui_copilot.js` → `ui_copilot_sync.js`; MCP tool count stays 52); unified `app.loadGraphData` hooking into `app_graph_hook.js` so `review_sandbox.js` and `usage_notes.js` never clobber each other; added null-safe `el()`/`button()` helpers in `ui_dom.js` and cleaned redundant fallbacks/`innerHTML` in `ui_notebook_editor.js`; upgraded `check_structure.mjs` with a CSS 600-line ratchet and architecture-doc reverse dead-link checks (fixing the stale `ui_ai_status.js` reference in `frontend.md`).
- **Native engine isolated bulk channel**: Added an isolated `bulk` NDJSON worker channel (keeping default foreground queries unblocked) with a 4 MiB frame cap to `amb-engine`, plus multi-core `gallery_facts` and `folder_trees` ops (preserving `.amb` skips, junction handling, and cycle guards) with transparent Python fallback when the binary or op is unavailable.
- **Fixed gallery scroll jumps on blur & blocking top-right toasts**: Single-item **Blur / Unblur** now updates only the affected media element in place (zero gallery reload, flash, or scroll jump), and multi-page `keepScroll` reloads automatically restore pages `1..galleryCurrentPage` before restoring `scrollTop`; action toasts (`.anomalous-mixer-toast` and kept-combo toasts) moved to a non-blocking bottom-center position so top-right controls stay clickable, replace prior toasts immediately to prevent stacking, use shorter timers (1.8s plain / 3.6s action / 1.2s pointer-leave grace), pause on focus, and include a click-to-dismiss `×` button on action toasts.
- **Two-tier Gallery manual veils, page-scoped & right-aligned shield popover & smoother transitions**: Simplified Gallery right-click menus, multi-select actions, and the **Manual rules** page to **Blur / Never show** (Models keeps **Blur / Hide cover / Never show**), eliminating overlap between Gallery **Hide** and **Never show** so all hidden pictures are recovered through **Never shown · N** (legacy gallery `cover` records normalize seamlessly to `hide`); the shared safety-level popover now uses `align: 'end'` to stay right-aligned under the shield without jumping sides and adapts its third column and copy to the current page (Models **Hide cover**, Gallery **Never show**, Settings **Hide** / **屏蔽**); unchanged `loadVeils(true)` refreshes when opening **Manage rules** no longer emit `change` events or flash grids; shield mode switches that leave the Gallery's server-filtered set unchanged (e.g. Off ↔ Light, Custom show ↔ blur) reapply masks synchronously in place from cached ratings with zero reload or mark refetch, and switches that do reload fetch all restored pages before atomically swapping cards and anchoring scroll position to the first surviving visible card across rapid switches.
- **Safety Shield Row 4 "Manual rules" (local UI only; AI stays blind), fully isolated "Never shown" views & filter audit fixes**: Added Row 4 (**Manual rules**) to the Safety Shield popover (**Off** reveals manually veiled items in your own UI for convenient use; **Light** blurs them with peek; **Standard** honors each item's own rules; **Green** blocks all manually veiled items with no peek; **Custom** toggles independently), while keeping backend `hidden_model` / `hidden_output` untouched so AI/MCP tools remain strictly blind to manually hidden models and pictures (and remote clients cannot query `include_hidden` or `/anomalous/gone_models`); adding a manual veil while **Off** shows an informative toast with a quick **Switch to Standard** action. Fully isolated the **Never shown** views on both Models and Gallery: entering/leaving snapshots and restores normal search, tag, base-model, and filter state with a clear top banner and **Back** button; added cross-category `GET /anomalous/gone_models` and a gone-only type chip strip on Models so switching types never silently kicks you out, subtracted hidden counts from inactive type chips and sidebar folders in normal view, and auto-exit Model gone view on **Green**. Also fixed Gallery gone-view rating filters dropping adult pictures under Standard, multi-select clicking blurred cards peeking instead of selecting, losing page-2 scroll across a **Green** round-trip, stale Gallery tag-stats cache after veil edits, missing clear button on Models empty search/filter results, Models search covering notes and version names, Gallery search matching subfolder names, fail-closed handling in the node model picker, and a scope note under the Gallery manual-rules tag pool clarifying it matches personal picture tags rather than prompts (added `ui_model_gone.js` and `83-shield-gone.css`).

## v1.69.1 (Models Filter, Smart Tags & Display Options) — 2026-12-19

- **模型页轻量「筛选与排序」浮层**：在模型页底模行尾新增「筛选」按钮（与「全部版本」「文件名」同排，不增加常驻行），点开浮出「筛选与排序」面板：支持按「名称」「最近新增」「最大优先」「最小优先」排序（记住偏好），并可即时多选筛选「资料状态」（未扫描、未匹配、缺封面、有备注 / 触发词、已跳过、文件损坏）、「文件格式」（多格式目录按需显示）与「内容分级」（安全、敏感、R18+、未分级，按需分批读取且遵守安全等级）；有筛选条件生效时下方展示可逐项移除的条件条与「清除全部」，筛空时提供一键清除。
- **模型页标签智能去噪与自定义「显示」浮层**：顶部 C 站标签推荐行内置结构冗余词过滤（自动从前排移出 `base model`、`model`、`sdxl`、`lora` 等与分类/底模栏重复的元标签），并按区分度排序、自动剔除覆盖率 ≥ 80% 的泛词与大列表里的孤立词（所有原始标签仍完整保留在「全部 N」、`#标签` 搜索与详情页中）；底模行尾新增「显示」按钮（与「设置 → 外观与交互 → 模型页显示」实时双向同步），可自由设置顶部标签栏（自动 / 始终显示 / 隐藏）、底模筛选栏显隐、卡片物理文件名副标题显隐以及卡片角标（显示 / 悬停 / 隐藏）。

- **Lightweight Models page Filter & Sort popover**: Added a compact **Filter** button at the right end of the Models base-model row (alongside **All versions** and **File names**, adding zero permanent bar rows). Opens a live floating **Filter & sort** popover supporting **Name / Newest / Largest / Smallest** sorting (persisted per browser) plus multi-select filters for **Metadata** (Not scanned, Unmatched, No cover, Notes / triggers, and Skipped / Damaged when present), **Format** (shown when multiple extensions exist), and lazy-loaded **Content rating** (SFW, Sensitive, R18+, Unrated, honoring safety-level masking), paired with a removable active-filter strip and one-click clear on empty results.
- **Smart Civitai tag ranking & customizable Models display**: The Models tag strip now keeps structural meta-tags redundant with Type/Base bars (`base model`, `model`, `sdxl`, `lora`, etc.), overly universal tags (≥ 80% coverage), and large-pool singletons out of the front row while ranking useful tags by discriminating power (all raw tags remain searchable in **All**, `#tag` search, and details). Added a **Display** popover at the end of the base-model row (synced live with **Settings → Look & Interaction → Models page display**) to customize Top tag bar (**Auto / Always / Hide**), Base model bar visibility, Card filename subtitle, and Card badges (**Show / On hover / Hide**).

## v1.69.0 (Pose Library, Content Safety & Gallery Multi-Filter) — 2026-12-18

- **姿势骨架库与搭配自动分类**：侧栏「更多」可打开或钉选「姿势骨架库」（宽屏网格 / 停靠双栏列表，按中英文名、动作或 PNG / JSON 搜索与分类筛选）。卡片支持直接拖到画布新建或原地替换 `LoadImage`；底部操作栏按当前画布智能切换「换成这个」「用这个姿势」（核对底模、控制模型指纹并自动接入 ControlNet / Union / Anima LLLite）「放一组控制节点」或「放进画布」，输出尺寸默认跟随画布（支持两遍出图、转接点与自定义 16–4096 尺寸），控制面板简洁选择自动接线或只放骨架图，全部一步撤销。
- **专注关节点编辑、导入导出与 AI 调姿**：点「改姿势」或双击卡片进入全屏专注编辑区，支持 BODY-18 关节拖拽与 2D 联动、局部隐藏/恢复、镜像、撤销重做、方向键微调、800% 光标中心缩放与小地图；支持拖入/粘贴 PNG、AMB JSON 或 OpenPose 18/25 点 JSON、导出可编辑副本、右键从图库或加载节点收藏姿势，以及「存为搭配」（搭配页新增骨架、控制、主模型、LoRA、其他自动分类）。AI 可按名称找已导入骨架并用简短动作词微调，保存前须经 AMB 预览确认，隐私任务只用内置姿势（MCP 工具维持 52 个不变）。
- **五档安全等级盾牌与内容分级（#38）**：模型库与图库共用顶部五档安全等级盾牌（关闭 / 轻度 / 标准 / 绿色 / 自定义），每档清晰摊开「敏感 / R18+ / 未分级」三行选择，点任意格即切自定义。被糊住的图片呈现磨砂色雾，悬停小眼睛显示遮挡原因并可当场「改分级」；「绿色」档只露确认安全内容、不透原因也不允许临时偷看。未改动过的 C 站原封面仅按该图自身分级判定（红站模型至少算敏感），从图库设为封面自动继承分级，手动换过的封面默认为未分级。「内容分级」按「模型」（C 站完整标签）与「图库」（正向提示词）独立管理词表、开关与内置词。
- **三档手动遮挡与模型/图库独立三池子**：卡片、图库多选与标签右键支持「模糊」「隐藏」「不显示」（不看分级与安全等级，带撤销与找回入口）；盾牌卡片右下角提供「不显示的 · N」临时找回视图。进入「内容分级 → 手动遮挡」按「模型」与「图库」各自独立管理：上方为「模糊 / 隐藏 / 不显示」三个可拖拽标签池（候选标签可直拖入池、池间互拖迁移或点击选择），下方仅列对应一侧的单个模型或图片，演示模式下禁止修改与找回。
- **图库多维筛选、模型 C 站标签与界面打磨（#38）**：图库「筛选」先浮轻量面板，再展开「筛选图片」按底模、LoRA（看封面多选）、日期、尺寸、画幅、格式、采样器、正负提示词、分级与个人标签即时组合筛选；图库顶栏按钮统一分组样式，右键菜单统一单色图标、分组线与一行紧凑遮挡三格切换；「分级和标签」弹窗重做，带护眼预览、中文统一「安全」、色条动作说明与常用个人标签一键贴上。模型库支持保存与搜索 C 站标签、分类下新增多选标签行与老模型一键「补标签 · N」、分类换行并可右键收起、底模行尾改为直观带字的「全部版本」「文件名」开关；左侧栏数字键 `1`–`9` 按当前实际置顶顺序绑定全部页面与置顶工具。
- **可靠性与路径修复**：修复部分 Windows 环境下给通过目录联接挂载的模型换封面、保存资料或启动扫描时可能失败或卡住的问题；修复 Windows 8.3 短路径与目录联接下手动分级和遮挡键查找不匹配的问题；修复模型卡在未显式记录扫描来源时误标「未扫描」的问题。

- **Pose Library & automatic Combo categories**: Open or pin **Pose Library** from **More** (card grid or compact docked two-column list; bilingual/action/PNG/JSON search and category chips). Drag cards straight onto the canvas to create or replace a `LoadImage`, or use the canvas-aware action bar to swap in place, auto-wire verified ControlNet / Union / Anima LLLite controls, place an internally wired control group, or place the image alone — all in one undo step, with canvas-following output sizes (16–4096) and a compact Control selector.
- **Focused BODY-18 editor, import/export & AI action edits**: Double-click a card or press **Edit pose** for a full-page editor with 2D IK joint dragging, hide/restore joints, mirror, undo/redo, arrow nudges, and 800% cursor-centered zoom with minimap. Drop or paste PNG, AMB JSON, or OpenPose 18/25-point JSON, export editable copies, collect PNGs from the Gallery or `LoadImage` menus, and **Save as combo** (Combos now auto-file into Skeleton, Control, Main model, LoRA, and Other). AI can locate imported poses by name and adjust a figure with short action words; new library saves require in-AMB preview confirmation, and private tasks stay built-in only (52 MCP tools unchanged).
- **5-step Safety Shield & separate Content ratings (#38)**: Models and Gallery share a stepped safety shield (**Off / Light / Standard / Green / Custom**), each displaying the same three rows (Sensitive, R18+, Unrated) so clicking any cell turns it into Custom. Blurred pictures render as frosted color fog with a hover explanation and inline **Change rating**; **Green** shows only confirmed safe media with no peek or explanation. Original scan covers follow their own Civitai rating (red-site models stay at least sensitive), covers set from the Gallery inherit their rating, and replaced covers start unrated. **Content ratings** separates Models (exact local Civitai tags) and Gallery (positive prompts) with independent switches, custom words, and built-in word toggles.
- **Manual Blur / Hide / Never show & independent drag-and-drop pools**: Right-click cards, Gallery multi-selections, or tags for **Blur**, **Hide**, or **Never show** (ignoring ratings and safety levels, with undo and restore links), plus a shield-corner **Never shown** view for recovery. **Content ratings → Manual rules** separates Models and Gallery cleanly: three draggable tag pools (Blur, Hide, Never show) above a scoped list of single models or pictures, disabled in demo mode.
- **Multi-filter Gallery, Model Civitai tags & everyday UI polish (#38)**: Gallery **Filter** floats a quick live panel before opening the full filter sheet (base models & LoRAs by cover, date, dimensions, shape, format, sampler, positive/negative prompts, ratings, and personal tags). Gallery buttons share one grouped look; card right-click menus feature monochrome icons, a group separator, and a compact one-row visibility toggle; the redesigned **Rating & tags** dialog shows a safe preview, color-accented action hints, and one-click tag reuse. Models stores and searches Civitai tags with a live multi-select tag row, one-click **Fetch tags** for older scans, wrapping type chips with right-click fold, and clearly labeled **All versions** and **File names** switches. Left-rail keys `1`–`9` now follow the visual pinned order of all pages and pinned tools.
- **Reliability & Windows path fixes**: Fixed failures, hangs, and memory growth on some Windows systems when writing covers, details, or scans inside directory-junction mounts; fixed Windows short-path / junction mismatches for manual ratings and veils; fixed false "unscanned" badges when explicit scan provenance was missing.

## v1.68.2 (External model paths & linked folders) — 2026-12-15

- 修复 #35。按硬盘文件夹查看时，ComfyUI 通过 `extra_model_paths.yaml` 注册的自定义目录和盘符根目录跟随模型类型显示。旧版曾默认隐藏的自定义目录在所属类型开启时会恢复显示一次。左侧目录树标出盘符，同名目录再用上级目录或序号区分。
- 模型页、画布搜索、选模型、当前节点、扫描和 AI 查找都能识别模型目录内的本地目录链接和 Windows 联接。不同根目录的同名文件保留各自的封面和资料。保存时原位置失效会报错，避免改到另一份同名模型。
- 外盘联接里只有子目录放模型时，也能点开父目录、打开文件夹或从这里扫描。单扫普通子目录会找到下层联接里的模型。Windows 上留在原位置的同步、去重和压缩目录也会显示。
- Fixed #35. Disk view now follows the model type for custom folders and drive roots registered through `extra_model_paths.yaml`. For enabled types, custom folders hidden by the old defaults are shown again once. The folder tree distinguishes drives and uses parent names or numbers for ties.
- Browsing, canvas search, pickers, Current node, scans and AI lookup now follow local directory links and Windows junctions in model folders. Same-named files on separate roots keep separate covers and details. Saving to a missing location fails safely.
- Mounted folders can be browsed, opened and scanned when only their subfolders contain models. Scanning an ordinary subfolder includes mounts below it. Windows sync, deduplication and compression folders that stay in place remain visible.

## v1.68.1 (Floating button fix) — 2026-12-12

- 修复部分环境下点击悬浮球后按钮消失、AMB 窗口打不开的问题（#37）。关闭窗口后可再次点击悬浮球打开，无需刷新页面。
- Fixed an issue where the floating button disappeared without opening AMB in some browsers (#37). Closing and reopening now works without refreshing the page.

## v1.68.0 (Word Packs, Paste-Link Fetch, Current Node Size/Video & Unified Grouping) — 2026-12-12

- 修好：配置了 Civitai API Key 后，扫描下载原图封面（`image.civitai.com/.../original=true/...`）持续报 `HTTP 401` 失败的问题。原因在于之前把 API Key 的 `Authorization` 请求头一起发给了图片 CDN，被后端对象存储直接拒收；现仅在访问 Civitai API 时作为不随重定向传递的请求头发送，下载封面媒体不再携带 Key。
- Fixed: scanning models with a Civitai API key set repeatedly failed cover downloads on `image.civitai.com/.../original=true/...` with `HTTP 401`, because the `Authorization` header was forwarded to media object storage. Cover downloads no longer send the API key, and API calls attach it as an unredirected header.

- AI 副驾驶全屏返回与起手框「＋」加素材：从 AMB 进入全屏或打开副驾驶时，顶栏左上角新增显眼的「← 返回 AI 工作台 / 主页 / AMB」胶囊，一键退回刚离开的 AMB 页面；右上角「×」悬停明确提示「关闭，回到画布」，不再误把整个 AMB 关掉。起手页「想让 AI 帮你做什么？」大输入框左下角新增「＋」按钮，可「从图库选图」或「上传图片或文档」（支持本地图与 `.json` / `.txt` / `.md`），同时支持直接拖入文件与 `Ctrl+V` 粘贴截图，附带素材以缩略图小芯片展示并随第一条留言直接交给 AI。
- AI co-pilot full-screen return & start-box "+" attachments: opening the co-pilot full screen or from AMB now shows a clear top-left "← Back to …" pill that returns directly to your previous AMB page, while the top-right close button clearly reads "Close to canvas". The "What should the AI help with?" start box gains a bottom-left "+" menu to pick from the gallery or upload pictures and `.json`/`.txt`/`.md` files (plus drag-and-drop and screenshot paste), displaying removable preview chips sent with the task's first message.

- 常驻窗口「画布节点轻提示胶囊」：AMB 打开或停靠在画布旁时，点选画布上的单个节点绝不抢页打断当前浏览；窗口顶栏会安静浮出一个胶囊，直接写明选中节点的名字与可用功能（如「LoRA加载器 · 词包 / 换模型 →」「空Latent · 调画幅比例 →」「文本编码 · 去提示词工坊 →」），同时侧栏对应图标轻亮提示点；点胶囊一键直达「当前节点」或「提示词工坊」，顶部附「← 回到上一页」随时一秒回原位（包括刚看的模型详情页）；框选多节点或点空白处自动隐藏。
- Non-intrusive canvas node pill while AMB stays open: selecting a single node on the canvas never steals focus from Models, AI Workbench, Gallery or Settings; instead a compact header pill names the node and what Current node or Prompt Studio can do with it (word packs / model swap, picture size / video length, prompt editing, values / presets), paired with a calm accent dot on the matching rail icon. Clicking jumps right there with a one-click "← Back to …" strip (restoring an open model detail too); box-selecting multiple nodes or clicking empty canvas hides it cleanly.
- 修好：提示词工坊在停靠或窄窗口模式下，当画布上有多个带词包的 LoRA 时，「画布上的 LoRA」卡片区域不再挤压并重叠到上方提示词输入框上，而是稳稳排在提示词框下方并随列表顺滑滚动。
- Fixed: in a narrow or docked Prompt Studio page with multiple canvas LoRAs, the "LoRAs on the canvas" section no longer collapses or overlaps the prompt box above it; the prompt boxes keep their grid minimum height while the column scrolls smoothly.
- 模型分类统一控制中枢：模型库（按类型 / 按硬盘文件夹）、设置「模型文件夹」、AI 工作台素材选择器、AI 选模型弹窗与隐私总览现共用同一套分类、命名与排序规则。按类型模式真正合并同一类型的多个目录（如 `unet` 与 `diffusion_models` 合并为 `Diffusion`，`text_encoders` 与 `clip` 合并为 `Text Encoder`，多路径合并后不再出现孤立的 `(1)` 后缀，左侧文件夹栏在多目录并存时按根目录清晰分组）；按硬盘文件夹模式同步驱动 AI 工作台与选模型弹窗按 `UNet`、`CLIP` 等真实目录名分组并遵守你在设置里排的顺序；在任一模式调整开关或顺序会自动同步到另一模式，并立即刷新 AI 工作台缓存，不再出现两边命名、分组和排序对不上的情况。同时将模型页的「+ 导入」按钮移到顶部标签栏最右侧，避免分类胶囊较多时「+ 导入」单独换行撑出一条空行。
- Unified model grouping hub: the Models page (by model type or by disk folder), Settings → Model folders, AI Workbench materials picker, reusable model pickers, and AI Privacy now share one source of truth for grouping, naming, and ordering. "By model type" properly merges multi-path directories and legacy aliases (`unet` + `diffusion_models` → `Diffusion`, `text_encoders` + `clip` → `Text Encoder`, eliminating orphaned `(1)` suffixes while organizing multi-root folders cleanly in the sidebar); "By folders on disk" drives AI Workbench and pickers with exact disk folder groups (`UNet`, `CLIP`, …) in your configured order; editing visibility or order in either mode syncs the companion mode and invalidates AI catalog caches immediately. Also moved the page-level "+ Import" action to the right end of the Models tab bar (outside `role="tablist"`) so many category chips never push "+ Import" onto an orphan blank row.
- 「当前节点」模型卡与专属词包交互全面打磨：「查看档案」按钮移至模型名下方顶部区域，无需再滑过作品图；新建与编辑专属词包改为居中轻弹窗（不挤压窄侧栏，支持逐个点击自带触发词拼装与草稿防丢确认）；多套词包以带一行词预览与一键「套用 / 换这套 / 使用中」的搭配行展示，选搭配一目了然；多正向框的写入目标改用自定义浮层列表，显示各框内现有提示词摘要并在悬停时实时高亮画布节点；右上角自动设置改为带启用状态点、点外部与按 Esc 自动关闭的浮层菜单。
- Polished Current node's model card and word packs: moved "View Profile" up right below the model name above works; creating/editing a word pack now opens a centered modal dialog (with clickable official trigger chips and unsaved-draft protection) instead of cramping the narrow sidebar; saved packs render as scannable rows with 1-line word previews and direct 1-click Apply/Switch/Active actions; multi-prompt target selection uses an interactive popover showing live prompt snippets and live canvas node highlighting on hover; and the auto-sync gear is now a dismissible anchored popover with an active status dot.
- 模型详情操作栏与「编辑模型信息」弹窗体验升级：详情页「编辑资料」升级为带图标和描边底色的次主按钮，与「插入节点」并列、再以轻竖线隔开其余轻量工具；弹窗顶部明确说明修改仅保存在用户资料层且重扫不覆盖，新增顶部标签栏分屏切换基本与备注、来源与站点、专属词包（减少长滚动，切标签保留草稿并亮未保存蓝点，校验报错自动跳回对应标签）；来源标签顶部只读展示系统已自动识别的 C 站或魔搭站点链接（可直接打开、复制或刷新，不污染用户自填来源链接）；专属词包标签支持在模型库直接管理 LoRA 与主模型的全部多套词包（新建、编辑、点选官方触发词、设为默认、删除）。
- Upgraded the model detail action bar and "Edit model info" modal: "Edit info" now stands out as an outlined secondary button beside "Add node" before a divider separating utility actions; the editor header explains that edits live in your own layer and survive rescans, adds top tabs for Basic & notes, Sources & site and Word packs (with dirty dots, pack counts and auto-tab validation jumps), shows the auto-matched Civitai or ModelScope page read-only with open/copy/refresh actions without polluting saved links, and lets you manage all word packs for LoRAs and base models directly from the library editor.
- 词包体验再升级并扩展到主模型（Checkpoint / UNet / GGUF，主模型自动隐藏强度）：当前节点的「编辑」「设为默认」「删除」放回明面不再藏在齿轮里；词包标签与状态标清晰区分「已写入 / 部分写入 / 未写入」，点单个词块可开关写入或移出并随画布手改实时同步；悬停词包标签可弹出不裁切、可按 Esc 关闭的预览浮窗；悬停或点击目标文本框标识直接在画布上高亮并定位对应节点；在选模型窗口插入或更换多词包模型时，底部可直接挑要带入哪套词包（或「不带词」）。
- Word packs now work on base models too (Checkpoint / UNet / GGUF, with strength hidden) and get clearer controls: Edit, Make default and Delete sit visibly on the card; pack tabs and status pills show In prompt / Partial / Not in prompt and live-sync with canvas edits; clicking a word chip toggles it in or out; hovering a pack tab shows a viewport-safe preview popover; hovering or clicking the target prompt badge highlights and locates that box on the canvas; and the model picker lets you choose which pack (or No words) to bring in when a model has multiple packs.
- 当前节点可点 LoRA 触发词，多个正向框可选择目标。画幅、帧数和下游帧率随画布更新，快捷应用共用一条撤销回执。
- 魔搭 AIGC 链接、MP4/WebM 封面和备用封面可用于贴链接补全。来源链接可存多条，清除站点资料时保留自填内容和封面。模型库布局切换原地重排。
- Current node supports clickable LoRA trigger words, a choice of positive prompts and live canvas sizes and frame rates. Model details support multiple source links, video covers, fallback covers and clearing fetched details. Model cards reflow in place.

- 修好：副驾驶全屏时，点「发剧本配音」、对话里的「在音频库里找」、阅读页卡片的「打开看看」，AMB 窗口其实已经打开却被副驾驶盖在下面。现在任何地方打开 AMB 窗口，开着的副驾驶（全屏也是）都会先收起，和点它的关闭一样，画布上的挂牌照常。
- Fixed: with the co-pilot full screen, "Voice a script", "Find in the audio gallery" and a reading card's "Open it" opened AMB's window underneath it. Opening AMB's window from anywhere now puts the co-pilot away first (full screen too), as its Close does, the canvas card kept.
- AI 工作台多了「发剧本配音」：主页「让 AI 帮你做」六张卡下面一条细长条，副驾驶的开始页也有。贴一段台词（或选、拖进 .txt / .md），写成「名字：台词」就能多角色，可以点选想用的音色、选每句一个文件还是同一个人连着说的合成一个。点「开始」，AI 会先看你有哪些角色音色、对不上就先问你，再按顺序一句句读出来。没装 Anomalous_TTS 或还没有能用的音色时，页面上直接说清楚并给出去处，不会白建一个任务。AI 读出来的音频在对话里那一步下面就能播放，旁边「在音频库里找」。AI 工具数和工具说明都没变。
- "Voice a script" on the AI workbench: a slim bar under the six cards of "Let the AI do it" and on the co-pilot's start. Paste lines (or choose or drop a .txt / .md), write "Name: line" for several speakers, pick the voices you want and one file per line or per speaker's turn. On Start the AI looks at your character voices, asks you when a speaker has none, then reads the lines in order. Without Anomalous_TTS or a usable voice the page says so and shows where to go, and no task is made. The audio plays right under the step in the conversation, with "Find in the audio gallery". No new AI tools, and their descriptions are unchanged.
- 画布用的是 Anima 这类模型时，AI 想用「部位细化（脸和手）」（FaceDetailer）修脸，会先收到一句提醒：这类新模型上它容易把脸修崩、像贴上去的，几个人共用一句描述还会串表情；更稳的是「局部重绘·裁切缝合」一张脸一张脸圈出来、各写各的描述重画，或者加细节 LoRA 再用「Tile 锁图放大」提整体清晰度。只是提醒，你坚持要用照样能用；SDXL、SD1.5 的画布上什么都不会多说。AI 开工看做法目录、真的放上这个做法或节点、排多步方案时都会看到。
- 做法面板里这两个做法的说明也写清了各自适合什么：部位细化是 SD1.5、SDXL 远景小脸的兜底，裁切缝合适合一张脸一张脸地改，Anima 上修脸先用它。
- 这类提醒放在一份清单里，按底模家族（以后也可以按显存）对上了才说一句，往后积累新模型、小显存的经验只要往清单里加一条。
- On an Anima canvas, when the AI reaches for Face and hand detailing (FaceDetailer) it first gets a one-line heads-up: on newer models like Anima it tends to break faces or look pasted on, and several people sharing one prompt get mixed expressions; steadier is Repaint: crop and stitch, one face at a time with its own words, or a detail LoRA with Upscale held by Tile for detail all over. Only a heads-up: if you want FaceDetailer, the AI still builds it; on SDXL and SD 1.5 canvases nothing extra is said. The AI sees it when it reads the ways at the start of a task, when it puts that way or node on the canvas, and in a plan of steps.
- The Ways panel's guides for these two now say what each suits: detailing is a fallback for small, distant faces on SD 1.5 and SDXL; crop and stitch is for changing faces one at a time, and the first choice for faces on Anima.
- These heads-ups live in one list, each speaking only when its condition (a base model family, later also the graphics card's memory) fits the canvas, so a new lesson about a model or a small card is one more entry in the list.
- 「当前节点」选中空图、视频空画布这类带宽高的节点时，多一块「画幅」：一键「横竖互换」，和 1:1、3:4、4:3、9:16、16:9 五个常用比例（像素数和现在差不多，SDXL 落在 896 × 1152 这些常用尺寸上）。写进去的数一定合这个节点的规则（8、16、32 的倍数，不超出范围），Ctrl+Z 或「撤销这次应用」都能退。
- 选中视频节点时多一块「视频时长」：帧数直接换算成「约 3.1 秒（49 帧 · 16fps）」，帧率顺着连线去合成视频、存视频节点上找；给 2、3、5 秒三档，帧数自动取合规的（Wan 的「每 4 帧一档再加 1」）；手打了不合规的帧数会提醒，并给最近的两个合规值一键改。画布上读不到帧率就老实说读不到，不瞎算秒数。
- 工作流详情里视频的帧数也说人话了：「参数」里帧数下面写着多少秒，流程图的保存块、自动摘要和「阅读」的关键参数同样写成「约 5.1 秒（81 帧 · 16fps）」；没连在出视频那条线上的节点只写帧数，不借别处的帧率。纯图片的工作流和节点什么都不多。
- On Current node, a size node (an empty latent, a video's empty latent) gets a "Picture size" card: one-click "Swap width and height" and five common shapes, 1:1, 3:4, 4:3, 9:16 and 16:9, about as many pixels as now (SDXL lands on its usual sizes such as 896 × 1152). What goes in always fits the node's own rules (multiples of 8, 16 or 32, within its range), and Ctrl+Z or "Undo" takes it back.
- A video node gets a "Video length" card: its frames as seconds, "about 3.1 s (49 frames · 16 fps)", the frame rate read from the create or save video node its frames reach; three lengths, 2, 3 and 5 seconds, in frames the node accepts (Wan's steps of 4 plus 1); frames typed off the node's step get a note and the two nearest valid values to pick. Without a frame rate on the canvas it says so and works out no seconds.
- A workflow's details say a video's length the same way: under the frames in Values, on the flow's save box, in the summary and in Reading's key values; a node off the video's path is said in frames, never at a frame rate borrowed from elsewhere. Picture-only workflows and nodes show nothing new.
- 「贴链接补全」：从魔搭或 C 站下的模型，贴上它的模型页链接就能一次补齐名字、底模、触发词、作者写的权重、简介和封面，不用再回网页一条条翻 (#34)。入口放在最顺手的地方：扫描页「没查到」列表每一行最前面、没查到的模型详情里的提示框（直接有输入框），以及「编辑模型信息」来源链接下面的「从链接拉取资料」（已经找到的模型也能重拉）。
- 拉到后先预览再保存。本地算过指纹、页面也给了文件指纹时会核对：对得上标出来；对不上先提醒（可能是别的模型，也可能是重新打包或改过的版本），勾上确认才能保存。你起的名字、备注、给 AI 的备注、自己选的封面和来源链接默认都不动，要换得自己勾；备注是空的才提议把触发词和权重记进去。之后再扫描、C 站还是查不到时，补全的资料会留着。
- 别的网站的链接会说明还不能自动拉取，只存成来源链接。为了安全，AMB 只访问魔搭和 C 站自己的接口和图片服务器，不碰内网和本机地址，有超时和大小上限；页面上的文字只当文字显示，不会执行里面的任何东西。
- "Paste link": for a model downloaded from ModelScope or Civitai, paste its model page and the name, base model, trigger words, the author's weight, description and cover are filled in at once, no more copying from the web page (#34). It sits where you need it: first on each row of the scan page's "Not found" list, in the note of a model that was not found (with the box right there), and "Fetch from the link" under the model editor's source link (found models can fetch again).
- You see it before it is saved. When your file's fingerprint is known and the page gives its files' fingerprints, they are checked: a match is shown; a different file is pointed out first (another model, or a repacked or changed one) and needs your tick before Save. Your name, notes, note for the AI, a cover you chose and your source link stay unless you tick otherwise; notes are offered only when you have none. A later scan that still finds nothing on Civitai keeps what was filled in.
- A link to another site is kept as the source link only, and the dialog says why. For safety AMB asks only ModelScope's and Civitai's own API and picture servers, never local or network-internal addresses, with time and size limits, and shows the page's words as plain text, running nothing from it.
- 工作流的阅读页可以交给 AI 写了：详情的「阅读」里点「交给 AI 整理」（存过的叫「让 AI 润色」），AI 读完整个工作流——步骤、模型、每个参数——写一份说人话的阅读页：讲清每一步和每个模型为什么这么用，只挑 4～6 个真正值得调的参数。只有自动草稿时直接存上，不满意一键「换回原来的」；你自己存过的绝不直接盖掉，AI 那份放在旁边，你「看看 AI 写的」再决定「换上」或「不要了」。AI 交来的内容和手写的走同一套检查，任何网页代码都会被整份拒收。AI 工具数不变。
- AI reading pages for workflows: in a workflow's 阅读 view, "Have AI write it" (or "Have AI polish it" for a saved page) hands the workflow to an AI, which reads its steps, models and values and writes a page in plain words: why each step and model, and only the 4-6 values worth changing. Over a draft it is saved at once, with "Go back to the earlier one"; a page you saved is never replaced without you: the AI's waits beside it until you "Use it" or "Drop it". What the AI sends passes the same checks as a hand-written page, and anything like markup is refused whole. No new AI tools.
- LoRA 有了「词包」：每个 LoRA 可以存好几套词（名称可以不填、词、推荐权重），同一个角色、画风的几种用法分开放。以前存的「专属词」「推荐权重」自动成了第一套（默认词包），什么都不用改；模型详情、选模型窗口、提示词工坊和 AI 读的都是这同一份。
- 词包就在「当前节点」里管：选中画布上一个普通的 LoRA 节点，还没存过词也有「词包」一块，能就地新建、编辑、切换、设为默认、删除（删了能撤销）。新建时一键「带入官方触发词」，在后面接着写自己的词，填个推荐权重，「保存」或「保存并写进提示词」；换成另一套时会顺手清掉上一套独有的词，别的 LoRA 还在用的词留着。「编辑模型信息」里那两栏改的就是默认词包。
- 往画布插 LoRA、或在选模型窗口换掉一个 LoRA，点确定就一起生效，不再有确认的小条：按窗口底部两个记得住的勾（默认都勾上）写进新 LoRA 的词、清掉换下的旧词、套用推荐权重，和换 LoRA 是同一步 Ctrl+Z，提示里还有「撤销」。勾掉就不动那一项。写到哪个框是顺着连线找的，找不到或有好几个时不乱写，只提示并给「复制这些词」。
- 提示词工坊的「画布上的 LoRA」照旧做总览和清理：列出各 LoRA 正在用的那套词，LoRA 停用、绕过或删掉后留下的词（哪一套的都算）能一键清理。
- 画布上写的全是 ComfyUI 原生提示词文字和原生 LoRA 节点的强度，不加任何自定义节点，发给没装 AMB 的人也照样能跑。AI 加 LoRA 时也会先用你的默认词包，看模型时能看到其他几套。
- LoRA word packs: a LoRA can keep several sets of words (an optional name, the words, a recommended weight), for different uses of one character or style. The "Own words" and "Recommended weight" saved before become the first, default pack, with nothing to do; the model details, the model picker, Prompt Studio and the AI all read the same packs.
- The packs live in Current node: select an ordinary LoRA node on the canvas and its "Word packs" show, even with none saved yet, to make, edit, switch, make default and delete (with Undo). A new pack can "Bring in its trigger words" and go on with your own, take a recommended weight, then Save or Save and put in the prompt; switching to another pack takes the previous one's own words out, keeping words another LoRA still uses. The model editor's two fields edit the default pack.
- Putting a LoRA on the canvas or swapping one in the model picker now does the rest at once, with no bar to confirm: as two remembered ticks at the picker's foot say (both on at first), the new LoRA's words go in, the swapped-out one's come out and the recommended weight is set, in the same Ctrl+Z step as the swap, with an Undo in the toast. An unticked part is left alone. The prompt is found by the links; when it is unclear nothing is written, and the words can be copied.
- Prompt Studio's "LoRAs on the canvas" stays the overview and clean-up: each LoRA's words in use, and what a muted, bypassed or removed LoRA left behind (from any of its packs) cleaned with one click.
- Only ComfyUI's own prompt text and LoRA strengths change on the canvas, with no custom nodes, so the workflow runs for people without AMB. The AI's add_lora uses your default pack first, and get_model shows the others.

## v1.67.3 (No native browser dialogs, model editor draft guard & startup flash fix) — 2026-12-09

- 编辑模型信息时改了名字、链接、备注，勾了改文件名或挑了新封面还没保存，误点窗口外或按 Esc 不再一下子把改动丢掉：先问一句，「继续编辑」（或再按 Esc）留着改动接着改，「不保存，关掉」才关；没改动时照常一点就关。怎么关都不会动模型文件。去图库挑封面前的那句提醒也换成了 AMB 自己的弹窗。
- The model editor no longer drops unsaved changes (name, link, notes, the rename tick, a new cover) on a stray click outside it or Esc: it asks first; "Keep editing" (or Esc again) keeps them, "Close without saving" closes. With nothing changed it still closes at once, and closing never touches the model file. The question before leaving for the gallery uses AMB's own dialog too.
- 「整理」里回收重复模型多余的那份、回收「最近没用过」的模型，以及扫描页「重新获取已扫描的模型」，开始前的确认改用 AMB 自己的弹窗：浏览器勾过「阻止此页面创建其他对话框」后，这些按钮不再点了没反应。取消或 Esc 什么都不动，连点两下也只问一次、只做一次。
- Recycling a duplicate's extra copies or models not used lately (Tidy), and "Fetch scanned models again" on the scan page, now ask in AMB's own dialog: the buttons no longer look dead once the browser was told to block extra dialogs. Cancel or Esc changes nothing, and a double click asks and acts once.
- 打开 ComfyUI 时网络慢，AMB 的样式还没到之前，它关着的窗口不再以没排版的样子在页面里一闪而过。
- On a slow page load, AMB's closed window no longer flashes up unstyled in the page before its styles arrive.
- 剩下的几处确认也都换成了 AMB 自己的弹窗：编辑模型信息里的「恢复原样」、「整理」里的「全部挪过去」、设置里窗口布局的「恢复默认」。浏览器勾过「阻止此页面创建其他对话框」后，这些按钮不再点了没反应；取消或 Esc 只关掉这个问题，连点两下也只问一次。「恢复原样」后封面没换回来的说明、回收「最近没用过」的模型失败时的提示，也改用 AMB 自己的弹窗。
- The last few confirmations ask in AMB's own dialog too: "Reset" in the model editor, "Move all" in Tidy, and "Reset" for the window layout in Settings. They no longer look dead once the browser was told to block extra dialogs; Cancel or Esc closes only the question, and a double click asks once. The note after Reset when the cover could not be brought back, and the message when recycling models not used lately fails, use AMB's own dialog as well.
- 最后剩下的提示也都换成了 AMB 自己的弹窗：扫描设置没改成、列表里的模型已经不在、节点包的标记没存上、找不到或打不开 ComfyUI Manager、没有可选的模型、LoRA 插不进去、模型检查里节点在检查后被改过。浏览器勾过「阻止此页面创建其他对话框」后，这些提示不会再悄悄消失；每条都有标题，点「确定」或按 Esc 只关掉这条提示。在选模型的窗口上弹出的提示，按 Esc 只关提示，选模型的窗口还在。AMB 的界面里从此不再用浏览器自带的弹窗。
- The last notices use AMB's own dialog too: a scan setting not changed, a listed model that is gone, a node pack mark not saved, ComfyUI Manager not found or not opening, no model to pick, a LoRA that cannot go in, and a node changed after Model Check looked at it. They no longer vanish once the browser was told to block extra dialogs; each has a title, and OK or Esc closes only that notice. Over the model picker, Esc closes the notice and leaves the picker open. AMB no longer uses the browser's own dialogs anywhere.

## v1.67.2 (First-run card, Civitai key box, GGUF/.pth & Ask-first fixes) — 2026-12-09

- 点副驾驶顶部的任务名（尚未开始时点「新任务」），选「先问我」即可调整 AI 权限。追加配方时，模型列表和指纹记录也会保留 `.pth` 模型。
- Open the task menu at the top of the co-pilot and choose “Ask first” to change AI permissions. Appended recipes now recognise `.pth` model values and carry their saved fingerprints to the new nodes.
- 第一次打开时的欢迎卡，点一下卡外空白或按 Esc 只是暂时收起，下次回到主页还会出现，Key 框里打了一半的字也还在；只有点「先随便逛逛」（或右上角 ×）才不再自动弹出。随时可以在 设置 →「备份与帮助」→「首次设置」重新打开它 (#33)。
- The first-run welcome card no longer goes away for good on a click beside it or Esc: it is only tucked away, comes back on the next visit to Home, and keeps a half-typed key; only "Browse first" (or its ×) stops it opening on its own. Settings → Backup & Help → "First-time setup" opens it again at any time (#33).
- 扫描页和设置里的「设置 Civitai Key」改用 AMB 自己的输入框：浏览器勾过「阻止此页面创建其他对话框」后，按钮不再点了没反应；很长的 Key 也能完整存下 (#33)。
- "Set Civitai key" on the scan page and in Settings uses AMB's own box: it no longer looks dead once the browser was told to block extra dialogs, and long keys are saved whole (#33).
- 「当前节点」选中 GGUF 加载节点时，照常显示模型卡和更换模型的按钮；模型选择器和工作流卡片也认得 `.gguf` 模型。
- Current node shows the model card and its Change button for GGUF loaders too; the model picker and workflow cards recognise `.gguf` models.

## v1.67.1 (AI run_workflow receipt tracking fix) — 2026-12-09

- 修好 v1.67.0 里 AI 出图「图出来了，AI 却说跟不上」：ComfyUI 已经收到并跑完，AI 却收到「This ComfyUI frontend did not announce its queue request」，拿不到结果。这发生在前端不发通知，或别的插件先等一下再交给前端的时候。现在这几种情况都能拿到回执：老前端、新前端、被别的插件包了一层的前端、什么通知都不发的前端。你在 AI 出图时手动点的「运行」，也不会被算成 AI 的。
- Fixed v1.67.0 AI runs that ComfyUI ran but AI could not follow ("This ComfyUI frontend did not announce its queue request", #32): a frontend that announces nothing, or another extension awaiting before the native queue, now still gives the receipt. Older, QueueSubmission, extension-wrapped and silent frontends are all followed, and a Queue you press during an AI run is not taken as the AI's.

## v1.67.0 (Workflow Reading View, Modern Redesign, Model Fix Sync & AI Fullscreen) — 2026-12-09

### 亮点 / Highlights

- **工作流「阅读视图」与左纸右盘拼装编辑**：工作流详情新增「阅读 | 参数」双视图（浏览器自动记住上次停留视图）；阅读态以暖纸/深色现代排版展示想法、步骤、带封面模型卡、实时随预设变化的关键参数与效果图，无草稿自动起稿；编辑态采用左纸右盘拖放吸附拼装台，纯 JSON 固定块协议随工作流与配方包分享，安全无脚本。
- **Workflow Read view & assembly-table composer**: Workflow details gain a remembered **Read | Values** switch; Read presents a modern paper card (idea, numbered steps, covered model cards, live preset-driven key values, and pictures, auto-drafted when unsaved), while Edit offers a left-paper / right-parts-tray drag-and-snap composer stored as safe, script-free JSON blocks that travel in packages.

- **工作流「参数视图」与「搭配」全面焕新 + 现代工作流解析**：参数视图统一纸面视觉，默认按采样阶段分组、泳道悬停解释；搭配列表与详情重做并严格保留原始 LoRA 精度；工作流解析器全面适配 Flux 拆分采样、rgthree Power Lora Loader、视频帧率、子图与开关，并经 732 个 ComfyUI 官方模板体检统一至工作流页、当前节点与 AI 路由。
- **Redesigned Values view, Combos & modern workflow parser**: The Values view shares the paper layout with stage grouping and hover flow explanations; Combos list and details are redesigned while preserving exact saved weights; the workflow parser handles Flux split samplers, Power Lora Loader rows, video settings, subgraphs, switches, and patterns from 732 official ComfyUI templates across Workflows, Current node, and AI routes.

- **缺失模型闭环修复、预设可视化选模与新版版本历史**：统一顶栏/阅读/参数三处模型清单（补齐 ModelPatchLoader / Anima LLLite 等控制与补丁模型）；缺失模型可就地按指纹/大小候选或手动修复，画布「模型检查」修正后可询问同步回写来源卡片及其他同失效路径卡片，并同步更新同死链预设与支持版本回退；版本历史去除重复元数据快照与长指纹码，改为纸面时间线 + 人话原因并支持一键合并旧重复版本；新建预设全面接入 AMB 可视化模型选择器。
- **End-to-end missing-model fixes, visual preset picker & slim version history**: Header, Read, and Values share one model list (covering ModelPatchLoader / Anima LLLite control & patch models); missing models can be fixed in place or synced back from canvas Model Check to saved workflow cards and matching stale presets with version backups; Versions drops duplicate metadata snapshots and raw hashes for a plain-reason paper timeline with one-click merge of legacy repeats; New preset picks models via AMB's visual picker.

- **AI 副驾驶真全屏与大图对比 + 新版 ComfyUI v0.47.4 兼容 (#32)**：宽窗升级为记住选择的真全屏覆盖，竖图限高完整显示并新增全屏「大图对比」灯箱（滚轮缩放、拖动、多图切换）；适配新版 ComfyUI（`QueueSubmission`，如 `v0.47.4`）队列机制，修复 AI `run_workflow` 报错 (#32)；当前节点按原图连线分组并支持兼容采样器/单 LoRA 节点跨节点互套共享参数。
- **AI co-pilot true fullscreen, full-size compare & ComfyUI v0.47.4 fix (#32)**: Wide view becomes a remembered true fullscreen overlay with portrait height capping and a fullscreen Compare lightbox (zoom, pan, multi-image switcher); supports newer ComfyUI frontends using `QueueSubmission` (e.g. `v0.47.4`) so AI `run_workflow` works cleanly (#32); Current node groups sets by graph context and maps shared parameters across compatible KSampler and single-LoRA nodes.

### 全部改动 / Every change

- 新版 ComfyUI（前端把提交队列拆进 QueueSubmission，如 v0.47.4）上 AI 的 run_workflow 不再报「This ComfyUI frontend cannot identify queue requests」：AMB 改为在提交那一刻从前端自己发出的通知里认出这一次请求，旧版前端照旧。ComfyUI 正在提交别的一批时，AI 会被告知「等它交完」，不会把别人的图记成自己的，也不会卡住。
- On newer ComfyUI (the frontend moved queue submission into QueueSubmission, e.g. v0.47.4) AI runs no longer fail with "This ComfyUI frontend cannot identify queue requests" (#32): AMB recognises its request from the event the frontend sends as it files it; older frontends work as before. When ComfyUI is already submitting another batch, AI is told so instead of taking that batch's prompts or waiting forever.
- 在工作流详情里修好缺的模型（或从模型检查同步回卡片）时，这个工作流的预设里同一个节点、同一个位置也还是那个死文件的，跟着一起换，不会再冒出一个指向死文件的「1 处不同」预设；存的是别的模型的预设不动。恢复修复前的版本时，预设也一起回去。以前修过、预设还停在旧文件上的，详情里会提示并可「一起改好」。本机已有的模型不能在详情里替换。
- Fixing a missing model in workflow details (or syncing Model Check's fix into the card) now changes the workflow's presets that hold the same dead file in the same node and slot, so no preset pointing at the dead file turns up as "1 difference"; a preset holding another model there keeps it. Restoring the version from before the fix puts the presets back too. Presets an earlier fix left behind are pointed out with "Fix them too". A model this computer has cannot be replaced from the details.
- 版本历史只在工作流结构、默认参数变了，修了缺的模型，或恢复版本前才多一条；改名、标签、备注、封面和阅读排版不再刷出一模一样的版本。每条写明原因（如「修复缺失模型：A → B」「恢复版本前自动备份」）和时间，界面换成纸面时间线，去掉了指纹码和复制按钮，保留「对比此版本」「恢复此版本」。修模型后「现在的工作流」时间会更新。
- Version history only gains an entry when the workflow or its default values change, a missing model is fixed, or before a restore; renaming, tags, notes, the cover and the reading layout no longer add identical versions. Each entry says why ("Missing model fixed: A → B", "Backup before a restore") and when, on a paper timeline without fingerprints or copy buttons; Compare and Restore stay. A model fix updates the workflow's last-changed time.
- 新建预设时，模型类参数（底模、UNET、LoRA、Power Lora Loader、VAE、CLIP、ControlNet、模型补丁等）改为点开 AMB 的模型选择窗挑本机模型，显示封面和 AMB 名字，不用再手打路径；「笔记名称」改为「预设名称」，去掉了顶上的长说明，版式换成纸面。预设里本机有的模型在参数页可以点开模型详情；在「阅读」里按预设看时，模型卡片显示预设换上的模型并轻标「这个预设换成了它」。
- A new preset's model values (checkpoint, UNET, LoRA, Power Lora Loader rows, VAE, CLIP, ControlNet, model patches…) are picked from this computer's models in AMB's picker, with covers and AMB's names, instead of typed paths; "Note name" is now "Preset name", the long hint is gone and the editor uses the paper layout. A preset's models on this computer open their details from the Values page, and reading by a preset shows the model it uses instead, marked "This preset uses it instead".
- 以前修过、预设还停在旧文件上的工作流，现在只按那个节点自己会去读的文件夹判断：别的文件夹里正好有个同名文件（比如模型补丁文件夹里的同名 LLLite 修复模型）不再让它被漏掉；在详情里修缺的模型时也一样，同名文件在别的文件夹里不算「本机有」。
- Presets left on an old file are now judged by the folders their node actually reads: a file of the same name in another folder (say a model patch named like the LLLite tile model) no longer hides them; fixing a missing model likewise no longer counts a same-named file in another folder as "on this computer".
- 版本历史里以前的规则留下的、和前一条一模一样的版本，「版本」页上方会提示有几条，按「合并」放进回收站，每一串只留最早的一条。
- Versions the old rule left that repeat the one before are counted at the top of Versions; "Merge" sends them to the Recycle Bin, keeping the first of each run.
- 工作流详情记住你上次停在「阅读」还是「参数」：下次打开任何工作流都先停在那里（还没存过阅读视图的自动起一份草稿）。从没切换过时照旧。
- Workflow details remember whether you last chose Read or Values and open there for every workflow (a workflow without a saved reading view gets a draft). Until you choose, it works as before.

- 工作流详情的顶栏、阅读视图和参数页改用同一份模型清单：控制类、补丁类模型（如经 ModelPatchLoader 加载的 Anima LLLite 修复模型）不再出现「顶栏全绿、阅读说本机没有、参数里看不到」。缺的模型可以直接点开：看存的文件、节点、大小和指纹，指纹或大小对得上的本机文件标「本机有候选」，一键「换上并保存到工作流」，也能从本机同类模型里挑；换之前自动存一个版本，随时改回。
- Workflow details read one list of models in the bar, the Read view and the Values page: control and patch models (like the Anima LLLite tile model loaded through ModelPatchLoader) no longer show green in the bar, missing in Read and nowhere in Values. Click a missing model to see what was saved, take a file here that matches by fingerprint or size, or pick one of the same kind; the card keeps its old version first.
- 在画布上用模型检查换好模型后，模型检查页和画布提示条多一个「同步到工作流卡片…」：画布来自的卡片默认勾上，其他用到同一个旧文件的卡片列出来但不勾，指纹对不上的不能勾；每张先存版本再改，同节点同死链的预设同步更新，搭配与其他模型的预设不动。
- After Model Check fixes models on the canvas, "Sync to saved workflows…" saves the fix into the card the canvas came from (ticked) and, if you tick them, other cards naming the same old file; a card whose recorded fingerprint differs cannot be ticked. Each card keeps its old version; presets holding the same dead file in that slot update together, while other presets and combos stay as they were.

- 搭配列表列出主模型、LoRA 数和缺项。详情按配方展示，槽位可临时换模、恢复，也可明确保存更换。节点和接线细节可展开。放置时保留 LoRA 强度的原始精度。
- Combo cards show the main model, LoRA count and missing files. Open the recipe to preview a slot change, restore or save it, inspect wiring, and place the saved settings on the canvas with the original precision.

- 参数视图沿用阅读视图的纸面和卡片。默认按采样阶段整理节点，共用节点只列一次。流程块可悬停查看用途，预设改动同时标在流程图、常用参数和节点值上。
- The parameter view shares the reading layout and groups nodes by sampling stage. Hover or focus a flow block for its role and settings. Preset changes appear in the diagram, main values and node groups.
- 工作流阅读和编辑共用纸面排版。步骤序号在悬停或聚焦时变成拖动手柄，模型笔记放在封面下方，关键数值放大。当前卡片的操作按需浮现，窄屏和触屏保留轻提示。零件盘改为分段切换，长列表随正文滚动。
- Read and Edit share the same paper layout, with visible step numbers, notes below model covers and larger key values. Card controls appear on hover or focus and stay lightly visible on narrow and touch screens. The parts tray uses a segmented switch and long lists scroll with the page.
- 当前节点按原图连线显示采样阶段、主模型和提示词方向。参数列表优先展示可直接套用的方案，展开其他使用条件即可对比或套用。普通与高级 KSampler、两种单 LoRA 加载器可按字段名互套共享参数并撤销。
- Current node shows the sampling stage, model and prompt role from the original graph. Compatible sets appear first. Expand other contexts to compare or apply them. Standard and advanced KSamplers and the two single-LoRA loaders can exchange their shared settings with undo.
- 工作流详情的流程图能读懂更多现代工作流：Flux 等分拆采样（引导器、调度器、采样器选择、FluxGuidance、SplitSigmas）、rgthree Power Lora Loader（只算开着的行和各自强度）、视频（帧数、帧率、保存视频）、子图和 ComfyUI 开关。读不出的值不猜。每个方块一行写出关键数值（步数、放大倍数和重绘、强度），模型按 AMB 的名字显示，跟随「显示文件名」开关。
- Workflow details read more modern workflows: split samplers (guider, scheduler, sampler pick, FluxGuidance, SplitSigmas), rgthree Power Lora Loader (only rows that are on, with their strengths), videos (frames, frame rate, video save), subgraphs and ComfyUI switches. Values that cannot be read are not guessed. Each box shows its key values on one line (steps, enlargement and redraw, strength), with models by AMB's names that follow the "Show file names" switch.
- 工作流和预设没写说明时，说明的位置显示一句自动生成的工艺摘要，点一下仍可写自己的说明，不会覆盖已有说明。点流程图里的阶段或部件，下面只看它的参数，再点一下或点「显示全部」恢复；切换预设时改动标成橙色，旧值划掉。Power Lora Loader 在参数里一行一个 LoRA。
- Workflows and presets without notes show a one-line summary of what the flow does in the notes' place; click it to write your own, existing notes are never replaced. Click a stage or part in the flow to see only its values below; click again or "Show all" for everything. Preset changes stay orange with the old value struck out. Power Lora Loader values list one LoRA per line.
- 工作流详情多了「阅读」视图：像一张清爽的配方卡，写着这个工作流的想法、① → ② 的步骤、用到的模型（封面、名字、本机有没有、为什么用它）、关键参数和效果图。点连着阶段的步骤直接跳到「参数」里那一段；关键参数跟着切换的预设实时变。没写过的工作流点「阅读」会按工作流自动起稿。「编辑」是左纸右盘的拼装台：左边按成品的样子排着各块，字在原处直接改；右边零件盘列着这个工作流的模型、步骤、关键参数（种子这类每次都变的值默认不列）、效果图和文字块，点一下自动放进合适的位置，或按住拖到纸上想要的地方，块和块里的每一项都能拖着换位置，同一类可以放好几块。保存后下次一打开就是阅读。阅读视图随工作流保存和配方包分享一起带走，只存纯文字和对工作流的引用。
- Workflow details get a Read view: a clean recipe card with the workflow's idea, its steps as ① → ②, the models used (cover, name, whether this computer has them, why), key values and pictures. A step tied to a stage jumps to that stage under Values; key values follow the preset chosen. A workflow without one gets a draft written from the workflow. Edit opens an assembly table: the paper on the left laid out as it reads, its words typed in place, and a parts tray on the right with the workflow's models, steps, key values (values that change on every run, like the seed, hidden until asked), pictures and a text block; click a part to put it where it fits, or drag it where you want it, drag blocks and their entries to reorder, and use one kind of block more than once. Once saved the details open on it. It is saved with the workflow and travels in packages, as plain text and references into the workflow only.
- 用本机 732 个 ComfyUI 官方模板体检后补齐了通用读法：改图和参考图、图生视频、改视频、音频、3D 模型各说各的活；手写步进表（ManualSigmas）算出步数；潜空间放大器（如 LTX 的 Upsampler）算放大；中转点（Reroute）不再被当成模型加载器；对比、开关、批处理等工具节点不再算后处理。纯云端 API 模板和没有采样器的工具流不编阶段。
- Checked against the 732 official ComfyUI templates installed here, workflow details now read more shapes in general: editing or referencing a picture, video from a picture, changing a video, sound, 3D models; hand-written sigmas as steps; latent upsamplers as enlargement; a Reroute is no longer taken for the model loader; compare, switch and batch nodes are no finishing steps. Cloud-only API templates and tool flows without a sampler get no made-up stages.
- AI 工作台看工作流的路线说明（list_workflows）改用和工作流页、当前节点同一套读法：能看懂分拆采样、子图、开关、Power Lora Loader（带强度）、视频、改图、音频和 3D。
- The AI's one-line route of a workflow (list_workflows) now reads it the same way as the workflow page and Current node: split samplers, subgraphs, switches, Power Lora Loader rows with strengths, videos, picture edits, sound and 3D.
- 点流程图阶段后，下面节点参数里的模型显示 AMB 名称，跟随「显示文件名」开关；常见节点标题和后处理方块用中文人话名（如「颜色对齐」「画面锐化」「采样算法」），英文类名淡淡地跟在后面或在悬停里。流程图上方一句淡淡的提示说明可以点；「这次会跑」改成「生效中」，「新预设」「应用到当前画布」「默认参数」悬停有一句解释。
- After picking a stage, model values in the node list show AMB's names and follow the "Show file names" switch; common nodes and finishing boxes go by plain names (Colour match, Sharpen, Sampler) with the class name pale after them or in the tooltip. A faint line over the flow says it can be clicked; "Runs here" now reads "In use", and New preset, Apply to current workflow and Default values explain themselves on hover.
- AI 副驾驶的「展开宽窗」换成真正的「全屏」：铺满整个浏览器窗口，画布和 ComfyUI 顶栏都盖住，左边任务列表、右边宽敞的对话；选了全屏会记住，重开、换任务、新任务、任务跑完都不再缩回贴边，全屏时新任务也不跳桌面小窗，只有点「缩回贴边」或「在画布上看」才回到贴边。
- The AI co-pilot's Wide view is now a real Full screen: the whole browser window, canvas and ComfyUI's bars covered, the tasks at the left and a roomy conversation beside them. The choice is remembered: opening again, another task, a new task or a task ending no longer drop back to the edge, and a new task stays there instead of the desktop window; only Back to the edge or Show on canvas dock it.
- 对话里的前后对比图（拖线对比、左右并排）最高约半个窗口，竖图从头到脚完整显示，上面的对话和下面的输入框同屏可见；图上「大图对比」铺满窗口拖线对比，滚轮或按钮缩放、放大后拖动画面，任务出了好几张图时能换左右两边比哪两张，Esc 回到对话。
- Before-and-after pictures in a conversation (the slider, side by side) stand at most about half the window tall, a portrait shown head to feet with the talk above and the message box below in sight; "Compare full size" on them opens the pair over the whole window: drag the line, zoom with the wheel or buttons, drag to look around, pick which two of the task's pictures to compare, Esc back to the conversation.

## v1.66.0 (Poses, Official Templates, Auto Model Recovery & Current Node Redesign) — 2026-12-07

### 亮点 / Highlights

- **标准姿势库（BODY-18）与 ComfyUI 官方模板直通**：新增 24 套 BODY-18 骨架预设与实时预览窗（镜像/缩放/移动，按画布底模自动配对 ControlNet 或 Anima LLLite，一键接入且一次 `Ctrl+Z` 撤干净）；工作流页新增「ComfyUI 官方模板」中英文检索与依赖体检（缺模型直通模型检查下载，缺节点直通 Manager），AI 也能直接调用本地可跑的官方模板并在副驾驶标出中文名。
- **Standard BODY-18 poses & ComfyUI official templates**: 24 BODY-18 skeleton presets with live preview (mirror, scale, move; matched to your canvas base model's ControlNet or Anima LLLite and applied in one `Ctrl+Z`); Workflows gains a searchable **ComfyUI templates** tab showing what runs locally or what is missing, and the AI can pick ready official templates by name.

- **模型检查打开即自动放回 + 记住你的选择 + 大库提速**：拖进工作流时，本机同指纹文件（改名或换文件夹都认）以及你以前在这个工作流里亲手选过的模型会在打开瞬间自动换好（画布顶部一句说明并可一键撤销，设置里可开关）；支持同名批量确认、跨工作流推荐与官方模板指纹，复用目录清单和侧车指纹大幅提速。
- **Model Check auto-recovery on open & faster lookups**: Opening a workflow puts back same-fingerprint local files (even renamed or moved) and your remembered per-workflow choices before ComfyUI marks nodes red, with an undoable banner; adds batch same-name confirmation, cross-workflow suggestions, official template hashes, and faster directory/sidecar reuse.

- **AI 副驾驶桌面小窗闭环、开局带图/文件与视频封面**：开任务一步直达桌面小窗并复制交接语，小窗内可挑图、看成果、继续开新任务；开新任务直接支持选图/拖图/`Ctrl+V` 粘贴截图及附带 `.json` 工作流摘要 / `.txt`/`.md` 笔记；AI 工具箱、展台、选项卡与快速搜索全面支持视频封面（默认取海报、悬停播放、无海报回退首帧）；`get_situation` 暴露真实显存并强化失败定位提示（AD-038 保下限不压上限）。
- **AI desktop window loop, start-page attachments & video covers**: Tasks open straight into the desktop window with one-press copy, in-card picking/results and new tasks; new tasks accept local/dropped/pasted pictures plus `.json` workflow summaries and `.txt`/`.md` notes; video covers work across the AI workbench and quick search (poster first, hover play, first-frame fallback); `get_situation` reports GPU VRAM and failed runs pinpoint the exact node and error.

- **「当前节点 → 参数」人类视角重做 & 全站统一模型名称**：默认只看差异，每张卡首行先给一句人话结论（跨底模 / 仅模型版本不同 / 仅换同底模模型 / 改了哪些参数 / 完全一致缩成灰卡），优先显示目标模型封面与清晰出处，拆分互不打架的模型与参数撤销按钮，按节点槽位排序并折叠同工作流其他节点；全站统一默认按 AMB 正式名和版本称呼模型（同模型版本差异压缩为 `模型名：旧版 → 新版`），并根治全站滚动卡片穿透顶栏按钮的问题。
- **Current node redesigned & unified AMB model naming**: Opens on differences with a one-line conclusion (cross-base, version-only, same-base model, parameter changes, or compact match), target model covers, clear source links, separate undoable model/parameter buttons, slot-first ordering, and folded sibling nodes; models use AMB names and versions everywhere (version-only diffs collapsed) and all scroll boxes clip clicks cleanly.

### 全部改动 / Every change

- 当前节点的参数卡和并排表头优先显示目标模型封面，点击可放大图片或播放视频。出处链接写明来自哪个工作流或搭配。AI 工作台的模型卡悬停可播放视频，小缩略图显示静帧。没有海报时会从原视频取首帧。
- Current node cards and comparison headers show the target model cover first. Open it to enlarge an image or play a video. Source links identify the workflow or combo. AI workbench model cards play video covers on hover, while small thumbnails show a still. A missing poster falls back to the video's first frame.

- 「当前节点 → 参数」默认只看差异。每张卡先说明是换版本、跨底模还是改了哪些参数，只差本机已有模型时可以直接换。有参数和模型两种变化时，「套用这 N 项参数」和「只换模型」分别生效，都能撤销。相同方案缩成灰卡，同工作流的其他节点点开才显示。仅精度等默认值相同时，顶部不再提示“最接近”。读取方案缩略图时，超过像素上限的图片会单独跳过。
- Current node opens on differences. Each set describes the model version, base or parameters that differ. Model and parameter changes have separate undoable buttons. Matching cards stay compact, other nodes from the same workflow open on demand, and a shared default alone no longer suggests a closest match. An oversized output image is skipped when looking up set thumbnails.

- 页面往下翻以后，点顶上的按钮（贴边、全屏、关闭、返回等）不会再点到被翻到下面的卡片上。工作流页最明显（往下翻后点贴边按钮会打开一个工作流），主页、图库、搭配、AI 工作台、动态页也有。这次所有能翻的区域一起修好，提交前的自动检查也会拦住以后新做却漏了的地方。
- After scrolling a page down, the buttons at the top (dock, full window, close, back) no longer go to the card scrolled under them. The Workflows page showed it most (pressing dock opened a workflow); Home, Gallery, Combos, the AI page and Activity had it too. Every scroll area is fixed at once, and the structure check now stops a new one that lacks the fix.

- 模型统一用 AMB 记下的名字称呼：「当前节点」卡片、参数对比、模型列表卡片都显示 C 站正式名（或你自己起的名字）加版本，例如「MiaoMiao RealSkin · Anima1.3」，不再是一串文件名；没认出来的模型照旧显示文件名。三处都有「显示文件名」开关，勾上就全部换成本地文件名，记在浏览器里；鼠标停在名字上能看到本地文件。
- 从「当前节点」打开模型详情时，“这里有 N 个版本”不再把当前版本多算一遍（以前会出现两个一样的版本）。
- Models are called by the name AMB keeps for them: the Current node card, Parameter compare and the model cards show the Civitai name (or yours) with its version, such as "MiaoMiao RealSkin · Anima1.3", instead of a file name; a model never matched keeps its file name. Each place has Show file names, which switches all of them to the files' own names and is remembered in this browser; hovering a name shows its file.
- Model details opened from the Current node panel no longer list the shown version twice among "N versions here".

- 同一个模型只是版本不同时，参数对比和「当前节点」只标版本变化，例如「MiaoMiao RealSkin：Anima1.2 → Anima1.3」，窄侧栏里不再因为名字太长看不出差别。工作流卡片和详情、参数集、搭配里的 LoRA 也改用 AMB 的模型名和版本，跟着「显示文件名」开关一起换。
- 开新的 AI 任务时就能带上电脑里的图片和档案：「改一张图」可以从电脑选图、拖进来或 Ctrl+V 粘贴截图；「照我说的出图」「说想要什么，AI 安排着跑」「看懂我的画布」可以附带最多 4 张图片和 3 份档案（工作流 .json、.txt / .md 文字），开始后随第一条留言交给 AI。档案只当文字读，工作流只说明用了哪些节点和模型，不会放上画布或执行；太大、不支持的文件会直接说明。
- One model in two versions shows only the versions in Parameter compare and Current node, "MiaoMiao RealSkin: Anima1.2 → Anima1.3". Workflow cards and details, parameter sets and a combo's LoRAs name models by AMB's name and version too, following Show file names.
- A new AI task can bring pictures and notes from your computer: Change a picture takes one chosen, dropped or pasted; Draw what I describe, Say what you want and Explain my canvas take up to 4 pictures and 3 notes (a workflow .json, words in .txt / .md), handed to the AI with the first message. Notes are read as words only, a workflow is only described (its nodes and models), never put on the canvas or run; files too large or of another kind are said at once.

- `get_situation` 显示 ComfyUI 估算的总显存和可用显存。5D 潜空间遇到 `ConditioningSetAreaPercentage` 报错时，失败摘要建议用像素坐标版，或用 `ConditioningSetMask` 的 `default` 模式。`get_toolbox(skill="poses")` 移除了固定的姿态强度和结束区间建议。
- `get_situation` shows total GPU memory and ComfyUI's estimate of available GPU memory. The 5D-latent area error hint names pixel coordinates and `ConditioningSetMask` in `default` mode. The pose toolbox dropped its recommended strength and end ranges.
- 「修手·先放大再修」去掉了指向未收录的 FLUX-Fill 做法的提示。
- The enlarge-then-fix hands guide dropped its reference to an unavailable FLUX-Fill block.

- AI 悬浮窗切换任务或关闭时会收起看图器。新任务复制交接语后打开桌面窗，少等一次任务列表请求。
- 工作流自动放回模型后直接更新缺失数量；快速切换标签页或撤销时，横幅和模型检查页跟随当前画布。
- 打开工作流时，模型检查复用目录清单与侧车指纹，大模型库中查找已移动或真正缺失的模型更快。
- 模型检查记住你补过的模型：别人的工作流拖进来，本机有同一个文件（只是改了名或换了文件夹）的，打开时就自动换好，ComfyUI 不再标红；你在模型检查里、或直接在节点下拉框里亲手选过的模型，会按工作流记下来，下次拖进同一个工作流也照样换好。画布上方一句话说换了几个、为什么换，「撤销」一下全换回去；模型检查页里能「忘掉这个选择」。设置 → 工作流与工具 有开关。记住的只是你的选择，不会当成“同一个文件”的证据；只同名的模型照旧不会自动换。
- 模型检查更省事：工作流里同名的几个模型，可以「同名的 N 个都用上」一次确认（仍算你选的）；你在别的工作流里给同名模型选过的，会作为建议出现在那一行。本机有同一个文件的几份拷贝时不再说“分不清”，直接用同名的那份；只是大小一样、指纹不同的文件不再报“对不上”，就是没有。ComfyUI 官方工作流自己带的模型指纹也拿来认模型。
- Model Check remembers how you fixed a workflow: models this computer has as the same file (renamed or moved) go back in as the workflow opens, before ComfyUI marks anything red; models you chose by hand, on Model Check's page or in the node's own drop-down, are remembered per workflow and put back the next time you drop it in. A bar over the canvas says how many and why, Undo takes them all out, and Model Check's page can Forget a choice; Settings → Workflows & Tools has the switch. A remembered choice is never treated as proof of the same file; a name alone still never changes a model by itself.
- Model Check takes less work: models of the same name can be taken all at once (still your choice); a choice you made for a model of the same name in another workflow shows as a suggestion; copies of one file are no longer "unclear" (the copy of the same name is used); a file of the same size but another fingerprint is simply not here, no longer a conflict; the fingerprints ComfyUI's own templates carry count too.

- AI 用了 ComfyUI 官方模板时，副驾驶里写清是哪一个：缩略图、中文名、一句它是做什么的，点「看看这个模板」直接看它的详情；照模板出的图下面写“用了：官方模板「名字」”，画布挂牌和新标签页也用模板的中文名，不再是一串内部名字。
- When the AI takes one of ComfyUI's templates, the co-pilot says which: its picture, its name in your language and what it does, with See this template for its details; pictures made from it say so, and the canvas card and the new tab use the template's own name.

- 开任务第一步就进桌面小窗：浏览器支持时，按下回车那一下挂牌就放到桌面小窗里，给 AI 的话也复制好了，直接去 AI 软件粘贴，不用来回切窗口。
- 小窗里能挑图、看成果：AI 让你挑图时，图直接排在挂牌上，点一张就选上，角上能放大看；出了图有一条「成果 N 张」，点小图就在挂牌里看大图，左右翻页。
- 从小窗「放回画布」后，头部下面有一条醒目的「已放回画布 · 回到桌面小窗」，一点就回去。
- A task now starts straight in the desktop window where the browser has one: the same press copies the line for the AI, so you go paste it without switching back. The card shows pictures: the AI's pick among pictures is answered on the card (press to pick, a corner button to see it big), results show as a row with a viewer inside the card. Back on the canvas from the desktop window, a bar under the head leads back there in one press.

- 开新任务也能在小窗里完成：副驾驶「新任务」页按「看画布」或「桌面小窗」，挂牌变成小号的开始页（写到一半的字跟过来），在里面写一句、回车就开任务，挂牌原地变成这个任务的挂牌，桌面小窗一直盖在 AI 软件上，不用再回 ComfyUI。任务挂牌上多了「新任务」，接着开下一个；还没有 AI 接手时，挂牌上直接有「复制给 AI 的话」。
- 引导用上桌面小窗：副驾驶第一次带你看一圈时，最后一站就是「桌面小窗」；还没有 AI 接手时，主按钮变成「复制，并放到桌面小窗」（复制完去 AI 软件贴，小窗跟着）；你切到别的软件再回来，「桌面小窗」按钮会亮起并冒个小气泡，一点就放上去。气泡最多出三次，点「知道了」或用过一次就不再出。
- Leading to the desktop window: the co-pilot's tour ends on it; while no AI has taken a task, the main button is Copy, then to the desktop window; coming back from another app lights the button with a small bubble, one press away. Three times at most, never again after Got it or once used.
- New tasks start in the small card too: on the co-pilot's New task page, Canvas or Desktop window turns the card into a small start (words typed so far come along); one line and Enter starts the task, and the card becomes that task's card where it is, so the desktop window stays over your AI app. Task cards gain New task for the next one, and a task no AI took yet offers Copy the line for the AI right on the card.

- AI 搜索官方模板时，每个候选只检查一次。即使前 100 个匹配都能运行，也能列出后续模板的缺项。

- 官方模板支持中英文检索，显示本机缺失模型与节点。AI 工作流搜索最多附上 5 个依赖齐备的本地模板，另告诉 AI 还有几个匹配但跑不了，并点名其中最多 3 个各缺什么。

- 沙盒切换与姿势写盘互斥。姿势文件错误隐藏本机路径；损坏或无法读取的单个模板不再打断整页检索。

- AI 的出图失败时，告诉它 ComfyUI 停在哪个节点、报了什么错（只留文件名，不带文件夹），不再只有一句“运行出错”让它乱猜。

- AI 插入姿势时会读取所选采样器的画幅。可用 `pose_options` 调整镜像、缩放、上下位置，或指定宽高。

- 新增 24 套 BODY-18 姿势，含叉腰、背影、蹲姿、侧躺、欢呼和双人牵手。AI 可直接选用预设或用户保存的骨架，连接适配的 ControlNet 或 Anima LLLite；AI 开任务时就会被告知没有参考图也能用标准姿势。

- 新的「标准姿势」窗口：主页「更多工具」和出图方法里「按骨架画」的「挑选姿势」都能打开。按分类挑火柴人，镜像、调大小和上下位置时预览马上跟着动；「接到当前画布」先按画布底模核对姿势控制模型，再接到采样器上，一次 Ctrl+Z 撤干净。也能只存成图片、存为我的姿势、导入骨架图。姿势图存在 ComfyUI 的 input 文件夹里，名字以 `amb_pose_` 开头。
- A Standard poses window, from Home's More tools or Browse poses on the Follow a skeleton way: pick a stick figure by category, mirror, resize and move it with a live preview, then Apply to canvas (checked against the canvas model's pose model first, wired to the sampler, one Ctrl+Z to undo), Render to input, Save as my pose or Import a skeleton.

- 工作流页的「官方示例」改名「示例与模板」，多了「ComfyUI 官方模板」标签：边打字边搜，可只看本机能直接跑的、隐藏付费 API 模板；每张卡标明本机可跑、缺模型、缺节点或需联网 API。详情里缺的模型交给模型检查下载，缺的节点去 Manager 找，也能直接在新标签页打开。
- Official examples on the Workflows page is now Examples & templates, with a ComfyUI templates tab: search as you type, show only what runs here, hide paid API templates; each card says ready, missing models, missing nodes or paid API. A template's details send missing models to Model Check's download dialog and missing nodes to ComfyUI-Manager, and open it in a new tab.

## v1.65.3 (Backend and MCP performance) — 2026-12-05

- 沙盒跳过可重建的索引并并行复制用户文件。退出后立刻回到真实库，后台清理刚离开的副本。
- Sandbox entry skips rebuildable indexes and copies user files in parallel. Leaving switches back immediately while the detached copy is cleaned up in the background.

- AI 完成查询或修改后直接用 `report(text=…, done=true)` 交付。搜图支持 `kept_only=true`，只翻看符合关键词的收藏图。
- The AI can finish a one-off request with a workbench report. Image search can filter to kept results before pagination and preview attachment.

- 搭配网格只传卡片摘要。打开、拖放或套用时读取所选搭配的完整数据。MCP 搜搭配复用名称与关键词索引。
- The combo grid loads cards first and fetches the full record on open, drag or placement. MCP reuses a searchable combo index.

- 同时查看模型的出图和搭配只需一次新版引擎调用；图库在本机 Windows 上用目录变更通知复用已验证的收藏结果。
- Looking up a model’s outputs and combos together takes one call to the updated engine. On local Windows drives, filesystem notifications let the gallery reuse verified keeps.

## v1.65.2 (Job sheet and Prompt Studio side by side) — 2026-12-04

- 打开任务单，左边就是提示词栏：AMB 没开就直接打开，开在别的页也切过来（正在设置页、搭配/工作流编辑区里，或有对话框开着时不动它），并默认临时停靠在画布左侧，中间留出完整画布形成三栏构图，关掉任务单或切宽屏后自动恢复原窗口。任务单开着时关掉 AMB 再点开，没指定去哪页就回到提示词栏；点模型详情、设置这类明确的跳转照常去。
- 人在别的页、或关了提示词栏时，任务单标题栏下面多一条「分镜提示词在左侧的提示词栏里改」和「打开提示词栏」，点一下回去接着改这一格。
- 和任务单并排时，提示词页左边的页面导航收起来，词库照旧收在「通用提示词库」后面，改词的地方更宽；提示词栏顶栏的「页面导航」随时展开导航，切去任何页面。关掉任务单，窗口、导航都回到原样。
- 主页标题下面加了一条可以关掉的轻提示：Rust 极速引擎没在用、这台电脑有官方预编译版、又不在沙盒里时，写着「模型和图库很大？可一键开启可选 Rust 极速引擎（不装也能用全部功能）」，「去开启」直达 设置 → 模型与网络 → 极速引擎（可选），× 之后不再出现，启用后自动不显示。只问这台电脑，不联网。
- AI 副驾驶画布挂牌上的「收成一条」「展开挂牌」鼠标停上去也写明「变小」「变大」，和其他窗口按钮一个说法。
- Opening a job sheet brings Prompt Studio up on the left: AMB opens when closed and switches over from another page (never over Settings, a combo or workflow being edited, or an open dialog), temporarily docking as a narrow sidebar at the canvas's left so the canvas remains visible between them, and restoring the window frame when closed or widened. With the job sheet open, closing AMB and opening it again with no page asked for comes back to Prompt Studio; going to model details or Settings on purpose still goes there.
- Away from Prompt Studio, the job sheet shows "Frame prompts are edited in Prompt Studio on the left" with Open Prompt Studio under its title bar, one press back to the frame.
- Beside the job sheet the Prompts page folds its page list away and keeps the prompt library folded behind Prompt library, leaving the boxes more room; Pages in Prompt Studio's top bar shows the list to go anywhere. Closing the job sheet puts the window and the list back as they were.
- Home gains a quiet, dismissable line under its title while the Rust fast engine is off, an official build fits this computer and the sandbox is off: "Large library feeling slow? Enable the optional Rust fast engine (everything still works without it)". Enable goes straight to Settings → Models & Network → Fast engine (optional); × hides it for good, and it leaves once the engine runs. It asks this computer only.
- The AI co-pilot's canvas card says Smaller and Bigger on the pointer for Fold into a line and Unfold the card too, like the other window buttons.

## v1.65.1 (Faster large libraries) — 2026-12-04

- 大库连续查询共用按需启动的 Rust 进程和 SQLite 连接，空闲 60 秒后释放。健康接口的 `modes` 可查看常驻能力。旧版协议 2 引擎和纯 Python 安装都可继续使用。
- 搭配列表只重读变动的文件。图库复用已校验的全量收藏结果；AI 搜图一次就能确认整页的收藏状态，省去逐张追问。
- 沙盒并行复制为独立文件，进入和退出都有等待提示。切换时释放数据库并清空收藏缓存。
- Large libraries reuse an on-demand Rust worker and its SQLite connections across queries. It exits after 60 idle seconds. The health endpoint reports worker capabilities in `modes`. Older protocol 2 workers and Python-only installations remain supported.
- The combo list rereads only changed files. The gallery reuses verified keep results, and AI image search confirms the entire page’s keep status in one call.
- The sandbox copies independent files in parallel, shows feedback while entering or leaving, and releases database handles and cached keeps on each switch.

## v1.65.0 (A co-pilot beside the canvas) — 2026-12-02

### 亮点 / Highlights

- **AI 副驾驶贴在画布旁边**：AI 工作台从零重做，在画布右边、不盖住画布；一条人话对话讲清 AI 做了什么，它加的节点在画布上亮一下，每一步可「在画布上看」「撤销这些改动」；要你拿主意时只在「轮到你」里问一次；点眼睛看 AI 收到的样子。「变大」展开成左边列着全部任务的宽窗，「桌面小窗」把任务盖在别的软件上一直看得见；隐私从第一句话起摆在眼前，字更大更护眼。AI 页改成「你和 AI 做过的事」。
- **An AI co-pilot beside the canvas**: the AI workbench is rebuilt from scratch on the canvas's right, never over it; one plain-words conversation says what the AI did, the nodes it adds light up, each step offers Show on canvas and Undo these changes; it asks you once, in Your turn; the eye shows what the AI got. Bigger opens a wide view with every task in a rail at its left, Desktop window keeps a task in sight above other apps; privacy shows from the first word, in larger, easier type. The AI page becomes What you and the AI did.

- **分镜任务单和提示词栏双向联动**：右键画布「任务单（批量换提示词）」，一格一条提示词；点一格，旁边的提示词栏就按词块改它，任务单里正在改的框亮着琥珀色边；「开始」依次跑画布的副本，出的图按格摆回来，每格挑一张定稿；一格的词存进提示词库，归在工作流名字下面。
- **A storyboard Job sheet, edited in Prompt Studio**: right-click the canvas, Job sheet (many prompts), a frame per prompt; press a frame and Prompt Studio beside it edits it tag by tag, the box being edited ringed in amber in the sheet; Start runs copies of the canvas one after another and brings the pictures back by frame, one chosen per frame; a frame's words keep to the prompt library under the workflow's name.

- **模型画过什么一眼看到**：模型详情直接是一排「作品」；哪里的图点一下都是大图加参数，「纯净看图」（`F`）只看图；能按图里的指纹核对模型文件、带着核对过的路径收藏整个工作流；模型详情还有带封面的「关联搭配」，LoRA 权重原样写着。
- **See what a model made**: a model's details open on its Outputs; a picture anywhere opens large with its parameters, Picture only (`F`) shows just the picture; it can check its model files against the fingerprints saved in it and keep the whole workflow with those paths; model details also list Related combos as cards with their pictures and LoRA weights as saved.

- **沙盒里随便试，不留下**：设置「备份与帮助」→「进入沙盒」，之后存的提示词、工作流、搭配、任务单、AI 任务都进一份副本，退出就整份扔掉，原来的东西一点不变。
- **Try it in a sandbox**: Settings, Backup & Help, Enter the sandbox; the prompts, workflows, combos, job sheets and AI tasks you save go to a copy, thrown away when you leave, what you had untouched.

- **提示词翻译用哪家，看得见、能换**：提示词框下面的「翻译」用纯文字写着「自动」「DeepL」「谷歌翻译（免费）」「MyMemory（免费）」，自动时写出实际翻的那家；可以只用其中一家，DeepL 密钥直接贴在设置里。
- **The translation service in plain sight**: Translate under the prompt boxes says Auto, DeepL, Google Translate (free) or MyMemory (free), on Auto the one that actually translated; keep it to one if you like, a DeepL key pasted right in Settings.

- **可选极速引擎，纯 Python 全部兜底**：新加的 Rust 小程序让「作品」、关联搭配、收藏标记更快；没装、旧版或打不开时，全部功能照样由纯 Python 跑。设置「模型与网络」写着现在用的是哪个，点「下载并安装」才去下官方预编译版（核对 SHA-256 和协议）。图库列 1 万张图快 8 倍，上千个搭配时搭配页和收藏标记快约 4 倍。
- **An optional fast engine, plain Python for all of it**: a small new Rust program speeds up Outputs, related combos and keep marks; missing, old or not starting, plain Python runs every feature. Settings, Models & Network says which one runs, and Download and install fetches the official build only when pressed (SHA-256 and protocol checked). The gallery lists 10,000 pictures 8x faster; with a thousand combos the Combos page and keep marks open about 4x faster.

- **工作流、搭配、提示词一个用法**，主页、模型检查和窄窗口更清爽；给 AI 的工具更准，隐私封得更全。
- **Workflows, combos and prompts work alike**; Home, Model check and narrow windows are calmer; your AI's tools are sharper and privacy seals more.

### 全部改动 / Every change

- 发版前体检：浅色主题下 AI 副驾驶的琥珀色提示字（「AI 等你回答」「N 个等你」）加深到看得清；提示词栏、看图器（含纯净看图）、设置里的小标签、角色语音里 9～11.5px 的小字都提到 12px 以上，深色下几处计数和小标题调亮一档；主页「更多工具」的卡片铺满一行，英文名不再挤成三行；新手引导里的叫法跟上现在的界面（工作流页的「分享与导入」、「更多」里的页面名、设置的四个标签）；提示词「翻译」菜单里按 Esc 只关菜单，不再把整个窗口或提示词栏一起关掉。
- Release check: in the light theme the co-pilot's amber words ("The AI waits for your answer", "N waiting") are a shade darker; text of 9 to 11.5 px in Prompt Studio, the image viewer (Picture only too), the settings tags and Voices is now 12 px or more, and a few counts and small headings are lighter in the dark theme; Home's More tools cards share the row instead of wrapping their English names on three lines; the tours name things as the screen does (Share and import on Workflows, the pages under More, the four settings tabs); Esc in the prompt Translate menu closes the menu only, not the window or the drawer with it.

- 提示词框那一栏的右下角多了「翻译」小胶囊（提示词页和画布旁的提示词栏都有），用纯文字写着现在用哪家：「自动」「DeepL」「谷歌翻译（免费）」「MyMemory（免费）」；自动模式下写出刚才实际翻的那家，DeepL 没翻成换了别家会标出来，鼠标停上去说为什么。点开可以只用其中一家（记在这个浏览器里）；选定的那家没翻成就直说，不悄悄换别家。DeepL 没填密钥时写明「未配置密钥」，「去填写密钥 →」直接打开设置里的密钥框；设置里的密钥改成直接贴进框里，「保存并试一句」，结果写在下面，不再弹浏览器的小窗。
- Under Prompt Studio's boxes (on the Prompts page and beside the canvas) a Translate pill says in plain words which service translates: Auto, DeepL, Google Translate (free) or MyMemory (free); on Auto it names the one that did, marks a fall back from DeepL and says why on the pointer. Its menu can keep translation to one of them (remembered in this browser); a chosen one that fails says so instead of quietly using another. DeepL without a key says No key yet, and Fill in the key opens the key's box in Settings, where the key is now pasted in place with Save and try and the result shown under it, no more browser pop-ups.

- Rust 引擎缺失、不可用或协议过旧时，作品、模型候选、关联搭配、收藏来源和 MCP 对照图自动使用 Python。
- Output history, model candidates, related combos, keep sources and MCP proof sheets use Python when the Rust worker is missing, unavailable or incompatible.

- 可通过显式本机接口安装 GitHub Release 的预编译引擎，安装前核对 SHA-256 和协议版本。
- An explicit local endpoint can install a prebuilt GitHub Release worker after checking its SHA-256 and protocol version.

- 设置 →「模型与网络」多了「极速引擎（可选）」：用大白话写着现在用的是这台电脑上自己编译的、还是下载的官方极速引擎；没有、旧版或打不开时，写明“现在以纯 Python 兼容模式运行，全部功能都能正常使用”，并给一个「下载并安装」，点了才联网（走代理，核对 SHA-256 和协议版本后才启用），打开页面时从不联网；沙盒里不能装。
- Settings → Models & Network has Fast engine (optional): in plain words whether the fast engine built on this computer or the downloaded official one is in use; when there is none, an old one or one that does not start, it says plain Python mode runs everything, and offers Download and install, which goes online only when pressed (through the proxy, used only once its SHA-256 and protocol check out); opening the page never does. Not in the sandbox.

- 「我存的」批量读取提示词正文，每批一次请求。打开、拖动和插入仍使用完整文字。
- My prompts reads full saved prompts in one request per batch and keeps the full text available for opening, dragging and inserting.

- AI 的几个窗口（副驾驶、宽窗、画布挂牌、桌面小窗）右上角的窗口按钮排成一个顺序：桌面小窗、变小、变大、关闭；变大是朝外的双箭头，变小是朝里的双箭头，鼠标停上去说清去哪；挂牌上的「置顶到桌面」也叫「桌面小窗」。
- The AI's windows (the co-pilot, its wide view, the canvas card, the desktop window) keep their window buttons in one order: Desktop window, smaller, bigger, close; bigger is the outward arrows, smaller the inward ones, and the pointer says where each goes; the card's Pop out to desktop is called Desktop window too.

- 副驾驶的宽窗：一直撑到画布底下；左边一栏是任务记录（最上面「新任务」，下面「等你的」「最近的」，正在看的亮着，点一下就换过去，最底下「全部任务」，自己滚动），右边是这个任务，和贴边时一样从上到下、铺满剩下的宽度，不再两边留大片空白；任务名旁的小箭头只剩改名、移除这些。顶栏更清楚：「桌面小窗」不再带一长串说明（鼠标停上去才写），「缩回贴边」是普通的浅色按钮，「看画布」在宽窗里不出现，「成果」「隐私」和窗口那几个按钮之间隔一条细竖线。图一排好几张，不再放到半个屏幕那么大。宽窗时 ComfyUI 右下角的缩放按钮暂时盖在下面，缩回贴边就回来。任务已经结束时，底下的留言区收成一行「这个任务已经结束了；新的要求请回到 AI 软件里说。」和「仍要留言」，把高度留给看记录。
- The co-pilot's wide view reaches down to the canvas's foot, the tasks in a rail at its left (New task, Waiting for you, Recent, the one open marked and a press away, All tasks at its foot, scrolling on its own) and the task on the right as when docked, filling the rest instead of leaving wide margins; the task's name then offers only rename, remove and the like. A calmer head: Desktop window without its long note (on the pointer instead), Back to the edge a plain quiet button, no Canvas in the wide view, a thin line between Results and privacy and the window's buttons. Pictures come several to a row instead of half a screen each. ComfyUI's zoom tools at the bottom right wait under it until it docks again. For a task that has ended, the message area is one line, "This task has ended; ask for more in the AI app." with Leave a message anyway, the height left for reading.

- 副驾驶的「桌面小窗」接好了：AI 已经做完的任务点了不再什么都没了（以前副驾驶收起来、挂牌没出来、小窗也没开），「看画布」也一样会留下挂牌；小窗关掉或点「放回画布」，回到原来开着的副驾驶；浏览器不给小窗时副驾驶留在原处。挑图时的提示改成「点对话里的一张图来选」，宽窗里图在左边也说得通。
- The co-pilot's Desktop window is wired through: on a task the AI has finished it no longer leaves nothing behind (the co-pilot folded, no card, no window), and Canvas leaves the card there too; closing the window or Return to canvas brings the co-pilot back as it was, and with no window given the co-pilot stays. A pick now says "Press a picture in the conversation", true in the wide view too.

- 沙盒：设置 →「备份与帮助」→「进入沙盒」（ComfyUI 菜单里也有），之后存的提示词、工作流、搭配、任务单、AI 任务都进一份副本，整个窗口四周一圈蓝色虚线，底下的小标签写着几点进来的；「退出沙盒」整份扔掉，原来的东西一点不变。改模型资料、下载、改设置这些会动到外面的事在沙盒里会被拦下并说明；关掉改过的任务单时是「留着」或「不要了」，不写工作流文件。适合先试一遍“存一张词卡”“把这一格都存进去”长什么样。
- The sandbox: Settings → Backup & Help → Enter the sandbox (also in ComfyUI's menu), and the prompts, workflows, combos, job sheets and AI tasks you save go to a copy, a dashed blue line round the window and a tag at the bottom saying since when; Leave the sandbox throws the copy away and what you had is as it was. What would reach outside (model notes, downloads, settings) is refused there with the reason, and closing a changed job sheet offers Keep or Don't keep it without writing the workflow's file. Handy to see what keeping one card or a whole frame looks like first.

- 词库「我存的」里有分组时，单独存的卡排在最后一行「单独存的」下面，不再看着像最后一组的。
- In the library's My prompts, with groups there, the cards saved on their own come last under their own Saved on their own line, no longer looking like the last group's.

- 任务单重做成分镜工作台的编辑这一半：画布右侧的侧栏（和 AI 副驾驶一样，不盖画布、不挡 AMB 的悬浮按钮，看很多张图时可以「宽屏看图」），所见即所得——第 1 格就是画布现在的提示词和反向词，最上面一排编号小格子的 + 复制上一格，改掉动作和场景就是下一格；画布上所有能填提示词的框（正向、反向、其他文本框）都能改，默认改正向和反向，每格里一个框一行，只显示这个框的词，点一下就到左边的提示词栏里改（旁边放不下提示词栏时就地改），名字旁的 × 拿掉，底下「每格也改」点一下加进来；每格每个框写什么，跑的时候就整个换进那个框，空着的用画布原来的词，画布上删掉了的框会明说并跳过。顶上只留两条（标题栏和编号小格子，「逐格」「列表」在编号那一行），框随词变高，不再到处是滚动条。「逐格」一次看一格、正向框最大，「列表」往下滑、宽屏时几个框并排。每格的次数是安静的 ×1，点了才改；运行设置折成一行。分镜跟着画布存：每张画布有自己的任务单，存工作流时一起存；关掉时改过的会问「保存」（连同工作流一起存）还是「不要了」，没动过的不问。
- The job sheet's editing half, redone as a storyboard workbench: a sidebar at the canvas's right (as the AI co-pilot stands, clear of the canvas and of AMB's floating button; Wide view to look through many pictures), and what you see is what runs: frame 1 is the canvas's prompt and negative as they are, + on the row of numbered tabs copies the last frame to change its action and scene, and any box on the canvas that takes a prompt (positive, negative, other text boxes) can be changed: positive and negative to begin with, a line each in every frame showing its words, pressed to edit them in Prompt Studio (in place only with no room for it), × beside a name letting it go and "Every frame also changes" taking another in; each frame's words for each go into it whole, an empty one keeping the canvas's, a box gone from the canvas said and skipped. Only two bars at the top (the head and the numbered tabs, One at a time / List on the tabs' row), and fields grow with their words instead of scroll bars everywhere. One at a time shows a frame big; List scrolls through them, its boxes side by side in Wide view. A frame's runs are a quiet ×1 until pressed; the run settings fold to one line. The frames are kept with the canvas: each canvas has its own job sheet, saved with its workflow; closing a changed one asks Save (with the workflow) or Don't keep it, an untouched one goes without asking.

- 任务单和 AMB 提示词页并排联动：侧栏开着时 AMB 窗口自动缩到它左边；打开任务单或点一格（旁边有地方时）左边就打开提示词页改这一格，套上任务单专属的样式（顶栏左边一条琥珀色细边写着“任务单 · 第 N 格”，其余都是平常的颜色，不刺眼；平时的提示词卡收进「通用提示词库 ▸」），任务单开着就一直是这个样子，不再冒出草稿。这一格要改的框排成一排小标签，点哪个就只显示哪个，大大的一块，不用上下翻；词签下面一大块地方能直接打字或粘贴一大段，马上拆成词签，框头的「清空」一下清掉（撤销能拿回来）。三边指着同一个框：在任务单里点哪个框、在提示词栏点哪个标签、在画布上点哪个提示词节点，都换到这一格的那个框。在画布上点了不在任务单里的节点，提示词栏去改那个节点，最上面钉着一条“回到任务单”，一点就回来。点词签、调权重、看中文意思、翻译、撤销都马上写进右边这一格，从词库加一张负面卡会进反向框，‹ › 换上一格下一格，「保存到提示词库」把这一格每个有词的框都存下，放在这个工作流的名字下面，词库「我存的」里同一个工作流的词卡排成一组，可以收起。选了定稿的格有「存这格的词」，存的是定稿那张图实际用的词。一格的词不再限 500 字。
- The job sheet and AMB's Prompt Studio side by side: with the sidebar open AMB's window keeps to its left; opening the sheet or pressing a frame (with room beside it) opens the Prompts page on that frame in the job sheet's own look (a thin amber stripe beside a head that says "Job sheet · frame N", everything else in the usual colours; the usual cards folded behind "Prompt library ▸"), and it stays in that look while the sheet is open, never the draft. The frame's boxes are tabs, one shown at a time and big, no scrolling up and down, with a roomy place under the tags to type or paste a long prompt (split into tags at once) and Clear to empty the box (Undo brings it back). All three sides point at the same box: a box pressed in the sheet, a tab in the studio, or its prompt node picked on the canvas. A prompt node outside the sheet picked on the canvas is edited as usual under a pinned "Back to the job sheet". Tags, weights, meanings, translation and Undo write straight into the frame, a negative card from the library goes into the negative box, ‹ › step through the frames and Save to the library keeps every box of the frame with words under the workflow's name, the library's My prompts showing each workflow's cards together in a group that folds. A frame with a chosen picture has Keep its words, the prompts that picture was made with. A frame's words are no longer cut at 500 characters.

- AI 提示词框的“取我存的提示词”窗口：窄窗口里卡片不再缩成细条，“填进提示词框”不再折成两行。
- The AI prompt box's "Take a saved prompt" window: in a narrow window its cards no longer shrink to thin bars, and its button stays on one line.

- 任务单的出图按分镜归拢（看图这一半）：“按分镜”一格一行，这一格所有轮次的图横排，“再抽一张”给这一格再跑一次；图上的 ☆ 设为这一格的定稿，“只看定稿”顺着看完整套分镜；“全部平铺”看整单。用图库的缩略图，点图打开图库的大图工作台（带参数、左右键换整个视图里的图、收藏、纯净看图）。
- The job sheet's pictures by frame (the viewing half): "By frame" puts each frame on a line with every round's pictures and Draw again for one more; the star on a picture chooses it for its frame, "Chosen only" reads the whole storyboard through, "All pictures" shows the sheet as one grid. The gallery's thumbnails; a press opens the gallery's image workbench (parameters, arrows through the view, Keep, Picture only).

- 任务单完整记下每一格每一轮出的图（不再只留最后 8 张；每轮最多 32 张、整单最多 5000 张，超出的照样计数），按格、按轮取回；每一格能定一张“定稿”，跑完的单子还能给某一格再抽几轮。AI 排的任务单照旧。
- The job sheet keeps every picture of every frame and round (no longer only the last 8; up to 32 a run and 5000 a sheet, the rest still counted), read back by frame and round; each frame can have one chosen picture, and an ended sheet can draw a frame again. Sheets the AI gives work as before.

- 模型详情的“关联搭配”重做：每张卡左边是搭配的封面（和搭配页同一张图），右边只写搭配名和 LoRA 名称、权重（0、负数、关闭、旁路原样）；“模型目录 1 / 只记了相对路径”这类匹配来源挪进悬停提示；上面一行写“用到这个模型的 N 套搭配”。窄窗口里文字排到封面下面。
- A model's Related combos, redone: each card shows the combo's picture (as on the Combos page) beside its name and its LoRAs with their weights (zero, negative, off and bypassed as saved); how it was matched ("models folder 1", "relative path only") moves into the card's tooltip; the line above says "5 combos use this model". In a narrow window the words go under the picture.

- 大图工作台右上角多了“纯净看图”（快捷键 F）：参数区和胶片栏收起，图片铺满居中；再点“显示参数”或再按 F 恢复，换图时保持。
- The image workbench gains Picture only at its top right (key F): the parameters and film strip fold away and the picture fills the window, centred; Show details or F again brings them back, kept while moving between pictures.

- 隐私回到明面：副驾驶起手页的输入框下面有「隐私模式：开 / 关」，开着时任务从第一句起就是隐私的（名字只叫“隐私任务”，原话作为第一条留言，可选中词点“藏”）；任务顶栏的小眼睛换成带字的“🔒 隐私 开 / 🛡 隐私 关”，点开是开关隐私、用 AI 视角预览、逐项细调。
- Privacy in plain sight: the co-pilot's start has "Privacy mode: on / off" under its box, so a task can be private from its first word (named just "Private task", the words its first message, Hide for chosen words); the head's bare eye becomes a "Privacy on / off" button with a lock or shield whose menu turns privacy on or off, previews the task as the AI sees it, and opens the fine settings.

- 副驾驶：顶栏多了“展开宽窗 / 缩回贴边”，宽窗盖住画布大半，详看长对话和图；“桌面小窗”入口直接放在顶栏，画布挂牌上的“置顶到桌面”也不再只在鼠标移上去时出现。字整体调大：正文 14.5px，最小的辅助字 12.5px；任务名放不下时按钮排到第二行，不再把任务名挤没。
- Co-pilot: the head gains Wide view / Back to the edge (most of the canvas, to read a long task and its pictures) and a Desktop window entry; the canvas card's Pop out to desktop no longer waits for the pointer. Type is larger throughout: body 14.5px, the smallest notes 12.5px; when the task name and the buttons do not fit, the buttons take a second line instead of squeezing the name out.

- 模型“作品”全部图片的窗口：底部翻页条成了独立的实底栏（上面一条分隔线），图片只在它上方滚动，点翻页条附近不会再打开图片。
- A model's every-output window: the pager is a solid bar of its own (a line above it), the pictures scroll only above it, and a press near the pager never opens a picture.

- 设置页、扫描页不再重复顶栏的标题，设置页最上面就是“← 返回”和四个标签。窄窗口里设置页不再横向滚动（图库格式、下载位置的选项会换行）。
- The settings and scan pages no longer repeat the header's title; settings opens straight on "← Back" and its four tabs. In a narrow window the settings page no longer scrolls sideways (the gallery formats and download place choices wrap).

- 主页不藏、不重复：“更多工具”不再折叠，只列侧栏上还没有的工具；页脚从七个链接缩成“界面导览”“帮助与反馈”“点个 Star”（其余都在设置的“备份与帮助”）。窄窗口里四张大卡不再挤成一条。
- Home hides nothing and says nothing twice: More tools is always open and lists only tools the rail does not show; the footer goes from seven links to Tour, Help and feedback (the settings page's Backup & Help) and Star. In a narrow window the four main cards keep a readable column.

- 从图上存下提示词后点“打开”，提示词页直接把那一条滚到眼前、框一下，和打开存下的工作流、搭配一样。
- Opening a prompt just kept from a picture brings that saved prompt into view on the Prompts page, marked a moment, as opening a kept workflow or combo shows that one.

- 工作流详情不摆空框：没有预设时不再放“还没有预设”说明框（“+ 新预设”就能存）；没出过图就不放空的出图区；模型卡只在写了备注时显示备注，其余一个“+ 备注”；☆ 说明缩成一句。窄窗口不再左右滚。
- A workflow's details lose their empty boxes: no "No presets yet" box (+ New preset saves one), no empty pictures box, a model shows its note only when it has one (else a small "+ Note"), and the ☆ hint is one short line. A narrow window no longer scrolls sideways.

- 工作流和搭配点开以后顶栏一个样：左边“← 全部工作流 / ← 全部搭配”，右边一个深色主按钮和“⋯”。搭配的名字就地改（回车保存，Esc 放回），不再弹窗口；搭配的删除收进“⋯”，问一句再删。工作流预设里的“应用到当前画布”改成次要按钮。
- Opened, a workflow and a combo have the same bar: "← All workflows / ← All combos" at the left, one dark main button and ⋯ at the right. A combo is renamed in place (Enter keeps it, Esc puts the old name back), no dialog; its Delete moves into ⋯ and asks once. A preset's Apply to current workflow is a quiet button.

- 工作流和搭配的卡片一个用法：卡片下面左边一个“放到画布”（工作流是“新画布打开”或“追加到画布”），右边“⋯”收着交给 AI、编辑、导出、删除；点卡片其余地方看详情。搭配页的“?”去掉；工作流页的“⇅”改成“分享与导入”。英文下“缺几个模型”不再露出占位符。
- Workflow and combo cards work the same way: a quiet Put on canvas (Open in New Canvas or Append to Canvas for workflows) at the bottom left, ⋯ with Hand to AI, Edit, Export and Delete at the right; the rest of the card opens its details. The Combos page's ? is gone; the Workflows page's ⇅ reads Share and import. In English a card says "2 models missing" instead of a raw placeholder.

- 主按钮一个样子：搭配详情的“放到画布”、工作流“更新”窗口的“更新”都是深色主按钮；“取消”不再是红色。工作流没写备注时显示“+ 写备注”。
- One look for the main action: Put on canvas on a combo and Update in the workflow dialog are the dark primary button; Cancel is no longer red. A workflow without a note shows "+ Add a note".

- 搭配文件坏了读不了时，搭配页上方一行字说有几份、第一份叫什么；不再在每张图的收藏菜单里提醒。
- Combo files that cannot be read are counted on the Combos page (with the first file's name), no longer in every picture's Keep menu.

- 图库列出出图文件夹快了 8 倍（1 万张 160 → 20 毫秒）：直接用走文件夹时拿到的大小和时间，不再逐个文件去问。
- The gallery lists the output folder 8x faster (10,000 files: 160 → 20 ms): it uses the sizes and times the folder listing already gives instead of asking per file.

- 搭配多的时候，图库和搭配页打开快了几倍（1129 个搭配：收藏列表 1.4 → 0.3 秒，搭配列表 1.2 → 0.3 秒）：列文件夹时不再逐个文件算真实路径，只有链接才查它指向哪里。
- With many combos the gallery and the Combos page open several times faster (1129 combos: kept list 1.4 → 0.3 s, combo list 1.2 → 0.3 s): listing a folder no longer resolves every file's real path; only a link is checked for where it points.

- 问“在扫描吗”合成一个接口：页面每 3 秒只问一次（原来两次），AMB 关着又没在扫描时不问。旧的整库扫描状态接口去掉。
- One scan status route: the page asks once every 3 s (it asked twice) and not at all while AMB is closed and nothing scans. The separate whole-library status route is gone.

- 模型检查先说结论：一句“用到 5 个模型：3 个在本机，1 个能直接换上，1 个要你处理。”，下面直接是按钮和要处理的模型；四个数字格和开头的说明去掉，换上的规则写在最下面。
- Model check says what it found first: one sentence ("5 models used: 3 on this computer, 1 can be put back now, 1 needs you."), then the buttons and the models to handle; the four number tiles and the opening paragraph are gone, and the rule for putting a model back is at the bottom.

- 窄窗口里 AMB 的关闭按钮不会再被挤出窗口：标题先缩短，按钮都留着；窄于 560 时“说明”只剩图标，模型页的搜索框单独一行。
- In a narrow window AMB's close button is never pushed out: the title shortens first and every button stays; below 560 px Guide is its icon and the models search gets a row of its own.

- 模型详情的按钮下面直接是一排“作品 (N)”：这个模型最新出过的图，点图看大图和参数，“查看全部 →”看全部；“作品”按钮去掉。模型卡片的名字只写一次（没扫描的不再把文件名写两遍）。
- A model's details show its newest outputs in a row under the buttons (Outputs (N)); a picture opens with its parameters, View all → shows the rest; the Outputs button is gone. A model card says its name once (an unscanned one no longer shows its file name twice).

- 图库、工作流详情、存档里的图，点一下就进大图工作台：大图和参数在一起，左右键换图；不用再把鼠标移上去找“查看参数”。视频和没保存的预览照旧只放大。
- A picture in the gallery, a workflow's details or a save opens the image workbench when pressed: the picture large with its parameters, arrows to the next; no more hovering for View parameters. Videos and unsaved previews still just open large.

- 取用长提示词时加载整份所选方案，输入框容量不足时保留原有草稿。
- Taking a long saved prompt now loads the selected plan in full and preserves both drafts when a field would overflow.

- 副驾驶和工坊按相同规则读取新旧提示词块，复用方案时可以取到启用的正负词。
- The copilot composes active blocks in saved plans using Prompt Studio’s version and track rules.

- 读取保存的提示词会保留 LoRA 标记和换行，也可搜索超出预览的文字。
- Saved prompt searches preserve literal adapter tags and line breaks, and match text beyond the preview.

- 提示词搜索优先命中同名方案，副驾驶可以直接读取消息里点名的提示词。
- Prompt search now prioritizes exact names, and chat references read the selected saved plan directly.

- 工作台判断 AI 能看到的模型时只读取模型目录，打开素材选择器也会复用这批模型。
- Model visibility checks now share model rows with the materials picker without opening unrelated libraries.

- 并行操作私密任务时，各个提示词和图片代号能稳定回填对应原文。
- Concurrent private calls retain the correct prompt and image for each returned token.

- AI 查图时一次取回整页的收藏来源。单图和列表共用图库索引，空页直接返回；图库里的同名图按所在目录区分。
- AI gallery queries retrieve saved sources for an entire result page in one native call. Empty pages skip the stores, and same-name pictures are distinguished by folder.
- AI 图库预览只发送像素，小图的生成记录和 EXIF 留在本机。含 GIF、AVIF 或刚被移走的图片的搜索页可以逐张返回预览。
- AI gallery attachments contain rendered pixels. Mixed-format results can preview GIF and AVIF; a missing image only loses its own preview.
- 读取 Forge/A1111 参数时保留原始换行、空格与 LoRA 标签，并标记被截短的长文本。
- Forge/A1111 parameters preserve line breaks, spacing and LoRA tags, and report truncated previews.
- 外部 PNG 的个别节点参数格式异常时，图库仍能搜到同图的有效参数；AI 读详情时可见跳过的节点数。
- Gallery searches retain readable settings in partially malformed PNG records. Image details count unreadable nodes.
- 图库和 AI 按批次文件名找图时，直接从文件列表返回已匹配的图片。
- Gallery and AI searches can match batch filenames without opening their PNGs.
- 超过快照上限的大图库每页只遍历一次输出目录，图片列表和视频切换入口来自同一批文件。
- Large uncached galleries scan the output directory once per page for both the list and the video switch.
- 私密任务读取图库时，带空格的完整图片路径、收藏名和 Forge/A1111 内嵌提示词都使用可回填的代号。
- Private gallery queries now seal full image paths including spaces, saved titles and embedded Forge/A1111 prompt text.

- AI 工作台从零重做成“画布旁的副驾驶”：贴在画布右边，不再盖住画布，AI 加的节点在画布上当场亮起来；一条对话讲完所有事（AI 的机器步骤合成人话，比如「画布多了 2 个节点」，带「在画布上看」和「撤销这些改动」）；挑图直接点对话里的图，“轮到你”只在留言框上面一个地方；顶上一行心跳永远说 AI 在干嘛；「成果」一眼看完整个任务的全部图；眼睛（锁）切到 AI 视角，看 AI 真正收到的样子，隐私开关和逐项细调都在那里。AMB 窗口里的 AI 页变成“你和 AI 做过的事”大图格子，加上「AI 能用的出图方法」。给 AI 的工具一个没变，旧任务照常打开。
- The AI workbench is redone from a clean sheet as a co-pilot beside the canvas: docked at its right edge, never over it, nodes the AI adds glow on the canvas; one conversation tells everything (the AI's calls told as plain events such as "Added 2 nodes", with Show on canvas and Undo); a pick is made by pressing the picture in the conversation, and "Your turn" has one place, over the message box; a beat line always says what the AI is doing; "Results" shows every picture of the task at once; the eye (or lock) switches to the AI view, the conversation as the AI got it, with the privacy switch and item-by-item settings. The AI page in AMB's window becomes a grid of every task, plus "Ways the AI may use". The AI's tools are unchanged; old tasks open as before.
- 副驾驶补上对照时发现的三处：别的任务在等你回答时，任务名旁写几个在等，点开的列表里「等你的」排最前；从没连过 AI 的人，起手页最上面是「第一次用？三步让 AI 接手」；隐私开着时，AI 视角里一行写藏了几段提示词、几个模型、几张图。窄窗口里任务名不再被挤没。
- Three gaps the A/B showed, filled: other tasks waiting for your answer show beside the task's name and come first in its list; someone who never connected an AI gets "First time? Three steps" on the start; with privacy on, the AI view counts what is kept back. A narrow co-pilot keeps room for the task's name.

- 窄窗口里点任务名下面“做出了…”那行，右栏真的切到成果（以前只是标签亮了，页面还停在时间线）；「‹ 所有任务」不再在长标题旁折成两行；任务列表抽屉加宽，名字放得下；新任务的标题下面写开始时间，不再写「0 步」。
- In a narrow window the line counting what a task made now really shows the results (the tab used to light while the timeline stayed); "‹ All tasks" no longer breaks beside a long title; the task drawer is wider so names fit; a new task shows when it started instead of "0 steps".

- 左栏任务列表：任务名大一号、加粗、一行；第二行只在有话要说时出现（等你回答、有一步没做成、进行中、暂停），做完的任务只剩名字；前面的大方块缩成小标记，「共 N 个」变成灰色小字。一屏多露出 3 个任务。
- Task list: the name is larger and bolder on one line; a second line shows only when it says something (waiting for you, a failed step, working, paused), so a finished task is its name alone; the big squares became small marks and the family count is quiet grey. Three more tasks fit on screen.

- 隐私一览打开就全摊开，不再折起来；没东西的类别（还没有提示词、留言）只在上面那一格写「没有」，下面不画空卡片；隐私关着时「图」不再重复一张“照常发给 AI”的卡片。「一键用推荐设置」变成实心按钮。
- Privacy overview opens with everything showing, nothing folded; a kind with nothing in it says None on its card and gets no empty table, and with privacy off the pictures table no longer repeats "sent as usual". Use the recommended settings is a solid button.

- 右栏只剩两个入口：「面板与成果」一页从上往下是等你处理的（挑图、提问）、这次做出的图和工作流、AI 放过的其他面板；「素材与出图方法」上面是交给 AI 的东西，下面是出图方法。「更多」菜单和单独的节点结构页去掉了，节点结构在跑图那一步下面展开看，/节点结构 直接跳过去。挑图在右栏里两张一排。
- The right column has two pages: Panels & results (what waits for you, then what the task made, then the AI's other panels) and Materials & ways (what the AI is handed, then the ways). The More menu and the separate node map page are gone: a run's node map opens under its step, and /map goes there. Pictures to pick sit two to a row.

- 右栏不再有「定下的事」这一页：你的选择本来就是时间线上的一步，AI 记下的取舍在时间线里是带 📌 的一行（为什么、没选什么写在下面一行小字）。AI 的工具单少了「记录决定」，从 53 个减到 52 个；还拿着旧工具单的 AI 调它照样有回执。
- The Settled page is gone from the right column: your choices are steps in the timeline already, and a decision an AI recorded is one pinned line there (why and what was not chosen under it). The AI's tool list drops log_decision, 53 to 52 tools; an app holding the older list still gets an answer when it calls it.

- 窄窗口和侧边停靠时，「时间线 / 面板 / 素材 / 成果 / 更多」保持一行、可以左右滑；任务名下面那行换行显示，不再把链接截成半个。
- In narrow and docked windows the Timeline/Panels/Materials/Results/More tabs stay one row that slides, and the line under the task name wraps instead of cutting its links.

- 时间线里 AI 放的面板（蓝图、提问、对比……）从大卡片变成一行，行尾一个「打开」。
- A panel the AI shows takes one slim line in the timeline, with Open at its end, instead of a card.

- AI 工作台的时间线更像聊天：每一步前的「留言 / 画布 / 面板」小标签换成一个小圆点，时间指上去才出现；任务名下面只写做出了什么，AI 软件名、时间、步数放进悬停提示。
- The timeline reads more like a conversation: a step's kind is a small dot instead of a word chip, times show on hover, and the line under the task name says what came of it, with the app, time and step count in its tooltip.

- AI 工作台左栏只当目录：顶上是「AI 的任务」和「新任务」，筛选收成「全部 ▾」，有等你回答或出错的任务时旁边各亮一个小胶囊；「连接 AI」「先问我」和最近来过的 AI 挪到栏底。
- The task column reads like a table of contents: title and New task on top, the filters in one "All" menu with a chip only for questions waiting or failures, and Connect an AI, Ask first and the last AI at its foot.

- 画布上的 AI 挂牌更安静：平时只留「收成一条」「回到完整 AI 工作台」和关闭，捎句话、暂停、置顶到桌面在鼠标移上去时出现；做完时不再写两遍「完成」。
- The canvas card is quieter: fold, open the workbench and close stay, while message, pause and the desktop window show on hover; a finished card no longer says Done twice.

- 「隐私一览」在隐私关着时只剩一屏摘要：四格现状、一个开关和「一键用推荐设置」，逐项明细折起来；哪一类什么都没藏就只显示一栏。
- With privacy off, the privacy overview is one screen: four tiles, one switch and Use recommended settings, the item-by-item tables folded; a kind with nothing kept back shows one column.

- AI 改画布的记录更安静：常用节点合成一行，节点名不带编号，连线写成「model 现在接 …（原来接 …）」，步骤标题写节点在画布上的名字；「在画布上找到」指上去才出现。
- An AI's canvas changes read quieter: everyday nodes share one line, names drop their #id, a link says which input now comes from which node, step titles use the node's canvas name, and Find on canvas shows on hover.

- 「出图方法」平时是一份清爽的菜单：没有边框和开关，被关掉的写「AI 不用」；要开关时点「管理」。「给 AI 的建议」默认折起。
- The Ways panel reads like a menu: no frames or switches, a way turned off says "AI won't use it"; Manage shows the switches. The advice for the AI starts folded.

- AI 工作台第一次打开：最上面就是「先把 AI 连上 AMB」，六张起手卡片排在后面，「新任务」变成一行字；起手页顶上那排六个模式按钮收成标题旁的「换一种」，只留底部一个「取消」。
- The AI page's first look puts connecting an AI first, the six starter cards after it and New task as a line of words; a starter page switches ways from "Another way" beside its title instead of six pills, with one Cancel at the foot.

- AI 往画布加了不常见的节点（比如“跳层引导”）时，工作台用一句人话说它是干嘛的，旁边可以「先绕过对比」，再点「恢复使用」；连续几步折起来时也会提示「AI 加了 N 个不常见的节点」。尺寸改得很大时提醒一次会更慢、更吃显存；数字改动整个对比，不再拆成单个数字。
- When the AI adds a less common node (such as skip layer guidance), the workbench says in plain words what it does and offers Bypass to compare, then Use it again; a folded run of steps says how many such nodes it added. A size set very large is flagged once as slower and heavier; numbers compare whole instead of digit by digit.

- 「出图方法」面板说人话：每个方法先用一句话说它是干嘛的，点名字展开看「适合什么图」「画布上会多出什么」「要先有什么模型或插件」；开关旁写明「给 AI 用」。这些说明只给你看，不发给 AI。
- The Ways panel speaks plainly: each way says what it is for, and its name opens what pictures it suits, what lands on the canvas and what it needs first; its switch says "For the AI". These words stay on the page and never go to the AI.

- AI 工作台按任务走到哪一步只亮该点的按钮：隐私关着时只留一个小盾牌；轮到你回答或允许时，「暂停」「缩到画布上看变化」收进 ⋯；确认卡片露着时，底部那行不再重复「允许 / 不要」。确认卡片上的设置改用中文名，不再出现 `wait_seconds` 这样的内部参数；「新路线」提醒只用当前语言。
- The AI workbench shows the buttons that fit the task's stage: privacy off is a small shield; while it is your turn, Pause and Float move into ⋯; the strip over the message box no longer repeats Allow and No while the approval card is on screen. The card names settings in words and leaves out internal ones such as `wait_seconds`; the new-route reminder shows in one language.

- AI 可比较搭配候选，点名查看已存 LoRA 权重和行开关；点名配方直接返回该卡的设置。
- Combo search shows short candidates. Exact names retrieve recorded LoRA controls or the saved workflow settings.

- AI 选模型时可以按底模家族查看主模型和 LoRA 数量，直接从搜索结果取得类型与本地备注。图库查询可区分只有采样记录与完全没有生成设置的 PNG。
- Model discovery now shows component counts by base family and keeps the type visible in search. Image details distinguish PNGs with recorded sampler inputs from PNGs without generation settings.

- AI 可按采样阶段和已挂 LoRA 的文件名调参，旁路和恢复一组节点，并在移除标准 LoRA 时接回下游。
- The AI can target a sampling stage or a loaded LoRA by filename, bypass and restore a group, and reconnect downstream inputs when removing a standard LoRA.

- zoom_image 可将最多四张图的同一区域排成一张对照图，用原图百分比标尺定位重绘区域。
- zoom_image can compare the same crop across up to four images on one sheet with source-coordinate rulers.

- 挂载 LoRA 后可直接查看触发词来源和作者示例权重，按需补入一个核心词。
- Adding a LoRA reports trigger sources and example weights, with optional single-tag fill.

- AI 可只替换或删除一处提示词，保留周围文字、换行和权重。
- AI can replace or delete one exact prompt fragment while preserving the surrounding text and weights.

- 模型「作品」里，即使有新图排到前面，缩略图翻页和大图左右键也会接着原来的作品翻，序号同步更新。
- In a model’s Works, the grid and full-size viewer follow neighboring pictures across pages as new outputs arrive. The counter and thumbnail numbers update together.

- 模型详情的「作品」在首屏自动显示刚保存的 PNG；翻页、往下看图或操作卡片时保留当前位置。
- A model’s Works panel shows newly saved PNGs at the top. Browsing later pages, scrolling or using a card keeps your place.

- MCP 接线可识别 Flash 常写的 `from_node` 和 `to_node`，并在回执给出标准参数名。
- MCP accepts `from_node` and `to_node` when wiring nodes and returns the canonical names in the receipt.

- AI 检查画布断线时，优先看到没有已知模型异常的上游；其余候选会指向需要核对的模型节点。
- The AI canvas preflight lists connections without known model issues first and identifies which upstream loader needs checking for the other suggestions.

- AI 可在模型详情里同时查最近出图和关联搭配，也可以一次核对当前画布缺少的模型与连线。工具表更短，同时填写正负提示词参数时会得到下一次调用的写法。
- AI clients can request recent outputs and related combos with model details, or check missing models and open sockets together. The tool list is shorter and a mistaken two-box prompt call now shows how to address each box.

- 单份搭配 JSON 损坏时，图库收藏菜单仍显示可用的配方、搭配和提示词。
- The gallery Keep menu stays available when an individual combo file is corrupt.

- 从作品打开模型详情后，可以按 Enter 返回作品。关闭大图工作台时，焦点回到原图库卡片，包括通过右键菜单打开的作品。
- Press Enter to return from a model to its image. Closing the workbench restores focus to the original gallery card, including when opened from its context menu.

- 从模型详情打开搭配后，返回按钮会写明回到哪个模型（「← 返回 某模型 的关联搭配」）。英文界面下存的搭配，切到中文后「Main model」「Model」这类默认名会显示成「主模型」「模型」，反过来也一样；你自己起的名字不受影响。收藏菜单、收藏提示和搭配编辑器里几处拗口的说明改成了更自然的中英文。
- Back from a combo opened in model details names the model it returns to. Default slot names follow the interface language even when the combo was kept in the other one (Main model shows as 主模型 in Chinese, and back); names you gave stay. Several hints in the keep menu, the kept toast and the combo editor read more naturally in both languages.

- 图库卡片更安静：鼠标移上去时卡片不再整体浮起，底部浮出一层淡影托住按钮；删除键平时是深色小圆，只在指上时变红；「查看参数」不再变成粉红色。收藏后星星会轻轻弹一下，收藏菜单换成统一的线条图标并柔和展开，收藏提示里的名字框和其它输入框一个样式。窄窗口的图库不再横向滚动；用键盘 Tab 到卡片按钮时能看到焦点，触屏上按钮常显。
- Gallery cards are quieter: no lift under the pointer, a soft shade rises behind the tools, Delete is a dark glass circle that turns red only when pointed at, and View Parameters no longer turns pink. The star bounces once when something is kept; the keep menu uses line icons and eases in; the combo name box in the kept toast matches other inputs. A narrow gallery no longer scrolls sideways; card tools show keyboard focus and stay visible on touch screens.

- 大图工作台更清爽：「模型」页每个文件前有颜色点——绿色是已核对、黄色是只有同名或同大小的线索、红色是指纹不符、虚线框是本地没有；去掉分组标题里的表情和紫色权重牌。顶栏去掉和 × 重复的返回键，× 平时不再是红色；画面两侧箭头在第一张和最后一张时自动隐去；「原尺寸」现在真的按一比一显示；打开工作流成功后只弹轻提示，不再要点确定。
- The image workbench is calmer. In Models each file has a coloured dot: green verified, amber a name or size clue only, red a fingerprint mismatch, a dashed card when the file is not local; group titles lose their emoji and LoRA weights their purple tag. The header drops the back button that duplicated ×, and × is no longer red at rest; the side arrows fade out at the first and last picture; Actual size now really shows one picture pixel per screen pixel; opening the workflow on the canvas confirms with a toast instead of a dialog.

- 模型详情的「关联搭配」改成更好扫读的卡片：搭配名就是入口，保存位置是名字旁的小标签，LoRA 一行一个、权重靠右，关闭或旁路的行变淡，筛选命中的那行高亮。「作品」页去掉每张图下常驻的「设为封面」，改为鼠标移到图上再出现；标题去掉模型扩展名，右上角换成 ×。
- Related combos in model details reads more easily: the combo name is the link, where it was saved is a small tag, one LoRA per line with its weights on the right, Off and Bypassed lines dimmed, and the filter's match highlighted. In Outputs, Set Cover appears on the picture under the pointer instead of under every card; the title drops the model's extension and closes with ×.

- 大图工作台的胶片栏复用图库缩略图。切换到相邻图片时，提前加载中央画面所需的预览。同名图片更新后，重新打开可读到新版缩略图和参数。
- The workbench filmstrip reuses gallery thumbnails. Adjacent pictures preload at the resolution used on the main stage. Reopening a replaced gallery image picks up its updated thumbnail and parameters.

- 在模型的关联搭配中按名称或 LoRA 路径筛选。匹配到预览之外的 LoRA 时，卡片会显示其路径。搭配与作品的筛选框均在中文候选词确认后查询。
- Filter related combos by name or LoRA path. A matching LoRA beyond the preview appears on its card. Combo and output filters query after IME text is committed.

- 从模型详情打开搭配后，返回或 Esc 会回到原页和卡片。快速切换时，提示词修改保存到实际编辑的搭配。
- Return from a related combo to the same model page and card. Prompt edits stay with their combo when switching quickly.

- 关联搭配也能找到核心加载器里固定保存的模型。每项显示搭配是否记录了根目录，连线接管的模型值和权重会略过。
- Related combos also finds fixed selections in core loaders. Each match shows whether the root was saved. Linked model and weight inputs are omitted.

- 模型详情新增「关联搭配」。展开即可比较各搭配记录的 LoRA 与权重，点名字打开编辑器。
- Expand Related combos in model details to compare saved LoRAs and weights and open a combo by name.

- 从模型作品或图库换封面时，会显示模型类别、根目录序号和相对路径。同名模型分别更新，原封面保留在本地。
- Cover selection shows the model type, numbered root and relative path. Models with the same name keep separate covers, with the previous image preserved locally.

- 从模型作品进入大图后，可按方向键跨页；计数显示当前图片在全部筛选结果中的位置。
- Step across model history pages in the image workbench and see the position within the filtered results.

- 模型「作品」可按出图文件名或目录筛选全部匹配图片，支持中文目录。
- Filter the full model Works history by output filename or folder.

- 打开图片的收藏菜单时，Rust 一次查询配方、搭配和提示词。上下方向键切换收藏目标，菜单会随窗口大小调整。
- One Rust request finds all three keeps for a picture. Arrow keys move between destinations and the open menu follows window resizing.

- 搭配编辑器的「出图参数」可直接打开来源图的工作台，关闭后回到原搭配。
- Open source image parameters directly from a combo and return to the same editor.

- 从大图收藏搭配时可以带入采样链上已核对的模型路径，保留 LoRA 权重、关闭行与旁路模式。
- Keep verified paths on the sampler chain while preserving LoRA strengths, disabled rows and bypass modes.

- 从图里收藏搭配、改名和打开都可按单条记录完成。同时收藏同一张图复用一份搭配，不同出图遇到同名会自动编号。
- Keep, rename and open a combo directly from a picture. Concurrent saves in one host reuse the same combo for that picture and number colliding filenames.

- 从大图收藏整个工作流时，可将已核对的本地模型路径存入新配方。重复点击会打开同一份配方。
- Keep a picture’s workflow with its verified local model paths. A per-image index finds existing recipes on repeat saves.

- 大图的「模型」可区分重名、查找改名文件，点选一个文件后可用出图记录中的 SHA-256 核对，返回时保留原图和选择。
- The workbench now lists candidate folders for duplicate or renamed models. Verify one file against the image’s recorded SHA-256 and return directly to the same image.

- 模型「作品」使用本地增量索引，按页看缩略图。当前节点的作品可直接打开大图工作台。
- 换封面先写入暂存文件，保留原封面；发布失败会还原。
- Cover changes stage the new file and keep prior previews for recovery.
- Model Outputs uses an incremental local index and paged thumbnails. Open an output directly from Current node to inspect its settings.

## Earlier releases · 历史版本

- [1.64](docs/changelog/1.64.md)
- [1.62-1.63](docs/changelog/1.62-1.63.md)
- [1.58-1.61](docs/changelog/1.58-1.61.md)
- [early](docs/changelog/early.md)
