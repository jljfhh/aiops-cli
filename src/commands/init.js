import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import inquirer from 'inquirer';
import { logger } from '../lib/logger.js';
import { getConfigPath, configExists } from '../lib/config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function initCommand() {
  const targetPath = getConfigPath();
  const templatePath = path.resolve(__dirname, '../../templates/aiops.config.yaml');

  if (!fs.existsSync(templatePath)) {
    logger.error('配置模板文件不存在，请重新安装 aiops-cli');
    process.exit(1);
  }

  // 如果配置文件已存在，提示是否覆盖
  if (configExists()) {
    logger.warn(`配置文件已存在: ${targetPath}`);
    const { overwrite } = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'overwrite',
        message: '是否覆盖现有配置文件?',
        default: false,
      },
    ]);

    if (!overwrite) {
      logger.info('已取消操作，保留现有配置文件');
      return;
    }
    
    logger.info('将覆盖现有配置文件');
  }

  try {
    fs.copyFileSync(templatePath, targetPath);
    logger.success(`配置文件已生成: ${targetPath}`);
    logger.info('请根据实际环境修改配置文件中的服务器和项目信息');
  } catch (err) {
    logger.error(`生成配置文件失败: ${err.message}`);
    process.exit(1);
  }
}
