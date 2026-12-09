// orgonization resource maps: the orgo-rmap YAML schema and a visual map viewer.
//
// A resource map is a flat list of resources. The viewer draws every resource as a node named by
// its title. Nodes are not linked to each other (no parent/child or associative lines); instead
// the layout groups them by subject, then topic, then sub-topic, so related resources sit together
// in soft coloured regions. The left bar is a faceted filter (matches stay bright, the rest fade),
// the main pane is the map, and a right-hand pane shows the details of the selected node.
// (A List button switches the main pane to plain cards.)
//
// Schema (everything but `title` is optional on a resource):
//
//   title: Universal knowledge resource map        # optional map heading
//   resources:
//     - title: Gephi repository                    # required: freeform short
//       link: https://github.com/gephi/gephi       # one URL
//       description: Open source graph analysis tool written in java.
//       subject: software                          # primary tag key 1
//       topic: code                                # primary tag key 2
//       subtopic: graph-analysis                   # optional third level
//       media: repo                                # blog|article|text|conference|video|tutorial|book|repo|...
//       source: 3rd-party                          # 1st-party|2nd-party|3rd-party
//       tags: [graphs, java]                       # optional freeform extra tags
//       specifiers:                                # optional; subject- or topic-specific categories
//         tool: gephi                              #   a value, or a list of values
//         language: java
//
// Specifiers are open-ended: any key may be used. A key such as `language` only matters for some
// subjects, so the viewer lists a specifier's values only while resources that have it are in view.
//
// Needs window.OrgoMMap.parseYAML (mmap.js loads first). Exposes window.OrgoRMap =
// { parse, summarize, renderImage, openViewer }.
(function () {
  'use strict';

  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const list = (v) => (v === undefined || v === null || v === '' ? [] : Array.isArray(v) ? v : [v]).map((x) => String(x).trim()).filter(Boolean);
  const one = (v) => (v === undefined || v === null ? '' : String(Array.isArray(v) ? v[0] || '' : v).trim());
  const darkNow = () => document.body.classList.contains('dark');

  function safeUrl(s) { // http(s)/mailto only; a bare "example.com" gets https://
    s = (s || '').trim();
    if (!s) return null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return /^(https?:|mailto:)/i.test(s) ? s : null;
    return 'https://' + s.replace(/^\/+/, '');
  }

  function parse(src) {
    if (!window.OrgoMMap || !window.OrgoMMap.parseYAML) throw new Error('the YAML reader (mmap.js) did not load');
    const doc = window.OrgoMMap.parseYAML(src);
    const items = Array.isArray(doc) ? doc : doc && doc.resources !== undefined ? doc.resources : null;
    if (items === null || items === '') {
      if (doc && !Array.isArray(doc) && typeof doc === 'object') return { title: one(doc.title), resources: [] };
      throw new Error('a resource map is a YAML map with a "resources" list');
    }
    if (!Array.isArray(items)) throw new Error('"resources" must be a list');
    const resources = items.map((it, i) => {
      if (it === null || typeof it !== 'object' || Array.isArray(it)) {
        if (typeof it === 'string' && it) return { title: it, link: '', description: '', subject: '', topic: '', subtopic: '', media: '', source: '', tags: [], spec: {} };
        throw new Error('resource ' + (i + 1) + ' must be a map with a "title"');
      }
      const spec = {};
      const sp = it.specifiers;
      if (sp && typeof sp === 'object' && !Array.isArray(sp)) Object.keys(sp).forEach((k) => { const v = list(sp[k]); if (v.length) spec[k] = v; });
      return {
        title: one(it.title) || one(it.link) || '(untitled)',
        link: one(it.link), description: one(it.description),
        subject: one(it.subject), topic: one(it.topic), subtopic: one(it.subtopic),
        media: one(it.media), source: one(it.source),
        tags: list(it.tags), spec: spec,
      };
    });
    return { title: one(doc && !Array.isArray(doc) ? doc.title : ''), resources: resources };
  }

  function summarize(m) {
    const subjects = new Set(m.resources.map((r) => r.subject).filter(Boolean));
    return m.resources.length + ' resource' + (m.resources.length === 1 ? '' : 's') + ' · ' + subjects.size + ' subject' + (subjects.size === 1 ? '' : 's');
  }

  // ---------------------------------------------------------------- facets
  const FIXED = [
    { key: 'subject', label: 'Subject', get: (r) => (r.subject ? [r.subject] : []) },
    { key: 'topic', label: 'Topic', get: (r) => (r.topic ? [r.topic] : []) },
    { key: 'subtopic', label: 'Sub-topic', get: (r) => (r.subtopic ? [r.subtopic] : []) },
    { key: 'media', label: 'Media', get: (r) => (r.media ? [r.media] : []) },
    { key: 'source', label: 'Source', get: (r) => (r.source ? [r.source] : []) },
    { key: 'tag', label: 'Tags', get: (r) => r.tags },
  ];

  function facetsFor(m) {
    const keys = new Set();
    m.resources.forEach((r) => Object.keys(r.spec).forEach((k) => keys.add(k)));
    return FIXED.concat(Array.from(keys).sort().map((k) => ({ key: 'spec:' + k, label: k, spec: true, get: (r) => r.spec[k] || [] })));
  }

  // ---------------------------------------------------------------- the map: layout
  // Nodes are grouped by subject > topic > sub-topic. A group pulls its members toward its centre
  // and pushes other groups away; every node also keeps clear of its neighbours' boxes. There are
  // no edges, so position only ever means "belongs with".
  const PAL = ['#4e79a7', '#f28e2b', '#59a14f', '#b07aa1', '#e15759', '#76b7b2', '#edc948', '#9c755f', '#ff9da7', '#86bcb6'];
  const NONE = '(no subject)';
  const NH = 22, GAP = 7;
  let measureCtx = null;

  function hash01(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 10000) / 10000; }

  function fitText(ctx, t, maxW) {
    if (ctx.measureText(t).width <= maxW) return t;
    while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
    return t + '…';
  }

  function buildLayout(model) {
    if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
    measureCtx.font = '12px system-ui, sans-serif';
    const counts = new Map();
    model.resources.forEach((r) => { const s = r.subject || NONE; counts.set(s, (counts.get(s) || 0) + 1); });
    const subjects = Array.from(counts.keys()).sort((a, b) => (counts.get(b) - counts.get(a)) || a.localeCompare(b));
    const colorOf = new Map(subjects.map((s, i) => [s, s === NONE ? '#8a8f98' : PAL[i % PAL.length]]));
    const R0 = 90 * Math.sqrt(subjects.length) + 60;
    const nodes = model.resources.map((r, i) => {
      const label = fitText(measureCtx, r.title, 170);
      const s = r.subject || NONE, si = subjects.indexOf(s);
      const a = (2 * Math.PI * si) / Math.max(1, subjects.length) + hash01(s) * 0.2;
      const ta = hash01(s + '|' + r.topic) * 2 * Math.PI;
      const ja = hash01(r.title + i) * 2 * Math.PI;
      return {
        i, r, label, subject: s, color: colorOf.get(s),
        gT: s + '|' + r.topic, gS: s + '|' + r.topic + '|' + r.subtopic,
        w: Math.ceil(measureCtx.measureText(label).width) + 18, h: NH,
        x: Math.cos(a) * R0 + Math.cos(ta) * 70 + Math.cos(ja) * 30,
        y: Math.sin(a) * R0 + Math.sin(ta) * 70 + Math.sin(ja) * 30,
        vx: 0, vy: 0, fixed: false,
      };
    });
    return { nodes: nodes, subjects: subjects, counts: counts, colorOf: colorOf };
  }

  function groupsOf(nodes, keyFn) {
    const g = new Map();
    nodes.forEach((n) => { const k = keyFn(n); let e = g.get(k); if (!e) { e = { k: k, m: [], cx: 0, cy: 0 }; g.set(k, e); } e.m.push(n); });
    g.forEach((e) => { e.m.forEach((n) => { e.cx += n.x; e.cy += n.y; }); e.cx /= e.m.length; e.cy /= e.m.length; });
    return Array.from(g.values());
  }

  function step(L, alpha) {
    const nodes = L.nodes, n = nodes.length;
    const gs = groupsOf(nodes, (x) => x.subject), gt = groupsOf(nodes, (x) => x.gT), gss = groupsOf(nodes, (x) => x.gS);
    const pull = (groups, k) => groups.forEach((g) => { if (g.m.length > 1) g.m.forEach((m) => { m.vx += (g.cx - m.x) * k * alpha; m.vy += (g.cy - m.y) * k * alpha; }); });
    pull(gs, 0.035); pull(gt, 0.07); pull(gss, 0.07);
    // groups keep apart (topics only against topics of the same subject)
    const apart = (groups, rad, same, k) => {
      for (let a = 0; a < groups.length; a++) for (let b = a + 1; b < groups.length; b++) {
        const A = groups[a], B = groups[b];
        if (same && !same(A, B)) continue;
        let dx = B.cx - A.cx, dy = B.cy - A.cy, d = Math.hypot(dx, dy) || 0.01;
        const need = rad(A) + rad(B) - d;
        if (need <= 0) continue;
        const f = need * k * alpha; dx /= d; dy /= d;
        A.m.forEach((m) => { if (!m.fixed) { m.vx -= dx * f; m.vy -= dy * f; } });
        B.m.forEach((m) => { if (!m.fixed) { m.vx += dx * f; m.vy += dy * f; } });
      }
    };
    apart(gs, (g) => Math.sqrt(g.m.length) * 46 + 70, null, 0.06);
    apart(gt, (g) => Math.sqrt(g.m.length) * 34 + 36, (A, B) => A.m[0].subject === B.m[0].subject, 0.08);
    for (let i = 0; i < n; i++) { // box collisions
      const a = nodes[i];
      for (let j = i + 1; j < n; j++) {
        const b = nodes[j];
        const ox = (a.w + b.w) / 2 + GAP - Math.abs(b.x - a.x), oy = (a.h + b.h) / 2 + GAP - Math.abs(b.y - a.y);
        if (ox <= 0 || oy <= 0) continue;
        const wa = a.fixed ? 0 : b.fixed ? 1 : 0.5, wb = 1 - wa;
        if (ox < oy) { const s = b.x >= a.x ? 1 : -1; a.x -= s * ox * wa * 0.7; b.x += s * ox * wb * 0.7; }
        else { const s = b.y >= a.y ? 1 : -1; a.y -= s * oy * wa * 0.7; b.y += s * oy * wb * 0.7; }
      }
    }
    let moved = 0;
    nodes.forEach((m) => {
      if (m.fixed) { m.vx = m.vy = 0; return; }
      m.vx *= 0.6; m.vy *= 0.6;
      const sp = Math.hypot(m.vx, m.vy), cap = 30;
      if (sp > cap) { m.vx *= cap / sp; m.vy *= cap / sp; }
      m.x += m.vx; m.y += m.vy; moved += sp;
    });
    return n ? moved / n : 0;
  }

  function settle(L, ticks) {
    const t = L.nodes.length > 400 ? Math.min(ticks, 90) : ticks;
    for (let i = 0; i < t; i++) step(L, Math.max(0.15, 1 - i / t));
  }

  function boundsOf(L) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    L.nodes.forEach((n) => { x0 = Math.min(x0, n.x - n.w / 2); x1 = Math.max(x1, n.x + n.w / 2); y0 = Math.min(y0, n.y - n.h / 2); y1 = Math.max(y1, n.y + n.h / 2); });
    if (!L.nodes.length) { x0 = y0 = -50; x1 = y1 = 50; }
    const sub = L.subjects.length > 1 || L.nodes.length ? 40 : 0; // room for the region labels
    return { x0: x0 - 50, y0: y0 - 50 - sub, x1: x1 + 50, y1: y1 + 50 };
  }

  function fitView(L, W, H, maxK) {
    const b = boundsOf(L);
    const k = Math.min(W / (b.x1 - b.x0), H / (b.y1 - b.y0), maxK || 1.6);
    return { k: k, x: W / 2 - ((b.x0 + b.x1) / 2) * k, y: H / 2 - ((b.y0 + b.y1) / 2) * k };
  }

  // ---------------------------------------------------------------- the map: drawing
  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  // st: { L, view, match (Set of node index | null), sel, hover, dark, detail }
  function drawMap(ctx, W, H, st) {
    const L = st.L, v = st.view, dark = st.dark;
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.translate(v.x, v.y); ctx.scale(v.k, v.k);
    const dim = () => 1;
    const shown = (n) => !st.match || st.match.has(n.i); // filtered-out nodes are not drawn at all
    // regions: a soft halo behind every node, so each subject reads as one coloured area
    const subj = groupsOf(L.nodes, (n) => n.subject);
    subj.forEach((g) => {
      const col = L.colorOf.get(g.k);
      ctx.fillStyle = col; ctx.globalAlpha = dark ? 0.1 : 0.09;
      g.m.forEach((n) => { if (!shown(n)) return; rrect(ctx, n.x - n.w / 2 - 24, n.y - n.h / 2 - 20, n.w + 48, n.h + 40, 26); ctx.fill(); });
    });
    // region names, drawn in the world so they scale with the map
    ctx.globalAlpha = 1; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    subj.forEach((g) => {
      if (st.match && !g.m.some((n) => st.match.has(n.i))) return;
      let top = Infinity; g.m.forEach((n) => { top = Math.min(top, n.y - n.h / 2); });
      ctx.font = '700 20px system-ui, sans-serif';
      ctx.fillStyle = L.colorOf.get(g.k); ctx.globalAlpha = 0.85;
      ctx.fillText(g.k, g.cx, top - 34);
    });
    ctx.globalAlpha = 1;
    const showLabel = v.k * NH >= 9;
    ctx.font = '12px system-ui, sans-serif';
    const draw = (n) => {
      if (!shown(n)) return;
      const x = n.x - n.w / 2, y = n.y - n.h / 2, on = st.sel === n.i, hov = st.hover === n.i;
      ctx.globalAlpha = dim(n);
      if (!showLabel) { // zoomed far out: just dots
        ctx.fillStyle = n.color; ctx.beginPath(); ctx.arc(n.x, n.y, on ? 8 : 5, 0, 6.2832); ctx.fill();
        if (on) { ctx.strokeStyle = '#ff8a00'; ctx.lineWidth = 3; ctx.stroke(); }
        return;
      }
      ctx.shadowColor = 'rgba(0,0,0,' + (dark ? 0.5 : 0.18) + ')'; ctx.shadowBlur = on || hov ? 10 : 4; ctx.shadowOffsetY = 1.5;
      rrect(ctx, x, y, n.w, n.h, n.h / 2);
      ctx.fillStyle = dark ? '#262a33' : '#ffffff'; ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.globalAlpha = dim(n) * 0.22; ctx.fillStyle = n.color; ctx.fill();
      ctx.globalAlpha = dim(n);
      ctx.lineWidth = on ? 3 : hov ? 2.5 : 1.6; ctx.strokeStyle = on ? '#ff8a00' : n.color; ctx.stroke();
      ctx.fillStyle = dark ? '#e8eaee' : '#1d2026';
      ctx.fillText(n.label, n.x, n.y + 0.5);
    };
    L.nodes.forEach((n) => { if (st.sel !== n.i && st.hover !== n.i) draw(n); });
    L.nodes.forEach((n) => { if (st.sel === n.i || st.hover === n.i) draw(n); });
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // A still picture of the whole map, for showing a resource map inside a note.
  function renderImage(src, opts) {
    opts = opts || {};
    const m = typeof src === 'string' ? parse(src) : src;
    const L = buildLayout(m);
    settle(L, 260);
    const b = boundsOf(L), bw = b.x1 - b.x0, bh = b.y1 - b.y0;
    const maxW = opts.maxWidth || 760, maxH = opts.maxHeight || 460;
    const k = Math.min(1, maxW / bw, maxH / bh);
    const w = Math.max(240, Math.ceil(bw * k)), h = Math.max(120, Math.ceil(bh * k));
    const dpr = 2, c = document.createElement('canvas');
    c.width = w * dpr; c.height = h * dpr;
    const ctx = c.getContext('2d');
    const dark = darkNow();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = dark ? '#1b1e25' : '#ffffff'; ctx.fillRect(0, 0, w, h);
    drawMap(ctx, w, h, { L: L, view: { k: k, x: -b.x0 * k + (w - bw * k) / 2, y: -b.y0 * k + (h - bh * k) / 2 }, match: null, sel: -1, hover: -1, dark: dark });
    return { url: c.toDataURL('image/png'), width: w, height: h };
  }

  // ---------------------------------------------------------------- the viewer
  function openViewer(o) {
    const ov = document.createElement('div');
    ov.className = 'mm-overlay';
    ov.innerHTML =
      '<div class="mm-dlg rm-dlg full">' +
      '<div class="mm-head"><b>Resource map</b><span class="rm-title"></span><span class="mm-st"></span><span class="mm-sp"></span>' +
      '<input class="rm-q" type="search" placeholder="Search title, description, tags…" spellcheck="false">' +
      '<button data-a="clear">Clear filters</button><button data-a="fit">Fit</button><button data-a="list">List</button><button data-a="yaml">Edit YAML</button>' +
      '<button data-a="save" class="on hidden">Save</button><button data-a="full" title="Toggle full screen">Minimize</button><button data-a="close">Close</button></div>' +
      '<div class="rm-body"><div class="rm-facets"></div>' +
      '<div class="rm-main"><div class="rm-count"></div><div class="rm-cv"><canvas class="rm-canvas"></canvas></div><div class="rm-list hidden"></div></div>' +
      '<div class="rm-detail"></div>' +
      '<textarea class="rm-yaml hidden" spellcheck="false"></textarea></div></div>';
    document.body.appendChild(ov);
    const $ = (s) => ov.querySelector(s);
    const facetBox = $('.rm-facets'), listBox = $('.rm-list'), countBox = $('.rm-count'), qIn = $('.rm-q'), ta = $('.rm-yaml'), st = $('.mm-st');
    const cvBox = $('.rm-cv'), cv = $('.rm-canvas'), detBox = $('.rm-detail');
    const btn = (a) => ov.querySelector('[data-a="' + a + '"]');
    let model = { title: '', resources: [] }, facets = [], closed = false, yamlMode = false, listMode = false;
    let L = null, view = { k: 1, x: 0, y: 0 }, sel = -1, hover = -1, alpha = 0, raf = 0, W = 0, H = 0, match = null;
    const sel2 = new Map(); // facet key -> Set of chosen values
    let text = '';
    const status = (t, bad) => { st.textContent = t || ''; st.style.color = bad ? '#b03030' : '#777'; };

    function load(src) {
      model = parse(src);
      facets = facetsFor(model);
      text = src;
      $('.rm-title').textContent = model.title ? ' — ' + model.title : '';
      sel2.forEach((set, k) => { // forget chosen values that no longer exist
        const f = facets.find((x) => x.key === k);
        if (!f) { sel2.delete(k); return; }
        const have = new Set(); model.resources.forEach((r) => f.get(r).forEach((v) => have.add(v)));
        set.forEach((v) => { if (!have.has(v)) set.delete(v); });
        if (!set.size) sel2.delete(k);
      });
      L = buildLayout(model); settle(L, 260); sel = -1; hover = -1; view = null;
    }

    function textMatch(r, q) {
      if (!q) return true;
      const hay = [r.title, r.description, r.link, r.subject, r.topic, r.subtopic, r.media, r.source].concat(r.tags, Object.keys(r.spec).reduce((a, k) => a.concat(r.spec[k]), [])).join('\n').toLowerCase();
      return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
    }
    // does r pass every active filter except (optionally) the facet `skip`?
    function passes(r, skip) {
      if (!textMatch(r, qIn.value.trim())) return false;
      for (const [k, set] of sel2) {
        if (k === skip) continue;
        const f = facets.find((x) => x.key === k);
        if (f && !f.get(r).some((v) => set.has(v))) return false;
      }
      return true;
    }
    const filtering = () => sel2.size > 0 || qIn.value.trim() !== '';

    function toggle(key, val) {
      let set = sel2.get(key);
      if (!set) { set = new Set(); sel2.set(key, set); }
      if (set.has(val)) set.delete(val); else set.add(val);
      if (!set.size) sel2.delete(key);
      render();
    }

    function renderFacets() {
      facetBox.textContent = '';
      facets.forEach((f) => {
        const counts = new Map();
        model.resources.forEach((r) => { if (passes(r, f.key)) f.get(r).forEach((v) => counts.set(v, (counts.get(v) || 0) + 1)); });
        const chosen = sel2.get(f.key) || new Set();
        chosen.forEach((v) => { if (!counts.has(v)) counts.set(v, 0); });
        if (!counts.size) return; // nothing in view has this facet (e.g. language outside software)
        const vals = Array.from(counts.keys()).sort((a, b) => (chosen.has(b) - chosen.has(a)) || (counts.get(b) - counts.get(a)) || a.localeCompare(b));
        const sec = document.createElement('div');
        sec.className = 'rm-fs';
        sec.innerHTML = '<div class="rm-fh">' + esc(f.label) + (f.spec ? ' <span class="rm-spec">specifier</span>' : '') + (chosen.size ? ' <a data-clr="1">clear</a>' : '') + '</div>';
        const box = document.createElement('div');
        box.className = 'rm-vals';
        vals.forEach((v) => {
          const b = document.createElement('button');
          b.className = 'rm-chip' + (chosen.has(v) ? ' on' : '') + (counts.get(v) ? '' : ' zero');
          b.innerHTML = esc(v) + ' <i>' + counts.get(v) + '</i>';
          b.onclick = () => toggle(f.key, v);
          box.appendChild(b);
        });
        sec.appendChild(box);
        const clr = sec.querySelector('[data-clr]');
        if (clr) clr.onclick = () => { sel2.delete(f.key); render(); };
        facetBox.appendChild(sec);
      });
      if (!facetBox.firstChild) facetBox.innerHTML = '<div class="md-note">No tags to filter by yet.</div>';
    }

    function chip(key, val, cls) {
      const on = sel2.get(key) && sel2.get(key).has(val);
      return '<a class="rm-tag ' + (cls || '') + (on ? ' on' : '') + '" data-k="' + esc(key) + '" data-v="' + esc(val) + '">' + esc(val) + '</a>';
    }
    function chipsFor(r) {
      const path = [r.subject && chip('subject', r.subject, 'p'), r.topic && chip('topic', r.topic, 'p'), r.subtopic && chip('subtopic', r.subtopic, 'p')].filter(Boolean).join('<span class="rm-sep">›</span>');
      const more = [r.media && chip('media', r.media, 'm'), r.source && chip('source', r.source, 'm')]
        .concat(Object.keys(r.spec).sort().map((k) => r.spec[k].map((v) => chip('spec:' + k, v, 's').replace('">', '" title="' + esc(k) + '">')).join('')))
        .concat(r.tags.map((t) => chip('tag', t, 't'))).filter(Boolean).join('');
      return { path: path, more: more };
    }
    function wireChips(box) { box.querySelectorAll('.rm-tag').forEach((a) => { a.onclick = () => toggle(a.dataset.k, a.dataset.v); }); }

    // ---- list (secondary view)
    function renderList() {
      const rows = model.resources.filter((r) => passes(r)).sort((a, b) => a.title.localeCompare(b.title));
      listBox.textContent = '';
      if (!rows.length) { listBox.innerHTML = '<div class="md-note">Nothing matches. Clear a filter or change the search.</div>'; return; }
      rows.forEach((r) => {
        const u = safeUrl(r.link), c = chipsFor(r);
        const card = document.createElement('div');
        card.className = 'rm-card';
        card.innerHTML =
          '<div class="rm-ct">' + (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(r.title) + ' ↗</a>' : esc(r.title)) + '</div>' +
          (r.description ? '<div class="rm-cd">' + esc(r.description) + '</div>' : '') +
          (c.path ? '<div class="rm-cp">' + c.path + '</div>' : '') + (c.more ? '<div class="rm-cm">' + c.more + '</div>' : '') +
          (u ? '<div class="rm-cu">' + esc(r.link) + '</div>' : '');
        wireChips(card);
        listBox.appendChild(card);
      });
    }

    // ---- right-hand details pane
    function renderDetail() {
      detBox.textContent = '';
      if (sel >= 0 && model.resources[sel]) {
        const r = model.resources[sel], u = safeUrl(r.link), c = chipsFor(r), col = L.nodes[sel].color;
        detBox.innerHTML =
          '<div class="rd-bar" style="background:' + col + '"></div>' +
          '<h3 class="rd-t">' + esc(r.title) + '</h3>' +
          (u ? '<a class="rd-open" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">Open resource ↗</a>' : '<div class="md-note">No link.</div>') +
          (r.description ? '<p class="rd-d">' + esc(r.description) + '</p>' : '') +
          (c.path ? '<div class="rd-h">Where it sits</div><div class="rm-cp">' + c.path + '</div>' : '') +
          (c.more ? '<div class="rd-h">Details</div><div class="rm-cm">' + c.more + '</div>' : '') +
          (u ? '<div class="rd-h">Link</div><div class="rm-cu">' + esc(r.link) + '</div>' : '') +
          '<div class="rd-x"><a data-x="close">Deselect</a></div>';
        wireChips(detBox);
        detBox.querySelector('[data-x="close"]').onclick = () => select(-1);
        return;
      }
      // nothing selected: a legend of the regions, which also filters
      const n = model.resources.length;
      let h = '<h3 class="rd-t">' + esc(model.title || 'Resources') + '</h3><div class="md-note">' + esc(n + ' resource' + (n === 1 ? '' : 's')) + '. Click a node to see its details here; drag nodes to rearrange, drag the background to pan, scroll to zoom.</div><div class="rd-h">Regions (click to filter)</div>';
      L.subjects.forEach((s) => {
        const on = sel2.get('subject') && sel2.get('subject').has(s === NONE ? '' : s);
        h += '<div class="rd-leg' + (on ? ' on' : '') + '" data-s="' + esc(s) + '"><span class="rd-sw" style="background:' + L.colorOf.get(s) + '"></span>' + esc(s) + '<i>' + L.counts.get(s) + '</i></div>';
      });
      detBox.innerHTML = h;
      detBox.querySelectorAll('.rd-leg').forEach((e) => { e.onclick = () => { if (e.dataset.s !== NONE) toggle('subject', e.dataset.s); }; });
    }

    // ---- canvas
    function size() {
      const r = cvBox.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      const w = Math.max(50, Math.floor(r.width)), h = Math.max(50, Math.floor(r.height));
      if (w !== W || h !== H || cv.width !== Math.floor(w * dpr)) { W = w; H = h; cv.width = Math.floor(w * dpr); cv.height = Math.floor(h * dpr); cv.style.width = w + 'px'; cv.style.height = h + 'px'; }
      return dpr;
    }
    function paint() {
      if (closed || listMode || yamlMode || !L) return;
      const dpr = size();
      if (!view) view = fitView(L, W, H);
      const ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawMap(ctx, W, H, { L: L, view: view, match: match, sel: sel, hover: hover, dark: darkNow() });
    }
    function frame() {
      raf = 0;
      if (closed) return;
      if (alpha > 0.02 || drag) { const mv = step(L, Math.max(alpha, drag ? 0.3 : 0)); alpha *= 0.96; if (mv < 0.05 && !drag) alpha = 0; }
      paint();
      if (alpha > 0.02 || drag) kick();
    }
    function kick() { if (!raf && !closed) raf = requestAnimationFrame(frame); }

    function render() {
      if (closed || yamlMode) return;
      match = filtering() ? new Set(model.resources.map((r, i) => (passes(r) ? i : -1)).filter((i) => i >= 0)) : null;
      countBox.textContent = (match ? match.size : model.resources.length) + ' of ' + model.resources.length + ' resources' + (match ? ' in focus' : '');
      renderFacets(); renderDetail();
      if (listMode) renderList(); else kick();
    }

    function select(i) { sel = i; renderDetail(); kick(); }

    const toWorld = (px, py) => ({ x: (px - view.x) / view.k, y: (py - view.y) / view.k });
    function pick(px, py) {
      const p = toWorld(px, py);
      for (let i = L.nodes.length - 1; i >= 0; i--) {
        const n = L.nodes[i];
        if (match && !match.has(n.i)) continue; // filtered-out nodes are not drawn or clickable
        const hw = Math.max(n.w, 12) / 2, hh = Math.max(n.h, 12) / 2;
        if (Math.abs(p.x - n.x) <= hw && Math.abs(p.y - n.y) <= hh) return i;
      }
      return -1;
    }
    let drag = null;
    const pt = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    cv.addEventListener('mousedown', (e) => {
      if (!view) return;
      const p = pt(e), i = pick(p.x, p.y);
      drag = i >= 0 ? { kind: 'node', i: i, sx: p.x, sy: p.y, moved: false } : { kind: 'pan', sx: p.x, sy: p.y, vx: view.x, vy: view.y, moved: false };
    });
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    function onMove(e) {
      if (closed || !view) return;
      const p = pt(e);
      if (!drag) {
        if (e.target !== cv) return;
        const h = pick(p.x, p.y);
        if (h !== hover) { hover = h; cv.style.cursor = h >= 0 ? 'pointer' : 'grab'; kick(); }
        return;
      }
      if (Math.hypot(p.x - drag.sx, p.y - drag.sy) > 3) drag.moved = true;
      if (!drag.moved) return;
      if (drag.kind === 'pan') { view.x = drag.vx + p.x - drag.sx; view.y = drag.vy + p.y - drag.sy; }
      else { const n = L.nodes[drag.i], w = toWorld(p.x, p.y); n.fixed = true; n.x = w.x; n.y = w.y; alpha = 0.6; }
      kick();
    }
    function onUp() {
      if (!drag) return;
      const d = drag; drag = null;
      if (d.kind === 'node') { L.nodes[d.i].fixed = false; if (!d.moved) select(d.i); else { alpha = 0.5; kick(); } }
      else if (!d.moved) select(-1);
      kick();
    }
    cv.addEventListener('mouseleave', () => { if (hover !== -1) { hover = -1; kick(); } });
    cv.addEventListener('wheel', (e) => {
      if (!view) return;
      e.preventDefault();
      const p = pt(e), w = toWorld(p.x, p.y), k = Math.max(0.1, Math.min(4, view.k * Math.exp(-e.deltaY * 0.0015)));
      view.k = k; view.x = p.x - w.x * k; view.y = p.y - w.y * k; kick();
    }, { passive: false });
    cv.addEventListener('dblclick', (e) => {
      const p = pt(e), i = pick(p.x, p.y);
      if (i >= 0) { const u = safeUrl(L.nodes[i].r.link); if (u) window.open(u, '_blank', 'noopener,noreferrer'); }
    });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { if (!view && L) view = null; kick(); }) : null;
    if (ro) ro.observe(cvBox);
    const onTheme = () => kick();
    window.addEventListener('orgo-theme', onTheme);

    function setMode(yaml) {
      if (yaml) { ta.value = text; } else {
        try { load(ta.value); status(''); } catch (e) { status(e.message, true); return; }
      }
      yamlMode = yaml;
      ta.classList.toggle('hidden', !yaml); facetBox.parentNode.classList.toggle('yaml', yaml);
      facetBox.classList.toggle('hidden', yaml); $('.rm-main').classList.toggle('hidden', yaml); detBox.classList.toggle('hidden', yaml);
      btn('save').classList.toggle('hidden', !yaml || !o.onSave);
      btn('yaml').textContent = yaml ? 'Back to viewer' : 'Edit YAML';
      qIn.classList.toggle('hidden', yaml); btn('clear').classList.toggle('hidden', yaml);
      btn('fit').classList.toggle('hidden', yaml || listMode); btn('list').classList.toggle('hidden', yaml);
      if (!yaml) render();
    }
    function setList(on) {
      listMode = on;
      cvBox.classList.toggle('hidden', on); listBox.classList.toggle('hidden', !on);
      btn('list').textContent = on ? 'Map' : 'List'; btn('fit').classList.toggle('hidden', on);
      render(); if (!on) { view = null; kick(); }
    }

    function close() {
      if (closed) return; closed = true;
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); window.removeEventListener('orgo-theme', onTheme);
      if (ro) ro.disconnect(); if (raf) cancelAnimationFrame(raf);
      ov.remove(); if (o.onClose) o.onClose();
    }
    function onKey(e) { if (e.key === 'Escape' && document.body.contains(ov)) { e.stopPropagation(); close(); } }
    document.addEventListener('keydown', onKey, true);

    qIn.oninput = render;
    btn('clear').onclick = () => { sel2.clear(); qIn.value = ''; render(); };
    btn('fit').onclick = () => { view = null; kick(); };
    btn('list').onclick = () => setList(!listMode);
    btn('close').onclick = close;
    btn('full').onclick = () => { const f = ov.firstChild.classList.toggle('full'); btn('full').textContent = f ? 'Minimize' : 'Full screen'; view = null; kick(); };
    btn('yaml').onclick = () => setMode(!yamlMode);
    btn('save').onclick = async () => {
      try {
        const next = ta.value.replace(/\s+$/, '') + '\n';
        parse(next); // refuse to save something that does not read as a resource map
        await o.onSave(next);
        text = next; status('Saved');
      } catch (e) { status(e.message, true); }
    };
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });

    try { load(o.src); render(); } catch (e) { setMode(true); ta.value = o.src; status(e.message, true); }
    return { close: close };
  }

  window.OrgoRMap = { parse: parse, summarize: summarize, renderImage: renderImage, openViewer: openViewer };
})();
