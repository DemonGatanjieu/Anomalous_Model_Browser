# UI 精修约定（AMB-Next 前端）

本轮精修了模型详情的「作品 / 关联搭配」、大图工作台与模型核对、图库卡片与收藏菜单、搭配编辑器的返回与文案。下面是之后加前端功能时应沿用的做法。规范正文仍以 [AGENTS.md](AGENTS.md) 为准，颜色与像素以 CSS 为准。

## 1. 视觉层级

- **一屏只有一个主操作。** 主操作用 `--amb-btn-primary-bg`（工作台的「打开完整工作流」、编辑器的「放到画布」）；其余是描边或纯文字按钮。不要再加第二个实心按钮。
- **名字是入口。** 列表卡片里最显眼的是名字本身（`.amb-model-combo-name`：继承字号、悬停变 `--amb-link` 并加下划线），不要把名字放进小号按钮样式里。
- **证据和状态做成小标签，放在名字旁。** 圆角胶囊、`rgba(var(--amb-ink-rgb), .06)` 底、`--amb-text-muted` 字、11px（`.amb-model-combo-evidence`）。小标签的详细解释放进 `title`。
- **次要信息降一档颜色，不降到看不清。** 正文 `--amb-text-soft`，说明 `--amb-text-muted`，路径前缀、序号 `--amb-text-dim`。
- **只用一种强调色。** 选中、焦点、筛选命中都用 `--amb-link` 或 `--amb-current-text`；不要再引入紫色、琥珀色之类的装饰色。

## 2. 状态颜色（只用于表达状态）

| 状态 | 颜色变量 | 用在 |
| --- | --- | --- |
| 已核对 / 已完成 | `--amb-ok` / `--amb-ok-text` | 模型核对成功、已收藏行的图标 |
| 只有线索、需要用户选 | `--amb-warn` | 同名、同大小、多个候选 |
| 不符、失败 | `--amb-danger` / `--amb-danger-text` | 指纹不符、读取失败 |
| 缺失 | 虚线边框 + `--amb-text-muted` | 本地没有的模型 |
| 进行中 | `--amb-link` 呼吸点 | 正在查找、正在核对 |

模型核对卡片的写法：JS 只设 `row.dataset.state`（`ok` / `clue` / `choose` / `warn` / `bad` / `missing` / `busy`），文字前的圆点和颜色全由 `06-material-workbench.css` 的 `.anomalous-workbench-model-card[data-state=…]` 决定。新的“有好坏之分”的列表照此办理，不要在 JS 里写颜色。

## 3. 间距、圆角、卡片

- 圆角只用三档：`--amb-radius-control`（输入框、小按钮）、`--amb-radius-card`（卡片、图标按钮）、`--amb-radius-panel`（面板、菜单、图片卡）。不要写 `3px 10px 3px 10px` 这类异形圆角。
- 卡片：`1px solid var(--amb-border)` + `--amb-bg-card`；悬停或内部有焦点时只把边框换成 `--amb-border-strong`（必要时加一层很淡的阴影）。**浅色主题下卡片必须有边框**，否则白卡片落在浅灰底上看不出边界。
- 卡片内间距 12–14px，卡片之间 10–14px；一行一条的明细列表用 `border-top` 分隔、首行不加线（`.amb-model-combo-layers li`）。
- 网格一律写 `minmax(min(100%, Npx), 1fr)`，窄窗口退成一列而不是横向滚动。
- 数字（权重、页码、计数）加 `font-variant-numeric: tabular-nums`。

## 4. 交互节奏

- **悬停不位移。** 一屏很多卡片时，悬停只改边框、阴影和工具的透明度，不要 `translateY` 浮起，不要 `transition: all`；过渡只写用到的属性，时长用 `--amb-motion-enter`（0.18s）和 `--amb-ease-out`。
- **图片上的工具**（图库卡片的查看参数、星标、对比、删除，作品页的「设为封面」）：平时隐藏，`:hover` 和 `:focus-within` 时淡入；`@media (hover: none)` 下常显；`:focus-visible` 有 2px `--amb-link` 外框。图片上的按钮一律是深色玻璃底（不随浅色主题变白）。
- **危险操作平时不红。** 删除、关闭平时是安静的图标，只在指针指上时变红；确认流程不变。
- **成功用轻提示，失败才用对话框。** 成功结果用 `showWorkbenchToast`；`anomalousAlert` 只留给需要用户读完的失败。
- **刚完成的反馈要短。** 例如收藏后星标的 `.is-popped`（0.36s 一次）。动画写在 CSS 里，这样全局的 `prefers-reduced-motion` 规则会自动生效；不要用 `element.animate()` 绕过它。
- **弹出菜单**用 `@starting-style` 淡入加 4px 位移；阴影用 `rgba(var(--amb-shadow-rgb), …)`，不要写死黑色。
- **到头的箭头要藏起来。** 工作台两侧箭头在第一张、最后一张时 `disabled` 并淡出（翻页时按全局序号判断）。

