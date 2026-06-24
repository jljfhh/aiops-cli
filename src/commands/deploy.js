import fs from 'fs';
import path from 'path';
import os from 'os';
import { loadConfig, getProjectsByServer } from '../lib/config.js';
import { logger, initFileLogger, closeFileLogger } from '../lib/logger.js';
import { buildProject, getBuildOutputPath, cloneGitRepo } from '../lib/builder.js';
import { createSSHConnection, execRemote, uploadFiles, backupRemote, backupRemoteFiles, backupRemoteSubDir, closeConnection, healthCheck } from '../lib/ssh.js';
import {
  EXIT_CHOICE,
  promptSelectServer,
  promptSelectProject,
  promptSelectSource,
  promptShouldBuild,
  promptInputLocalPath,
  promptSelectFiles,
  promptInputRemotePath,
  promptPostDeploy,
  promptConfirmDeploy,
  promptConfirmCleanup,
} from '../prompts/deploy.js';

/** 检查是否为退出选项，是则输出提示并关闭日志后退出 */
function checkExit(value) {
  if (value === EXIT_CHOICE) {
    logger.warn('部署已取消');
    const savedPath = closeFileLogger();
    if (savedPath) logger.info(`日志已保存: ${savedPath}`);
    process.exit(0);
  }
}

