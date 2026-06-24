import inquirer from 'inquirer';
import chalk from 'chalk';
import { loadConfig } from '../lib/config.js';
import { createSSHConnection, execRemote, closeConnection } from '../lib/ssh.js';
import { logger } from '../lib/logger.js';

/**
 * 格式化字节大小
 */
function formatBytes(bytes) {
  if (bytes === 0) return '0B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return (bytes / Math.pow(k, i)).toFixed(2) + sizes[i];
}

/**
 * 格式化百分比
 */
function formatPercent(value) {
  const num = parseFloat(value);
  if (isNaN(num)) return 'N/A';
  return num.toFixed(1) + '%';
}

/**
 * 获取服务器运行状态
 */
async function getServerStatus(conn) {
  const status = {};

  // CPU 使用率
  const cpuResult = await execRemote(conn, "top -bn1 | grep 'Cpu(s)' | awk '{print $2}'", { silent: true });
  status.cpuUsage = formatPercent(cpuResult.stdout.trim());

  // 内存信息
  const memResult = await execRemote(conn, 'free -b | grep Mem', { silent: true });
  if (memResult.stdout) {
    const parts = memResult.stdout.trim().split(/\s+/);
    const total = parseInt(parts[1]);
    const used = parseInt(parts[2]);
    const free = parseInt(parts[3]);
    status.memory = {
      total: formatBytes(total),
      used: formatBytes(used),
      free: formatBytes(free),
      usage: formatPercent((used / total) * 100),
    };
  }

  // 磁盘信息
  const diskResult = await execRemote(conn, "df -h / | tail -1", { silent: true });
  if (diskResult.stdout) {
    const parts = diskResult.stdout.trim().split(/\s+/);
    status.disk = {
      filesystem: parts[0],
      size: parts[1],
      used: parts[2],
      available: parts[3],
      usage: parts[4],
    };
  }

  // 网络流量（获取主要网卡）
  const netResult = await execRemote(conn, "cat /proc/net/dev | grep -v lo | tail -n +3 | head -1", { silent: true });
  if (netResult.stdout) {
    const parts = netResult.stdout.trim().split(/\s+/);
    const interfaceName = parts[0].replace(':', '');
    const rxBytes = parseInt(parts[1]);
    const txBytes = parseInt(parts[9]);
    status.network = {
      interface: interfaceName,
      rx: formatBytes(rxBytes),
      tx: formatBytes(txBytes),
    };
  }

  // 系统负载
  const loadResult = await execRemote(conn, 'uptime', { silent: true });
  if (loadResult.stdout) {
    const match = loadResult.stdout.match(/load average[s]?:\s*(.+)/i);
    if (match) {
      status.loadAverage = match[1].trim();
    }
  }

  return status;
}

/**
 * 显示服务器状态
 */
function displayStatus(serverName, status) {
  console.log();
  console.log(chalk.bold.cyan(`  ${serverName} - 运行状态`));
  console.log(chalk.gray('  ──────────────────────────────────'));

  // CPU
  console.log(`  ${chalk.white('CPU 使用率:')}    ${status.cpuUsage}`);

  // 内存
  if (status.memory) {
    console.log(`  ${chalk.white('内存使用率:')}    ${status.memory.usage} ${chalk.gray(`(${status.memory.used} / ${status.memory.total})`)}`);
    console.log(`  ${chalk.white('可用内存:')}      ${status.memory.free}`);
  }

  // 磁盘
  if (status.disk) {
    console.log(`  ${chalk.white('磁盘使用率:')}    ${status.disk.usage} ${chalk.gray(`(${status.disk.used} / ${status.disk.size})`)}`);
    console.log(`  ${chalk.white('可用空间:')}      ${status.disk.available}`);
  }

  // 网络
  if (status.network) {
    console.log(`  ${chalk.white('网络接口:')}      ${status.network.interface}`);
    console.log(`  ${chalk.white('接收流量:')}      ${status.network.rx}`);
    console.log(`  ${chalk.white('发送流量:')}      ${status.network.tx}`);
  }

  // 负载
  if (status.loadAverage) {
    console.log(`  ${chalk.white('系统负载:')}      ${status.loadAverage}`);
  }

  console.log(chalk.gray('  ──────────────────────────────────'));
}

export async function statusCommand(options) {
  const config = loadConfig();

  if (config.servers.length === 0) {
    logger.warn('未配置任何服务器，请在 aiops.config.yaml 中添加服务器信息');
    return;
  }

  let selectedServers = [];

  if (options.server) {
    // 按名称过滤
    const server = config.servers.find((s) => s.name === options.server);
    if (!server) {
      logger.error(`未找到服务器: ${options.server}`);
      return;
    }
    selectedServers = [server];
  } else if (options.all) {
    // 查看所有服务器
    selectedServers = config.servers;
  } else {
    // 交互式选择
    const { server } = await inquirer.prompt([
      {
        type: 'select',
        name: 'server',
        message: '请选择要查看状态的服务器:',
        choices: [
          ...config.servers.map((s) => ({
            name: `${s.name} ${chalk.gray(`(${s.host}:${s.port || 22})`)}`,
            value: s,
          })),
          new inquirer.Separator(),
          { name: chalk.cyan('查看所有服务器'), value: '__ALL__' },
          { name: chalk.red('退出'), value: '__EXIT__' },
        ],
      },
    ]);

    if (server === '__EXIT__') {
      return;
    }

    if (server === '__ALL__') {
      selectedServers = config.servers;
    } else {
      selectedServers = [server];
    }
  }

  logger.title('服务器运行状态');

  for (const server of selectedServers) {
    const spinner = logger.spinner(`正在连接 ${server.name} (${server.host})...`);
    spinner.start();

    try {
      const conn = await createSSHConnection(server);
      spinner.text = `正在获取 ${server.name} 运行状态...`;

      const status = await getServerStatus(conn);
      spinner.stop();

      displayStatus(server.name, status);

      closeConnection(conn);
    } catch (err) {
      spinner.stop();
      logger.error(`获取 ${server.name} 状态失败: ${err.message}`);
    }
  }

  console.log();
  logger.info(`共查看 ${selectedServers.length} 台服务器`);
}
