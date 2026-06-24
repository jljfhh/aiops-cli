import chalk from 'chalk';
import ora from 'ora';
import fs from 'fs';
import path from 'path';

let logStream = null;
let logFilePath = null;

/**
 * 写入纯文本日志到文件（去除 ANSI 颜色码）
 */
function writeToFile(message) {
  if (!logStream) return;
  // 去除 ANSI 转义码
  const clean = message.replace(/\x1B\[[0-9;]*m/g, '').replace(/\x1B\].*?\x07/g, '');
  const timestamp = new Date().toLocaleString('zh-CN', { hour12: false });
  logStream.write(`[${timestamp}] ${clean}\n`);
}

/**
 * 初始化文件日志
 * @param {string} dir - 工作目录，默认为当前目录
 * @param {string} prefix - 日志文件名前缀
 */
export function initFileLogger(dir = process.cwd(), prefix = 'aiops-deploy') {
  const logsDir = path.join(dir, 'logs');
  if (!fs.existsSync(logsDir)) {
    fs.mkdirSync(logsDir, { recursive: true });
  }

  const date = new Date().toISOString().slice(0, 10);
  const time = new Date().toLocaleTimeString('zh-CN', { hour12: false }).replace(/:/g, '');
  const filename = `${prefix}-${date}-${time}.log`;
  logFilePath = path.join(logsDir, filename);

  logStream = fs.createWriteStream(logFilePath, { flags: 'a' });
  writeToFile(`========== aiops-cli 日志开始 ==========`);
  writeToFile(`工作目录: ${dir}`);

  return logFilePath;
}

/**
 * 关闭文件日志
 */
export function closeFileLogger() {
  if (logStream) {
    writeToFile(`========== aiops-cli 日志结束 ==========`);
    logStream.end();
    const savedPath = logFilePath;
    logStream = null;
    logFilePath = null;
    return savedPath;
  }
  return null;
}

export const logger = {
  info(message) {
    console.log(chalk.cyan('ℹ'), message);
    writeToFile(`[INFO] ${message}`);
  },

  success(message) {
    console.log(chalk.green('✓'), message);
    writeToFile(`[OK] ${message}`);
  },

  warn(message) {
    console.log(chalk.yellow('⚠'), message);
    writeToFile(`[WARN] ${message}`);
  },

  error(message) {
    console.log(chalk.red('✗'), message);
    writeToFile(`[ERROR] ${message}`);
  },

  debug(message) {
    if (process.env.DEBUG) {
      console.log(chalk.gray('[DEBUG]'), message);
    }
    writeToFile(`[DEBUG] ${message}`);
  },

  spinner(text) {
    writeToFile(`[...] ${text}`);
    return ora({ text, color: 'cyan' });
  },

  title(message) {
    console.log();
    console.log(chalk.bold.cyan(`  ${message}`));
    console.log(chalk.gray(`  ${'─'.repeat(message.length + 4)}`));
    writeToFile(`===== ${message} =====`);
  },

  step(message) {
    console.log(chalk.blue('→'), message);
    writeToFile(`[STEP] ${message}`);
  },
};
