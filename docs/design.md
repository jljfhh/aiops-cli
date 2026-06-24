# aiops-cli 架构设计文档

> AIOps 智能部署 CLI 工具 — 系统架构与技术设计

---

## 1. 项目概述

### 1.1 项目定位

aiops-cli 是一款面向运维与开发人员的命令行部署工具，通过交互式流程驱动 SSH 远程部署，支持单实例部署、批量多实例部署、远程初始化、服务器巡检、状态监控及拓扑可视化等能力。

### 1.2 核心能力

| 能力 | 说明 |
|---|---|
| 交互式部署 (`deploy`) | 选择服务器 → 项目 → 来源 → 编译 → 上传 → 执行，全流程引导 |
| 批量部署 (`multi-deploy`) | 同一项目多实例并行部署到单台服务器的不同路径 |
| 远程初始化 (`deploy-init`) | 一键部署 jar + start.sh + bootstrap.yaml 到远程服务器 |
| 配置初始化 (`init`) | 在当前目录生成 `aiops.config.yaml` 配置模板 |
| 服务器列表 (`servers`) | 表格化展示已配置服务器及关联项目 |
| 项目列表 (`projects`) | 按服务器/名称过滤查看项目配置 |
| 拓扑可视化 (`topology`) | ASCII 终端拓扑图 / Mermaid HTML 可视化 |
| 运行状态 (`status`) | SSH 远程采集 CPU、内存、磁盘、网络等指标 |
| 服务器巡检 (`inspect`) | 全面巡检：系统信息、进程 TOP5、端口、服务状态、错误日志 |
| 卸载 (`uninstall`) | 移除全局命令及本地配置/日志 |

### 1.3 技术栈

| 类别 | 技术 | 版本 | 用途 |
|---|---|---|---|
| 运行环境 | Node.js | >= 18 | ES Module 原生支持 |
| CLI 框架 | commander | ^14.0.3 | 命令注册与参数解析 |
| 交互式 UI | inquirer | ^14.0.2 | 命令行交互提示（select/input/confirm/checkbox） |
| SSH 通信 | ssh2 | ^1.17.0 | SSH 连接、远程命令执行、SFTP 文件传输 |
| 配置解析 | js-yaml | ^4.2.0 | YAML 配置文件读写 |
| 终端美化 | chalk | ^5.6.2 | 终端彩色输出 |
| 加载动画 | ora | ^9.4.0 | 终端 spinner 动画 |
| 表格输出 | cli-table3 | ^0.6.5 | 服务器/项目列表表格化展示 |
| 文件打开 | open | ^11.0.0 | 自动在浏览器中打开 Mermaid 拓扑图 |
| 构建工具 | esbuild | ^0.28.1 | 项目打包（devDependency） |
| 打包工具 | @yao-pkg/pkg | ^5.16.1 | 编译为独立可执行文件（devDependency） |

---

## 2. 系统架构

### 2.1 分层架构总览

项目采用 **五层分离架构**，自上而下依次为入口层、路由层、命令层、交互层和基础能力层：

```
┌─────────────────────────────────────────────────┐
│                   入口层 (Entry)                  │
│                  bin/aiops.js                     │
├─────────────────────────────────────────────────┤
│                   路由层 (Router)                  │
│                 src/index.js                      │
│            commander 命令注册与分发                  │
├─────────────────────────────────────────────────┤
│                  命令层 (Commands)                 │
│              src/commands/*.js                    │
│          业务编排：流程控制、状态管理                   │
├──────────────────────┬──────────────────────────┤
│   交互层 (Prompts)    │    模板资源 (Templates)     │
│  src/prompts/*.js    │    templates/*.yaml/sh     │
│   用户交互 UI 解耦     │    配置文件 & 部署脚本模板     │
├──────────────────────┴──────────────────────────┤
│               基础能力层 (Lib)                     │
│              src/lib/*.js                         │
│    config │ ssh │ builder │ logger                │
└─────────────────────────────────────────────────┘
```

### 2.2 目录结构

