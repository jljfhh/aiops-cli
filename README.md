# aiops-cli

AIOps 智能部署 CLI 工具，面向运维和开发人员，支持在代码目录（前端/后端）通过交互式流程执行远程部署。

## 功能特性

- **交互式部署流程** — 选择服务器 → 选择项目 → 选择来源 → 是否编译,逐步引导
- **批量部署** — 单台服务器上同名项目的多个实例,一次操作并行部署到所有目标路径
- **远程部署初始化** — 通过 SSH 在远程服务器一键部署 jar、start.sh 和 bootstrap.yaml
- **SSH 远程部署** — 通过 SSH 连接服务器,自动备份旧版本并上传新文件
- **前端 dist 目录备份** — 部署前端项目时自动备份远程 `dist` 目录
- **jar 文件智能备份** — 部署后端项目时仅备份 jar 文件，不备份整个目录
- **健康检查** — 部署后自动执行健康检查,每5秒检查一次直到成功,支持灵活配置
- **服务器巡检** — 全面巡检服务器状态,包括系统信息、进程、端口、服务、错误日志
- **服务器/项目管理** — 查看已配置的服务器列表和项目列表,支持项目描述展示
- **部署拓扑图** — 可视化展示服务器与项目的部署关系
- **本地编译支持** — 支持前端 `npm run build`、后端 `mvn package` 等编译命令
- **智能文件过滤** — 前端只显示 `dist` 目录,后端只显示 `*.jar` 文件
- **Git 仓库克隆** — 支持从 Git 仓库拉取最新代码进行部署
- **临时文件清理** — 部署完成后自动询问是否清理克隆目录和暂存文件
- **随时退出** — 每个交互步骤都提供退出选项,避免误操作
- **部署日志** — 自动将部署过程记录到 `logs/` 目录
- **YAML 配置驱动** — 通过 `aiops.config.yaml` 统一管理服务器和项目信息
- **服务器状态监控** — 查看服务器 CPU、内存、磁盘、网络运行状态
- **一键卸载** — 提供 `aiops uninstall` 命令,移除全局安装并可选清理本地配置

## 快速开始

### 安装

```bash
# 克隆项目后进入目录
cd aiops-cli

# 安装依赖
npm install

# 全局链接（可在任意目录使用 aiops 命令）
npm link
```

### 初始化配置

在你的代码项目目录下生成配置文件模板：

```bash
aiops init
```

这会在当前目录创建 `aiops.config.yaml`，根据实际环境编辑该文件即可。

如果配置文件已存在，会提示是否覆盖。

### 远程部署初始化

通过 SSH 在远程服务器上快速部署后端项目（jar + start.sh + bootstrap.yaml）：

```bash
aiops deploy-init
# 或使用别名
aiops di
```

交互流程：

