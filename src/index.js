import { Command } from 'commander';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
import { initCommand } from './commands/init.js';
import { deployInitCommand } from './commands/deploy-init.js';
import { serversCommand } from './commands/servers.js';
import { projectsCommand } from './commands/projects.js';
import { deployCommand } from './commands/deploy.js';
import { multiDeployCommand } from './commands/multi-deploy.js';
import { uninstallCommand } from './commands/uninstall.js';
import { topologyCommand } from './commands/topology.js';
import { statusCommand } from './commands/status.js';
import { inspectCommand } from './commands/inspect.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 读取 package.json 版本号
const pkgPath = path.resolve(__dirname, '../package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));

const program = new Command();

program
  .name('aiops')
  .description('AIOps 智能部署 CLI 工具\n\n  支持交互式选择部署服务器、项目、来源和编译方式，通过 SSH 远程执行部署。')
  .version(pkg.version, '-v, --version', '显示版本号')
  .helpOption('-h, --help', '显示帮助信息');

// deploy 命令
program
  .command('deploy')
  .description('启动交互式部署流程（选择服务器 → 项目 → 来源 → 编译）')
  .option('-p, --path <path>', '指定部署文件路径（跳过来源选择和编译，直接上传）')
  .option('-r, --remote <path>', '指定远程部署目录（覆盖配置文件中的 remotePath）')
  .action(async (options) => {
    await deployCommand(options);
  });

// multi-deploy 命令
program
  .command('multi-deploy')
  .description('批量部署同一项目的多个实例到单台服务器（选择服务器 → 项目 → 目标路径 → 并行部署）')
  .option('-p, --path <path>', '指定部署文件路径（跳过来源选择和编译，直接上传）')
  .action(async (options) => {
    await multiDeployCommand(options);
  });

// init 命令
program
  .command('init')
  .description('在当前目录生成配置文件模板 (aiops.config.yaml)')
  .action(async () => {
    await initCommand();
  });

// deploy-init 命令
program
  .command('deploy-init')
  .alias('di')
  .description('远程部署初始化（通过 SSH 部署 jar、start.sh 和 bootstrap.yaml 到远程服务器）')
  .action(async () => {
    await deployInitCommand();
  });

// servers 命令
program
  .command('servers')
  .description('查看已配置的服务器列表')
  .action(() => {
    serversCommand();
  });

// projects 命令
program
  .command('projects')
  .description('查看已配置的项目列表')
  .option('-s, --server <name>', '按服务器名称过滤项目')
  .option('-n, --name <name>', '按项目名称过滤')
  .action((options) => {
    projectsCommand(options);
  });

// topology 命令
program
  .command('topology')
  .alias('topo')
  .description('展示服务器部署拓扑图')
  .option('-s, --server <name>', '按服务器名称过滤')
  .option('-n, --name <name>', '按项目名称过滤')
  .option('-m, --mermaid', '使用 Mermaid 生成可视化拓扑图（HTML 文件）')
  .action(async (options) => {
    await topologyCommand(options);
  });

// status 命令
program
  .command('status')
  .description('查看服务器运行状态(CPU、内存、磁盘、网络)')
  .option('-s, --server <name>', '指定服务器名称')
  .option('-a, --all', '查看所有服务器')
  .action(async (options) => {
    await statusCommand(options);
  });

// inspect 命令
program
  .command('inspect')
  .description('服务器全面巡检(系统信息、进程、端口、服务状态、错误日志)')
  .option('-s, --server <name>', '指定要巡检的服务器名称(多个用逗号分隔)')
  .option('-a, --all', '巡检所有服务器')
  .action(async (options) => {
    await inspectCommand(options);
  });

// uninstall 命令
program
  .command('uninstall')
  .description('卸载 aiops-cli 工具（移除全局命令和配置）')
  .option('-y, --yes', '跳过确认直接卸载')
  .action(async (options) => {
    await uninstallCommand(options);
  });

// 解析命令行参数
program.parse(process.argv);

// 如果没有输入任何命令，显示帮助
if (!process.argv.slice(2).length) {
  program.outputHelp();
}
