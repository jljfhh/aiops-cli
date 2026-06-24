import Table from 'cli-table3';
import chalk from 'chalk';
import { loadConfig, getProjectsByServer } from '../lib/config.js';
import { logger } from '../lib/logger.js';

export function projectsCommand(options = {}) {
  const config = loadConfig();

  // 汇总所有服务器的项目
  let allProjects = [];

  if (options.server) {
    // 按服务器过滤
    allProjects = getProjectsByServer(config, options.server);
    if (allProjects.length === 0) {
      logger.warn(`服务器 "${options.server}" 下没有配置任何项目`);
      return;
    }
  } else {
    // 汇总所有服务器
    for (const server of config.servers) {
      const projects = getProjectsByServer(config, server.name);
      allProjects.push(...projects);
    }
  }

  // 按项目名称过滤
  if (options.name) {
    allProjects = allProjects.filter((p) => p.name === options.name);
    if (allProjects.length === 0) {
      logger.warn(`没有找到名称为 "${options.name}" 的项目`);
      return;
    }
  }

  if (allProjects.length === 0) {
    logger.warn('未配置任何项目，请在 aiops.config.yaml 的 servers[].projects 中添加项目');
    return;
  }

  logger.title('项目列表');
  console.log();

  const table = new Table({
    head: [
      chalk.white.bold('序号'),
      chalk.white.bold('项目名称'),
      chalk.white.bold('描述'),
      chalk.white.bold('类型'),
      chalk.white.bold('目标服务器'),
      chalk.white.bold('远程路径'),
      chalk.white.bold('编译命令'),
    ],
    colWidths: [6, 24, 20, 8, 18, 45, 25],
    style: { 'padding-left': 1, 'padding-right': 1 },
  });

  allProjects.forEach((project, index) => {
    const typeColor = project.type === 'frontend' ? chalk.blue : chalk.magenta;
    const buildCmd = project.build?.buildCmd || chalk.gray('无');

    table.push([
      chalk.cyan(index + 1),
      project.name,
      chalk.gray(project.desc || '-'),
      typeColor(project.type === 'frontend' ? '前端' : project.type === 'backend' ? '后端' : project.type),
      project.serverRef || '-',
      project.remotePath || '-',
      buildCmd,
    ]);
  });

  console.log(table.toString());
  console.log();
  logger.info(`共 ${allProjects.length} 个项目`);
}
