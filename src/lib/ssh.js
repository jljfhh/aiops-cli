import { Client } from 'ssh2';
import fs from 'fs';
import path from 'path';
import os from 'os';
import inquirer from 'inquirer';
import { logger } from './logger.js';

/**
 * 展开 ~ 为用户主目录
 */
function expandHome(filePath) {
  if (!filePath) return filePath;
  if (filePath.startsWith('~')) {
    return path.join(os.homedir(), filePath.slice(1));
  }
  return path.resolve(filePath);
}

/**
 * 提示用户选择 SSH 认证方式
 */
async function promptAuthMethod(host) {
  const { authMethod } = await inquirer.prompt([
    {
      type: 'select',
      name: 'authMethod',
      message: `请选择连接 ${host} 的认证方式:`,
      choices: [
        { name: '密钥文件', value: 'key' },
        { name: '输入密码', value: 'password' },
      ],
    },
  ]);
  return authMethod;
}

/**
 * 提示用户输入密钥文件路径
 */
async function promptKeyFilePath() {
  const { keyFilePath } = await inquirer.prompt([
    {
      type: 'input',
      name: 'keyFilePath',
      message: '请输入密钥文件路径:',
      default: '~/.ssh/id_rsa',
      validate: (input) => {
        if (!input) return '路径不能为空';
        return true;
      },
    },
  ]);
  return keyFilePath;
}

/**
 * 提示用户输入 SSH 密码
 */
async function promptSSHPassword(host) {
  const { password } = await inquirer.prompt([
    {
      type: 'password',
      name: 'password',
      message: `请输入 SSH 密码 ${host}:`,
      mask: '*',
      validate: (input) => {
        if (!input) return '密码不能为空';
        return true;
      },
    },
  ]);
  return password;
}

/**
 * 创建 SSH 连接
 */
export async function createSSHConnection(server) {
  const config = {
    host: server.host,
    port: server.port || 22,
    username: server.username,
    readyTimeout: 30000,
  };

  // 提示用户选择认证方式
  const authMethod = await promptAuthMethod(server.host);

  if (authMethod === 'key') {
    // 密钥认证：优先使用配置的密钥文件，否则提示输入路径
    let keyFilePath = server.keyFile;
    if (!keyFilePath) {
      keyFilePath = await promptKeyFilePath();
    }
    const keyPath = expandHome(keyFilePath);
    if (fs.existsSync(keyPath)) {
      config.privateKey = fs.readFileSync(keyPath);
      logger.debug(`使用密钥文件: ${keyPath}`);
    } else {
      throw new Error(`密钥文件不存在: ${keyPath}`);
    }
  } else {
    // 密码认证：优先使用配置的密码，否则提示输入
    if (server.password) {
      config.password = server.password;
    } else {
      config.password = await promptSSHPassword(server.host);
    }
  }

  return new Promise((resolve, reject) => {
    const conn = new Client();

    conn
      .on('ready', () => {
        logger.debug(`SSH 连接成功: ${server.host}`);
        resolve(conn);
      })
      .on('error', (err) => {
        reject(new Error(`SSH 连接失败 [${server.host}]: ${err.message}`));
      })
      .connect(config);
  });
}

/**
 * 执行远程命令
 */
export function execRemote(conn, command, options = {}) {
  return new Promise((resolve, reject) => {
    const { cwd, silent = false } = options;

    const fullCommand = cwd ? `cd ${cwd} && ${command}` : command;

    if (!silent) {
      logger.step(`执行: ${fullCommand}`);
    }

    conn.exec(fullCommand, (err, stream) => {
      if (err) {
        reject(err);
        return;
      }

      let stdout = '';
      let stderr = '';

      stream
        .on('data', (data) => {
          stdout += data.toString();
          if (!silent) process.stdout.write(data);
        })
        .stderr.on('data', (data) => {
          stderr += data.toString();
          if (!silent) process.stderr.write(data);
        });

      stream.on('close', (code) => {
        if (code !== 0 && !silent) {
          logger.warn(`命令退出码: ${code}`);
        }
        resolve({ stdout, stderr, code });
      });
    });
  });
}

/**
 * 上传文件/目录到远程服务器（SFTP）
 */
export async function uploadFiles(conn, localPath, remotePath) {
  return new Promise((resolve, reject) => {
    conn.sftp((err, sftp) => {
      if (err) {
        reject(err);
        return;
      }

      const absLocalPath = path.resolve(localPath);
      const stat = fs.statSync(absLocalPath);

      if (stat.isDirectory()) {
        uploadDirectory(sftp, absLocalPath, remotePath)
          .then(resolve)
          .catch(reject);
      } else {
        uploadSingleFile(sftp, absLocalPath, remotePath)
          .then(resolve)
          .catch(reject);
      }
    });
  });
}

/**
 * 上传单个文件
 */
