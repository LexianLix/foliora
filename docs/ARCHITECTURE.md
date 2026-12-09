# 架构与选型

## 桌面壳层对照

| 考虑项 | Electron + PDF.js | Tauri 2 + PDF.js | Avalonia + PDFium / PdfPig |
| --- | --- | --- | --- |
| PDF 与精确批注 | 自带 Chromium，PDF.js worker、Canvas 和浏览器原生选择共享视口。SQLite 存 PDF 坐标 | Windows WebView2 可运行相同前端，桥接原文数据需重新适配。macOS/Linux WebKit 需要单独验证 | PDFium 栅格与 PdfPig 字形位置可组合。文本命中、多段选择、剪贴板顺序和无障碍通常需自行接线，嵌 WebView 则增加一层 |
| 大 PDF | worker 解析、请求区间、只渲染当前页、限制位图。后续需连续页虚拟化、缓存和自然压力用例 | 可复用相同 PDF.js 策略。IPC 和不同系统 WebView 的内存、输入及绘制另测 | 可见页按需 PDFium 栅格化，Avalonia 绘制和文本提取分开管理；栅格化、命中和缓存的集成成本高 |
| 复杂脑图 | 可评估 Canvas、空间索引、后台布局和 DOM 输入浮层。固定浏览内核利于同一机制复测 | 同样可用 Canvas 方案。需按 WebView 测渲染、选区、IME 和图形性能 | Skia 自定义绘制和后台布局可行。需自行实现视口裁剪、事件路由与编辑层。三者均缺生产脑图基准 |
| UI 与交互还原 | CSS 多区域布局、输入浮层、浏览器事件和无障碍；Windows 原生窗口工具配合密集阅读布局 | 共享 HTML 绘制。窗口控件、WebView 输入、拖放、字形差异需要逐平台测试 | 自绘及 MVVM 可满足同类结构。需要重做 PDF 选区、浮层、焦点和工具细节 |
| 数据、本地文件与搜索 | Node 文件 API、内置 SQLite WAL/FTS5，通过窄 IPC 拆权限。后续把长事务和索引移到工作线程 | Rust 文件接口、SQLite/SQL 插件、capabilities 分配权限。需固定 SQLite 特性和异步协议 | Microsoft.Data.Sqlite、文件流、异步 I/O；本机集成测试通过 SQLite FTS5 |
| 多媒体与插件 | Chromium 音视频及 Web 工具生态，媒体格式需按包验收。应用插件需另建授权和隔离 | WebView 编解码器因平台而异，Rust 可接平台/自建提供者；有官方宿主插件体系 | 可接原生播放库或 WebView；签名、编解码器和插件执行环境由应用管理 |
| 长期成本 | 单一 JS 工具链与固定内核；运行包体积大，后续定期升级 Chromium / Node / PDF.js | 系统 WebView 可共用；Rust、前端双工具链，需验证系统更新与三套运行环境 | C# 与成熟原生 UI；会维护原生 PDF 依赖、文字与画面映射、平台和媒体桥 |

## 最小实测

- **Electron 45.6.1**。实际 Windows 应用用 PDF.js 6.5.438 打开 500 页生成文档，原生对话框导入、区间读取、跨行选择、高亮、缩放、页 500 跳转及重启恢复完成。运行时 Node 24.23.0、SQLite 3.54.1，内存库 FTS5 `MATCH` 命中。耗时记录见[开发记录](DEVELOPMENT_LOG.md)。
- **Tauri 2.13.0 路径**。`tauri info` 检测 WebView2 158.0.4370.61，同时报告缺 Rust、Cargo 和 MSVC/Windows SDK。通过独立 WinForms WebView2 宿主验证同版 PDF.js worker、Canvas、DOM 选区和 PDF 坐标转换，打开 500 页并读取末页。Tauri 本体、Rust 桥以及安装包未编译。
- **Avalonia 12.2.1**。以 PDFtoImage 5.4.0/PDFium 和 PdfPig 0.1.16，在真实 Windows 窗口合成纸面位图与字形锚点。检查第一页和末页，Microsoft.Data.Sqlite 11.0.0 FTS5 命中。鼠标拖选、多行命中与文本阅读顺序未实现到探针。
- 同一份生成的 PDF 是约 6.4 MiB、500 页、固定文字和合成填充。三条路径分别记录窗口输入/首次绘制、文档栅格与字形，或 WebView2 内部 JS 渲染及末页取字。时钟与栅格尺寸不同。暂无跨框架公平基准，也暂无复杂脑图帧率、内存峰值、真实扫描件或高负载样本的验证。

首版选 **Electron + PDF.js + SQLite**。三者已在同一真实桌面流程里完成选择、锚点和本地恢复。将壳层 API 限制在文档和批注操作，PDF 视图与数据访问之间保留适配缝，以便后续比较 Tauri。阶段 2 以复杂 PDF 和脑图样本复核决定。

