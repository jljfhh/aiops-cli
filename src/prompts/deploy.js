import inquirer from 'inquirer';
import chalk from 'chalk';
import fs from 'fs';
import path from 'path';
import { logger } from '../lib/logger.js';

/**
 * 退出选项标记
 */
export const EXIT_CHOICE = '__EXIT__';

/**
 * 选择部署服务器
 */
export function promptSelectServer(servers) {
  return inquirer.prompt([
    {
      type: 'select',
      name: 'server',
      message: '请选择部署服务器:',
      choices: [
        ...servers.map((s) => ({
          name: `${s.name} ${chalk.gray(`(${s.host}:${s.port || 22})`)}`,
          value: s,
        })),
        new inquirer.Separator(),
        { name: chalk.red('退出部署'), value: EXIT_CHOICE },
      ],
    },
  ]);
}

/**
 * 选择部署项目
 */
export function promptSelectProject(projects) {
  return inquirer.prompt([
    {
      type: 'select',
      name: 'project',
      message: '请选择部署项目:',
      choices: [
        ...projects.map((p) => {
          const typeTag = p.type === 'frontend' ? '前端' : p.type === 'backend' ? '后端' : p.type;
          const descTag = p.desc ? chalk.gray(` - ${p.desc}`) : '';
          return {
            name: `${p.name} ${chalk.gray(`[${typeTag}]`)}${descTag}`,
            value: p,
          };
        }),
        new inquirer.Separator(),
        { name: chalk.red('退出部署'), value: EXIT_CHOICE },
      ],
    },
  ]);
}

/**
 * 输入本地路径
 */
export function promptInputLocalPath(defaultPath = '') {
  const hasDefault = defaultPath && defaultPath.trim() !== '';
  const message = hasDefault 
    ? `请输入本地部署文件路径 ${chalk.gray(`(默认: ${defaultPath})`)}:`
    : '请输入本地部署文件路径:';
    
  return inquirer.prompt([
    {
      type: 'input',
      name: 'localPath',
      message: message,
      default: defaultPath || undefined,
      validate: (input) => {
        // 如果用户直接回车且有默认值,使用默认值
        const pathToCheck = (input && input.trim()) ? input.trim() : (defaultPath || '');
        if (!pathToCheck) return '路径不能为空';
        const resolved = path.resolve(pathToCheck);
        if (!fs.existsSync(resolved)) return `路径不存在: ${resolved}`;
        return true;
      },
    },
  ]);
}

/**
 * 根据项目类型过滤文件
 * - backend: 只显示 *.jar 文件
 * - frontend: 只显示 dist 目录
 * - 其他: 显示全部非隐藏文件
 */
function filterByType(entries, projectType, dirPath) {
  if (projectType === 'backend') {
    return entries.filter((e) => !e.name.startsWith('.') && e.isFile() && e.name.endsWith('.jar'));
  }
  if (projectType === 'frontend') {
    return entries.filter((e) => !e.name.startsWith('.') && e.isDirectory() && e.name === 'dist');
  }
  return entries.filter((e) => !e.name.startsWith('.'));
}

/**
 * 目录无可部署文件时，提示退出或重新指定目录
 */
export function promptEmptyDirectory(dirPath, projectType) {
  let typeHint = '';
  if (projectType === 'backend') {
    typeHint = ' (未找到 .jar 文件)';
  } else if (projectType === 'frontend') {
    typeHint = ' (未找到 dist 目录)';
  } else {
    typeHint = ' (目录为空)';
  }

  logger.warn(`目录中无可部署文件: ${dirPath}${typeHint}`);

  return inquirer.prompt([
    {
      type: 'select',
      name: 'action',
      message: '请选择操作:',
      choices: [
        { name: '重新指定目录', value: 'retry' },
        { name: chalk.red('退出部署'), value: 'exit' },
      ],
    },
  ]);
}

/**
 * 从目录中选择要部署的文件/目录
 * @param {string} dirPath - 目录路径
 * @param {string} [projectType] - 项目类型 (frontend/backend)
 */
export async function promptSelectFiles(dirPath, projectType) {
  const resolved = path.resolve(dirPath);
  const allEntries = fs.readdirSync(resolved, { withFileTypes: true });
  const entries = filterByType(allEntries, projectType, resolved);

  if (entries.length === 0) {
    const { action } = await promptEmptyDirectory(resolved, projectType);
    if (action === 'exit') {
      return { selectedFiles: [], dirPath: resolved, exit: true };
    }
    // 用户选择重新指定目录
    const newLocalResult = await promptInputLocalPath();
    const newPath = path.resolve(newLocalResult.localPath);
    const newStat = fs.statSync(newPath);
    if (newStat.isDirectory()) {
      return promptSelectFiles(newPath, projectType);
    }
    // 用户指定了文件而非目录，直接返回
    return { selectedFiles: [path.basename(newPath)], dirPath: path.dirname(newPath) };
  }

  const choices = entries
    .map((e) => {
      const icon = e.isDirectory() ? '📁' : '📄';
      const size = e.isDirectory() ? '' : formatFileSize(path.join(resolved, e.name));
      return {
        name: `${icon} ${e.name}${size ? chalk.gray(` (${size})`) : ''}`,
        value: e.name,
        checked: true,
      };
    });

  return inquirer.prompt([
    {
      type: 'checkbox',
      name: 'selectedFiles',
      message: `请选择要部署的文件 ${chalk.gray(`(${resolved})`)}:`,
      choices,
      validate: (answer) => {
        if (answer.length < 1) return '至少选择一个文件';
        return true;
      },
    },
  ]);
}