```
$ aiops deploy-init

  AIOps 远程部署初始化
  ────────────────────

? 选择部署服务器:
  ❯ 生产服务器 (192.168.1.100:22)
    测试服务器 (192.168.1.101:22)

? 选择部署项目:
  ❯ api [后端] - 商城后端API
    web [前端] - 商城前端Web

? 请输入远程部署路径: /usr/local/webapps/api

→ 配置 bootstrap.yaml 参数
? 应用名称 (spring.application.name): api-service
? Nacos 服务器地址: 192.168.1.50:8848
? Nacos 命名空间: production
? 配置前缀: api-service
? Nacos 用户名: nacos
? Nacos 密码: ********

? 选择要部署的文件:
  ✅ start.sh (启动脚本)
  ✅ bootstrap.yaml (Spring Cloud 配置)
  ✅ jar 文件 (应用包)

? 选择 jar 文件的方式:
  ❍ 直接指定 jar 文件路径
  ❍ 从目录中选择 jar 文件

? 请输入 jar 文件所在目录: /Users/dev/projects/api/target
? 选择要部署的 jar 文件 (共 2 个):
  ❍ api-service-1.0.0.jar
  ❍ api-service-1.0.1.jar

  部署信息确认:
  ──────────────────────────────────
  服务器:   生产服务器 (192.168.1.100)
  项目:     api
  远程路径: /usr/local/webapps/api
  部署文件: start.sh, bootstrap.yaml, jar 文件
  jar 文件: /Users/dev/projects/api/target/api-service-1.0.1.jar (45.23 MB)
  ──────────────────────────────────

? 确认执行部署? Yes

→ 正在连接服务器 生产服务器 (192.168.1.100)...
✓ SSH 连接成功: 192.168.1.100
→ 创建远程目录: /usr/local/webapps/api
✓ 远程目录创建成功
→ 部署 start.sh
✓ start.sh 已部署: /usr/local/webapps/api/start.sh
→ 部署 bootstrap.yaml
✓ bootstrap.yaml 已部署: /usr/local/webapps/api/bootstrap.yaml
→ 部署 jar 文件
ℹ 上传: /Users/dev/projects/api/target/api-service-1.0.1.jar
ℹ 到: /usr/local/webapps/api/api-service-1.0.1.jar
✓ jar 文件已部署: /usr/local/webapps/api/api-service-1.0.1.jar

? 部署后执行命令 (输入 "exit" 退出): ./start.sh start
→ 执行部署后命令: ./start.sh start
✓ 部署后命令执行成功

→ 开始健康检查
✓ 健康检查通过! HTTP 200 (尝试 3 次, 耗时 15秒)

✓ 远程部署初始化完成！
ℹ 服务器: 生产服务器 (192.168.1.100)
ℹ 项目: api
ℹ 远程路径: /usr/local/webapps/api

ℹ 已部署文件:
  - start.sh (启动脚本)
  - bootstrap.yaml (Spring Cloud 配置)
  - jar 文件 (应用包)

ℹ 后续步骤:
  1. SSH 登录到服务器: ssh root@192.168.1.100
  2. 进入部署目录: cd /usr/local/webapps/api
  3. 启动应用: ./start.sh start
  4. 查看状态: ./start.sh status
  5. 查看日志: ./start.sh log
  6. 重启应用: ./start.sh restart
```

### 执行部署

```bash
aiops deploy
```

按照交互提示逐步完成：

```
$ aiops deploy

  AIOps 智能部署
  ─────────

? 请选择部署服务器:
  ❯ 生产服务器 (192.168.1.100:22)
    测试服务器 (192.168.1.101:22)
  ─────────────
    退出部署

? 请选择部署项目:
  ❯ web [前端] - 商城前端Web
    api [后端] - 商城后端API
  ─────────────
    退出部署

? 请选择项目来源:
  ❯ 本地代码 (当前目录)
    Git 仓库 (远程克隆)
  ─────────────
    退出部署

? 是否需要编译? (npm install && npm run build)
  ❯ 是 - 执行编译命令
    否 - 直接使用已有产物
  ─────────────
    退出部署

  部署确认
  ──────────────────────────────────
  目标服务器: 生产服务器 (192.168.1.100)
  部署项目:   web [frontend]
  项目来源:   本地代码
  编译步骤:   是
  远程路径:   /opt/apps/web
  ──────────────────────────────────

? 确认开始部署? (Y/n)

→ 执行: npm install
✓ 安装依赖 完成
→ 执行: npm run build
✓ 编译 完成
✓ SSH 连接成功: 192.168.1.100
→ 检查并备份旧版本...
✓ dist 目录已备份: /opt/apps/web/dist.backup.2026-06-12T10-00-00-000Z
✓ 文件上传完成

? 部署后执行命令: bash start.sh restart
→ 执行部署后命令: bash start.sh restart
✓ 部署后命令执行成功

→ 开始健康检查: http://localhost:8080/actuator/health
ℹ 检查间隔: 5秒, 超时时间: 300秒, 最大尝试次数: 60
✓ 健康检查通过! HTTP 200 (尝试 3 次, 耗时 15秒)

✓ 部署完成!
ℹ 服务器: 生产服务器 (192.168.1.100)
ℹ 项目: web
ℹ 远程路径: /opt/apps/web

  以下临时文件/目录可以清理:
    - /tmp/aiops-clone-1718186400000

? 是否清理上述临时文件？(Y/n)
✓ 已清理: /tmp/aiops-clone-1718186400000

ℹ 部署日志已保存: logs/aiops-deploy-2026-06-12-180000.log
```

