import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import inquirer from 'inquirer';
import chalk from 'chalk';
import { logger } from '../lib/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * 卸载 aiops-cli 工具
 * - 移除全局 npm link
 * - 可选清理配置文件和日志
 */
export async function uninstallCommand(options = {}) {
  logger.title('卸载 aiops-cli');
  console.log();

  // 如果未使用 -y 参数，先确认
  if (!options.yes) {
    const { confirmed } = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'confirmed',
        message: '确认卸载 aiops-cli？这将移除全局命令。',
        default: false,
      },
    ]);

    if (!confirmed) {
      logger.info('卸载已取消');
      return;
    }
  }

  // 1. 移除全局命令
  logger.step('移除全局命令...');
  try {
    execSync('npm unlink -g aiops-cli', { stdio: 'inherit', shell: true });
    logger.success('全局命令已移除');
  } catch {
    // 可能未全局安装，忽略
    logger.warn('未检测到全局安装，跳过全局移除');
  }

  // 2. 询问是否清理当前目录的配置文件和日志
  const configFiles = [];
  const cwd = process.cwd();

  const configFile = path.join(cwd, 'aiops.config.yaml');
  if (fs.existsSync(configFile)) {
    configFiles.push(configFile);
  }

  const logsDir = path.join(cwd, 'logs');
  if (fs.existsSync(logsDir)) {
    // 只匹配 aiops 相关的日志
    const logFiles = fs.readdirSync(logsDir).filter((f) => f.startsWith('aiops-'));
    if (logFiles.length > 0) {
      configFiles.push(logsDir);
    }
  }

  if (configFiles.length > 0) {
    console.log();
    console.log(chalk.yellow('  检测到以下本地文件:'));
    configFiles.forEach((f) => console.log(chalk.gray(`    - ${f}`)));
    console.log();

    const { cleanLocal } = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'cleanLocal',
        message: '是否同时清理本地配置文件和日志？',
        default: false,
      },
    ]);

    if (cleanLocal) {
      for (const filePath of configFiles) {
        try {
          if (filePath === logsDir) {
            // 仅删除 aiops 相关日志文件
            const logFiles = fs.readdirSync(logsDir).filter((f) => f.startsWith('aiops-'));
            for (const lf of logFiles) {
              fs.unlinkSync(path.join(logsDir, lf));
            }
            // 如果 logs 目录为空则删除
            if (fs.readdirSync(logsDir).length === 0) {
              fs.rmdirSync(logsDir);
            }
          } else {
            fs.unlinkSync(filePath);
          }
          logger.success(`已清理: ${filePath}`);
        } catch (err) {
          logger.warn(`清理失败: ${filePath} (${err.message})`);
        }
      }
    }
  }

  console.log();
  logger.success('aiops-cli 已卸载');
}
