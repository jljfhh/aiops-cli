import Table from 'cli-table3';
import chalk from 'chalk';
import { loadConfig, getProjectsByServer } from '../lib/config.js';
import { logger } from '../lib/logger.js';

export function serversCommand() {
  const config = loadConfig();

  if (config.servers.length === 0) {
    logger.warn('未配置任何服务器，请在 aiops.config.yaml 中添加服务器信息');
    return;
  }

  logger.title('服务器列表');
  console.log();

  const table = new Table({
    head: [
      chalk.white.bold('序号'),
      chalk.white.bold('名称'),
      chalk.white.bold('主机地址'),
      chalk.white.bold('端口'),
      chalk.white.bold('用户名'),
      chalk.white.bold('认证方式'),
      chalk.white.bold('关联项目'),
    ],
    colWidths: [6, 20, 18, 8, 12, 14, 35],
    style: { 'padding-left': 1, 'padding-right': 1 },
  });

  config.servers.forEach((server, index) => {
    const authMethod = server.keyFile
      ? chalk.green('密钥')
      : server.password
        ? chalk.yellow('密码')
        : chalk.red('未配置');

    // 获取关联项目
    const projects = getProjectsByServer(config, server.name);
    const projectList = projects.length > 0
      ? projects.map((p) => p.desc ? `${p.name}${chalk.gray(`(${p.desc})`)}` : p.name).join(', ')
      : chalk.gray('无');

    table.push([
      chalk.cyan(index + 1),
      server.name,
      server.host,
      server.port || 22,
      server.username,
      authMethod,
      projectList,
    ]);
  });

  console.log(table.toString());
  console.log();
  logger.info(`共 ${config.servers.length} 台服务器`);
}
