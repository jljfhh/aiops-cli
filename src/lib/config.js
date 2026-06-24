import fs from 'fs';
import path from 'path';
import yaml from 'js-yaml';
import { logger } from './logger.js';

const CONFIG_FILENAME = 'aiops.config.yaml';

export function getConfigPath(dir = process.cwd()) {
  return path.join(dir, CONFIG_FILENAME);
}

export function configExists(dir = process.cwd()) {
  return fs.existsSync(getConfigPath(dir));
}

export function loadConfig(dir = process.cwd()) {
  const configPath = getConfigPath(dir);

  if (!fs.existsSync(configPath)) {
    logger.error(`配置文件不存在: ${configPath}`);
    logger.info(`请先运行 \`aiops init\` 生成配置模板`);
    process.exit(1);
  }

  try {
    const raw = fs.readFileSync(configPath, 'utf-8');
    const config = yaml.load(raw);

    if (!config.servers || !Array.isArray(config.servers)) {
      logger.error('配置文件格式错误: servers 必须是数组');
      process.exit(1);
    }

    // projects 现在是可选的（项目信息可以完全嵌在 server 中）
    if (!config.projects) {
      config.projects = [];
    }

    return config;
  } catch (err) {
    logger.error(`配置文件解析失败: ${err.message}`);
    process.exit(1);
  }
}

export function getServerByName(config, name) {
  return config.servers.find((s) => s.name === name);
}

/**
 * 获取服务器关联的项目列表
 * 优先读取 server.projects 内嵌配置，与全局 projects 合并构建/来源信息
 * 兼容旧格式（字符串数组）和新格式（对象数组）
 */
export function getProjectsByServer(config, serverName) {
  const server = config.servers.find((s) => s.name === serverName);
  if (!server || !server.projects || !Array.isArray(server.projects)) {
    // 回退：旧格式 serverRef 匹配
    return config.projects.filter((p) => p.serverRef === serverName);
  }

  return server.projects.map((sp) => {
    // 兼容旧格式：纯字符串
    const projectName = typeof sp === 'string' ? sp : sp.name;
    const serverRemotePath = typeof sp === 'string' ? null : sp.remotePath;
    const serverDesc = typeof sp === 'string' ? '' : (sp.desc || '');
    const serverHealthCheck = typeof sp === 'string' ? null : (sp.healthCheck || null);

    // 从全局 projects 查找构建配置
    const globalProject = config.projects.find((p) => p.name === projectName);

    if (globalProject) {
      // 合并：全局配置 + 服务器级别覆盖
      return {
        ...globalProject,
        serverRef: serverName,
        remotePath: serverRemotePath || globalProject.remotePath,
        desc: serverDesc || globalProject.desc || '',
        // 服务器级别的健康检查配置优先于全局配置
        healthCheck: serverHealthCheck || globalProject.healthCheck || null,
      };
    }

    // 全局没有定义，仅用服务器级别配置
    return {
      name: projectName,
      desc: serverDesc,
      type: sp.type || 'unknown',
      remotePath: serverRemotePath || '',
      serverRef: serverName,
      source: sp.source || {},
      build: sp.build || {},
      postDeploy: sp.postDeploy || '',
      healthCheck: serverHealthCheck || null,
    };
  });
}
