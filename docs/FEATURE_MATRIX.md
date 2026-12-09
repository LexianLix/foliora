# 功能继承与差异矩阵

基线为 Aexus Reader `v3.12.1`。记号「已有」表示上游源码或官方文档有对应路径。「部分」表示有可复用的子能力。「未找到」表示本次在相关源码、测试与文档中未定位到产品入口。上游功能状态属于静态审查。

## 继承范围

| 需求 | 上游状态与证据 | Foliora 现状与差距 |
| --- | --- | --- |
| 多格式、本地资料库 | **已有**。README、多格式转换 provider、`MarginUI/Library`。托管、分类、文件夹、标签、封面和回收站 | v0.3.0 有 PDF 托管、首页封面、学习集入口、一级文件夹和批量归档。多级文件夹、标签、回收站及其他格式待移植 |
| PDF 阅读 | **已有**。`NativeHighPerformancePDFContainer`、`DocumentReaderWorkspaceView`。连续、分页/双页、视口锚点、主题、裁边和进度 | v0.2.0 默认连续滚动，可切换单页，支持缩略图与页内恢复。双页、主题、裁边、自定义目录和书签待做 |
| 手写、高亮、摘录 | **已有**。`ReaderInkAndSelectionCanvas`、`FloatingExcerptActionBar`、`MarginDatabase`。手写图层、框选、摘录、折叠、扩展笔记、附属笔记本和虚拟页 | 支持四色文字高亮、摘录到学习集、引文回源、删除高亮和恢复。手写、PDF 标准导出与纸面工具待做 |
| EPUB、Markdown、Office、音视频 | **已有**。`NativeEPUBParser`、`MarkdownAndImageReaderView`、`UniversalDocumentConverter`、`MediaDocumentReaderView`。Office/iWork 质量依格式及预览组件 | 待移植 EPUB/Markdown 排版和媒体。Office 按 OOXML 与旧格式分别验收 |
| 脑图、无限画布、卡片 | **已有**。`StudyXmindWorkspace`、`XmindCore`、`XmindCanvas`。多骨架、主题/子主题、自由主题、分组、关系和跨文档摘录 | v0.4.0 有四向分屏、单区查看、脑图平移缩放、树形脑图及跨文档摘录。更多骨架、自由画布和工作簿互通待做 |
| 原文定位与摘录回溯 | **已有**。`StudyXmindNodeProjection`、`EPUBExcerptTextAnchor`、`ReaderPDFGeometry`、`MarginMediaDocument` | v0.2.0 跳到 PDF 引文并通过历史返回原阅读点。跨格式、跨版本、知识卡片和媒体锚点依次扩展 |
| Markdown、Mermaid 双向脑图 | **已有**。`MindCodeDSL`、`LiveCodeView`、`V10LiveTests` | 待移植解析与往返规则，接入同一工作簿状态和撤销栈 |
| FSRS v5、SM-2 | **已有**。`FSRSv5Scheduler`、`ClozeAndDeckGenerator`、`ReviewStudioView`。回源、统计、挖空、Anki | 待移植数据模型、黄金向量、视觉与可逆排程 |
| 全文检索、OCR | **已有**。`MarginDatabase` FTS5、`MarginSearchQueryParser`、`VisionOCREngine` | P1 仅标题过滤。运行时 FTS5 探针通过，产品索引、文内搜索和 Windows OCR 待做 |
| 备份、版本管理 | **已有**。`MarginWholeLibraryBackup`、`MarginNotebookVersions`、`MarginLocalBackupSchedule`。快照、比较、恢复和整库备份 | P1 仅 SQLite 迁移。后续复用内容寻址、增量快照和显式恢复流程 |
| 文件导入导出 | **已有**。`ExportCoordinator`、`MarginNote4Importer`、`ArchiveReader`。XMind、OPML、Markdown、Mermaid、Anki、OPKG、PDF/图像、Margin 包等 | P1 PDF 导入。独立交付迁移兼容、图片和可编辑 PDF 导出 |
| 外部 Agent 自动化 | **已有**。`MarginCLI`、`XmindCLI`、`MarginIPC`、`Docs/CLI_Coverage.md`。可查询、编辑、控制 GUI；消费回执有状态 | 待实现版本化 CLI 和本机 IPC。首版 Electron IPC 仅供自身窗口 |