function uploadSingleFile(sftp, localPath, remotePath) {
  return new Promise((resolve, reject) => {
    logger.step(`上传: ${path.basename(localPath)} -> ${remotePath}`);
    sftp.fastPut(localPath, remotePath, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

/**
 * 递归上传目录
 */
async function uploadDirectory(sftp, localDir, remoteDir) {
  await sftpMkdirP(sftp, remoteDir);

  const entries = fs.readdirSync(localDir, { withFileTypes: true });

  for (const entry of entries) {
    const localPath = path.join(localDir, entry.name);
    const remotePath = `${remoteDir}/${entry.name}`;

    if (entry.isDirectory()) {
      await uploadDirectory(sftp, localPath, remotePath);
    } else {
      await uploadSingleFile(sftp, localPath, remotePath);
    }
  }
}

/**
 * SFTP 递归创建目录
 */
function sftpMkdirP(sftp, remoteDir) {
  return new Promise((resolve) => {
    sftp.mkdir(remoteDir, (err) => {
      if (err) {
        // 目录可能已存在，尝试父目录
        const parent = path.dirname(remoteDir);
        if (parent === remoteDir) {
          resolve();
        } else {
          sftpMkdirP(sftp, parent).then(() => {
            sftp.mkdir(remoteDir, () => resolve());
          });
        }
      } else {
        resolve();
      }
    });
  });
}

/**
 * 备份远程目录
 */
export async function backupRemote(conn, remotePath) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = `${remotePath}.backup.${timestamp}`;

  const result = await execRemote(conn, `test -d ${remotePath} && echo "exists"`, {
    silent: true,
  });

  if (result.stdout.trim() === 'exists') {
    await execRemote(conn, `cp -r ${remotePath} ${backupPath}`);
    logger.success(`旧版本已备份: ${backupPath}`);
    return backupPath;
  }

  return null;
}

/**
 * 备份远程目录中匹配指定后缀的文件（如 jar 文件）
 */
export async function backupRemoteFiles(conn, remotePath, pattern) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = `${remotePath}.backup.${timestamp}`;

  // 检查远程目录中是否存在匹配的文件
  const result = await execRemote(conn, `ls ${remotePath}/${pattern} 2>/dev/null`, { silent: true });
  const files = result.stdout.trim().split('\n').filter(Boolean);

  if (files.length === 0 || result.code !== 0) {
    logger.info(`远程目录中无 ${pattern} 文件，跳过备份`);
    return null;
  }

  // 创建备份目录，仅复制匹配的文件
  await execRemote(conn, `mkdir -p ${backupDir}`);
  for (const file of files) {
    await execRemote(conn, `cp ${file} ${backupDir}/`, { silent: true });
  }
  logger.success(`已备份 ${files.length} 个 ${pattern} 文件: ${backupDir}`);
  return backupDir;
}

/**
 * 备份远程指定子目录（如前端项目的 dist 目录）
 */
export async function backupRemoteSubDir(conn, remotePath, subDir) {
  const subDirPath = `${remotePath}/${subDir}`;
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = `${subDirPath}.backup.${timestamp}`;

  const result = await execRemote(conn, `test -d ${subDirPath} && echo "exists"`, {
    silent: true,
  });

  if (result.stdout.trim() === 'exists') {
    await execRemote(conn, `cp -r ${subDirPath} ${backupPath}`);
    logger.success(`${subDir} 目录已备份: ${backupPath}`);
    return backupPath;
  }

  logger.info(`远程目录 ${subDirPath} 不存在，跳过备份`);
  return null;
}

/**
 * 关闭 SSH 连接
 */
export function closeConnection(conn) {
  if (conn) {
    conn.end();
  }
}

/**
 * 执行健康检查
 * @param {Object} conn - SSH 连接对象
 * @param {Object} healthCheck - 健康检查配置
 * @param {number} healthCheck.interval - 检查间隔(秒), 默认 5
 * @param {number} healthCheck.timeout - 超时时间(秒), 默认 300
 * @param {string} healthCheck.endpoint - 健康检查端点
 * @param {number} healthCheck.expectedStatus - 期望的 HTTP 状态码, 默认 200
 * @param {Object} logger - 日志对象
 * @returns {Promise<boolean>} - 是否成功
 */
export async function healthCheck(conn, healthCheck, logger) {
  const {
    endpoint,
    interval = 5,
    timeout = 300,
    expectedStatus = 200,
  } = healthCheck;

  if (!endpoint) {
    logger.warn('健康检查端点未配置, 跳过健康检查');
    return false;
  }

  const maxAttempts = Math.floor(timeout / interval);
  let attempt = 0;

  logger.step(`开始健康检查: ${endpoint}`);
  logger.info(`检查间隔: ${interval}秒, 超时时间: ${timeout}秒, 最大尝试次数: ${maxAttempts}`);

  const startTime = Date.now();

  while (attempt < maxAttempts) {
    attempt++;
    const elapsed = Math.floor((Date.now() - startTime) / 1000);

    try {
      // 使用 curl 命令进行健康检查
      const result = await execRemote(
        conn,
        `curl -s -o /dev/null -w "%{http_code}" ${endpoint}`,
        { silent: true }
      );

      const statusCode = parseInt(result.stdout.trim(), 10);

      if (statusCode === expectedStatus) {
        const totalTime = Math.floor((Date.now() - startTime) / 1000);
        logger.success(`健康检查通过! HTTP ${statusCode} (尝试 ${attempt} 次, 耗时 ${totalTime}秒)`);
        return true;
      }

      logger.debug(`健康检查失败 [${attempt}/${maxAttempts}]: HTTP ${statusCode} (期望 ${expectedStatus})`);
    } catch (err) {
      logger.debug(`健康检查异常 [${attempt}/${maxAttempts}]: ${err.message}`);
    }

    // 如果不是最后一次尝试,显示等待信息
    if (attempt < maxAttempts) {
      await sleep(interval * 1000);
    }
  }

  const totalTime = Math.floor((Date.now() - startTime) / 1000);
  logger.error(`健康检查超时: 已尝试 ${attempt} 次, 耗时 ${totalTime}秒`);
  return false;
}

/**
 * 延迟函数
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
