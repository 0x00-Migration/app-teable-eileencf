# Teable for Dopame OS

[Star Hunter](https://0x00.community/zh-CN/events/star-hunter/) 参赛作品（SH-009，A 档）：把多维表格 [Teable](https://github.com/teableio/teable) 迁移到 Dopame OS。Teable 是 Airtable 的开源替代品，每张表都是 PostgreSQL 里一张真实的表。

## 怎么装

在 Dopame OS（x86_64）的终端里运行：

```sh
curl -fsSL https://raw.githubusercontent.com/0x00-Migration/app-teable-eileencf/main/install.sh | sh
```

装完从应用启动器打开 **Teable**。不用装依赖，也不用改配置：数据库和缓存都在包里。

- 脚本做了什么：下载本仓库 CI 构建并测过的最新安装包（GitHub Release 里的 `teable-linux-x64.tar.gz`，约 480 MB；中途断线会接着下，不用重来），校验 SHA-256，再整个放进 `~/.local/share/acde/packages/teable`，这是 Dopame 查找应用的目录。
- **如果脚本提示「请注销再重新登录」**：说明这台机器上 `~/.local/share/acde/packages` 是刚建的。Dopame 会话只监视登录时就存在的这个目录，所以要注销再登录一次，启动器里才会出现 Teable。以后更新不用再注销。
- 指定版本：`TEABLE_VERSION=build-<编号> sh install.sh`，编号见 Releases 页面。
- 更新：先关掉 Teable 的所有窗口，再运行一遍同一条命令。数据在另一个目录，不受影响。
- 卸载：`rm -rf ~/.local/share/acde/packages/teable`。要连数据一起删，再删 `~/.local/share/acde/storage/app-teable`。
- 不用脚本：从 Releases 下载 `teable-linux-x64.tar.gz`，解到 `~/.local/share/acde/packages/teable` 即可。CI 每次运行的 Artifacts 里也有同样的包，下载需要登录 GitHub。

**启动时间**（Dopame OS 2026-12-03 镜像、acdes 0.2.1，虚拟机实测）：点开 Teable 先出现一个小窗口（440×260）「Teable 正在启动…」，后端好了以后 Teable 自己的窗口打开，启动窗口随即最小化（它改名叫「Teable 后台服务」，留在程序坞里，原因见「为 Dopame OS 做的适配」）。第一次打开要建库并执行全部迁移，全新安装实测 17 秒；以后再打开 11–13 秒；在窗口里跳转页面不再等待（1 秒内）。

## 怎么用

1. 第一次打开是注册页：填邮箱和密码注册，不需要邮件验证。第一个注册的账号是管理员。
2. 新建空间（Space），在空间里新建数据库（Base），在数据库里建表、加字段、录数据。用法和原版 Teable 一样，见 [Teable 文档](https://help.teable.ai)。
3. **再开一个窗口**：菜单栏「文件 › 新窗口」（Ctrl+N）。两个窗口看的是同一份数据，一边改，另一边实时更新。
4. **退出**：关掉所有 Teable 窗口就行。约半分钟后后端自己停下，程序坞里的「Teable 后台服务」也跟着消失。这半分钟内再打开 Teable 不用等启动。不要手动关「Teable 后台服务」这个窗口：关掉它后端就停了，还开着的 Teable 窗口要等约 10 秒才恢复。
5. 数据只存在这台机器上，不联网也能用。附件存本地。

## 原项目

- 地址：https://github.com/teableio/teable
- 版本：`release.2026-11-30T16-17-40Z.4114`（提交 `f18612f`），以 git 子模块放在 `upstream/`
- 许可证：`apps/`（NestJS 后端、Next.js 前端）是 AGPL-3.0，`packages/` 是 MIT，见 `LICENSE` 和 `NOTICE`

## 改了什么

原则：Teable 的业务代码一行没动，只改启动方式和配置。对上游的改动是 2 个补丁，构建时打上。

| 改动 | 为什么 |
|---|---|
| `src/server.ts`（新的后端入口） | 拉起随包的 PostgreSQL 和 Redis，跑数据库迁移，再加载 Teable 自己的 NestJS 后端（Next.js 前端挂在 Nest 里，页面和 API 都从这里出）。在 Dopame 上拆成「前端转发」和「引擎」两个进程，原因见下一节。 |
| `src/backend/migrate.ts` | 用 `pg` 按 Prisma 的方式执行 meta 库和 data 库两套迁移，并写同样的 `_prisma_migrations` 记录，所以 `prisma migrate status` 照样能读。这样包里不用带 Prisma CLI 和 schema engine。 |
| `patches/teable/0001-scroll-area-without-display-table.patch` | acde 1.2.3 的排版引擎有个问题：`display: table` 里的子元素高度会算成 0。Radix ScrollArea 正好这样包内容，结果整页空白。补丁让它的内层改用 `display: block`，外观不变。 |
| `patches/teable/0002-dopame-menus-and-actions.patch` | 页面里多引一个脚本 `images/acde.js`，做两件事：给窗口加菜单「文件 › 新窗口（Ctrl+N）/ 关闭窗口」（`acde:window` 的 `setMenus`、`acde:open` 的 `newWindow`）；登记总管可以调用的 13 个动作（`acde:actions` 的 `handle`，见下面「总管」一节）。在浏览器里打开时这个脚本什么也不做。 |
| `acde.config.jsonc` | `entry: "/"`：窗口直接打开后端页面。`multiple: true` 加 `capabilities.open: ["teable"]`：允许开多个窗口（核心功能 4，以及下面说的「后台服务窗口 + Teable 窗口」）。`size`：窗口默认 960×600，比系统默认的 800×600 大一点，1280×800 的屏幕也放得下。`actions`：声明总管可以调用的 13 个动作。`backend.lifetime: "app"`：所有窗口共用一个后端。 |
| 环境配置（都在 `server.ts` 里） | `PUBLIC_ORIGIN=http://acde.local`（窗口的地址）；附件用本地存储；`NEXTJS_DIR` 和多语言文件路径指向包里的位置；`SECRET_KEY` 在第一次启动时随机生成，存在数据目录里。 |
| `scripts/build-teable.sh` | 按 Teable 官方镜像（`upstream/dockers/teable/Dockerfile`）的步骤构建：安装依赖、构建、删源码、只装生产依赖、生成 Prisma client。不构建插件服务，因为插件不在验收范围内。最后删掉所有 `tsconfig*.json`：Bun 会套用其中的 `paths`，把 `@teable/*` 指回不存在的 TS 源码。 |
| `install.sh` | 一条命令下载、校验、安装；检测到 packages 目录是新建的就提示注销重登。 |

## 为 Dopame OS 做的适配

在 Dopame OS 2026-12-03 两个镜像的虚拟机里实测（qcow2 镜像是 acdes 0.1.0.r461，ISO 装出来的是 acdes 0.2.1；下表各行在 r461 上测得，内存那一行两个版本都测过），系统有下面这些行为，Teable 这样的「大后端」直接跑会出问题。都是在应用这边绕开的，没有改系统：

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
| 会话登录时 `~/.local/share/acde/packages` 不存在的话，之后装进去的应用不会被发现 | 第一次装应用的人在启动器里找不到它 | `install.sh` 检测到这种情况就提示注销重登 |

另外：最小化的后台服务窗口不会被系统降速（实测最小化前后接口延迟中位数都是 28 毫秒）。隐藏窗口（`hide()`）在 acdes 0.2.1 上会在屏幕上留一个窗口轮廓，所以用最小化。

## 服务

都随包带上，由引擎作为子进程拉起，只通过 socket 文件通信，不占 TCP 端口：

| 服务 | 版本 | 通信方式 | 数据 |
|---|---|---|---|
| PostgreSQL（带 pg_trgm） | 15.20，用 [theseus-rs/postgresql-binaries](https://github.com/theseus-rs/postgresql-binaries) 的构建，自带 OpenSSL、ICU 等库 | `/tmp/teable-<哈希>/.s.PGSQL.5432`，`listen_addresses=''` | `backend-data/postgres` |
| Redis | 7.2.17，从源码编译（不带 TLS，只依赖 libc） | `/tmp/teable-<哈希>/redis.sock`，`port 0`，AOF 每次写入都落盘 | `backend-data/redis` |

`backend-data` 指 `~/.local/share/acde/storage/app-teable/backend-data`。附件在其中的 `uploads/`，日志在 `teable.log`（超过 20 MB 时下次启动清空）。

原生模块都是 N-API，Bun 能加载，包里带的是 Linux 版：sharp、bcrypt 6、Prisma 引擎（debian-openssl-3.0.x）、css-inline、@napi-rs/canvas、msgpackr-extract。

## 核心功能怎么验

先注册一个账号（第 1 条），后面几条都在这个账号下做。

1. **注册并登录**：打开 Teable，在注册页填邮箱和密码，点注册 → 直接进入「All spaces」页面。关掉窗口再打开，仍是登录状态。
2. **建表、字段、筛选排序**：新建空间、数据库，在默认表里加字段 Qty（数字）、Status（单选：Todo / Done）、Due（日期），录 3 条记录。点 Filter 加「Status is Done」，点 Sort 加「Qty 降序」→ 只剩 Status 为 Done 的记录，按 Qty 从大到小排。
3. **公式、关联、汇总**：加公式字段 Total = `{Qty} * {Price}`；新建表 Customers，在原表加关联字段指向它，并给几条记录选上同一个客户；在 Customers 表加汇总字段 sum(Total) → 汇总等于这几条记录的 Total 之和。改其中一条的 Qty，公式和汇总随即更新。
4. **两个窗口实时同步**：菜单栏「文件 › 新窗口」（Ctrl+N）开第二个窗口，两个窗口打开同一张表。在一个窗口改单元格、移动看板卡片、加记录，另一个窗口不用刷新就能看到。
5. **导入 CSV、看板视图**：在数据库侧栏点「Create」→「CSV file」→ 点上传区域，在系统的文件选择框里选一个 CSV 文件 → 核对列名和类型后点「Import」（第一次会弹一个提示，点「Confirm and continue」）→ 生成新表，行数和列名与文件一致。在这张表上新建 Kanban 视图，按单选字段分列（文本列要先在字段设置里转成单选）。

**自动验证**（脚本在 `e2e/` 和 `scripts/`）：

- `e2e/core-api.ts`：通过 HTTP API 走一遍第 1、2、3、5 条，共 8 项检查。加 `ACDEV_SESSION=vm` 时请求从 `acdev vm` 里 Teable 窗口的页面发出（自动跳过「Teable 后台服务」窗口）。
- `e2e/realtime-window.ts`：对应第 4 条。开第二个窗口（和菜单「新窗口」同一个调用），两个窗口登录同一账号、打开同一个看板；窗口 1 改卡片名、换列、加记录，检查窗口 2 不刷新就跟着变。对 `acdev vm` 里装好的应用运行：`ACDEV_SESSION=vm bun e2e/realtime-window.ts`。
- `e2e/persist.ts`：写入 200 行和一个附件，之后检查数据和附件都还在。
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

## 开发

- acdev 1.2.3（后端跑在 Bun 上），Bun 1.4 或更新。Mac 上用 Docker 构建 Linux 版。
- 拉代码时带上子模块：`git clone --recurse-submodules --shallow-submodules <仓库地址>`
- 构建后端要用的东西（不进 git）：`scripts/build-teable.sh` 生成本机平台的 `teable/<平台>/` 和 `vendor/<平台>/`（Linux 或 Apple 芯片 Mac）；`scripts/build-in-docker.sh` 在 Mac 上构建 Linux 版。然后 `acdev dev` 开发，`acdev build` 打包。
- 打包时 `teable/` 和 `vendor/` 下的平台目录都会进包。要出只含 Linux 的包，请在 Linux 上构建（CI 就是这么做的），或者先把 `darwin-arm64` 目录移开。
- 在数据目录里放一个名为 `debug-front` 的空文件，前端会把每个连接记进系统日志。

## 已知问题

- **程序坞里多一个「Teable 后台服务」**：Dopame OS 给每个窗口的沙箱 1 GiB 内存，Teable 的后端和界面放不进同一个沙箱，所以后端由一个最小化的窗口托管（见「为 Dopame OS 做的适配」）。它在所有 Teable 窗口关掉约半分钟后自己退出。手动关掉它，后端会停，还开着的 Teable 窗口要等约 10 秒（由那个窗口的沙箱重新启动后端）才恢复，期间操作会等待或报一次错；数据不丢。如果系统以后允许应用申请更多内存，或者让后端单独占一个沙箱，这个窗口就可以去掉。
- **看板超过两列要拉宽窗口**：窗口默认 960×600（清单里的 `size`；从启动器打开时生效，用开发命令 `acdev open` 打开时是系统默认的 800×600）。Teable 只画窗口里看得见的列，窗口不够宽时靠右的列只显示卡片数量，把窗口拉宽即可。拉过一次以后会记住：系统在整页加载（刷新、登录后跳转）时会把窗口变回默认大小，`images/acde.js` 记下你上次拉成的大小并在加载后恢复（实测拉到 1000×560 再刷新，仍是 1000×560）；没拉过的时候恢复成 960×600。页面改不了窗口的位置。
- **多个窗口共用一份登录状态**：所有 Teable 窗口用同一个账号。在一个窗口里注册或登录另一个账号，其他窗口随后的请求会报 401 / 403，这时刷新那个窗口即可。
- **安装包大**：约 480 MB 下载，解开后 2.1 GB。大头是 Next.js 和后端的依赖，没有做裁剪。
- **插件不可用**：没有构建和启动插件服务（插件、AI、自动化不在 SH-009 的验收范围内），图表等插件面板打不开。
- **acde 引擎的两个排版问题**（不是 Teable 的问题，已有复现页）：`display: table` 的子元素高度为 0，用补丁 0001 绕开了；父元素样式变化后，子孙元素不会重新排版。目前没在 Teable 里看到第二个问题造成的显示错误。
- **Teable 自身的提示**：第一次打开会弹出「Thank you for using Teable」（只弹一次）。管理员页面顶部会提示开放注册且没开邮件验证，这是原版行为，单机使用可以忽略。
- 日志里能看到 `DataDbMigrationService ... directory not found` 和一条 `pg_input_is_valid ... does not exist`（Teable 先试 PostgreSQL 16 的函数，不行就换别的写法），都不影响使用。

## 总管

总管（Dopame OS 的系统 Agent）通过**应用动作**使用 Teable。应用在清单里声明了 13 个动作（`acde.config.jsonc` 的 `actions`，每个都有名称、用途和参数格式），页面用 `acde:actions` 登记处理函数（`patches/teable/0002` 里的 `images/acde.js`）。只用这些动作就能走完全部五项核心功能，下面给出每一步的测试数据和预期结果。

按平台方 2026-12-04 的说明，总管目前读不到、也点不了第三方应用窗口里的控件（应用跑在独立进程里，总管的屏幕工具只看得到桌面自己的页面），所以总管对 Teable 的操作都走动作，不靠读页面。这一点我们没有在真机上自己验证过。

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

还没验的：真机；由总管在对话里自己决定调用哪个动作（上面是用 `acdev action` 代替总管发起的，返回里带 `untrusted: true`）。

## AI 工具

- Claude Code（Claude Opus）：读上游代码、写后端入口、适配层、补丁、构建和测试脚本、写文档；在 `acdev vm` 的 Dopame OS 虚拟机里排查上面那些系统行为
