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
    hideMap();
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

  // ---- node map ----
  // Each file is a node. Folders are nested areas; the folder layout places nodes, and links
  // between notes (dotted lines) then pull linked nodes toward each other within their areas.
  let mapOn = false, mapData = null, view = null, mapSeq = 0;
  const SVGNS = 'http://www.w3.org/2000/svg';

  function hideMap() { mapOn = false; $('map').classList.add('hidden'); $('btn-map').classList.remove('on'); }

  async function showMap() {
    if (!confirmLeave()) return;
    msg('');
    $('view').classList.add('hidden'); $('editor').classList.add('hidden'); $('btn-save').classList.add('hidden');
    $('activity').classList.add('hidden');
    $('btn-view').classList.remove('on'); $('btn-edit').classList.remove('on');
    $('path').textContent = 'Node map';
    $('map').classList.remove('hidden'); $('btn-map').classList.add('on');
    mapOn = true;
    await drawMap();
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

    // Relaxation: links attract, nodes sharing a cell repel, everyone stays inside its folder cell.
    const pull = +$('map-pull').value / 100 * 0.08;
    const cells = new Map();
    nodes.forEach((x) => { if (!cells.has(x.cell)) cells.set(x.cell, []); cells.get(x.cell).push(x); });
    for (let it = 0; it < 150; it++) {
      const cool = 1 - it / 150;
      for (const e of edges) {
        const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y;
        e.a.x += dx * pull * cool; e.a.y += dy * pull * cool;
        e.b.x -= dx * pull * cool; e.b.y -= dy * pull * cool;
      }
      for (const group of cells.values()) {
        if (group.length > 300) continue; // keep huge folders cheap
        for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
          const a = group[i], b = group[j];
          let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
          const min = a.r + b.r + 14;
          if (d >= min) continue;
          if (d < 0.01) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d = Math.hypot(dx, dy); }
          const push = (min - d) / 2 / d;
          a.x -= dx * push; a.y -= dy * push; b.x += dx * push; b.y += dy * push;
        }
      }
      for (const x of nodes) {
        const c = x.cell, m = x.r + 2;
        x.x = Math.min(Math.max(x.x, c.x + m), c.x + c.w - m);
        x.y = Math.min(Math.max(x.y, c.y + m), c.y + c.h - m);
      }
    }
    mapData.W = W; mapData.H = H; mapData.areas = areas; mapData.nodes = nodes; mapData.edges = edges;
  }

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

  function renderMap(reset) {
    const host = $('map');
    host.textContent = '';
    if (!mapData || !mapData.nodes.length) { host.innerHTML = '<p style="padding:20px;color:var(--mut)">No notes to map yet.</p>'; return; }
    if (reset || !view) view = { x: -20, y: -20, w: mapData.W + 40, h: mapData.H + 40 };
    const svg = svgEl('svg', { preserveAspectRatio: 'xMidYMid meet' });
    applyView(svg);
    if ($('map-areas').checked) {
      for (const a of mapData.areas) {
        const r = a.rect;
        svg.appendChild(svgEl('rect', { x: r.x, y: r.y, width: r.w, height: r.h, rx: 8, fill: 'hsla(' + hue(a.path.split('/')[0]) + ',50%,50%,0.07)', stroke: 'hsla(' + hue(a.path.split('/')[0]) + ',40%,40%,0.5)' }));
        const t = svgEl('text', { x: r.x + 8, y: r.y + 14, class: 'al' }, a.name + '/');
        svg.appendChild(t);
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
      if (showLabels) {
        const t = svgEl('text', { x: x.x, y: x.y + x.r + 10, 'text-anchor': 'middle', class: 'nl' + (x.path === selected ? ' hl' : '') }, x.name.replace(/\.\w+$/, ''));
        t.__node = x; t.dataset.path = x.path;
        t.addEventListener('mousedown', (e) => startLink(x, e));
        svg.appendChild(t);
      }
    }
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

  // Highlight a node on the map and in the file index, without redrawing the map (so a double
  // click can still open it).
  function selectNode(path) {
    selected = path;
    const parts = path.split('/');
    for (let d = 1; d < parts.length; d++) collapsed.delete(parts.slice(0, d).join('/'));
    renderTree();
    for (const el of $('map').querySelectorAll('[data-path]')) {
      el.classList.toggle('hl', el.dataset.path === path);
    }
    for (const el of $('tree').querySelectorAll('.file')) {
      if (el.dataset.path === path) el.scrollIntoView({ block: 'nearest' });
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
    if (path === selected) selected = null;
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
  $('btn-delete').onclick = deleteNote;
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