```
aiops-cli/
├── bin/
│   └── aiops.js              # 可执行入口（shebang + import index）
├── src/
│   ├── index.js              # 路由层：commander 注册所有子命令
│   ├── commands/             # 命令层：每个文件对应一个子命令
│   │   ├── deploy.js         #   交互式单实例部署
│   │   ├── multi-deploy.js   #   批量多实例部署
│   │   ├── deploy-init.js    #   远程初始化部署
│   │   ├── init.js           #   配置文件初始化
│   │   ├── servers.js        #   服务器列表查看
│   │   ├── projects.js       #   项目列表查看
│   │   ├── topology.js       #   拓扑图展示（ASCII + Mermaid）
│   │   ├── status.js         #   服务器运行状态
│   │   ├── inspect.js        #   服务器全面巡检
│   │   └── uninstall.js      #   卸载工具
│   ├── prompts/              # 交互层：inquirer 提示集合
│   │   ├── deploy.js         #   部署流程交互提示
│   │   └── multi-deploy.js   #   批量部署交互提示
│   └── lib/                  # 基础能力层：通用服务
│       ├── config.js         #   YAML 配置加载与查询
│       ├── ssh.js            #   SSH 连接、远程执行、SFTP、备份、健康检查
│       ├── builder.js        #   本地编译、Git 克隆、产物路径
│       └── logger.js         #   双通道日志（终端 + 文件）
├── templates/                # 静态模板资源
│   ├── aiops.config.yaml     #   配置文件模板
│   ├── bootstrap.yaml        #   Spring Cloud Nacos 配置模板
│   └── start.sh              #   Java 应用启停脚本模板
└── package.json
```

### 2.3 各层职责

#### 入口层 — `bin/aiops.js`

仅 4 行代码，作为 Node.js 可执行入口：

```js
#!/usr/bin/env node --no-warnings
import '../src/index.js';
```

- 通过 `package.json` 的 `bin` 字段注册为全局命令 `aiops`
- `--no-warnings` 抑制 Node.js 实验性 API 警告
- 不含任何业务逻辑，纯引导

#### 路由层 — `src/index.js`

使用 `commander` 框架注册 10 个子命令，职责：

- 定义命令名称、别名（如 `deploy-init` 别名 `di`，`topology` 别名 `topo`）
- 声明命令选项（`-p/--path`、`-s/--server`、`-a/--all` 等）
- 将执行委托给对应的 command handler
- 读取 `package.json` 版本号
- 无参数时输出帮助信息

**路由层不做任何业务处理**，纯粹是命令分发器。

#### 命令层 — `src/commands/`

每个命令文件导出一个 async 函数，是**业务编排层**，负责：

1. 调用 `lib/config.js` 加载 YAML 配置
2. 调用 `prompts/` 收集用户交互输入
3. 编排完整业务流程（备份 → 上传 → 执行 → 健康检查）
4. 调用 `lib/ssh.js`、`lib/builder.js` 执行底层操作
5. 管理日志生命周期（`initFileLogger` / `closeFileLogger`）
6. 异常处理与资源清理（SSH 连接关闭、临时文件清理）

#### 交互层 — `src/prompts/`

将 inquirer 交互式提示独立抽离，与 commands 解耦：

| 文件 | 提供的交互函数 |
|---|---|
| `deploy.js` | `promptSelectServer`、`promptSelectProject`、`promptSelectSource`、`promptShouldBuild`、`promptInputLocalPath`、`promptSelectFiles`、`promptInputRemotePath`、`promptPostDeploy`、`promptConfirmDeploy`、`promptConfirmCleanup` |
| `multi-deploy.js` | `promptSelectProjectGroup`、`promptSelectTargets`、`promptConfirmMultiDeploy`、`promptPostDeployMode` |

设计要点：
- 每个函数返回 Promise，符合 async/await 调用模式
- 统一的 `EXIT_CHOICE` 退出标记，所有交互步骤均可退出
- 按项目类型过滤可选文件（backend 只显示 `*.jar`，frontend 只显示 `dist` 目录）

#### 基础能力层 — `src/lib/`

| 模块 | 导出函数 | 职责 |
|---|---|---|
| **config.js** | `getConfigPath`、`configExists`、`loadConfig`、`getServerByName`、`getProjectsByServer` | YAML 配置加载、校验、服务器/项目查询；支持 server 内嵌 projects + 全局 projects 合并，兼容新旧格式 |
| **ssh.js** | `createSSHConnection`、`execRemote`、`uploadFiles`、`backupRemote`、`backupRemoteFiles`、`backupRemoteSubDir`、`closeConnection`、`healthCheck` | SSH 连接管理（密钥/密码双模式认证）、远程命令执行、SFTP 文件/目录上传（递归）、三种备份策略、HTTP 健康检查（轮询） |
| **builder.js** | `buildProject`、`getBuildOutputPath`、`cloneGitRepo` | 本地编译执行（installCmd + buildCmd）、产物路径解析、Git 浅克隆 |
| **logger.js** | `logger`（info/success/warn/error/debug/spinner/title/step）、`initFileLogger`、`closeFileLogger` | 统一日志接口；终端输出带 chalk 颜色 + ora spinner；文件输出自动去除 ANSI 转义码 |

