# Windows 便携测试版

解压整个 ZIP 至可写目录后运行 folia.exe，不需要安装 folia。不要在 ZIP 内运行，不要只移动 exe：笔记数据库、附件和浏览器偏好保存在旁边的 data 文件夹。

目标为 Windows 10/11 x64。当前构建依赖系统 WebView2 Runtime；尚未打包离线运行时，缺少 WebView2 的电脑暂不能实现完全零安装。macOS WidgetKit 小组件不支持 Windows，桌面卡片另行测试。

升级前退出所有窗口并备份整个文件夹；保留 data，只替换程序。已通过 Windows 构建与启动检查，以及媒体路径迁移测试；完整交互仍需 Windows 用户试用。请先用副本验证图片、桌面卡片与导入导出，再迁移重要数据。

新建工作区默认使用 Tilted Paper；外观列表依次为 Tilted Paper、Paper Collage、Native Garden、Typora Base、Garden Typora。升级会保留已有主题选择。点击笔记本名称或增加页面时，该笔记本会自动展开。

Ctrl 对应 macOS 的 Cmd，Alt 对应 Option。终端输出可使用 Ctrl+Alt+V 原样粘贴，支持 HTML／RTF 颜色及可编辑的终端片段；纯文本也能粘贴。便携包不注册文件关联，不修改系统默认打开方式。未购买代码签名证书，Windows 可能显示未知发布者提示。
