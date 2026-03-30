#!/usr/bin/env node
'use strict';

const { Command } = require('commander');
const path = require('path');
const { scanFiles, parseSinceDate } = require('../core/scanner');
const { copyFiles } = require('../core/copier');

const program = new Command();

program
  .name('file-pick')
  .description('根据时间条件提取文件，保持原始目录结构')
  .version('1.0.0')
  .requiredOption('-s, --src <path>', '源目录路径')
  .requiredOption('-d, --dest <path>', '目标目录路径')
  .requiredOption(
    '-t, --since <datetime>',
    '时间基准点，提取此时间之后创建或修改的文件\n示例: "2026-03-01 00:00:00" 或 "2026-03-01T00:00:00"'
  )
  .option(
    '-e, --exclude <rules>',
    '排除规则（逗号分隔），支持: 目录名、文件名、glob后缀(*.log)\n示例: "node_modules,.git,*.log,temp.txt"',
    ''
  )
  .option('--dry-run', '仅预览，不实际复制文件', false)
  .option('-v, --verbose', '显示详细日志', false);

program.parse(process.argv);

const opts = program.opts();

// ---- 参数验证 ----
const srcPath = path.resolve(opts.src);
const destPath = path.resolve(opts.dest);
const sinceDate = parseSinceDate(opts.since);

if (!sinceDate || isNaN(sinceDate.getTime())) {
  console.error(`[错误] --since 日期格式无效: "${opts.since}"`);
  console.error('  支持格式: "2026-03-01 00:00:00" 或 "2026-03-30T10:30"');
  process.exit(1);
}

const fs = require('fs');
if (!fs.existsSync(srcPath)) {
  console.error(`[错误] 源目录不存在: ${srcPath}`);
  process.exit(1);
}

// ---- 主逻辑 ----
async function main() {
  const isDryRun = opts.dryRun;
  const isVerbose = opts.verbose;
  const excludeRules = opts.exclude ? opts.exclude.split(',').map(r => r.trim()).filter(Boolean) : [];

  console.log('');
  console.log('========================================');
  console.log('  file-pick - 文件提取工具');
  console.log('========================================');
  console.log(`  源目录   : ${srcPath}`);
  console.log(`  目标目录 : ${destPath}`);
  console.log(`  时间基准 : ${sinceDate.toLocaleString()}`);
  if (excludeRules.length > 0) {
    console.log(`  排除规则 : ${excludeRules.join(', ')}`);
  }
  if (isDryRun) {
    console.log('  模式     : 预览（dry-run，不实际复制）');
  }
  console.log('========================================');
  console.log('');

  // 扫描阶段
  console.log('[1/2] 扫描文件...');
  const startScan = Date.now();

  let scannedCount = 0;
  const files = await scanFiles({
    src: srcPath,
    since: sinceDate,
    exclude: excludeRules,
    onProgress: (item) => {
      scannedCount++;
      if (isVerbose) {
        console.log(`  [扫描] ${item.relPath}  (修改: ${item.mtime.toLocaleString()})`);
      } else if (scannedCount % 50 === 0) {
        process.stdout.write(`\r  已发现 ${scannedCount} 个文件...`);
      }
    },
  });

  if (!isVerbose && scannedCount > 0) process.stdout.write('\r');
  const scanTime = ((Date.now() - startScan) / 1000).toFixed(2);
  console.log(`  扫描完成：发现 ${files.length} 个符合条件的文件  (耗时 ${scanTime}s)`);
  console.log('');

  if (files.length === 0) {
    console.log('[提示] 没有找到符合条件的文件，程序退出。');
    return;
  }

  // 复制阶段
  console.log(`[2/2] ${isDryRun ? '预览文件列表' : '复制文件'}...`);
  const startCopy = Date.now();

  const result = await copyFiles({
    dest: destPath,
    srcDir: srcPath,
    files,
    dryRun: isDryRun,
    onFile: ({ relPath, status, error }) => {
      if (isDryRun) {
        console.log(`  [预览] ${relPath}`);
      } else if (status === 'ok') {
        if (isVerbose) console.log(`  [复制] ${relPath}`);
      } else if (status === 'error') {
        console.error(`  [错误] ${relPath}: ${error}`);
      }
    },
  });

  const copyTime = ((Date.now() - startCopy) / 1000).toFixed(2);
  console.log('');
  console.log('========================================');
  if (isDryRun) {
    console.log(`  预览完成`);
    console.log(`  将复制 ${result.copied} 个文件`);
  } else {
    console.log(`  提取完成`);
    console.log(`  成功复制 : ${result.copied} 个文件  (耗时 ${copyTime}s)`);
    if (result.skipped > 0) {
      console.log(`  跳过/失败: ${result.skipped} 个文件`);
    }
    console.log(`  输出目录 : ${result.destRoot}`);
  }
  if (result.errors.length > 0) {
    console.log('');
    console.log('  错误详情:');
    result.errors.forEach(e => console.error(`    - ${e.relPath}: ${e.error}`));
  }
  console.log('========================================');
  console.log('');
}

main().catch(err => {
  console.error('[致命错误]', err.message);
  process.exit(1);
});