### 批量部署 (multi-deploy)

当同一台服务器上有多个同名项目实例（如多个 `api` 服务部署到不同路径）时，使用 `multi-deploy` 可以一次性部署到所有目标。

```bash
aiops multi-deploy
```

交互流程：

```
$ aiops multi-deploy

  AIOps 批量部署（单服务器多目标）
  ─────────────────────

? 请选择部署服务器:
  ❯ PROD-WEB (10.0.1.10:22)
    测试服务器 (10.0.2.10:22)
  ─────────────
    退出部署

? 请选择要批量部署的项目:
  ❯ api [后端] (6 个实例) - 数码线下API服务, 家电线下API服务...
    server [后端] (2 个实例) - 商家端数码线下服务, 商家端家电线下服务
  ─────────────
    退出部署

? 请选择要部署的目标路径 (默认全选):
  ✅ [1] /data/app-api-dha - 数码线下API服务
  ✅ [2] /data/app-api-ha - 家电线下API服务
  ✅ [3] /data/merchant-api/app-api-dha - 商家端数码线下API服务
  ✅ [4] /data/merchant-api/app-api-ha - 商家端数码线下API服务
  ✅ [5] /data/merchant-api/app-api-dha-ol - 商家端数码线上API服务
  ✅ [6] /data/merchant-api/app-api-ha-ol - 商家端家电线上API服务

  批量部署确认
  ──────────────────────────────────
  目标服务器:   PROD-WEB (10.0.1.10)
  部署项目:     api
  目标数量:     6 个实例

  部署目标路径:
    [1] /data/app-api-dha (数码线下API服务)
    [2] /data/app-api-ha (家电线下API服务)
    [3] /data/merchant-api/app-api-dha (商家端数码线下API服务)
    ...
  ──────────────────────────────────

? 确认批量部署到 6 个目标? (Y/n)

→ 正在连接服务器 PROD-WEB (10.0.1.10)...
✓ SSH 连接成功: 10.0.1.10
→ [1/6] 上传文件到: /data/app-api-dha
✓ [1/6] 上传完成: /data/app-api-dha
→ [2/6] 上传文件到: /data/app-api-ha
✓ [2/6] 上传完成: /data/app-api-ha
...

✓ 批量部署完成！
ℹ 服务器: PROD-WEB (10.0.1.10)
ℹ 项目: api
ℹ 结果: 6 成功, 0 失败
```

指定部署文件路径（跳过来源选择和编译）：

```bash
aiops multi-deploy -p ./target
```

## 命令参考

| 命令 | 说明 |
|------|------|
| `aiops` | 显示帮助信息 |
| `aiops --help` | 显示帮助信息 |
| `aiops --version` / `aiops -v` | 显示版本号 |
| `aiops init` | 在当前目录生成配置文件模板 |
| `aiops deploy` | 启动交互式部署流程 |
| `aiops deploy -p <path>` | 指定部署文件路径（跳过来源选择和编译） |
| `aiops deploy -r <path>` | 指定远程部署目录（覆盖配置中的 remotePath） |
| `aiops deploy-init` / `aiops di` | 远程部署初始化（SSH 部署 jar、start.sh、bootstrap.yaml） |
| `aiops multi-deploy` | 批量部署同名项目到单台服务器的多个路径 |
| `aiops multi-deploy -p <path>` | 批量部署并指定部署文件路径 |
| `aiops servers` | 查看已配置的服务器列表 |
| `aiops projects` | 查看已配置的项目列表 |
| `aiops projects -s "服务器名"` | 按服务器名称过滤项目 |
| `aiops projects -n "项目名"` | 按项目名称过滤 |
| `aiops status` | 查看服务器运行状态（CPU、内存、磁盘、网络） |
| `aiops status -s "服务器名"` | 查看指定服务器运行状态 |
| `aiops status -a` | 查看所有服务器运行状态 |
| `aiops inspect` | 服务器全面巡检（系统信息、进程、端口、服务、错误日志） |
| `aiops inspect -s "服务器名"` | 巡检指定服务器（多个用逗号分隔） |
| `aiops inspect -a` | 巡检所有服务器 |
| `aiops topology` / `aiops topo` | 展示服务器部署拓扑图 |
| `aiops uninstall` | 卸载 aiops-cli（移除全局命令） |
| `aiops uninstall -y` | 跳过确认直接卸载 |