export async function deployCommand(options = {}) {
  // 初始化文件日志
  const logPath = initFileLogger();

  logger.title('AIOps 智能部署');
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
    // 如果指定路径是目录，检查是否有可部署文件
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

  // 如果指定了远程目录，记录下来
  const specifiedRemote = options.remote || null;
  if (specifiedRemote) {
    logger.info(`指定远程部署目录: ${specifiedRemote}`);
  }

  // 加载配置
  const config = loadConfig();

  if (config.servers.length === 0) {
    logger.error('未配置任何服务器，请先运行 `aiops init` 并编辑配置文件');
    return;
  }

  if (config.projects.length === 0 && config.servers.every((s) => !s.projects || s.projects.length === 0)) {
    logger.error('未配置任何项目，请在配置文件的 servers[].projects 或全局 projects 中添加项目');
    return;
  }

  // 第一步：选择部署服务器
  const { server } = await promptSelectServer(config.servers);
  checkExit(server);

  // 第二步：选择部署项目
  const serverProjects = getProjectsByServer(config, server.name);
  let project;

  if (serverProjects.length === 0) {
    // 如果没有按 serverRef 关联的项目，展示全部项目
    logger.warn(`服务器 "${server.name}" 未关联项目，展示全部项目`);
    const { project: selectedProject } = await promptSelectProject(config.projects);
    project = selectedProject;
  } else {
    const { project: selectedProject } = await promptSelectProject(serverProjects);
    project = selectedProject;
  }
  checkExit(project);

  // 如果已指定部署路径，跳过来源和编译选择
  let source = 'local';
  let shouldBuild = false;
  let userInputLocalPath = null;
  let selectedFiles = null;
  let userInputRemotePath = null;

  if (!specifiedPath) {
    // 第三步：选择项目来源
    const sourceResult = await promptSelectSource();
    checkExit(sourceResult.source);
    source = sourceResult.source;

    if (source === 'local') {
      // 3.1 输入本地路径
      // 优先使用 source.localPath（完整路径）,其次是 outputDir（输出目录）
      const defaultLocalPath = project.source?.localPath || project.build?.outputDir || '';
      const localResult = await promptInputLocalPath(defaultLocalPath);
      userInputLocalPath = path.resolve(localResult.localPath);

      // 3.2 选择要部署的文件
      const stat = fs.statSync(userInputLocalPath);
      if (stat.isDirectory()) {
        const filesResult = await promptSelectFiles(userInputLocalPath, project.type);
        if (filesResult.exit) {
          checkExit(EXIT_CHOICE);
        }
        selectedFiles = filesResult.selectedFiles;
        // 如果用户重新指定了路径，更新 userInputLocalPath
        if (filesResult.dirPath && filesResult.dirPath !== userInputLocalPath) {
          userInputLocalPath = filesResult.dirPath;
        }
      }

      // 3.3 输入远程部署路径
      const remoteResult = await promptInputRemotePath(project.remotePath || '');
      userInputRemotePath = remoteResult.remotePath;
    } else {
      // Git 来源，询问是否编译
      if (project.build?.buildCmd) {
        const result = await promptShouldBuild(project);
        checkExit(result.shouldBuild);
        shouldBuild = result.shouldBuild;
      }
    }
  }

  // 确定实际远程路径（命令行参数 > 用户交互输入 > 配置文件）
  const remotePath = specifiedRemote || userInputRemotePath || project.remotePath;

  // 第五步：确认部署
  const { confirmed } = await promptConfirmDeploy(server, project, source, shouldBuild, specifiedPath || userInputLocalPath, specifiedRemote || userInputRemotePath, selectedFiles);

  if (!confirmed) {
    logger.warn('部署已取消');
    const savedPath = closeFileLogger();
    if (savedPath) logger.info(`日志已保存: ${savedPath}`);
    return;
  }

  // ─── 开始执行部署流程 ───
  console.log();
  let conn = null;
  const tempPaths = []; // 记录临时文件路径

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

    // 2. 如果需要编译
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
      // 将选中的文件复制到临时目录
      localPath = stageSelectedFiles(userInputLocalPath, selectedFiles);
      tempPaths.push(localPath);
      logger.info(`已暂存 ${selectedFiles.length} 个文件/目录到临时目录`);
    } else if (userInputLocalPath) {
      localPath = userInputLocalPath;
    } else {
      localPath = source === 'git' ? sourcePath : getBuildOutputPath(project);
    }
    logger.info(`部署产物路径: ${localPath}`);

    // 4. 建立 SSH 连接（先认证再显示状态，避免 spinner 与 inquirer 冲突）
    logger.step(`正在连接服务器 ${server.name} (${server.host})...`);

    try {
      conn = await createSSHConnection(server);
      logger.success(`SSH 连接成功: ${server.host}`);
    } catch (err) {
      logger.error(`SSH 连接失败: ${err.message}`);
      throw err;
    }

    // 5. 备份旧版本
    logger.step('检查并备份旧版本...');
    logger.debug(`项目类型: ${project.type}`);
    if (project.type === 'frontend') {
      // 前端项目：备份远程 dist 目录
      await backupRemoteSubDir(conn, remotePath, 'dist');
    } else if (project.type === 'backend' || project.type === 'jar' || (selectedFiles && selectedFiles.some(f => f.endsWith('.jar'))) || (localPath && localPath.endsWith('.jar'))) {
      // jar 文件部署：只备份 jar 文件，不备份整个目录
      logger.info(`检测到后端项目，仅备份 jar 文件`);
      await backupRemoteFiles(conn, remotePath, '*.jar');
    } else {
      await backupRemote(conn, remotePath);
    }

    // 6. 确保远程目录存在
    await execRemote(conn, `mkdir -p ${remotePath}`);

    // 7. 上传文件
    const uploadSpinner = logger.spinner('正在上传部署文件...');
    uploadSpinner.start();

    try {
      await uploadFiles(conn, localPath, remotePath);
      uploadSpinner.succeed('文件上传完成');
    } catch (err) {
      uploadSpinner.fail('文件上传失败');
      throw err;
    }

    // 8. 部署后执行命令
    const defaultPostCmd = project.postDeploy || '';
    const { postCmd } = await promptPostDeploy(defaultPostCmd);
    if (postCmd && postCmd.trim().toLowerCase() === 'exit') {
      logger.warn('部署已取消');
      return;
    }
    if (postCmd && postCmd.trim()) {
      logger.step(`执行部署后命令: ${postCmd}`);
      try {
        const result = await execRemote(conn, `cd ${remotePath} && ${postCmd}`);
        if (result.code === 0) {
          logger.success('部署后命令执行成功');
        } else {
          logger.warn(`部署后命令退出码: ${result.code}`);
        }
      } catch (err) {
        logger.error(`部署后命令失败: ${err.message}`);
      }
    }

    // 9. 健康检查
    if (project.healthCheck && project.healthCheck.enabled && project.healthCheck.endpoint) {
      console.log();
      const healthSuccess = await healthCheck(conn, project.healthCheck, logger);
      if (!healthSuccess) {
        logger.warn('健康检查未通过,但部署流程已完成');
      }
    } else {
      if (!project.healthCheck) {
        logger.debug('项目未配置健康检查,跳过');
      } else if (!project.healthCheck.enabled) {
        logger.debug('健康检查已禁用,跳过');
      } else if (!project.healthCheck.endpoint) {
        logger.debug('健康检查端点未配置,跳过');
      }
    }

    // 10. 部署完成
    console.log();
    logger.success('部署完成！');
    logger.info(`服务器: ${server.name} (${server.host})`);
    logger.info(`项目: ${project.name}`);
    logger.info(`远程路径: ${remotePath}`);

    // 11. 询问是否清理临时文件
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
    logger.error(`部署失败: ${err.message}`);

    if (process.env.DEBUG) {
      console.error(err);
    }
  } finally {
    if (conn) {
      closeConnection(conn);
      logger.debug('SSH 连接已关闭');
    }
    // 关闭文件日志并输出路径
    const savedPath = closeFileLogger();
    if (savedPath) {
      console.log();
      logger.info(`部署日志已保存: ${savedPath}`);
    }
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