## 5. 跨页返回（不能破坏）

- 从模型详情的「关联搭配」进编辑器：返回按钮写明模型名（`modelComboBack` 带 `{name}`，由 `openCombo(note, returnToModel, modelName)` 传入），返回或 Esc 回到原模型、原页码、原卡片和滚动位置。
- 从「作品」或核对结果打开模型详情，再关掉大图，回到进入时的缩略图并恢复焦点。
- 改这些路径时，先跑一遍「从第二页进编辑器 → 返回」和「作品 → 大图 → 模型 → 返回」。

## 6. 文案

- 中文：说用户看到什么、能做什么，短句，口语，例如「本地没有这个模型」「已核对：就是出图时那个文件」。不写「检测到」「成功加载」「请」打头的长句，不写字段名。
- 英文：句首大写、其余小写（`Open in library`），复数一律用 `{count} {count|picture|pictures}`，不写 `(s)`。
- 不再写 `t('key') || '中文'`：缺 key 时 `translate()` 返回 key 名，这个兜底永远不会生效。不在代码里写 `lang === 'zh' ? … : …`。
- 保存在数据里的默认名（如搭配槽位名）显示时按当前语言换算，见 `ui_combo_structure.js` 的 `isDefaultLabel`；用户自己起的名字原样显示。

## 7. 可直接复用的样式与组件

| 需要 | 复用 |
| --- | --- |
| 面板内的筛选框 | `.amb-history-filter` / `.amb-model-combo-search`（同一套样式，聚焦时 `--amb-link` 光圈） |
| 列表卡片 + 名字入口 + 小标签 | `.amb-model-combo-card`、`.amb-model-combo-name`、`.amb-model-combo-evidence` |
| 一行一条的明细（序号、路径、数值靠右） | `.amb-model-combo-layers`（CSS 计数器编号，`.is-off` 变淡，`.is-hit` 强调） |
| 带状态的文件卡 | `.anomalous-workbench-model-card` + `data-state` |
| 覆盖在面板上的整页视图 | `.amb-history-panel`（标题行、工具行、唯一的滚动网格、底部翻页） |
| 图片网格卡 + 悬停工具 | `.amb-history-card` + `.amb-history-cover`；图库用 `.anomalous-gallery-card` |
| 图标按钮 | `.anomalous-workbench-tool-btn`（开关状态用 `aria-pressed`），关闭用 `.anomalous-workbench-close-btn` |
| 菜单 | `.anomalous-keep-menu` 的结构：标题、行（图标 + 主次两行文字 + 右侧标记） |
| 轻提示 | `showWorkbenchToast(text, { label, run })`；需要就地改名时参考 `ui_kept_toast.js` |

## 8. 已知遗留

- 收藏菜单的后端按文件隔离损坏搭配。接口的 `skipped_combos` 提供数量与首个文件名，修好后下次查询会重新纳入。
- 工作台左侧胶片缩略图还是 `div`，键盘到不了；方向键已能翻图，需要时再改成按钮。
- AI 工作台：窄窗口里 AI 的提问卡和底部提示条一起会占掉大半个时间线，还没收；节点改动里的节点名是 ComfyUI 记下时的语言（英文界面里也可能是中文）；步骤标题「加了节点」后面仍是类名（如 `SkipLayerGuidanceDiTSimple`），人话在下面的说明块里。

## 9. AI 工作台：按需显示与人机双轨

### 9.1 按阶段只亮该点的

任务头上写着阶段：`ui_ai_task_head.js` 的 `headStage` 设 `data-stage`（`ready` 等 AI 接手、`working` 干活中、`running` 跑图中、`asking` 轮到你、`held` 暂停/叫停、`done`、`idle`）。新按钮先问“它属于哪个阶段”，只在那个阶段出现，其余阶段收进 ⋯，不删入口。

