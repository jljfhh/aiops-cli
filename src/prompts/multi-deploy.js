import inquirer from 'inquirer';
import chalk from 'chalk';
import { EXIT_CHOICE } from './deploy.js';

/**
 * 选择要部署的项目名称分组（同名的多个实例归为一组）
 * @param {Map<string, Array>} projectGroups - 按 name 分组的项目 Map
 */
export function promptSelectProjectGroup(projectGroups) {
  const choices = [];
  for (const [name, instances] of projectGroups) {
    const type = instances[0].type || 'unknown';
    const typeTag = type === 'frontend' ? '前端' : type === 'backend' ? '后端' : type;
    const countTag = chalk.yellow(`(${instances.length} 个实例)`);
    const descs = instances.map((i) => i.desc).filter(Boolean);
    const descPreview = descs.length > 0
      ? chalk.gray(` - ${descs.slice(0, 2).join(', ')}${descs.length > 2 ? '...' : ''}`)
      : '';
    choices.push({
      name: `${name} ${chalk.gray(`[${typeTag}]`)} ${countTag}${descPreview}`,
      value: name,
    });
  }

  choices.push(new inquirer.Separator());
  choices.push({ name: chalk.red('退出部署'), value: EXIT_CHOICE });

  return inquirer.prompt([
    {
      type: 'select',
      name: 'projectName',
      message: '请选择要批量部署的项目:',
      choices,
    },
  ]);
}

/**
 * 选择要部署的目标实例（从同名的多个实例中选择）
 * @param {Array} instances - 同名项目实例列表
 */
export function promptSelectTargets(instances) {
  const choices = instances.map((inst, idx) => ({
    name: `${chalk.cyan(`[${idx + 1}]`)} ${inst.remotePath}${inst.desc ? chalk.gray(` - ${inst.desc}`) : ''}`,
    value: inst,
    checked: true,
  }));

  return inquirer.prompt([
    {
      type: 'checkbox',
      name: 'targets',
      message: '请选择要部署的目标路径 (默认全选):',
      choices,
      validate: (answer) => {
        if (answer.length < 1) return '至少选择一个目标';
        return true;
      },
    },
  ]);
}

/**
 * 确认多目标部署
 */
export function promptConfirmMultiDeploy(server, projectName, targets, source, shouldBuild, specifiedPath, selectedFiles) {
  console.log();
  console.log(chalk.bold.cyan('  批量部署确认'));
  console.log(chalk.gray('  ──────────────────────────────────'));
  console.log(`  ${chalk.white('目标服务器:')}   ${server.name} (${server.host})`);
  console.log(`  ${chalk.white('部署项目:')}     ${projectName}`);
  console.log(`  ${chalk.white('目标数量:')}     ${chalk.yellow(`${targets.length} 个实例`)}`);

  if (specifiedPath) {
    console.log(`  ${chalk.white('部署文件:')}     ${chalk.green(specifiedPath)}`);
    if (selectedFiles && selectedFiles.length > 0) {
      console.log(`  ${chalk.white('选中文件:')}     ${chalk.cyan(selectedFiles.join(', '))}`);
    }
  } else {
    console.log(`  ${chalk.white('项目来源:')}     ${source === 'local' ? '本地代码' : 'Git 仓库'}`);
    console.log(`  ${chalk.white('编译步骤:')}     ${shouldBuild ? '是' : '否'}`);
  }

  console.log();
  console.log(chalk.white('  部署目标路径:'));
  targets.forEach((t, i) => {
    console.log(`    ${chalk.cyan(`[${i + 1}]`)} ${t.remotePath}${t.desc ? chalk.gray(` (${t.desc})`) : ''}`);
  });
  console.log(chalk.gray('  ──────────────────────────────────'));
  console.log();

  return inquirer.prompt([
    {
      type: 'confirm',
      name: 'confirmed',
      message: `确认批量部署到 ${targets.length} 个目标?`,
      default: true,
    },
  ]);
}

/**
 * 部署后执行命令（可选：统一或逐个）
 */
export function promptPostDeployMode(defaultCmd = '') {
  return inquirer.prompt([
    {
      type: 'input',
      name: 'postCmd',
      message: `部署后执行命令 ${chalk.gray('(输入 "exit" 退出, 留空跳过)')}:`,
      default: defaultCmd || undefined,
    },
  ]);
}
