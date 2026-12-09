// orgonization viewer. Relative URLs only, so it works at any base path.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let files = [], current = null, modTime = '', dirty = false, mode = 'view', selected = null;
  const collapsed = new Set();

  function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function msg(t) { $('msg').textContent = t || ''; }

  // ---- markdown ----
  function inline(s) {
    const codes = [];
    s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return '\u0000' + (codes.length - 1) + '\u0000'; });
    s = esc(s);
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, a) => '[image: ' + a + ']');
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, href) => {
      href = href.replace(/&amp;/g, '&');
      if (/^(https?:|mailto:)/i.test(href)) return '<a href="' + esc(href) + '" target="_blank" rel="noopener">' + text + '</a>';
      if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return text; // no other schemes
      return '<a href="#" data-note="' + esc(href) + '">' + text + '</a>';
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => '<code>' + esc(codes[+i]) + '</code>');
  }

  function markdown(src) {
    const lines = src.replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const l = lines[i];
      let m;
      if ((m = /^```/.exec(l))) {
        const info = l.replace(/^```\s*/, '').trim();
        const buf = []; i++;
        while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
        i++;
        if (info === 'orgo-mmap') out.push('<div class="mmap-block" data-src="' + esc(buf.join('\n')) + '"></div>');
        else if (info === 'orgo-rmap') out.push('<div class="rmap-block" data-src="' + esc(buf.join('\n')) + '"></div>');
        else out.push('<pre><code>' + esc(buf.join('\n')) + '</code></pre>');
      } else if ((m = /^(#{1,6})\s+(.*)$/.exec(l))) {
        out.push('<h' + m[1].length + '>' + inline(m[2]) + '</h' + m[1].length + '>'); i++;
      } else if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(l)) {
        out.push('<hr>'); i++;
      } else if (/^>/.test(l)) {
        const buf = [];
        while (i < lines.length && /^>/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
        out.push('<blockquote>' + markdown(buf.join('\n')) + '</blockquote>');
      } else if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
        // Nested lists: items are placed by leading-whitespace depth (tab = 4 spaces).
        const itemRe = /^([ \t]*)([-*+]|\d+[.)])\s+(.*)$/;
        const root = { indent: -1, ordered: false, items: [] };
        const stack = [root]; // open lists, shallowest first
        while (i < lines.length && itemRe.test(lines[i])) {
          const im = itemRe.exec(lines[i++]);
          const indent = im[1].replace(/\t/g, '    ').length;
          const ordered = /^\d/.test(im[2]);
          while (stack.length > 1 && indent < stack[stack.length - 1].indent) stack.pop();
          let top = stack[stack.length - 1];
          if (top === root && !root.items.length) { top.indent = indent; top.ordered = ordered; }
          else if (indent > top.indent) {
            // deeper than the current list: nest under its last item
            const parent = top.items[top.items.length - 1];
            const sub = { indent, ordered, items: [] };
            parent.kids.push(sub); stack.push(sub); top = sub;
          } else if (stack.length > 1 && top.ordered !== ordered && indent === top.indent) {
            // same depth, other list type: start a sibling list
            const parentList = stack[stack.length - 2];
            const parent = parentList.items[parentList.items.length - 1];
            const sub = { indent, ordered, items: [] };
            parent.kids.push(sub); stack.pop(); stack.push(sub); top = sub;
          }
          top.items.push({ text: im[3], kids: [] });
        }
        const renderList = (lst) => {
          const tag = lst.ordered ? 'ol' : 'ul';
          return '<' + tag + '>' + lst.items.map((it) => {
            let t = it.text.replace(/^\[( |x|X)\]\s+/, (_, c) => '<input type="checkbox" disabled' + (c === ' ' ? '' : ' checked') + '> ');
            // inline() escapes, so keep the checkbox out of it
            const cb = /^<input[^>]*> /.exec(t);
            return '<li>' + (cb ? cb[0] + inline(t.slice(cb[0].length)) : inline(t)) + it.kids.map(renderList).join('') + '</li>';
          }).join('') + '</' + tag + '>';
        };
        out.push(renderList(root));
      } else if (/^\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1])) {
        const cells = (r) => r.replace(/^\||\|\s*$/g, '').split('|').map((c) => c.trim());
        let t = '<table><tr>' + cells(l).map((c) => '<th>' + inline(c) + '</th>').join('') + '</tr>';
        i += 2;
        while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) t += '<tr>' + cells(lines[i++]).map((c) => '<td>' + inline(c) + '</td>').join('') + '</tr>';
        out.push(t + '</table>');
      } else if (l.trim() === '') {
        i++;
      } else {
        const buf = [];
        while (i < lines.length && lines[i].trim() !== '' && !/^(#{1,6}\s|```|>|\s*([-*+]|\d+[.)])\s)/.test(lines[i])) buf.push(lines[i++]);
        if (!buf.length) buf.push(lines[i++]);
        out.push('<p>' + buf.map(inline).join('<br>') + '</p>');
      }
    }
    return out.join('\n');
  }

  // ---- file API ----
  async function api(url, opts) {
    const r = await fetch(url, opts);
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body.error || r.statusText);
    return body;
  }

  async function loadFiles() {
    files = await api('api/files');
    renderNameHints();
    renderTree();
    if (mapOn) drawMap();
  }

  function renderTree() {
    const f = $('filter').value.toLowerCase();
    const tree = $('tree');
    tree.textContent = '';
    const shown = files.filter((x) => !f || x.path.toLowerCase().includes(f));
    const seen = new Set();
    for (const file of shown) {
      const parts = file.path.split('/');
      let hide = false;
      for (let d = 0; d < parts.length - 1 && !hide; d++) {
        const dir = parts.slice(0, d + 1).join('/');
        if (!seen.has(dir)) {
          seen.add(dir);
          const el = document.createElement('div');
          el.className = 'dir'; el.style.paddingLeft = (8 + d * 12) + 'px';
          el.textContent = (collapsed.has(dir) ? '▸ ' : '▾ ') + parts[d];
          el.onclick = () => { collapsed.has(dir) ? collapsed.delete(dir) : collapsed.add(dir); renderTree(); };
          tree.appendChild(el);
        }
        if (collapsed.has(dir) && !f) hide = true;
      }
      if (hide) continue;
      const el = document.createElement('div');
      el.className = 'file' + (file.path === current ? ' sel' : '') + (file.path === selected ? ' hl' : '');
      el.style.paddingLeft = (8 + (parts.length - 1) * 12) + 'px';
      el.textContent = parts[parts.length - 1];
      el.title = file.path;
      el.dataset.path = file.path;
      // On the map a single click highlights the node; a double click opens the note.
      el.onclick = () => { if (mapOn) selectNode(file.path, false); else openNote(file.path); };
      el.ondblclick = () => { if (mapOn) { hideMap(); openNote(file.path); } };
      tree.appendChild(el);
    }
  }

  function confirmLeave() { return !dirty || confirm('Discard unsaved changes?'); }

  // Back/forward history: only *opening* a note counts as a move. Selecting a
  // node on the map or a file in the index while the map is showing does not.
  const navHist = [];
  let navIdx = -1;
  function navUpdate() {
    $('btn-back').disabled = navIdx <= 0;
    $('btn-fwd').disabled = navIdx >= navHist.length - 1;
  }
  async function navGo(step) {
    const i = navIdx + step;
    if (i < 0 || i >= navHist.length) return;
    const ok = navHist[i] === OVERTIME ? await showOverTime(true) : await openNote(navHist[i], true);
    if (ok) { navIdx = i; navUpdate(); }
  }
  // "Activity & timeline" is a history stop, like an opened note.
  const OVERTIME = '\u0000over-time';
  function navPush(entry) {
    if (navHist[navIdx] === entry) return;
    navHist.length = navIdx + 1;
    navHist.push(entry);
    navIdx = navHist.length - 1;
    navUpdate();
  }

  async function openNote(path, fromNav) {
    if (!confirmLeave()) return false;
    msg('');
    try {
      const f = await api('api/file?path=' + encodeURIComponent(path));
      if (!fromNav) navPush(path);
      current = path; modTime = f.modTime; dirty = false;
      $('editor').value = f.content;
      $('path').textContent = path;
      location.hash = encodeURIComponent(path);
      setMode(mode === 'edit' ? 'edit' : 'view');
      renderTree();
      return true;
    } catch (e) { msg(e.message); return false; }
  }

  function resolveRel(href) {
    href = href.split('#')[0];
    if (!href) return null;
    const base = (current || '').split('/').slice(0, -1);
    const parts = href.startsWith('/') ? [] : base;
    for (const p of href.split('/')) {
      if (p === '..') parts.pop(); else if (p && p !== '.') parts.push(p);
    }
    return parts.join('/');
  }

  function setMode(m) {
    mode = m;
    hideTimeline();
    hideMap();
    const has = current !== null;
    $('view').classList.toggle('hidden', m !== 'view' || !has);
    $('editor').classList.toggle('hidden', m !== 'edit' || !has);
    $('btn-save').classList.toggle('hidden', m !== 'edit' || !has);
    $('btn-view').classList.toggle('on', m === 'view');
    $('btn-edit').classList.toggle('on', m === 'edit');
    if (m === 'view' && has) {
      const text = $('editor').value;
      if (/\.txt$/i.test(current)) $('view').innerHTML = '<pre class="plain">' + esc(text) + '</pre>';
      else { $('view').innerHTML = markdown(text); hydrateMaps($('view'), current); hydrateRmaps($('view'), current); }
    }
  }

  // ---- mind maps: ```orgo-mmap blocks render as generated images; a click opens the editor ----
  function hydrateMaps(box, notePath) {
    box.querySelectorAll('.mmap-block').forEach((el, n) => {
      const src = el.dataset.src || '';
      el.textContent = '';
      let img;
      try {
        if (!window.OrgoMMap) throw new Error('mind-map code did not load');
        const r = window.OrgoMMap.renderImage(src, { maxWidth: Math.max(300, Math.min(760, box.clientWidth - 40)) });
        img = document.createElement('img');
        img.src = r.url; img.width = r.width; img.height = r.height; img.alt = 'mind map';
      } catch (e) {
        el.innerHTML = '<div class="mm-err">Mind map error: ' + esc(e.message) + '</div>';
      }
      const bar = document.createElement('div');
      bar.className = 'mm-bar';
      const b = document.createElement('button');
      b.textContent = 'Open mind-map editor';
      b.onclick = () => openMapEditor(notePath, n, src);
      bar.appendChild(b);
      if (img) { img.title = 'Click to view and edit'; img.onclick = b.onclick; el.appendChild(img); }
      el.appendChild(bar);
    });
  }

  // The generated mind-map images bake in their colours, so redraw them when the theme flips.
  window.addEventListener('orgo-theme', () => {
    document.querySelectorAll('.rmap-block').forEach((el) => {
      const img = el.querySelector('img');
      if (!img || !window.OrgoRMap) return;
      try {
        const r = window.OrgoRMap.renderImage(el.dataset.src || '', { maxWidth: Math.max(300, Math.min(760, (el.parentElement ? el.parentElement.clientWidth : 800) - 60)) });
        img.src = r.url; img.width = r.width; img.height = r.height;
      } catch (e) { /* leave the old image */ }
    });
    document.querySelectorAll('.mmap-block').forEach((el) => {
      const img = el.querySelector('img');
      if (!img || !window.OrgoMMap) return;
      try {
        const r = window.OrgoMMap.renderImage(el.dataset.src || '', { maxWidth: Math.max(300, Math.min(760, (el.parentElement ? el.parentElement.clientWidth : 800) - 40)) });
        img.src = r.url; img.width = r.width; img.height = r.height;
      } catch (e) { /* leave the old image */ }
    });
  });

  // ---- resource maps: ```orgo-rmap blocks show a summary; the button opens the filter viewer ----
  function hydrateRmaps(box, notePath) {
    box.querySelectorAll('.rmap-block').forEach((el, n) => {
      const src = el.dataset.src || '';
      el.textContent = '';
      let sum = '', img = null;
      try {
        if (!window.OrgoRMap) throw new Error('resource-map code did not load');
        sum = window.OrgoRMap.summarize(window.OrgoRMap.parse(src));
        const r = window.OrgoRMap.renderImage(src, { maxWidth: Math.max(300, Math.min(760, box.clientWidth - 60)) });
        img = document.createElement('img');
        img.src = r.url; img.width = r.width; img.height = r.height; img.alt = 'resource map'; img.title = 'Click to open the resource map';
      } catch (e) { sum = 'Resource map error: ' + e.message; el.classList.add('bad'); }
      const cap = document.createElement('div');
      cap.className = 'rmap-cap';
      const t = document.createElement('span');
      t.textContent = '📚 Resource map — ' + sum;
      const b = document.createElement('button');
      b.textContent = 'Open resource map';
      b.onclick = () => {
        if (!window.OrgoRMap) { msg('The resource-map code did not load'); return; }
        window.OrgoRMap.openViewer({ src, onSave: (newSrc) => replaceMapBlock(notePath, n, newSrc, 'orgo-rmap') });
      };
      if (img) { img.onclick = b.onclick; el.appendChild(img); }
      cap.appendChild(t); cap.appendChild(b); el.appendChild(cap);
    });
  }

  function openMapEditor(notePath, n, src) {
    if (!window.OrgoMMap) { msg('The mind-map code did not load'); return; }
    window.OrgoMMap.openEditor({ src, onSave: (newSrc) => replaceMapBlock(notePath, n, newSrc) });
  }

  // Replace the n-th ```orgo-mmap block of a note with newSrc and save the note.
  function spliceMapBlock(text, n, newSrc, fence) {
    const lines = text.split('\n');
    let seen = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].replace(/^```\s*/, '').trim() !== (fence || 'orgo-mmap') || !/^```/.test(lines[i])) continue;
      let j = i + 1;
      while (j < lines.length && !/^```/.test(lines[j])) j++;
      if (++seen === n) { lines.splice(i + 1, j - i - 1, ...newSrc.split('\n')); return lines.join('\n'); }
      i = j;
    }
    throw new Error('that mind map is no longer in the note');
  }

  async function replaceMapBlock(notePath, n, newSrc, fence) {
    if (notePath === current) {
      $('editor').value = spliceMapBlock($('editor').value, n, newSrc, fence);
      dirty = true;
      await save();
      if (dirty) throw new Error($('msg').textContent || 'could not save the note');
      if (mode === 'view') setMode('view');
      return;
    }
    const f = await api('api/file?path=' + encodeURIComponent(notePath));
    const text = spliceMapBlock(f.content, n, newSrc, fence);
    await api('api/file?path=' + encodeURIComponent(notePath) + '&baseModTime=' + encodeURIComponent(f.modTime), { method: 'PUT', body: text });
    msg('Saved mind map');
    if (notePath === previewPath) showPreview();
    loadFiles();
  }

  async function save() {
    if (current === null) return;
    msg('');
    try {
      const r = await api('api/file?path=' + encodeURIComponent(current) + '&baseModTime=' + encodeURIComponent(modTime),
        { method: 'PUT', body: $('editor').value });
      modTime = r.modTime; dirty = false;
      msg('Saved');
      setTimeout(() => { if ($('msg').textContent === 'Saved') msg(''); }, 2000);
      loadFiles();
    } catch (e) { msg(e.message); }
  }

  // Autocomplete for the new-note bar: every folder (as "dir/") plus every existing note path,
  // so typing narrows to a folder prefix and a name that already exists is visible.
  function renderNameHints() {
    const dirs = new Set();
    for (const f of files) {
      const parts = f.path.split('/');
      for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/') + '/');
    }
    const opts = [...[...dirs].sort(), ...files.map((f) => f.path).sort()];
    $('name-hints').innerHTML = opts.map((o) => '<option value="' + esc(o) + '">').join('');
  }

  async function newNote() {
    if (!confirmLeave()) return;
    let p = $('new-name').value.trim();
    if (!p) p = prompt('Path of the new note, relative to the notes directory (e.g. ideas/foo.md):');
    if (!p) return;
    let path = p.replace(/^\/+/, '');
    if (!path || path.endsWith('/')) { msg('Add a file name after the folder'); return; }
    if (!/\.\w+$/.test(path.split('/').pop())) path += '.md';
    if (!/\.(md|markdown|txt)$/i.test(path)) { msg('Use a .md, .markdown or .txt name'); return; }
    if (files.some((f) => f.path === path)) { $('new-name').value = ''; mode = 'edit'; await openNote(path); return; }
    try {
      $('new-name').value = '';
      await api('api/file?path=' + encodeURIComponent(path), { method: 'PUT', body: '# ' + path.split('/').pop().replace(/\.\w+$/, '') + '\n\n' });
      await loadFiles();
      mode = 'edit';
      await openNote(path);
    } catch (e) { msg(e.message); }
  }

  // ---- activity over time ----
  // One page, two areas: the activity charts on top, the timeline below.
  async function showOverTime(fromNav) {
    if (!confirmLeave()) return false;
    msg('');
    if (!fromNav) navPush(OVERTIME);
    hideMap(); hideTimeline();
    $('view').classList.add('hidden'); $('editor').classList.add('hidden'); $('btn-save').classList.add('hidden');
    $('btn-view').classList.remove('on'); $('btn-edit').classList.remove('on');
    $('path').textContent = 'Over time';
    $('overtime').classList.remove('hidden'); $('btn-activity').classList.add('on');
    tlOn = true;
    await renderActivity($('activity'));
    if (tlOn) await renderTimeline($('timeline'));
    return true;
  }

  async function renderActivity(el) {
    let data;
    try { data = await api('api/activity'); } catch (e) { el.innerHTML = '<p style="color:#b03030">' + esc(e.message) + '</p>'; return; }
    if (!tlOn) return;
    el.innerHTML = '<h2>Activity over time</h2>' +
      chart('Notes modified per day', data, (d) => d.filesModified, 'files') +
      chart('Raw input captured per day', data.filter((d) => d.inputBytes > 0), (d) => d.inputBytes, 'bytes');
  }

  function chart(title, data, val, unit) {
    if (!data.length) return '<h3>' + esc(title) + '</h3><p style="color:var(--mut)">No data yet.</p>';
    const W = Math.max(480, data.length * 22 + 60), H = 180, pad = 30;
    const max = Math.max(...data.map(val), 1), bw = Math.min(18, (W - pad - 10) / data.length - 4);
    let svg = '<svg width="' + W + '" height="' + (H + 40) + '" role="img" aria-label="' + esc(title) + '">';
    svg += '<line x1="' + pad + '" y1="' + H + '" x2="' + W + '" y2="' + H + '" stroke="#bbb"/>';
    svg += '<text x="2" y="12">' + max + '</text><text x="2" y="' + H + '">0</text>';
    data.forEach((d, i) => {
      const h = Math.round((val(d) / max) * (H - 20)), x = pad + 6 + i * (bw + 4);
      svg += '<rect x="' + x + '" y="' + (H - h) + '" width="' + bw + '" height="' + h + '" fill="#2b6cb0"><title>' + esc(d.date) + ': ' + val(d) + ' ' + unit + '</title></rect>';
      if (data.length <= 40 || i % Math.ceil(data.length / 40) === 0)
        svg += '<text transform="translate(' + (x + bw / 2) + ',' + (H + 12) + ') rotate(60)">' + esc(d.date.slice(5)) + '</text>';
    });
    return '<h3>' + esc(title) + '</h3>' + svg + '</svg>';
  }

  // ---- timeline (PixiJS) ----
  // One lane per top-level folder; each note is a marker at the time it was last modified.
  // A density strip across the top shows overall activity. Drag to pan, wheel to zoom time,
  // click a marker to open the note.
  let tlApp = null, tlOn = false;
  function hideTimeline() {
    tlOn = false;
    if (tlApp) { try { tlApp.destroy(true, { children: true }); } catch (e) {} tlApp = null; }
    $('overtime').classList.add('hidden'); $('timeline').innerHTML = ''; $('activity').innerHTML = '';
    $('btn-activity').classList.remove('on');
  }
  async function renderTimeline(box) {
    box.innerHTML = '<h2 style="margin:0;padding:8px 28px 0">Timeline</h2><div id="tl-canvas"></div>';
    const tbox = box.lastChild;
    box = tbox;
    if (!window.PIXI) { box.innerHTML = '<p style="padding:18px;color:var(--mut)">The timeline needs PixiJS, which did not load. Put pixi.min.js (v7) in ui/static/vendor/ or allow the CDN.</p>'; return; }
    try { await loadFiles(); } catch (e) {}
    if (!tlOn) return;
    const items = files.map((f) => ({ path: f.path, t: Date.parse(f.modTime), lane: f.path.includes('/') ? f.path.split('/')[0] : '(root)' }))
      .filter((i) => !isNaN(i.t));
    if (!items.length) { box.innerHTML = '<p style="padding:18px;color:var(--mut)">No notes yet.</p>'; return; }
    const lanes = [...new Set(items.map((i) => i.lane))].sort();
    const dk = document.body.classList.contains('dark');
    const PAL = dk ? [0x4a8fd9, 0xe0793a, 0x3fb27a, 0x9f7aea, 0xd9559f, 0x2cb5cf, 0xd29a3a, 0x8b98ad]
      : [0x2b6cb0, 0xc05621, 0x2f855a, 0x805ad5, 0xb83280, 0x0987a0, 0x975a16, 0x4a5568];
    const T = dk ? { bg: 0x1b1e25, lab: 0x9aa0ab, lane: 0xe2e4e9, grid: 0xffffff, gridA: 0.1, strip: 0x262a33, ring: 0x1b1e25, a0: 0.12, a1: 0.2, halo: 0.35 }
      : { bg: 0xffffff, lab: 0x666666, lane: 0x333333, grid: 0x000000, gridA: 0.08, strip: 0xf0f0f2, ring: 0xffffff, a0: 0.09, a1: 0.05, halo: 0.25 };
    const color = (l) => PAL[lanes.indexOf(l) % PAL.length];
    const app = new PIXI.Application({ resizeTo: box, antialias: true, backgroundColor: T.bg, resolution: window.devicePixelRatio || 1, autoDensity: true });
    tlApp = app; box.appendChild(app.view);
    const tip = document.createElement('div'); tip.id = 'tl-tip'; tip.className = 'hidden'; box.appendChild(tip);

    const tmin = Math.min(...items.map((i) => i.t)), tmax = Math.max(...items.map((i) => i.t));
    const span0 = Math.max(tmax - tmin, 3600e3), padT = span0 * 0.05;
    let t0 = tmin - padT, t1 = tmax + padT;            // visible time window
    const LEFT = 110, TOP = 70, STRIP = 40;
    const g = new PIXI.Graphics(), labels = new PIXI.Container(), dots = new PIXI.Graphics();
    app.stage.addChild(g, dots, labels);
    const W = () => app.screen.width, H = () => app.screen.height;
    const xOf = (t) => LEFT + (t - t0) / (t1 - t0) * (W() - LEFT - 16);
    const laneH = () => Math.max(26, Math.min(70, (H() - TOP - 20) / lanes.length));
    const yOf = (l) => TOP + lanes.indexOf(l) * laneH() + laneH() / 2;
    let hit = [], hover = null;
    const style = new PIXI.TextStyle({ fontSize: 11, fill: T.lab, fontFamily: 'system-ui, sans-serif' });
    const lstyle = new PIXI.TextStyle({ fontSize: 12, fontWeight: '600', fill: T.lane, fontFamily: 'system-ui, sans-serif' });
    function label(txt, x, y, st) {
      const tx = new PIXI.Text(txt, st); tx.x = x; tx.y = y; labels.addChild(tx);
    }
    function tickStep() {
      const want = (t1 - t0) / Math.max(3, (W() - LEFT) / 110);
      const S = [60e3, 300e3, 900e3, 3600e3, 3 * 3600e3, 6 * 3600e3, 86400e3, 7 * 86400e3, 30 * 86400e3, 365 * 86400e3];
      return S.find((s) => s >= want) || S[S.length - 1];
    }
    function fmt(t, step) {
      const d = new Date(t), p = (n) => String(n).padStart(2, '0');
      const day = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
      return step >= 86400e3 ? day : day.slice(5) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
    }
    function draw() {
      g.clear(); dots.clear();
      labels.removeChildren().forEach((c) => c.destroy());
      const w = W(), h = H(), lh = laneH();
      lanes.forEach((l, i) => {
        const y = TOP + i * lh;
        g.beginFill(color(l), i % 2 ? T.a1 : T.a0).drawRect(0, y, w, lh).endFill();
        g.beginFill(color(l), 1).drawRoundedRect(6, y + lh / 2 - 6, 4, 12, 2).endFill();
        label(l.length > 14 ? l.slice(0, 13) + '…' : l, 16, y + lh / 2 - 8, lstyle);
      });
      const step = tickStep();
      for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) {
        const x = xOf(t);
        if (x < LEFT) continue;
        g.lineStyle(1, T.grid, T.gridA).moveTo(x, STRIP + 20).lineTo(x, h);
        label(fmt(t, step), x + 3, STRIP + 22, style);
      }
      g.lineStyle(0);
      // density strip: note counts per time bucket
      const nb = Math.max(10, Math.floor((w - LEFT) / 8)), bins = new Array(nb).fill(0);
      for (const it of items) { const b = Math.floor((it.t - t0) / (t1 - t0) * nb); if (b >= 0 && b < nb) bins[b]++; }
      const mx = Math.max(...bins, 1), bw = (w - LEFT - 16) / nb;
      g.beginFill(T.strip).drawRect(LEFT, 6, w - LEFT - 16, STRIP - 6).endFill();
      bins.forEach((n, b) => { if (n) { const bh = Math.max(2, n / mx * (STRIP - 10)); g.beginFill(PAL[0], 0.35 + 0.65 * n / mx).drawRect(LEFT + b * bw + 0.5, STRIP - 2 - bh, Math.max(1, bw - 1), bh).endFill(); } });
      label('notes modified', 16, 12, style);
      // markers, staggered over up to 3 sub-rows within a lane to reduce overlap
      hit = [];
      const recent = {};
      for (const it of items.slice().sort((a, b) => a.t - b.t)) {
        const x = xOf(it.t);
        if (x < LEFT - 6 || x > w) continue;
        const near = (recent[it.lane] || []).filter((px) => x - px < 12);
        const row = near.length % 3;
        near.push(x); recent[it.lane] = near;
        const y = yOf(it.lane) + (row - 1) * Math.min(12, lh / 4);
        const hot = hover === it, sel = it.path === current;
        if (hot || sel) dots.beginFill(color(it.lane), 0.25).drawCircle(x, y, 10).endFill();
        dots.lineStyle(1.5, T.ring, 1).beginFill(color(it.lane), 1).drawCircle(x, y, hot ? 6 : 4.5).endFill().lineStyle(0);
        hit.push({ it, x, y });
      }
    }
    draw();
    function pick(mx, my) {
      let best = null, bd = 100;
      for (const q of hit) { const d = (q.x - mx) ** 2 + (q.y - my) ** 2; if (d < bd) { bd = d; best = q.it; } }
      return best;
    }
    const cv = app.view; cv.style.cursor = 'grab';
    let drag = null, moved = false;
    cv.onpointerdown = (e) => { drag = { x: e.clientX, t0, t1 }; moved = false; cv.setPointerCapture(e.pointerId); cv.style.cursor = 'grabbing'; };
    cv.onpointerup = (e) => {
      cv.style.cursor = 'grab';
      const was = drag; drag = null;
      if (was && !moved) {
        const r = cv.getBoundingClientRect(), it = pick(e.clientX - r.left, e.clientY - r.top);
        if (it) { hideTimeline(); openNote(it.path); }
      }
    };
    cv.onpointermove = (e) => {
      const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      if (drag) {
        const dx = e.clientX - drag.x;
        if (Math.abs(dx) > 3) moved = true;
        const dt = dx / (W() - LEFT - 16) * (drag.t1 - drag.t0);
        t0 = drag.t0 - dt; t1 = drag.t1 - dt; draw();
        return;
      }
      const it = pick(mx, my);
      if (it !== hover) { hover = it; draw(); }
      if (it) {
        tip.textContent = it.path + ' — ' + new Date(it.t).toLocaleString();
        tip.classList.remove('hidden');
        tip.style.left = Math.max(0, Math.min(mx + 12, W() - tip.offsetWidth - 4)) + 'px';
        tip.style.top = (my + 14) + 'px';
      } else tip.classList.add('hidden');
    };
    cv.onwheel = (e) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect(), mx = e.clientX - r.left;
      const f = Math.min(1, Math.max(0, (mx - LEFT) / (W() - LEFT - 16))), tc = t0 + f * (t1 - t0), k = e.deltaY > 0 ? 1.2 : 1 / 1.2;
      const span = Math.min(Math.max((t1 - t0) * k, 60e3), span0 * 40);
      t0 = tc - f * span; t1 = t0 + span; draw();
    };
    app.renderer.on('resize', draw);
  }
  // The timeline bakes its colours into the canvas, so rebuild it when the theme flips.
  window.addEventListener('orgo-theme', () => {
    if (!tlOn || !tlApp) return;
    try { tlApp.destroy(true, { children: true }); } catch (e) {}
    tlApp = null;
    renderTimeline($('timeline'));
  });

  // ---- node map ----
  // Each file is a node. Folders are nested areas; the folder layout places nodes, and links
  // between notes (dotted lines) then pull linked nodes toward each other within their areas.
  let mapOn = false, mapData = null, view = null, mapSeq = 0;
  const SVGNS = 'http://www.w3.org/2000/svg';

  let glTeardown = null, glRedraw = null;
  function hideMap() { mapOn = false; $('preview').classList.add('hidden'); stopSim(); if (glTeardown) { glTeardown(); glTeardown = null; }$('map').classList.add('hidden'); $('btn-map').classList.remove('on'); }

  async function showMap() {
    if (!confirmLeave()) return;
    msg('');
    $('view').classList.add('hidden'); $('editor').classList.add('hidden'); $('btn-save').classList.add('hidden');
    hideTimeline();
    $('btn-view').classList.remove('on'); $('btn-edit').classList.remove('on');
    $('path').textContent = 'Node map';
    $('map').classList.remove('hidden'); $('btn-map').classList.add('on');
    mapOn = true;
    // A document already in focus stays highlighted, and its preview pops without re-selecting.
    if (!selected && current) selected = current;
    previewClosed = false;
    await drawMap();
    if (selected) selectNode(selected);
  }

  async function drawMap() {
    const seq = ++mapSeq;
    let links;
    try { links = await api('api/links'); } catch (e) { msg(e.message); return; }
    if (seq !== mapSeq || !mapOn) return;
    mapData = { links };
    layoutMap();
    renderMap(true);
  }

  function buildDirs() {
    const root = { name: '', path: '', dirs: new Map(), files: [] };
    for (const f of files) {
      const parts = f.path.split('/');
      let d = root;
      for (let i = 0; i < parts.length - 1; i++) {
        const p = parts.slice(0, i + 1).join('/');
        if (!d.dirs.has(parts[i])) d.dirs.set(parts[i], { name: parts[i], path: p, dirs: new Map(), files: [] });
        d = d.dirs.get(parts[i]);
      }
      d.files.push({ path: f.path, name: parts[parts.length - 1], top: parts.length > 1 ? parts[0] : '' });
    }
    return root;
  }

  function weight(d) {
    d.w = d.files.length;
    for (const c of d.dirs.values()) d.w += weight(c);
    return Math.max(d.w, 1);
  }

  // Slice-and-dice the rectangle among the folder's sub-folders and its own files.
  function place(d, x, y, w, h, depth, areas) {
    d.rect = { x, y, w, h, depth };
    if (depth > 0) areas.push(d);
    const pad = depth === 0 ? 0 : 10, head = depth === 0 ? 0 : 16;
    const ix = x + pad, iy = y + pad + head, iw = Math.max(w - 2 * pad, 20), ih = Math.max(h - 2 * pad - head, 20);
    const items = [...d.dirs.values()].sort((a, b) => b.w - a.w).map((c) => ({ dir: c, w: Math.max(c.w, 1) }));
    if (d.files.length) items.push({ files: d.files, w: d.files.length });
    const total = items.reduce((s, i) => s + i.w, 0) || 1;
    const horiz = iw >= ih;
    let off = 0;
    for (const it of items) {
      const frac = it.w / total;
      const cx = horiz ? ix + off * iw : ix, cy = horiz ? iy : iy + off * ih;
      const cw = horiz ? frac * iw : iw, ch = horiz ? ih : frac * ih;
      off += frac;
      if (it.dir) place(it.dir, cx, cy, cw, ch, depth + 1, areas);
      else gridFiles(it.files, { x: cx + 6, y: cy + 6, w: Math.max(cw - 12, 12), h: Math.max(ch - 12, 12) });
    }
  }

  function gridFiles(fs, cell) {
    const n = fs.length, cols = Math.max(1, Math.round(Math.sqrt(n * cell.w / cell.h)));
    const rows = Math.ceil(n / cols);
    fs.forEach((f, i) => {
      f.cell = cell;
      f.x = cell.x + ((i % cols) + 0.5) * cell.w / cols;
      f.y = cell.y + (Math.floor(i / cols) + 0.5) * cell.h / rows;
    });
  }

  function layoutMap() {
    const root = buildDirs();
    weight(root);
    const n = Math.max(files.length, 1), side = Math.max(500, Math.sqrt(n) * 110);
    const areas = [];
    const W = side * 1.5, H = side;
    place(root, 0, 0, W, H, 0, areas);
    const nodes = [];
    (function collect(d) { nodes.push(...d.files); d.dirs.forEach(collect); })(root);
    const byPath = new Map(nodes.map((x) => [x.path, x]));
    const edges = mapData.links.map((l) => ({ a: byPath.get(l.from), b: byPath.get(l.to) })).filter((e) => e.a && e.b);
    const deg = new Map();
    edges.forEach((e) => { deg.set(e.a, (deg.get(e.a) || 0) + 1); deg.set(e.b, (deg.get(e.b) || 0) + 1); });
    nodes.forEach((x) => { x.r = 5 + Math.min(7, Math.sqrt(deg.get(x) || 0) * 2); });

    // Folder blobs: each node knows its chain of ancestor folders; a folder's members are all
    // descendant nodes. The blob outline is derived from the members, so it squishes as they move.
    areas.forEach((d) => { d.members = []; d.h = 0; d.kids = [...d.dirs.values()]; d.shape = null; });
    (function walk(d, anc) {
      d.files.forEach((f) => { f.anc = anc; f.vx = 0; f.vy = 0; anc.forEach((a) => a.members.push(f)); });
      d.dirs.forEach((c) => walk(c, anc.concat([c])));
    })(root, []);
    (function height(d) { let h = 0; d.dirs.forEach((c) => { h = Math.max(h, height(c) + 1); }); d.h = h; return h; })(root);
    // containment bookkeeping: a folder's chain is itself plus every ancestor folder
    areas.filter((d) => d.path.indexOf('/') < 0).forEach((d) => (function chains(x, up) {
      x.chain = up.concat([x]); x.chainSet = new Set(x.chain); x.mset = new Set(x.members);
      x.kids.forEach((c) => chains(c, x.chain));
    })(d, []));
    mapData.W = W; mapData.H = H; mapData.areas = areas; mapData.nodes = nodes; mapData.edges = edges;
    mapData.areasByHeight = [...areas].sort((p, q) => p.h - q.h); // children before parents
    mapData.pull = +$('map-pull').value / 100;
    mapData.alpha = 1; mapData.ticks = 0;
    for (let i = 0; i < 40; i++) stepSim(mapData); // pre-settle so the first frame is already tidy
    finalizeSim(mapData);
  }

  // ---- blob physics: cheap, heavily damped, cooling; settles within a few hundred ticks ----
  const WALL_START = 0.55, WALL_PUSH = 0.12; // blob wall: where the extra inward pull starts (fraction of rim) and its strength
  const REPEL_REACH = 60, REPEL_SOFT = 0.35; // soft repulsion range beyond contact, and its strength
  const GRAVITY = 0.004; // mild all-pairs gravity so folder areas don't drift far apart
  let simRaf = 0;
  function stopSim() { if (simRaf) cancelAnimationFrame(simRaf); simRaf = 0; }

  function stepSim(md) {
    const nodes = md.nodes, alpha = md.alpha, big = nodes.length > 400;
    // links attract toward a rest length
    for (const e of md.edges) {
      const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, d = Math.hypot(dx, dy) || 1;
      const f = (d - 60) / d * 0.1 * md.pull * alpha;
      e.a.vx += dx * f; e.a.vy += dy * f; e.b.vx -= dx * f; e.b.vy -= dy * f;
    }
    // cohesion: each node is drawn toward the centroid of every folder it is in
    for (const a of md.areas) {
      let cx = 0, cy = 0;
      for (const m of a.members) { cx += m.x; cy += m.y; }
      a.cx = cx / a.members.length; a.cy = cy / a.members.length;
      // the blob's wall: pull is linear near the centre, then ramps up quadratically toward the rim, so
      // notes are pressed inward rather than hugging the edge (rim = the radius the notes' area needs)
      let need = 0; for (const m of a.members) need += (m.r + 12) * (m.r + 12);
      const rim = Math.sqrt(need * 2.2) + 24, cool = alpha < 0.3 ? 0.3 + alpha : 1;
      for (const m of a.members) {
        const ox = a.cx - m.x, oy = a.cy - m.y, t = Math.hypot(ox, oy) / rim;
        const u = t > WALL_START ? (t - WALL_START) / (1 - WALL_START) : 0;
        const g = 0.02 + WALL_PUSH * u * u;
        m.vx += ox * g * cool; m.vy += oy * g * cool;
      }
    }
    // repulsion: the further apart two nodes are in the folder tree, the more room they keep
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const n = Math.min(a.anc.length, b.anc.length);
        let s = 0; while (s < n && a.anc[s] === b.anc[s]) s++;
        const k = Math.max(a.anc.length, b.anc.length) - s; // folder levels not shared
        if (big && k > 0) continue;
        const min = a.r + b.r + 14 + 34 * k;
        // soft repulsion reaches well past the hard minimum, so nearby notes ease apart
        // and spread evenly inside their blob instead of clumping at the edge of contact
        const reach = min + REPEL_REACH + 20 * k;
        let dx = b.x - a.x, dy = b.y - a.y;
        if (Math.abs(dx) > reach || Math.abs(dy) > reach) continue;
        let d = Math.hypot(dx, dy);
        if (d >= reach) continue;
        if (d < 0.01) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d = Math.hypot(dx, dy); }
        let push = 0;
        if (d < min) push = (min - d) / d * 0.25 + REPEL_SOFT * (reach - min) / reach;
        else { const t = (reach - d) / (reach - min); push = REPEL_SOFT * t * t * (reach - min) / reach; }
        push *= alpha < 0.3 ? 0.3 + alpha : 1; // keep a floor so notes stay apart as the sim cools
        a.vx -= dx * push; a.vy -= dy * push; b.vx += dx * push; b.vy += dy * push;
      }
    }
    // gravity: every node attracts every other, with a pull proportional to distance. Summed over all
    // pairs that is exactly a pull toward the centroid of all nodes, so it costs O(n) instead of O(n^2)
    let gx = 0, gy = 0;
    for (const x of nodes) { gx += x.x; gy += x.y; }
    gx /= Math.max(nodes.length, 1); gy /= Math.max(nodes.length, 1);
    const gcool = alpha < 0.3 ? 0.3 + alpha : 1; // keeps a floor as the sim cools, like the repulsion
    for (const x of nodes) { x.vx += (gx - x.x) * GRAVITY * gcool; x.vy += (gy - x.y) * GRAVITY * gcool; }
    // integrate with heavy damping and a speed cap; a weak pull to the middle keeps the map compact
    let ke = 0;
    const mx = md.W / 2, my = md.H / 2;
    for (const x of nodes) {
      x.vx += (mx - x.x) * 0.002 * alpha; x.vy += (my - x.y) * 0.002 * alpha;
      x.vx *= 0.7; x.vy *= 0.7;
      const sp = Math.hypot(x.vx, x.vy);
      if (sp > 12) { x.vx *= 12 / sp; x.vy *= 12 / sp; }
      x.x += x.vx; x.y += x.vy;
      ke += x.vx * x.vx + x.vy * x.vy;
    }
    md.alpha = Math.max(0.02, alpha * 0.975);
    md.ticks++;
    // hard containment constraints; on very large vaults they run every third tick
    if (nodes.length * md.areas.length < 150000 || md.ticks % 3 === 0) { enforce(md); enforce(md); }
    return ke / Math.max(nodes.length, 1);
  }

  // Run when a simulation ends: squeeze out any remaining containment violations.
  function finalizeSim(md) {
    for (let i = 0; i < 12; i++) enforce(md);
    computeShapes(md);
  }

  // ---- folder blob shapes and containment ----
  // A blob is a star-shaped outline (BLOB_K radii around the centroid of its notes). By construction
  //  - it encloses every note below the folder (with padding), and
  //  - it encloses the outline of every sub-folder (with a gap), so a child can never leave its parent;
  //  - it is never smaller than a minimum area, so a folder cannot squish away to nothing.
  // enforce() then keeps notes and outlines out of any folder they are not actually in.
  const BLOB_K = 64, MIN_AREA_BASE = 3000, MIN_AREA_PER_NOTE = 1200, KID_GAP = 12;
  const areaPad = (a) => 14 + 12 * a.h;

  function computeShapes(md) {
    const K = BLOB_K, step = 2 * Math.PI / K;
    for (const a of md.areasByHeight) {
      let cx = 0, cy = 0;
      for (const m of a.members) { cx += m.x; cy += m.y; }
      cx /= a.members.length; cy /= a.members.length;
      a.cx = cx; a.cy = cy;
      const pad = areaPad(a);
      const raw = new Array(K).fill(18 + pad);
      for (let k = 0; k < K; k++) {
        const ux = Math.cos(k * step), uy = Math.sin(k * step);
        for (const m of a.members) {
          const dx = m.x - cx, dy = m.y - cy, rm = m.r + pad;
          const along = dx * ux + dy * uy, perp = Math.abs(-dx * uy + dy * ux);
          if (perp < rm) raw[k] = Math.max(raw[k], along + Math.sqrt(rm * rm - perp * perp));
        }
        // enclose each child outline: furthest crossing of this ray with the child's polygon
        for (const kid of a.kids) {
          const pts = kid.shape && kid.shape.pts;
          if (!pts) continue;
          for (let i = 0; i < K; i++) {
            const p = pts[i], q = pts[(i + 1) % K];
            const px = p[0] - cx, py = p[1] - cy, ex = q[0] - p[0], ey = q[1] - p[1];
            const den = ux * ey - uy * ex;
            if (Math.abs(den) < 1e-9) continue;
            const t = (px * ey - py * ex) / den, s = (px * uy - py * ux) / den;
            if (s >= 0 && s <= 1 && t > 0) raw[k] = Math.max(raw[k], t + KID_GAP);
          }
        }
      }
      // smooth, then lift by the largest amount smoothing cut off so the outline still encloses everything
      let r = raw;
      for (let pass = 0; pass < 3; pass++) {
        const c = r;
        r = c.map((_, k) => (c[(k + K - 1) % K] + 2 * c[k] + c[(k + 1) % K]) / 4);
      }
      let lift = 0;
      for (let k = 0; k < K; k++) lift = Math.max(lift, raw[k] - r[k]);
      r = r.map((v) => v + lift);
      // minimum area: inflate evenly until the blob is big enough
      const minArea = MIN_AREA_BASE + MIN_AREA_PER_NOTE * a.members.length;
      for (let it = 0; it < 4; it++) {
        let area = 0, per = 0;
        for (let k = 0; k < K; k++) {
          const r1 = r[k], r2 = r[(k + 1) % K];
          area += 0.5 * r1 * r2 * Math.sin(step);
          per += Math.sqrt(r1 * r1 + r2 * r2 - 2 * r1 * r2 * Math.cos(step));
        }
        if (area >= minArea) break;
        const d = (minArea - area) / Math.max(per, 1);
        r = r.map((v) => v + d);
      }
      const pts = r.map((rr, k) => [cx + rr * Math.cos(k * step), cy + rr * Math.sin(k * step)]);
      let maxR = 0; for (const v of r) maxR = Math.max(maxR, v);
      a.shape = { r, pts, maxR, lx: cx, ly: cy - r[Math.round(K * 0.75) % K] + 12 };
    }
  }

  // how far (x,y) is inside blob a's outline, plus margin; > 0 means too close or inside
  function penetration(a, x, y, margin) {
    const dx = x - a.cx, dy = y - a.cy, d = Math.hypot(dx, dy), K = BLOB_K, s = a.shape;
    if (d > s.maxR + margin) return { pen: 0 };
    let th = Math.atan2(dy, dx); if (th < 0) th += 2 * Math.PI;
    const f = th / (2 * Math.PI) * K, k = Math.floor(f) % K, t = f - Math.floor(f);
    const rr = s.r[k] * (1 - t) + s.r[(k + 1) % K] * t;
    return { pen: rr + margin - d, ux: d > 1e-6 ? dx / d : 1, uy: d > 1e-6 ? dy / d : 0 };
  }

  function shift(list, dx, dy) { for (const m of list) { m.x += dx; m.y += dy; } }

  // Project positions so that no note or outline sits inside a folder it does not belong to.
  // Both sides give way (half each): the intruding note (or its whole folder, if it is in one
  // the other doesn't share) moves away, and the folder it intruded on moves the other way.
  function enforce(md) {
    computeShapes(md);
    const areas = md.areas, nodes = md.nodes;
    for (const a of areas) {
      for (const n of nodes) {
        if (a.mset.has(n)) continue;
        const { pen, ux, uy } = penetration(a, n.x, n.y, n.r + 4);
        if (!(pen > 0)) continue;
        const top = n.anc.find((x) => !a.chainSet.has(x)); // outermost folder of n that a is not in
        const group = top ? top.members : [n];
        shift(group, ux * pen * 0.5, uy * pen * 0.5);
        shift(a.members, -ux * pen * 0.5, -uy * pen * 0.5);
      }
    }
    // outlines of unrelated folders must not cross either
    for (let i = 0; i < areas.length; i++) {
      for (let j = i + 1; j < areas.length; j++) {
        const a = areas[i], b = areas[j];
        if (a.chainSet.has(b) || b.chainSet.has(a)) continue; // nested pairs are contained by construction
        const gx = b.cx - a.cx, gy = b.cy - a.cy, gd = Math.hypot(gx, gy);
        if (gd > a.shape.maxR + b.shape.maxR + 6) continue;
        let worst = 0;
        for (const p of a.shape.pts) worst = Math.max(worst, penetration(b, p[0], p[1], 3).pen || 0);
        for (const p of b.shape.pts) worst = Math.max(worst, penetration(a, p[0], p[1], 3).pen || 0);
        if (worst <= 0) continue;
        const ux = gd > 1e-6 ? gx / gd : 1, uy = gd > 1e-6 ? gy / gd : 0;
        // do not move the shared ancestors' notes apart from each other beyond their own folders
        shift(a.members, -ux * worst * 0.5, -uy * worst * 0.5);
        shift(b.members, ux * worst * 0.5, uy * worst * 0.5);
      }
    }
  }

  function blobPath(pts) { // closed Catmull-Rom curve as an SVG path string
    const K = pts.length;
    let p = 'M' + pts[0][0].toFixed(1) + ',' + pts[0][1].toFixed(1);
    for (let k = 0; k < K; k++) {
      const p0 = pts[(k + K - 1) % K], p1 = pts[k], p2 = pts[(k + 1) % K], p3 = pts[(k + 2) % K];
      p += 'C' + (p1[0] + (p2[0] - p0[0]) / 6).toFixed(1) + ',' + (p1[1] + (p2[1] - p0[1]) / 6).toFixed(1) + ' ' +
        (p2[0] - (p3[0] - p1[0]) / 6).toFixed(1) + ',' + (p2[1] - (p3[1] - p1[1]) / 6).toFixed(1) + ' ' +
        p2[0].toFixed(1) + ',' + p2[1].toFixed(1);
    }
    return p + 'Z';
  }
  function blobShape(a) { return { d: blobPath(a.shape.pts), lx: a.shape.lx, ly: a.shape.ly }; }

  function svgEl(name, attrs, text) {
    const e = document.createElementNS(SVGNS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function hue(s) { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; }

  function applyView(svg) {
    svg.setAttribute('viewBox', view.x + ' ' + view.y + ' ' + view.w + ' ' + view.h);
  }

  // PixiJS (WebGL) renders the map when it loaded; otherwise fall back to the plain SVG renderer.
  function renderMap(reset) {
    const host = $('map');
    if (glTeardown) { glTeardown(); glTeardown = null; }
    stopSim();
    host.textContent = '';
    if (!mapData || !mapData.nodes.length) { host.innerHTML = '<p style="padding:20px;color:var(--mut)">No notes to map yet.</p>'; return; }
    if (window.PIXI) {
      try { renderMapGL(reset); return; } catch (err) {
        console.error('PixiJS map failed, falling back to SVG', err);
        if (glTeardown) { glTeardown(); glTeardown = null; }
        host.textContent = '';
      }
    }
    renderMapSVG(reset);
  }

  function renderMapSVG(reset) {
    const host = $('map');
    if (reset || !view) view = { x: -20, y: -20, w: mapData.W + 40, h: mapData.H + 40 };
    stopSim();
    const svg = svgEl('svg', { preserveAspectRatio: 'xMidYMid meet' });
    applyView(svg);
    const blobEls = [], nodeEls = [];
    if ($('map-areas').checked) {
      // outer folders first so nested blobs paint on top
      for (const a of [...mapData.areas].sort((p, q) => p.path.split('/').length - q.path.split('/').length)) {
        const hu = hue(a.path.split('/')[0]);
        const p = svgEl('path', { fill: 'hsla(' + hu + ',50%,50%,0.08)', stroke: 'hsla(' + hu + ',40%,40%,0.5)', 'stroke-width': 1.2, 'pointer-events': 'none' });
        const t = svgEl('text', { 'text-anchor': 'middle', class: 'al', 'pointer-events': 'none' }, a.name + '/');
        svg.appendChild(p); svg.appendChild(t);
        blobEls.push([a, p, t]);
      }
    }
    const lines = [];
    if ($('map-links').checked) {
      for (const e of mapData.edges) {
        const l = svgEl('line', { x1: e.a.x, y1: e.a.y, x2: e.b.x, y2: e.b.y, stroke: '#555', 'stroke-width': 1.2, 'stroke-dasharray': '2 4', 'stroke-linecap': 'round', opacity: 0.7 });
        svg.appendChild(l); lines.push([e, l]);
      }
    }
    const showLabels = $('map-labels').checked;
    let linkDrag = null; // {from, line, x, y, moved}
    const toSvg = (e) => {
      const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
      return pt.matrixTransform(svg.getScreenCTM().inverse());
    };
    const startLink = (x, e) => {
      if (e.button !== 0) return;
      e.stopPropagation(); e.preventDefault();
      linkDrag = { from: x, sx: e.clientX, sy: e.clientY, line: null, moved: false };
    };
    svg.addEventListener('mousemove', (e) => {
      if (!linkDrag) return;
      if (!linkDrag.moved && Math.abs(e.clientX - linkDrag.sx) + Math.abs(e.clientY - linkDrag.sy) <= 4) return;
      linkDrag.moved = true;
      const p = toSvg(e);
      if (!linkDrag.line) {
        linkDrag.line = svgEl('line', { x1: linkDrag.from.x, y1: linkDrag.from.y, x2: p.x, y2: p.y, stroke: '#c05621', 'stroke-width': 2, 'stroke-dasharray': '2 4', 'stroke-linecap': 'round', 'pointer-events': 'none' });
        svg.appendChild(linkDrag.line);
        svg.classList.add('drag');
      }
      linkDrag.line.setAttribute('x2', p.x); linkDrag.line.setAttribute('y2', p.y);
    });
    const endLink = (e) => {
      if (!linkDrag) return;
      const d = linkDrag; linkDrag = null;
      if (d.line) d.line.remove();
      svg.classList.remove('drag');
      if (!d.moved) { selectNode(d.from.path, true); return; }
      svg.moved = true;
      const t = document.elementFromPoint(e.clientX, e.clientY);
      const target = t && t.__node;
      if (target && target !== d.from) linkNotes(d.from.path, target.path);
    };
    window.addEventListener('mouseup', endLink);
    svg.addEventListener('dblclick', (e) => { const n = e.target.__node; if (n) { hideMap(); openNote(n.path); } });

    for (const x of mapData.nodes) {
      const c = svgEl('circle', { cx: x.x, cy: x.y, r: x.r, class: 'n' + (x.path === current ? ' sel' : '') + (x.path === selected ? ' hl' : ''), fill: 'hsl(' + hue(x.top) + ',55%,50%)' });
      c.__node = x; c.dataset.path = x.path;
      c.addEventListener('mousedown', (e) => startLink(x, e));
      c.appendChild(svgEl('title', {}, x.path));
      c.addEventListener('mouseenter', () => lines.forEach(([e, l]) => { const on = e.a === x || e.b === x; l.setAttribute('stroke', on ? '#c05621' : '#555'); l.setAttribute('stroke-width', on ? 2 : 1.2); l.setAttribute('opacity', on ? 1 : 0.7); }));
      c.addEventListener('mouseleave', () => lines.forEach(([, l]) => { l.setAttribute('stroke', '#555'); l.setAttribute('stroke-width', 1.2); l.setAttribute('opacity', 0.7); }));
      svg.appendChild(c);
      let t = null;
      if (showLabels) {
        t = svgEl('text', { 'text-anchor': 'middle', class: 'nl' + (x.path === selected ? ' hl' : '') }, x.name.replace(/\.\w+$/, ''));
        t.__node = x; t.dataset.path = x.path;
        t.addEventListener('mousedown', (e) => startLink(x, e));
        svg.appendChild(t);
      }
      nodeEls.push([x, c, t]);
    }
    // push current simulation state into the DOM; called every animation frame while blobs move
    const sync = () => {
      computeShapes(mapData);
      for (const [a, p, t] of blobEls) { const b = blobShape(a); p.setAttribute('d', b.d); t.setAttribute('x', b.lx); t.setAttribute('y', b.ly); }
      for (const [x, c, t] of nodeEls) {
        c.setAttribute('cx', x.x); c.setAttribute('cy', x.y);
        if (t) { t.setAttribute('x', x.x); t.setAttribute('y', x.y + x.r + 10); }
      }
      for (const [e, l] of lines) { l.setAttribute('x1', e.a.x); l.setAttribute('y1', e.a.y); l.setAttribute('x2', e.b.x); l.setAttribute('y2', e.b.y); }
    };
    sync();
    const md = mapData;
    const frame = () => {
      simRaf = 0;
      if (mapData !== md || !mapOn) return;
      let ke = 0;
      for (let i = 0; i < 2; i++) ke = stepSim(md);
      if ((ke > 0.01 || md.alpha > 0.05) && md.ticks < 500) simRaf = requestAnimationFrame(frame);
      else finalizeSim(md); // settled
      sync();
    };
    simRaf = requestAnimationFrame(frame);
    // pan and zoom
    let drag = null;
    svg.addEventListener('mousedown', (e) => { drag = { x: e.clientX, y: e.clientY }; svg.moved = false; });
    window.addEventListener('mouseup', () => { drag = null; svg.classList.remove('drag'); });
    svg.addEventListener('mousemove', (e) => {
      if (!drag) return;
      const k = view.w / svg.clientWidth, dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) { svg.moved = true; svg.classList.add('drag'); }
      view.x -= dx * k; view.y -= dy * k; drag = { x: e.clientX, y: e.clientY };
      applyView(svg);
    });
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = svg.getBoundingClientRect(), f = e.deltaY > 0 ? 1.15 : 1 / 1.15;
      const px = view.x + (e.clientX - rect.left) / rect.width * view.w, py = view.y + (e.clientY - rect.top) / rect.height * view.h;
      view = { x: px - (px - view.x) * f, y: py - (py - view.y) * f, w: view.w * f, h: view.h * f };
      applyView(svg);
    }, { passive: false });
    host.appendChild(svg);
  }

  // ---- PixiJS (WebGL) renderer ----
  // Same simulation and interactions as the SVG renderer; blobs, links and nodes are drawn on the GPU.
  let glCam = null; // {x, y, k}: world position under the top-left corner, and zoom
  function hsl2hex(h, s, l) {
    s /= 100; l /= 100;
    const a = s * Math.min(l, 1 - l), f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    return (Math.round(f(0) * 255) << 16) | (Math.round(f(8) * 255) << 8) | Math.round(f(4) * 255);
  }

  const darkOn = () => document.body.classList.contains('dark');

  function renderMapGL(reset) {
    const host = $('map'), md = mapData;
    const app = new PIXI.Application({ resizeTo: host, antialias: true, backgroundColor: darkOn() ? 0x14161b : 0xf5f7fb, resolution: window.devicePixelRatio || 1, autoDensity: true });
    host.appendChild(app.view);
    const cv = app.view;
    cv.style.cursor = 'grab';
    if (reset || !glCam) {
      const w = host.clientWidth || 800, h = host.clientHeight || 600;
      const k = Math.min(w / (md.W + 80), h / (md.H + 80));
      glCam = { k, x: -(w / k - md.W) / 2, y: -(h / k - md.H) / 2 };
    }
    const world = new PIXI.Container();
    const gBlob = new PIXI.Graphics(), gLink = new PIXI.Graphics(), gNode = new PIXI.Graphics(), gTop = new PIXI.Graphics();
    const lbl = new PIXI.Container();
    world.addChild(gBlob, gLink, gNode, gTop, lbl);
    app.stage.addChild(world);
    const applyCam = () => { world.scale.set(glCam.k); world.position.set(-glCam.x * glCam.k, -glCam.y * glCam.k); };

    const showAreas = $('map-areas').checked, showLinks = $('map-links').checked, showLabels = $('map-labels').checked;
    const areaOrder = [...md.areas].sort((p, q) => p.path.split('/').length - q.path.split('/').length); // outer first
    const areaCol = new Map(areaOrder.map((a) => [a, hsl2hex(hue(a.path.split('/')[0]), 55, 52)]));
    const nodeCol = new Map(md.nodes.map((x) => [x, hsl2hex(hue(x.top), 62, 50)]));
    const areaTxt = new Map(), nodeTxt = new Map();
    if (showAreas) {
      for (const a of areaOrder) {
        const t = new PIXI.Text(a.name + '/', { fontFamily: 'system-ui, sans-serif', fontSize: 13, fontWeight: '600', fill: areaCol.get(a) });
        t.anchor.set(0.5); t.resolution = 2; t.alpha = 0.85; lbl.addChild(t); areaTxt.set(a, t);
      }
    }
    if (showLabels && md.nodes.length <= 800) {
      for (const x of md.nodes) {
        const t = new PIXI.Text(x.name.replace(/\.\w+$/, ''), { fontFamily: 'system-ui, sans-serif', fontSize: 10, fill: darkOn() ? 0xd5d9e0 : 0x2d3748 });
        t.anchor.set(0.5, 0); t.resolution = 2; lbl.addChild(t); nodeTxt.set(x, t);
      }
    }
    // each link once (the append-both-directions links come through twice)
    const seen = new Set(), uedges = [];
    for (const e of md.edges) {
      const key = e.a.path < e.b.path ? e.a.path + '\n' + e.b.path : e.b.path + '\n' + e.a.path;
      if (!seen.has(key)) { seen.add(key); uedges.push(e); }
    }

    let hover = null, linkDrag = null, pan = null, dirty = true, simOn = true;
    const dashed = (g, x1, y1, x2, y2, dash, gap) => {
      const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
      if (len < 1) return;
      const ux = dx / len, uy = dy / len;
      for (let s = 0; s < len; s += dash + gap) {
        const e = Math.min(s + dash, len);
        g.moveTo(x1 + ux * s, y1 + uy * s); g.lineTo(x1 + ux * e, y1 + uy * e);
      }
    };
    const trace = (g, pts) => { // closed Catmull-Rom curve
      const K = pts.length;
      g.moveTo(pts[0][0], pts[0][1]);
      for (let k = 0; k < K; k++) {
        const p0 = pts[(k + K - 1) % K], p1 = pts[k], p2 = pts[(k + 1) % K], p3 = pts[(k + 2) % K];
        g.bezierCurveTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
      }
      g.closePath();
    };
    const lit = (e) => [selected, hover && hover.path].some((p) => p && (e.a.path === p || e.b.path === p));

    const draw = () => {
      computeShapes(md);
      applyCam();
      gBlob.clear(); gLink.clear(); gNode.clear(); gTop.clear();
      if (showAreas) {
        for (const a of areaOrder) {
          const c = areaCol.get(a), pts = a.shape.pts;
          gBlob.lineStyle(0); gBlob.beginFill(c, 0.09); trace(gBlob, pts); gBlob.endFill();
          gBlob.lineStyle(6, c, 0.07); trace(gBlob, pts);   // soft glow
          gBlob.lineStyle(1.6, c, 0.6); trace(gBlob, pts);  // crisp edge
          const t = areaTxt.get(a); t.position.set(a.shape.lx, a.shape.ly);
        }
      }
      if (showLinks) {
        gLink.lineStyle(1.4, darkOn() ? 0x94a3b8 : 0x64748b, 0.55);
        for (const e of uedges) if (!lit(e)) dashed(gLink, e.a.x, e.a.y, e.b.x, e.b.y, 3, 5);
        gLink.lineStyle(2.4, 0xdd6b20, 0.95);
        for (const e of uedges) if (lit(e)) dashed(gLink, e.a.x, e.a.y, e.b.x, e.b.y, 4, 4);
      }
      for (const x of md.nodes) {
        const c = nodeCol.get(x), isSel = x.path === selected, isHov = hover === x;
        if (isSel || isHov) { gNode.lineStyle(0); gNode.beginFill(0xdd6b20, isSel ? 0.28 : 0.16); gNode.drawCircle(x.x, x.y, x.r + 8); gNode.endFill(); }
        gNode.lineStyle(0);
        gNode.beginFill(0x000000, darkOn() ? 0.4 : 0.14); gNode.drawCircle(x.x + 0.8, x.y + 1.8, x.r + 1.5); gNode.endFill(); // shadow
        gNode.beginFill(darkOn() ? 0x1b1e25 : 0xffffff, 1); gNode.drawCircle(x.x, x.y, x.r + 1.8); gNode.endFill();               // ring
        gNode.beginFill(c, 1); gNode.drawCircle(x.x, x.y, x.r); gNode.endFill();
        gNode.beginFill(0xffffff, 0.35); gNode.drawCircle(x.x - x.r * 0.3, x.y - x.r * 0.35, x.r * 0.38); gNode.endFill(); // sheen
        if (isSel) { gNode.lineStyle(2.4, 0xdd6b20, 1); gNode.drawCircle(x.x, x.y, x.r + 3.4); }
        else if (x.path === current) { gNode.lineStyle(2.2, darkOn() ? 0xe2e4e9 : 0x1a202c, 1); gNode.drawCircle(x.x, x.y, x.r + 3.4); }
        const t = nodeTxt.get(x);
        if (t) {
          t.position.set(x.x, x.y + x.r + 4);
          t.style.fontWeight = isSel ? '700' : '400'; t.style.fill = isSel ? (darkOn() ? 0xf6ad55 : 0xc05621) : (darkOn() ? 0xd5d9e0 : 0x2d3748);
          t.visible = glCam.k > 0.45 || isSel || isHov;
        }
      }
      for (const t of areaTxt.values()) t.visible = glCam.k > 0.25;
      if (linkDrag && linkDrag.moved) {
        gTop.lineStyle(2.4, 0xc05621, 1);
        dashed(gTop, linkDrag.from.x, linkDrag.from.y, linkDrag.wx, linkDrag.wy, 3, 5);
        const tg = hit(linkDrag.wx, linkDrag.wy);
        if (tg && tg !== linkDrag.from) { gTop.lineStyle(2.4, 0xc05621, 1); gTop.drawCircle(tg.x, tg.y, tg.r + 5); }
      }
    };

    const toWorld = (e) => {
      const r = cv.getBoundingClientRect();
      return { x: glCam.x + (e.clientX - r.left) / glCam.k, y: glCam.y + (e.clientY - r.top) / glCam.k };
    };
    function hit(wx, wy) {
      for (let i = md.nodes.length - 1; i >= 0; i--) {
        const x = md.nodes[i], dx = wx - x.x, dy = wy - x.y, pad = 3 / glCam.k;
        if (dx * dx + dy * dy <= (x.r + pad) * (x.r + pad)) return x;
        const t = nodeTxt.get(x);
        if (t && t.visible && Math.abs(dx) <= t.width / 2 && wy >= x.y + x.r + 2 && wy <= x.y + x.r + 4 + t.height) return x;
      }
      return null;
    }

    const onDown = (e) => {
      if (e.button !== 0) return;
      const p = toWorld(e), n = hit(p.x, p.y);
      if (n) { e.preventDefault(); linkDrag = { from: n, sx: e.clientX, sy: e.clientY, moved: false, wx: p.x, wy: p.y }; }
      else { pan = { x: e.clientX, y: e.clientY }; cv.style.cursor = 'grabbing'; }
    };
    const onMove = (e) => {
      if (linkDrag) {
        if (!linkDrag.moved && Math.abs(e.clientX - linkDrag.sx) + Math.abs(e.clientY - linkDrag.sy) <= 4) return;
        linkDrag.moved = true; cv.style.cursor = 'crosshair';
        const p = toWorld(e); linkDrag.wx = p.x; linkDrag.wy = p.y; dirty = true;
      } else if (pan) {
        glCam.x -= (e.clientX - pan.x) / glCam.k; glCam.y -= (e.clientY - pan.y) / glCam.k;
        pan = { x: e.clientX, y: e.clientY }; dirty = true;
      } else if (e.target === cv) {
        const p = toWorld(e), n = hit(p.x, p.y);
        if (n !== hover) { hover = n; cv.style.cursor = n ? 'pointer' : 'grab'; dirty = true; }
      }
    };
    const onUp = (e) => {
      cv.style.cursor = hover ? 'pointer' : 'grab';
      if (pan) { pan = null; return; }
      if (!linkDrag) return;
      const d = linkDrag; linkDrag = null; dirty = true;
      if (!d.moved) { selectNode(d.from.path, true); return; }
      const p = toWorld(e), target = hit(p.x, p.y);
      if (target && target !== d.from) linkNotes(d.from.path, target.path);
    };
    const onDbl = (e) => { const p = toWorld(e), n = hit(p.x, p.y); if (n) { hideMap(); openNote(n.path); } };
    const onWheel = (e) => {
      e.preventDefault();
      const p = toWorld(e), r = cv.getBoundingClientRect();
      const k = Math.max(0.05, Math.min(8, glCam.k * (e.deltaY > 0 ? 1 / 1.15 : 1.15)));
      glCam = { k, x: p.x - (e.clientX - r.left) / k, y: p.y - (e.clientY - r.top) / k };
      dirty = true;
    };
    cv.addEventListener('mousedown', onDown);
    cv.addEventListener('dblclick', onDbl);
    cv.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);

    app.ticker.add(() => {
      if (simOn) {
        let ke = 0;
        for (let i = 0; i < 2; i++) ke = stepSim(md);
        if (!((ke > 0.01 || md.alpha > 0.05) && md.ticks < 500)) { finalizeSim(md); simOn = false; }
        dirty = true;
      }
      if (dirty) { dirty = false; draw(); }
    });
    glRedraw = () => { dirty = true; };
    const onTheme = () => {
      try { app.renderer.background.color = darkOn() ? 0x14161b : 0xf5f7fb; } catch (e) { /* older Pixi */ }
      for (const t of nodeTxt.values()) t.style.fill = darkOn() ? 0xd5d9e0 : 0x2d3748;
      dirty = true;
    };
    window.addEventListener('orgo-theme', onTheme);
    glTeardown = () => {
      window.removeEventListener('orgo-theme', onTheme);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      glRedraw = null;
      app.destroy(true, { children: true });
    };
  }

  // Highlight a node on the map and in the file index, without redrawing the map (so a double
  // click can still open it).
  function selectNode(path) {
    selected = path;
    previewClosed = false;
    showPreview();
    const parts = path.split('/');
    for (let d = 1; d < parts.length; d++) collapsed.delete(parts.slice(0, d).join('/'));
    renderTree();
    if (glRedraw) glRedraw();
    for (const el of $('map').querySelectorAll('[data-path]')) {
      el.classList.toggle('hl', el.dataset.path === path);
    }
    for (const el of $('tree').querySelectorAll('.file')) {
      if (el.dataset.path === path) el.scrollIntoView({ block: 'nearest' });
    }
  }

  // ---- floating note preview (right-hand side of the map pane) ----
  let previewClosed = false, previewMin = false, previewPath = null, previewSeq = 0;

  async function showPreview() {
    const box = $('preview');
    if (!mapOn || !selected || previewClosed) { box.classList.add('hidden'); return; }
    const path = selected, seq = ++previewSeq;
    previewPath = path;
    box.classList.remove('hidden');
    box.classList.toggle('min', previewMin);
    $('pv-title').textContent = path;
    $('pv-body').innerHTML = '<p style="color:var(--mut)">Loading…</p>';
    try {
      const f = await api('api/file?path=' + encodeURIComponent(path));
      if (seq !== previewSeq) return;
      $('pv-body').innerHTML = /\.txt$/i.test(path) ? '<pre class="plain">' + esc(f.content) + '</pre>' : markdown(f.content);
      hydrateMaps($('pv-body'), path); hydrateRmaps($('pv-body'), path);
    } catch (e) {
      if (seq === previewSeq) $('pv-body').textContent = e.message;
    }
  }

  async function deleteNote() {
    const path = mapOn ? selected : current;
    if (!path) { msg(mapOn ? 'Select a node on the map first' : 'Open a note first'); return; }
    if (path === current && dirty && !confirm('This note has unsaved changes. Delete it anyway?')) return;
    if (!confirm('Delete ' + path + '? This cannot be undone.')) return;
    try {
      await api('api/file?path=' + encodeURIComponent(path), { method: 'DELETE' });
    } catch (e) { msg(e.message); return; }
    if (path === selected) { selected = null; $('preview').classList.add('hidden'); }
    if (path === current) {
      current = null; dirty = false; modTime = '';
      $('editor').value = ''; $('view').innerHTML = '';
      history.replaceState(null, '', location.pathname);
      if (!mapOn) $('path').textContent = 'Choose a note';
      $('view').classList.add('hidden'); $('editor').classList.add('hidden'); $('btn-save').classList.add('hidden');
    }
    msg('Deleted ' + path);
    await loadFiles();
  }

  // Move/rename the open note (or the selected node on the map). The server rewrites links to it
  // from other notes and the relative links inside it.
  async function moveNote() {
    const from = mapOn ? selected : current;
    if (!from) { msg(mapOn ? 'Select a node on the map first' : 'Open a note first'); return; }
    if (from === current && dirty && !confirm('This note has unsaved changes. Move it anyway (they will be lost)?')) return;
    let to = prompt('Move ' + from + ' to (a new path or file name, relative to the notes directory):', from);
    if (to === null) return;
    to = to.trim().replace(/^\/+/, '');
    if (!to || to === from || to.endsWith('/')) { if (to.endsWith('/')) msg('Add a file name after the folder'); return; }
    if (!/\.\w+$/.test(to.split('/').pop())) to += from.slice(from.lastIndexOf('.'));
    if (files.some((f) => f.path === to)) { msg('A note already exists at ' + to); return; }
    try {
      const r = await api('api/move?from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to), { method: 'POST' });
      const wasCurrent = from === current, wasSelected = from === selected;
      if (wasSelected) selected = r.to;
      for (let i = 0; i < navHist.length; i++) if (navHist[i] === from) navHist[i] = r.to;
      if (wasCurrent) dirty = false;
      await loadFiles();
      if (wasCurrent) {
        current = null;
        if (!mapOn) await openNote(r.to, true);
      } else if (current && !dirty && !mapOn && r.updated.includes(current)) {
        await openNote(current, true); // its links changed on disk: reload it
      }
      if (mapOn) showPreview();
      msg('Moved to ' + r.to + (r.updated.length ? ' (links updated in ' + r.updated.length + ' note' + (r.updated.length === 1 ? '' : 's') + ')' : ''));
    } catch (e) { msg(e.message); }
  }

  // Dragging from one node to another appends "Linked to"/"Linked from" lines to the two notes.
  async function linkNotes(from, to) {
    try {
      await api('api/link?from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to), { method: 'POST' });
    } catch (e) { msg(e.message); return; }
    msg('Linked ' + from + ' → ' + to);
    // keep the open note's copy in step with the lines just appended to it
    if (current === from || current === to) {
      try {
        const f = await api('api/file?path=' + encodeURIComponent(current));
        $('editor').value = f.content; modTime = f.modTime; dirty = false;
      } catch (e) { msg(e.message); }
    }
    await loadFiles();
  }

  // ---- wiring ----
  $('pv-min').onclick = () => {
    previewMin = !previewMin;
    $('preview').classList.toggle('min', previewMin);
    $('pv-min').textContent = previewMin ? '▢' : '–';
    $('pv-min').title = previewMin ? 'Restore' : 'Minimize';
  };
  $('pv-close').onclick = () => { previewClosed = true; $('preview').classList.add('hidden'); };
  $('pv-open').onclick = () => { if (previewPath) { const p = previewPath; hideMap(); openNote(p); } };
  $('pv-body').addEventListener('click', (e) => {
    const a = e.target.closest('a[data-note]');
    if (!a) return;
    e.preventDefault();
    const parts = [];
    const href = decodeURIComponent(a.dataset.note).split('#')[0];
    if (!href.startsWith('/')) parts.push(...(previewPath || '').split('/').slice(0, -1));
    for (const s of href.split('/')) { if (s === '..') parts.pop(); else if (s && s !== '.') parts.push(s); }
    const p = parts.join('/');
    if (files.some((f) => f.path === p)) selectNode(p); else msg('No such note: ' + a.dataset.note);
  });
  $('btn-delete').onclick = deleteNote;
  $('btn-move').onclick = moveNote;
  $('btn-back').onclick = () => navGo(-1);
  $('btn-fwd').onclick = () => navGo(1);
  document.addEventListener('keydown', (e) => {
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); navGo(e.key === 'ArrowLeft' ? -1 : 1); }
  });
  $('btn-map').onclick = () => { mapOn ? (hideMap(), current !== null ? setMode(mode) : null) : showMap(); };
  $('map-pull').onchange = () => { if (mapOn && mapData) { layoutMap(); renderMap(false); } };
  for (const id of ['map-areas', 'map-links', 'map-labels']) $(id).onchange = () => { if (mapOn && mapData) renderMap(false); };
  $('view').addEventListener('click', (e) => {
    const a = e.target.closest('a[data-note]');
    if (!a) return;
    e.preventDefault();
    const p = resolveRel(decodeURIComponent(a.dataset.note));
    if (p && files.some((f) => f.path === p)) openNote(p); else msg('No such note: ' + a.dataset.note);
  });
  $('btn-view').onclick = () => { if (current !== null) setMode('view'); };
  $('btn-edit').onclick = () => { if (current !== null) setMode('edit'); };
  $('btn-save').onclick = save;
  $('btn-new').onclick = newNote;
  $('btn-activity').onclick = () => { tlOn ? (hideTimeline(), current !== null ? setMode(mode) : null) : showOverTime(); };
  $('new-name').onkeydown = (e) => { if (e.key === 'Enter') newNote(); };
  $('filter').oninput = renderTree;
  $('editor').addEventListener('input', () => { dirty = true; });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's' && mode === 'edit') { e.preventDefault(); save(); }
  });
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  (async function init() {
    try { $('root').textContent = (await api('api/info')).root; await loadFiles(); } catch (e) { msg(e.message); }
    if (location.hash.length > 1) openNote(decodeURIComponent(location.hash.slice(1)));
  })();
})();