### 查看服务器列表

```bash
$ aiops servers

  服务器列表
  ─────────
┌──────┬──────────────┬────────────────┬──────┬────────┬──────────┬─────────────────────────────────────┐
│ 序号 │ 名称         │ 主机地址       │ 端口 │ 用户名 │ 认证方式 │ 关联项目                            │
├──────┼──────────────┼────────────────┼──────┼────────┼──────────┼─────────────────────────────────────┤
│ 1    │ 生产服务器   │ 192.168.1.100  │ 22   │ root   │ 密钥     │ web(商城前端Web), api(商城后端API)  │
│ 2    │ 测试服务器   │ 192.168.1.101 │ 22   │ root   │ 密钥     │ web(商城前端Web), api(商城后端API)  │
└──────┴──────────────┴────────────────┴──────┴────────┴──────────┴─────────────────────────────────────┘
ℹ 共 2 台服务器
```

### 查看项目列表

```bash
$ aiops projects

  项目列表
  ────────
┌──────┬──────────┬──────────────┬──────┬──────────────┬───────────────────────────┬──────────────────────────┐
│ 序号 │ 项目名称 │ 描述         │ 类型 │ 目标服务器   │ 远程路径                  │ 编译命令                 │
├──────┼──────────┼──────────────┼──────┼──────────────┼───────────────────────────┼──────────────────────────┤
│ 1    │ web      │ 商城前端Web  │ 前端 │ 生产服务器   │ /opt/apps/web             │ npm run build            │
│ 2    │ api      │ 商城后端API  │ 后端 │ 生产服务器   │ /opt/apps/api             │ mvn clean package ...    │
│ 3    │ web      │ 商城前端Web  │ 前端 │ 测试服务器   │ /opt/apps/web             │ npm run build            │
│ 4    │ api      │ 商城后端API  │ 后端 │ 测试服务器   │ /opt/apps/api             │ mvn clean package ...    │
└──────┴──────────┴──────────────┴──────┴──────────────┴───────────────────────────┴──────────────────────────┘
ℹ 共 4 个项目
```

### 查看服务器状态

```bash
# 交互式选择服务器
aiops status

# 查看指定服务器
aiops status -s "生产服务器"

# 查看所有服务器
aiops status -a
```

输出示例：

```
$ aiops status -s "生产服务器"

  服务器运行状态
  ──────────────────

  生产服务器 - 运行状态
  ──────────────────────────────────
  CPU 使用率:    12.3%
  内存使用率:    45.6% (3.65GB / 8.00GB)
  可用内存:      4.35GB
  磁盘使用率:    62% (31G / 50G)
  可用空间:      17G
  网络接口:      eth0
  接收流量:      1.23GB
  发送流量:      856.42MB
  系统负载:      0.45, 0.32, 0.28
  ──────────────────────────────────

ℹ 共查看 1 台服务器
```

### 服务器巡检

```bash
# 交互式选择服务器
aiops inspect

# 巡检指定服务器
aiops inspect -s "生产服务器"

# 巡检多台服务器（逗号分隔）
aiops inspect -s "生产服务器,测试服务器"

# 巡检所有服务器
aiops inspect -a
```

输出示例：

