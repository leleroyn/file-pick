'use strict';

// ---- DOM refs ----
const srcPathInput    = document.getElementById('srcPath');
const destPathInput   = document.getElementById('destPath');
const sinceDateInput  = document.getElementById('sinceDate');
const excludeInput    = document.getElementById('excludeRules');
const dryRunCheckbox  = document.getElementById('dryRun');
const btnSrc          = document.getElementById('btnSrc');
const btnDest         = document.getElementById('btnDest');
const btnRun          = document.getElementById('btnRun');
const btnClear        = document.getElementById('btnClear');
const logContent      = document.getElementById('logContent');
const statusBadge     = document.getElementById('statusBadge');
const progressWrap    = document.getElementById('progressWrap');
const progressBar     = document.getElementById('progressBar');
const progressLabel   = document.getElementById('progressLabel');

// ---- Init ----
// 默认时间：今天 00:00
(function initDefaultDate() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  // datetime-local 格式: YYYY-MM-DDTHH:mm
  const pad = n => String(n).padStart(2, '0');
  const value = `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  sinceDateInput.value = value;
})();

// ---- 目录选择 ----
btnSrc.addEventListener('click', async () => {
  const p = await window.filePick.openDirectory({ title: '选择源目录' });
  if (p) srcPathInput.value = p;
});

btnDest.addEventListener('click', async () => {
  const p = await window.filePick.openDirectory({ title: '选择目标目录' });
  if (p) destPathInput.value = p;
});

// ---- 清空日志 ----
btnClear.addEventListener('click', () => {
  logContent.innerHTML = '<div class="log-placeholder">日志将在此处显示...</div>';
  progressWrap.style.display = 'none';
  progressBar.style.width = '0%';
  setStatus('idle');
});

// ---- 日志辅助 ----
let logInitialized = false;

function appendLog(type, text) {
  if (!logInitialized) {
    logContent.innerHTML = '';
    logInitialized = true;
  }
  const line = document.createElement('div');
  line.className = `log-line log-${type}`;
  line.textContent = text;
  logContent.appendChild(line);
  logContent.scrollTop = logContent.scrollHeight;
}

function appendSeparator() {
  const line = document.createElement('div');
  line.className = 'log-line log-info';
  line.textContent = '─'.repeat(50);
  logContent.appendChild(line);
  logContent.scrollTop = logContent.scrollHeight;
}

function setStatus(state) {
  statusBadge.className = `badge badge-${state}`;
  const labels = { idle: '就绪', running: '运行中...', done: '完成', error: '出错' };
  statusBadge.textContent = labels[state] || state;
}

// ---- 进度辅助 ----
function setProgress(done, total) {
  if (total <= 0) return;
  const pct = Math.round((done / total) * 100);
  progressBar.style.width = `${pct}%`;
  progressLabel.textContent = `${done} / ${total}`;
}

// ---- 主运行逻辑 ----
btnRun.addEventListener('click', async () => {
  const src  = srcPathInput.value.trim();
  const dest = destPathInput.value.trim();
  const since = sinceDateInput.value;
  const exclude = excludeInput.value.trim();
  const dryRun = dryRunCheckbox.checked;

  // 验证
  if (!src) { alert('请选择源目录'); return; }
  if (!dest) { alert('请选择目标目录'); return; }
  if (!since) { alert('请选择时间基准'); return; }

  // 初始化状态
  logInitialized = false;
  setStatus('running');
  btnRun.disabled = true;
  progressWrap.style.display = 'block';
  progressBar.style.width = '0%';
  progressLabel.textContent = '0 / ?';

  const sinceIso = since.replace('T', ' ') + ':00';

  appendLog('info', `源目录   : ${src}`);
  appendLog('info', `目标目录 : ${dest}`);
  appendLog('info', `时间基准 : ${sinceIso}`);
  if (exclude) appendLog('info', `排除规则 : ${exclude}`);
  if (dryRun)  appendLog('info', `模式     : 预览（dry-run）`);
  appendSeparator();

  // 注册监听器（先移除旧的，防止多次点击重复注册）
  window.filePick.removeAllListeners();
  window.filePick.onLog((data) => {
    appendLog(data.type, data.text);
  });

  window.filePick.onProgress((data) => {
    setProgress(data.done, data.total);
  });

  try {
    const result = await window.filePick.runTask({
      src,
      dest,
      since: sinceIso,
      exclude,
      dryRun,
    });

    appendSeparator();
    if (dryRun) {
      appendLog('success', `预览完成！将复制 ${result.copied} 个文件到 "${result.destRoot}"`);
    } else {
      appendLog('success', `提取完成！成功复制 ${result.copied} 个文件到 "${result.destRoot}"`);
      if (result.skipped > 0) {
        appendLog('error', `跳过/失败 ${result.skipped} 个文件`);
      }
    }
    setProgress(result.copied, result.copied);
    setStatus(result.errors && result.errors.length > 0 ? 'error' : 'done');
  } catch (err) {
    appendSeparator();
    appendLog('error', `执行出错: ${err.message}`);
    setStatus('error');
  } finally {
    window.filePick.removeAllListeners();
    btnRun.disabled = false;
  }
});
