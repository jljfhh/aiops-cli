import fs from 'fs';
import path from 'path';
import os from 'os';
import chalk from 'chalk';
import { loadConfig, getProjectsByServer } from '../lib/config.js';
import { logger, initFileLogger, closeFileLogger } from '../lib/logger.js';
import { buildProject, getBuildOutputPath, cloneGitRepo } from '../lib/builder.js';
import { createSSHConnection, execRemote, uploadFiles, backupRemote, backupRemoteFiles, backupRemoteSubDir, closeConnection } from '../lib/ssh.js';
import {
  EXIT_CHOICE,
  promptSelectServer,
  promptSelectSource,
  promptShouldBuild,
  promptInputLocalPath,
  promptSelectFiles,
  promptConfirmCleanup,
} from '../prompts/deploy.js';
import {
  promptSelectProjectGroup,
  promptSelectTargets,
  promptConfirmMultiDeploy,
  promptPostDeployMode,
} from '../prompts/multi-deploy.js';

/** 检查是否为退出选项，是则输出提示并关闭日志后退出 */
function checkExit(value) {
  if (value === EXIT_CHOICE) {
    logger.warn('部署已取消');
    const savedPath = closeFileLogger();
    if (savedPath) logger.info(`日志已保存: ${savedPath}`);
    process.exit(0);
  }
}

/**
 * 将选中的文件复制到临时目录
 */