```
$ aiops inspect -s "生产服务器"

  AIOps 服务器巡检
  ──────────────────

ℹ 将巡检 1 台服务器

→ 正在巡检 生产服务器 (192.168.1.100)...
✓ 生产服务器 巡检完成

  生产服务器 - 服务器巡检报告
  ════════════════════════════════════════

  📋 基础信息
  ──────────────────────────────────
  主机名:      prod-server
  操作系统:    Ubuntu 22.04.3 LTS
  内核版本:    5.15.0-91-generic
  运行时间:    up 15 days, 3 hours
  CPU 核心:    4 核

  💻 CPU 状态
  ──────────────────────────────────
  使用率:      ✓ 45.2%
  系统负载:    1min=0.85, 5min=0.92, 15min=1.05

  🧠 内存状态
  ──────────────────────────────────
  使用率:      ✓ 62.3% (4.98GB / 8.00GB)
  可用内存:    3.02GB

  💾 磁盘状态
  ──────────────────────────────────
  /dev/vda1
    大小: 50G, 已用: 31G, 可用: 17G
    使用率: ✓ 62%

  ⚙️  进程信息
  ──────────────────────────────────
  总进程数:    156

  CPU 占用 TOP 5:
    1. PID 1234 - CPU: 12.5% - java -jar app.jar
    2. PID 5678 - CPU: 8.3% - nginx: worker process
    ...

  🔌 端口监听
  ──────────────────────────────────
  监听端口数:  12
  常用端口:
    - 端口 22 (sshd)
    - 端口 80 (nginx)
    - 端口 443 (nginx)
    - 端口 8080 (java)
    ...

  🔧 关键服务状态
  ──────────────────────────────────
  ✓ sshd: running
  ✓ nginx: running
  ○ docker: inactive
  ...

  ════════════════════════════════════════

ℹ 巡检报告已保存: logs/aiops-inspect-生产服务器-2026-06-15T14-30-25.txt
✓ 巡检完成! 共巡检 1/1 台服务器
```

### 卸载

```bash
# 交互式卸载（会确认是否清理本地配置和日志）
aiops uninstall

# 静默卸载（跳过确认）
aiops uninstall -y
```

## 配置文件

`aiops init` 会在当前目录生成 `aiops.config.yaml`，格式如下：

```yaml
# 服务器列表（每台服务器内嵌可部署项目）
servers:
  - name: "生产服务器"             # 服务器名称（唯一标识）
    host: "192.168.1.100"         # 主机地址
    port: 22                      # SSH 端口
    username: "root"              # SSH 用户名
    keyFile: "~/.ssh/id_rsa"      # SSH 密钥文件路径（推荐）
    # password: "your_pwd"        # 或使用密码认证（密钥失败时自动回退）
    projects:
      - name: "web"               # 项目名称（关联全局 projects）
        remotePath: "/opt/apps/web"   # 该服务器的部署路径
        desc: "商城前端Web"           # 项目描述
      - name: "api"
        remotePath: "/opt/apps/api"
        desc: "商城后端API"

# 全局项目定义（构建、来源等公共配置，可被多台服务器复用）
# 服务器 projects 中的 name 会匹配这里的配置，合并 build/source/postDeploy 信息
projects:
  - name: "web"
    type: "frontend"                       # 类型: frontend / backend
    source:
      localPath: "./dist"                  # 本地产物路径
      gitRepo: "https://git.example.com/web.git"
    build:
      installCmd: "npm install"            # 安装依赖命令
      buildCmd: "npm run build"            # 编译命令
      outputDir: "dist"                    # 编译输出目录
    postDeploy: "bash start.sh restart"    # 部署后执行命令

  - name: "api"
    type: "backend"
    source:
      localPath: "./target"
      gitRepo: "https://git.example.com/api.git"
    build:
      buildCmd: "mvn clean package -DskipTests"
      outputDir: "target"
    postDeploy: "bash start.sh restart"
    # 全局健康检查配置（可选）
    # 注意：可以在服务器级别的 projects 中覆盖此配置
    healthCheck:
      enabled: true                    # 是否启用健康检查
      endpoint: "http://localhost:8080/actuator/health"  # 健康检查端点
      interval: 5                      # 检查间隔(秒), 默认5秒
      timeout: 300                     # 超时时间(秒), 默认300秒
      expectedStatus: 200              # 期望的HTTP状态码, 默认200
```

### 配置字段说明

**服务器 (servers)**

| 字段 | 必填 | 说明 |
|------|------|------|
| `name` | 是 | 服务器名称，用于交互选择 |
| `host` | 是 | 服务器 IP 或域名 |
| `port` | 否 | SSH 端口，默认 `22` |
| `username` | 是 | SSH 登录用户名 |
| `keyFile` | 否 | SSH 私钥文件路径，支持 `~` 展开 |
| `password` | 否 | SSH 密码（与 keyFile 二选一，密钥失败时自动回退密码输入） |
| `projects` | 否 | 该服务器可部署的项目列表 |

