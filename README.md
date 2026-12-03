# Teable for Dopame OS

> 迁移进行中。这一版只有工程骨架，还不能用；下面「核心功能怎么验」等完成后再补全。

[Star Hunter](https://0x00.community/zh-CN/events/star-hunter/) 参赛作品（SH-009，A 档）：把多维表格 [Teable](https://github.com/teableio/teable) 迁移到 Dopame OS。

## 原项目

- 地址：https://github.com/teableio/teable
- 版本：`release.2026-11-30T16-17-40Z.4114`（提交 `f18612f`），以 git 子模块放在 `upstream/`
- 许可证：`apps/`（NestJS 后端、Next.js 前端）是 AGPL-3.0，`packages/` 是 MIT，见 `LICENSE` 和 `NOTICE`

## 开发环境

- acdev 1.2.3（后端跑在 Bun 上），Bun 1.4 或更新
- 拉代码时带上子模块：`git clone --recurse-submodules --shallow-submodules <仓库地址>`

## 改了什么

（进行中）

## 服务

- 随包带的：PostgreSQL（带 pg_trgm）、Redis，由后端作为子进程拉起，数据放在应用数据目录（进行中）

## 核心功能怎么验

（完成后补全，对应清单 SH-009 的 5 条核心功能）

## 已知问题

（进行中）

## AI 工具

- Claude Code（Claude Opus）：读代码、写适配层和补丁、写文档