---

## 3. 数据流设计

### 3.1 单实例部署流程 (`deploy`)

```
用户输入: aiops deploy [-p path] [-r remote]
           │
           ▼
     ┌─ 初始化文件日志 ─┐
     │                  │
     ▼                  │
  加载 aiops.config.yaml
     │                  │
     ▼                  │
  [交互] 选择服务器       │
     │                  │
     ▼                  │
  [交互] 选择项目         │
     │                  │
     ▼                  │
  ┌─── 是否指定 -p ? ───┐
  │否                   │是
  ▼                     │
  [交互] 选择来源         │
  [交互] 输入本地路径      │
  [交互] 选择文件         │
  [交互] 输入远程路径      │
  │                     │
  └──────┬──────────────┘
         ▼
  [交互] 确认部署
         │
         ▼
  ┌─ Git 来源? ─→ cloneGitRepo() ─┐
  │                                │
  ├─ 需要编译? ─→ buildProject() ──┤
  │                                │
  ▼                                │
  获取部署产物路径                    │
         │                         │
         ▼                         │
  createSSHConnection() ← SSH 认证  │
         │                         │
         ▼                         │
  备份旧版本（按项目类型选策略）        │
         │                         │
         ▼                         │
  mkdir -p + uploadFiles()          │
         │                         │
         ▼                         │
  [交互] 部署后命令 → execRemote()    │
         │                         │
         ▼                         │
  healthCheck() (如已配置)           │
         │                         │
         ▼                         │
  [交互] 清理临时文件                 │
         │                         │
         ▼                         │
  closeConnection + closeFileLogger │
```

### 3.2 批量部署流程 (`multi-deploy`)

```
选择服务器 → 获取项目并按名称分组 → 选择项目组 → 选择目标实例
     → 选择来源/编译 → 确认 → 编译(仅一次) → SSH 连接
     → Promise.all 并行: [备份₁, 上传₁] [备份₂, 上传₂] ...
     → 逐个执行部署后命令 → 输出汇总结果
```

### 3.3 远程初始化流程 (`deploy-init`)

```
选择服务器 → 选择项目 → 输入远程路径 → 配置 bootstrap.yaml 参数
     → 选择部署文件 (start.sh / bootstrap.yaml / jar)
     → 选择 jar 文件 → 确认 → SSH 连接 → mkdir -p
     → SFTP 上传 start.sh (模板)
     → SFTP 上传 bootstrap.yaml (模板变量替换)
     → SFTP 上传 jar 文件
     → 部署后命令 → 健康检查
```

---

## 4. 核心设计详解

### 4.1 配置模型

配置文件 `aiops.config.yaml` 采用**双层项目定义**模型：

```yaml
servers:                          # 服务器层：内嵌项目关联
  - name: "生产服务器"
    host: "192.168.1.100"
    projects:
      - name: "web"               # 引用全局 projects 中的 name
        remotePath: "/opt/apps/web"  # 服务器级别的部署路径（覆盖全局）
        healthCheck: ...          # 服务器级别的健康检查（覆盖全局）

projects:                         # 全局层：项目公共配置（构建、来源等）
  - name: "web"
    type: "frontend"
    source: { localPath, gitRepo }
    build: { installCmd, buildCmd, outputDir }
    postDeploy: "bash start.sh restart"
```

**合并策略**（`getProjectsByServer`）：
1. 优先读取 `server.projects`（内嵌配置）
2. 按 `name` 匹配全局 `projects`，合并 `build`/`source`/`postDeploy`
3. 服务器级别的 `remotePath`、`healthCheck` 覆盖全局值
4. 兼容旧格式：字符串数组（纯名称）和 `serverRef` 回退匹配

### 4.2 SSH 通信设计

**认证机制**：
- 交互式选择认证方式（密钥 / 密码）
- 密钥模式：优先使用配置的 `keyFile`，否则提示输入路径（支持 `~` 展开）
- 密码模式：优先使用配置的 `password`，否则交互式输入（带掩码）
- 连接超时：`readyTimeout: 30000`（30 秒）