**服务器项目 (servers[].projects)**

| 字段 | 必填 | 说明 |
|------|------|------|
| `name` | 是 | 项目名称，关联全局 `projects` 中的 `name` |
| `remotePath` | 是 | 该服务器的远程部署路径 |
| `desc` | 否 | 项目描述 |
| `healthCheck` | 否 | 服务器级别的健康检查配置（会覆盖全局配置） |

**全局项目 (projects)**

| 字段 | 必填 | 说明 |
|------|------|------|
| `name` | 是 | 项目名称 |
| `type` | 是 | 项目类型：`frontend` 或 `backend` |
| `source.localPath` | 否 | 本地部署产物路径 |
| `source.gitRepo` | 否 | Git 仓库地址 |
| `build.installCmd` | 否 | 安装依赖命令（前端常用） |
| `build.buildCmd` | 否 | 编译命令 |
| `build.outputDir` | 否 | 编译输出目录 |
| `postDeploy` | 否 | 部署完成后执行的远程命令 |
| `healthCheck` | 否 | 健康检查配置（可在服务器级别覆盖） |

## 部署流程

```
aiops deploy
     │
     ▼
┌─────────────────────┐
│ 1. 选择服务器        │ ← 可随时退出
└────────┬────────────┘
         ▼
┌─────────────────────┐
│ 2. 选择项目          │ ← 显示项目描述，可退出
└────────┬────────────┘
         ▼
┌─────────────────────┐
│ 3. 选择来源          │ ← 本地代码 / Git 仓库 / 退出
└────────┬────────────┘
         ▼
┌─────────────────────────────────┐
│ 4. 本地路径 → 文件选择 → 远程路径 │ ← 智能过滤（前端 dist / 后端 jar）
└────────┬────────────────────────┘
         ▼
┌─────────────────────┐
│ 5. 确认部署          │ ← 展示部署摘要
└────────┬────────────┘
         ▼
┌──────────────────────────────────────────────┐
│ SSH 连接 → 备份旧版本 → 上传文件 → 执行命令   │
└────────┬─────────────────────────────────────┘
         ▼
┌─────────────────────┐
│ 6. 健康检查          │ ← 如果配置了 healthCheck
└────────┬────────────┘
         ▼
┌─────────────────────┐
│ 7. 清理临时文件      │ ← 询问是否删除克隆/暂存目录
└─────────────────────┘
```

### 批量部署流程

```
aiops multi-deploy
     │
     ▼
┌─────────────────────┐
│ 1. 选择服务器        │ ← 可随时退出
└────────┬────────────┘
         ▼
┌─────────────────────────────┐
│ 2. 选择项目分组（按名称归类） │ ← 只显示有多个实例的项目
└────────┬────────────────────┘
         ▼
┌─────────────────────────────┐
│ 3. 勾选目标路径（默认全选）  │ ← 选择要部署的实例
└────────┬────────────────────┘
         ▼
┌─────────────────────────────┐
│ 4. 选择来源 / 编译 / 文件    │ ← 只操作一次，复用所有目标
└────────┬────────────────────┘
         ▼
┌──────────────────────────────────────────────────┐
│ SSH 连接 → 并行备份 + 上传到所有目标 → 执行命令 │
└────────┬─────────────────────────────────────────┘
         ▼
┌─────────────────────┐
│ 5. 汇总结果 + 清理    │ ← 显示成功/失败数量
└─────────────────────┘
```

## 健康检查

部署完成后，系统会自动执行健康检查（如果配置了 `healthCheck`）。健康检查会每隔指定时间检查一次服务状态，直到成功或超时。

### 配置示例

#### 全局配置

```yaml
projects:
  - name: "api"
    type: "backend"
    # ... 其他配置 ...
    healthCheck:
      enabled: true
      endpoint: "http://localhost:8080/actuator/health"
      interval: 5        # 每5秒检查一次
      timeout: 300       # 最长等待300秒（5分钟）
      expectedStatus: 200
```

#### 服务器级别配置（推荐）

