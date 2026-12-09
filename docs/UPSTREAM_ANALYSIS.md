# Aexus Reader 上游研究

## 版本、获取与审查边界

| 项 | 记录 |
| --- | --- |
| 仓库 | `Daijunfan/Aexus-Reader`，公开分支 `main` |
| 固定版本 | `v3.12.1` 的提交 `5d196d984a64f86d2c4647c438e244f974c532aa` |
| 提交时间 | 2026-12-06 15:07 UTC+08:00 |
| 获取方式 | 禁用 Git hooks、禁用递归子模块和标签抓取的浅克隆。用 `git ls-remote` 独立核对注解标签解引用后的提交 |
| 审查对象 | 中英文 README 的入口和能力清单，`Package.swift`，许可证，技术和 CLI 文档，展示图，相关模块与测试目录 |
| 验证边界 | 在 Windows 上静态审查，未构建或运行上游 macOS 程序。README 性能、测试数量和展示图均来自上游 |

源码副本位于工作区之外的临时目录。阅屿保存版本记录、归因及许可证；后续迁移应对每批素材重查来源。 [固定提交](https://github.com/Daijunfan/Aexus-Reader/tree/5d196d984a64f86d2c4647c438e244f974c532aa) · [架构文档](https://github.com/Daijunfan/Aexus-Reader/blob/5d196d984a64f86d2c4647c438e244f974c532aa/Docs/Architecture.md) · [CLI 覆盖](https://github.com/Daijunfan/Aexus-Reader/blob/5d196d984a64f86d2c4647c438e244f974c532aa/Docs/CLI_Coverage.md)

## 模块与 Windows 处置

| 上游证据（均为固定提交内路径） | 发现在何处 | Windows 处置 |
| --- | --- | --- |
| `Package.swift`，`MarginApp/MarginApplicationEntry.swift` | 入口分流、SwiftPM 声明 macOS 14。GUI / 多调用 CLI / 无头宿主共享核心 | 重写窗口、平台生命周期、文件对话框、快捷键、分发与 IPC 传输。保留入口分层 |
| `MarginCore/MarginDatabase.swift`，`MarginWorkspaceRepository.swift`，`MarginModels.swift` | SQLite WAL、FTS5、迁移、异步快照、类型化模型。数据库实现包含 Darwin 和 notify | 可复用 SQLite/FTS5 查询与关系约束思想。导入适配器解析上游字段，重写数据库访问、通知及线程策略 |
| `ReaderEngine/Core/NativeHighPerformancePDFContainer.swift`，`MarginInteractivePDFView.swift`，`ReaderPDFGeometry.swift` | PDFKit、SwiftUI/AppKit、缓存、几何与高亮定位 | 栅格、文字层和手写层需重写。预加载、可见页调度与锚点语义可移植，必须通过旋转、裁框和比例测试 |
| `ReaderEngine/Annotations/FloatingExcerptActionBar.swift`，`ReaderSideDrawerView.swift` | 选区动作、页查找器及工具面板 | 移植交互规格，用新组件重写视图。保留即时高亮和回源 |
| `ReaderEngine/Core/NativeEPUBParser.swift`、`EPUBExcerptTextAnchor.swift`；`MarginCore/UniversalDocumentConverter.swift` | 解析与原文锚点、Office/iWork 转阅读变体。旧格式依赖 QuickLook，媒体依赖 Apple 框架 | 可移植 EPUB/OOXML 解包逻辑和迁移格式。重写原生排版、QuickLook 回退和音视频适配 |
| `XmindCodec/MindCodeDSL.swift`，`ArchiveReader.swift`、`ArchiveWriter.swift`，`Tests/XmindCoreTests` | Markdown / Mermaid 解析与序列化，ZIP/JSON、旧 XML、归档测试 | 沿用公开交换数据结构及测试输入语法。以原测试为对照，移植解析和可逆导入导出 |
| `XmindCore/Layout.swift`、`StructureGeometry.swift`，`XmindCanvas/CanvasSpatialIndex.swift`，`MindMapEngine/Canvas/RTreeSpatialIndex.swift` | 结构式布局与索引；Swift 布局有 CoreGraphics、CoreText 和日志依赖 | 可移植布局数学与空间索引。重写文本测量、绘制、命中、编辑、动画与系统拖放 |
| `ReviewEngine/Scheduler/FSRSv5Scheduler.swift`，`ClozeAndDeckGenerator.swift` | FSRS v5、SM-2、挖空与卡组。调度纳入试算、日志和撤销 | 移植算法或沿用兼容的开源实现，跑上游时间/等级/权重向量验证，重写界面与持久化适配 |
| `MarginCore/MarginNotebookVersions.swift`、`MarginWholeLibraryBackup.swift`；`ReviewEngine/Exporters/` | 快照对象、版本引用、备份和 Anki、OPML、Markdown、PDF 导出 | 复用归档协议、内容寻址方法和导入样本。移植包校验及算法，重写 APFS 优化和 Apple 媒体/PDF 导出 |
| `MarginCore/MarginIPC.swift`、`MarginProviderProtocols.swift`，`MarginCLI`、`XmindCLI` | UNIX socket、JSON 命令和内部 provider／版本契约 | 可优先保持 JSON 含义与错误语义。重写 Win32 本地 IPC 和授权边界。内部 provider 与社群可安装插件分别设计 |

路径以 `Sources/` 为根，测试项除外。可以直接复用的是通用交换格式、字段定义、部分 SQL 与经授权的回归向量。第一阶段没有将 Swift 模块当作 Windows 运行依赖。上游 UI 规格与功能重叠分列在 [UI 规格](UI_UX_SPEC.md) 与 [功能矩阵](FEATURE_MATRIX.md)。

## v0.4.0 学习集与对读复核

- `StudyTopToolbarView.swift` 中布局动作包括四个方向。默认左脑图右文档时脑图占 54%。官方分屏图中，工作区切换和阅读工具在顶栏，脑图编辑工具和文档标签分占下一行。阅屿依此调整桌面布局，保留 Windows 小窗口下的阅读工具位置。 [顶栏源码](https://github.com/Daijunfan/Aexus-Reader/blob/5d196d984a64f86d2c4647c438e244f974c532aa/Sources/MarginUI/Workspace/StudyTopToolbarView.swift#L65) · [官方分屏图](https://github.com/Daijunfan/Aexus-Reader/blob/5d196d984a64f86d2c4647c438e244f974c532aa/Docs/images/hero-study-split.png)
- `FloatingExcerptActionBar.swift` 使用深色浮条、四个快捷色和靠近选区的指针。阅屿复现已有高亮与学习集摘录动作，按所在 PDF 视口计算浮条位置。 [选区浮条源码](https://github.com/Daijunfan/Aexus-Reader/blob/5d196d984a64f86d2c4647c438e244f974c532aa/Sources/ReaderEngine/Annotations/FloatingExcerptActionBar.swift#L184)
- `DocumentTabStripView.swift` 提供双文对照入口，集成文档说明了按当前两侧页码建立固定偏移。阅屿沿用文档标签栏入口和固定页差，增加双向滚动与多组页码对齐。 [对照入口源码](https://github.com/Daijunfan/Aexus-Reader/blob/5d196d984a64f86d2c4647c438e244f974c532aa/Sources/MarginUI/Workspace/DocumentTabStripView.swift#L452) · [固定偏移说明](https://github.com/Daijunfan/Aexus-Reader/blob/5d196d984a64f86d2c4647c438e244f974c532aa/Docs/XMIND_INTEGRATION.md#L42)

## 移植次序与一致性验证

1. 先构建明确的锚点、文档身份和读写契约；以不同原点、裁框、旋转、缩放和多栏 PDF 验证同一引文仍对齐。
2. 引入上游黄金数据后分别验证双向格式、版本快照、调度时间及 CLI JSON。保留来源真实样例的许可证，优先补自制等价夹具。
3. 文件迁移以只读输入和新库写入为默认。上游 `reader page` 与一些进度接口以零为起点，而 PDF 折叠 CLI 有一基入口；按命令和格式显式转换。
4. 上游展示了原生设备上的性能结果。Windows 应分别记录首次打开、跳页、缓存峰值、布局与交互帧耗时，并使用自己的可复现文档和图谱样本。
