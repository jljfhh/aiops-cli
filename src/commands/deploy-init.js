import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import inquirer from 'inquirer';
import { loadConfig, getProjectsByServer } from '../lib/config.js';
import { logger, initFileLogger, closeFileLogger } from '../lib/logger.js';
import { createSSHConnection, execRemote, closeConnection, healthCheck } from '../lib/ssh.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * 远程部署初始化命令：在远程服务器上部署 jar、start.sh 和 bootstrap.yaml
 */
export async function deployInitCommand() {
  // 初始化文件日志
  const logPath = initFileLogger();

  logger.title('AIOps 远程部署初始化');
  console.log();

  // 加载配置
  const config = loadConfig();

  if (config.servers.length === 0) {
    logger.error('未配置任何服务器，请先运行 `aiops init` 并编辑配置文件');
    closeFileLogger();
    return;
  }

  if (config.projects.length === 0 && config.servers.every((s) => !s.projects || s.projects.length === 0)) {
    logger.error('未配置任何项目，请在配置文件的 servers[].projects 或全局 projects 中添加项目');
    closeFileLogger();
    return;
  }

  try {
    // 1. 选择服务器
    const { server } = await promptSelectServer(config.servers);
    console.log();

    // 2. 选择项目
    const serverProjects = getProjectsByServer(config, server.name);
    let project;

    if (serverProjects.length === 0) {
      logger.warn(`服务器 "${server.name}" 未关联项目，展示全部项目`);
      const { project: selectedProject } = await promptSelectProject(config.projects);
      project = selectedProject;
    } else {
      const { project: selectedProject } = await promptSelectProject(serverProjects);
      project = selectedProject;
    }
    console.log();

    // 3. 输入远程部署路径
    const { remotePath } = await promptRemotePath(project.remotePath || '');
    console.log();

    // 4. 引导输入 bootstrap.yaml 配置
    logger.step('配置 bootstrap.yaml 参数');
    const bootstrapConfig = await promptBootstrapConfig();
    console.log();

    // 5. 选择要部署的文件
    const { deployItems } = await promptDeployItems();
    console.log();

    // 6. 如果选择了 jar，先选择 jar 文件
    let jarLocalPath = null;
    if (deployItems.includes('jar')) {
      const jarResult = await promptSelectJarFile(project);
      jarLocalPath = jarResult.jarPath;
      console.log();
    }

    // 7. 确认部署
    const { confirmed } = await promptConfirmDeploy(server, project, remotePath, deployItems, jarLocalPath);
    if (!confirmed) {
      logger.warn('部署已取消');
      const savedPath = closeFileLogger();
      if (savedPath) logger.info(`日志已保存: ${savedPath}`);
      return;
    }

    console.log();

    // 开始执行部署
    let conn = null;
    try {
      // 7. 建立 SSH 连接
      logger.step(`正在连接服务器 ${server.name} (${server.host})...`);
      conn = await createSSHConnection(server);
      logger.success(`SSH 连接成功: ${server.host}`);
      console.log();

      // 8. 创建远程目录
      logger.step(`创建远程目录: ${remotePath}`);
      await execRemote(conn, `mkdir -p ${remotePath}`);
      logger.success('远程目录创建成功');
      console.log();

      // 9. 部署 start.sh
      if (deployItems.includes('start.sh')) {
        await deployStartSh(conn, remotePath);
        console.log();
      }

      // 10. 部署 bootstrap.yaml
      if (deployItems.includes('bootstrap.yaml')) {
        await deployBootstrap(conn, remotePath, bootstrapConfig);
        console.log();
      }

      // 11. 部署 jar 文件
      if (deployItems.includes('jar') && jarLocalPath) {
        await deployJar(conn, remotePath, jarLocalPath);
        console.log();
      }

      // 12. 部署后执行命令
      const defaultPostCmd = project.postDeploy || '';
      const { postCmd } = await promptPostDeploy(defaultPostCmd);
      if (postCmd && postCmd.trim().toLowerCase() === 'exit') {
        logger.warn('部署已取消');
        const savedPath = closeFileLogger();
        if (savedPath) logger.info(`日志已保存: ${savedPath}`);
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
      console.log();

      // 13. 健康检查
      if (project.healthCheck && project.healthCheck.enabled && project.healthCheck.endpoint) {
        logger.step('开始健康检查');
        const healthSuccess = await healthCheck(conn, project.healthCheck, logger);
        if (!healthSuccess) {
          logger.warn('健康检查未通过，但部署流程已完成');
        }
      } else {
        if (!project.healthCheck) {
          logger.debug('项目未配置健康检查，跳过');
        } else if (!project.healthCheck.enabled) {
          logger.debug('健康检查已禁用，跳过');
        } else if (!project.healthCheck.endpoint) {
          logger.debug('健康检查端点未配置，跳过');
        }
      }

      // 部署完成
      logger.success('远程部署初始化完成！');
      logger.info(`服务器: ${server.name} (${server.host})`);
      logger.info(`项目: ${project.name}`);
      logger.info(`远程路径: ${remotePath}`);
      console.log();
      logger.info('已部署文件:');
      if (deployItems.includes('start.sh')) {
        logger.info('  - start.sh (启动脚本)');
      }
      if (deployItems.includes('bootstrap.yaml')) {
        logger.info('  - bootstrap.yaml (Spring Cloud 配置)');
      }
      if (deployItems.includes('jar')) {
        logger.info('  - jar 文件 (应用包)');
      }
      console.log();
      logger.info('后续步骤:');
      logger.info('  1. SSH 登录到服务器: ssh ${server.username}@${server.host}');
      logger.info('  2. 进入部署目录: cd ${remotePath}');
      logger.info('  3. 启动应用: ./start.sh start');
      logger.info('  4. 查看状态: ./start.sh status');
      logger.info('  5. 查看日志: ./start.sh log');
      logger.info('  6. 重启应用: ./start.sh restart');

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
    }

  } catch (err) {
    console.log();
    logger.error(`操作失败: ${err.message}`);
  } finally {
    const savedPath = closeFileLogger();
    if (savedPath) {
      console.log();
      logger.info(`日志已保存: ${savedPath}`);
    }
  }
}

/**
 * 提示选择服务器
 */
async function promptSelectServer(servers) {
  const { server } = await inquirer.prompt([
    {
      type: 'select',
      name: 'server',
      message: '选择部署服务器:',
      choices: servers.map((s) => ({
        name: `${s.name} (${s.host})`,
        value: s,
      })),
    },
  ]);
  return { server };
}

/**
 * 提示选择项目
 */
async function promptSelectProject(projects) {
  const { project } = await inquirer.prompt([
    {
      type: 'select',
      name: 'project',
      message: '选择部署项目:',
      choices: projects.map((p) => ({
        name: p.name,
        value: p,
      })),
    },
  ]);
  return { project };
}

/**
 * 提示输入远程路径
 */
async function promptRemotePath(defaultPath) {
  const { remotePath } = await inquirer.prompt([
    {
      type: 'input',
      name: 'remotePath',
      message: '请输入远程部署路径:',
      default: defaultPath || '/usr/local/webapps/myapp',
      validate: (input) => input ? true : '路径不能为空',
    },
  ]);
  return { remotePath };
}

/**
 * 提示配置 bootstrap.yaml 参数
 */
async function promptBootstrapConfig() {
  const answers = await inquirer.prompt([
    {
      type: 'input',
      name: 'appName',
      message: '应用名称 (spring.application.name):',
      default: 'myapp-server',
      validate: (input) => input ? true : '应用名称不能为空',
    },
    {
      type: 'input',
      name: 'nacosServer',
      message: 'Nacos 服务器地址 (spring.cloud.nacos.config.server-addr):',
      default: '127.0.0.1:8848',
      validate: (input) => input ? true : 'Nacos 服务器地址不能为空',
    },
    {
      type: 'input',
      name: 'namespace',
      message: 'Nacos 命名空间 (spring.cloud.nacos.config.namespace):',
      default: 'dev',
    },
    {
      type: 'input',
      name: 'prefix',
      message: '配置前缀 (spring.cloud.nacos.config.prefix):',
      default: (answers) => answers.appName || 'myapp-server',
    },
    {
      type: 'input',
      name: 'username',
      message: 'Nacos 用户名 (spring.cloud.nacos.config.username):',
      default: 'nacos',
    },
    {
      type: 'password',
      name: 'password',
      message: 'Nacos 密码 (spring.cloud.nacos.config.password):',
      default: 'nacos',
      mask: '*',
    },
  ]);

  return answers;
}

/**
 * 提示选择要部署的文件
 */
async function promptDeployItems() {
  const { deployItems } = await inquirer.prompt([
    {
      type: 'checkbox',
      name: 'deployItems',
      message: '选择要部署的文件:',
      choices: [
        { name: 'start.sh (启动脚本)', value: 'start.sh', checked: true },
        { name: 'bootstrap.yaml (Spring Cloud 配置)', value: 'bootstrap.yaml', checked: true },
        { name: 'jar 文件 (应用包)', value: 'jar', checked: true },
      ],
      validate: (input) => input.length > 0 ? true : '请至少选择一个文件',
    },
  ]);
  return { deployItems };
}

/**
 * 提示选择 jar 文件
 */
async function promptSelectJarFile(project) {
  // 先询问是选择具体文件还是目录
  const { selectMode } = await inquirer.prompt([
    {
      type: 'select',
      name: 'selectMode',
      message: '选择 jar 文件的方式:',
      choices: [
        { name: '直接指定 jar 文件路径', value: 'file' },
        { name: '从目录中选择 jar 文件', value: 'directory' },
      ],
    },
  ]);

  if (selectMode === 'file') {
    // 直接指定文件路径
    const { jarPath } = await inquirer.prompt([
      {
        type: 'input',
        name: 'jarPath',
        message: '请输入 jar 文件路径:',
        default: project.source?.localPath || '',
        validate: (input) => {
          if (!input) return 'jar 文件路径不能为空';
          if (!fs.existsSync(input)) return 'jar 文件不存在';
          if (!input.endsWith('.jar')) return '请选择 jar 文件';
          return true;
        },
      },
    ]);
    return { jarPath: path.resolve(jarPath) };
  } else {
    // 从目录中选择
    const { jarDir } = await inquirer.prompt([
      {
        type: 'input',
        name: 'jarDir',
        message: '请输入 jar 文件所在目录:',
        default: project.source?.localPath ? path.dirname(project.source.localPath) : process.cwd(),
        validate: (input) => {
          if (!input) return '目录路径不能为空';
          const absPath = path.resolve(input);
          if (!fs.existsSync(absPath)) return '目录不存在';
          const stat = fs.statSync(absPath);
          if (!stat.isDirectory()) return '请输入目录路径，而非文件';
          return true;
        },
      },
    ]);

    const absJarDir = path.resolve(jarDir);
    const jarFiles = fs.readdirSync(absJarDir)
      .filter(file => file.endsWith('.jar'))
      .map(file => ({
        name: file,
        value: path.join(absJarDir, file),
      }));

    if (jarFiles.length === 0) {
      logger.error(`目录中未找到 jar 文件: ${absJarDir}`);
      process.exit(1);
    }

    const { selectedJar } = await inquirer.prompt([
      {
        type: 'select',
        name: 'selectedJar',
        message: `选择要部署的 jar 文件 (共 ${jarFiles.length} 个):`,
        choices: jarFiles,
      },
    ]);

    return { jarPath: selectedJar };
  }
}

/**
 * 提示输入部署后执行命令
 */
async function promptPostDeploy(defaultCmd = '') {
  const { postCmd } = await inquirer.prompt([
    {
      type: 'input',
      name: 'postCmd',
      message: '部署后执行命令 (输入 "exit" 退出):',
      default: defaultCmd || undefined,
    },
  ]);
  return { postCmd };
}

/**
 * 确认部署信息
 */
async function promptConfirmDeploy(server, project, remotePath, deployItems, jarLocalPath) {
  const itemNames = deployItems.map(item => {
    if (item === 'jar') return 'jar 文件';
    return item;
  }).join(', ');

  console.log();
  logger.info('部署信息确认:');
  logger.info(`  服务器: ${server.name} (${server.host})`);
  logger.info(`  项目: ${project.name}`);
  logger.info(`  远程路径: ${remotePath}`);
  logger.info(`  部署文件: ${itemNames}`);
  
  if (jarLocalPath) {
    const jarFileName = path.basename(jarLocalPath);
    const jarFileSize = (fs.statSync(jarLocalPath).size / 1024 / 1024).toFixed(2);
    logger.info(`  jar 文件: ${jarLocalPath} (${jarFileSize} MB)`);
  }
  
  console.log();

  const { confirmed } = await inquirer.prompt([
    {
      type: 'confirm',
      name: 'confirmed',
      message: '确认执行部署?',
      default: false,
    },
  ]);

  return { confirmed };
}

/**
 * 部署 start.sh 到远程服务器
 */
async function deployStartSh(conn, remotePath) {
  logger.step('部署 start.sh');
  
  const startShTemplate = path.resolve(__dirname, '../../templates/start.sh');
  if (!fs.existsSync(startShTemplate)) {
    throw new Error('start.sh 模板文件不存在');
  }

  // 读取本地文件
  const startShContent = fs.readFileSync(startShTemplate, 'utf-8');
  
  // 通过 SFTP 上传
  await new Promise((resolve, reject) => {
    conn.sftp((err, sftp) => {
      if (err) {
        reject(err);
        return;
      }

      const remoteFile = `${remotePath}/start.sh`;
      const writeStream = sftp.createWriteStream(remoteFile, { mode: 0o755 });
      
      writeStream.on('close', () => {
        logger.success(`start.sh 已部署: ${remoteFile}`);
        resolve();
      });
      
      writeStream.on('error', (err) => {
        reject(err);
      });
      
      writeStream.write(startShContent);
      writeStream.end();
    });
  });
}

/**
 * 部署 bootstrap.yaml 到远程服务器
 */
async function deployBootstrap(conn, remotePath, config) {
  logger.step('部署 bootstrap.yaml');
  
  const bootstrapTemplate = path.resolve(__dirname, '../../templates/bootstrap.yaml');
  if (!fs.existsSync(bootstrapTemplate)) {
    throw new Error('bootstrap.yaml 模板文件不存在');
  }

  // 读取并替换模板变量
  let bootstrapContent = fs.readFileSync(bootstrapTemplate, 'utf-8');
  bootstrapContent = bootstrapContent
    .replace(/test-server/g, config.appName)
    .replace(/10\.0\.0\.15:8848/g, config.nacosServer)
    .replace(/test-2026/g, config.namespace)
    .replace(/'test-server'/g, `'${config.prefix}'`)
    .replace(/nacos  #登录到nacos管理平台的用户名/g, `${config.username}  #登录到nacos管理平台的用户名`)
    .replace(/nacos  #登录到nacos管理平台的密码/g, `${config.password}  #登录到nacos管理平台的密码`);

  // 通过 SFTP 上传
  await new Promise((resolve, reject) => {
    conn.sftp((err, sftp) => {
      if (err) {
        reject(err);
        return;
      }

      const remoteFile = `${remotePath}/bootstrap.yaml`;
      const writeStream = sftp.createWriteStream(remoteFile);
      
      writeStream.on('close', () => {
        logger.success(`bootstrap.yaml 已部署: ${remoteFile}`);
        resolve();
      });
      
      writeStream.on('error', (err) => {
        reject(err);
      });
      
      writeStream.write(bootstrapContent);
      writeStream.end();
    });
  });
}

/**
 * 部署 jar 文件到远程服务器
 */
async function deployJar(conn, remotePath, jarLocalPath) {
  logger.step('部署 jar 文件');
  
  const absJarPath = path.resolve(jarLocalPath);
  const jarFileName = path.basename(absJarPath);
  const remoteJarPath = `${remotePath}/${jarFileName}`;

  // 上传 jar 文件
  await new Promise((resolve, reject) => {
    conn.sftp((err, sftp) => {
      if (err) {
        reject(err);
        return;
      }

      logger.info(`上传: ${absJarPath}`);
      logger.info(`到: ${remoteJarPath}`);
      
      sftp.fastPut(absJarPath, remoteJarPath, (err) => {
        if (err) {
          reject(err);
        } else {
          logger.success(`jar 文件已部署: ${remoteJarPath}`);
          resolve();
        }
      });
    });
  });
}
