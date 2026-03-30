'use strict';

const fs = require('fs');
const path = require('path');
const { minimatch } = require('minimatch');

/**
 * 解析时间基准字符串为 Date 对象（返回 UTC 时间）
 * 支持格式：
 *   - "2026-03-01T10:30"        （datetime-local，末尾无秒）
 *   - "2026-03-01T10:30:00"     （ISO 8601）
 *   - "2026-03-01 10:30:00"     （空格分隔，CLI 常用）
 * @param {string|Date} input
 * @returns {Date}
 */
function parseSinceDate(input) {
  if (input instanceof Date) return input;
  const s = String(input).trim();
  // datetime-local 格式: "2026-03-30T10:30" → 补上秒并当作 UTC 时间解析
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) {
    const [datePart, timePart] = s.split('T');
    const [y, mo, d] = datePart.split('-').map(Number);
    const [h, mi] = timePart.split(':').map(Number);
    return new Date(Date.UTC(y, mo - 1, d, h, mi, 0));
  }
  // ISO 8601 格式（带秒）: "2026-03-01T10:30:00" → UTC 时间
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(s)) {
    const [datePart, timePart] = s.split('T');
    const [y, mo, d] = datePart.split('-').map(Number);
    const [h, mi, sec] = timePart.split(':').map(Number);
    return new Date(Date.UTC(y, mo - 1, d, h, mi, sec));
  }
  // 空格分隔格式: "2026-03-01 10:30:00" → 当作本地时间解析
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) {
    const [datePart, timePart] = s.split(' ');
    const [y, mo, d] = datePart.split('-').map(Number);
    const [h, mi, sec] = timePart.split(':').map(Number);
    return new Date(y, mo - 1, d, h, mi, sec);
  }
  // 其他格式用默认 Date 解析兜底（假设输入是本地时间）
  const d = new Date(s);
  if (!isNaN(d.getTime())) return d;
  return new Date(0); // 无效则返回 epoch
}

/**
 * 解析排除规则列表
 * 支持：目录名（无通配符）、文件名（无通配符）、glob 后缀（*.log）
 * @param {string|string[]} excludeInput 逗号分隔的字符串或数组
 * @returns {string[]}
 */
function parseExcludeRules(excludeInput) {
  if (!excludeInput) return [];
  if (Array.isArray(excludeInput)) {
    return excludeInput.map(r => r.trim()).filter(Boolean);
  }
  return excludeInput.split(',').map(r => r.trim()).filter(Boolean);
}

/**
 * 判断给定路径（文件或目录）是否命中排除规则
 * @param {string} name       文件/目录名（basename）
 * @param {string[]} rules    排除规则列表
 * @param {boolean} isDir     是否是目录
 * @returns {boolean}
 */
function isExcluded(name, rules, isDir) {
  for (const rule of rules) {
    // glob 模式（含通配符）
    if (rule.includes('*') || rule.includes('?')) {
      if (minimatch(name, rule, { dot: true })) return true;
    } else {
      // 精确匹配文件名或目录名
      if (name === rule) return true;
    }
  }
  return false;
}

/**
 * 扫描目录，返回符合条件的文件列表
 * @param {object} options
 * @param {string}   options.src       源目录
 * @param {Date}     options.since     时间过滤基准（mtime 或 birthtime 任一晚于此时间）
 * @param {string[]} options.exclude   排除规则
 * @param {function} options.onProgress 进度回调 (filePath) => void（可选）
 * @returns {Promise<{relPath: string, srcPath: string, mtime: Date, birthtime: Date}[]>}
 */
async function scanFiles(options) {
  const { src, since, exclude = [], onProgress } = options;
  const rules = parseExcludeRules(exclude);
  const sinceTime = parseSinceDate(since);
  const results = [];

  async function walk(dir, relDir) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      // 无读取权限等情况，跳过
      return;
    }

    for (const entry of entries) {
      const name = entry.name;
      const fullPath = path.join(dir, name);
      const relPath = relDir ? path.join(relDir, name) : name;

      if (entry.isDirectory()) {
        if (isExcluded(name, rules, true)) continue;
        await walk(fullPath, relPath);
      } else if (entry.isFile()) {
        if (isExcluded(name, rules, false)) continue;

        let stat;
        try {
          stat = fs.statSync(fullPath);
        } catch (err) {
          continue;
        }

        const mtime = stat.mtime;
        // birthtime 在 Windows 上可能是文件被复制到目录的时间（不可靠），
        // 所以只使用 mtime 进行时间过滤
        if (mtime > sinceTime) {
          const item = { relPath, srcPath: fullPath, mtime };
          results.push(item);
          if (onProgress) onProgress(item);
        }
      }
    }
  }

  await walk(src, '');
  return results;
}

module.exports = { scanFiles, parseExcludeRules, isExcluded, parseSinceDate };
