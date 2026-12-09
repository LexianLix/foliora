<div align="center">
  <p>
    <img src="docs/assets/foliora-icon.svg" width="88" height="88" alt="Foliora mark" style="border-radius: 20px;" />
  </p>
  <h1>Foliora · 阅屿</h1>
  <p><strong>A local-first workspace for close reading and personal research on Windows</strong></p>
  <p>
    <img src="https://img.shields.io/badge/Platform-Windows%2011%20x64-201E1C?style=flat-square" alt="Windows 11 x64" />
    <img src="https://img.shields.io/badge/Architecture-Local--First%20Offline-201E1C?style=flat-square" alt="Local-first and offline" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-201E1C?style=flat-square" alt="MIT License" /></a>
  </p>
  <p>
    <a href="README.md">简体中文</a> ·
    <a href="#run-from-source">Run from source</a> ·
    <a href="https://github.com/LexianLix/foliora/issues">Report an issue</a> ·
    <a href="https://myhexu.xyz/">Author's site</a>
  </p>
</div>

Foliora brings PDF reading, source excerpts, mind maps, and document comparison into one workspace. Excerpt a passage, link it to a claim, and follow the link back to the original text. Reading works offline without an account or an AI service.

<p align="center">
  <img src="docs/images/study-workspace.png" width="820" alt="Foliora study workspace with a mind map and evidence on the left and the highlighted source PDF on the right" />
</p>

## Features

| Feature | What you can do |
| --- | --- |
| **Local library** | Import PDFs, file them into folders, and reopen them from their covers or the recent list. The original files are preserved. |
| **PDF reading** | Switch between continuous scrolling, single-page reading, and focus mode. Navigate with outlines, thumbnails, page numbers, and jump history. Resume where you left off. |
| **Highlights and excerpts** | Select text, highlight it in one of four colors, or excerpt it into a study set. Open a highlight or an excerpt to return to its source. |
| **Study sets and evidence** | Organize documents and excerpts in a mind map. Choose from four split layouts, and link excerpts to claims as supporting, rebutting, or supplementary evidence. |
| **Side-by-side reading** | Open two PDFs, scroll each independently or sync both, and save multiple page alignment points when their numbering differs. |

## Run from source

Use **Windows 11 x64** with Git, Node.js 24, and npm. Run these commands in PowerShell:

```powershell
git clone https://github.com/LexianLix/foliora.git
cd foliora
npm ci
npm start
```

Press `Ctrl+O` to import a PDF. Your library and highlights stay in the local Electron user data folder, usually `%APPDATA%\Foliora` on Windows. Installing dependencies requires an internet connection.

See the [user guide](docs/USER_GUIDE.md) and [contribution guide](CONTRIBUTING.md) for usage, packaging, and tests. Both guides are in Chinese.

## License and acknowledgments

Foliora is a personal, non-commercial open-source project under the [MIT License](LICENSE). Thanks to Junfan Dai (Daijunfan) and the contributors to [Aexus Reader](https://github.com/Daijunfan/Aexus-Reader) and Aexus Xmind for the reading and study workflows that inspired Foliora. See the [third-party notices](NOTICE.md) for upstream attribution and dependency licenses.
