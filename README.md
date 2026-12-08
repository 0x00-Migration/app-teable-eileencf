# Teable for Dopame OS

[Star Hunter](https://0x00.community/zh-CN/events/star-hunter/) 参赛作品（SH-009，A 档）：把多维表格 [Teable](https://github.com/teableio/teable) 迁移到 Dopame OS。Teable 是 Airtable 的开源替代品，每张表都是 PostgreSQL 里一张真实的表。

## 怎么装

在 Dopame OS（x86_64）的终端里运行：

```sh
curl -fsSL https://raw.githubusercontent.com/0x00-Migration/app-teable-eileencf/main/install.sh | sh
```

装完从应用启动器打开 **Teable**。不用装依赖，也不用改配置：数据库和缓存都在包里。

**在哪个系统上测的**：以 Dopame OS 公开下载通道的最新镜像为准，写这段时是 `dopameos-20261205T020004Z`（2026-12-05 构建，`acdev vm fetch` 默认取到的就是它；acdes 0.2.1_ces.7、引擎 `acde/1.1.1-ces.2`）。更早的 2026-12-03 镜像（acdes 0.2.1）上也完整测过，同一个安装包两个都能用。下面每条实测记录都写明了当时用的镜像；两个镜像上表现不同的只有两处，数据目录的位置和应用沙箱的内存上限，见「为 Dopame OS 做的适配」开头。

**12-07 晚补充：公开通道的虚拟机镜像换了**。`acdev vm fetch` 现在取到的是 `dopameos-20261205T104051Z-reexported`（12-07 晚上线）。它和上面两个镜像不是一个底子：基于 NixOS（acdes 0.2.1-ces.9、引擎 `acde/1.1.1-ces.3`），系统库不在 `/usr/lib` 这类通常的位置。`build-12` 及更早的包在它上面停在「Teable 正在启动…」，之后的版本可以用，改了三处，见「为 Dopame OS 做的适配」表的最后三行；实测见「核心功能怎么验」的「12-07 在基于 NixOS 的镜像上」。这个镜像上有两件事不归应用管，先说在前面：公开发布的 acdev 1.2.3 启动不了它；系统的文件选择框不出现（见「已知问题」第一条，把文件导进 Teable 另有三条路）。

- 脚本做了什么：下载本仓库 CI 构建并测过的最新安装包（GitHub Release 里的 `teable-linux-x64.tar.gz`，约 480 MB；中途断线会接着下，不用重来），校验 SHA-256，再整个放进 `~/.local/share/acde/packages/teable`，这是 Dopame 查找应用的目录。
- **如果脚本提示「请注销再重新登录」**：说明这台机器上 `~/.local/share/acde/packages` 是刚建的。Dopame 会话只监视登录时就存在的这个目录，所以要注销再登录一次，启动器里才会出现 Teable。以后更新不用再注销。
- 指定版本：`TEABLE_VERSION=build-<编号> sh install.sh`，编号见 Releases 页面。数据目录被 `build-8` 或更新的版本打开过以后，不能再换回 `build-7` 及更早的版本（那些版本会在启动时报 `apps exists and is not a link`）。
- 更新：先关掉 Teable 的所有窗口，再运行一遍同一条命令。数据在另一个目录，不受影响。
- 卸载：`rm -rf ~/.local/share/acde/packages/teable`。要连数据一起删，再删数据目录：12-05 的镜像上是 `~/.local/share/acde/apps/teable`，12-03 的镜像上是 `~/.local/share/acde/storage/app-teable`（哪个存在删哪个）。
- 装自己从源码打的包：`sh install.sh .acde`（不下载，直接装本地打好的包），完整步骤见「从源码打包」一节。
- 不用脚本：从 Releases 下载 `teable-linux-x64.tar.gz`，解到 `~/.local/share/acde/packages/teable` 即可。CI 每次运行的 Artifacts 里也有同样的包，下载需要登录 GitHub。

**启动时间**（虚拟机实测）：点开 Teable 先出现一个小窗口（440×260）「Teable 正在启动…」，后端好了以后 Teable 自己的窗口打开，启动窗口随即最小化（它改名叫「Teable 后台服务」，留在程序坞里，原因见「为 Dopame OS 做的适配」）。第一次打开要建库并执行全部迁移，全新安装实测 17–20 秒；以后再打开 11–14 秒；在窗口里跳转页面不再等待（1 秒内）。两个镜像上差不多（12-05 的镜像：第一次 18.4 秒，再打开 12.6 秒）。

## 从源码打包

仓库里不放构建产物：Teable 构建好的文件（`teable/`）和随包的 PostgreSQL、Redis（`vendor/`）都由脚本现做，所以克隆下来直接 `acdev build` 会报 `no teable (backend.files in acde.config.jsonc)`。在一台干净的 Dopame OS（x86_64）上，从克隆到装好是下面六条命令，不用先装别的东西，也不用 root：

```sh
git clone --recurse-submodules --shallow-submodules https://github.com/0x00-Migration/app-teable-eileencf.git
cd app-teable-eileencf
bun install --frozen-lockfile
scripts/build-teable.sh
acdev build
sh install.sh .acde
```

- 每条做什么：第 1 条连 Teable 的源码（子模块 `upstream/`）一起拉下来；第 3 条装打包工具自己的依赖；第 4 条下载 PostgreSQL 的现成构建、从源码编译 Redis、给 Teable 打上 `patches/teable/` 里的补丁并按它官方镜像的步骤构建，产物放进 `teable/linux-x64/` 和 `vendor/linux-x64/`；第 5 条把它们和启动脚本打成 `.acde/` 这个包目录；第 6 条把包放进 `~/.local/share/acde/packages/teable`（和「怎么装」的脚本是同一段安装逻辑，只是不下载）。装完从应用启动器打开 Teable；脚本提示注销重登时照做。
- 用到的工具：git、curl、tar、make、C 编译器、Bun、acdev。Dopame OS 2026-12-03 和 12-05 的镜像里都有。Teable 的构建要 Node 24 和 pnpm，而系统自带的是没有 npm 的 Node 26，所以脚本自己下载 Node 24.22.2（校验 SHA-256）和 pnpm 放在仓库的 `.dev/` 里，不动系统。
- 要联网：GitHub（PostgreSQL 构建、Redis 源码）、nodejs.org、npm 源。在国内可以给 npm 指定镜像：`NPM_REGISTRY=https://registry.npmmirror.com scripts/build-teable.sh`。
- 耗时和空间（12-06 在 `acdev vm` 里实测，8 核 16 G，下载走办公室网络）：从克隆到 `acdev build` 结束 155–159 秒（连做两次，每次都是删掉目录全新克隆、清掉 pnpm 缓存），其中克隆 17 秒、`scripts/build-teable.sh` 约 130 秒、`acdev build` 8 秒；磁盘多占 4 GB；`sh install.sh .acde` 1 秒。12-07 在 12-05 的镜像上重做了一遍：170 秒（克隆 19 秒、`scripts/build-teable.sh` 142 秒、`acdev build` 7 秒）。机器慢或网络慢时会长得多（CI 在 GitHub 的机器上、容器里做同样的事，连测试整个流程约 10 分钟）。
- 中途失败（多半是下载断了）重跑第 4 条即可，已经下好、校验过的文件不会重下。
- 在 Mac 或别的 Linux 上打 Linux 包：把第 4 条换成 `scripts/build-in-docker.sh`（要 Docker；在 Teable 官方构建镜像 `node:24.22.2-bookworm` 里做同样的事，CI 用的就是它），第 6 条在 Dopame OS 上执行，或者把 `.acde` 打成 `tar -C .acde -czf teable-linux-x64.tar.gz .` 拷过去再 `sh install.sh teable-linux-x64.tar.gz`。

## 怎么用

1. 第一次打开是注册页：填邮箱和密码注册，不需要邮件验证。第一个注册的账号是管理员。
2. 新建空间（Space），在空间里新建数据库（Base），在数据库里建表、加字段、录数据。用法和原版 Teable 一样，见 [Teable 文档](https://help.teable.ai)。
3. **再开一个窗口**：菜单栏「文件 › 新窗口」（Ctrl+N）。两个窗口看的是同一份数据，一边改，另一边实时更新。
4. **退出**：关掉所有 Teable 窗口就行。约半分钟后后端自己停下，程序坞里的「Teable 后台服务」也跟着消失。这半分钟内再打开 Teable 不用等启动。不要手动关「Teable 后台服务」这个窗口：关掉它后端就停了，还开着的 Teable 窗口要等约 10 秒才恢复。
5. 数据只存在这台机器上，不联网也能用。附件存本地。
6. **Dopame OS 版新加的功能**（用文件管理器里的表格文件直接建表、从剪贴板建表、把视图复制成 Markdown、表链接、在 Teable 自己的文件列表里选文件建表）见下面的「新功能」一节。

## 原项目

- 地址：https://github.com/teableio/teable
- 版本：`release.2026-11-30T16-17-40Z.4114`（提交 `f18612f`），以 git 子模块放在 `upstream/`
- 许可证：`apps/`（NestJS 后端、Next.js 前端）是 AGPL-3.0，`packages/` 是 MIT，见 `LICENSE` 和 `NOTICE`

## 改了什么

原则：Teable 的业务代码一行没动，只改启动方式和配置。对上游的改动是 2 个补丁，构建时打上。

| 改动 | 为什么 |
|---|---|
| `src/server.ts`（新的后端入口） | 拉起随包的 PostgreSQL 和 Redis，跑数据库迁移，再加载 Teable 自己的 NestJS 后端（Next.js 前端挂在 Nest 里，页面和 API 都从这里出）。在 Dopame 上拆成「前端转发」和「引擎」两个进程，原因见下一节。 启动 Teable 时带着的文件或链接先到后台服务窗口，由它转交给随后打开的 Teable 窗口。总管在 Teable 没开着时调用的动作也先由后台服务窗口接下，后端好了就作答（见「为 Dopame OS 做的适配」最后一行）。 |
| `src/backend/migrate.ts` | 用 `pg` 按 Prisma 的方式执行 meta 库和 data 库两套迁移，并写同样的 `_prisma_migrations` 记录，所以 `prisma migrate status` 照样能读。这样包里不用带 Prisma CLI 和 schema engine。 |
| `patches/teable/0001-scroll-area-without-display-table.patch` | acde 1.2.3 的排版引擎有个问题：`display: table` 里的子元素高度会算成 0。Radix ScrollArea 正好这样包内容，结果整页空白。补丁让它的内层改用 `display: block`，外观不变。 |
| `patches/teable/0002-dopame-menus-and-actions.patch` | 页面里多引一个脚本 `images/acde.js`，做三件事：给窗口加菜单「文件 › 新窗口（Ctrl+N）/ 关闭窗口」和「表格」（`acde:window` 的 `setMenus`、`acde:open` 的 `newWindow`）；登记总管可以调用的 13 个动作（`acde:actions` 的 `handle`，见下面「总管」一节）；实现原版没有的五项功能（打开文件建表、剪贴板建表、视图复制为 Markdown、表链接、从文件新建表，见「新功能」一节；文件和链接由 `acde:window` 的 `request` 事件送来，文件列表用 `acde:fs` 的 `roots`、`list`、`readBytes`）。在浏览器里打开时这个脚本什么也不做。 |
| `acde.config.jsonc` | `entry: "/"`：窗口直接打开后端页面。`multiple: true` 加 `capabilities.open: ["teable"]`：允许开多个窗口（核心功能 4，以及下面说的「后台服务窗口 + Teable 窗口」）。`size`：窗口默认 960×600，比系统默认的 800×600 大一点，1280×800 的屏幕也放得下。`actions`：声明总管可以调用的 13 个动作。`backend.lifetime: "app"`：所有窗口共用一个后端。 `mimeTypes`（CSV、TSV、Excel）和 `schemes: ["teable"]`：告诉系统 Teable 能打开这几种文件和 `teable://` 链接（「新功能」1 和 4）。`capabilities.fs.roots: ["documents", "downloads", "desktop"]`：允许 Teable 列出并读取「文档」「下载」「桌面」三个文件夹（「新功能」5；只读不写）。 |
| 环境配置（都在 `server.ts` 里） | `PUBLIC_ORIGIN=http://acde.local`（窗口的地址）；附件用本地存储；`NEXTJS_DIR` 和多语言文件路径指向包里的位置；`SECRET_KEY` 在第一次启动时随机生成，存在数据目录里。 |
| `scripts/build-teable.sh` | 按 Teable 官方镜像（`upstream/dockers/teable/Dockerfile`）的步骤构建：安装依赖、构建、删源码、只装生产依赖、生成 Prisma client。不构建插件服务，因为插件不在验收范围内。最后删掉所有 `tsconfig*.json`：Bun 会套用其中的 `paths`，把 `@teable/*` 指回不存在的 TS 源码。在干净的 Dopame OS 上也能直接跑：缺 Node 24 和 pnpm 时自己下载到 `.dev/`；打补丁时不让 git 把构建目录当成本仓库的子目录（否则 `git apply` 会不报错地跳过全部补丁，12-06 在虚拟机里从源码打包时查到的），并且每个补丁打完都回查一遍，没打上就停。 |
| `install.sh` | 一条命令下载、校验、安装；检测到 packages 目录是新建的就提示注销重登。 |

## 为 Dopame OS 做的适配

在 Dopame OS 2026-12-03 两个镜像的虚拟机里实测（qcow2 镜像是 acdes 0.1.0.r461，ISO 装出来的是 acdes 0.2.1；下表各行在 r461 上测得，内存那一行两个版本都测过），系统有下面这些行为，Teable 这样的「大后端」直接跑会出问题。都是在应用这边绕开的，没有改系统：

**2026-12-05 的镜像上有两行变了**（12-07 实测）：`ACDE_APP_DATA` 在磁盘上了，数据就放在它里面（第 1 行）；沙箱内存上限从 1 GiB 放宽到 4 GiB（内存的三行）。这几行的适配代码都保留着：数据放哪是启动时现查的，省内存的做法在 4 GiB 下没有坏处，所以同一个包两个镜像都能用。被取消的鼠标按下仍会移动焦点那一行，在 12-05 的镜像上重测过，行为没变，绕过仍然需要。其余各行没有在 12-05 的镜像上逐条重测，整套测试在上面全过。

| 系统行为 | 不处理会怎样 | 怎么处理的 |
|---|---|---|
| 应用沙箱里的 `ACDE_APP_DATA`（`~/.local/share/acde/apps/teable`）是内存盘，不在磁盘上 | 关掉应用，账号和表全没了，还占内存 | 数据放在 `~/.local/share/acde/storage/app-teable/backend-data`，这个目录在磁盘上。启动时检查数据目录是不是内存盘，是就换地方并写日志 |
| 窗口每次整页加载（打开、刷新、登录后跳转），系统都会重启后端，清单里的 `lifetime: "app"` 不起作用 | Teable 每次要重新启动 7 秒以上，窗口 10 秒等不到就显示「Failed to fetch」且不重试 | 后端拆成两个进程：系统管理的「前端」只做字节转发，启动不到 1 秒；Teable、PostgreSQL、Redis 在「引擎」进程里，自成进程组，活过前端的重启。引擎没好时，整页加载先拿到一个「正在启动」页，3 秒后自动刷新 |
| 每次启动后端都会清空 `ACDE_APP_SOCKETS` 目录 | 引擎的 PostgreSQL、Redis socket 被删，连不上库 | 这些 socket 放在沙箱自己的 `/tmp/teable-<哈希>/` |
| 「新窗口」打开的窗口有自己的沙箱：自己的 `/tmp`、网络和进程号，也有自己的前端 | 第二个窗口的前端看不到第一个引擎，又起一个引擎，两个 PostgreSQL 开同一个数据目录（实测出现过，PostgreSQL 发现锁文件不对后两边都停了） | 引擎的存活标记 `engine.sock` 和 HTTP 入口 `http.sock` 放在数据目录的 `run/` 下（磁盘目录，各沙箱共享）。每个窗口的前端都连这一个引擎；引擎只有拿到 `engine.sock` 才会启动 |
| 关应用时整个沙箱被 SIGKILL，PostgreSQL 的 `postmaster.pid` 留下；新沙箱的进程号从 1 重新数，旧号常被别的进程占着 | PostgreSQL 以为库还开着，拒绝启动 | 启动前按 `/proc` 里的命令行判断锁文件是不是陈旧的，陈旧就删；如果真有上一轮留下的 PostgreSQL / Redis，先正常停掉 |
| 每个窗口的沙箱内存上限 1 GiB（超过 0.9 GiB 开始被限速），窗口和它启动的所有进程共用，清单里没有字段能调高 | Teable 的引擎常驻 600–700 MB，一个显示 Teable 的窗口 130–280 MB，放在同一个沙箱里会顶到上限：实测开第二个窗口做实时同步时，页面十几秒才响应，r461 上两次被系统直接结束 | **拆成两个沙箱**：最先打开的窗口只托管引擎，不显示 Teable。它显示「正在启动」，引擎好了就用 `acde:open` 开一个新窗口显示 Teable（新窗口有自己的沙箱和 1 GiB），然后把自己最小化，改名「Teable 后台服务」。引擎在所有 Teable 窗口关掉 30 秒后自己正常停下（PostgreSQL 做完检查点），后台服务窗口随即自己关闭。开不出第二个窗口的环境（`acdev dev`、浏览器、设了 `TEABLE_WINDOWS=one`）退回单窗口方式。全新安装后实测：走完两遍核心功能加两遍双窗口同步，托管引擎的沙箱 721→731 MB（峰值 743 MB），连走六遍 690→735 MB，都没有被限速；一个显示 Teable 的窗口沙箱 170–350 MB |
| 首次启动时 Bun 会把找不到的可选依赖（Next.js 的 SWC、sharp 等，约 250 MB）自动下载进 `~/.bun`，而 `~/.bun` 在内存盘里，计入上面的 1 GiB | 应用第一次启动就被系统结束 | 引擎用 `bun --smol --no-install` 启动（不自动下载）；Bun 的转译缓存（约 90 MB）放到数据目录；PostgreSQL `shared_buffers=32MB`；两个 Prisma 客户端的连接池各限 5 个 |
| （同一个 1 GiB）Bun 的即时编译器（JIT）会不断把热代码编译成机器码，这部分内存不在 JS 堆里，也不归还 | 引擎每走一遍核心功能多占约 20 MB：本机连走八遍 606→767 MB，虚拟机里第六遍开始被限速 | 引擎用 `BUN_JSC_useJIT=false` 启动，只用解释器。连走八遍 554→584 MB，总耗时不变（86 秒对 84 秒，时间主要花在数据库上）；代价是冷启动从约 9 秒变成 11–13 秒 |
| Teable 的空间页（项目列表）按宽屏设计：左侧栏 288 px 加内容区最小 760 px，一共要 1048 px，放不下的部分直接裁掉、不出滚动条；而系统在整页加载（注册或登录后的跳转、刷新）时会把窗口变回 800×600 | 注册完进到空间页，右上角的「Create a project」按钮和列表靠右的列被裁掉一半 | `images/acde.js` 做两件事：① 窗口宽度不到 1048 px 时，允许内容区收窄，并把项目列表右边的协作者栏收起来（协作者在 Settings › Collaborators 里照样能看），把宽度让给项目列表；② 整页加载后把窗口恢复成上次拉成的大小，没拉过就恢复成清单里的 960×600。实测 800×600 和 960×600 两种宽度下空间页都没有被裁掉的内容；表格、看板、回收站、空间设置、管理后台这几页在 800 宽下本来就不裁（表格类内容自己带横向滚动） |
| 安装包目录在沙箱里是只读的，而 Next.js 要把缩放过的图片存到自己目录下的 `.next/cache` | 全新安装后第一次打开空间页，后端日志里出现两条没处理的异常（`EROFS: read-only file system, mkdir …/.next/cache`）；页面照常显示，进程也没退出 | `src/server.ts`：数据目录里的 `apps/` 原来是指向安装包的一个链接，现在是一个真目录，里面逐项链接到安装包，只有 `apps/nextjs-app/.next/cache` 是数据目录里的真目录，图片缓存写在这里。每次启动按安装包重新对一遍链接，更新安装包后照样生效 |
| 关应用时沙箱被 SIGKILL（见上），下次启动 PostgreSQL 要先做几秒的恢复 | 启动脚本原来每 0.2 秒试连一次，恢复期间每次都被拒绝，PostgreSQL 各记一条 `FATAL: the database system is not yet accepting connections`（实测一次重开 13 条）。不影响使用，但日志里像是出了错 | `src/server.ts` 先读 PostgreSQL 自己写的状态（`postmaster.pid` 第 8 行，`pg_ctl` 也是读它），到 `ready` 才连 |
| 窗口默认 600 高（屏幕 1280×800 时最多也就 700 出头），而 Teable 的菜单不限高：表名旁的「…」菜单有 11 项、390 px 高，按钮上方和下方都放不下时，放不下的部分直接伸到窗口外 | 侧栏里第 4 张及以后的表，菜单最上面的「Rename」「Duplicate」在窗口顶端以外，看不到也点不到（实测窗口 620 高、第 4 张表：菜单顶端在窗口上沿以上 59 px） | `images/acde.js` 加一条样式：这类菜单最高只到按钮上方（或下方）实际有的空间（Radix 自己算好的 `--radix-popper-available-height`），放不下的项在菜单里滚动。窗口够高时没有变化。实测加上以后同一个菜单顶端贴着窗口上沿，「Rename」是第一项 |
| 页面取消了一次鼠标按下（对 `pointerdown` 调 `preventDefault`）时，浏览器不会移动焦点；acde 1.1.1 的引擎照样把焦点给了被按下的元素 | Teable 的下拉菜单和选择框（Radix 组件）都是「按下时打开并取消这次按下，把焦点放进刚打开的列表，焦点离开列表就关」。在 Dopame OS 上用真实的鼠标点，菜单打开约 20 毫秒后自己关掉：左下角用户菜单里点不到「Sign out」，表名旁的「…」菜单、字段类型下拉也一样。用键盘（Enter、方向键）打开不受影响 | `images/acde.js`：记下被取消的那次按下落在哪个元素上，随后 0.5 秒内焦点要是移到这个元素，就在页面的代码听到之前拦下这次焦点事件，并把焦点放回原处。只拦这一种情况，正常的点击、Tab 切换都不经过它。实测修后用户菜单、表菜单、字段类型、筛选和排序里的下拉都能用鼠标点开并选中（见「核心功能怎么验」里的界面走查） |
| 会话登录时 `~/.local/share/acde/packages` 不存在的话，之后装进去的应用不会被发现 | 第一次装应用的人在启动器里找不到它 | `install.sh` 检测到这种情况就提示注销重登 |
| 总管调用应用的动作时应用没开着，系统会把应用启动起来，但只等 10 秒让它登记处理函数 | Teable 从启动到页面加载完要 12–20 秒，页面登记得太晚：总管的第一次调用返回 `no_handler: teable registered no handler … within 10s`（12-07 实测），要靠总管自己重试 | 最先出现的后台服务窗口一两秒内就在，由它先登记全部 13 个动作并把调用接下；后端好了，它加载页面用的同一份 `images/acde.js`（只取动作那部分，不动窗口和菜单）作答，再打开 Teable 窗口并让它显示动作的结果（新建的表、看板）。Teable 窗口出现后它把登记撤掉，之后的调用照旧由 Teable 窗口的页面作答；Teable 窗口都关了、后台服务还没退出的那半分钟里它再接手。等后端超过 2 分钟就返回 `starting`，说明稍后再试。实测见「总管」一节 |
| 应用刚装完的头一两秒，系统还没读到它在清单里声明的动作 | 这时调 Teable 的动作，0.15 秒就返回 `no_action: teable declares no action sign_up`（12-07 实测：装完 0 秒和 1.2 秒时各一次，2.4 秒时再调就正常） | 这时调用还没到应用，应用这边处理不了；过两三秒再调一次即可。正常使用碰不到，只有「装完马上让 Agent 操作」才会遇到 |
| 基于 NixOS 的镜像（12-07 晚公开的 `dopameos-20261205T104051Z-reexported`）上，应用沙箱里的 `/lib64` 是一个指向 `usr/lib64` 的链接，而 `usr/lib64` 不存在。系统的动态加载器（启动预编译程序时先要找到的 `ld-linux-x86-64.so.2`）在 `/run/current-system/sw/share/nix-ld/lib/ld.so` | 随包的 PostgreSQL 和 Redis 是预编译程序，写死了去 `/lib64/ld-linux-x86-64.so.2` 找加载器：第一步 `initdb` 就报 `ENOENT`（没有那个文件），Teable 一直停在「正在启动…」（`build-12` 实测） | `src/server.ts`：引擎启动前检查，`/lib64/ld-linux-x86-64.so.2` 不存在而系统的加载器在，就把沙箱里的 `/lib64` 换成一个目录，里面放一个指向系统加载器的链接，并写一行日志（`no loader at /lib64/ld-linux-x86-64.so.2 in this sandbox: linked it to the system's …`）。沙箱的根目录是应用自己的内存盘，这个改动只在这个沙箱里，关掉应用就没有了，不碰系统。别的镜像上加载器本来就在，这段不执行（12-05 的镜像上实测：日志里这一行出现 0 次，`/lib64` 没有被动过） |
| 同一个镜像上，C++ 运行库 `libstdc++.so.6` 不在默认的查找路径里，只在 `/run/current-system/sw/share/nix-ld/lib` | Teable 处理图片用的原生模块 sharp 加载失败（`ERR_DLOPEN_FAILED: libstdc++.so.6: cannot open shared object file`），后端起不来 | 只在上一行的情况成立时，给引擎进程的 `LD_LIBRARY_PATH` 加上这个目录；启动 PostgreSQL 和 Redis 时再把它去掉，它们只用包里自带的库 |
| 同一个镜像上，Prisma（Teable 访问数据库用的库）认不出系统的 OpenSSL 版本，按 1.1 去找它的查询引擎 | 包里只有 OpenSSL 3 的那一份，报 `Prisma Client could not locate the Query Engine for runtime "debian-openssl-1.1.x"`，后端起不来 | 只在上两行的情况成立时，用环境变量 `PRISMA_QUERY_ENGINE_LIBRARY` 直接指到包里 OpenSSL 3 的那份引擎文件（`@prisma/engines` 里的 `libquery_engine-debian-openssl-3.0.x.so.node`） |

另外：最小化的后台服务窗口不会被系统降速（实测最小化前后接口延迟中位数都是 28 毫秒）。隐藏窗口（`hide()`）在 acdes 0.2.1 上会在屏幕上留一个窗口轮廓，所以用最小化。

## 服务

都随包带上，由引擎作为子进程拉起，只通过 socket 文件通信，不占 TCP 端口：

| 服务 | 版本 | 通信方式 | 数据 |
|---|---|---|---|
| PostgreSQL（带 pg_trgm） | 15.20，用 [theseus-rs/postgresql-binaries](https://github.com/theseus-rs/postgresql-binaries) 的构建，自带 OpenSSL、ICU 等库 | `/tmp/teable-<哈希>/.s.PGSQL.5432`，`listen_addresses=''` | `backend-data/postgres` |
| Redis | 7.2.17，从源码编译（不带 TLS，只依赖 libc） | `/tmp/teable-<哈希>/redis.sock`，`port 0`，AOF 每次写入都落盘 | `backend-data/redis` |

`backend-data` 指数据目录：2026-12-05 的镜像上是 `~/.local/share/acde/apps/teable`，2026-12-03 的镜像上是 `~/.local/share/acde/storage/app-teable/backend-data`（原因见「为 Dopame OS 做的适配」第 1 行）。附件在其中的 `uploads/`，日志在 `teable.log`（超过 20 MB 时下次启动清空）。

原生模块都是 N-API，Bun 能加载，包里带的是 Linux 版：sharp、bcrypt 6、Prisma 引擎（debian-openssl-3.0.x）、css-inline、@napi-rs/canvas、msgpackr-extract。

## 核心功能怎么验

先注册一个账号（第 1 条），后面几条都在这个账号下做。

1. **注册并登录**：打开 Teable，在注册页填邮箱和密码，点注册 → 直接进入「All spaces」页面。关掉窗口再打开，仍是登录状态。
2. **建表、字段、筛选排序**：新建空间、数据库，在默认表里加字段 Qty（数字）、Status（单选：Todo / Done）、Due（日期），录 3 条记录。点 Filter 加「Status is Done」，点 Sort 加「Qty 降序」→ 只剩 Status 为 Done 的记录，按 Qty 从大到小排。
3. **公式、关联、汇总**：加公式字段 Total = `{Qty} * {Price}`；新建表 Customers，在原表加关联字段指向它，并给几条记录选上同一个客户；在 Customers 表加汇总字段 sum(Total) → 汇总等于这几条记录的 Total 之和。改其中一条的 Qty，公式和汇总随即更新。
4. **两个窗口实时同步**：菜单栏「文件 › 新窗口」（Ctrl+N）开第二个窗口，两个窗口打开同一张表。在一个窗口改单元格、移动看板卡片、加记录，另一个窗口不用刷新就能看到。
5. **导入 CSV、看板视图**：在数据库侧栏点「Create」→「CSV file」→ 点上传区域，在系统的文件选择框里选一个 CSV 文件（基于 NixOS 的那个镜像上选择框不出现：改点菜单「表格 › 从文件新建表…」，在 Teable 自己的文件列表里点这个 CSV 文件，同样得到新表，见「新功能」5 和「已知问题」第一条） → 核对列名和类型后点「Import」（第一次会弹一个提示，点「Confirm and continue」）→ 生成新表，行数和列名与文件一致。导入的文字列是文本类型（预览里的类型下拉虽然列出「Single select」，选了也按文本导入，这是 Teable 原版的行为）：在列头上点右键 →「Edit field」→ 类型改成「Single select」→「Save」→「Confirm」，原有的值自动变成选项。然后在这张表上新建 Kanban 视图，按这个单选字段分列。

**自动验证**（脚本在 `e2e/` 和 `scripts/`）：

- `e2e/core-api.ts`：通过 HTTP API 走一遍第 1、2、3、5 条，共 8 项检查。加 `ACDEV_SESSION=vm` 时请求从 `acdev vm` 里 Teable 窗口的页面发出（自动跳过「Teable 后台服务」窗口）。
- `e2e/realtime-window.ts`：对应第 4 条。开第二个窗口（和菜单「新窗口」同一个调用），两个窗口登录同一账号、打开同一个看板；窗口 1 改卡片名、换列、加记录，检查窗口 2 不刷新就跟着变。对 `acdev vm` 里装好的应用运行：`ACDEV_SESSION=vm bun e2e/realtime-window.ts`。
- `e2e/ui-walk.ts`：用真实的鼠标和键盘把五条从头到尾做一遍（注册、退出、登录；建空间、数据库、两张表；在网格里打字、用表单加记录；筛选、排序；公式、关联、汇总，改源数据；经系统的文件选择框导入 CSV，把文字列转成单选，建看板；Ctrl+N 开第二个窗口，在里面改卡片、加记录，看第一个窗口跟着变），第一遍 25 步，第二遍 24 步。要点的东西按界面上看得见的文字找，点和敲都是系统级的输入（虚拟机里经 QEMU 送进客户机的鼠标键盘，和人操作走同一条路）；每一步做完后的结果从页面的接口读回来核对（网格是画在画布上的，读不到单元格文字）。每一步记两个时间：整步用时，和最后一次输入到结果出现的时间；后者超过 10 秒、或者页面上出现报错提示，这一步就算不过。第二遍加 `UI_WALK_EMAIL=<第一遍的邮箱>`，用第一遍的账号和数据接着做（先核对第一遍的表和数都还在，新表名字后面带 2）。只有一处不是鼠标键盘做的：开头把窗口调成 1240×620（经 `acde:window`），因为应用的窗口没有可以拖的边。导入用的文件是 `e2e/people.csv`，要先放到被测机器上（默认 `/home/tester/Documents/people.csv`，或用 `UI_WALK_CSV` 指定）。导入这一步有三种走法，用 `UI_WALK_IMPORT` 选：不设是原版的路（系统的文件选择框）；`list` 是按 Ctrl+Shift+F 打开 Teable 自己的文件列表，用鼠标点「文档」再点这个文件（「新功能」5；系统的选择框不出现的镜像上用这个）；`open` 是把文件交给 Teable 打开（等于 `acdev open teable <文件>`，「新功能」1）。运行方式见脚本开头。
- `e2e/persist.ts`：写入 200 行和一个附件，之后检查数据和附件都还在。
- `e2e/new-features.ts`：「新功能」一节的五项，见那一节。
- `scripts/test-package.sh`：按 Dopame OS 的方式启动打好的包（全新环境变量、数据目录作工作目录、acdev 的 listen 预加载、Bun；没有桌面，所以设 `TEABLE_WINDOWS=one` 走单窗口方式），依次：跑 `core-api`；写数据；像页面加载那样重启后端（引擎要留着，新后端 5 秒内要能应答）并核对数据；像关应用那样 SIGKILL 所有进程，再启动并核对数据。CI 每次推送都跑，Mac 上用 `scripts/test-package-in-docker.sh`。

**12-04 实测记录**（`acdev vm`，ISO 装出来的 Dopame OS 2026-12-03、acdes 0.2.1；装的是 main 的 CI 发布包 `build-3`，提交 `67c5957`）：

- 全新安装：删掉应用和数据，在虚拟机里以桌面用户运行 `install.sh`，从 GitHub Release 下载并安装，55 秒装完；注销再登录。装进去的 `package.json`、后端和页面脚本与发布包校验一致。
- 安装时遇到过一次断线：第一次下载到 32 % 时连接中断，当时的脚本直接失败。`install.sh` 因此加了断线续传（最多接着下 20 次；服务器明确报错时立即停）。续传逻辑在本机用会掐断连接的测试服务器验证过（断三次后文件与原文件一致）；上面 55 秒那次下载没有再断，所以真实下载里还没触发过续传。
- 第一次启动：用真实的鼠标点击从启动器打开，1.4 秒出现启动小窗口，17.9 秒到注册页，窗口 960×600；在表单里填邮箱密码点注册，1.4 秒进入「All spaces」，账号是管理员，窗口仍是 960×600，没有被裁掉的内容。
- 核心功能连走两遍：`core-api` 8 项两遍全过（最慢的请求 327 毫秒），`realtime-window` 5 项两遍全过（另一个窗口 492–548 毫秒后看到改动），期间没有崩溃、白屏、报错弹窗，也没有出现系统的「没有响应」提示。后端所在的沙箱 701–730 MB（峰值 742 MB），界面窗口的沙箱 167–363 MB，上限都是 1 GiB，都没有被限速，没有进程因内存被系统结束。
- 退出再打开：关掉 Teable 窗口 25 秒后进程全部退出；重开 11.2–12.9 秒，仍是登录状态，表和记录都在。关窗口后半分钟内点程序坞里的「Teable 后台服务」，2.4 秒出现 Teable 窗口。手动关掉后台服务窗口，还开着的 Teable 窗口 7.5 秒后恢复。
- 总管动作：13 个动作按「总管」一节的测试数据走了一遍，结果都符合预期（公式 7.5 / 4 / 7，汇总 14.5 → 32，第二个窗口 2 秒内看到新记录，5 种错误输入都返回对应的错误码，400 行的结果被截到 100 行）。
- 界面导入（这一项是推送前在本地构建的同一份代码上验的，发布包上没有重做）：用真实的鼠标点击走了一遍「Create › CSV file」，系统的文件选择框能弹出，选中 4 行的 CSV 后导入出 4 行，网格视图显示正常。
- 没有验的：真机（只在虚拟机里测过）；用鼠标键盘把五项功能逐项手点一遍（上面主要是脚本通过窗口里的页面发请求；界面上实际点过的只有启动器、注册表单、导入 CSV 和看板显示）；长时间使用（最长连走过六遍）。

**12-06 实测记录：从源码打的包，用真实的鼠标键盘走查两遍**（`acdev vm`，ISO 装出来的 Dopame OS 2026-12-03、acdes 0.2.1，8 核 16 G，屏幕 1280×800；代码是这次提交的内容）。这一轮照「优秀」的验法做：干净的系统上，装按最终版重新打出的包，核心功能连做两遍，第二遍用第一遍的数据。

- 打包：在虚拟机里删掉旧目录全新克隆，按「从源码打包」的命令逐条执行，全部退出码 0，158 秒（克隆 17 秒，`scripts/build-teable.sh` 约 130 秒，`acdev build` 8 秒）。装进去的页面脚本（`images/acde.js`）与补丁里的那份 SHA-256 相同。
- 安装：先把虚拟机里原有的 Teable 和它的全部数据删掉（应用目录、数据目录、缓存），再 `sh install.sh .acde`，1 秒装完。在启动器里点开，20.1 秒到注册页（这次连做了三轮全新安装，19.4 / 19.7 / 20.1 秒）。
- 第一遍 `e2e/ui-walk.ts`（新注册的账号）：25 步全过，共 225 秒。每一步从最后一次点击或按键到结果出现，中位数 0.49 秒，最慢 1.1 秒（改源数据后公式和汇总跟着变）。
- 第二遍（同一个账号，接着第一遍的数据）：先核对第一遍的三张表都在、数没变（Apple 的 Number 10、Total 20，Ada 的 Spent 34，people 5 行），再把全部步骤重做一遍，新表叫 Customers 2、Orders 2。24 步全过，共 221 秒；最慢的是开头那步核对（2.8 秒，读三张表），其余最慢 1.1 秒。第二个窗口里改卡片名、加记录，第一个窗口约 0.6 秒后显示（0.56 和 0.61 秒），没有重新加载。
- 两遍期间：没有崩溃、白屏、报错提示，没有一次等待超过 10 秒（脚本对每一次等待都计时，超了就判不过）；后端日志 2369 行，没有 error 级别的记录，没有 `unhandled`、`uncaught`、`EROFS`、`FATAL`，只有「已知问题」里写的那行 `pg_input_is_valid`（每次启动一行）和 4 条 warn。
- 内存：后端所在的沙箱 879–913 MB，峰值 922 MB，碰到了 921 MB 的限速线：内核做了 716 次回收，回收的是文件缓存，进程因此累计等待 6.7 毫秒，进程自己占用 639 MB，没有进程被结束，各步用时没有变长。界面窗口的沙箱 321–403 MB（峰值 410 MB）。余量和 12-05 记的一样小。
- 同一个包上再跑原有的三套：`core-api` 全过（最慢的请求 283 毫秒），`realtime-window` 5 项全过（另一个窗口 501–574 毫秒后看到改动），`new-features` 13 项全过。
- 退出再打开：关掉所有窗口等进程退尽，从启动器打开，11.3 / 11.4 秒（两次）回到原来的页面，仍是登录状态；重开前后从接口读到的账号、空间数、每张表的行数逐项相同。
- 本机按 CI 的路径（`scripts/build-in-docker.sh` → `acdev build` → `scripts/test-package-in-docker.sh`）重建并测了一遍，通过（`core-api`、`persist`、后端重启、整个应用被结束后重开，数据都在）。
- 这一轮查出并修掉的问题：
  - 用真实鼠标点 Teable 的菜单和下拉，打开约 20 毫秒就自己关上（引擎对被取消的鼠标按下仍移动焦点）。以前的测试都是从页面发请求或调动作，没有碰到。见「为 Dopame OS 做的适配」。
  - 窗口不高时，侧栏里第 4 张表的菜单顶上两项在窗口外。同上，见适配表。
  - 在仓库目录里直接运行 `scripts/build-teable.sh` 时，两个补丁其实都没打上，也不报错（git 把构建目录当成了本仓库的子目录，跳过了补丁里的路径）。CI 和发布包走的是容器里的另一个目录，不受影响，所以一直没发现；但在 Dopame OS 上照着从源码打出来的包里，两个补丁的内容都没有（菜单、总管动作、四项新功能，以及绕开排版问题的那处修改）。已修，并加了「补丁没打上就停」的检查；修后包里的页面脚本与补丁里的逐字节相同。
  - 原来的 `scripts/build-teable.sh` 要求机器上有 npm，而 Dopame OS 自带的 Node 没有 npm，脚本一开始就失败。现在自己下载 Node 24 和 pnpm。
- **推送后重做了一遍**（12-07，提交 `d0d763e`；上面各条是推送前在虚拟机里克隆后盖上这次改的文件验的）：
  - 从 GitHub 直接克隆（克隆后没有任何改动的文件），同样六条命令，148 秒打好包，两个补丁都打上了；删干净后安装，从启动器打开 18.8 秒到注册页；走查第一遍 25 步、第二遍 24 步全过（最后一次输入到结果出现：中位数 0.54 / 0.57 秒，最慢 1.2 / 2.9 秒）；`core-api`、`realtime-window`、`new-features` 全过；退出再打开 14.2 秒，重开前后账号和各表行数相同；后端日志没有 error 级别的记录，warn 比平时多一条 `computed:activity:reconciled_table`（Teable 对一张表的计算字段做了一次核对，出现一次）。
  - CI 在这个提交上通过，发布 `build-10`。删掉应用和数据后，按「怎么装」的那一条命令安装，57 秒装完，装进去的页面脚本与源码打的那份 SHA-256 相同；注销再登录，从启动器打开 17.7 秒到注册页；走查第一遍 25 步、第二遍 24 步全过（中位数 0.52 / 0.60 秒，最慢 1.4 / 2.9 秒）。后端沙箱 888 MB（峰值 894 MB），这一轮没有碰到限速线。
  - 这一轮的日志里多见到一行：`[postgres] ERROR: canceling statement due to user request`（发布包的第一遍里出现一次，源码包的几轮里没有）。被取消的是 Teable 读记录前查「排序列在不在」的一条查询（`upstream/packages/v2/adapter-table-repository-postgres` 的 `getOrderColumnExists`），取消是 Teable 这一侧发起的；前后的请求都正常返回，Teable 自己的日志里没有对应的 warn 或 error，那一步走查也通过了。具体是哪次页面请求被中断引起的没有查到底。
- 没有验的：真机（仍然只在虚拟机里测过）；长时间使用（这一轮连续操作约 10 分钟）；把窗口留在默认的 960×600 走查（脚本把窗口调成了 1240×620，为的是网格的六列都在窗口里）。

**12-07 在最新的公开镜像上复测**（`dopameos-20261205T020004Z`，`acdev vm fetch` 在 12-07 取到的最新版；acdes 0.2.1_ces.7、引擎 `acde/1.1.1-ces.2`；全新装的虚拟机，从没装过 Teable，8 核 16 G）。上面各条都是在 2026-12-03 的镜像上测的。这一条先是同一个发布包 `build-10` 换到新系统上的结果，再是在新系统上从源码打包的结果：

- 安装：按「怎么装」的那一条命令，68 秒装完。这台机器上是第一个这样装的应用，安装脚本提示注销再登录；照做后启动器里有 Teable，点开 18.4 秒到注册页。
- 走查：`e2e/ui-walk.ts` 第一遍 25 步、第二遍 24 步全过（最后一次输入到结果出现：中位数 0.56 / 0.58 秒，最慢 1.1 / 2.8 秒），没有一次等待超过 10 秒。`core-api`、`realtime-window`、`new-features` 全过。退出再打开 12.6 秒，重开前后账号和各表行数相同。
- 后端日志 4010 行（两次启动）：没有 error 级别的记录，没有 `unhandled`、`uncaught`、`EROFS`、`FATAL`，只有 `pg_input_is_valid` 那一行（每次启动一行）和 8 条 warn（4 种，都是没配邮件、没配缓存一类）。
- 和 12-03 的系统不一样的地方：
  - 应用沙箱的内存上限是 4 GiB（12-03 是 1 GiB）。这一轮后端沙箱峰值 928 MB，没有被限速。「为 Dopame OS 做的适配」里围绕 1 GiB 做的那些事在这个系统上不再是必需的，也没有坏处。
  - 数据和日志在 `~/.local/share/acde/apps/teable/`（`ACDE_APP_DATA`，这个系统上它在磁盘上），不在 `storage/app-teable/backend-data`。`src/server.ts` 本来就是先看 `ACDE_APP_DATA` 在不在磁盘上再决定放哪，所以不用改。
  - 被取消的 `pointerdown` 仍然会移动焦点（用只有两个按钮的最小应用验的），所以菜单的那处绕过仍然需要。
- **从源码打包**（同一台虚拟机，接着上面做）：从 GitHub 全新克隆（提交 `d0d763e`，克隆后没有改动的文件），照「从源码打包」的六条命令逐条执行，全部退出码 0，170 秒打好包；包里的页面脚本（`images/acde.js`）和发布包 `build-10` 里的 SHA-256 相同。
  - 安装：先删掉上面装的 Teable 和它的全部数据（应用目录、数据目录、缓存），再 `sh install.sh .acde`，1 秒装完；从启动器点开，20.5 秒到注册页。
  - 走查：第一遍 25 步、第二遍 24 步全过（最后一次输入到结果出现：中位数 0.58 / 0.57 秒，最慢 1.4 / 2.9 秒），第二遍开头核对第一遍的表和数都在。`core-api`、`realtime-window`（另一个窗口 523–553 毫秒后看到改动）、`new-features` 全过。退出再打开 12.3 秒，重开前后账号和各表行数相同。
  - 后端日志 3998 行（两次启动）：没有 error 级别的记录，没有 `unhandled`、`uncaught`、`EROFS`、`FATAL`；`pg_input_is_valid` 每次启动一行；9 条 warn（上面那 4 种各 2 条，加一条 `computed:activity:reconciled_table`）。系统日志里没有 Teable 崩溃或因内存被结束的记录。
  - 内存：两遍走查后后端沙箱 1139 / 1172 MB，界面窗口的沙箱 281 / 380 MB，上限 4 GiB，没有被限速。后端这个数比 12-03 镜像上高（那边被 1 GiB 压在 0.9 GiB 上下，多出来的文件缓存会被回收）；这一轮没有记进程自己占用和文件缓存各是多少，重开后刚启动时是 704 MB，其中进程自己占用 671 MB。
- 没有验的：真机；从 12-03 的系统升级到这个系统后旧数据还在不在（代码里是「已经有数据库的目录优先」，没有实测）；长时间使用（每轮连续操作约 10 分钟）。

**12-07 在基于 NixOS 的镜像上**（`dopameos-20261205T104051Z-reexported`，12-07 晚 `acdev vm fetch` 取到的镜像，下载后 SHA-256 与下载站一致；acdes 0.2.1-ces.9、引擎 `acde/1.1.1-ces.3`；全新的虚拟机）：

- 怎么起的虚拟机：公开发布的 acdev 1.2.3 起不了这个镜像（`acdev vm start` 报 `failed to open file '/usr/local/bin/acdevd.new' … No such file or directory`，随后 `the start did not finish`）。测试用的是和这个镜像配套的 acdev 1.2.3-ces.2。
- `build-12` 原样：按「怎么装」的命令装好，从启动器点开，132 秒后仍停在「Teable 正在启动…」。日志里先后是三个原因，改一个才露出下一个：`initdb` 报 `ENOENT`（沙箱里没有加载器）、sharp 找不到 `libstdc++.so.6`、Prisma 找不到查询引擎。处理办法见「为 Dopame OS 做的适配」表的最后三行。
- 改后装的是什么：`build-12` 的安装目录，只把 `backend/src/server.js` 换成本次提交打出来的那份（在 12-05 镜像的虚拟机里从源码打包后取出；页面脚本 `images/acde.js` 两边 SHA-256 相同）。不是一份完整的新发布包。
- 启动：清空数据后从启动器点开，17.0–18.5 秒到注册页（六次）。日志里有 `no loader at /lib64/ld-linux-x86-64.so.2 in this sandbox: linked it to the system's …` 一行，之后 `initdb`、157 个迁移、`Teable is ready`。
- 走查：`e2e/ui-walk.ts` 第一遍 25 步、第二遍 24 步全过（最后一次输入到结果出现：中位数 0.57 / 0.63 秒，最慢 2.7 / 2.9 秒），没有一次等待超过 10 秒。导入 CSV 那一步用的是 `UI_WALK_IMPORT=open`（把文件交给 Teable 打开，等于 `acdev open teable people.csv`），因为这个镜像上系统的文件选择框不出现：按原来的走法，前 18 步通过后停在这一步，点上传区域没有反应（见「已知问题」第一条）。其余各步和别的镜像上一样，是真实的鼠标和键盘。加了「新功能」5 之后又走了两遍，导入这一步改用 `UI_WALK_IMPORT=list`（真实的键盘按 Ctrl+Shift+F、真实的鼠标点「文档」和 `people.csv`）：25 + 24 步全过，这样整条走查在这个镜像上没有一步绕开鼠标键盘（数字见「新功能」一节的 12-07 记录）。
- `core-api`、`realtime-window`（另一个窗口 495–513 毫秒后看到改动）、`new-features` 全过。退出再打开 14.1 秒，重开前后账号和各表行数相同。
- 动作（用 `acdev action`，不是总管自己调）：Teable 没开着、没有数据时 `sign_up` 16.0 秒返回成功并打开窗口；没开着、有数据时 `create_table` 13.3 秒；窗口开着时 0.36–1.30 秒；没开着时两个调用同时发，10.6 / 10.4 秒都成功。「总管」一节的整套动作、5 种报错、400 行结果的截断都和别的镜像上一样。
- 后端日志 4721 行（三次启动）：没有 error 级别的记录，没有 `unhandled`、`uncaught`、`EROFS`、`FATAL`，只有 `pg_input_is_valid` 每次启动一行和那几种 warn。内存：两遍走查后后端沙箱峰值 896 MB、界面窗口的沙箱 388 MB，上限 4 GiB，没有被限速。
- 同一份源码在另外两个镜像上的回归：**12-05 的镜像**，源码打包后全新安装，启动器到注册页 19.8 秒，走查 25 + 24 步全过，`core-api`、`realtime-window`、`new-features` 全过，退出重开 12.7 秒数据相同，整套动作正常，没开着时的调用 15.7 / 11.6 秒；日志里没有 error 级别的记录，`no loader at` 出现 0 次，引擎的环境里没有新加的三个变量。**12-03 的镜像**，在虚拟机里打包安装，没开着时 `sign_up` 17.2 秒、`create_table` 12.3 秒，整套动作和三套测试全过，日志 4386 行没有 error 级别的记录，后端沙箱峰值 727 MB（上限 1 GiB）；这一轮没有在 12-03 的镜像上重跑界面走查。
- 没有验的：CI 打出的完整发布包装在这个镜像上（推送后补）；真机；这个镜像上由总管自己读界面、调动作；在「文件」应用里右键用 Teable 打开（验的是 `acdev open` 命令）；往附件列上传文件。

**12-05 复查后端日志**（同一台虚拟机，`build-5` 的安装包换上本次提交的 `src/server.ts`）：对照「跑得稳」里「后端日志里没处理的异常」一条，把 `build-5` 全新安装后留下的日志从头查了一遍，发现三类问题并修掉：

- 第一次打开空间页时有两条没处理的异常（Next.js 往只读的安装包目录里建图片缓存目录，`EROFS`）；每次启动有一条 error 级别的 `Failed to scan data database migrations: Data DB migrations directory not found`（Teable 按 `community/packages/db-data-prisma` 找迁移目录，数据目录里没有这个链接）；退出后再打开时有 13 条 PostgreSQL 的 `FATAL: not yet accepting connections`。处理办法见「为 Dopame OS 做的适配」表的最后两行，迁移目录是在数据目录里加了一个 `community` 链接。
- 修完以后：清空数据按全新安装走一遍（从启动器打开 17.3 秒到注册页 → 没有账号时用 Teable 打开 `people.csv` → 注册后 6 秒内导入 → `new-features` 13 项、`core-api`、`realtime-window` 5 项全过），再走第二遍 `core-api` 和 `realtime-window`（全过，另一个窗口 482–573 毫秒后看到改动），后端日志 2130 行里没有 error 级别的记录，也没有 `unhandled`、`uncaught`、`EROFS`、`FATAL` 字样；图片缓存写进了数据目录（2 个文件，24 KB）。
- 老数据目录升级：`build-5` 用过的数据目录直接换上新的启动脚本，11.5 秒打开，仍是登录状态，表和记录都在。
- 改设置后完全退出再打开：把主题改成深色（存在窗口页面的本地存储里）、把用户名改掉（存在数据库里），关掉所有 Teable 窗口等进程全部退出，再从启动器打开（13.8 秒）：主题仍是深色，用户名仍是改过的，窗口大小 960×600，数据库 1 个、表 1 张、记录 3 条都没变。这次重开和之后又一次重开（11.6 秒）的日志里没有 error 级别的记录，后一次也没有新的 `FATAL` 行。
- 内存：后端所在的沙箱 881 MB（限速线 921 MB），界面窗口的沙箱 383 MB，没有被限速，没有进程因内存被系统结束。
- 内存，重启虚拟机后再测（冷启动，安装包的文件都要重新读进缓存，和刚装好第一次用的情形一样）：全新数据走完上面「由总管自己调用」的五项（见「总管」一节），后端沙箱峰值 922 MB，碰到了 921 MB 的限速线，内核记了 916 次回收，回收掉的是文件缓存（约 337 MB），进程因此累计等待 6 毫秒（`memory.pressure` 的 total），进程自己占用的内存 627 MB，没有进程被结束，动作耗时没有变长。也就是说会碰线，但碰线时让出去的是缓存，目前没有造成能感觉到的卡顿；余量确实小，长时间使用后进程内存再涨 300 MB 就会真的被限速。
- 整包测试 `scripts/test-package-in-docker.sh` 在本机带着这次改动构建的包上通过（`core-api`、`persist`、后端重启后 1 秒应答、整个应用被结束后 13 秒重新应答且 200 行和附件都在）。
- **发布包 `build-8` 上**（提交 `4c68142`，以上各条是推送前把新的启动脚本放进已安装的 `build-5` 验的，这一条是推送后装 CI 发布包重验的）：删掉应用和数据，按「怎么装」的命令安装，101 秒装完，装进去的启动脚本与本机构建的校验一致；注销再登录，桌面出现约 10 秒后启动器里能看到 Teable。从启动器第一次打开 16.9 秒到注册页；没有账号时用 Teable 打开 `people.csv`，注册后 6 秒内导入；`new-features` 13 项、`core-api`、`realtime-window` 5 项全过；第二遍 `core-api` 和 `realtime-window` 全过（最慢的请求 374 毫秒，另一个窗口 152–601 毫秒后看到改动）；改主题和用户名后完全退出再打开（13.9 秒），两项设置、登录状态、表和记录都在。后端日志 3156 行（两次启动）没有 error 级别的记录，没有 `unhandled`、`uncaught`、`EROFS`、`FATAL` 字样，只有「已知问题」里写的那行 `pg_input_is_valid`（每次启动一行）。后端沙箱 873–902 MB，这一轮没有碰到限速线。
- 没有验的：界面语言的切换（只验了主题和用户名两项设置）；真机。

## 新功能

原版 Teable 是网页应用，没有下面这五项；它们都是 Dopame OS 版新加的，代码在 `images/acde.js`（补丁 0002）和 `acde.config.jsonc`。菜单栏多了一个「表格」菜单，放其中四项的命令。命令的结果显示在窗口底部的一行提示里，几秒后自己消失。

### 1. 用 Teable 打开 CSV / TSV / Excel 文件

- **用途**：原版要导入文件，得先进到数据库里，点「Create › CSV file」，再在文件选择框里找到文件、核对列、点导入。现在在系统的「文件」应用里直接用 Teable 打开一个表格文件，它就成为一张新表并显示出来；别的应用（或总管）把文件交给 Teable 打开也一样。支持 `.csv`、`.tsv`、`.xlsx`、`.xls`；第一行当列名，列类型由 Teable 的导入功能自动判断；Excel 的每张工作表各成一张表。
- **验证步骤**：
  1. 准备一个 CSV 文件，例如 `~/Documents/people.csv`，内容四行数据：`Name,Score,Team` / `Alice,90,Red` / `Bob,75,Blue` / `Carol,82,Red` / `Dan,60,Green`。
  2. 打开 Teable 并登录。打开「文件」应用，进到「文档」，右键 `people.csv` →「打开方式…」→ 选「Teable」。
  3. 预期：一个新的 Teable 窗口出现在最前面，底部先提示「正在导入 people.csv…」，几秒后提示「已导入 people.csv：表「people」4 行」，窗口显示新表 people（Name、Score、Team 三列，4 行，Score 是数字列）。原来那个 Teable 窗口不动。（Teable 窗口本来就在最前面时，比如用下面第 5 步的命令，就在这个窗口里导入，不另开窗口。）
  4. Teable 没开着时做第 2 步也可以：Teable 启动后直接导入。还没注册或登录时，底部提示「请先注册或登录 Teable，之后会接着导入 people.csv」，注册或登录完自动导入，只导入一次（文件会等半小时）。
  5. 有 `acdev` 的话也可以用命令：`acdev open teable /home/tester/Documents/people.csv --session vm`（文件是虚拟机里的路径）。
- 放进哪个数据库：窗口里正开着的那个；没开着时，只有一个数据库就放进它，一个都没有就新建「My space / My base」；有多个又没开着任何一个时，提示先打开要放进去的数据库。
- 文件超过 50 MB、或者不是上面四种类型时，提示原因，不导入。
- 为什么有时另开一个窗口：Dopame OS（acdes 0.2.1）不响应应用把自己的窗口提到前面的请求，文件要是导入到一个被挡住或最小化的 Teable 窗口里，你根本看不到。新开的窗口会出现在最前面，所以 Teable 窗口不在最前面时，文件（链接也一样）交给一个新窗口处理。

### 2. 从剪贴板新建表

- **用途**：把别处复制的表格内容直接变成一张表，不用先存成文件再导入。认三种内容：从电子表格里复制的单元格（制表符分隔）、CSV 文本、Markdown 表格。第一行当列名。
- **验证步骤**：
  1. 在任意应用里复制下面三行（比如在「文本编辑」里输入后全选复制）：`Item,Price` / `Tea,12.5` / `Coffee,30`。
  2. 在 Teable 里打开任意一张表，点菜单「表格 › 从剪贴板新建表」（Ctrl+Shift+V）。
  3. 预期：底部提示「已新建表「剪贴板 月-日 时:分」：2 行」，窗口显示新表，Item、Price 两列，Price 是数字列，两行是 Tea 12.5 和 Coffee 30。
  4. 剪贴板里不到两行时，提示「剪贴板里没有表格：先复制至少两行（第一行是列名）」，不建表。

### 3. 把当前视图复制为 Markdown 表格

- **用途**：把正在看的视图（按它的筛选、排序和显示的列）复制成 Markdown 表格，贴进文档、笔记，或者贴给总管当上下文。原版只能复制选中的单元格，贴出来是制表符文本。最多 1000 行；单元格里的 `|` 和换行会转义，数字列右对齐。
- **验证步骤**：
  1. 在 Teable 里打开功能 1 导入的 people 表，点菜单「表格 › 把当前视图复制为 Markdown」（Ctrl+Shift+C）。
  2. 预期：底部提示「已复制 4 行 × 3 列的 Markdown 表格」。
  3. 打开「文本编辑」粘贴，预期第一行是 `| Name | Score | Team |`，第二行是 `| --- | ---: | --- |`，后面四行各是一条记录（如 `| Alice | 90.00 | Red |`）。
  4. 和功能 2 连起来验：复制完直接点「表格 › 从剪贴板新建表」，得到一张内容相同的新表。

### 4. 表链接（`teable://`）

- **用途**：给一张表（连同视图）生成一个链接，贴在文档、笔记或聊天里；之后在 Dopame OS 上打开这个链接，系统把它交给 Teable，Teable 直接显示那张表，没开着就先启动。原版的链接是浏览器地址（`http://localhost:3000/...`），在 Dopame OS 上没有地址栏可贴，也不能从别的应用跳进来。
- **验证步骤**：
  1. 在 Teable 里打开一张表，点菜单「表格 › 复制这张表的链接」（Ctrl+Shift+L）。预期：底部提示已复制；粘贴出来形如 `teable://open/base/bse…/table/tbl…/viw…`。
  2. 在侧栏点到别的表（或回到空间页），点菜单「表格 › 打开剪贴板里的表链接」（Ctrl+Shift+O）。预期：窗口回到第 1 步那张表。
  3. 从别的应用打开（验证链接能跳进 Teable）：打开系统的「浏览器」应用，把第 1 步的链接粘贴到网址栏，回车。预期：一个 Teable 窗口出现在最前面，显示那张表。先把 Teable 的窗口都关掉、等半分钟再做这一步，Teable 会启动并显示那张表。有 `acdev` 的话也可以用命令发同一种请求：`acdev eval desktop "import('acde:open').then(m => m.open({ kind: 'open-link', url: '<第 1 步的链接>' }))" --session vm`。
  4. 把链接改成不是表的地址（如 `teable://open/../../admin`）再打开，预期提示「这不是 Teable 的表链接」，页面不动。
- 链接只在这台机器的这份数据里有效（表和视图的编号是本机数据库里的）。

### 5. 从文件新建表（Teable 自己的文件列表）

- **用途**：在 Teable 窗口里点两下，把「文档」「下载」「桌面」里的一个 CSV / TSV / Excel 文件变成一张新表，不经过系统的文件选择框。原版的导入要点「Create › CSV file」→ 上传区域 → 在系统的选择框里找文件 → 核对列 → 点 Import，五步，而且全靠系统的选择框；基于 NixOS 的那个镜像上选择框不出现（见「已知问题」第一条），原版的导入在那里根本用不了。这一项用系统给应用的文件接口（`acde:fs`）自己列文件夹，哪个镜像上都能用。
- **验证步骤**：
  1. 准备一个 CSV 文件放在「文档」里，例如功能 1 第 1 步的 `~/Documents/people.csv`。
  2. 打开 Teable 并登录，点菜单「表格 › 从文件新建表…」（Ctrl+Shift+F）。
  3. 预期：窗口中间出现一个列表，标题「从文件新建表」，上面一排是「桌面」「文档」「下载」三个按钮，当前是「文档」；列表里只有子文件夹和表格文件（`.csv`、`.tsv`、`.tab`、`.xlsx`、`.xls`），别的文件不显示；每个文件右边是大小和修改日期。
  4. 点 `people.csv`。预期：列表关掉，底部先提示「正在读取 people.csv…」，几秒后提示「已导入 people.csv：表「people」4 行」，窗口显示新表（Name、Score、Team 三列，4 行）。
  5. 再点一次菜单，点「取消」（或按 Esc、点列表外面的灰色区域）。预期：列表关掉，不建表。
  6. 点子文件夹进到下一层，路径行右边出现「上一级」按钮；下次打开列表时回到上次选文件的那个文件夹。文件夹里没有表格文件时显示「这里没有 CSV、TSV 或 Excel 文件。」
- 导入用的是功能 1 的同一段代码，所以放进哪个数据库、50 MB 的上限、Excel 每张工作表各成一张表、没登录时先提示登录，都和功能 1 一样。
- Teable 只读这三个文件夹（清单里声明的 `capabilities.fs.roots`），不往里写任何东西；别的位置的文件，用功能 1（在「文件」应用里用 Teable 打开）。

**自动验证**：`ACDEV_SESSION=vm TEABLE_TEST_CSV=/home/tester/Documents/people.csv bun e2e/new-features.ts`，对着 `acdev vm` 里开着的 Teable 窗口检查上面五项，共 16 项检查（Markdown 的内容和转义、Markdown 和制表符文本各建一张表并核对单元格、没有表格时的提示、链接的复制和由系统打开、非法链接被拒、打开文件导入一张表、窗口刷新后不重复导入；Teable 自己的文件列表只列表格文件、点一个文件得到一张带行的新表、取消不建表）。功能 5 这三项要求 `TEABLE_TEST_CSV` 指的文件直接放在「文档」里；列表里的点击在这个脚本里是在页面内触发的，用真实鼠标键盘点的是 `UI_WALK_IMPORT=list bun e2e/ui-walk.ts`。

**12-04 实测记录**（`acdev vm`，acdes 0.2.1，屏幕 1280×800）。分两轮：推送前，在本机按 CI 的步骤构建整包（`scripts/build-in-docker.sh` → `acdev build` → 打包）装进虚拟机验；推送后，按「怎么装」的命令装 CI 发布包 `build-5`（提交 `313781f`）再验一遍。下面没有特别说明的是第一轮的结果。

- **发布包 `build-5` 上**：全新安装 77 秒；从启动器第一次打开 17.2 秒到注册页；装进去的页面脚本与验证用的那份校验一致。在注册页（还没有账号）用 Teable 打开 `people.csv`，提示先注册，注册后 6 秒内自动导入。`e2e/new-features.ts` 13 项全过（开着一个窗口时跑了一遍，开着三个窗口时又跑了一遍）；`e2e/core-api.ts` 全过（最慢的请求 257 毫秒）；`e2e/realtime-window.ts` 5 项全过（另一个窗口 501–522 毫秒后看到改动）；「文件」窗口在最前面时用 Teable 打开 `.xls`，新的 Teable 窗口出现在最前面。
- **内存（`build-5`，连跑完上面这些之后）**：后端所在的沙箱 830–871 MB（峰值 879 MB），其中进程自己占用的 642 MB，其余主要是文件缓存（175 MB，内存紧张时系统会先回收它）；界面窗口的沙箱 277–414 MB。限速线 921 MB、上限 1 GiB，都没有被限速，没有进程因内存被系统结束。之后又完整跑了一遍 `new-features`（另有三遍只跑了开头），后端沙箱在 830–865 MB 之间，没有继续涨。
- 整包测试 `scripts/test-package-in-docker.sh` 在本机构建的包上通过（`core-api`、`persist`、后端重启后 1 秒应答、整个应用被结束后 13 秒重新应答且数据都在）；CI 在 `build-5` 上跑的 `scripts/test-package.sh` 也通过。
- 功能 1：
  - 在「文件」应用里右键 `people.csv` →「打开方式…」，列表里有 Teable，用真实的鼠标点击选它：一个新的 Teable 窗口出现在最前面，导入出一张 4 行的表；随后把所有 Teable 窗口各刷新一次，表仍只有一张。
  - Teable 窗口在最前面时用 `acdev open teable <文件>`：就在这个窗口里导入，不另开窗口。
  - 文件类型：CSV（4 行）、TSV（2 行，带逗号和引号的单元格原样保留）、两张工作表的 `.xlsx`（得到 Orders 3 行和 Stock 2 行两张表）、`.xls`（3 行）。
  - Teable 没开着（已登录过）时打开 `.xlsx`：13 秒后导入完成。
  - 没有账号时，两种情形都试了：Teable 已经开在注册页时打开文件；Teable 没开、为这个文件启动（14 秒到注册页）。两种都提示先注册，注册后 6 秒内自动导入，表只有一张，刷新后仍只有一张。
- 功能 2、3、4：菜单里的四个命令用真实的鼠标点击各走了一遍，再用键盘快捷键各走了一遍，结果都和上面的预期一致；剪贴板的三种内容（CSV 文本、制表符文本、Markdown 表格）各建过一张表。
- 功能 4 从别的应用打开：在系统「浏览器」的网址栏里输入表链接回车，一个新的 Teable 窗口出现在最前面并显示那张表。Teable 窗口全关、进程退出后由系统打开链接，14 秒后显示那张表。
- 没有验的：真机；总管把文件交给 Teable（虚拟机里对总管说任何话它都回「没能完成这次请求：总管这一轮出错了」，试不了）；超过 1000 行的视图和 50 MB 以上的文件只看了代码里的限制，没有实际造数据测。
- 这次确认的三个平台行为（acdes 0.2.1），代码里都按实测处理了：
  - 窗口每次整页加载（注册、登录、刷新）后，系统会把当初打开它的那个文件或链接再投递一次。不处理的话每刷新一次就多导入一张表，所以 `images/acde.js` 记下这个窗口已经处理过的请求，重复投递的不再处理。
  - 应用把自己的窗口提到前面的请求不生效（`requestActivate()`，另外试了 `requestAttention()`、`show()`、先最小化再恢复等六种做法都不行），只有新开的窗口会到最前面。所以不在最前面的 Teable 窗口收到文件或链接时，转给一个新窗口。
  - 登录是一次整页加载，而只有「为这个文件打开的窗口」才会被重新投递。所以没登录时把文件存进 IndexedDB，登录后的页面取出来导入（等半小时，过期就丢掉）。

**12-07 实测记录（功能 5）**（`acdev vm`，屏幕 1280×800）。在两个镜像上测，都还没有提交和推送，所以测的不是 CI 的发布包：`dopameos-20261205T020004Z`（acdes 0.2.1_ces.7）上是在虚拟机里用带这项改动的源码 `acdev build` 出的包，`sh install.sh` 装上；基于 NixOS 的 `dopameos-20261205T104051Z-reexported`（acdes 0.2.1-ces.9，镜像原样，系统的文件选择框不出现）上是已装的 `build-12` 换上这次构建出的清单、后端入口和页面脚本三个文件。两边都先删掉 Teable 的数据，从启动器打开（19.5 秒 / 17.2 秒到注册页）。

- **走查，导入一步用新列表**（`UI_WALK_IMPORT=list`，真实的键盘和鼠标）：基于 NixOS 的镜像上第一遍 25 步、第二遍 24 步全过，两遍的导入都走新列表，这一步整步约 6 秒（从点文件到新表出现 2.6 / 2.4 秒）；全部步骤「最后一次输入到结果出现」中位数 0.49 / 0.59 秒，最慢 2.6 / 2.7 秒。12-05 镜像上第一遍走新列表（25 步全过，导入整步 6.2 秒，点文件到新表出现 2.5 秒），第二遍走原版的路（系统的文件选择框，24 步全过，导入整步 15.1 秒），说明加了这项功能后原来的导入没有受影响。
- **菜单和快捷键**：真实键盘按 Ctrl+Shift+F，列表出现，三个按钮是「桌面」「文档」「下载」，「文档」里列出 `people.csv`（67 B）和日期；点到「下载」「桌面」显示「这里没有 CSV、TSV 或 Excel 文件。」；按 Esc 列表关掉，不建表。
- **`e2e/new-features.ts`** 16 项全过（两个镜像各一遍）。`e2e/core-api.ts`、`e2e/realtime-window.ts` 也都全过。
- **子文件夹**（两个镜像各一遍，点击在页面内触发）：「文档」里放了 `reports/2026/towns.csv` 和一个 `notes.txt`。列表显示文件夹 `reports` 和表格文件，不显示 `notes.txt`；点进 `reports` → `2026`，路径行显示「文档 / reports / 2026」和「上一级」按钮；点「上一级」回到 `reports`；再进去点 `towns.csv`，得到表 towns（2 行），底部提示「已导入 towns.csv：表「towns」2 行。」；再打开列表，直接停在「文档 / reports / 2026」。
- **别的文件类型**（12-05 镜像）：点 `cities.tsv` 得到表 cities（2 行）；点两张工作表的 `orders.xlsx` 得到 Orders（3 行）和 Stock 两张表，提示「另有 1 张表来自其他工作表」。
- 基于 NixOS 的镜像上测完退出 Teable 再从启动器打开：12.7 秒，账号、表和行数都没变。后端日志（4090 行）没有 error 级。内存：基于 NixOS 的镜像上重开后后端沙箱 704 MB、窗口沙箱 197 MB；12-05 镜像上连续跑完两遍走查和三套测试、没有重启，后端沙箱 1159 MB（峰值 1204 MB）、窗口沙箱 295 MB（峰值 438 MB），这两个镜像上沙箱的上限是 4 GiB，没有被限速，没有进程因内存被结束。
- 没有验的：CI 打出的完整发布包（推送后补）；12-03 的镜像；真机；50 MB 以上的文件只看了代码里的限制；文件夹里有几百个文件时列表的速度；U 盘和用户另外授权的文件夹（列表只列「桌面」「文档」「下载」三处）。


## 开发

- acdev 1.2.3（后端跑在 Bun 上），Bun 1.4 或更新。Mac 上用 Docker 构建 Linux 版。
- 拉代码时带上子模块：`git clone --recurse-submodules --shallow-submodules <仓库地址>`
- 构建后端要用的东西（不进 git）：`scripts/build-teable.sh` 生成本机平台的 `teable/<平台>/` 和 `vendor/<平台>/`（Linux 或 Apple 芯片 Mac）；`scripts/build-in-docker.sh` 在 Mac 上构建 Linux 版。然后 `acdev dev` 开发，`acdev build` 打包。完整的命令见「从源码打包」。
- 打包时 `teable/` 和 `vendor/` 下的平台目录都会进包。要出只含 Linux 的包，请在 Linux 上构建（CI 就是这么做的），或者先把 `darwin-arm64` 目录移开。
- 在数据目录里放一个名为 `debug-front` 的空文件，前端会把每个连接记进系统日志。

## 已知问题

- **基于 NixOS 的镜像（`dopameos-20261205T104051Z-reexported`）上，点「上传」不出文件选择框**（系统的问题，应用里绕不开）：网页点上传区域时，引擎要向系统的 `xdg-desktop-portal` 服务要一个选文件的窗口。这个镜像上该服务起不来：它的单元文件写着 `Requisite=graphical-session.target`，而这个目标在 Dopame 的会话里没有被激活，系统日志里一次开机有近 300 条 `Dependency failed for Portal service`。结果是「Create › CSV file」的对话框里点上传区域没有任何反应（12-07 实测；12-03、12-05 的镜像上选择框正常）。测试时手动把这个服务启动起来，选择框能弹出、也能选中文件，但选中的文件没有交到页面上，可见不只是服务没启动这一处；再往下没有查。在系统修好之前，这个镜像上把文件导进 Teable 有四条路：① 菜单「表格 › 从文件新建表…」（Ctrl+Shift+F），在 Teable 自己的文件列表里点「文档」「下载」「桌面」里的表格文件（「新功能」5，就是为这个情况加的；这个镜像上用真实的鼠标键盘验过）；② 命令 `acdev open teable <文件>`，或在「文件」应用里右键表格文件 →「打开方式…」→ Teable（见「新功能」1；这个镜像上验的是命令这一种）；③ 复制表格内容后点菜单「表格 › 从剪贴板新建表」（「新功能」2）；④ 总管或 Agent 调动作 `import_csv`。这两个问题已经报给平台：[libacde#36](https://github.com/0x00-Community/libacde/issues/36)（沙箱里的加载器，见「为 Dopame OS 做的适配」）和 [libacde#37](https://github.com/0x00-Community/libacde/issues/37)（文件选择框）。往附件列里上传文件用的是同一个选择框，同样受影响（没有单独测）。
- **程序坞里多一个「Teable 后台服务」**：2026-12-03 的 Dopame OS 给每个窗口的沙箱 1 GiB 内存，Teable 的后端和界面放不进同一个沙箱，所以后端由一个最小化的窗口托管（见「为 Dopame OS 做的适配」）。12-05 的镜像把上限放宽到了 4 GiB，但这个做法没有改：改回单窗口要重新验一遍，而且旧镜像上会放不下。它在所有 Teable 窗口关掉约半分钟后自己退出。手动关掉它，后端会停，还开着的 Teable 窗口要等约 10 秒（由那个窗口的沙箱重新启动后端）才恢复，期间操作会等待或报一次错；数据不丢。如果系统以后允许应用申请更多内存，或者让后端单独占一个沙箱，这个窗口就可以去掉。
- **看板超过两列要拉宽窗口**：窗口默认 960×600（清单里的 `size`；从启动器打开时生效，用开发命令 `acdev open` 打开时是系统默认的 800×600）。Teable 只画窗口里看得见的列，窗口不够宽时靠右的列只显示卡片数量，把窗口拉宽即可。拉过一次以后会记住：系统在整页加载（刷新、登录后跳转）时会把窗口变回默认大小，`images/acde.js` 记下你上次拉成的大小并在加载后恢复（实测拉到 1000×560 再刷新，仍是 1000×560）；没拉过的时候恢复成 960×600。页面改不了窗口的位置。
- **窗口开多了，新窗口会有一部分在屏幕外**：系统把每个新窗口放在上一个的右下方一点，窗口不会自己避开屏幕边缘。Teable 的窗口宽 960，在 1280 宽的屏幕上，桌面上已经有三四个窗口时，新开的 Teable 窗口右边会有几十像素在屏幕外（实测第 4 个窗口超出 80 像素）。窗口拉大过以后更容易碰到：新窗口沿用记住的大小（实测记住 1240 宽时，Ctrl+N 开出的第二个窗口右边就有一截在屏幕外，表单的「Create」按钮要把窗口拖回来才点得到）。应用自己移动不了窗口（`center()` 和带坐标的 `setBounds` 实测都不生效），需要手动拖回来，或者先关掉不用的窗口。用文件、链接打开 Teable 时新开的窗口也是这样。
- **多个窗口共用一份登录状态**：所有 Teable 窗口用同一个账号。在一个窗口里注册或登录另一个账号，其他窗口随后的请求会报 401 / 403，这时刷新那个窗口即可。
- **安装包大**：约 480 MB 下载，解开后 2.1 GB。大头是 Next.js 和后端的依赖，没有做裁剪。
- **导入时选的「单选」类型不生效**（Teable 原版的行为）：导入预览里每列的类型下拉列出了 Single select、Multiple select、Attachment、User，但这一版 Teable 的导入只认文本、长文本、数字、日期、勾选五种（`upstream/packages/v2/core/src/application/services/ImportTabularTableService.ts` 的 `resolveFieldType`），选了别的一律按文本导入，不报错。导入后在列头右键「Edit field」把类型改成单选即可，原有的值会变成选项。
- **插件不可用**：没有构建和启动插件服务（插件、AI、自动化不在 SH-009 的验收范围内），图表等插件面板打不开。
- **acde 引擎的两个排版问题**（不是 Teable 的问题，已有复现页）：`display: table` 的子元素高度为 0，用补丁 0001 绕开了；父元素样式变化后，子孙元素不会重新排版。目前没在 Teable 里看到第二个问题造成的显示错误。
- **Teable 自身的提示**：第一次打开会弹出「Thank you for using Teable」（只弹一次）。管理员页面顶部会提示开放注册且没开邮件验证，这是原版行为，单机使用可以忽略。
- **日志里每次启动都有的两行**（后端日志是数据目录里的 `teable.log`，数据目录在哪见「服务」一节，随包的 PostgreSQL 和 Redis 的输出也在里面）：`[postgres] ERROR: function pg_input_is_valid(unknown, unknown) does not exist`，Teable 启动时先试 PostgreSQL 16 才有的函数，不行就换别的写法（随包的是 15）；`[redis] WARNING Memory overcommit must be enabled`，这是系统内核的设置，应用改不了，Redis 这边每次写入都落盘（`appendfsync always`）。两行都不影响使用。偶尔还会有一行 `[postgres] ERROR: canceling statement due to user request`（12-07 六遍走查里见到一次）：Teable 取消了自己发出的一条查询，前后的请求都正常，见「核心功能怎么验」的 12-06 记录。Teable 自己的日志里另有 4 条 warn 级别的提示（没配邮件、没配人机验证、没开性能缓存、没装邮件预览），都是单机使用时的正常状态。

## 总管

总管（Dopame OS 的系统 Agent）通过**应用动作**使用 Teable。应用在清单里声明了 13 个动作（`acde.config.jsonc` 的 `actions`，每个都有名称、用途和参数格式），页面用 `acde:actions` 登记处理函数（`patches/teable/0002` 里的 `images/acde.js`）。只用这些动作就能走完全部五项核心功能，下面给出每一步的测试数据和预期结果。

总管也可以不用动作，直接读 Teable 窗口里的控件再去点，这要看系统版本：

- **2026-12-05 的镜像：能。** 12-07 实测，总管读到了侧栏、工具栏按钮、对话框和下拉里的选项，只靠读和点给一个视图加上了筛选条件（见本节末尾的实测）。读不到的是网格里单元格的文字（网格画在画布上，没有对应的控件），所以要读数据、或者一次做很多步时，动作更快也更可靠：同一件事用动作不到 1 秒，靠读和点用了 4 分多钟。
- **2026-12-03 的镜像：不能。** 系统读页面的工具对 Teable 窗口返回空，提示 `the page of w… runs in another process`（平台方 12-04 的说明：应用跑在独立进程里，总管的屏幕工具只看得到桌面自己的页面）。

真机上没有验过。

| 动作 | 做什么 | 核心功能 |
|---|---|---|
| `sign_up` | 注册账号并让当前窗口以它登录（不发邮件） | 1 |
| `sign_in` | 用已有账号登录当前窗口 | 1 |
| `list_tables` | 列出数据库、表、字段和视图（只读） | 2 |
| `create_table` | 建表：文本、长文本、数字、单选、日期、勾选字段，可带初始记录 | 2 |
| `add_records` | 往表里加记录；关联字段按对方记录的标题填 | 2、3 |
| `find_records` | 按条件筛选、排序、取前几条，公式和汇总的值一起返回（只读） | 2、3 |
| `update_records` | 改符合条件的记录（最多 100 条），返回改完后的值，公式已经跟着变 | 3 |
| `add_formula` | 加公式字段，比如 `{Qty} * {Price}` | 3 |
| `link_tables` | 加关联字段，把一张表连到另一张表 | 3 |
| `add_rollup` | 加汇总字段，对关联记录的某个字段求和 | 3 |
| `open_window` | 再开一个 Teable 窗口，可指定打开哪张表、哪个视图 | 4 |
| `import_csv` | 把一段 CSV 文本导入成新表 | 5 |
| `add_kanban` | 按某个字段分列建看板视图（文本列会先转成单选） | 5 |

约定：

- 动作按名字找数据库、表、字段和视图，不用知道内部编号；以当前窗口登录的账号执行；会新建内容的动作，做完后窗口跳到对应的表或视图。
- 参数由处理函数自己检查（运行时不按清单里的格式校验）：缺参数或类型不对返回 `bad_arguments` 并说明是哪个；没登录返回 `not_signed_in`；名字不对返回 `no_such_table` / `no_such_field` / `no_such_view` / `no_such_base`，并列出现有的名字，方便总管自己改正。
- 返回值控制在 48 KB 以内（系统拒绝超过 65536 字节的结果，返回 `result_too_large`）：记录太多时只返回前一部分，并带 `truncated: true` 和说明。
- 开着多个 Teable 窗口时，动作交给最近活动的那个窗口。
- Teable 没开着时也可以直接调用：系统会启动 Teable，这次调用等后端启动好再返回（实测 10–16 秒），然后 Teable 窗口打开并显示结果。不用先手动打开 Teable。只有一种情况要重试：刚装完的头一两秒系统还不认得 Teable 的动作，会返回 `no_action`，过两三秒再调即可。

### 用动作完成五项核心任务

调用方式：`acdev action teable <动作> '<JSON 参数>'`（在 `acdev vm` 里的系统上加 `--session vm`），这条命令走的是总管调用应用的同一条通道。先打开 Teable，再按顺序执行。下面每行是「动作 参数」，随后是预期结果。

**核心功能 1：注册并登录**

```
sign_up  {"email":"boss@example.com","password":"Teable-QA-2026"}
sign_in  {"email":"boss@example.com","password":"wrong-pass-1"}
sign_in  {"email":"boss@example.com","password":"Teable-QA-2026"}
```

预期：第 1 条返回 `signedIn: "boss@example.com"`，窗口进入「All spaces」；第 2 条返回错误 `cannot_sign_in`（Email or password is incorrect）；第 3 条返回 `signedIn`，窗口仍在「All spaces」。

**核心功能 2：建表、字段、筛选排序**

```
create_table  {"name":"Orders","fields":[{"name":"Item"},{"name":"Qty","type":"number"},{"name":"Price","type":"number"},{"name":"Status","type":"select","choices":["Todo","Done"]},{"name":"Due","type":"date"}],"records":[{"Item":"Apple","Qty":3,"Price":2.5,"Status":"Done","Due":"2026-12-01"},{"Item":"Pear","Qty":1,"Price":4,"Status":"Todo","Due":"2026-12-05"}]}
add_records   {"table":"Orders","records":[{"Item":"Plum","Qty":7,"Price":1,"Status":"Done","Due":"2026-12-09"}]}
find_records  {"table":"Orders","where":[{"field":"Status","value":"Done"}],"sortBy":"Qty","descending":true}
```

预期：建表返回 5 个字段、`records: 2`，窗口显示 Orders 表（新账号没有数据库时会自动建「My space / My base」）；加记录返回 `added: 1`；查询返回 `count: 2`，顺序是 Plum（Qty 7）、Apple（Qty 3），没有 Pear。

**核心功能 3：公式、关联、汇总，改动后实时更新**

```
add_formula     {"table":"Orders","name":"Total","expression":"{Qty} * {Price}"}
create_table    {"name":"Customers","fields":[{"name":"Name"}],"records":[{"Name":"Ada"}]}
link_tables     {"table":"Orders","to":"Customers","name":"Customer"}
update_records  {"table":"Orders","where":[{"field":"Status","value":"Done"}],"set":{"Customer":"Ada"}}
add_rollup      {"table":"Customers","link":"Orders","field":"Total","name":"Spent"}
find_records    {"table":"Customers"}
update_records  {"table":"Orders","where":[{"field":"Item","value":"Apple"}],"set":{"Qty":10}}
find_records    {"table":"Customers"}
```

预期：公式返回 `sample: [7.5, 4, 7]`；关联返回 `field: "Customer"`、`backField: "Orders"`；第一次改记录返回 `updated: 2`（Apple 和 Plum 的 Customer 都是 Ada）；第一次查 Customers，Ada 的 `Spent` 是 14.5（7.5 + 7）；把 Apple 的 Qty 改成 10 后返回 `Total: 25`；再查 Customers，`Spent` 变成 32。

**核心功能 5：导入 CSV、看板视图**

```
import_csv  {"name":"People","csv":"Name,Score,Team\nAlice,90,Red\nBob,75,Blue\nCarol,82,Red\nDan,60,Green\n"}
add_kanban  {"table":"People","groupBy":"Team"}
```

预期：导入返回 `rows: 4`、字段 Name / Score / Team；看板返回 `view: "By Team"`、`stacks: ["Blue","Green","Red"]`，窗口显示这个看板。

**核心功能 4：两个窗口实时同步**（接在上一步之后）

```
open_window  {"table":"People","view":"By Team"}
add_records  {"table":"People","records":[{"Name":"Eve","Score":88,"Team":"Blue"}]}
```

预期：`open_window` 返回 `opened: true`，出现第二个 Teable 窗口，显示同一个看板；加记录返回 `added: 1`，两个窗口的 Blue 列里都出现 Eve，都没有刷新。

**出错的情况**

```
add_records     {"table":"People"}
update_records  {"table":"People","where":[],"set":{"Team":"Red"}}
find_records    {"table":"Nope"}
find_records    {"table":"People","where":[{"field":"Nope","value":1}]}
open_window     {"table":"People","view":"Nope"}
```

预期：依次返回 `bad_arguments`（"records" is missing）、`bad_arguments`（要求至少一个条件）、`no_such_table`（列出 Orders, Customers, People）、`no_such_field`（列出 Name, Score, Team）、`no_such_view`（列出 Grid, By Team）。

**实测**（12-04，acdev 1.2.3，`acdev vm` 里的 Dopame OS，acdes 0.2.1）：上面所有调用逐条执行，返回值都和预期一致；第二个窗口打开后，两个窗口在加记录 2 秒内都显示了 Eve，页面没有重新加载。另外建了一张 400 行的表，`find_records` 返回前 100 行、`truncated: true`，结果 30 KB。

审批：每次调用，系统都会先问系统总管（`app.operate`）。在这个镜像上，应用自己声明的动作按规则自动放行，只记审计，不弹确认页。系统日志里能看到每次调用的记录，例如 `apps.operate op-60: teable.find_records … verdict=granted by=rule rule=33 … ended: ok in 317 ms`（`acdev timeline --session vm` 可查）。

**12-05 由总管自己调用**（同一台虚拟机；总管原本没有配模型，一问就报 `No API key found for the selected model`，在「设置 › 总管和 Agent › 模型服务」里接了一个局域网里的 OpenAI 兼容服务（一个 27B 的本地模型），之后才能用）。全新数据，Teable 开在注册页，每项只对总管说一段中文，不提动作的名字：

| 对总管说的事 | 总管调用的动作（系统日志 `apps.operate`，调用方都是 `boss`，全部 `ok`） | 结果 | 用时 |
|---|---|---|---|
| 注册账号 boss@example.com | `sign_up` | 窗口进入「All spaces」，账号是管理员 | 179 秒 |
| 建 Orders 表（5 个字段、3 条记录），问 Done 的记录并按 Qty 排 | `create_table`、`find_records` | 回答 Plum（7）、Apple（3），没有 Pear | 70 秒 |
| 加公式 Total，建 Customers，关联，把 Done 的订单设成 Ada，加汇总 Spent；再把 Apple 的 Qty 改成 10 | `add_formula`、`create_table`、`link_tables`、`update_records`、`add_rollup`、`find_records`、`update_records`、`find_records` | 回答 Spent 先是 14.5，改完是 32 | 114 秒 |
| 把一段 CSV 导入成 People 表，建按 Team 分列的看板 | `import_csv`、`add_kanban` | 4 行，看板 3 列 Blue / Green / Red | 35 秒 |
| 再开一个窗口显示这个看板，加一条记录 Eve | `open_window`、`add_records` | 两个窗口的 Blue 列都出现 Eve，页面都没有重新加载 | 66 秒 |

五项核心功能共 15 次调用，13 个动作里用到 11 个（没用到 `sign_in` 和 `list_tables`），没有失败的调用。用时主要花在模型上，动作本身 0.2–1.2 秒。

同一次还试了让总管不用动作、直接读页面去点「筛选」按钮：它对两个 Teable 窗口读了十几次页面，读到的元素树都是空的，筛选条件没有加上，它自己的回答是「Teable 窗口里的页面元素树是空的，一个控件都没读到」。所以「总管只靠读页面操作 Teable」在 12-03 的镜像上做不到。

**12-07 在 2026-12-05 的镜像上重做**（`dopameos-20261205T020004Z`，acdes 0.2.1_ces.7；装的是这台虚拟机上从源码打的包，内容与 `build-10` 相同；总管接的还是那个 27B 的本地模型）。先把 Teable 的数据全部删掉，Teable 没有开着，同样每项只对总管说一段中文，不提动作的名字：

| 对总管说的事 | 总管调用的动作（系统日志 `apps.operate`，调用方都是 `boss`） | 结果 | 用时 |
|---|---|---|---|
| 注册账号 boss1207@example.com | `sign_up`（第一次 `no_handler`，见下）、`sign_up` | 窗口进入「All spaces」 | 约 3 分半 |
| 建 Orders 表（5 个字段、3 条记录），问 Done 的记录并按 Qty 排 | `create_table`、`find_records`、`find_records` | 回答 Plum（7）、Apple（3），没有 Pear | 72 秒 |
| 加公式 Total，建 Customers，关联，把 Done 的订单设成 Ada，加汇总 Spent；再把 Apple 的 Qty 改成 10 | `add_formula`、`create_table`、`link_tables`、`update_records`、`add_rollup`、`find_records`、`update_records`、`find_records` | 回答 Spent 先是 14.5，改完是 32 | 93 秒 |
| 把一段 CSV 导入成 People 表，建按 Team 分列的看板 | `import_csv`、`add_kanban` | 4 行，看板 3 列 Blue / Green / Red | 32 秒 |
| 再开一个窗口显示这个看板，加一条记录 Eve | `open_window`、`add_records` | 两个窗口都出现 Eve，页面都没有重新加载 | 77 秒 |

- 共 17 次调用，16 次 `ok`（动作本身 0.2–1.4 秒）。做完后从 Teable 窗口的接口把数据读出来核对过：Orders 3 行（Apple 的 Qty 10、Total 25），Customers 里 Ada 的 Spent 32，People 5 行。后端日志没有 error 级别的记录。
- **失败的那一次**：Teable 没有开着时，总管调 `sign_up`，系统会自己把 Teable 启动起来（日志：`teable is not running, started on the Agents' stage`），但只等 10 秒；Teable 从启动到页面登记好动作要 12–20 秒，所以这一次返回 `no_handler: teable registered no handler for sign_up within 10s`。总管随后自己打开 Teable，再调一次就成功了。Teable 已经开着时没有这个问题（后面 15 次都是一次成功）。这个问题随后修掉了，见下面「Teable 没开着时调用」。
- 这一项用时长还有一个原因：总管一开始没想到用动作，先开了浏览器去找 Teable 的网站，之后才去查应用的动作。这是模型自己的选择，和 Teable 无关。

**12-07 总管不用动作、直接读窗口点控件**（同一台虚拟机，接着上面做）。对总管说：不要用应用动作，在 People 表的 Grid 视图里点工具栏上的筛选按钮，加一个条件「Team 是 Red」。

- 总管读了 9 次窗口、做了 15 次点击和按键（系统日志里是 `look` 和 `act`，没有一次 `apps.operate`），先从看板切到 Grid 视图，打开筛选，选字段 Team、条件 is、值 Red。
- 结果：从接口读到 Grid 视图的筛选是 `Team is Red`，窗口里只剩 Alice 和 Carol，底部显示「2 records」。总管自己的回答：「工具栏按钮和筛选对话框的控件都能读到并点中，筛选条件 Team is Red 已加上并生效，记录数从 5 变成 2。唯一读不到的是表格数据行的单元格内容，所以靠计数确认的。」
- 用时：约 4 分半做完（超过了测试脚本等回复的 270 秒上限，结果是事后另问一句拿到的）。
- 只验了这一件事（切视图、加筛选）。别的界面操作（建表、填单元格、拖看板卡片）没有让总管靠读和点去做。

**12-07 Teable 没开着时调用**（修了上面那次 `no_handler` 之后；2026-12-05 的镜像，在虚拟机里从源码重新打包、删掉旧应用和全部数据后安装）。用 `acdev action teable <动作> '<参数>' --session vm` 调，和总管的调用走同一条路（系统日志里同样是 `apps.operate`）：

| 情形 | 调用 | 结果 | 用时 |
|---|---|---|---|
| Teable 没开着，数据是空的（第一次启动要建库） | `sign_up` | `ok`；随后 Teable 窗口打开，已登录，停在「All spaces」 | 15.5 秒 |
| Teable 没开着，已有数据 | `create_table`（带一条记录） | `ok`；Teable 窗口打开，显示的就是新建的那张表 | 11.4 秒 |
| Teable 窗口开着 | `add_records`、`import_csv`、查一张不存在的表 | 和以前一样由 Teable 窗口作答：0.3–1.4 秒，窗口跳到导入的表，错误返回 `no_such_table` | 0.3–1.4 秒 |
| Teable 窗口刚关掉，后台服务还在（半分钟内） | `add_kanban` | `ok`；重新打开一个 Teable 窗口，显示新建的看板 | 2.6 秒 |
| Teable 没开着，两个调用同时到 | `add_records`、`find_records` | 都 `ok`，之后查到 3 条记录，没有重复 | 9.6 / 9.8 秒 |

- 9 次调用没有一次 `no_handler`。
- 让总管自己再做一遍「注册账号」（数据清空，Teable 没开着，同一个模型）：它调 `sign_up` 一次成功（系统日志 `ok in 15033 ms`），整件事 60 秒做完，修之前是约 3 分半。
- 回归（同一个包，删掉数据重新安装后）：从启动器打开 19.4 秒；`e2e/ui-walk.ts` 第一遍 25 步、第二遍 24 步全过；`core-api`、`realtime-window`、`new-features` 全过；退出再打开 11.7 秒，数据相同；「用动作完成五项核心任务」的全部调用和 5 种错误输入结果与预期一致，400 行的表仍截到 100 行；后端日志 5532 行，没有 error 级别的记录。本机按 CI 的路径（容器里构建、打包、`scripts/test-package-in-docker.sh`）也通过。
- 2026-12-03 的镜像（acde 1.1.1）上用同样的改动重新打包安装后也验了：空数据时 `sign_up` 16.0 秒 `ok`，有数据时 `create_table` 12.3 秒 `ok` 且窗口显示新表；五项核心任务的全部动作、`core-api`、`realtime-window`、`new-features` 全过；后端沙箱峰值 727 MB（上限 1 GiB）。
- 发布包 `build-11`（带这次修改的第一个版本）也在 2026-12-05 的镜像上验了：删掉应用和全部数据，用「怎么装」里的一条命令安装（71 秒和 79 秒，做了两次），装进去的 `images/acde.js` 与仓库里的一致。
  - 刚装完、一次都没打开过就调 `sign_up`：头两次（装完 0 秒、1.2 秒）返回 `no_action`，这是系统还没读到新装应用的动作（见「为 Dopame OS 做的适配」最后一行）；2.4 秒时第三次 `ok`（15.9 秒），窗口打开已登录。
  - 上表五种情形重做：`create_table` 12.1 秒、有窗口时 0.3–1.4 秒、`add_kanban` 2.8 秒、同时到的两个调用 10.1 / 9.9 秒，全部 `ok`，窗口显示的页面与上表相同。还没注册时调 `create_table`：15.6 秒后返回 `not_signed_in`，Teable 窗口打开在注册页。
  - 回归：从启动器打开 17.3 秒；`e2e/ui-walk.ts` 25 步和 24 步全过（页面响应最慢 2.8 秒）；`core-api`、`realtime-window`、`new-features` 全过；退出再打开 12.2 秒，数据相同；全部动作和 5 种错误输入与预期一致；后端日志 5527 行，没有 error 级别的记录；后端沙箱峰值 901 MB（上限 4 GiB）。
- 没有验的：后端启动超过 2 分钟时返回 `starting` 的那条路（没有造出这么慢的启动）；调用在 Teable 窗口正在打开的那两三秒里到达时，结果是对的，但窗口可能不跳到新建的表（按代码推断，没有实测到）。

还没验的：真机；验收环境里总管用的模型（上面用的是我们自己接的模型，换一个模型它选不选得对动作不能保证）。

## AI 工具

- Claude Code（Claude Opus）：读上游代码、写后端入口、适配层、补丁、构建和测试脚本、写文档；在 `acdev vm` 的 Dopame OS 虚拟机里排查上面那些系统行为
