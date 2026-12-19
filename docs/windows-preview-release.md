当前修复版（程序内部版本仍为 0.2.0）。

本次更新：
- 修复正文输入时 pinned 首个块闪动。
- 修复粘贴 Markdown 表格（包括 HTML code 包装）不能转为表格；代码块内仍保留原文。
- 补齐 Gruvbox Dark 表格横线，修复普通代码块误带行内代码边框。
- Tilted 右侧 Contents 支持拖动调整高度位置、底部调整面板高度，并记住布局；支持一键复原。
- 保留各主题当前字体、字号与间距；未采用排版提案，主题问题等待后续具体反馈。

Windows：下载 ZIP，完整解压到可写目录，运行 folia.exe。升级前退出全部窗口、备份原目录，保留原来的 data 文件夹，只替换程序。需要 Microsoft Edge WebView2 Runtime，未配置代码签名。

macOS：Apple Silicon 安装包，保留现有应用数据。未做 Apple 公证。

验证：本地 pinned、Markdown 表格、Contents 拖动/缩放/持久化，以及 27 个主题的代码块边框检查通过。Windows 包通过云端构建后发布。Windows 浮窗交互自动化属于非阻断检查，不能据构建成功视为全部窗口交互验证通过。
