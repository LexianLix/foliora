<div align="center">
  <p>
    <img src="docs/assets/foliora-icon.svg" width="88" height="88" alt="阅屿 Foliora 图标" style="border-radius: 20px;" />
  </p>
  <h1>阅屿 · Foliora</h1>
  <p><strong>Windows 上的本地精读与个人知识研究工作台</strong></p>
  <p>
    <img src="https://img.shields.io/badge/Platform-Windows%2011%20x64-201E1C?style=flat-square" alt="Windows 11 x64" />
    <img src="https://img.shields.io/badge/Architecture-Local--First%20Offline-201E1C?style=flat-square" alt="本地优先，离线使用" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-201E1C?style=flat-square" alt="MIT License" /></a>
  </p>
  <p>
    <a href="README_EN.md">English</a> ·
    <a href="docs/USER_GUIDE.md">使用指南</a> ·
    <a href="#从源码运行">从源码运行</a> ·
    <a href="CHANGELOG.md">更新日志</a> ·
    <a href="https://github.com/LexianLix/foliora/issues">反馈问题</a> ·
    <a href="https://myhexu.xyz/">作者主页</a>
  </p>
</div>

> 阅屿把 **PDF 精读**、**原文四色摘录**、**脑图证据网** 与 **双文档同步对读** 收拢在同一个桌面工作台。读到一段关键材料，顺手摘入脑图、标明它支持或反驳哪个观点，随时点击节点一键回到原句。日常阅读全程离线，无需账号或云端服务。

<p align="center">
  <img src="docs/images/study-workspace.png" width="820" alt="阅屿学习集，左侧是脑图和证据，右侧的 PDF 标出了对应原文" />
</p>

## 阅读与研究

| 功能 | 使用方式 |
| --- | --- |
| **本地资料库** | 导入或拖入 PDF，按文件夹归档。从封面或最近打开列表继续阅读，原文件保持原样。 |
| **PDF 精读** | 在连续滚动、单页和专注模式间切换。通过目录、缩略图、页码和跳转历史找页，重开时恢复页内位置。 |
| **高亮与摘录** | 划选有文字层的 PDF，添加四色高亮或摘录到学习集。点击引文或摘录节点，回到对应原句。 |
| **学习集与证据** | 用脑图组织多份文档和摘录，支持四向分屏。将摘录标为某个观点的支持、反驳或补充，并按关系筛选。 |
| **双文档对读** | 并排打开两份 PDF，可独立阅读或同步滚动。给页码不一致的资料设置多组对齐点，重开后继续对读。 |

<p align="center">
  <img src="docs/images/dual-reading.png" width="820" alt="两份 PDF 并排对读，左右页码不同，已开启同步滚动并保存两组对齐点" />
</p>

## 从源码运行

适用于 **Windows 11 x64**。需要 Git、Node.js 24 和 npm。在 PowerShell 中运行：

```powershell
git clone https://github.com/LexianLix/foliora.git
cd foliora
npm ci
npm start
```

启动后按 `Ctrl+O` 导入 PDF。资料库和高亮默认保存在本机 Electron 用户数据目录，Windows 上通常为 `%APPDATA%\Foliora`。首次安装依赖需要联网。

- [使用指南](docs/USER_GUIDE.md)涵盖高亮、摘录、分屏和同步对读。
- [贡献指南](CONTRIBUTING.md)包含源码构建、Windows 便携包和测试命令。

## 许可与致谢

阅屿是作者个人的非商业开源项目，采用 [MIT 许可证](LICENSE)。

感谢 Junfan Dai（Daijunfan）以及 [Aexus Reader](https://github.com/Daijunfan/Aexus-Reader) 和 Aexus Xmind 的贡献者。阅屿参考了 Aexus Reader 的精读、脑图与回源工作流。上游版权和 Electron、PDF.js、Lucide 等组件的许可见[第三方声明](NOTICE.md)。

---

<p align="center">
  <strong><a href="https://myhexu.xyz/">Lexian</a> 独立作品矩阵</strong><br/>
  <sub>桌面工作台 &amp; 开源教材：</sub>
  <a href="https://github.com/LexianLix/Codara">构川 Codara</a> ·
  <a href="https://github.com/LexianLix/foliora">阅屿 Foliora</a> ·
  <a href="https://github.com/LexianLix/neiora">邻栖 Neiora</a> ·
  <a href="https://github.com/LexianLix/OpenCS-Textbooks">知序 OpenCS</a><br/>
  <sub>移动应用 &amp; 声场：</sub>
  <a href="https://github.com/LexianLix/ondune">音潋 Ondune</a> ·
  <a href="https://github.com/LexianLix/echora">聆汐 Echora</a> ·
  <a href="https://github.com/LexianLix/manxia">漫匣 Manxia</a> ·
  <a href="https://myhexu.xyz/hexu/">禾序 Hexu</a>
</p>
