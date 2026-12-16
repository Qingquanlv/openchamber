export const PREVIEW_BRIDGE_VISUAL_HELPERS = String.raw`
  var savedOriginals = [];
  var activeInlineEdit = null;
  var LIVE_STYLE_KEYS = [
    'color', 'backgroundColor', 'fontSize', 'fontWeight',
    'borderRadius', 'padding', 'margin', 'textAlign'
  ];

  function shortLabelFor(el) {
    var tag = el.tagName.toLowerCase();
    if (el.id) return tag + '#' + el.id;
    if (typeof el.className === 'string' && el.className.trim()) {
      var firstClass = el.className.trim().split(/\s+/)[0];
      if (firstClass) return tag + '.' + firstClass.slice(0, 24);
    }
    return tag;
  }

  function collectAncestors(el) {
    var chain = [];
    var cursor = el;
    var depth = 0;
    while (cursor && cursor.nodeType === 1 && depth < 6) {
      var tag = cursor.tagName.toLowerCase();
      if (tag === 'html') break;
      var src = extractSourceLocation(cursor);
      var fl = src && src.fileName
        ? (src.lineNumber ? src.fileName + ':' + src.lineNumber : src.fileName)
        : null;
      chain.unshift({
        selector: selectorFor(cursor),
        tag: tag,
        label: shortLabelFor(cursor),
        fileLine: fl
      });
      if (tag === 'body') break;
      cursor = cursor.parentElement;
      depth++;
    }
    return chain;
  }

  function isLeafTextContainer(el) {
    if (!el || el.nodeType !== 1) return false;
    var tag = el.tagName.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'img' || tag === 'svg' || tag === 'canvas' || tag === 'video' || tag === 'iframe') {
      return false;
    }
    var children = el.children || [];
    for (var i = 0; i < children.length; i++) {
      var childTag = children[i].tagName.toLowerCase();
      if (childTag !== 'br') return false;
    }
    return true;
  }

  function isLeafTextEditable(el) {
    if (!isLeafTextContainer(el)) return false;
    var saved = findSavedOriginal(el);
    if (saved && saved.hasTextChange) return true;
    return (el.textContent || '').trim().length > 0;
  }

  function findSavedOriginal(el) {
    for (var i = 0; i < savedOriginals.length; i++) {
      if (savedOriginals[i].el === el) return savedOriginals[i];
    }
    return null;
  }

  function ensureSavedOriginal(el, selector) {
    var existing = findSavedOriginal(el);
    if (existing) return existing;
    var styleSnapshot = {};
    for (var i = 0; i < LIVE_STYLE_KEYS.length; i++) {
      var key = LIVE_STYLE_KEYS[i];
      styleSnapshot[key] = el.style[key] || '';
    }
    var entry = {
      el: el,
      selector: selector,
      text: el.textContent || '',
      hasTextChange: false,
      styles: styleSnapshot
    };
    savedOriginals.push(entry);
    return entry;
  }

  function restoreOriginalEntry(entry) {
    if (!entry || !entry.el || !entry.el.isConnected) return;
    for (var i = 0; i < LIVE_STYLE_KEYS.length; i++) {
      var key = LIVE_STYLE_KEYS[i];
      entry.el.style[key] = entry.styles[key];
    }
    if (entry.hasTextChange) {
      entry.el.textContent = entry.text;
    }
  }

  function emitElementPicked(el, attachToChat) {
    if (!el || el.nodeType !== 1 || inOverlay(el)) return;
    place(el);
    paint(true);
    var rect = el.getBoundingClientRect();
    var debugSource = extractSourceLocation(el);
    var fileLine = debugSource && debugSource.fileName
      ? (debugSource.lineNumber ? debugSource.fileName + ':' + debugSource.lineNumber : debugSource.fileName)
      : null;
    emit('element-picked', {
      selector: selectorFor(el),
      tag: el.tagName.toLowerCase(),
      classes: typeof el.className === 'string' ? el.className : '',
      text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200),
      outerHTML: (el.outerHTML || '').slice(0, 4000),
      styles: stylesFor(el),
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      debugSource: debugSource,
      fileLine: fileLine,
      ancestors: collectAncestors(el),
      editableText: isLeafTextEditable(el),
      attachToChat: attachToChat !== false
    });
  }

  function stopInlineTextEdit(commit) {
    if (!activeInlineEdit) return;
    var session = activeInlineEdit;
    activeInlineEdit = null;
    var el = session.el;
    el.removeEventListener('input', session.onInput);
    el.removeEventListener('keydown', session.onKeyDown);
    el.removeEventListener('blur', session.onBlur);
    if (session.prevContentEditable === null) {
      el.removeAttribute('contenteditable');
    } else {
      el.setAttribute('contenteditable', session.prevContentEditable);
    }
    el.style.outline = session.prevOutline;
    var baselineText = session.saved.text.replace(/\s+/g, ' ').trim();
    if (!commit) {
      el.textContent = session.originalText;
      session.saved.hasTextChange = session.originalText !== baselineText;
      emit('element-text-edited', {
        selector: session.selector,
        originalText: baselineText,
        nextText: session.originalText,
        fileLine: session.fileLine,
        tag: el.tagName.toLowerCase(),
        live: false
      });
      place(el);
      return;
    }
    var nextText = (el.textContent || '').replace(/\s+/g, ' ').trim();
    session.saved.hasTextChange = nextText !== baselineText;
    emit('element-text-edited', {
      selector: session.selector,
      originalText: baselineText,
      nextText: nextText,
      fileLine: session.fileLine,
      tag: el.tagName.toLowerCase(),
      live: false
    });
    place(el);
  }

  function startInlineTextEdit(el) {
    if (!isLeafTextEditable(el)) return;
    stopInlineTextEdit(true);
    var sel = selectorFor(el);
    var saved = ensureSavedOriginal(el, sel);
    var debugSource = extractSourceLocation(el);
    var fileLine = debugSource && debugSource.fileName
      ? (debugSource.lineNumber ? debugSource.fileName + ':' + debugSource.lineNumber : debugSource.fileName)
      : null;
    var originalText = (el.textContent || '').replace(/\s+/g, ' ').trim();
    var prevContentEditable = el.getAttribute('contenteditable');
    var prevOutline = el.style.outline || '';
    el.setAttribute('contenteditable', 'true');
    el.style.outline = '2px dashed #22c55e';
    el.focus();
    try {
      var range = document.createRange();
      range.selectNodeContents(el);
      var selection = window.getSelection();
      if (selection) {
        selection.removeAllRanges();
        selection.addRange(range);
      }
    } catch (err) {
      void err;
    }
    var onInput = function () {
      var liveText = (el.textContent || '').replace(/\s+/g, ' ').trim();
      saved.hasTextChange = true;
      emit('element-text-edited', {
        selector: sel,
        originalText: saved.text.replace(/\s+/g, ' ').trim(),
        nextText: liveText,
        fileLine: fileLine,
        tag: el.tagName.toLowerCase(),
        live: true
      });
      place(el);
    };
    var onKeyDown = function (ev) {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        stopInlineTextEdit(false);
      } else if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        ev.stopPropagation();
        stopInlineTextEdit(true);
      }
    };
    var onBlur = function () {
      stopInlineTextEdit(true);
    };
    el.addEventListener('input', onInput);
    el.addEventListener('keydown', onKeyDown);
    el.addEventListener('blur', onBlur);
    activeInlineEdit = {
      el: el,
      selector: sel,
      saved: saved,
      originalText: originalText,
      fileLine: fileLine,
      prevContentEditable: prevContentEditable,
      prevOutline: prevOutline,
      onInput: onInput,
      onKeyDown: onKeyDown,
      onBlur: onBlur
    };
  }
`;
