export const PREVIEW_STATUS_HEADER = 'X-OpenChamber-Preview-Status';
export const PREVIEW_STATUS_UPSTREAM_UNREACHABLE = 'upstream-unreachable';

const escapeHtmlText = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const SHARED_STATUS_PAGE_STYLES = `
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f8f7f4; color: #1c1917; padding: 24px;
    }
    .card {
      max-width: 420px; width: 100%; background: #ffffff;
      border: 1px solid rgba(28,25,23,0.1); border-radius: 14px;
      padding: 28px 24px; text-align: center; box-shadow: 0 4px 20px rgba(0,0,0,0.04);
    }
    .badge {
      display: inline-block; font-size: 12px; font-weight: 500;
      padding: 4px 10px; border-radius: 999px; background: #f3f1ec; color: #57534e;
      margin-bottom: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    h1 { margin: 0 0 8px; font-size: 16px; font-weight: 600; }
    .muted { margin: 0; font-size: 13px; line-height: 1.6; color: #57534e; }
    .status {
      margin: 14px 0 0; font-size: 12px; line-height: 1.5; color: #78716c;
    }
    .actions { margin-top: 16px; display: flex; justify-content: center; }
    .btn {
      appearance: none; border: 1px solid rgba(28,25,23,0.14); border-radius: 8px;
      background: #f5f4f0; color: #1c1917; font-size: 12px; font-weight: 500;
      padding: 7px 14px; cursor: pointer;
    }
    .btn:hover { background: #eceae4; }
    .btn:disabled { opacity: 0.6; cursor: default; }
    @media (prefers-color-scheme: dark) {
      body { background: #141413; color: #f5f5f4; }
      .card { background: #1c1c1a; border-color: rgba(255,255,255,0.1); }
      .muted { color: #a8a29e; }
      .status { color: #a8a29e; }
      .badge { background: rgba(255,255,255,0.08); color: #e7e5e4; }
      .btn { background: rgba(255,255,255,0.08); border-color: rgba(255,255,255,0.14); color: #f5f5f4; }
      .btn:hover { background: rgba(255,255,255,0.14); }
    }
    html.dark body { background: #141413; color: #f5f5f4; }
    html.dark .card { background: #1c1c1a; border-color: rgba(255,255,255,0.1); }
    html.dark .muted, html.dark .status { color: #a8a29e; }
    html.dark .badge { background: rgba(255,255,255,0.08); color: #e7e5e4; }
    html.dark .btn { background: rgba(255,255,255,0.08); border-color: rgba(255,255,255,0.14); color: #f5f5f4; }
    html.dark .btn:hover { background: rgba(255,255,255,0.14); }
`;

const PARENT_THEME_SYNC_SCRIPT = `
  (function () {
    try {
      if (window.parent && window.parent !== window && window.parent.document.documentElement.classList.contains('dark')) {
        document.documentElement.classList.add('dark');
      }
    } catch (_) {}
  })();
`;

export const renderUnregisteredPreviewHtml = (workspaceKey: string): string => {
  const safeKey = escapeHtmlText(workspaceKey);
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>App Studio Preview - ${safeKey}</title>
  <style>${SHARED_STATUS_PAGE_STYLES}</style>
</head>
<body>
  <div class="card" data-preview-unregistered="true">
    <div class="badge">${safeKey}</div>
    <h1>暂无运行中的预览服务</h1>
    <p class="muted">等待 AI 完成构建并启动本地服务，或点击右上角「端口」手动连接当前项目的本地开发端口。</p>
  </div>
  <script>${PARENT_THEME_SYNC_SCRIPT}</script>
</body>
</html>`;
};

export const renderUpstreamUnavailablePreviewHtml = (
  workspaceKey: string,
  target: { host: string; port: number },
): string => {
  const safeKey = escapeHtmlText(workspaceKey);
  const hostPort = target.host.includes(':') ? `[${target.host}]:${target.port}` : `${target.host}:${target.port}`;
  const safeHostPort = escapeHtmlText(hostPort);
  const headerName = PREVIEW_STATUS_HEADER.toLowerCase();
  const unreachableValue = PREVIEW_STATUS_UPSTREAM_UNREACHABLE;

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>App Studio Preview - ${safeKey}</title>
  <style>${SHARED_STATUS_PAGE_STYLES}</style>
</head>
<body>
  <div class="card" data-preview-upstream-unavailable="true" data-preview-target-port="${target.port}">
    <div class="badge">${safeKey} · ${safeHostPort}</div>
    <h1>正在连接预览服务</h1>
    <p class="muted">预览开发服务正在启动或重启，就绪后将自动加载页面。</p>
    <p class="status" id="retry-status" aria-live="polite">正在检测服务状态...</p>
    <div class="actions">
      <button type="button" class="btn" id="retry-btn">立即重试</button>
    </div>
  </div>
  <script>
    ${PARENT_THEME_SYNC_SCRIPT}
    (function () {
      var DELAYS_MS = [1000, 1500, 2000, 3000, 4000, 5000];
      var MAX_ATTEMPTS = 60;
      var statusEl = document.getElementById('retry-status');
      var retryBtn = document.getElementById('retry-btn');
      var attempt = 0;
      var timerId = null;
      var probing = false;
      var paused = false;

      function setStatus(text) {
        if (statusEl) statusEl.textContent = text;
      }

      function clearTimer() {
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
      }

      function scheduleNext() {
        clearTimer();
        if (attempt >= MAX_ATTEMPTS) {
          paused = true;
          setStatus('自动重连已暂停，服务就绪后可点击下方按钮重试。');
          return;
        }
        if (document.hidden) return;
        var delay = DELAYS_MS[Math.min(attempt, DELAYS_MS.length - 1)];
        var seconds = Math.max(1, Math.round(delay / 1000));
        setStatus('开发服务尚未就绪，' + seconds + ' 秒后自动重试（第 ' + (attempt + 1) + ' 次）...');
        timerId = setTimeout(function () {
          timerId = null;
          void probe();
        }, delay);
      }

      function probe() {
        if (probing) return Promise.resolve();
        probing = true;
        attempt += 1;
        if (retryBtn) retryBtn.disabled = true;
        setStatus('正在连接开发服务（第 ' + attempt + ' 次）...');
        return fetch(window.location.pathname + window.location.search, {
          method: 'GET',
          cache: 'no-store',
          redirect: 'manual',
          headers: { Accept: 'application/json' },
        })
          .then(function (res) {
            var unavailable =
              res.status === 502 &&
              res.headers.get('${headerName}') === '${unreachableValue}';
            if (!unavailable) {
              setStatus('预览服务已就绪，正在加载页面...');
              window.location.reload();
              return;
            }
            scheduleNext();
          })
          .catch(function () {
            scheduleNext();
          })
          .finally(function () {
            probing = false;
            if (retryBtn) retryBtn.disabled = false;
          });
      }

      if (retryBtn) {
        retryBtn.addEventListener('click', function () {
          attempt = 0;
          paused = false;
          clearTimer();
          void probe();
        });
      }

      document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
          clearTimer();
        } else if (!paused && !probing && timerId === null) {
          void probe();
        }
      });

      window.addEventListener('pagehide', clearTimer);
      window.addEventListener('beforeunload', clearTimer);

      scheduleNext();
    })();
  </script>
</body>
</html>`;
};