## 十二项创新规划

| # | 原创方向 | 上游重叠与证据 | 阅屿增量及验收 |
| --- | --- | --- | --- |
| 1 | 全局知识图谱 | **部分**。学习集/XMind 有主题关系、`cross_links`、跨文档引文和 `MarginCLIStudyGraph`。作用域体现为学习集/工作簿 | 同一开放图模型连接全库文档、卡片、笔记与概念。支持筛选、跨库内来源查询、回链和定位 |
| 2 | 多文档同步对读 | **部分**。双文对照、固定页偏移、附属笔记本同步和虚拟页重组已存在。见 `Docs/XMIND_INTEGRATION.md` | v0.4.0 继承并排对照和固定页差，增加独立/双向同步滚动及多组页码校准。按段对齐、双语并排和版本差异待做 |
| 3 | 网页剪藏 | **部分**。`ShortcutAndResearchViews` 与研究 CLI 可搜索浏览和网页另存 PDF；可导入 HTML/WebArchive | 浏览器扩展、清洗文章、带资源的离线快照、保留抓取时间/网址/原文锚点。复用文档入口 |
| 4 | 自由知识白板 | **部分**。无限导图、自由主题、框、跨节点关系和富媒体。工作空间以脑图工作簿为中心 | 允许无根和非树状组织、混合媒体、任意位置和连接，自由布局与关联共享 |
| 5 | 学术文献管理 | **部分**。研究浏览器有学术查询，资料库有基本元数据。未找到 DOI/ISBN 管理、BibTeX/RIS 与引用工作流 | 规范化标识、去重、多来源导入、CSL 引用、条目与 PDF/笔记/引用关联 |
| 6 | 沉浸式翻译 | **部分**。`ReaderTranslationPresentation` 用 macOS Translation 展示选中文本。浏览器有翻译查询模板 | 复用上下文划词的动线，扩展段落/全文对齐、术语库、缓存与可选本地或联网翻译提供者 |
| 7 | 知识时间轴 | **部分**。`XmindCore/Model.swift` 有时间轴骨架；版本库、导航和复习已有时间记录 | 按事件回溯理解变化，比较概念和笔记历史，支持跳转快照。可提供时间轴布局作为视图 |
| 8 | 本地语义搜索 | **部分**。FTS5 + 布尔/近邻查询已实现。未找到向量索引入口 | 内容分段、可选离线嵌入与向量索引、关键词和语义融合、结果回源、可重建索引 |
| 9 | 知识论证 | **部分**。普通跨节点关系、标签、`CrossLink` 和回源已有 | v0.3.0 实现同一学习集的支持、反驳、补充及跨 PDF 回源。因果、推导和跨学习集论证留在后续 |
| 10 | 多媒体时间戳笔记 | **部分且重叠较大**。`MarginMediaDocument`、`MarginMediaClipExporter` 已有毫秒片段、截图、剪辑、播放和脑图回源 | 首先继承时间区间、片段和卡片关联，新增 SRT/WebVTT、逐句时间轴、录音素材及按字幕检索 |
| 11 | 练习与错题 | **部分**。有挖空、主动回忆、评分日志、热力图、演算草稿与题库搜索模板 | 复用卡组、引文和统计资料，加入多题型、判分、自定义试卷、错题重练和薄弱点归因 |
| 12 | 多端同步与插件 | **部分**。本地备份/合并/替换、版本历史、JSON CLI、Swift provider 注册。未找到 WebDAV/LAN 同步、加密备份和可安装第三方插件 | 同步、加密备份、公开插件 SDK 分开发布。定义冲突处理、用户级权限、扩展生命周期与可退回的迁移 |

[上游 README](https://github.com/Daijunfan/Aexus-Reader/blob/5d196d984a64f86d2c4647c438e244f974c532aa/README.md) · [集成文档](https://github.com/Daijunfan/Aexus-Reader/blob/5d196d984a64f86d2c4647c438e244f974c532aa/Docs/XMIND_INTEGRATION.md) · [CLI 覆盖](https://github.com/Daijunfan/Aexus-Reader/blob/5d196d984a64f86d2c4647c438e244f974c532aa/Docs/CLI_Coverage.md)