| 阶段 | 主角（最多 1–3 个） | 退后的 |
| --- | --- | --- |
| 等 AI 接手 | 「复制给 AI 的话」（唯一实心按钮） | 桌面通知、常用模版：安静的文字链接；「缩到画布上看变化」进 ⋯ |
| 干活中 / 跑图中 | 「暂停」、「缩到画布上看变化」、跑图时的进度和停止 | 其余在 ⋯ |
| 轮到你 | 时间线里的「允许 / 不要」或选项 | 「暂停」「缩到画布上看变化」进 ⋯；底部提示条在确认卡露着时让开 |
| 完成 | 结果本身（查看、效果好/不太行） | 干活用的按钮全部不出现 |

- **同一件事只给一处按钮。** 两处说的是同一件事时，看得见详情的那处留按钮，另一处在它可见时让开（`ui_ai_now.js` 的 `shadowByCard`：IntersectionObserver 看时间线里的确认卡，露出 60% 以上就给提示条加 `is-shadowed`）。
- **默认状态只留图标。** 绝大多数任务的状态（如隐私关）只显示图标，文字放进 `title` 和 `aria-label`；状态不寻常（开着、改过）才显示带字的按钮（`.anomalous-ai-privacy.is-quiet`）。
- **窄窗口不丢字。** 提示条的说明在窄窗口里单独占一行，按钮排在下面，不要用省略号吃掉“AI 想做什么”。
- 新的显隐样式写进 `web/styles/65-ai-clarity.css`，并说清它跟着哪个阶段或哪个类名。

### 9.2 人机双轨：给人看的字不进 AI 的 payload

- **给 AI 的**：工具描述、`begin_task` 的目录、`lookup("ways")`、技能，都保持短；`tests/test_tool_budget.py` 的上限只减不增。
- **给人看的**：写在只有网页读取的地方。
  - 出图方法：每个 `api/blocks/<name>.json` 有 `guide`（`zh` / `en` 各四项：`what` 干嘛的、`fits` 适合、`canvas` 画布上会多出什么、`needs` 要先有什么），只由 `reference_blocks.status` 交给面板。新加一个出图方法必须写全四项；`tests/test_reference_blocks.py` 检查两种语言都有，而且这些字不出现在 AI 拿到的任何内容里。
  - 节点说明：`web/modules/node_guide.js` + locales 的 `nodeGuide_<类名>`。天天见的节点（`COMMON`）不写；会影响出图效果、可以绕过对比的放进 `TUNES`；每条说明要能单独读懂（不写“同上”，`tests/node_guide.mjs` 会查）。
- **人话的写法**：先说用户得到什么（“只重画你圈出来的那一块”），再说适合什么图，再说画布上会多什么，最后说要准备什么。不写类名、字段名、文件夹路径；必须提到时放在展开后的第二层（如「AMB 怎么搭：…」）。
- **内部参数不给人看**：确认卡只列有中文名的设置（`aiGateArg_*`），AI 自己的等待时间这类管道参数在后端就不列（`ai_gates.QUIET_ARGS`），其余收进「更多细节」。

### 9.3 AI 改了画布：查看、撤销、绕过对比

- 每处改动都有「在画布上找到」；整步有「撤销」；不常见的节点再加一块说明和「先绕过对比 / 恢复使用」（ComfyUI 的 mode 4，只在节点就在眼前这张画布上、类型对得上时出现）。
- 数字整个对比，不按字标红绿；尺寸改到 1536 以上，同一个节点只提醒一次，写明两边（`sizeNotes`）。
- 折叠起来的一串步骤里有不常见的节点时，折叠条下面要说出来（`aiChainUnusual`），点了展开并滚到说明，不能让说明藏在折叠里。
- 窄窗口里展开的步骤不缩进、不显示序号和时间，保证说明有可读的宽度（实测 390 宽时说明块约 170px）。

### 9.4 验收

改 AI 工作台时，在隔离的 CPU 测试环境里用假的 AI 客户端（MCP JSON-RPC）走一遍：新任务 → AI 建画布、加冷门节点、改尺寸 → 提问 → 要用显卡（先问我设为 gpu: ask，不批准）→ 结束。在 1280 宽（中文浅色、英文深色）、520 停靠（中文深色）、390 窄（英文浅色）各看一遍；换语言用设置里的语言按钮，或换完重新打开页面再拍：脚本里直接调用 applyLanguagePreference 时，已画好的侧栏不会重画。
