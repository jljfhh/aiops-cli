import chalk from 'chalk';
import { loadConfig, getProjectsByServer } from '../lib/config.js';
import { logger } from '../lib/logger.js';
import { writeFileSync } from 'fs';
import { resolve } from 'path';
import open from 'open';

const SERVER_BOX_WIDTH = 48;
const PROJECT_COL_WIDTH = 32;
const PROJECT_GAP = 3;
const MAX_PROJECTS_PER_ROW = 3;

/**
 * 绘制水平线
 */
function hLine(width, char = '─') {
  return char.repeat(width);
}

/**
 * 构建项目信息块
 */
function buildProjectLines(project) {
  const typeLabel =
    project.type === 'frontend'
      ? chalk.magenta('前端')
      : project.type === 'backend'
        ? chalk.blue('后端')
        : chalk.gray(project.type || '未知');

  const name = chalk.bold.white(project.name);
  const type = chalk.gray('[') + typeLabel + chalk.gray(']');
  const desc = project.desc ? chalk.gray(project.desc) : '';
  const remotePath = project.remotePath
    ? chalk.gray('📂 ') + chalk.cyan(project.remotePath)
    : chalk.gray('📂 未配置路径');

  const postDeploy = project.postDeploy
    ? chalk.gray('⚙ ') + chalk.yellow(project.postDeploy)
    : '';

  const lines = [`${name} ${type}`];
  if (desc) lines.push(desc);
  lines.push(remotePath);
  if (postDeploy) lines.push(postDeploy);

  return lines;
}

/**
 * 将文本行包装进边框
 */
