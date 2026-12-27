import { PREVIEW_BRIDGE_VISUAL_HELPERS } from './preview-bridge-visual.js';

export const PREVIEW_BRIDGE_ROUTE = '/__app_preview_bridge.js';

export const PREVIEW_BRIDGE_SCRIPT = `${String.raw`(function () {
  'use strict';
  if (window.__ocAppPreviewBridgeInstalled) return;
  window.__ocAppPreviewBridgeInstalled = true;

  var SOURCE = 'oc-app-preview';
  var HOST_SOURCE = 'oc-app-preview-host';
  var currentScriptEl = document.currentScript;
  var isDraftSandbox = Boolean(
    currentScriptEl && currentScriptEl.getAttribute && currentScriptEl.getAttribute('data-draft-sandbox') === 'true'
  );
  var learnedParentOrigin = '';
  var configuredStudioOrigin = currentScriptEl && currentScriptEl.getAttribute
    ? (currentScriptEl.getAttribute('data-studio-origin') || '').trim()
    : '';
  var hostOrigin = window.location.origin;
  if (configuredStudioOrigin) {
    try {
      hostOrigin = new URL(configuredStudioOrigin).origin;
    } catch (e) {
      void e;
      hostOrigin = configuredStudioOrigin.replace(/\/+$/, '') || window.location.origin;
    }
  }
  var pickModeEnabled = false;
  var outline = null;
  var outlineLabel = null;
  var savedCursor = '';
  var cursorOverridden = false;
  var highlightTimer = 0;
  var rafId = 0;
  var pendingTarget = null;
  var lastRoute = null;
  var lastDiscoveredRoutesKey = '';
  var routeScanTimer = 0;`}
${PREVIEW_BRIDGE_VISUAL_HELPERS}
${String.raw`

  function collectDiscoveredRoutes() {
    if (isDraftSandbox) return;
    var prefix = previewPrefix();
    var seen = Object.create(null);
    var routes = [];
    var anchors = document.querySelectorAll ? document.querySelectorAll('a[href]') : [];
    for (var i = 0; i < anchors.length && routes.length < 40; i++) {
      var anchor = anchors[i];
      if (inOverlay(anchor)) continue;
      var rawHref = anchor.getAttribute('href');
      if (!rawHref || rawHref.charAt(0) === '#' || /^(?:mailto:|tel:|javascript:)/i.test(rawHref)) continue;
      try {
        var parsed = new URL(rawHref, window.location.href);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
        if (parsed.origin !== window.location.origin) continue;
        var pathname = parsed.pathname || '/';
        if (prefix && pathname.indexOf(prefix) === 0) {
          pathname = pathname.slice(prefix.length) || '/';
        }
        if (pathname.indexOf('/api/') === 0 || pathname.indexOf('/__') === 0) continue;
        if (seen[pathname]) continue;
        seen[pathname] = true;
        var label = (anchor.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 32);
        routes.push({ path: pathname, label: label });
      } catch (e) {
        void e;
      }
    }
    var key = JSON.stringify(routes);
    if (key === lastDiscoveredRoutesKey) return;
    lastDiscoveredRoutesKey = key;
    if (routes.length > 0) {
      emit('routes-discovered', { routes: routes });
    }
  }

  function scheduleRouteDiscovery() {
    if (routeScanTimer) return;
    routeScanTimer = window.setTimeout(function () {
      routeScanTimer = 0;
      collectDiscoveredRoutes();
    }, 250);
  }

  function emit(type, payload) {
    try {
      if (window.parent && window.parent !== window) {
        var target = isDraftSandbox ? (learnedParentOrigin || '*') : hostOrigin;
        window.parent.postMessage({ source: SOURCE, type: type, payload: payload }, target);
      }
    } catch (e) {
      void e;
    }
  }

  function previewPrefix() {
    var m = /^(\/__app_preview\/[^/]+)(?:\/.*)?$/.exec(window.location.pathname);
    return m ? m[1] : '';
  }

  function currentPreviewPath() {
    var prefix = previewPrefix();
    var pathname = window.location.pathname;
    if (prefix && pathname.indexOf(prefix) === 0) {
      pathname = pathname.slice(prefix.length) || '/';
    }
    return {
      path: pathname + window.location.search + window.location.hash,
      pathname: pathname,
      search: window.location.search,
      hash: window.location.hash,
      title: document.title || ''
    };
  }

  function emitRouteIfChanged() {
    var next = currentPreviewPath();
    if (lastRoute !== next.path) {
      lastRoute = next.path;
      emit('route-changed', next);
    }
    collectDiscoveredRoutes();
  }

  function wrapHistory(method) {
    var original = history[method];
    if (typeof original !== 'function') return;
    history[method] = function () {
      var result = original.apply(this, arguments);
      emitRouteIfChanged();
      return result;
    };
  }
  if (isDraftSandbox) {
    window.addEventListener('hashchange', function () {
      var hashPath = window.location.hash ? window.location.hash.slice(1) : '';
      if (hashPath && hashPath.charAt(0) === '/' && lastRoute !== hashPath) {
        lastRoute = hashPath;
        emit('route-changed', { path: hashPath });
      }
    });
  } else {
    wrapHistory('pushState');
    wrapHistory('replaceState');
    window.addEventListener('popstate', emitRouteIfChanged);
    window.addEventListener('hashchange', emitRouteIfChanged);
    window.addEventListener('load', emitRouteIfChanged);
    document.addEventListener('DOMContentLoaded', emitRouteIfChanged);
    emitRouteIfChanged();
  }

  var SENSITIVE_PARAM_RE = /^(?:token|access_token|refresh_token|id_token|api_key|apikey|key|secret|client_secret|password|passwd|pwd|authorization|auth|code|session|session_id|sessionid|sid|cookie|jwt|bearer|credential|signature|sig)$|(?:^|[_-])(?:token|secret|password|passwd|pwd|auth|authorization|apikey|key|session|session_id|sessionid|sid|cookie|jwt|bearer|credential|signature|sig)$/i;
  var SENSITIVE_CAMEL_RE = /[a-z0-9](?:Token|Secret|Password|Passwd|Pwd|Auth|Authorization|Key|Session|SessionId|Cookie|Jwt|Bearer|Credential|Signature|Sid|Sig)$/;
  function nowMs() { return (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') ? performance.now() : Date.now(); }
  function safeErrorMessage(err) {
    try { return (err && typeof err === 'object' && typeof err.message === 'string') ? err.message : String(err || 'Network request failed'); } catch (e) { void e; return 'Network request failed'; }
  }
  function redactQueryString(rawSearch) {
    if (!rawSearch || rawSearch.charAt(0) !== '?' || rawSearch.length < 2) return '';
    var pairs = rawSearch.slice(1).split('&');
    var out = [];
    for (var i = 0; i < pairs.length; i++) {
      var pair = pairs[i];
      if (!pair) continue;
      var eqIdx = pair.indexOf('=');
      var rawKey = eqIdx >= 0 ? pair.slice(0, eqIdx) : pair;
      var decodedKey = rawKey;
      try { decodedKey = decodeURIComponent(rawKey.replace(/\+/g, ' ')); } catch (e) { void e; }
      out.push((SENSITIVE_PARAM_RE.test(decodedKey) || SENSITIVE_CAMEL_RE.test(decodedKey)) ? rawKey + '=[redacted]' : pair);
    }
    return out.length > 0 ? '?' + out.join('&') : '';
  }
  function parseFetchUrlParts(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    if (typeof URL === 'function') {
      try {
        var baseHref = window.location.href || ((window.location.origin || '') + (window.location.pathname || '/') + (window.location.search || '') + (window.location.hash || ''));
        var parsed = new URL(rawUrl, baseHref);
        return (parsed.protocol === 'http:' || parsed.protocol === 'https:') ? { origin: parsed.origin, pathname: parsed.pathname || '/', search: parsed.search || '' } : null;
      } catch (e) { void e; return null; }
    }
    var absMatch = /^(https?:)\/\/([^/?#]+)([^?#]*)(\?[^#]*)?/i.exec(rawUrl);
    if (absMatch) return { origin: absMatch[1].toLowerCase() + '//' + absMatch[2], pathname: absMatch[3] || '/', search: absMatch[4] || '' };
    var pathOnly = rawUrl.split('#')[0];
    var qIdx = pathOnly.indexOf('?');
    var rawPath = qIdx >= 0 ? pathOnly.slice(0, qIdx) : pathOnly;
    if (rawPath.charAt(0) !== '/') {
      var basePath = window.location.pathname || '/';
      rawPath = basePath.slice(0, basePath.lastIndexOf('/') + 1) + rawPath;
    }
    return { origin: window.location.origin || '', pathname: rawPath || '/', search: qIdx >= 0 ? pathOnly.slice(qIdx) : '' };
  }
  function resolveFetchSummary(rawUrl) {
    var parts = parseFetchUrlParts(rawUrl);
    if (!parts) return null;
    var sameOrigin = parts.origin === (window.location.origin || '');
    var pathname = parts.pathname || '/';
    var prefix = previewPrefix();
    if (sameOrigin && prefix && (pathname === prefix || pathname.indexOf(prefix + '/') === 0)) pathname = pathname.slice(prefix.length) || '/';
    return { url: (sameOrigin ? pathname : parts.origin + pathname) + redactQueryString(parts.search), pathname: pathname, sameOrigin: sameOrigin, internal: sameOrigin && (pathname.indexOf('/__') === 0 || pathname.indexOf('/@') === 0) };
  }
  function emitRuntimeError(payload) {
    try { payload.route = currentPreviewPath().path; payload.timestamp = Date.now(); emit('runtime-error', payload); } catch (e) { void e; }
  }
  function emitHttpRequest(meta, status, ok, err) {
    try {
      if (!meta || !meta.summary || meta.summary.internal) return;
      var payload = { method: meta.method, url: meta.summary.url, pathname: meta.summary.pathname, sameOrigin: meta.summary.sameOrigin, status: status, ok: ok, durationMs: Math.max(0, Math.round(nowMs() - meta.startedAt)), timestamp: Date.now(), route: meta.route };
      if (err !== undefined) payload.error = safeErrorMessage(err);
      emit('http-request', payload);
    } catch (e) { void e; }
  }
  function captureFetchMeta(args) {
    try {
      var rawInput = args[0];
      var init = args[1];
      var reqUrl = typeof rawInput === 'string' ? rawInput : (rawInput && typeof rawInput.url === 'string' ? rawInput.url : (rawInput && typeof rawInput.href === 'string' ? rawInput.href : ''));
      var method = String((init && init.method) || (rawInput && typeof rawInput === 'object' && rawInput.method) || 'GET').toUpperCase();
      return { reqUrl: reqUrl, method: method, startedAt: nowMs(), summary: resolveFetchSummary(reqUrl), route: currentPreviewPath().path };
    } catch (e) { void e; return null; }
  }

  window.addEventListener('error', function (event) {
    var err = event && event.error;
    emitRuntimeError({
      kind: 'error',
      message: String((event && event.message) || (err && err.message) || 'Runtime error'),
      filename: event && event.filename ? String(event.filename) : '',
      lineno: event && typeof event.lineno === 'number' ? event.lineno : 0,
      colno: event && typeof event.colno === 'number' ? event.colno : 0,
      stack: err && err.stack ? String(err.stack).slice(0, 4000) : ''
    });
  });

  window.addEventListener('unhandledrejection', function (event) {
    var reason = event ? event.reason : null;
    var message = reason && reason.message ? String(reason.message) : String(reason || 'Unhandled promise rejection');
    emitRuntimeError({
      kind: 'unhandledrejection',
      message: message,
      stack: reason && reason.stack ? String(reason.stack).slice(0, 4000) : ''
    });
  });

  if (typeof window.fetch === 'function') {
    var originalFetch = window.fetch;
    window.fetch = function () {
      var args = arguments;
      var meta = captureFetchMeta(args);
      var fetchPromise;
      try {
        fetchPromise = originalFetch.apply(this, args);
      } catch (syncErr) {
        emitHttpRequest(meta, 0, false, syncErr === undefined ? 'Network request failed' : syncErr);
        throw syncErr;
      }
      if (!fetchPromise || typeof fetchPromise.then !== 'function') return fetchPromise;
      return fetchPromise.then(function (response) {
        try {
          var status = response && typeof response.status === 'number' ? response.status : 0;
          var ok = Boolean(response && (typeof response.ok === 'boolean' ? response.ok : (status >= 200 && status < 300)));
          emitHttpRequest(meta, status, ok);
          if (response && response.status >= 500) {
            var errorUrl = meta && meta.summary ? meta.summary.url : String((meta && meta.reqUrl) || '').split('?')[0];
            emitRuntimeError({ kind: 'http-error', status: response.status, url: errorUrl, message: 'HTTP ' + response.status + ' from ' + errorUrl });
          }
        } catch (e) { void e; }
        return response;
      }, function (err) {
        emitHttpRequest(meta, 0, false, err === undefined ? 'Network request failed' : err);
        throw err;
      });
    };
  }

  function cssEscape(value) {
    if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(value);
    return String(value).replace(/[^a-zA-Z0-9_-]/g, function (ch) { return '\\' + ch; });
  }

  function selectorFor(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id) return '#' + cssEscape(el.id);
    var parts = [];
    var node = el;
    var depth = 0;
    while (node && node.nodeType === 1 && depth < 6) {
      var tag = node.tagName.toLowerCase();
      var parent = node.parentElement;
      if (parent) {
        var index = 0;
        var count = 0;
        for (var i = 0; i < parent.children.length; i++) {
          var child = parent.children[i];
          if (child.tagName === node.tagName) {
            count++;
            if (child === node) index = count;
          }
        }
        if (count > 1) tag += ':nth-of-type(' + index + ')';
      }
      parts.unshift(tag);
      depth++;
      if (node.id) {
        parts[0] = '#' + cssEscape(node.id);
        break;
      }
      node = parent;
    }
    return parts.join(' > ');
  }

  function stylesFor(el) {
    var cs = window.getComputedStyle(el);
    var keys = [
      'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'textAlign',
      'color', 'backgroundColor', 'borderTopWidth', 'borderStyle', 'borderColor', 'borderRadius',
      'padding', 'margin', 'display', 'gap', 'width', 'height'
    ];
    var out = {};
    for (var i = 0; i < keys.length; i++) {
      out[keys[i]] = cs[keys[i]];
    }
    return out;
  }

  function normalizeSourceFile(rawFile) {
    if (!rawFile || typeof rawFile !== 'string') return '';
    var cleaned = rawFile.split('?')[0];
    var previewMatch = /^https?:\/\/[^/]+\/__app_preview\/[^/]+\/(.+)$/.exec(cleaned);
    if (previewMatch) return previewMatch[1];
    var originMatch = /^https?:\/\/[^/]+\/(.+)$/.exec(cleaned);
    if (originMatch) return originMatch[1];
    return cleaned;
  }

  function componentNameOf(fiber) {
    if (!fiber) return '';
    var type = fiber.type || fiber.elementType;
    if (typeof type === 'function') return type.displayName || type.name || '';
    if (type && typeof type === 'object') return type.displayName || type.name || '';
    return '';
  }

  function extractReactSource(el) {
    var keys = Object.keys(el);
    var fiber = null;
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].indexOf('__reactFiber$') === 0 || keys[i].indexOf('__reactInternalInstance$') === 0) {
        fiber = el[keys[i]];
        break;
      }
    }
    var visited = 0;
    var cursor = fiber;
    while (cursor && visited < 20) {
      visited++;
      var src = cursor._debugSource;
      if (src && src.fileName) {
        return {
          fileName: normalizeSourceFile(String(src.fileName)),
          lineNumber: typeof src.lineNumber === 'number' ? src.lineNumber : null,
          columnNumber: typeof src.columnNumber === 'number' ? src.columnNumber : null,
          componentName: componentNameOf(cursor)
        };
      }
      var stack = cursor._debugStack && cursor._debugStack.stack ? String(cursor._debugStack.stack) : '';
      if (stack) {
        var lines = stack.split('\n');
        for (var j = 0; j < lines.length; j++) {
          var m = /(?:at\s+(?:([^\s(]+)\s+\()?|@)([^\s()]+):(\d+):(\d+)\)?/.exec(lines[j]);
          if (!m) continue;
          var candidate = normalizeSourceFile(m[2]);
          if (!candidate || candidate.indexOf('node_modules') >= 0 || candidate.indexOf('__app_preview_bridge') >= 0) continue;
          return {
            fileName: candidate,
            lineNumber: Number(m[3]),
            columnNumber: Number(m[4]),
            componentName: m[1] || componentNameOf(cursor)
          };
        }
      }
      cursor = cursor._debugOwner || cursor.return;
    }
    return null;
  }

  function extractVueSource(el) {
    var cursor = el;
    var depth = 0;
    while (cursor && depth < 12) {
      depth++;
      var comp = cursor.__vueParentComponent;
      var vnode = cursor.__vnode || (comp && comp.vnode);
      var legacy = cursor.__vue__;
      var file = (comp && comp.type && comp.type.__file)
        || (vnode && vnode.type && vnode.type.__file)
        || (legacy && legacy.$options && legacy.$options.__file);
      if (file) {
        var line = vnode && vnode.loc && vnode.loc.start && typeof vnode.loc.start.line === 'number'
          ? vnode.loc.start.line
          : null;
        return {
          fileName: normalizeSourceFile(String(file)),
          lineNumber: line,
          columnNumber: null,
          componentName: (comp && comp.type && (comp.type.name || comp.type.__name)) || ''
        };
      }
      cursor = cursor.parentElement;
    }
    return null;
  }

  function extractSourceLocation(el) {
    var explicit = el.getAttribute && (el.getAttribute('data-source-loc') || el.getAttribute('data-fda-source'));
    if (explicit) {
      var parts = explicit.split(':');
      var line = parts.length > 1 ? Number(parts[1]) : NaN;
      return {
        fileName: normalizeSourceFile(parts[0]),
        lineNumber: Number.isFinite(line) ? line : null,
        columnNumber: null,
        componentName: ''
      };
    }
    return extractReactSource(el) || extractVueSource(el);
  }

  function inOverlay(el) {
    return !!(el && el.nodeType === 1 && el.closest && el.closest('[data-oc-preview-overlay]'));
  }

  function ensureOutline() {
    if (outline && outline.isConnected) return outline;
    outline = document.createElement('div');
    outline.id = '__oc-app-preview-outline';
    outline.setAttribute('data-oc-preview-overlay', '1');
    outline.setAttribute('aria-hidden', 'true');
    var s = outline.style;
    s.position = 'fixed';
    s.pointerEvents = 'none';
    s.boxSizing = 'border-box';
    s.border = '2px solid #3b82f6';
    s.background = 'rgba(59,130,246,0.12)';
    s.borderRadius = '2px';
    s.zIndex = '2147483647';
    s.top = '0px';
    s.left = '0px';
    s.width = '0px';
    s.height = '0px';
    s.display = 'none';
    outlineLabel = document.createElement('div');
    var ls = outlineLabel.style;
    ls.position = 'absolute';
    ls.top = '-18px';
    ls.left = '-2px';
    ls.maxWidth = '60vw';
    ls.overflow = 'hidden';
    ls.textOverflow = 'ellipsis';
    ls.whiteSpace = 'nowrap';
    ls.padding = '0 4px';
    ls.borderRadius = '2px';
    ls.background = '#3b82f6';
    ls.color = '#ffffff';
    ls.font = '11px/16px ui-monospace, SFMono-Regular, Menlo, monospace';
    outline.appendChild(outlineLabel);
    var host = document.body || document.documentElement;
    if (host) host.appendChild(outline);
    return outline;
  }

  function paint(picked) {
    if (!outline) return;
    outline.style.border = picked ? '2px solid #22c55e' : '2px solid #3b82f6';
    outline.style.background = picked ? 'rgba(34,197,94,0.14)' : 'rgba(59,130,246,0.12)';
    if (outlineLabel) outlineLabel.style.background = picked ? '#22c55e' : '#3b82f6';
  }

  function place(el) {
    var box = ensureOutline();
    if (!box) return;
    var rect = el.getBoundingClientRect();
    box.style.display = 'block';
    box.style.top = rect.top + 'px';
    box.style.left = rect.left + 'px';
    box.style.width = rect.width + 'px';
    box.style.height = rect.height + 'px';
    if (outlineLabel) outlineLabel.textContent = el.tagName.toLowerCase() + ' ' + selectorFor(el);
  }

  function setCursor(on) {
    var root = document.documentElement;
    if (!root) return;
    if (on && !cursorOverridden) {
      savedCursor = root.style.cursor;
      root.style.cursor = 'crosshair';
      cursorOverridden = true;
    } else if (!on && cursorOverridden) {
      root.style.cursor = savedCursor;
      cursorOverridden = false;
    }
  }

  function hideOutline() {
    if (outline) outline.style.display = 'none';
    setCursor(false);
  }

  function schedulePlace(el) {
    pendingTarget = el;
    if (rafId) return;
    rafId = window.requestAnimationFrame(function () {
      rafId = 0;
      var target = pendingTarget;
      pendingTarget = null;
      if (target && target.isConnected && !inOverlay(target)) {
        paint(false);
        place(target);
      }
    });
  }

  function onHover(e) {
    if (pickModeEnabled || e.metaKey || e.ctrlKey) {
      setCursor(true);
      if (e.target && !inOverlay(e.target)) schedulePlace(e.target);
    } else {
      hideOutline();
    }
  }

  document.addEventListener('mousemove', onHover, true);
  document.addEventListener('mouseover', onHover, true);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Meta' || e.key === 'Control') setCursor(true);
  }, true);
  document.addEventListener('keyup', function (e) {
    if (!pickModeEnabled && (e.key === 'Meta' || e.key === 'Control')) hideOutline();
  }, true);
  window.addEventListener('blur', function () {
    if (!pickModeEnabled) hideOutline();
  }, true);

  window.addEventListener('click', function (e) {
    if (activeInlineEdit && e.target === activeInlineEdit.el) return;
    if (!pickModeEnabled && !(e.metaKey || e.ctrlKey)) return;
    var path = typeof e.composedPath === 'function' ? e.composedPath() : null;
    var el = (path && path.length && path[0]) || e.target;
    if (!el || el.nodeType !== 1 || inOverlay(el)) return;
    e.preventDefault();
    e.stopPropagation();
    emitElementPicked(el, e.detail <= 1);
  }, true);

  window.addEventListener('dblclick', function (e) {
    if (!pickModeEnabled) return;
    var path = typeof e.composedPath === 'function' ? e.composedPath() : null;
    var el = (path && path.length && path[0]) || e.target;
    if (!el || el.nodeType !== 1 || inOverlay(el)) return;
    if (!isLeafTextEditable(el)) return;
    e.preventDefault();
    e.stopPropagation();
    emitElementPicked(el, false);
    startInlineTextEdit(el);
  }, true);

  window.addEventListener('message', function (event) {
    if (isDraftSandbox) {
      if (event.source !== window.parent) return;
      if (event.origin && event.origin !== 'null') learnedParentOrigin = event.origin;
    } else if (event.origin !== hostOrigin) {
      return;
    }
    var msg = event.data;
    if (!msg || typeof msg !== 'object' || msg.source !== HOST_SOURCE) return;
    if (msg.type === 'set-pick-mode') {
      pickModeEnabled = Boolean(msg.payload && msg.payload.enabled);
      if (pickModeEnabled) setCursor(true);
      else hideOutline();
      return;
    }
    if (msg.type === 'highlight-selector' && msg.payload && typeof msg.payload.selector === 'string') {
      try {
        var el = document.querySelector(msg.payload.selector);
        if (el && !inOverlay(el)) {
          if (highlightTimer) clearTimeout(highlightTimer);
          place(el);
          paint(false);
          highlightTimer = window.setTimeout(hideOutline, 900);
        }
      } catch (e) {
        void e;
      }
      return;
    }
    if (msg.type === 'clear-highlight') {
      hideOutline();
      return;
    }
    if (msg.type === 'navigate' && msg.payload && typeof msg.payload.path === 'string') {
      if (isDraftSandbox) return;
      var targetPath = msg.payload.path.charAt(0) === '/' ? msg.payload.path : '/' + msg.payload.path;
      window.location.assign(previewPrefix() + targetPath);
      return;
    }
    if (msg.type === 'apply-auth-token' || msg.type === 'verify-auth-token') {
      if (isDraftSandbox || event.source !== window.parent || !msg.payload) return;
      var auth = msg.payload;
      var entries = auth.entries || [{
        name: auth.storageKey || 'auth_token',
        storage: auth.storage || 'localStorage',
        value: auth.token
      }];
      var reply = function (ok) {
        if (typeof auth.requestId === 'string') {
          emit('preview-auth-result', { requestId: auth.requestId, ok: ok });
        }
      };
      if (!Array.isArray(entries) || !entries.length || !entries.every(function (entry) {
        return entry && (entry.storage === 'localStorage' || entry.storage === 'sessionStorage')
          && typeof entry.name === 'string' && entry.name && typeof entry.value === 'string';
      })) return reply(false);
      var before = [];
      try {
        if (msg.type === 'verify-auth-token') {
          return reply(entries.every(function (entry) {
            return window[entry.storage].getItem(entry.name) === (entry.value || null);
          }));
        }
        entries.forEach(function (entry) {
          var store = window[entry.storage];
          before.push({ store: store, name: entry.name, value: store.getItem(entry.name) });
          if (entry.value) store.setItem(entry.name, entry.value);
          else store.removeItem(entry.name);
        });
        if (auth.reload) window.location.reload();
      } catch (e) {
        before.reverse().forEach(function (item) {
          try {
            if (item.value === null) item.store.removeItem(item.name);
            else item.store.setItem(item.name, item.value);
          } catch (_) { /* storage can be blocked by the browser */ }
        });
        reply(false);
      }
      return;
    }
    if (msg.type === 'select-element-by-selector' && msg.payload && typeof msg.payload.selector === 'string') {
      try {
        var nextEl = document.querySelector(msg.payload.selector);
        if (nextEl && !inOverlay(nextEl)) emitElementPicked(nextEl, false);
      } catch (e) {
        void e;
      }
      return;
    }
    if (msg.type === 'commit-element-text-baseline' && msg.payload && typeof msg.payload.selector === 'string' && typeof msg.payload.text === 'string') {
      for (var ci = 0; ci < savedOriginals.length; ci++) {
        if (savedOriginals[ci].selector === msg.payload.selector) {
          savedOriginals[ci].text = msg.payload.text;
          savedOriginals[ci].hasTextChange = false;
        }
      }
      return;
    }
    if (msg.type === 'start-inline-text-edit' && msg.payload && typeof msg.payload.selector === 'string') {
      try {
        var editEl = document.querySelector(msg.payload.selector);
        if (editEl && !inOverlay(editEl)) startInlineTextEdit(editEl);
      } catch (e) {
        void e;
      }
      return;
    }
    if (msg.type === 'apply-element-preview-edit' && msg.payload && typeof msg.payload.selector === 'string') {
      try {
        var targetEl = document.querySelector(msg.payload.selector);
        if (targetEl && !inOverlay(targetEl)) {
          var savedEntry = ensureSavedOriginal(targetEl, msg.payload.selector);
          if (typeof msg.payload.text === 'string' && isLeafTextContainer(targetEl)) {
            savedEntry.hasTextChange = true;
            targetEl.textContent = msg.payload.text;
          }
          if (msg.payload.styles && typeof msg.payload.styles === 'object') {
            for (var si = 0; si < LIVE_STYLE_KEYS.length; si++) {
              var sKey = LIVE_STYLE_KEYS[si];
              if (typeof msg.payload.styles[sKey] === 'string') {
                targetEl.style[sKey] = msg.payload.styles[sKey];
              }
            }
          }
          place(targetEl);
          paint(true);
        }
      } catch (e) {
        void e;
      }
      return;
    }
    if (msg.type === 'revert-element-preview-edit' && msg.payload && typeof msg.payload.selector === 'string') {
      for (var ri = savedOriginals.length - 1; ri >= 0; ri--) {
        if (savedOriginals[ri].selector === msg.payload.selector) {
          restoreOriginalEntry(savedOriginals[ri]);
          savedOriginals.splice(ri, 1);
        }
      }
      return;
    }
    if (msg.type === 'reset-all-preview-edits') {
      stopInlineTextEdit(false);
      for (var ai = savedOriginals.length - 1; ai >= 0; ai--) {
        restoreOriginalEntry(savedOriginals[ai]);
      }
      savedOriginals = [];
      return;
    }
    if (msg.type === 'capture-annotation-snapshot' && msg.payload && typeof msg.payload.requestId === 'string') {
      var reqId = msg.payload.requestId;
      var pts = Array.isArray(msg.payload.points) ? msg.payload.points : [];
      var maxW = typeof msg.payload.width === 'number' ? msg.payload.width : window.innerWidth;
      var maxH = typeof msg.payload.height === 'number' ? msg.payload.height : window.innerHeight;
      var seenSel = Object.create(null);
      var touched = [];
      for (var pi = 0; pi < pts.length && touched.length < 8; pi++) {
        var pt = pts[pi];
        if (!Array.isArray(pt) || pt.length < 2) continue;
        var hit = document.elementFromPoint ? document.elementFromPoint(pt[0], pt[1]) : null;
        if (!hit || hit === document.documentElement || hit === document.body || inOverlay(hit)) continue;
        var hitSel = selectorFor(hit);
        if (!hitSel || seenSel[hitSel]) continue;
        seenSel[hitSel] = true;
        touched.push({
          selector: hitSel,
          tag: hit.tagName.toLowerCase(),
          text: (hit.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80)
        });
      }
      var boxes = [];
      var bodyBg = document.body ? window.getComputedStyle(document.body).backgroundColor : '#ffffff';
      if (document.body) {
        var nodes = document.body.querySelectorAll('header, nav, main, section, article, aside, footer, h1, h2, h3, button, a, img, input, form');
        for (var bi = 0; bi < nodes.length && boxes.length < 80; bi++) {
          var bNode = nodes[bi];
          if (inOverlay(bNode)) continue;
          var r = bNode.getBoundingClientRect();
          if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > maxH || r.right < 0 || r.left > maxW) continue;
          var bCs = window.getComputedStyle(bNode);
          if (bCs.visibility === 'hidden' || bCs.display === 'none') continue;
          boxes.push({
            left: r.left, top: r.top, width: r.width, height: r.height,
            bg: bCs.backgroundColor, color: bCs.color,
            fontSize: parseInt(bCs.fontSize || '13', 10) || 13,
            tag: bNode.tagName,
            label: (bNode.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40)
          });
        }
      }
      emit('annotation-snapshot-result', { requestId: reqId, bodyBg: bodyBg, boxes: boxes, touchedElements: touched });
      return;
    }
    if (msg.type === 'apply-theme-css' && msg.payload && typeof msg.payload.cssText === 'string') {
      var styleEl = document.getElementById('__oc-preview-theme-override');
      if (!msg.payload.cssText) {
        if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
      } else {
        if (!styleEl) {
          styleEl = document.createElement('style');
          styleEl.id = '__oc-preview-theme-override';
          (document.head || document.documentElement).appendChild(styleEl);
        }
        styleEl.textContent = msg.payload.cssText;
      }
      if (msg.payload.colorMode === 'dark') {
        document.documentElement.classList.add('dark');
        document.documentElement.setAttribute('data-theme', 'dark');
        document.documentElement.style.colorScheme = 'dark';
      } else if (msg.payload.colorMode === 'light') {
        document.documentElement.classList.remove('dark');
        document.documentElement.setAttribute('data-theme', 'light');
        document.documentElement.style.colorScheme = 'light';
      } else if (!msg.payload.cssText) {
        document.documentElement.removeAttribute('data-theme');
        document.documentElement.style.colorScheme = '';
      }
    }
  });

  // The SPA shell can finish loading before its first view is mounted.
  var reportedContent = false;
  function reportPreviewContent() {
    if (reportedContent || window.parent === window || !document.body) return;
    var root = document.getElementById('root');
    if (!root && document.readyState === 'loading') return;
    var surface = root || document.body;
    if (!surface.querySelector(':scope > :not(script,style,link,template,[hidden])') &&
        !(root && root.textContent.trim())) return;
    reportedContent = true;
    emit('preview-ready', {});
  }
  window.addEventListener('DOMContentLoaded', reportPreviewContent, { once: true });
  reportPreviewContent();

  if (typeof MutationObserver === 'function') {
    var seenOverlay = false;
    var overlayObserver = new MutationObserver(function () {
      reportPreviewContent();
      scheduleRouteDiscovery();
      var overlay = document.querySelector('vite-error-overlay');
      if (!overlay) {
        seenOverlay = false;
        return;
      }
      if (seenOverlay) return;
      seenOverlay = true;
      var msgText = 'Vite build/runtime overlay error';
      try {
        if (overlay.shadowRoot) {
          var body = overlay.shadowRoot.querySelector('.message-body') || overlay.shadowRoot;
          if (body && body.textContent) msgText = body.textContent.trim().slice(0, 2000);
        }
      } catch (e) {
        void e;
      }
      emitRuntimeError({ kind: 'compile-error', message: msgText });
    });
    var attachOverlayObserver = function () {
      if (document.documentElement) {
        overlayObserver.observe(document.documentElement, { childList: true, subtree: true });
      }
    };
    attachOverlayObserver();
  }
})();`}`;

function findLastTagIndex(html: string, pattern: RegExp): number {
  let lastIndex = -1;
  let match = pattern.exec(html);
  while (match !== null) {
    lastIndex = match.index;
    match = pattern.exec(html);
  }
  return lastIndex;
}

export function injectDraftSandboxBridge(html: string): string {
  if (html.includes('__ocAppPreviewBridgeInstalled')) return html;
  const tag = `<script data-draft-sandbox="true">${PREVIEW_BRIDGE_SCRIPT.replace(/<\/script/gi, '<\\/script')}</script>`;
  const bodyIdx = findLastTagIndex(html, /<\/body>/gi);
  if (bodyIdx >= 0) {
    return `${html.slice(0, bodyIdx)}${tag}${html.slice(bodyIdx)}`;
  }
  const headIdx = findLastTagIndex(html, /<\/head>/gi);
  if (headIdx >= 0) {
    return `${html.slice(0, headIdx)}${tag}${html.slice(headIdx)}`;
  }
  return `${html}${tag}`;
}

export function renderPreviewBridgeScript(): string {
  return PREVIEW_BRIDGE_SCRIPT;
}
