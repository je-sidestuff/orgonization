// orgonization mind maps: the orgo-mmap YAML schema, a small physics layout, a static image
// renderer (for the markdown view) and a PixiJS viewer/editor dialog.
//
// Schema (all keys optional except a root's text):
//
//   title: Optional heading
//   root:
//     text: Central idea
//     children:
//       - text: A branch
//         id: branch        # only needed to be the target of a dotted line
//         description: Longer text about the node   # optional; omitted when empty
//         link: https://example.com                 # optional single URL; omitted when empty
//         links: [other]    # dotted lines to non-children: ids (or exact texts) of other nodes
//         children:
//           - A leaf        # a bare string is a node with just text
//       - text: Other
//         id: other
//
// Exposes window.OrgoMMap = { parse, serialize, renderImage, openEditor }.
(function () {
  'use strict';

  // ---------------------------------------------------------------- YAML subset
  // Block maps, block lists, quoted/plain scalars, flow lists of scalars, # comments. That is all
  // the schema needs.
  function stripComment(s) {
    let q = null;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) { if (c === '\\' && q === '"') i++; else if (c === q) q = null; }
      else if (c === '"' || c === "'") q = c;
      else if (c === '#' && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i);
    }
    return s;
  }

  function scalar(s) {
    s = s.trim();
    if (s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"') {
      try { return JSON.parse(s); } catch (e) { return s.slice(1, -1); }
    }
    if (s.length >= 2 && s[0] === "'" && s[s.length - 1] === "'") return s.slice(1, -1).replace(/''/g, "'");
    return s;
  }

  function flowList(s) {
    const inner = s.trim().slice(1, -1);
    const out = [];
    let cur = '', q = null;
    for (let i = 0; i < inner.length; i++) {
      const c = inner[i];
      if (q) { cur += c; if (c === '\\' && q === '"') cur += inner[++i] || ''; else if (c === q) q = null; }
      else if (c === '"' || c === "'") { q = c; cur += c; }
      else if (c === ',') { out.push(cur); cur = ''; }
      else cur += c;
    }
    if (cur.trim() !== '') out.push(cur);
    return out.map(scalar);
  }

  function value(s) {
    s = s.trim();
    if (s[0] === '[' && s[s.length - 1] === ']') return flowList(s);
    return scalar(s);
  }

  function splitKey(t) { // "key: rest" -> [key, rest] or null
    const m = /^((?:"(?:[^"\\]|\\.)*"|'[^']*'|[^:"'\s][^:]*?))\s*:(?:\s+(.*))?$/.exec(t);
    return m ? [scalar(m[1]), m[2] === undefined ? '' : m[2]] : null;
  }

  function parseYAML(src) {
    const lines = [];
    src.replace(/\r\n?/g, '\n').split('\n').forEach((raw) => {
      if (/^\t/.test(raw)) throw new Error('tabs are not allowed for indentation');
      const t = stripComment(raw).replace(/\s+$/, '');
      if (t.trim() === '') return;
      lines.push({ indent: t.length - t.trimStart().length, text: t.trim() });
    });
    let pos = 0;
    function block(indent) {
      const first = lines[pos];
      if (!first || first.indent < indent) return null;
      return /^-(\s|$)/.test(first.text) ? list(first.indent) : map(first.indent);
    }
    function list(indent) {
      const out = [];
      while (pos < lines.length && lines[pos].indent === indent && /^-(\s|$)/.test(lines[pos].text)) {
        const l = lines[pos];
        const rest = l.text.replace(/^-\s*/, '');
        if (rest === '') { pos++; out.push(block(indent + 1)); continue; }
        if (splitKey(rest) && rest[0] !== '[' && rest[0] !== '"' && rest[0] !== "'") {
          // "- key: v" starts a map whose later keys sit at indent + 2
          l.indent = indent + (l.text.length - rest.length);
          l.text = rest;
          out.push(map(l.indent));
        } else { pos++; out.push(value(rest)); }
      }
      return out;
    }
    function map(indent) {
      const out = {};
      while (pos < lines.length && lines[pos].indent === indent && !/^-(\s|$)/.test(lines[pos].text)) {
        const kv = splitKey(lines[pos].text);
        if (!kv) throw new Error('cannot read "' + lines[pos].text + '"');
        pos++;
        if (kv[1] !== '') out[kv[0]] = value(kv[1]);
        else {
          const nxt = lines[pos];
          // a list may sit at the same indent as its key
          if (nxt && (nxt.indent > indent || (nxt.indent === indent && /^-(\s|$)/.test(nxt.text)))) out[kv[0]] = block(nxt.indent);
          else out[kv[0]] = '';
        }
      }
      if (pos < lines.length && lines[pos].indent > indent) throw new Error('unexpected indentation at "' + lines[pos].text + '"');
      return out;
    }
    if (!lines.length) return {};
    const doc = block(lines[0].indent);
    if (pos < lines.length) throw new Error('unexpected "' + lines[pos].text + '"');
    return doc;
  }

  function q(s) { // emit a scalar, quoting only when needed
    s = String(s);
    return s !== '' && !/[\n\r]/.test(s) && !/^[\s\-?:,\[\]{}#&*!|>'"%@`]|[:#]\s|:$|\s$|[,\[\]]/.test(s) && !/^(true|false|null|~)$/i.test(s) ? s : JSON.stringify(s);
  }

  // ---------------------------------------------------------------- model
  // node: { text, id, links: [ref...], children: [node...] } plus layout fields x,y,vx,vy,w,h.
  function toNode(v, where) {
    if (v === null || v === undefined) return { text: '', id: '', links: [], children: [] };
    if (typeof v !== 'object' || Array.isArray(v)) return { text: String(v), id: '', links: [], children: [] };
    const links = v.links === undefined || v.links === '' ? [] : Array.isArray(v.links) ? v.links.map(String) : [String(v.links)];
    let kids = v.children === undefined || v.children === '' ? [] : v.children;
    if (!Array.isArray(kids)) throw new Error('"children" of "' + (v.text || where) + '" must be a list');
    return {
      text: v.text === undefined ? '' : String(v.text),
      id: v.id === undefined ? '' : String(v.id),
      desc: v.description === undefined || v.description === null ? '' : String(v.description),
      url: v.link === undefined || v.link === null ? '' : String(v.link),
      links: links,
      children: kids.map((k, i) => toNode(k, where + '.' + i)),
    };
  }

  function parse(src) {
    const doc = parseYAML(src);
    if (Array.isArray(doc) || typeof doc !== 'object') throw new Error('a mind map is a YAML map with a "root"');
    const rootSrc = doc.root !== undefined ? doc.root : (doc.text !== undefined ? doc : null);
    if (rootSrc === null) throw new Error('missing "root"');
    const m = { title: doc.title === undefined ? '' : String(doc.title), root: toNode(rootSrc, 'root') };
    if (!m.root.text) m.root.text = m.title || 'Mind map';
    return m;
  }

  function serialize(m) {
    const out = [];
    if (m.title) out.push('title: ' + q(m.title));
    out.push('root:');
    function emit(n, ind, lead) {
      const pad = ' '.repeat(ind);
      if (!n.id && !n.desc && !n.url && !n.links.length && !n.children.length && lead === '- ') { out.push(pad + '- ' + q(n.text)); return; }
      const keys = ['text: ' + q(n.text)];
      if (n.id) keys.push('id: ' + q(n.id));
      if (n.desc) keys.push('description: ' + q(n.desc));
      if (n.url) keys.push('link: ' + q(n.url));
      if (n.links.length) keys.push('links: [' + n.links.map(q).join(', ') + ']');
      keys.forEach((k, i) => out.push(pad + (i === 0 ? lead : ' '.repeat(lead.length)) + k));
      if (n.children.length) {
        out.push(pad + ' '.repeat(lead.length) + 'children:');
        n.children.forEach((c) => emit(c, ind + lead.length + 2, '- '));
      }
    }
    emit(m.root, 2, '');
    return out.join('\n') + '\n';
  }

  function flatten(m) {
    const nodes = [], edges = [];
    (function walk(n, parent, depth, branch) {
      n.depth = depth; n.parent = parent; n.branch = branch;
      nodes.push(n);
      if (parent) edges.push([parent, n]);
      n.children.forEach((c, i) => walk(c, n, depth + 1, depth === 0 ? i : branch));
    })(m.root, null, 0, -1);
    const byRef = new Map();
    nodes.forEach((n) => { if (n.id) byRef.set(n.id, n); });
    nodes.forEach((n) => { if (!byRef.has(n.text)) byRef.set(n.text, n); });
    const dotted = [], seen = new Set();
    nodes.forEach((n) => n.links.forEach((r) => {
      const t = byRef.get(r);
      if (!t || t === n || t.parent === n || n.parent === t) return; // dotted lines join non-children only
      const k = nodes.indexOf(n) < nodes.indexOf(t) ? nodes.indexOf(n) + '-' + nodes.indexOf(t) : nodes.indexOf(t) + '-' + nodes.indexOf(n);
      if (seen.has(k)) return;
      seen.add(k); dotted.push([n, t]);
    }));
    return { nodes, edges, dotted, byRef };
  }

  // ---------------------------------------------------------------- layout + physics
  const measureCtx = document.createElement('canvas').getContext('2d');
  function size(n) {
    const fs = n.depth === 0 ? 16 : 13;
    measureCtx.font = (n.depth === 0 ? '600 ' : '') + fs + 'px system-ui, sans-serif';
    n.fs = fs;
    n.w = Math.min(220, Math.max(46, measureCtx.measureText(n.text || ' ').width + 22));
    n.h = fs + 14;
  }

  function leaves(n) { return n.children.length ? n.children.reduce((s, c) => s + leaves(c), 0) : 1; }

  // keep: optional Map of key (id or text) -> an old node whose position to inherit.
  // preserve: keep the positions nodes already have (same objects, after an edit); only nodes
  // without one (new ones) get a radial position.
  function initLayout(m, keep, preserve) {
    // radial tree: a subtree gets an angular wedge sized by its leaf count
    function place(n, a0, a1, depth) {
      const a = (a0 + a1) / 2, r = depth * 120;
      if (!(preserve && isFinite(n.x) && isFinite(n.y))) { n.x = Math.cos(a) * r; n.y = Math.sin(a) * r; }
      n.vx = n.vy = 0;
      const total = leaves(n);
      let at = a0;
      n.children.forEach((c) => { const span = (a1 - a0) * leaves(c) / total; place(c, at, at + span, depth + 1); at += span; });
    }
    place(m.root, -Math.PI / 2, Math.PI * 1.5, 0);
    const g = flatten(m);
    g.nodes.forEach(size);
    if (keep) g.nodes.forEach((n) => { const k = keep.get(n.id || n.text); if (k) { n.x = k.x; n.y = k.y; } });
    return g;
  }

  // One damped physics step. alpha cools towards 0 so the layout settles quickly.
  function step(g, alpha) {
    const ns = g.nodes;
    for (let i = 0; i < ns.length; i++) {
      for (let j = i + 1; j < ns.length; j++) {
        const a = ns[i], b = ns[j];
        let dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
        const reach = (a.w + b.w) / 2 + 36;
        if (d < reach) {
          const f = (reach - d) * 0.09 * alpha;
          dx /= d; dy /= d;
          if (!a.pin) { a.vx -= dx * f; a.vy -= dy * f; }
          if (!b.pin) { b.vx += dx * f; b.vy += dy * f; }
        }
      }
    }
    function spring(a, b, len, k) {
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const f = (d - len) * k * alpha, fx = dx / d * f, fy = dy / d * f;
      if (!a.pin) { a.vx += fx; a.vy += fy; }
      if (!b.pin) { b.vx -= fx; b.vy -= fy; }
    }
    g.edges.forEach(([a, b]) => spring(a, b, (a.w + b.w) / 2 + 50, 0.12));
    g.dotted.forEach(([a, b]) => spring(a, b, (a.w + b.w) / 2 + 150, 0.025));
    ns.forEach((n) => {
      if (n.pin) { n.vx = n.vy = 0; return; }
      n.vx -= n.x * 0.002 * alpha; n.vy -= n.y * 0.002 * alpha;
      n.vx *= 0.55; n.vy *= 0.55;
      const sp = Math.hypot(n.vx, n.vy);
      if (sp > 18) { n.vx *= 18 / sp; n.vy *= 18 / sp; }
      n.x += n.vx; n.y += n.vy;
    });
  }

  function settle(g, ticks) {
    let alpha = 1;
    for (let i = 0; i < ticks; i++) { step(g, alpha); alpha = Math.max(0.05, alpha * 0.985); }
  }

  const PALETTE = ['#2b6cb0', '#2f855a', '#c05621', '#6b46c1', '#b83280', '#0987a0', '#975a16', '#c53030'];
  const darkNow = () => document.body.classList.contains('dark');
  function color(n) { return n.depth === 0 ? (darkNow() ? '#5a6678' : '#2d3748') : PALETTE[n.branch % PALETTE.length]; }

  function bounds(g, pad) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    g.nodes.forEach((n) => {
      x0 = Math.min(x0, n.x - n.w / 2); x1 = Math.max(x1, n.x + n.w / 2);
      y0 = Math.min(y0, n.y - n.h / 2); y1 = Math.max(y1, n.y + n.h / 2);
    });
    return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
  }

  // ---------------------------------------------------------------- static image
  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }

  // Lay the map out (settled, not live) and draw it to an image. Returns { url, width, height }.
  function renderImage(src, opts) {
    opts = opts || {};
    const m = parse(src);
    const g = initLayout(m);
    settle(g, 260);
    const b = bounds(g, 18), maxW = opts.maxWidth || 760;
    let sc = Math.min(1, maxW / (b.x1 - b.x0));
    const W = Math.ceil((b.x1 - b.x0) * sc), H = Math.ceil((b.y1 - b.y0) * sc);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cv = document.createElement('canvas');
    cv.width = W * dpr; cv.height = H * dpr;
    const ctx = cv.getContext('2d');
    ctx.scale(dpr * sc, dpr * sc);
    ctx.translate(-b.x0, -b.y0);
    ctx.fillStyle = darkNow() ? '#1b1e25' : '#fff'; ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
    ctx.lineCap = 'round';
    g.edges.forEach(([a, c]) => {
      ctx.strokeStyle = color(c); ctx.globalAlpha = 0.55; ctx.lineWidth = 2.5; ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); ctx.stroke();
    });
    ctx.globalAlpha = 0.9; ctx.strokeStyle = '#c05621'; ctx.lineWidth = 1.6; ctx.setLineDash([2, 5]);
    g.dotted.forEach(([a, c]) => { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); ctx.stroke(); });
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    g.nodes.forEach((n) => {
      ctx.fillStyle = color(n); rrect(ctx, n.x - n.w / 2, n.y - n.h / 2, n.w, n.h, n.h / 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = (n.depth === 0 ? '600 ' : '') + n.fs + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(clip(n.text, n.w - 14), n.x, n.y + 1);
    });
    if (m.title) { ctx.fillStyle = darkNow() ? '#9aa0ab' : '#718096'; ctx.font = '11px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText(m.title, b.x0 + 6, b.y0 + 4); }
    return { url: cv.toDataURL('image/png'), width: W, height: H };
  }

  function clip(text, w) {
    if (measureCtx.measureText(text).width <= w) return text;
    let t = text;
    while (t.length > 1 && measureCtx.measureText(t + '…').width > w) t = t.slice(0, -1);
    return t + '…';
  }

  // ---------------------------------------------------------------- editor dialog (PixiJS)
  function openEditor(o) {
    const ov = document.createElement('div');
    ov.className = 'mm-overlay';
    ov.innerHTML =
      '<div class="mm-dlg full">' +
      '<div class="mm-head"><b>Mind map</b><span class="mm-st"></span><span class="mm-sp"></span>' +
      '<button data-a="undo" disabled>Undo</button><button data-a="add">Add child</button><button data-a="ren">Rename</button><button data-a="del">Delete node</button>' +
      '<button data-a="save" class="on">Save</button><button data-a="full" title="Toggle full screen">Minimize</button><button data-a="cancel">Cancel</button></div>' +
      '<div class="mm-body"><div class="mm-cv"></div><div class="mm-det hidden">' +
      '<label>Title<input class="md-t" spellcheck="false"></label>' +
      '<label>Description<textarea class="md-d" rows="7" spellcheck="false"></textarea></label>' +
      '<label>Link<input class="md-l" spellcheck="false" placeholder="https://…"></label>' +
      '<div class="md-note">Click empty space to see the YAML.</div></div>' +
      '<textarea class="mm-yaml" spellcheck="false"></textarea></div>' +
      '<div class="mm-hint">Click a node to select it, then use its handles: + adds an unnamed child, − deletes a leaf, ● drag onto a node for a dotted line, ^ drag onto a node to re-parent, the paperclip opens the link of the node · the right pane edits the title, description and link of the selected node · double-click a node to rename it in place · click a dotted line to select it, then − (or Delete) removes it · drag to move · Shift-drag also toggles a dotted line · Ctrl+Z undoes · drag the background to pan, wheel to zoom</div>' +
      '</div>';
    document.body.appendChild(ov);
    const cvBox = ov.querySelector('.mm-cv'), ta = ov.querySelector('.mm-yaml'), st = ov.querySelector('.mm-st');
    let model, g, selected = null, selLink = null, alpha = 1, raf = 0, dirtyText = false, closed = false;
    const HISTORY = 16;
    let cur = '', hist = [];
    const undoBtn = ov.querySelector('[data-a="undo"]');
    function undoUI() { undoBtn.disabled = !hist.length; undoBtn.textContent = hist.length ? 'Undo (' + hist.length + ')' : 'Undo'; }
    function snap() { hist.push(cur); if (hist.length > HISTORY) hist.shift(); undoUI(); } // call before a change
    const view = { x: 0, y: 0, k: 1 };

    function status(t, bad) { st.textContent = t || ''; st.style.color = bad ? '#b03030' : '#777'; }

    function load(src, keep) {
      model = parse(src);
      g = initLayout(model, keep);
      if (!keep) settle(g, 260);
      selected = null; alpha = 0.6;
    }
    function sync() { ta.value = serialize(model); cur = ta.value; dirtyText = true; }
    // After an edit the model's nodes are the same objects, so they keep their positions.
    function reflow() { g = initLayout(model, null, true); alpha = 0.7; kick(); }

    try { load(o.src); } catch (e) { model = { title: '', root: { text: 'Mind map', id: '', links: [], children: [] } }; g = initLayout(model); status(e.message, true); }
    ta.value = o.src.replace(/\s+$/, '') + '\n';
    cur = ta.value;

    // ---- renderer: PixiJS when available, else a 2D canvas fallback
    const hasPixi = typeof PIXI !== 'undefined';
    let app, world, gfx, labels = new Map(), cv2;
    let draw;
    const cssW = () => cvBox.clientWidth || 600, cssH = () => cvBox.clientHeight || 400;
    function fit() {
      const b = bounds(g, 30), w = cssW(), h = cssH();
      view.k = Math.min(1.2, w / (b.x1 - b.x0), h / (b.y1 - b.y0));
      view.x = w / 2 - (b.x0 + b.x1) / 2 * view.k; view.y = h / 2 - (b.y0 + b.y1) / 2 * view.k;
    }
    function toWorld(px, py) { return { x: (px - view.x) / view.k, y: (py - view.y) / view.k }; }

    if (hasPixi) {
      app = new PIXI.Application({ resizeTo: cvBox, backgroundColor: 0xffffff, antialias: true, resolution: window.devicePixelRatio || 1, autoDensity: true });
      cvBox.appendChild(app.view);
      world = new PIXI.Container(); app.stage.addChild(world);
      gfx = new PIXI.Graphics(); world.addChild(gfx);
      const hex = (s) => parseInt(s.slice(1), 16);
      draw = function (drag) {
        world.position.set(view.x, view.y); world.scale.set(view.k);
        try { app.renderer.background.color = isDark() ? 0x1b1e25 : 0xffffff; } catch (e) { /* older Pixi */ }
        gfx.clear();
        g.edges.forEach(([a, c]) => { gfx.lineStyle(2.5, hex(color(c)), 0.55); gfx.moveTo(a.x, a.y); gfx.lineTo(c.x, c.y); });
        gfx.lineStyle(0);
        g.dotted.forEach(([a, c]) => dashed(gfx, a, c, 0xc05621, 1.6, 2, 5));
        if (validLink()) { gfx.lineStyle(7 / view.k + 2, 0xc05621, 0.3); gfx.moveTo(selLink[0].x, selLink[0].y); gfx.lineTo(selLink[1].x, selLink[1].y); gfx.lineStyle(0); }
        if (drag) dashed(gfx, drag.from, drag.to, drag.up ? 0x2b6cb0 : 0xc05621, drag.up ? 3 : 2.2, drag.up ? 12 : 5, drag.up ? 0 : 4);
        const live = new Set();
        g.nodes.forEach((n) => {
          live.add(n);
          if (selected === n) { gfx.lineStyle(3, isDark() ? 0xffffff : 0x000000, 0.9); } else gfx.lineStyle(0);
          gfx.beginFill(hex(color(n))); gfx.drawRoundedRect(n.x - n.w / 2, n.y - n.h / 2, n.w, n.h, n.h / 2); gfx.endFill();
          let t = labels.get(n);
          if (!t) { t = new PIXI.Text('', { fontFamily: 'system-ui, sans-serif', fill: 0xffffff }); t.anchor.set(0.5); world.addChild(t); labels.set(n, t); }
          const want = clip(n.text, n.w - 14);
          if (t.text !== want) t.text = want;
          t.style.fontSize = n.fs; t.style.fontWeight = n.depth === 0 ? '600' : '400';
          t.position.set(n.x, n.y + 1);
        });
        for (const [n, t] of labels) if (!live.has(n)) { world.removeChild(t); t.destroy(); labels.delete(n); }
        drawHandles(pixiPen);
      };
    } else {
      cv2 = document.createElement('canvas'); cvBox.appendChild(cv2);
      draw = function (drag) {
        const dpr = window.devicePixelRatio || 1, w = cssW(), h = cssH();
        if (cv2.width !== w * dpr || cv2.height !== h * dpr) { cv2.width = w * dpr; cv2.height = h * dpr; cv2.style.width = w + 'px'; cv2.style.height = h + 'px'; }
        const ctx = cv2.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = isDark() ? '#1b1e25' : '#fff'; ctx.fillRect(0, 0, w, h);
        ctx.translate(view.x, view.y); ctx.scale(view.k, view.k);
        g.edges.forEach(([a, c]) => { ctx.strokeStyle = color(c); ctx.globalAlpha = 0.55; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); ctx.stroke(); });
        ctx.globalAlpha = 1; ctx.strokeStyle = '#c05621'; ctx.lineWidth = 1.6; ctx.setLineDash([2, 5]);
        g.dotted.forEach(([a, c]) => { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); ctx.stroke(); });
        if (drag) { ctx.beginPath(); ctx.moveTo(drag.from.x, drag.from.y); ctx.lineTo(drag.to.x, drag.to.y); ctx.stroke(); }
        ctx.setLineDash([]);
        if (validLink()) { ctx.globalAlpha = 0.3; ctx.lineWidth = 7 / view.k + 2; ctx.beginPath(); ctx.moveTo(selLink[0].x, selLink[0].y); ctx.lineTo(selLink[1].x, selLink[1].y); ctx.stroke(); ctx.globalAlpha = 1; }
        g.nodes.forEach((n) => {
          ctx.fillStyle = color(n); rrect(ctx, n.x - n.w / 2, n.y - n.h / 2, n.w, n.h, n.h / 2); ctx.fill();
          if (selected === n) { ctx.strokeStyle = isDark() ? '#fff' : '#000'; ctx.lineWidth = 3; ctx.stroke(); }
          ctx.fillStyle = '#fff'; ctx.font = n.fs + 'px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(clip(n.text, n.w - 14), n.x, n.y + 1);
        });
        drawHandles(canvasPen(ctx));
      };
    }
    // ---- node handles: + (add child), - (delete leaf), dot (dotted line), ^ (re-parent)
    const HR = 10, HGAP = 26; // screen pixels
    function handles(n) {
      if (!n) return [];
      const kinds = ['add'];
      if (n.parent && !n.children.length) kinds.push('del');
      kinds.push('link');
      if (n.parent) kinds.push('up');
      if (safeUrl(n.url)) kinds.push('clip');
      const k = view.k, y = n.y + n.h / 2 + 18 / k;
      return kinds.map((kind, i) => ({ kind: kind, x: n.x + (i - (kinds.length - 1) / 2) * HGAP / k, y: y, r: HR / k }));
    }
    function safeUrl(s) { // http(s)/mailto only; a bare "example.com" gets https://
      s = (s || '').trim();
      if (!s) return null;
      if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return /^(https?:|mailto:)/i.test(s) ? s : null;
      return 'https://' + s.replace(/^\/+/, '');
    }
    function hitHandle(wx, wy) {
      for (const h of handles(selected)) if (Math.hypot(wx - h.x, wy - h.y) <= h.r + 2 / view.k) return h;
      return null;
    }
    function glyph(c, h, line) {
      const r = h.r, u = r / 10;
      c.circle(h.x, h.y, r);
      if (h.kind === 'add') { c.line(h.x - 5 * u, h.y, h.x + 5 * u, h.y, line, 2 * u); c.line(h.x, h.y - 5 * u, h.x, h.y + 5 * u, line, 2 * u); }
      else if (h.kind === 'del') c.line(h.x - 5 * u, h.y, h.x + 5 * u, h.y, line, 2 * u);
      else if (h.kind === 'link') c.dot(h.x, h.y, 2.8 * u, line);
      else if (h.kind === 'clip') { // paperclip
        const P = [[-2.5, 2], [-2.5, -2.5], [-0.5, -4.5], [1.5, -2.5], [1.5, 3], [-0.5, 4.8], [-2.5, 3.2]];
        for (let i = 0; i + 1 < P.length; i++) c.line(h.x + P[i][0] * u, h.y + P[i][1] * u, h.x + P[i + 1][0] * u, h.y + P[i + 1][1] * u, line, 1.5 * u);
        c.line(h.x - 0.5 * u, h.y - 1.5 * u, h.x - 0.5 * u, h.y + 2 * u, line, 1.5 * u);
      }
      else { c.line(h.x - 5 * u, h.y + 3 * u, h.x, h.y - 3 * u, line, 2 * u); c.line(h.x, h.y - 3 * u, h.x + 5 * u, h.y + 3 * u, line, 2 * u); }
    }
    function drawHandles(c) {
      handles(selected).forEach((h) => glyph(c, h, h.kind === 'del' ? (isDark() ? '#f06a6a' : '#b03030') : (isDark() ? '#e2e4e9' : '#2d3748')));
      const lh = linkHandle(); if (lh) glyph(c, lh, isDark() ? '#f06a6a' : '#b03030');
    }
    // ---- selectable dotted lines: click one to select it; its "-" handle (or Delete) removes it
    function validLink() {
      if (selLink && !(g.nodes.includes(selLink[0]) && g.nodes.includes(selLink[1]) && g.dotted.some(([a, b]) => (a === selLink[0] && b === selLink[1]) || (a === selLink[1] && b === selLink[0])))) selLink = null;
      return selLink;
    }
    function linkHandle() {
      if (!validLink()) return null;
      const [a, b] = selLink;
      return { kind: 'del', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, r: HR / view.k };
    }
    function pickLink(wx, wy) {
      const tol = 7 / view.k;
      for (const [a, b] of g.dotted) {
        const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((wx - a.x) * dx + (wy - a.y) * dy) / l2));
        if (Math.hypot(wx - (a.x + t * dx), wy - (a.y + t * dy)) <= tol) return [a, b];
      }
      return null;
    }
    const isDark = () => document.body.classList.contains('dark');
    const hexN = (s) => parseInt(s.slice(1), 16);
    const pixiPen = {
      circle: (x, y, r) => { gfx.lineStyle(1.5 / view.k, isDark() ? 0xe2e4e9 : 0x2d3748, 1); gfx.beginFill(isDark() ? 0x262a33 : 0xffffff); gfx.drawCircle(x, y, r); gfx.endFill(); },
      line: (x0, y0, x1, y1, col, w) => { gfx.lineStyle(w, hexN(col), 1); gfx.moveTo(x0, y0); gfx.lineTo(x1, y1); },
      dot: (x, y, r, col) => { gfx.lineStyle(0); gfx.beginFill(hexN(col)); gfx.drawCircle(x, y, r); gfx.endFill(); },
    };
    function canvasPen(ctx) {
      return {
        circle: (x, y, r) => { ctx.setLineDash([]); ctx.fillStyle = isDark() ? '#262a33' : '#fff'; ctx.strokeStyle = isDark() ? '#e2e4e9' : '#2d3748'; ctx.lineWidth = 1.5 / view.k; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke(); },
        line: (x0, y0, x1, y1, col, w) => { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); },
        dot: (x, y, r, col) => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); },
      };
    }
    function dashed(gr, a, b, col, wd, on, off) {
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
      gr.lineStyle(wd, col, 0.9);
      for (let p = 0; p < d; p += on + off) {
        gr.moveTo(a.x + ux * p, a.y + uy * p);
        const e = Math.min(d, p + on);
        gr.lineTo(a.x + ux * e, a.y + uy * e);
      }
    }

    // ---- details pane: with a node selected the right pane shows its title, description and
    // link (not the YAML); with nothing selected it shows the YAML.
    const det = ov.querySelector('.mm-det'), dT = det.querySelector('.md-t'), dD = det.querySelector('.md-d'), dL = det.querySelector('.md-l');
    let detNode = null, detKey = null;
    function refreshDetails() {
      const n = selected && g.nodes.includes(selected) ? selected : null;
      const key = n ? n.text + '\u0000' + (n.desc || '') + '\u0000' + (n.url || '') : null;
      if (n === detNode && key === detKey) return;
      detNode = n; detKey = key;
      det.classList.toggle('hidden', !n); ta.classList.toggle('hidden', !!n);
      if (n) { dT.value = n.text; dD.value = n.desc || ''; dL.value = n.url || ''; }
    }
    function detEdit(field, val) { // commit one field of the node the pane was showing
      const n = detNode;
      if (!n || !g.nodes.includes(n)) return;
      val = val.trim();
      if (field === 'text') { if (val && val !== n.text) applyRename(n, val); return; }
      if (val === (n[field] || '')) return;
      snap(); n[field] = val;
      sync(); reflow();
    }
    dT.addEventListener('change', () => detEdit('text', dT.value));
    dD.addEventListener('change', () => detEdit('desc', dD.value));
    dL.addEventListener('change', () => detEdit('url', dL.value));
    [dT, dD, dL].forEach((f) => f.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && f !== dD) { e.preventDefault(); f.blur(); }
      if (e.key !== 'Escape') e.stopPropagation(); // keep Delete / Ctrl+Z for the field itself
    }));
    { const rawDraw = draw; draw = function (d) { rawDraw(d); placeRename(); refreshDetails(); }; } // keep the rename box on its node
    const onTheme = () => { if (!closed) draw(null); };
    window.addEventListener('orgo-theme', onTheme);

    // ---- animation: physics runs while it is cooling, or while something is dragged
    let dragState = null;
    function frame() {
      raf = 0;
      if (closed) return;
      if (alpha > 0.04 || dragState) { step(g, Math.max(alpha, dragState ? 0.3 : 0)); alpha *= 0.985; }
      draw(dragState && (dragState.link || dragState.up) ? { from: dragState.node, to: dragState.at, up: dragState.up } : null);
      if (alpha > 0.04 || dragState) raf = requestAnimationFrame(frame);
    }
    function kick() { if (!raf && !closed) raf = requestAnimationFrame(frame); }

    function pick(wx, wy) {
      for (let i = g.nodes.length - 1; i >= 0; i--) {
        const n = g.nodes[i];
        if (Math.abs(wx - n.x) <= n.w / 2 && Math.abs(wy - n.y) <= n.h / 2) return n;
      }
      return null;
    }

    const el = hasPixi ? app.view : cv2;
    function pt(e) { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    el.addEventListener('pointerdown', (e) => {
      endRename(true);
      const p = pt(e), w = toWorld(p.x, p.y), hh = hitHandle(w.x, w.y), n = hh ? null : pick(w.x, w.y);
      el.setPointerCapture(e.pointerId);
      const lh = !hh && !n ? linkHandle() : null;
      if (lh && Math.hypot(w.x - lh.x, w.y - lh.y) <= lh.r + 2 / view.k) { unlink(selLink[0], selLink[1]); return; }
      if (hh || n) selLink = null;
      if (hh) {
        if (hh.kind === 'add') add();
        else if (hh.kind === 'clip') { const u = safeUrl(selected.url); if (u) window.open(u, '_blank', 'noopener'); }
        else if (hh.kind === 'del') delNode(selected);
        else dragState = { node: selected, link: hh.kind === 'link', up: hh.kind === 'up', at: { x: w.x, y: w.y }, moved: false };
      } else if (n) {
        selected = n;
        dragState = { node: n, link: e.shiftKey, at: { x: w.x, y: w.y }, moved: false, ox: n.x - w.x, oy: n.y - w.y };
        if (!e.shiftKey) n.pin = true;
      } else if ((selLink = pickLink(w.x, w.y))) { selected = null; draw(null); return; // a dotted line was clicked
      } else { selected = null; dragState = { pan: true, sx: p.x, sy: p.y, vx: view.x, vy: view.y }; }
      kick();
    });
    el.addEventListener('pointermove', (e) => {
      if (!dragState) return;
      const p = pt(e);
      if (dragState.pan) { view.x = dragState.vx + p.x - dragState.sx; view.y = dragState.vy + p.y - dragState.sy; draw(null); return; }
      const w = toWorld(p.x, p.y);
      dragState.moved = true;
      if (dragState.link || dragState.up) dragState.at = { x: w.x, y: w.y };
      else { dragState.node.x = w.x + dragState.ox; dragState.node.y = w.y + dragState.oy; }
      kick();
    });
    el.addEventListener('pointerup', (e) => {
      const d = dragState; dragState = null;
      if (!d) { return; }
      if (d.node) {
        d.node.pin = false;
        if ((d.link || d.up) && d.moved) {
          const w = toWorld(pt(e).x, pt(e).y), t = pick(w.x, w.y);
          if (t && t !== d.node) { if (d.up) reparent(d.node, t); else toggleLink(d.node, t); }
        }
      }
      alpha = Math.max(alpha, 0.3); kick();
    });
    el.addEventListener('dblclick', (e) => {
      const p = pt(e), w = toWorld(p.x, p.y), n = pick(w.x, w.y);
      if (n) { selected = n; rename(); }
    });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = pt(e), w = toWorld(p.x, p.y), k = Math.max(0.2, Math.min(4, view.k * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
      view.k = k; view.x = p.x - w.x * k; view.y = p.y - w.y * k; draw(null);
    }, { passive: false });

    // ---- edits
    function ref(n) { // how a link names its target: its id, creating one when it has none
      if (!n.id) {
        const used = new Set(g.nodes.map((x) => x.id));
        let base = n.text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'node', id = base, i = 2;
        while (used.has(id) || g.nodes.some((x) => x !== n && x.text === id)) id = base + '-' + i++;
        n.id = id;
      }
      return n.id;
    }
    function names(n) { return [n.id, n.text].filter(Boolean); }
    function toggleLink(a, b) {
      if (a.parent === b || b.parent === a) { status('Dotted lines join nodes that are not parent and child', true); return; }
      const has = (x, y) => x.links.some((r) => names(y).includes(r));
      snap();
      if (has(a, b) || has(b, a)) {
        [[a, b], [b, a]].forEach(([x, y]) => { x.links = x.links.filter((r) => !names(y).includes(r)); });
      } else a.links.push(ref(b));
      sync(); reflow(); status('');
    }
    function add() { // a new, unnamed child: double-click it to name it
      const p = selected || model.root;
      snap();
      const n = { text: '', id: '', links: [], children: [] };
      p.children.push(n);
      n.x = p.x + 60; n.y = p.y + 40;
      selected = n; selLink = null;
      sync(); reflow();
    }
    // In-place rename: a text box laid over the node (no browser prompt).
    let renaming = null;
    function placeRename() {
      if (!renaming) return;
      const n = renaming.n, k = view.k, w = Math.max(120, n.w * k + 30), h = Math.max(22, n.h * k + 6);
      const s = renaming.inp.style;
      s.width = w + 'px'; s.height = h + 'px'; s.fontSize = Math.max(11, n.fs * k) + 'px';
      s.left = (n.x * k + view.x - w / 2) + 'px'; s.top = (n.y * k + view.y - h / 2) + 'px';
    }
    function endRename(commit) {
      if (!renaming) return;
      const r = renaming; renaming = null;
      const t = r.inp.value.trim();
      r.inp.remove();
      if (commit && t && t !== r.n.text && g.nodes.includes(r.n)) applyRename(r.n, t);
    }
    function rename() {
      if (!selected) { status('Select a node first', true); return; }
      endRename(false);
      const inp = document.createElement('input');
      inp.className = 'mm-rename'; inp.value = selected.text; inp.spellcheck = false;
      cvBox.appendChild(inp);
      renaming = { n: selected, inp: inp };
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); endRename(true); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endRename(false); }
        e.stopPropagation();
      });
      inp.addEventListener('blur', () => endRename(true));
      inp.addEventListener('pointerdown', (e) => e.stopPropagation());
      placeRename(); inp.focus(); inp.select();
    }
    function applyRename(n, t) {
      snap();
      const old = n.text;
      g.nodes.forEach((x) => { x.links = x.links.map((r) => (r === old && !n.id ? t : r)); });
      n.text = t;
      sync(); reflow();
    }
    function unlink(a, b) { // delete the dotted line between a and b
      snap();
      [[a, b], [b, a]].forEach(([x, y]) => { x.links = x.links.filter((r) => !names(y).includes(r)); });
      selLink = null;
      sync(); reflow(); status('');
    }
    function del() { // the "Delete node" button
      if (!selected && validLink()) { unlink(selLink[0], selLink[1]); return; }
      if (!selected) { status('Select a node first', true); return; }
      delNode(selected);
    }
    function delNode(t) {
      if (!t.parent) { status('The root cannot be deleted', true); return; }
      const count = (function c(n) { return 1 + n.children.reduce((s, x) => s + c(x), 0); })(t);
      if (t.children.length && !confirm('Delete "' + t.text + '" and its ' + (count - 1) + ' descendant node' + (count > 2 ? 's' : '') + '?')) return;
      snap();
      const gone = new Set(); (function c(n) { gone.add(n); n.children.forEach(c); })(t);
      const goneNames = new Set(); gone.forEach((n) => names(n).forEach((x) => goneNames.add(x)));
      t.parent.children = t.parent.children.filter((x) => x !== t);
      g.nodes.forEach((n) => { n.links = n.links.filter((r) => !goneNames.has(r)); });
      selected = null;
      sync(); reflow();
    }
    function reparent(n, np) { // bring n (with its subtree) under np
      if (!n.parent) { status('The root cannot be moved', true); return; }
      for (let a = np; a; a = a.parent) if (a === n) { status('A node cannot move under its own descendant', true); return; }
      if (np === n.parent) { status('Already under that node', true); return; }
      snap();
      n.parent.children = n.parent.children.filter((x) => x !== n);
      np.children.push(n);
      // a dotted line may not join parent and child: drop any between n and its new parent
      const drop = (x, y) => { x.links = x.links.filter((r) => !names(y).includes(r)); };
      drop(n, np); drop(np, n);
      selected = n;
      sync(); reflow(); status('');
    }
    function undo() {
      if (!hist.length) { status('Nothing to undo'); return; }
      const prev = hist.pop();
      try {
        const keep = new Map(); g.nodes.forEach((n) => keep.set(n.id || n.text, n));
        model = parse(prev); g = initLayout(model, keep);
      } catch (err) { hist.push(prev); status(err.message, true); return; }
      ta.value = prev; cur = prev; dirtyText = true; selected = null; alpha = 0.7;
      undoUI(); status(''); kick();
    }

    ta.addEventListener('input', () => {
      dirtyText = true;
      clearTimeout(ta._t);
      ta._t = setTimeout(() => {
        try {
          const keep = new Map(); g.nodes.forEach((n) => keep.set(n.id || n.text, n));
          const next = parse(ta.value);
          if (ta.value !== cur) snap();
          model = next; cur = ta.value; g = initLayout(model, keep); selected = null; alpha = 0.7; status(''); undoUI(); kick();
        } catch (err) { status(err.message, true); }
      }, 350);
    });

    function close() {
      closed = true; if (raf) cancelAnimationFrame(raf);
      renaming = null; window.removeEventListener('orgo-theme', onTheme);
      window.removeEventListener('keydown', onKey, true);
      if (app) app.destroy(true, { children: true });
      ov.remove();
    }
    async function save() {
      try { parse(ta.value); } catch (err) { status(err.message, true); return; }
      status('Saving…');
      try { await o.onSave(ta.value.replace(/\s+$/, '')); close(); } catch (err) { status(err.message, true); }
    }
    function onKey(e) {
      if (e.target && e.target.classList && e.target.classList.contains('mm-rename')) return; // the in-place rename box handles its own keys
      if (e.key === 'Escape' && document.activeElement !== ta) { e.stopPropagation(); close(); }
      else if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); e.stopPropagation(); save(); }
      else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && document.activeElement !== ta) { e.preventDefault(); e.stopPropagation(); undo(); }
      else if ((e.key === 'Delete') && document.activeElement === document.body) del();
    }
    window.addEventListener('keydown', onKey, true);
    ov.addEventListener('click', (e) => {
      const a = e.target.dataset && e.target.dataset.a;
      if (a === 'undo') undo(); else if (a === 'add') add(); else if (a === 'ren') rename(); else if (a === 'del') del();
      else if (a === 'save') save(); else if (a === 'cancel') close();
      else if (a === 'full') { const f = ov.firstChild.classList.toggle('full'); e.target.textContent = f ? 'Minimize' : 'Full screen'; requestAnimationFrame(() => { fit(); kick(); }); }
    });
    window.addEventListener('resize', () => { if (!closed) draw(null); });
    // the box has its size only once attached; fit then
    requestAnimationFrame(() => { fit(); kick(); });
  }

  window.OrgoMMap = { parseYAML: parseYAML, parse: parse, serialize: serialize, renderImage: renderImage, openEditor: openEditor };
})();