**文件传输**：
- 基于 SFTP 协议，支持单文件和递归目录上传
- 自动创建远程目录（`sftpMkdirP` 递归 mkdir）
- 自动识别本地路径类型（文件 / 目录）

**备份策略**（按项目类型自动选择）：

| 项目类型 | 备份函数 | 策略 |
|---|---|---|
| frontend | `backupRemoteSubDir` | 仅备份远程 `dist` 子目录 |
| backend/jar | `backupRemoteFiles` | 仅备份 `*.jar` 文件到带时间戳的目录 |
| 其他 | `backupRemote` | 备份整个远程目录 |

备份命名格式：`{remotePath}.backup.{ISO-timestamp}`

**健康检查**：
- 通过远程 `curl` 检测 HTTP 端点状态码
- 可配置：`endpoint`、`interval`（默认 5s）、`timeout`（默认 300s）、`expectedStatus`（默认 200）
- 轮询模式：最多 `timeout/interval` 次尝试

### 4.3 编译与构建

`builder.js` 支持两种项目来源：

| 来源 | 处理方式 |
|---|---|
| **本地代码 (local)** | 直接在本地执行 `installCmd` → `buildCmd`，验证 `outputDir` 存在 |
| **Git 仓库 (git)** | 浅克隆 (`--depth 1`) 到 `/tmp/aiops-clone-{timestamp}`，然后编译 |

编译通过 `execSync` 同步执行，`stdio: 'inherit'` 实时输出编译日志。

### 4.4 日志系统

`logger.js` 实现**双通道日志**：

```
                  ┌── 终端通道：chalk 着色 + ora spinner
logger.info() ────┤
                  └── 文件通道：纯文本（去除 ANSI 码）+ 时间戳
```

**日志级别与图标**：

| 方法 | 终端图标 | 文件前缀 |
|---|---|---|
| `info` | ℹ (cyan) | `[INFO]` |
| `success` | ✓ (green) | `[OK]` |
| `warn` | ⚠ (yellow) | `[WARN]` |
| `error` | ✗ (red) | `[ERROR]` |
| `debug` | `[DEBUG]` (gray, 仅 DEBUG 模式) | `[DEBUG]` |
| `title` | 粗体 cyan + 下划线 | `===== ... =====` |
| `step` | → (blue) | `[STEP]` |
| `spinner` | ora 动画 (cyan) | `[...]` |

**文件日志**：
- 路径：`logs/{prefix}-{date}-{time}.log`
- 生命周期：`initFileLogger()` 开始 → `closeFileLogger()` 结束并返回路径
- 自动创建 `logs/` 目录

### 4.5 拓扑可视化

`topology.js` 提供两种输出模式：

**ASCII 终端模式**：
- Unicode 边框字符绘制服务器框和项目框
- 支持多项目横向排列（每行最多 3 个）
- 自动连接线（单项目直线、多项目分支横线）
- chalk 着色区分前端/后端项目类型

**Mermaid HTML 模式**（`--mermaid`）：
- 生成 Mermaid `graph TB` 代码
- 嵌入暗色主题 HTML 文件
- 自动在浏览器中打开（通过 `open` 包）
- 输出文件：`aiops-topology.html`

---

## 5. 命令清单与选项

| 命令 | 别名 | 描述 | 选项 |
|---|---|---|---|
| `deploy` | — | 交互式单实例部署 | `-p, --path <path>` 指定部署文件路径<br>`-r, --remote <path>` 指定远程目录 |
| `multi-deploy` | — | 批量多实例部署 | `-p, --path <path>` 指定部署文件路径 |
| `init` | — | 生成配置文件模板 | — |
| `deploy-init` | `di` | 远程初始化部署 | — |
| `servers` | — | 查看服务器列表 | — |
| `projects` | — | 查看项目列表 | `-s, --server <name>` 按服务器过滤<br>`-n, --name <name>` 按名称过滤 |
| `topology` | `topo` | 部署拓扑图 | `-s, --server <name>` 按服务器过滤<br>`-n, --name <name>` 按项目过滤<br>`-m, --mermaid` Mermaid HTML 模式 |
| `status` | — | 服务器运行状态 | `-s, --server <name>` 指定服务器<br>`-a, --all` 查看所有 |
| `inspect` | — | 服务器全面巡检 | `-s, --server <name>` 指定服务器(逗号分隔)<br>`-a, --all` 巡检所有 |
| `uninstall` | — | 卸载工具 | `-y, --yes` 跳过确认 |

---

## 6. 模板资源