```yaml
servers:
  - name: "生产服务器"
    host: "192.168.1.100"
    projects:
      - name: "api"
        remotePath: "/opt/apps/api"
        # 服务器级别的健康检查（覆盖全局配置）
        healthCheck:
          enabled: true
          endpoint: "http://localhost:8081/actuator/health"
          interval: 5
          timeout: 300
          expectedStatus: 200
```

### 配置字段

| 字段 | 默认值 | 说明 |
|------|--------|------|
| `enabled` | `false` | 是否启用健康检查 |
| `endpoint` | - | 健康检查 HTTP 端点（必填） |
| `interval` | `5` | 检查间隔（秒） |
| `timeout` | `300` | 超时时间（秒） |
| `expectedStatus` | `200` | 期望的 HTTP 状态码 |

### 配置优先级

1. **服务器级别配置** (最高优先级)
2. **全局项目配置**
3. **无配置** (跳过健康检查)

### 执行逻辑

- 部署命令执行完成后开始健康检查
- 每隔 `interval` 秒检查一次
- 如果 HTTP 状态码等于 `expectedStatus`，检查通过
- 如果超过 `timeout` 秒仍未成功，检查超时
- 健康检查失败不会阻止部署完成，只会显示警告

### 输出示例

```
→ 开始健康检查: http://localhost:8080/actuator/health
ℹ 检查间隔: 5秒, 超时时间: 300秒, 最大尝试次数: 60
✓ 健康检查通过! HTTP 200 (尝试 3 次, 耗时 15秒)
```

## 项目结构

```
aiops-cli/
├── bin/
│   └── aiops.js                # CLI 入口文件
├── src/
│   ├── index.js                # 命令注册（commander）
│   ├── commands/
│   │   ├── deploy.js           # deploy 命令 - 交互式部署
│   │   ├── deploy-init.js      # deploy-init 命令 - 远程部署初始化
│   │   ├── multi-deploy.js     # multi-deploy 命令 - 批量部署
│   │   ├── init.js             # init 命令 - 生配置模板
│   │   ├── projects.js         # projects 命令 - 项目列表
│   │   ├── servers.js          # servers 命令 - 服务器列表
│   │   ├── status.js           # status 命令 - 服务器运行状态
│   │   ├── inspect.js          # inspect 命令 - 服务器全面巡检
│   │   ├── topology.js         # topology 命令 - 部署拓扑图
│   │   └── uninstall.js        # uninstall 命令 - 卸载工具
│   ├── lib/
│   │   ├── builder.js          # 本地编译（npm/mvn/gradle）
│   │   ├── config.js           # YAML 配置加载与解析
│   │   ├── logger.js           # 终端日志 + 文件日志
│   │   └── ssh.js              # SSH 连接、远程执行、SFTP 上传
│   └── prompts/
│       ├── deploy.js           # deploy 交互式问题定义（inquirer）
│       └── multi-deploy.js     # multi-deploy 交互式问题定义
├── templates/
│   ├── aiops.config.yaml       # 配置文件模板
│   ├── bootstrap.yaml          # Spring Cloud 配置模板
│   └── start.sh                # 启动脚本模板
└── package.json
```

## 技术栈

| 依赖 | 用途 |
|------|------|
| [commander](https://github.com/tj/commander.js) | CLI 命令解析与帮助信息 |
| [inquirer](https://github.com/SBoudrias/Inquirer.js) | 交互式终端选择 |
| [ssh2](https://github.com/mscdex/ssh2) | SSH 远程连接与命令执行 |
| [js-yaml](https://github.com/nodeca/js-yaml) | YAML 配置文件解析 |
| [chalk](https://github.com/chalk/chalk) | 终端彩色输出 |
| [ora](https://github.com/sindresorhus/ora) | 加载动画 |
| [cli-table3](https://github.com/cli-table/cli-table3) | 表格展示 |

## 环境要求

- Node.js >= 18
- 目标服务器需要开启 SSH 服务
- 本地需要配置 SSH 密钥或提供密码

## 开发调试

```bash
# 开启调试日志
DEBUG=1 aiops deploy

# 本地开发（无需 npm link，直接运行）
node bin/aiops.js --help
node bin/aiops.js servers
node bin/aiops.js projects
```

## License

MIT
