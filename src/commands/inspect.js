import inquirer from 'inquirer';
import chalk from 'chalk';
import fs from 'fs';
import path from 'path';
import { loadConfig } from '../lib/config.js';
import { createSSHConnection, execRemote, closeConnection } from '../lib/ssh.js';
import { logger, initFileLogger, closeFileLogger } from '../lib/logger.js';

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
 * 获取状态图标
 */
function getStatusIcon(value, threshold) {
  if (value === 'N/A') return chalk.gray('?');
  const num = parseFloat(value);
  if (num < threshold) return chalk.green('✓');
  if (num < threshold * 1.2) return chalk.yellow('⚠');
  return chalk.red('✗');
}

/**
 * 收集系统基础信息
 */
async function collectSystemInfo(conn) {
  const info = {};

  // 主机名
  const hostnameResult = await execRemote(conn, 'hostname', { silent: true });
  info.hostname = hostnameResult.stdout.trim();

  // 操作系统
  const osResult = await execRemote(conn, 'cat /etc/os-release | grep PRETTY_NAME | cut -d"=" -f2', { silent: true });
  info.os = osResult.stdout.trim().replace(/"/g, '');

  // 内核版本
  const kernelResult = await execRemote(conn, 'uname -r', { silent: true });
  info.kernel = kernelResult.stdout.trim();

  // 系统运行时间
  const uptimeResult = await execRemote(conn, 'uptime -p', { silent: true });
  info.uptime = uptimeResult.stdout.trim();

  // CPU 核心数
  const cpuResult = await execRemote(conn, 'nproc', { silent: true });
  info.cpuCores = parseInt(cpuResult.stdout.trim());

  return info;
}

/**
 * 收集 CPU 信息
 */
async function collectCPUInfo(conn) {
  const cpu = {};

  // CPU 使用率
  const usageResult = await execRemote(conn, "top -bn1 | grep 'Cpu(s)' | awk '{print $2}'", { silent: true });
  cpu.usage = formatPercent(usageResult.stdout.trim());

  // 负载
  const loadResult = await execRemote(conn, 'cat /proc/loadavg', { silent: true });
  if (loadResult.stdout) {
    const parts = loadResult.stdout.trim().split(/\s+/);
    cpu.loadAverage = {
      '1分钟': parts[0],
      '5分钟': parts[1],
      '15分钟': parts[2],
    };
  }

  return cpu;
}

/**
 * 收集内存信息
 */
async function collectMemoryInfo(conn) {
  const memResult = await execRemote(conn, 'free -b | grep Mem', { silent: true });
  if (!memResult.stdout) return null;

  const parts = memResult.stdout.trim().split(/\s+/);
  const total = parseInt(parts[1]);
  const used = parseInt(parts[2]);
  const free = parseInt(parts[3]);

  return {
    total: formatBytes(total),
    used: formatBytes(used),
    free: formatBytes(free),
    usage: formatPercent((used / total) * 100),
    usagePercent: (used / total) * 100,
  };
}

/**
 * 收集磁盘信息
 */
async function collectDiskInfo(conn) {
  const diskResult = await execRemote(conn, "df -h | grep -v 'Filesystem' | grep -v 'tmpfs' | grep -v 'devtmpfs'", { silent: true });
  if (!diskResult.stdout) return [];

  const lines = diskResult.stdout.trim().split('\n');
  const disks = [];

  for (const line of lines) {
    const parts = line.trim().split(/\s+/);
    if (parts.length >= 5) {
      disks.push({
        filesystem: parts[0],
        size: parts[1],
        used: parts[2],
        available: parts[3],
        usage: parts[4],
        usagePercent: parseFloat(parts[4]),
      });
    }
  }

  return disks;
}

/**
 * 收集进程信息
 */
async function collectProcessInfo(conn) {
  const process = {};

  // 总进程数
  const countResult = await execRemote(conn, 'ps aux | wc -l', { silent: true });
  process.total = parseInt(countResult.stdout.trim());

  // CPU 占用 TOP 5
  const cpuTopResult = await execRemote(conn, 'ps aux --sort=-%cpu | head -6 | tail -5', { silent: true });
  process.topCPU = parseProcessList(cpuTopResult.stdout);

  // 内存占用 TOP 5
  const memTopResult = await execRemote(conn, 'ps aux --sort=-%mem | head -6 | tail -5', { silent: true });
  process.topMemory = parseProcessList(memTopResult.stdout);

  return process;
}

/**
 * 解析进程列表
 */
function parseProcessList(output) {
  if (!output) return [];
  
  const lines = output.trim().split('\n');
  return lines.map(line => {
    const parts = line.trim().split(/\s+/);
    if (parts.length >= 11) {
      return {
        user: parts[0],
        pid: parts[1],
        cpu: parts[2],
        memory: parts[3],
        command: parts.slice(10).join(' '),
      };
    }
    return null;
  }).filter(Boolean);
}

/**
 * 收集端口信息
 */
async function collectPortInfo(conn) {
  const portResult = await execRemote(conn, 'netstat -tlnp 2>/dev/null | grep LISTEN | wc -l', { silent: true });
  const count = parseInt(portResult.stdout.trim());

  // 获取常用端口
  const commonPortsResult = await execRemote(conn, 'netstat -tlnp 2>/dev/null | grep LISTEN | head -20', { silent: true });
  const ports = parsePortList(commonPortsResult.stdout);

  return {
    total: count,
    listening: ports,
  };
}

/**
 * 解析端口列表
 */
function parsePortList(output) {
  if (!output) return [];
  
  const lines = output.trim().split('\n');
  return lines.map(line => {
    const parts = line.trim().split(/\s+/);
    if (parts.length >= 7) {
      const address = parts[3];
      const port = address.split(':').pop();
      const process = parts[6];
      return { port, process };
    }
    return null;
  }).filter(Boolean);
}

/**
 * 收集网络信息
 */
async function collectNetworkInfo(conn) {
  const netResult = await execRemote(conn, "cat /proc/net/dev | grep -v lo | grep -v 'Inter' | grep -v 'face'", { silent: true });
  if (!netResult.stdout) return null;

  const lines = netResult.stdout.trim().split('\n');
  const interfaces = [];

  for (const line of lines) {
    const parts = line.trim().split(/\s+/);
    if (parts.length >= 10) {
      const name = parts[0].replace(':', '');
      const rxBytes = parseInt(parts[1]);
      const txBytes = parseInt(parts[9]);
      interfaces.push({
        name,
        rx: formatBytes(rxBytes),
        tx: formatBytes(txBytes),
      });
    }
  }

  return interfaces;
}

/**
 * 检查关键服务状态
 */
async function checkServices(conn) {
  const services = ['sshd', 'nginx', 'docker', 'mysql', 'postgresql', 'redis'];
  const status = [];

  for (const service of services) {
    const result = await execRemote(conn, `systemctl is-active ${service} 2>/dev/null`, { silent: true });
    const isActive = result.stdout.trim() === 'active';
    status.push({
      name: service,
      status: isActive ? 'running' : 'inactive',
    });
  }

  return status;
}

/**
 * 检查最近错误日志
 */
async function checkErrorLogs(conn) {
  const errors = {};

  // 系统日志中的错误
  const syslogResult = await execRemote(conn, 'journalctl -p err --since "1 hour ago" --no-pager | tail -20', { silent: true });
  errors.recent = syslogResult.stdout.trim();

  // dmesg 中的错误
  const dmesgResult = await execRemote(conn, 'dmesg | grep -i "error\\|fail\\|critical" | tail -10', { silent: true });
  errors.dmesg = dmesgResult.stdout.trim();

  return errors;
}

/**
 * 显示巡检报告
 */
function displayInspectionReport(serverName, report) {
  console.log();
  console.log(chalk.bold.cyan(`  ${serverName} - 服务器巡检报告`));
  console.log(chalk.gray('  ════════════════════════════════════════'));
  console.log();

  // 基础信息
  console.log(chalk.bold.white('  📋 基础信息'));
  console.log(chalk.gray('  ──────────────────────────────────'));
  console.log(`  主机名:      ${report.info.hostname}`);
  console.log(`  操作系统:    ${report.info.os}`);
  console.log(`  内核版本:    ${report.info.kernel}`);
  console.log(`  运行时间:    ${report.info.uptime}`);
  console.log(`  CPU 核心:    ${report.info.cpuCores} 核`);
  console.log();

  // CPU 状态
  console.log(chalk.bold.white('  💻 CPU 状态'));
  console.log(chalk.gray('  ──────────────────────────────────'));
  console.log(`  使用率:      ${getStatusIcon(report.cpu.usage, 80)} ${report.cpu.usage}`);
  if (report.cpu.loadAverage) {
    console.log(`  系统负载:    1min=${report.cpu.loadAverage['1分钟']}, 5min=${report.cpu.loadAverage['5分钟']}, 15min=${report.cpu.loadAverage['15分钟']}`);
  }
  console.log();

  // 内存状态
  if (report.memory) {
    console.log(chalk.bold.white('  🧠 内存状态'));
    console.log(chalk.gray('  ──────────────────────────────────'));
    console.log(`  使用率:      ${getStatusIcon(report.memory.usage, 80)} ${report.memory.usage} (${report.memory.used} / ${report.memory.total})`);
    console.log(`  可用内存:    ${report.memory.free}`);
    console.log();
  }

  // 磁盘状态
  if (report.disks && report.disks.length > 0) {
    console.log(chalk.bold.white('  💾 磁盘状态'));
    console.log(chalk.gray('  ──────────────────────────────────'));
    for (const disk of report.disks) {
      console.log(`  ${disk.filesystem}`);
      console.log(`    大小: ${disk.size}, 已用: ${disk.used}, 可用: ${disk.available}`);
      console.log(`    使用率: ${getStatusIcon(disk.usage, 80)} ${disk.usage}`);
    }
    console.log();
  }

  // 进程信息
  if (report.process) {
    console.log(chalk.bold.white('  ⚙️  进程信息'));
    console.log(chalk.gray('  ──────────────────────────────────'));
    console.log(`  总进程数:    ${report.process.total}`);
    console.log();
    
    if (report.process.topCPU && report.process.topCPU.length > 0) {
      console.log(chalk.yellow('  CPU 占用 TOP 5:'));
      report.process.topCPU.forEach((p, i) => {
        console.log(`    ${i + 1}. PID ${p.pid} - CPU: ${p.cpu}% - ${p.command}`);
      });
      console.log();
    }

    if (report.process.topMemory && report.process.topMemory.length > 0) {
      console.log(chalk.yellow('  内存占用 TOP 5:'));
      report.process.topMemory.forEach((p, i) => {
        console.log(`    ${i + 1}. PID ${p.pid} - MEM: ${p.memory}% - ${p.command}`);
      });
      console.log();
    }
  }

  // 端口信息
  if (report.ports) {
    console.log(chalk.bold.white('  🔌 端口监听'));
    console.log(chalk.gray('  ──────────────────────────────────'));
    console.log(`  监听端口数:  ${report.ports.total}`);
    if (report.ports.listening && report.ports.listening.length > 0) {
      console.log('  常用端口:');
      report.ports.listening.forEach(p => {
        console.log(`    - 端口 ${p.port} (${p.process})`);
      });
    }
    console.log();
  }

  // 网络信息
  if (report.network && report.network.length > 0) {
    console.log(chalk.bold.white('  🌐 网络接口'));
    console.log(chalk.gray('  ──────────────────────────────────'));
    report.network.forEach(net => {
      console.log(`  ${net.name}: 接收 ${net.rx}, 发送 ${net.tx}`);
    });
    console.log();
  }

  // 服务状态
  if (report.services && report.services.length > 0) {
    console.log(chalk.bold.white('  🔧 关键服务状态'));
    console.log(chalk.gray('  ──────────────────────────────────'));
    report.services.forEach(s => {
      const icon = s.status === 'running' ? chalk.green('✓') : chalk.gray('○');
      console.log(`  ${icon} ${s.name}: ${s.status}`);
    });
    console.log();
  }

  // 错误日志
  if (report.errors) {
    console.log(chalk.bold.white('  ⚠️  最近错误日志'));
    console.log(chalk.gray('  ──────────────────────────────────'));
    if (report.errors.recent) {
      console.log(chalk.yellow('  系统错误 (最近1小时):'));
      console.log(chalk.gray(report.errors.recent.split('\n').slice(0, 5).join('\n')));
    }
    console.log();
  }

  console.log(chalk.gray('  ════════════════════════════════════════'));
}

/**
 * 生成文本报告
 */
function generateTextReport(serverName, report) {
  let text = `服务器巡检报告 - ${serverName}\n`;
  text += `生成时间: ${new Date().toLocaleString()}\n`;
  text += '='.repeat(60) + '\n\n';

  text += `基础信息\n${'-'.repeat(40)}\n`;
  text += `主机名: ${report.info.hostname}\n`;
  text += `操作系统: ${report.info.os}\n`;
  text += `内核版本: ${report.info.kernel}\n`;
  text += `运行时间: ${report.info.uptime}\n`;
  text += `CPU 核心: ${report.info.cpuCores} 核\n\n`;

  text += `CPU 状态\n${'-'.repeat(40)}\n`;
  text += `使用率: ${report.cpu.usage}\n`;
  if (report.cpu.loadAverage) {
    text += `系统负载: 1min=${report.cpu.loadAverage['1分钟']}, 5min=${report.cpu.loadAverage['5分钟']}, 15min=${report.cpu.loadAverage['15分钟']}\n`;
  }
  text += '\n';

  if (report.memory) {
    text += `内存状态\n${'-'.repeat(40)}\n`;
    text += `使用率: ${report.memory.usage} (${report.memory.used} / ${report.memory.total})\n`;
    text += `可用内存: ${report.memory.free}\n\n`;
  }

  if (report.disks && report.disks.length > 0) {
    text += `磁盘状态\n${'-'.repeat(40)}\n`;
    report.disks.forEach(disk => {
      text += `${disk.filesystem}: ${disk.usage} (${disk.used} / ${disk.size})\n`;
    });
    text += '\n';
  }

  if (report.process) {
    text += `进程信息\n${'-'.repeat(40)}\n`;
    text += `总进程数: ${report.process.total}\n\n`;
    
    if (report.process.topCPU && report.process.topCPU.length > 0) {
      text += 'CPU 占用 TOP 5:\n';
      report.process.topCPU.forEach((p, i) => {
        text += `  ${i + 1}. PID ${p.pid} - CPU: ${p.cpu}% - ${p.command}\n`;
      });
      text += '\n';
    }

    if (report.process.topMemory && report.process.topMemory.length > 0) {
      text += '内存占用 TOP 5:\n';
      report.process.topMemory.forEach((p, i) => {
        text += `  ${i + 1}. PID ${p.pid} - MEM: ${p.memory}% - ${p.command}\n`;
      });
      text += '\n';
    }
  }

  if (report.ports) {
    text += `端口监听\n${'-'.repeat(40)}\n`;
    text += `监听端口数: ${report.ports.total}\n`;
    if (report.ports.listening && report.ports.listening.length > 0) {
      text += '常用端口:\n';
      report.ports.listening.forEach(p => {
        text += `  - 端口 ${p.port} (${p.process})\n`;
      });
    }
    text += '\n';
  }

  if (report.network && report.network.length > 0) {
    text += `网络接口\n${'-'.repeat(40)}\n`;
    report.network.forEach(net => {
      text += `${net.name}: 接收 ${net.rx}, 发送 ${net.tx}\n`;
    });
    text += '\n';
  }

  if (report.services && report.services.length > 0) {
    text += `关键服务状态\n${'-'.repeat(40)}\n`;
    report.services.forEach(s => {
      text += `${s.name}: ${s.status}\n`;
    });
    text += '\n';
  }

  if (report.errors) {
    text += `最近错误日志\n${'-'.repeat(40)}\n`;
    if (report.errors.recent) {
      text += '系统错误 (最近1小时):\n';
      text += report.errors.recent.split('\n').slice(0, 5).join('\n') + '\n';
    }
    text += '\n';
  }

  return text;
}

/**
 * 保存巡检报告
 */
function saveReport(serverName, report) {
  const logsDir = path.join(process.cwd(), 'logs');
  if (!fs.existsSync(logsDir)) {
    fs.mkdirSync(logsDir, { recursive: true });
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `aiops-inspect-${serverName}-${timestamp}.txt`;
  const filepath = path.join(logsDir, filename);

  const textReport = generateTextReport(serverName, report);
  fs.writeFileSync(filepath, textReport, 'utf-8');

  return filepath;
}

export async function inspectCommand(options) {
  // 初始化文件日志
  const logPath = initFileLogger();

  logger.title('AIOps 服务器巡检');
  console.log();

  const config = loadConfig();

  if (config.servers.length === 0) {
    logger.error('未配置任何服务器，请先运行 `aiops init` 并编辑配置文件');
    closeFileLogger();
    return;
  }

  let selectedServers = [];

  if (options.server) {
    // 按名称指定服务器
    const serverNames = options.server.split(',').map(s => s.trim());
    for (const name of serverNames) {
      const server = config.servers.find(s => s.name === name);
      if (!server) {
        logger.warn(`未找到服务器: ${name}`);
      } else {
        selectedServers.push(server);
      }
    }
    
    if (selectedServers.length === 0) {
      logger.error('未找到任何指定的服务器');
      closeFileLogger();
      return;
    }
  } else if (options.all) {
    // 所有服务器
    selectedServers = config.servers;
  } else {
    // 交互式选择
    const { server } = await inquirer.prompt([
      {
        type: 'select',
        name: 'server',
        message: '请选择要巡检的服务器:',
        choices: [
          ...config.servers.map((s) => ({
            name: `${s.name} ${chalk.gray(`(${s.host}:${s.port || 22})`)}`,
            value: s,
          })),
          new inquirer.Separator(),
          { name: chalk.cyan('巡检所有服务器'), value: '__ALL__' },
          { name: chalk.red('退出'), value: '__EXIT__' },
        ],
      },
    ]);

    if (server === '__EXIT__') {
      logger.warn('巡检已取消');
      closeFileLogger();
      return;
    }

    selectedServers = server === '__ALL__' ? config.servers : [server];
  }

  logger.info(`将巡检 ${selectedServers.length} 台服务器`);
  console.log();

  const reports = [];

  for (const server of selectedServers) {
    const spinner = logger.spinner(`正在巡检 ${server.name} (${server.host})...`);
    spinner.start();

    try {
      const conn = await createSSHConnection(server);
      spinner.text = `正在收集 ${server.name} 系统信息...`;

      // 收集各项信息
      const [info, cpu, memory, disks, process, ports, network, services, errors] = await Promise.all([
        collectSystemInfo(conn),
        collectCPUInfo(conn),
        collectMemoryInfo(conn),
        collectDiskInfo(conn),
        collectProcessInfo(conn),
        collectPortInfo(conn),
        collectNetworkInfo(conn),
        checkServices(conn),
        checkErrorLogs(conn),
      ]);

      spinner.text = `正在生成 ${server.name} 巡检报告...`;

      const report = {
        info,
        cpu,
        memory,
        disks,
        process,
        ports,
        network,
        services,
        errors,
        timestamp: new Date().toISOString(),
      };

      reports.push({ server: server.name, report });

      spinner.succeed(`${server.name} 巡检完成`);

      // 显示报告
      displayInspectionReport(server.name, report);

      // 保存报告
      const savedPath = saveReport(server.name, report);
      logger.info(`巡检报告已保存: ${savedPath}`);

      closeConnection(conn);
      
      // 如果还有更多服务器,稍作停顿
      if (selectedServers.indexOf(server) < selectedServers.length - 1) {
        console.log();
        logger.info('准备巡检下一台服务器...');
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    } catch (err) {
      spinner.fail(`${server.name} 巡检失败: ${err.message}`);
      logger.error(`错误详情: ${err.message}`);
    }
  }

  // 总结
  console.log();
  logger.success(`巡检完成! 共巡检 ${reports.length}/${selectedServers.length} 台服务器`);
  
  // 关闭文件日志并输出路径
  const savedLogPath = closeFileLogger();
  if (savedLogPath) {
    logger.info(`巡检日志已保存: ${savedLogPath}`);
  }
}