[Electron 隔离与安全](https://www.electronjs.org/docs/latest/tutorial/security/) · [Tauri 前置条件](https://v2.tauri.app/start/prerequisites/) · [Tauri WebView 版本](https://v2.tauri.app/reference/webview-versions/) · [Avalonia Windows 支持](https://docs.avaloniaui.net/docs/supported-platforms) · [PDF.js](https://mozilla.github.io/pdf.js/) · [SQLite FTS5](https://www.sqlite.org/fts5.html)

## 代码与边界

```text
src/main       Electron 窗口、文件选择、隔离预加载、SQLite 与文档托管
src/shared     颜色契约、PDF 坐标几何、滚动布局及双文档位置映射
src/renderer   工作台、可见页与缩略图、PDF.js worker、原文定位和批注
scripts        离线构建与 Windows x64 打包
tests          领域测试、PDF 夹具、真实 Windows GUI 流程
probes         独立 Avalonia 与 WebView2 候选验证
```

- **导入与身份。** 主进程将源流写入 `incoming/` 并计算 SHA-256。渲染器用有限字节区间打开 PDF，完成 PDF 解析和初始页读取后才登记。先发布完整副本到 `documents/<sha256>.pdf`，再提交 SQLite 行。已有相同字节时保持记录及批注。下次启动清理残留的 `incoming/`。进程若在发布文件与写行之间退出，可能留一个未引用的完整副本，同哈希再次导入会重用该地址。后续可实现仅处理无引用副本的维护操作。
- **存储。** `library.sqlite` 使用 SQLite WAL、外键和版本迁移。v2 给文档新增 `last_offset`，以 0–1 存储当前阅读线在页内的位置。v1 记录默认从已保存页的页首打开，保留原高亮。滚动写入按时间合并，切换文档及正常关闭时优先保存最新位置。高亮继续使用 PDF 用户坐标和 1 基页码，导入文件保持原字节。
- **渲染。** PDF.js worker 按需读取 PDF，每个 IPC 数据块最多 256 KiB。连续阅读先估算远处纸页的尺寸，再校正实际进入视口的页。视口及两侧各一页拥有 DOM 纸面，最多同时进行两项正文渲染，离开的纸面取消任务并释放 Canvas。每页限制位图像素和边长。单页使用同一坐标与渲染层，缩略图使用独立的可见列表和一项并发渲染。
- **跳转与布局。** 对页高前缀位置二分定位，按页码与归一化页内位置恢复缩放和窗口变化后的阅读线。点击高亮时，把实际文字框从 PDF 坐标投影到目标页视口，再滚动到该处。目录、页码、缩略图和批注的显式跳转进入标签内的返回/前进历史。
- **学习集。** v3 迁移新增资料库文件夹、学习集、文档成员、树形节点及证据关系。观点节点有稳定 ID，摘录节点独立保存文档、页码、引文、PDF 坐标和颜色，所以编辑或删除普通文档高亮不会改变论证来源。主进程检查文档和节点归属，移动节点前检查循环；数据库约束维护引用和关系唯一性。一个摘录到一个观点可维护一条有向关系，修改类型会更新既有记录。
- **工作台与封面。** 导图、文档阅读和证据面板各有自己的渲染，层级与证据边独立保存。学习集与独立阅读共用 `ReadingView`。点击跨文档证据时先激活目标托管文件，再按 PDF 坐标定位。资料库封面从 PDF 首页按需绘制，暂存在有限的内存缓存；切换文档与封面绘制完毕后通过 PDF.js 加载任务释放资源。
- **双文档对读。** v4 迁移保存学习集布局、活动文档对及同步状态。页码对齐点按学习集和两份文档的组合储存，交换主文档后仍可读取同一组对齐点。主进程校验两个成员、页数范围及严格递增的页对。两份 PDF 各用一个 `ReadingView`，独立管理可见页、选区及释放。同步把页码和页内比例作为连续位置，在对齐点之间线性换算，区间之外采用最近的固定页差。读取滚动事件时区分用户滚动与程序放置，避免反向联动循环。恢复复用两份文档的阅读进度记录。
- **本机边界。** Chromium 沙箱、context isolation、关闭 renderer Node、禁止窗口导航和权限请求。受控 `foliora://workspace` 承载离线资源，主进程按窗口及 frame 校验 IPC。只有原生选择器或经过预加载解析的本机拖放向进程提供导入路径。PDF 文档禁用动态求值与 XFA，页面策略只加载本机资源。以后为网页剪藏和插件另建权限与进程边界。
- **扩展。** 全文索引、文本提取、备份和 OCR 应移到后台，根据文档摘要生成可重建数据。作品卡片和图谱用稳定 ID 引用文档版本与锚点。绘制接口负责可见区域，布局算法只使用普通几何与独立文本测量。媒体和各格式入口通过各自渲染适配器进入同一个工作台。
