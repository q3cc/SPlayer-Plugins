# q3cc 的 SPlayer 插件市场

供 [SPlayer Next 移动版](https://github.com/q3cc/SPlayer-Next-ios) 使用的个人插件源。与 SPlayer 官方市场分开维护。

[市场索引](https://raw.githubusercontent.com/q3cc/SPlayer-Plugins/main/registry.json) · [插件目录](plugins/) · [客户端发行版](https://github.com/q3cc/SPlayer-Next-ios/releases)

## 落雪音源管理器

在 q3cc 移动版 2.3.0 或更高版本中打开「设置 → 插件管理 → 插件市场」，在与官方插件同屏显示的列表里找到标有「q3cc 个人源」的「落雪音源管理器」并安装。安装完成后点「管理音源」，也可以从「已安装」页重新打开。

- 「预置音源」提供星海、幻音和溯音。初始均关闭，安装管理器不会自动下载或运行这些脚本。第一次开启时先核对脚本，再确认导入。关闭后释放对应的线程，不影响其他音源。
- 选择本地 `.js`、包含 `gz_` 压缩内容的脚本文件，或粘贴 HTTPS 脚本直链。确认名称、版本和来源后再导入。
- 管理多个 LX 音源，分别启用、停用或卸载。替换相同标识的 LX 脚本时先确认原版本。卸载管理器不会删除已导入的音源。
- 查看 NCM、QM、KG 三个平台及其声明的音质。状态依据脚本的初始化结果、联网授权和播放能力计算，无法保证每首歌都能播放。
- 管理器只声明 `ui` 权限。宿主在用户打开管理界面时提供匿名的能力信息，文件选择、下载、安装和删除由客户端完成。音源脚本运行时可以联网，请只导入你信任且获准使用的脚本。

### 预置音源

| 音源 | 固定版本 | 已验证注册的平台 |
| ---- | -------- | ---------------- |
| 星海 | v3.2.23  | NCM、QM、KG      |
| 幻音 | v3       | NCM、QM          |
| 溯音 | v1       | NCM、QM          |

预置目录引用 [pdone/lx-music-source 的固定提交](https://github.com/pdone/lx-music-source/tree/d078706ccc26956d9141044c6e5195ba8e833958)，脚本归各自作者所有。管理器记录路径、版本和 SHA-256，不打包第三方脚本、账号或访问密钥。启用的脚本可能向第三方服务发送曲目标识等信息，请仅在你信任来源且有权使用时开启。上述平台已在断网隔离环境完成注册与音质映射检查。在线服务会变化，可参考[上游可用性记录](https://github.com/pdone/lx-music-source/tree/health-status)。

客户端通过 LX 的 `musicUrl` 接口解析播放地址，管理器不会为 LX 脚本额外提供独立搜索或歌词接口。旧版客户端可继续使用原有的脚本导入功能。

## 自动更新索引

把插件提交到 `main` 后，[GitHub Actions](https://github.com/q3cc/SPlayer-Plugins/actions/workflows/registry.yml) 自动检查语法、生成索引并运行测试。有变化时，机器人仅将 `registry.json` 提交回 `main`。拉取请求只做检查。也可以在 Actions 页面手动运行，无需另设密钥。

1. 把脚本放到 `plugins/<id>.js`。标识以 `q3cc.` 开头，声明与文件名一致的 `@id`、三段数字版本 `@version` 以及现有脚本示范的元数据。
2. 更新脚本时提升版本号。提交脚本即可，无需手动修改或提交索引。
3. 检查工作流结果。若校验失败，修正脚本再推送。客户端按索引核验下载地址、标识、版本和 SHA-256。

本地预检使用 Node.js 20 或更高版本，无需安装依赖。运行 `node scripts/registry.mjs`、`node scripts/registry.mjs --check` 和 `node --test`。生成器只读取头部和文件字节。

客户端下载新版索引后即可发现新版本。移动版还附带发版时的管理器副本，网络不可用时可以离线安装该版本。
