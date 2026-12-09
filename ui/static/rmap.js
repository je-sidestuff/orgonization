// orgonization resource maps: the orgo-rmap YAML schema and a filter-first viewer.
//
// A resource map is a flat list of resources. The viewer turns it into a faceted search: pick
// values of subject / topic / sub-topic / media / source / tag / any specifier, or type to search,
// and the list narrows at once. (Tree views are just filters: pick a subject, then a topic.)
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
// { parse, summarize, openViewer }.
(function () {
  'use strict';

  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const list = (v) => (v === undefined || v === null || v === '' ? [] : Array.isArray(v) ? v : [v]).map((x) => String(x).trim()).filter(Boolean);
  const one = (v) => (v === undefined || v === null ? '' : String(Array.isArray(v) ? v[0] || '' : v).trim());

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

  function openViewer(o) {
    const ov = document.createElement('div');
    ov.className = 'mm-overlay';
    ov.innerHTML =
      '<div class="mm-dlg rm-dlg">' +
      '<div class="mm-head"><b>Resource map</b><span class="rm-title"></span><span class="mm-st"></span><span class="mm-sp"></span>' +
      '<input class="rm-q" type="search" placeholder="Search title, description, tags…" spellcheck="false">' +
      '<button data-a="clear">Clear filters</button><button data-a="yaml">Edit YAML</button>' +
      '<button data-a="save" class="on hidden">Save</button><button data-a="close">Close</button></div>' +
      '<div class="rm-body"><div class="rm-facets"></div><div class="rm-main"><div class="rm-count"></div><div class="rm-list"></div></div>' +
      '<textarea class="rm-yaml hidden" spellcheck="false"></textarea></div></div>';
    document.body.appendChild(ov);
    const $ = (s) => ov.querySelector(s);
    const facetBox = $('.rm-facets'), listBox = $('.rm-list'), countBox = $('.rm-count'), qIn = $('.rm-q'), ta = $('.rm-yaml'), st = $('.mm-st');
    const btn = (a) => ov.querySelector('[data-a="' + a + '"]');
    let model = { title: '', resources: [] }, facets = [], closed = false, yamlMode = false;
    const sel = new Map(); // facet key -> Set of chosen values
    let text = '';
    const status = (t, bad) => { st.textContent = t || ''; st.style.color = bad ? '#b03030' : '#777'; };

    function load(src) {
      model = parse(src);
      facets = facetsFor(model);
      text = src;
      $('.rm-title').textContent = model.title ? ' — ' + model.title : '';
      // forget chosen values that no longer exist
      sel.forEach((set, k) => {
        const f = facets.find((x) => x.key === k);
        if (!f) { sel.delete(k); return; }
        const have = new Set(); model.resources.forEach((r) => f.get(r).forEach((v) => have.add(v)));
        set.forEach((v) => { if (!have.has(v)) set.delete(v); });
        if (!set.size) sel.delete(k);
      });
    }

    function textMatch(r, q) {
      if (!q) return true;
      const hay = [r.title, r.description, r.link, r.subject, r.topic, r.subtopic, r.media, r.source].concat(r.tags, Object.keys(r.spec).reduce((a, k) => a.concat(r.spec[k]), [])).join('\n').toLowerCase();
      return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
    }
    // does r pass every active filter except (optionally) the facet `skip`?
    function passes(r, skip) {
      if (!textMatch(r, qIn.value.trim())) return false;
      for (const [k, set] of sel) {
        if (k === skip) continue;
        const f = facets.find((x) => x.key === k);
        if (f && !f.get(r).some((v) => set.has(v))) return false;
      }
      return true;
    }

    function toggle(key, val) {
      let set = sel.get(key);
      if (!set) { set = new Set(); sel.set(key, set); }
      if (set.has(val)) set.delete(val); else set.add(val);
      if (!set.size) sel.delete(key);
      render();
    }

    function renderFacets() {
      facetBox.textContent = '';
      facets.forEach((f) => {
        const counts = new Map();
        model.resources.forEach((r) => { if (passes(r, f.key)) f.get(r).forEach((v) => counts.set(v, (counts.get(v) || 0) + 1)); });
        const chosen = sel.get(f.key) || new Set();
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
        if (clr) clr.onclick = () => { sel.delete(f.key); render(); };
        facetBox.appendChild(sec);
      });
      if (!facetBox.firstChild) facetBox.innerHTML = '<div class="md-note">No tags to filter by yet.</div>';
    }

    function chip(key, val, cls) {
      const on = sel.get(key) && sel.get(key).has(val);
      return '<a class="rm-tag ' + (cls || '') + (on ? ' on' : '') + '" data-k="' + esc(key) + '" data-v="' + esc(val) + '">' + esc(val) + '</a>';
    }

    function renderList() {
      const rows = model.resources.filter((r) => passes(r)).sort((a, b) => a.title.localeCompare(b.title));
      countBox.textContent = rows.length + ' of ' + model.resources.length + ' resources';
      listBox.textContent = '';
      if (!rows.length) { listBox.innerHTML = '<div class="md-note">Nothing matches. Clear a filter or change the search.</div>'; return; }
      rows.forEach((r) => {
        const u = safeUrl(r.link);
        const card = document.createElement('div');
        card.className = 'rm-card';
        const path = [r.subject && chip('subject', r.subject, 'p'), r.topic && chip('topic', r.topic, 'p'), r.subtopic && chip('subtopic', r.subtopic, 'p')].filter(Boolean).join('<span class="rm-sep">›</span>');
        const more = [r.media && chip('media', r.media, 'm'), r.source && chip('source', r.source, 'm')]
          .concat(Object.keys(r.spec).sort().map((k) => r.spec[k].map((v) => chip('spec:' + k, v, 's').replace('">', '" title="' + esc(k) + '">')).join('')))
          .concat(r.tags.map((t) => chip('tag', t, 't'))).filter(Boolean).join('');
        card.innerHTML =
          '<div class="rm-ct">' + (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(r.title) + ' ↗</a>' : esc(r.title)) + '</div>' +
          (r.description ? '<div class="rm-cd">' + esc(r.description) + '</div>' : '') +
          (path ? '<div class="rm-cp">' + path + '</div>' : '') + (more ? '<div class="rm-cm">' + more + '</div>' : '') +
          (u ? '<div class="rm-cu">' + esc(r.link) + '</div>' : '');
        card.querySelectorAll('.rm-tag').forEach((a) => { a.onclick = () => toggle(a.dataset.k, a.dataset.v); });
        listBox.appendChild(card);
      });
    }

    function render() { if (!closed && !yamlMode) { renderFacets(); renderList(); } }

    function setMode(yaml) {
      if (yaml) { ta.value = text; } else {
        try { load(ta.value); status(''); } catch (e) { status(e.message, true); return; }
      }
      yamlMode = yaml;
      ta.classList.toggle('hidden', !yaml); facetBox.parentNode.classList.toggle('yaml', yaml);
      facetBox.classList.toggle('hidden', yaml); $('.rm-main').classList.toggle('hidden', yaml);
      btn('save').classList.toggle('hidden', !yaml || !o.onSave);
      btn('yaml').textContent = yaml ? 'Back to viewer' : 'Edit YAML';
      qIn.classList.toggle('hidden', yaml); btn('clear').classList.toggle('hidden', yaml);
      if (!yaml) render();
    }

    function close() { if (closed) return; closed = true; document.removeEventListener('keydown', onKey, true); ov.remove(); if (o.onClose) o.onClose(); }
    function onKey(e) { if (e.key === 'Escape' && document.body.contains(ov)) { e.stopPropagation(); close(); } }
    document.addEventListener('keydown', onKey, true);

    qIn.oninput = render;
    btn('clear').onclick = () => { sel.clear(); qIn.value = ''; render(); };
    btn('close').onclick = close;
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

  window.OrgoRMap = { parse: parse, summarize: summarize, openViewer: openViewer };
})();