/**
 * 输入远程部署路径
 */
export function promptInputRemotePath(defaultPath = '') {
  return inquirer.prompt([
    {
      type: 'input',
      name: 'remotePath',
      message: '请输入远程部署目录:',
      default: defaultPath || undefined,
      validate: (input) => {
        if (!input.trim()) return '路径不能为空';
        if (!input.startsWith('/')) return '远程路径必须是绝对路径';
        return true;
      },
    },
  ]);
}

/**
 * 选择项目来源
 */
export function promptSelectSource() {
  return inquirer.prompt([
    {
      type: 'select',
      name: 'source',
      message: '请选择项目来源:',
      choices: [
        { name: '本地代码 (当前目录)', value: 'local' },
        { name: 'Git 仓库 (远程克隆)', value: 'git' },
        new inquirer.Separator(),
        { name: chalk.red('退出部署'), value: EXIT_CHOICE },
      ],
    },
  ]);
}

/**
 * 是否需要编译
 */
export function promptShouldBuild(project) {
  const buildCmd = project.build?.buildCmd || '未配置';
  const installCmd = project.build?.installCmd || '';
  const fullCmd = [installCmd, buildCmd].filter(Boolean).join(' && ');

  return inquirer.prompt([
    {
      type: 'select',
      name: 'shouldBuild',
      message: `是否需要编译? ${chalk.gray(`(${fullCmd})`)}`,
      choices: [
        { name: '是 - 执行编译命令', value: true },
        { name: '否 - 直接使用已有产物', value: false },
        new inquirer.Separator(),
        { name: chalk.red('退出部署'), value: EXIT_CHOICE },
      ],
    },
  ]);
}

/**
 * 部署后执行命令
 */
export function promptPostDeploy(defaultCmd = '') {
  return inquirer.prompt([
    {
      type: 'input',
      name: 'postCmd',
      message: `部署后执行命令 ${chalk.gray('(输入 "exit" 退出)')}:`,
      default: defaultCmd || undefined,
    },
  ]);
}

/**
 * 确认部署
 */
export function promptConfirmDeploy(server, project, source, shouldBuild, specifiedPath = null, specifiedRemote = null, selectedFiles = null) {
  const remotePath = specifiedRemote || project.remotePath;

  console.log();
  console.log(chalk.bold.cyan('  部署确认'));
  console.log(chalk.gray('  ──────────────────────────────────'));
  console.log(`  ${chalk.white('目标服务器:')} ${server.name} (${server.host})`);
  console.log(`  ${chalk.white('部署项目:')}   ${project.name} [${project.type}]`);
  if (specifiedPath) {
    console.log(`  ${chalk.white('部署文件:')}   ${chalk.green(specifiedPath)}`);
    if (selectedFiles && selectedFiles.length > 0) {
      console.log(`  ${chalk.white('选中文件:')}   ${chalk.cyan(selectedFiles.join(', '))}`);
    }
  } else {
    console.log(`  ${chalk.white('项目来源:')}   ${source === 'local' ? '本地代码' : 'Git 仓库'}`);
    console.log(`  ${chalk.white('编译步骤:')}   ${shouldBuild ? '是' : '否'}`);
  }
  if (specifiedRemote) {
    console.log(`  ${chalk.white('远程路径:')}   ${chalk.green(remotePath)} ${chalk.gray('(指定)')}`);
  } else {
    console.log(`  ${chalk.white('远程路径:')}   ${remotePath}`);
  }
  console.log(chalk.gray('  ──────────────────────────────────'));
  console.log();

  return inquirer.prompt([
    {
      type: 'confirm',
      name: 'confirmed',
      message: '确认开始部署?',
      default: true,
    },
  ]);
}

/**
 * 询问是否清理临时文件
 * @param {string[]} tempPaths - 临时文件/目录路径列表
 */
export function promptConfirmCleanup(tempPaths) {
  if (!tempPaths || tempPaths.length === 0) return { cleanup: false };

  console.log();
  console.log(chalk.yellow('  以下临时文件/目录可以清理:'));
  tempPaths.forEach((p) => console.log(chalk.gray(`    - ${p}`)));
  console.log();

  return inquirer.prompt([
    {
      type: 'confirm',
      name: 'cleanup',
      message: '是否清理上述临时文件？',
      default: true,
    },
  ]);
}

/**
 * 格式化文件大小
 */
function formatFileSize(filePath) {
  try {
    const stats = fs.statSync(filePath);
    const bytes = stats.size;
    if (bytes < 1024) return `${bytes}B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)}GB`;
  } catch {
    return '';
  }
}
