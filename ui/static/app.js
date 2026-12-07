// orgonization viewer. Relative URLs only, so it works at any base path.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let files = [], current = null, modTime = '', dirty = false, mode = 'view';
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
        const buf = []; i++;
        while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
        i++;
        out.push('<pre><code>' + esc(buf.join('\n')) + '</code></pre>');
      } else if ((m = /^(#{1,6})\s+(.*)$/.exec(l))) {
        out.push('<h' + m[1].length + '>' + inline(m[2]) + '</h' + m[1].length + '>'); i++;
      } else if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(l)) {
        out.push('<hr>'); i++;
      } else if (/^>/.test(l)) {
        const buf = [];
        while (i < lines.length && /^>/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
        out.push('<blockquote>' + markdown(buf.join('\n')) + '</blockquote>');
      } else if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
        const ordered = /^\s*\d/.test(l), buf = [];
        while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
          let t = lines[i++].replace(/^\s*([-*+]|\d+[.)])\s+/, '');
          t = t.replace(/^\[( |x|X)\]\s+/, (_, c) => '<input type="checkbox" disabled' + (c === ' ' ? '' : ' checked') + '> ');
          // inline() escapes, so keep the checkbox out of it
          const cb = /^<input[^>]*> /.exec(t);
          buf.push('<li>' + (cb ? cb[0] + inline(t.slice(cb[0].length)) : inline(t)) + '</li>');
        }
        out.push((ordered ? '<ol>' : '<ul>') + buf.join('') + (ordered ? '</ol>' : '</ul>'));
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
    renderTree();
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
      el.className = 'file' + (file.path === current ? ' sel' : '');
      el.style.paddingLeft = (8 + (parts.length - 1) * 12) + 'px';
      el.textContent = parts[parts.length - 1];
      el.title = file.path;
      el.onclick = () => openNote(file.path);
      tree.appendChild(el);
    }
  }

  function confirmLeave() { return !dirty || confirm('Discard unsaved changes?'); }

  async function openNote(path) {
    if (!confirmLeave()) return;
    msg('');
    try {
      const f = await api('api/file?path=' + encodeURIComponent(path));
      current = path; modTime = f.modTime; dirty = false;
      $('editor').value = f.content;
      $('path').textContent = path;
      location.hash = encodeURIComponent(path);
      setMode(mode === 'edit' ? 'edit' : 'view');
      renderTree();
    } catch (e) { msg(e.message); }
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
    $('activity').classList.add('hidden');
    const has = current !== null;
    $('view').classList.toggle('hidden', m !== 'view' || !has);
    $('editor').classList.toggle('hidden', m !== 'edit' || !has);
    $('btn-save').classList.toggle('hidden', m !== 'edit' || !has);
    $('btn-view').classList.toggle('on', m === 'view');
    $('btn-edit').classList.toggle('on', m === 'edit');
    if (m === 'view' && has) {
      const text = $('editor').value;
      if (/\.txt$/i.test(current)) $('view').innerHTML = '<pre class="plain">' + esc(text) + '</pre>';
      else $('view').innerHTML = markdown(text);
    }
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

  async function newNote() {
    if (!confirmLeave()) return;
    const p = prompt('Path of the new note, relative to the notes directory (e.g. ideas/foo.md):');
    if (!p) return;
    const path = p.replace(/^\/+/, '');
    if (!/\.(md|markdown|txt)$/i.test(path)) { msg('Use a .md, .markdown or .txt name'); return; }
    try {
      await api('api/file?path=' + encodeURIComponent(path), { method: 'PUT', body: '# ' + path.split('/').pop().replace(/\.\w+$/, '') + '\n\n' });
      await loadFiles();
      mode = 'edit';
      await openNote(path);
    } catch (e) { msg(e.message); }
  }

  // ---- activity over time ----
  async function showActivity() {
    if (!confirmLeave()) return;
    let data;
    try { data = await api('api/activity'); } catch (e) { msg(e.message); return; }
    $('view').classList.add('hidden'); $('editor').classList.add('hidden'); $('btn-save').classList.add('hidden');
    $('btn-view').classList.remove('on'); $('btn-edit').classList.remove('on');
    $('path').textContent = 'Activity over time';
    const el = $('activity');
    el.classList.remove('hidden');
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

  // ---- wiring ----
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
  $('btn-activity').onclick = showActivity;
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
