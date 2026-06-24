import { execSync, spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import { logger } from './logger.js';

/**
 * 执行本地编译命令
 */
export function buildProject(project, sourceType = 'local') {
  const buildConfig = project.build;

  if (!buildConfig) {
    logger.warn('项目未配置编译步骤，跳过编译');
    return { success: true, skipped: true };
  }

  logger.title(`编译项目: ${project.name}`);

  const commands = [];

  // 前端项目通常需要先安装依赖
  if (buildConfig.installCmd) {
    commands.push({ label: '安装依赖', cmd: buildConfig.installCmd });
  }

  // 编译命令
  if (buildConfig.buildCmd) {
    commands.push({ label: '编译', cmd: buildConfig.buildCmd });
  }

  if (commands.length === 0) {
    logger.warn('未配置任何编译命令，跳过编译');
    return { success: true, skipped: true };
  }

  for (const { label, cmd } of commands) {
    logger.step(`[${label}] ${cmd}`);

    try {
      execSync(cmd, {
        stdio: 'inherit',
        shell: true,
        env: { ...process.env },
      });
      logger.success(`${label} 完成`);
    } catch (err) {
      logger.error(`${label} 失败: ${err.message}`);
      return { success: false, error: err.message };
    }
  }

  // 验证输出目录
  const outputDir = buildConfig.outputDir;
  if (outputDir && !fs.existsSync(path.resolve(outputDir))) {
    logger.warn(`编译输出目录不存在: ${outputDir}`);
    logger.warn('请检查编译配置是否正确');
    return { success: false, error: `输出目录 ${outputDir} 不存在` };
  }

  return { success: true };
}

/**
 * 获取部署产物路径
 */
export function getBuildOutputPath(project) {
  const buildConfig = project.build;
  if (buildConfig?.outputDir) {
    return path.resolve(buildConfig.outputDir);
  }
  return path.resolve(project.source?.localPath || '.');
}

/**
 * 克隆 Git 仓库
 */
export function cloneGitRepo(project) {
  const gitRepo = project.source?.gitRepo;

  if (!gitRepo) {
    logger.error('项目未配置 Git 仓库地址');
    return { success: false, error: '未配置 gitRepo' };
  }

  const tempDir = path.join('/tmp', `aiops-clone-${Date.now()}`);
  logger.step(`克隆仓库: ${gitRepo}`);

  try {
    execSync(`git clone --depth 1 ${gitRepo} ${tempDir}`, {
      stdio: 'inherit',
      shell: true,
    });
    logger.success('克隆完成');
    return { success: true, path: tempDir };
  } catch (err) {
    logger.error(`克隆失败: ${err.message}`);
    return { success: false, error: err.message };
  }
}