function stageSelectedFiles(sourceDir, selectedFiles) {
  const tmpDir = path.join(os.tmpdir(), `aiops-staging-${Date.now()}`);
  fs.mkdirSync(tmpDir, { recursive: true });

  for (const fileName of selectedFiles) {
    const srcPath = path.join(sourceDir, fileName);
    const destPath = path.join(tmpDir, fileName);
    const stat = fs.statSync(srcPath);

    if (stat.isDirectory()) {
      copyDirSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }

  return tmpDir;
}

/**
 * 递归复制目录
 */
function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export async function multiDeployCommand(options = {}) {
  // 初始化文件日志
  const logPath = initFileLogger();

  logger.title('AIOps 批量部署（单服务器多目标）');
  console.log();

  // 如果指定了部署路径，验证路径存在
  const specifiedPath = options.path ? path.resolve(options.path) : null;
  if (specifiedPath && !fs.existsSync(specifiedPath)) {
    logger.error(`指定的部署路径不存在: ${specifiedPath}`);
    closeFileLogger();
    return;
  }
  if (specifiedPath) {
    logger.info(`指定部署文件路径: ${specifiedPath}`);
    const pathStat = fs.statSync(specifiedPath);
    if (pathStat.isDirectory()) {
      const entries = fs.readdirSync(specifiedPath, { withFileTypes: true });
      const visibleEntries = entries.filter((e) => !e.name.startsWith('.'));
      if (visibleEntries.length === 0) {
        logger.error(`指定目录为空，无可部署文件: ${specifiedPath}`);
        closeFileLogger();
        return;
      }
    }
  }

  // 加载配置
  const config = loadConfig();

  if (config.servers.length === 0) {
    logger.error('未配置任何服务器，请先运行 `aiops init` 并编辑配置文件');
    return;
  }

  // 第一步：选择部署服务器
  const { server } = await promptSelectServer(config.servers);
  checkExit(server);

  // 第二步：获取服务器关联的项目并按名称分组
  const serverProjects = getProjectsByServer(config, server.name);

  if (serverProjects.length === 0) {
    logger.error(`服务器 "${server.name}" 未关联任何项目`);
    closeFileLogger();
    return;
  }

  // 按项目名称分组
  const projectGroups = new Map();
  for (const proj of serverProjects) {
    if (!projectGroups.has(proj.name)) {
      projectGroups.set(proj.name, []);
    }
    projectGroups.get(proj.name).push(proj);
  }

  // 过滤只有 1 个实例的分组（multi-deploy 只对有多个实例的项目有意义，但单个也允许）
  const multiGroups = new Map([...projectGroups].filter(([, v]) => v.length > 1));

  if (multiGroups.size === 0) {
    logger.warn(`服务器 "${server.name}" 没有同名多实例项目，请使用 deploy 命令`);
    closeFileLogger();
    return;
  }

  // 第三步：选择项目名称分组
  const { projectName } = await promptSelectProjectGroup(multiGroups);
  checkExit(projectName);

  // 第四步：选择具体目标实例
  const instances = multiGroups.get(projectName);
  const { targets } = await promptSelectTargets(instances);

  if (targets.length === 0) {
    logger.warn('未选择任何目标，部署已取消');
    closeFileLogger();
    return;
  }

  // 使用第一个实例作为项目配置参考（同名项目配置相同）
  const project = targets[0];

  // 如果已指定部署路径，跳过来源和编译选择
  let source = 'local';
  let shouldBuild = false;
  let userInputLocalPath = null;
  let selectedFiles = null;

  if (!specifiedPath) {
    // 选择项目来源
    const sourceResult = await promptSelectSource();
    checkExit(sourceResult.source);
    source = sourceResult.source;

    if (source === 'local') {
      const defaultLocalPath = project.build?.outputDir || project.source?.localPath || '';
      const localResult = await promptInputLocalPath(defaultLocalPath);
      userInputLocalPath = path.resolve(localResult.localPath);

      const stat = fs.statSync(userInputLocalPath);
      if (stat.isDirectory()) {
        const filesResult = await promptSelectFiles(userInputLocalPath, project.type);
        if (filesResult.exit) {
          checkExit(EXIT_CHOICE);
        }
        selectedFiles = filesResult.selectedFiles;
        if (filesResult.dirPath && filesResult.dirPath !== userInputLocalPath) {
          userInputLocalPath = filesResult.dirPath;
        }
      }
    } else {
      if (project.build?.buildCmd) {
        const result = await promptShouldBuild(project);
        checkExit(result.shouldBuild);
        shouldBuild = result.shouldBuild;
      }
    }
  }

  // 确认部署
  const { confirmed } = await promptConfirmMultiDeploy(
    server, projectName, targets, source, shouldBuild,
    specifiedPath || userInputLocalPath, selectedFiles
  );

  if (!confirmed) {
    logger.warn('部署已取消');
    const savedPath = closeFileLogger();
    if (savedPath) logger.info(`日志已保存: ${savedPath}`);
    return;
  }

  // ─── 开始执行批量部署 ───
  console.log();
  let conn = null;
  const tempPaths = [];

  try {
    // 1. 如果来源是 Git，先克隆仓库
    let sourcePath = null;
    if (source === 'git') {
      logger.step('从 Git 仓库获取代码...');
      const cloneResult = cloneGitRepo(project);
      if (!cloneResult.success) {
        throw new Error(`克隆仓库失败: ${cloneResult.error}`);
      }
      sourcePath = cloneResult.path;
      tempPaths.push(cloneResult.path);
    }

    // 2. 如果需要编译（只编译一次）
    if (shouldBuild) {
      const buildResult = buildProject(project, source);
      if (!buildResult.success && !buildResult.skipped) {
        throw new Error(`编译失败: ${buildResult.error}`);
      }
    }

    // 3. 获取部署产物路径
    let localPath;
    if (specifiedPath) {
      localPath = specifiedPath;
    } else if (userInputLocalPath && selectedFiles) {
      localPath = stageSelectedFiles(userInputLocalPath, selectedFiles);
      tempPaths.push(localPath);
      logger.info(`已暂存 ${selectedFiles.length} 个文件/目录到临时目录`);
    } else if (userInputLocalPath) {
      localPath = userInputLocalPath;
    } else {
      localPath = source === 'git' ? sourcePath : getBuildOutputPath(project);
    }
    logger.info(`部署产物路径: ${localPath}`);

    // 4. 建立 SSH 连接（只需连接一次，先认证再显示状态，避免 spinner 与 inquirer 冲突）
    logger.step(`正在连接服务器 ${server.name} (${server.host})...`);

    try {
      conn = await createSSHConnection(server);
      logger.success(`SSH 连接成功: ${server.host}`);
    } catch (err) {
      logger.error(`SSH 连接失败: ${err.message}`);
      throw err;
    }

    // 5. 逐个目标并行部署
    const total = targets.length;
    const results = [];

    // 并行处理所有目标的备份和上传
    const deployPromises = targets.map(async (target, idx) => {
      const label = `[${idx + 1}/${total}]`;
      const remotePath = target.remotePath;

      try {
        // 备份旧版本
        logger.step(`${label} 检查并备份旧版本: ${remotePath}`);
        if (project.type === 'frontend') {
          await backupRemoteSubDir(conn, remotePath, 'dist');
        } else if (project.type === 'backend' || project.type === 'jar' || (selectedFiles && selectedFiles.some(f => f.endsWith('.jar'))) || (localPath && localPath.endsWith('.jar'))) {
          // jar 文件部署：只备份 jar 文件，不备份整个目录
          await backupRemoteFiles(conn, remotePath, '*.jar');
        } else {
          await backupRemote(conn, remotePath);
        }

        // 确保远程目录存在
        await execRemote(conn, `mkdir -p ${remotePath}`);

        // 上传文件
        logger.step(`${label} 上传文件到: ${remotePath}`);
        await uploadFiles(conn, localPath, remotePath);
        logger.success(`${label} 上传完成: ${remotePath}`);

        return { target, success: true };
      } catch (err) {
        logger.error(`${label} 部署失败: ${remotePath} - ${err.message}`);
        return { target, success: false, error: err.message };
      }
    });

    // 等待所有部署完成
    const deployResults = await Promise.all(deployPromises);

    // 6. 部署后执行命令（统一执行）
    const defaultPostCmd = project.postDeploy || '';
    const { postCmd } = await promptPostDeployMode(defaultPostCmd);

    if (postCmd && postCmd.trim().toLowerCase() === 'exit') {
      logger.warn('部署后命令已跳过');
    } else if (postCmd && postCmd.trim()) {
      // 在每个成功的目标上执行部署后命令
      const successTargets = deployResults.filter((r) => r.success);
      for (const result of successTargets) {
        const remotePath = result.target.remotePath;
        const idx = deployResults.indexOf(result) + 1;
        logger.step(`[${idx}/${total}] 执行部署后命令: ${postCmd} (${remotePath})`);
        try {
          const execResult = await execRemote(conn, `cd ${remotePath} && ${postCmd}`);
          if (execResult.code === 0) {
            logger.success(`[${idx}/${total}] 部署后命令执行成功`);
          } else {
            logger.warn(`[${idx}/${total}] 部署后命令退出码: ${execResult.code}`);
          }
        } catch (err) {
          logger.error(`[${idx}/${total}] 部署后命令失败: ${err.message}`);
        }
      }
    }

    // 7. 输出汇总结果
    console.log();
    logger.success('批量部署完成！');
    logger.info(`服务器: ${server.name} (${server.host})`);
    logger.info(`项目: ${projectName}`);

    const successCount = deployResults.filter((r) => r.success).length;
    const failCount = deployResults.filter((r) => !r.success).length;
    logger.info(`结果: ${successCount} 成功, ${failCount} 失败`);

    if (failCount > 0) {
      console.log();
      logger.warn('失败的目标:');
      deployResults.filter((r) => !r.success).forEach((r) => {
        console.log(`  ${chalk.red('✗')} ${r.target.remotePath} - ${r.error}`);
      });
    }

    // 8. 询问是否清理临时文件
    if (tempPaths.length > 0) {
      const { cleanup } = await promptConfirmCleanup(tempPaths);
      if (cleanup) {
        for (const tmpPath of tempPaths) {
          try {
            if (fs.existsSync(tmpPath)) {
              const stat = fs.statSync(tmpPath);
              if (stat.isDirectory()) {
                fs.rmSync(tmpPath, { recursive: true, force: true });
              } else {
                fs.unlinkSync(tmpPath);
              }
              logger.success(`已清理: ${tmpPath}`);
            }
          } catch (cleanErr) {
            logger.warn(`清理失败: ${tmpPath} (${cleanErr.message})`);
          }
        }
      } else {
        logger.info('已保留临时文件，请手动清理');
      }
    }
  } catch (err) {
    console.log();
    logger.error(`批量部署失败: ${err.message}`);

    if (process.env.DEBUG) {
      console.error(err);
    }
  } finally {
    if (conn) {
      closeConnection(conn);
      logger.debug('SSH 连接已关闭');
    }
    const savedPath = closeFileLogger();
    if (savedPath) {
      console.log();
      logger.info(`部署日志已保存: ${savedPath}`);
    }
  }
}
