# 贡献指南

## 反馈问题

欢迎通过 [GitHub Issues](https://github.com/LexianLix/foliora/issues) 提交问题和建议。报告问题时可附上阅屿版本、Windows 版本、复现步骤以及预期结果。能用公开或自制 PDF 复现时优先提供这类样本。

## 本地构建

需要 Git、Node.js 24 和 npm。仓库根目录下运行：

```powershell
npm ci
npm run build
npm test
npm start
```

生成 Windows x64 便携包：

```powershell
npm run package:win
```

从 `out\Foliora-win32-x64\Foliora.exe` 启动，并保留同目录的配套文件。

## Windows 桌面测试

在可交互桌面运行。测试通过真实的文件选择窗口读入测试 PDF，在 `test-output/` 下创建隔离资料库并保存截图。测试使用已有的 Electron，无需另下 Playwright 浏览器。

```powershell
python -m pip install playwright pywinauto psutil reportlab
npm exec -- install-electron
npm run build
npm run test:desktop
npm run test:study
```

测试便携包：

```powershell
python tests/desktop.py --packaged --exe out/Foliora-win32-x64/Foliora.exe
python tests/study_desktop.py --packaged --exe out/Foliora-win32-x64/Foliora.exe
```

日常开发可用环境变量 `FOLIORA_DATA_DIR` 指定隔离的资料库。中文 PDF 测试可通过 `FOLIORA_TEST_CJK_FONT` 指定中文 TrueType 字体。

## 工程文档

| 主题 | 文档 |
| --- | --- |
| 产品和功能 | [产品规格](docs/PRODUCT_SPEC.md) · [功能矩阵](docs/FEATURE_MATRIX.md) · [路线图](docs/ROADMAP.md) |
| 上游与交互 | [上游分析](docs/UPSTREAM_ANALYSIS.md) · [界面规格](docs/UI_UX_SPEC.md) |
| 实现与验证 | [架构](docs/ARCHITECTURE.md) · [开发日志](docs/DEVELOPMENT_LOG.md) · [工程约定](AGENTS.md) |