function wrapInBox(lines, innerWidth) {
  const top = chalk.gray('┌' + hLine(innerWidth) + '┐');
  const bottom = chalk.gray('└' + hLine(innerWidth) + '┘');
  const body = lines.map((line) => {
    const visibleLen = line.replace(/\x1B\[[0-9;]*m/g, '').length;
    const padding = Math.max(0, innerWidth - visibleLen);
    return chalk.gray('│') + ' ' + line + ' '.repeat(padding) + chalk.gray('│');
  });
  return [top, ...body, bottom];
}

/**
 * 将多个框横向拼接为一行
 */
function joinBoxes(boxes, boxWidth, gap = 3) {
  if (boxes.length === 0) return [];

  const maxLines = Math.max(...boxes.map((b) => b.length));
  const result = [];

  for (let i = 0; i < maxLines; i++) {
    const parts = boxes.map((box, idx) => {
      const line = box[i] || '';
      const visibleLen = line.replace(/\x1B\[[0-9;]*m/g, '').length;
      const padding = Math.max(0, boxWidth - visibleLen);
      const trailing = idx < boxes.length - 1 ? ' '.repeat(gap) : '';
      return line + ' '.repeat(padding) + trailing;
    });
    result.push(parts.join(''));
  }

  return result;
}

/**
 * 绘制连接线和项目框（支持多行项目自动换行）
 */
function drawProjects(projects, indent) {
  if (projects.length === 0) {
    console.log(chalk.gray(`${indent}│`));
    console.log(chalk.gray(`${indent}└── `) + chalk.gray('(无关联项目)'));
    return;
  }

  // 将项目分组（每行最多 MAX_PROJECTS_PER_ROW 个）
  const rows = [];
  for (let i = 0; i < projects.length; i += MAX_PROJECTS_PER_ROW) {
    rows.push(projects.slice(i, i + MAX_PROJECTS_PER_ROW));
  }

  // 服务器底部竖线
  console.log(chalk.gray(`${indent}│`));

  rows.forEach((rowProjects, rowIdx) => {
    const count = rowProjects.length;
    const boxInnerWidth = PROJECT_COL_WIDTH - 2;
    const totalWidth = count * PROJECT_COL_WIDTH + (count - 1) * PROJECT_GAP;
    const serverVPos = Math.floor(SERVER_BOX_WIDTH / 2);

    if (count === 1) {
      // 单项目：直线连接
      console.log(chalk.gray(`${indent}│`));
      const center = Math.floor(SERVER_BOX_WIDTH / 2);
      const arrowOffset = center;
      console.log(`${indent}${' '.repeat(arrowOffset)}${chalk.gray('▼')}`);
    } else {
      // 多项目：横线+分支
      const firstCenter = Math.floor(PROJECT_COL_WIDTH / 2);
      const lastCenter =
        (count - 1) * (PROJECT_COL_WIDTH + PROJECT_GAP) +
        Math.floor(PROJECT_COL_WIDTH / 2);

      // 绘制横线 + 分支点
      let connectorLine = '';
      for (let i = 0; i <= lastCenter; i++) {
        if (i === serverVPos) {
          connectorLine += chalk.gray(rowIdx === 0 ? '┼' : '┬');
        } else if (
          rowProjects.some(
            (_, idx) => i === idx * (PROJECT_COL_WIDTH + PROJECT_GAP) + firstCenter
          )
        ) {
          connectorLine += chalk.gray('┬');
        } else if (i > firstCenter && i < lastCenter) {
          connectorLine += chalk.gray('─');
        } else {
          connectorLine += ' ';
        }
      }
      console.log(`${indent}${connectorLine}`);

      // 箭头行
      let arrowLine = '';
      rowProjects.forEach((_, idx) => {
        const center = idx * (PROJECT_COL_WIDTH + PROJECT_GAP) + firstCenter;
        const currentLen = arrowLine.replace(/\x1B\[[0-9;]*m/g, '').length;
        arrowLine += ' '.repeat(Math.max(0, center - currentLen)) + chalk.gray('▼');
      });
      console.log(`${indent}${arrowLine}`);
    }

    // 项目框
    const projectBoxes = rowProjects.map((p) => {
      const lines = buildProjectLines(p);
      return wrapInBox(lines, boxInnerWidth);
    });

    const joinedLines = joinBoxes(projectBoxes, PROJECT_COL_WIDTH, PROJECT_GAP);
    joinedLines.forEach((line) => console.log(`${indent}${line}`));

    // 多行项目之间加空行
    if (rowIdx < rows.length - 1) {
      console.log(chalk.gray(`${indent}│`));
    }
  });
}

// ── Mermaid 相关 ──

/**
 * 生成 Mermaid 图代码
 */
function generateMermaidCode(serverProjectMap) {
  const lines = ['graph TB'];

  for (const { server, projects } of serverProjectMap) {
    const serverId = sanitizeId(server.name);
    const authLabel = server.keyFile ? '[key] 密钥' : server.password ? '[lock] 密码' : '[warn] 未配置';
    const port = server.port || 22;

    lines.push(
      `  ${serverId}["<b>${escapeHtml(server.name)}</b><br>${escapeHtml(server.host)}:${port}<br>用户: ${escapeHtml(server.username)} | 认证: ${authLabel}"]`
    );

    if (projects.length === 0) {
      const emptyId = `${serverId}_empty`;
      lines.push(`  ${emptyId}("<i>无关联项目</i>")`);
      lines.push(`  ${serverId} --> ${emptyId}`);
      continue;
    }

    // 按项目名称分组（同名项目合并显示）
    const grouped = groupProjectsByName(projects);

    for (const [projName, projList] of grouped) {
      const projId = `${serverId}_${sanitizeId(projName)}`;
      const typeLabel =
        projList[0].type === 'frontend'
          ? '前端'
          : projList[0].type === 'backend'
            ? '后端'
            : projList[0].type || '未知';

      const descLines = projList
        .map((p) => {
          const desc = p.desc ? escapeHtml(p.desc) : '';
          const path = p.remotePath ? `📂 ${escapeHtml(p.remotePath)}` : '';
          return desc + (desc && path ? '<br>' : '') + path;
        })
        .join('<br>---<br>');

      const postDeploy = projList[0].postDeploy
        ? `<br>⚙ ${escapeHtml(projList[0].postDeploy)}`
        : '';

      lines.push(
        `  ${projId}["<b>${escapeHtml(projName)}</b> ${typeLabel}<br>---<br>${descLines}${postDeploy}"]`
      );
      lines.push(`  ${serverId} --> ${projId}`);
    }
  }

  // 添加样式
  lines.push('');
  lines.push('  classDef serverStyle fill:#1a1a2e,stroke:#e94560,stroke-width:2px,color:#fff');
  lines.push('  classDef frontendStyle fill:#16213e,stroke:#0f3460,stroke-width:2px,color:#e2e2e2');
  lines.push('  classDef backendStyle fill:#0f3460,stroke:#533483,stroke-width:2px,color:#e2e2e2');

  // 应用服务器样式
  for (const { server } of serverProjectMap) {
    lines.push(`  class ${sanitizeId(server.name)} serverStyle`);
  }
  // 应用项目样式
  for (const { server, projects } of serverProjectMap) {
    const grouped = groupProjectsByName(projects);
    for (const [projName, projList] of grouped) {
      const projId = `${sanitizeId(server.name)}_${sanitizeId(projName)}`;
      const style = projList[0].type === 'frontend' ? 'frontendStyle' : 'backendStyle';
      lines.push(`  class ${projId} ${style}`);
    }
  }

  return lines.join('\n');
}

/**
 * 将项目名称转为安全 ID（仅支持字母、数字、下划线）
 */
function sanitizeId(name) {
  // 将所有非 ASCII 字母数字字符替换为下划线
  let id = name.replace(/[^a-zA-Z0-9]/g, '_');
  
  // 如果结果为空或全是下划线，生成唯一 ID
  if (!id || /^_+$/.test(id)) {
    // 使用名称的 hash 作为唯一标识
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = ((hash << 5) - hash + name.charCodeAt(i)) | 0;
    }
    id = 'n' + Math.abs(hash).toString(36);
  }
  
  // 确保不以数字开头
  if (/^[0-9]/.test(id)) {
    id = 'n' + id;
  }
  
  // 压缩连续下划线
  id = id.replace(/_+/g, '_').replace(/^_|_$/g, '');
  
  return id || 'node';
}

/**
 * HTML 转义（用于 mermaid 节点文本）
 */
function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 按项目名称分组
 */
function groupProjectsByName(projects) {
  const map = new Map();
  for (const p of projects) {
    if (!map.has(p.name)) map.set(p.name, []);
    map.get(p.name).push(p);
  }
  return map;
}

/**
 * 生成 Mermaid HTML 文件并在浏览器中打开
 */
async function renderMermaidHtml(mermaidCode) {
  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>AIOps 部署拓扑图</title>
  <script src="https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js"><\/script>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: linear-gradient(135deg, #0f0c29, #302b63, #24243e);
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 40px 20px;
    }
    h1 {
      color: #e2e2e2;
      font-size: 24px;
      margin-bottom: 8px;
      letter-spacing: 2px;
    }
    .subtitle {
      color: #888;
      font-size: 14px;
      margin-bottom: 32px;
    }
    .mermaid {
      background: rgba(255,255,255,0.03);
      border: 1px solid rgba(255,255,255,0.08);
      border-radius: 16px;
      padding: 32px;
      max-width: 95vw;
      overflow: auto;
      backdrop-filter: blur(10px);
    }
  </style>
</head>
<body>
  <h1>🚀 AIOps 部署拓扑图</h1>
  <p class="subtitle">由 aiops-cli 自动生成</p>
  <div class="mermaid">
${mermaidCode}
  </div>
  <script>
    mermaid.initialize({
      startOnLoad: true,
      theme: 'dark',
      flowchart: { useMaxWidth: true, htmlLabels: true, curve: 'basis' },
      themeVariables: {
        primaryColor: '#1a1a2e',
        primaryTextColor: '#e2e2e2',
        primaryBorderColor: '#e94560',
        lineColor: '#e94560',
        secondaryColor: '#16213e',
        tertiaryColor: '#0f3460',
        fontSize: '14px'
      }
    });
  <\/script>
</body>
</html>`;

  const outputPath = resolve(process.cwd(), 'aiops-topology.html');
  writeFileSync(outputPath, html, 'utf-8');
  logger.success(`Mermaid 拓扑图已生成: ${outputPath}`);

  try {
    await open(outputPath);
    logger.info('已在浏览器中打开拓扑图');
  } catch {
    logger.info(`请手动打开文件查看拓扑图: ${outputPath}`);
  }
}

// ── 主命令 ──

export async function topologyCommand(options = {}) {
  const config = loadConfig();

  if (config.servers.length === 0) {
    logger.warn('未配置任何服务器，请先运行 `aiops init` 并编辑配置文件');
    return;
  }

  // 构建服务器-项目映射（支持过滤）
  let serverProjectMap = [];

  for (const server of config.servers) {
    // 按服务器名称过滤
    if (options.server && server.name !== options.server) {
      continue;
    }

    let projects = getProjectsByServer(config, server.name);

    // 按项目名称过滤
    if (options.name) {
      projects = projects.filter((p) => p.name === options.name);
    }

    serverProjectMap.push({ server, projects });
  }

  if (serverProjectMap.length === 0) {
    if (options.server) {
      logger.warn(`未找到名称为 "${options.server}" 的服务器`);
    } else if (options.name) {
      logger.warn(`未找到名称为 "${options.name}" 的项目`);
    }
    return;
  }

  // Mermaid 模式
  if (options.mermaid) {
    const mermaidCode = generateMermaidCode(serverProjectMap);
    await renderMermaidHtml(mermaidCode);
    return;
  }

  // ASCII 模式
  logger.title('服务器部署拓扑图');
  console.log();

  const indent = '  ';

  serverProjectMap.forEach(({ server, projects }, serverIndex) => {
    // ── 服务器框 ──
    const authLabel = server.keyFile
      ? chalk.green('🔑 密钥')
      : server.password
        ? chalk.yellow('🔒 密码')
        : chalk.red('⚠ 未配置');

    const line1 = `${chalk.bold.white(server.name)} ${chalk.gray(`(${server.host}:${server.port || 22})`)}`;
    const line2 = `${chalk.gray('用户:')} ${server.username}  ${chalk.gray('认证:')} ${authLabel}`;

    const serverBox = wrapInBox([line1, line2], SERVER_BOX_WIDTH);
    serverBox.forEach((line) => console.log(`${indent}${line}`));

    // ── 项目区域 ──
    drawProjects(projects, indent);

    // 服务器之间分隔
    if (serverIndex < serverProjectMap.length - 1) {
      console.log();
      console.log(chalk.gray(`${indent}${'·'.repeat(SERVER_BOX_WIDTH + 4)}`));
      console.log();
    }
  });

  console.log();

  // 统计信息
  const totalServers = serverProjectMap.length;
  const totalProjects = serverProjectMap.reduce((sum, { projects }) => sum + projects.length, 0);
  const uniqueProjects = new Set(
    serverProjectMap.flatMap(({ projects }) => projects.map((p) => p.name))
  ).size;

  logger.info(
    `共 ${totalServers} 台服务器, ${totalProjects} 个部署关系, ${uniqueProjects} 个独立项目`
  );
}