### 6.1 配置模板 (`templates/aiops.config.yaml`)

提供完整的配置示例，包含：
- 服务器定义（host/port/username/keyFile）
- 内嵌项目关联（name/remotePath/desc/healthCheck）
- 全局项目定义（type/source/build/postDeploy）

### 6.2 启动脚本 (`templates/start.sh`)

Java 应用管理脚本，支持子命令：
- `start` — 后台启动 jar 包（JVM 参数可配置）
- `stop` — 强制终止进程
- `restart` — 停止 + 启动
- `status` — 查看运行状态
- `log` — 实时查看日志（tail -f）
- `backup` — 备份当前 jar 包

### 6.3 Spring Cloud 配置 (`templates/bootstrap.yaml`)

Nacos 配置中心模板，`deploy-init` 命令会交互式收集参数后替换模板变量：
- `spring.application.name`
- `spring.cloud.nacos.config.server-addr`
- `spring.cloud.nacos.config.namespace`
- `spring.cloud.nacos.config.prefix`
- `username` / `password`

---

## 7. 设计原则与特点

### 7.1 关注点分离

- **交互与业务解耦**：prompts 层独立管理所有 UI 交互，commands 层专注流程编排
- **配置与代码分离**：所有部署目标通过 YAML 配置驱动，无需修改代码
- **基础设施抽象**：SSH/编译/日志等通用能力封装为 lib，命令层按需调用

### 7.2 防御性设计

- **部署前自动备份**：按项目类型智能选择备份策略，所有备份带时间戳命名
- **SSH 连接超时控制**：30 秒连接超时，避免无限等待
- **健康检查超时机制**：可配置最大超时时间和检查间隔，避免无限轮询
- **异常安全**：所有命令使用 try/catch/finally 确保 SSH 连接关闭和日志文件关闭
- **退出保护**：每个交互步骤均可选择退出，避免误操作

### 7.3 兼容性设计

- **配置格式兼容**：同时支持新旧两种项目配置格式（对象数组 / 字符串数组 / serverRef 回退）
- **认证方式灵活**：密钥 / 密码双模式，支持配置文件预设和交互式输入
- **来源多样**：本地代码和 Git 仓库双来源，可选编译或直传

### 7.4 可观测性

- **双通道日志**：终端实时彩色输出 + 文件纯文本归档
- **巡检报告持久化**：`inspect` 命令生成文本报告保存到 `logs/` 目录
- **部署日志自动记录**：每次部署/巡检自动创建带时间戳的日志文件

---

## 8. 模块依赖关系

```
commands/deploy.js ──────┬──► lib/config.js
                         ├──► lib/logger.js
                         ├──► lib/builder.js
                         ├──► lib/ssh.js
                         └──► prompts/deploy.js

commands/multi-deploy.js ─┬──► lib/config.js
                          ├──► lib/logger.js
                          ├──► lib/builder.js
                          ├──► lib/ssh.js
                          ├──► prompts/deploy.js
                          └──► prompts/multi-deploy.js

commands/deploy-init.js ──┬──► lib/config.js
                          ├──► lib/logger.js
                          ├──► lib/ssh.js
                          └──► templates/*

commands/topology.js ─────┬──► lib/config.js
                          ├──► lib/logger.js
                          └──► open (browser)

commands/status.js ───────┬──► lib/config.js
                          ├──► lib/ssh.js
                          └──► lib/logger.js

commands/inspect.js ──────┬──► lib/config.js
                          ├──► lib/ssh.js
                          └──► lib/logger.js

commands/servers.js ──────┬──► lib/config.js
                          └──► lib/logger.js

commands/projects.js ─────┬──► lib/config.js
                          └──► lib/logger.js

commands/init.js ─────────┬──► lib/config.js
                          ├──► lib/logger.js
                          └──► templates/aiops.config.yaml

commands/uninstall.js ────└──► lib/logger.js

lib/ssh.js ───────────────└──► lib/logger.js
lib/builder.js ───────────└──► lib/logger.js
lib/config.js ────────────└──► lib/logger.js
```

**关键约束**：
- `lib/` 模块之间仅 `ssh.js`、`builder.js`、`config.js` 依赖 `logger.js`，不存在循环依赖
- `prompts/` 仅依赖 `lib/logger.js`，不依赖其他 lib 模块
- `commands/` 可依赖 `lib/` 和 `prompts/`，但 `lib/` 和 `prompts/` 不反向依赖 `commands/`
