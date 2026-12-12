/* J.A.R.V.I.S. HUD client */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const store = {
    get(k, d) { try { const v = localStorage.getItem('jarvis.' + k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem('jarvis.' + k, JSON.stringify(v)); } catch (_) {} },
  };

  // The look of the HUD: Liquid Glass (default), Ink & Paper or Green Leather.
  const THEMES = { glass: 'glass.css', aurora: 'aurora.css', ink: 'ink.css', gentleman: 'gentleman.css' };
  function setTheme(t) {
    if (!THEMES[t]) t = 'glass';
    const link = document.getElementById('theme-css');
    if (link && !link.href.endsWith(THEMES[t])) link.href = THEMES[t];
    document.documentElement.dataset.theme = t;
    store.set('theme', t);
    const sel = document.getElementById('theme-select'); if (sel) sel.value = t;
  }
  setTheme(store.get('theme', 'glass'));
  document.getElementById('theme-select')?.addEventListener('change', (e) => setTheme(e.target.value));

  const state = {
    status: null,
    provider: store.get('provider', 'auto'),
    lastRoute: null,
    sessions: store.get('sessions', { claude: null, codex: null }),
    voice: store.get('voice', true),
    voiceId: store.get('voiceId', null),
    fx: store.get('fx', true),
    busy: false,
    abort: null,
    notes: [],
    tasks: [],
    taskFilter: 'open',
    wake: store.get('wake', false),
    convo: false, // debrief-style back-and-forth: reopen the mic after each spoken question
    health: null,
  };

  // ------------------------------------------------------------ api
  async function api(path, opts = {}) {
    const res = await fetch(path, {
      ...opts,
      headers: { 'Content-Type': 'application/json', 'X-Jarvis': '1', ...(opts.headers || {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || res.statusText);
    return data;
  }
  const post = (path, body) => api(path, { method: 'POST', body });

  // ------------------------------------------------------------ utils
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function toast(msg, bad = false) {
    const t = $('#toast');
    t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(toast.t); toast.t = setTimeout(() => (t.className = ''), 2600);
  }
  function ago(ms) {
    const s = (Date.now() - ms) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
  }

  // Small, safe markdown renderer (escape first, then format).
  function md(src) {
    let text = String(src || '');
    let front = '';
    const fm = text.match(/^---\n([\s\S]*?)\n---\n?/);
    if (fm) { front = `<div class="fm">${esc(fm[1])}</div>`; text = text.slice(fm[0].length); }
    const blocks = [];
    text = text.replace(/```(\w*)\n([\s\S]*?)```/g, (_, l, code) => { blocks.push(`<pre><code>${esc(code)}</code></pre>`); return `\u0000${blocks.length - 1}\u0000`; });
    const inline = (s) => esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
      .replace(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g, (_, t, a) => `<span class="wl" data-note="${t.trim()}">${a || t}</span>`)
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    const out = [];
    let list = null;
    const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
    for (const raw of text.split('\n')) {
      const line = raw.replace(/\s+$/, '');
      let m;
      if (/^\u0000\d+\u0000$/.test(line)) { closeList(); out.push(blocks[+line.slice(1, -1)]); continue; }
      if ((m = line.match(/^(#{1,4})\s+(.*)/))) { closeList(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); continue; }
      if ((m = line.match(/^\s*[-*+] \[( |x|X)\] (.*)/))) {
        if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul'; }
        out.push(`<li class="task">${m[1] === ' ' ? '☐' : '☑'} ${inline(m[2])}</li>`); continue;
      }
      if ((m = line.match(/^\s*[-*+] (.*)/))) { if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
      if ((m = line.match(/^\s*\d+[.)] (.*)/))) { if (list !== 'ol') { closeList(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
      if (/^\s*(---|\*\*\*)\s*$/.test(line)) { closeList(); out.push('<hr>'); continue; }
      if ((m = line.match(/^>\s?(.*)/))) { closeList(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); continue; }
      if (!line.trim()) { closeList(); continue; }
      closeList(); out.push(`<p>${inline(line)}</p>`);
    }
    closeList();
    return front + out.join('');
  }
  const plain = (s) => String(s)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a, b) => b || a)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(?:[\w-]+\/)+([^\/\n]+?)\.md\b/g, '$1').replace(/[#*_`>|]/g, '').replace(/^\s*[-+] (\[.\] )?/gm, '').replace(/^\s*\d+[.)] /gm, '')
    .replace(/([^.!?:;,\s])[ \t]*\n+/g, '$1. ')
    .replace(/\s+/g, ' ').trim();

  // ------------------------------------------------------------ core visuals
  function buildCore() {
    const ns = 'http://www.w3.org/2000/svg';
    const ticks = $('#ticks');
    for (let i = 0; i < 90; i++) {
      const a = (i / 90) * Math.PI * 2;
      const long = i % 10 === 0;
      const r1 = 144, r2 = long ? 130 : 137;
      const l = document.createElementNS(ns, 'line');
      l.setAttribute('x1', 160 + Math.cos(a) * r1); l.setAttribute('y1', 160 + Math.sin(a) * r1);
      l.setAttribute('x2', 160 + Math.cos(a) * r2); l.setAttribute('y2', 160 + Math.sin(a) * r2);
      if (long) l.setAttribute('class', 'long');
      ticks.appendChild(l);
    }
    const seg = $('#segments');
    const n = 12, rO = 104, rI = 88;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2 + 0.06, a1 = ((i + 1) / n) * Math.PI * 2 - 0.06;
      const p = (r, a) => `${160 + Math.cos(a) * r} ${160 + Math.sin(a) * r}`;
      const d = `M${p(rO, a0)} A${rO} ${rO} 0 0 1 ${p(rO, a1)} L${p(rI, a1)} A${rI} ${rI} 0 0 0 ${p(rI, a0)} Z`;
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', d);
      if (i % 3 === 0) path.style.fill = 'rgba(var(--accent-rgb), .12)';
      seg.appendChild(path);
    }
  }
  function setCore(mode, label) {
    const core = $('#core');
    core.className = 'core ' + mode;
    $('#core-label').textContent = label || { idle: 'At your service', thinking: 'Considering…', speaking: 'Speaking', listening: 'Listening, sir', error: 'A slight difficulty' }[mode];
  }

  function particles() {
    const c = $('#particles'), ctx = c.getContext('2d');
    let w, h, pts;
    const resize = () => {
      w = c.width = innerWidth * devicePixelRatio; h = c.height = innerHeight * devicePixelRatio;
      // slow motes of dust drifting through lamplight
      pts = Array.from({ length: 34 }, () => ({ x: Math.random() * w, y: Math.random() * h, v: (Math.random() * 0.12 + 0.02) * devicePixelRatio, r: Math.random() * 1.1 + 0.3 }));
    };
    resize(); addEventListener('resize', resize);
    (function tick() {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--dust').trim() || 'rgba(232,199,122,.45)';
      for (const p of pts) {
        p.y -= p.v; if (p.y < 0) { p.y = h; p.x = Math.random() * w; }
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * devicePixelRatio, 0, 7); ctx.fill();
      }
      requestAnimationFrame(tick);
    })();
  }

  // ------------------------------------------------------------ clock & greeting
  function clock() {
    const now = new Date();
    $('#time').textContent = now.toLocaleTimeString('en-GB');
    $('#date').textContent = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    // the pocket watch keeps real time
    const h = now.getHours() % 12, m = now.getMinutes(), sec = now.getSeconds();
    const turn = (id, deg) => { const el = document.getElementById(id); if (el) el.style.transform = `rotate(${deg}deg)`; };
    turn('hand-h', h * 30 + m * 0.5); turn('hand-m', m * 6 + sec * 0.1); turn('hand-s', sec * 6);
  }
  function greetingText() {
    const h = new Date().getHours();
    const part = h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
    return `${part}, ${state.status ? state.status.user : 'sir'}.`;
  }

  // ------------------------------------------------------------ status
  async function loadStatus() {
    try {
      const s = await api('/api/status');
      state.status = s;
      // JARVIS was upgraded while this page was open: offer a reload (once).
      if (s.build) {
        if (!state.build) state.build = s.build;
        else if (s.build !== state.build && !state.reloadOffered) {
          state.reloadOffered = true;
          const d = addMsg('sys offer', '', 'I have been improved since this page opened, sir. <button class="mini">Reload the HUD</button>');
          $('button', d).onclick = () => { if (state.busy) return toast('Still working on the last request', true); location.reload(); };
        }
      }
      const pill = (id, on, label) => { const el = $(id); el.className = 'pill ' + (on ? 'on' : 'off'); $('b', el).textContent = label; };
      pill('#pill-vault', s.vaultOk, s.vaultOk ? s.vaultName.slice(0, 18) : 'missing');
      pill('#pill-claude', s.claude.available, s.claude.available ? 'ready' : 'absent');
      pill('#pill-codex', s.codex.available, s.codex.available ? 'ready' : 'absent');
      pill('#pill-gemini', s.gemini?.available, s.gemini?.available ? 'ready' : 'absent');
      pill('#pill-grok', s.grok?.available, s.grok?.available ? 'ready' : 'absent');
      $('#pill-claude').title = s.claude.version || 'Claude Code CLI not found';
      $('#pill-codex').title = s.codex.version || 'Codex CLI not found';
      $('#pill-gemini').title = s.gemini?.version || 'Gemini CLI not found';
      $('#pill-grok').title = s.grok?.version || 'Grok CLI not found';
      for (const p of ['claude', 'codex', 'gemini', 'grok']) {
        const resting = (s.resting || []).includes(p);
        $('#pill-' + p).classList.toggle('resting', resting);
        if (resting) { $('b', $('#pill-' + p)).textContent = 'resting'; $('#pill-' + p).title += ' — failed twice running; AUTO skips it for 20 minutes'; }
      }
      if (s.health) renderHealth(s.health);
      if (s.stats) {
        $('#st-notes').textContent = s.stats.notes;
        $('#st-inbox').textContent = s.stats.inbox;
        $('#st-tasks').textContent = s.stats.openTasks;
        $('#st-daily').textContent = s.stats.dailyNote ? '✓' : '—';
        $('#st-daily').parentElement.style.cursor = s.stats.dailyNote ? 'pointer' : 'default';
      }
      return s;
    } catch (e) {
      toast('Server unreachable', true);
      return null;
    }
  }

  // ------------------------------------------------------------ tasks
  async function loadTasks() {
    try { state.tasks = await api('/api/tasks'); } catch (_) { state.tasks = []; }
    renderTasks();
  }
  function renderTasks() {
    let list = state.tasks;
    if (state.taskFilter === 'open') list = list.filter((t) => !t.done);
    else if (state.taskFilter === 'done') list = list.filter((t) => t.done);
    else if (state.taskFilter === 'todo') list = list.filter((t) => /to-?do/i.test(t.note));
    $('#task-count').textContent = state.tasks.filter((t) => !t.done).length + ' pending';
    const ul = $('#tasks');
    ul.innerHTML = list.length ? '' : `<li class="empty">${state.taskFilter === 'done' ? 'Nothing completed yet.' : 'Nothing pending. A rare luxury, sir.'}</li>`;
    for (const t of list.slice(0, 120)) {
      const li = document.createElement('li');
      if (t.done) li.classList.add('done');
      li.innerHTML = `<span class="check">${t.done ? '✓' : ''}</span><span><span class="t-text">${esc(t.text)}</span><span class="t-meta">${esc(t.note)}${t.section && t.section !== t.note ? ' · ' + esc(t.section) : ''}</span></span>`;
      li.title = 'Click to toggle · Alt-click to open note';
      li.addEventListener('click', async (e) => {
        if (e.altKey) return openNote(t.path);
        try {
          await post('/api/tasks/toggle', { path: t.path, line: t.line, text: t.text });
          t.done = !t.done; renderTasks();
          if (t.done) toast('Attended to, sir.');
          loadStatus();
        } catch (err) { toast(err.message, true); loadTasks(); }
      });
      ul.appendChild(li);
    }
  }

  // ------------------------------------------------------------ notes
  async function loadNotes() {
    try { state.notes = await api('/api/notes'); } catch (_) { state.notes = []; }
    $('#note-count').textContent = state.notes.length + ' volumes';
    if (!$('#search').value.trim()) renderNotes(state.notes.slice(0, 40));
  }
  function renderNotes(list, q) {
    const ul = $('#notes');
    ul.innerHTML = list.length ? '' : '<li class="empty">No matching notes.</li>';
    for (const n of list) {
      const li = document.createElement('li');
      let snip = '';
      if (n.snippet) {
        snip = esc(n.snippet);
        if (q) for (const t of q.split(/\s+/).filter(Boolean)) snip = snip.replace(new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), (m) => `<mark>${m}</mark>`);
        snip = `<span class="n-snip">…${snip}…</span>`;
      }
      li.innerHTML = `<span class="n-name">${esc(n.name)}</span><span class="n-meta">${esc(n.folder)} · ${ago(n.mtime)}</span>${snip}`;
      li.addEventListener('click', () => openNote(n.path));
      ul.appendChild(li);
    }
  }
  let searchT;
  $('#search').addEventListener('input', (e) => {
    clearTimeout(searchT);
    const q = e.target.value.trim();
    searchT = setTimeout(async () => {
      if (!q) return renderNotes(state.notes.slice(0, 40));
      try { renderNotes(await api('/api/search?q=' + encodeURIComponent(q)), q); } catch (_) {}
    }, 220);
  });

  let viewing = null;
  async function openNote(path) {
    try {
      const n = await api('/api/note?path=' + encodeURIComponent(path));
      viewing = n.path;
      $('#viewer-title').textContent = n.path.split('/').pop().replace(/\.md$/i, '');
      $('#viewer-path').textContent = n.path;
      $('#viewer-body').innerHTML = md(n.content);
      $('#viewer').hidden = false;
    } catch (e) { toast(e.message, true); }
  }
  function openByName(name) {
    const n = state.notes.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (n) openNote(n.path); else toast(`No note named “${name}” yet`, true);
  }
  $('#viewer-close').onclick = () => ($('#viewer').hidden = true);
  $('#viewer').addEventListener('click', (e) => { if (e.target.id === 'viewer') $('#viewer').hidden = true; });
  $('#viewer-ask').onclick = () => {
    $('#viewer').hidden = true;
    $('#cmd').value = `About [[${viewing.split('/').pop().replace(/\.md$/i, '')}]] (${viewing}): `;
    $('#cmd').focus();
  };
  $('#viewer-obsidian').onclick = () => {
    if (!state.status || !viewing) return;
    location.href = `obsidian://open?vault=${encodeURIComponent(state.status.vaultName)}&file=${encodeURIComponent(viewing.replace(/\.md$/i, ''))}`;
  };
  document.addEventListener('click', (e) => {
    const wl = e.target.closest('.wl');
    if (wl) openByName(wl.dataset.note);
  });
  $('#st-daily').parentElement.addEventListener('click', () => { if (state.status?.stats?.dailyNote) openNote(state.status.stats.dailyNote); });

  // ------------------------------------------------------------ forms
  $('#task-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = $('#task-input').value.trim();
    if (!v) return;
    try { await post('/api/tasks/add', { text: v }); $('#task-input').value = ''; toast('Added to the list, sir.'); loadTasks(); loadStatus(); }
    catch (err) { toast(err.message, true); }
  });
  $$('.task-filter button').forEach((b) => b.addEventListener('click', () => {
    $$('.task-filter button').forEach((x) => x.classList.toggle('active', x === b));
    state.taskFilter = b.dataset.filter; renderTasks();
  }));
  $('#capture-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('#capture-text').value.trim();
    if (!text) return;
    try {
      const r = await post('/api/capture', { text, tag: $('#capture-tag').value });
      $('#capture-text').value = ''; toast('Noted: ' + r.path.split('/').pop().replace(/\.md$/i, ''));
      loadNotes(); loadStatus();
    } catch (err) { toast(err.message, true); }
  });
  $('#capture-ai').addEventListener('click', () => {
    const text = $('#capture-text').value.trim();
    if (!text) return toast('Write something to capture first', true);
    $('#capture-text').value = '';
    run(`/capture ${text}`, { provider: 'claude', fresh: true, label: 'FILE WITH AI' });
  });
  $$('.protocols button').forEach((b) => b.addEventListener('click', () => {
    const label = $('span:last-child', b).textContent;
    if (b.dataset.special) return runSpecial(b.dataset.special, label);
    run(b.dataset.cmd || b.dataset.prompt, { provider: 'claude', fresh: !!b.dataset.cmd, label });
  }));

  // Briefing / debrief / music prompts come from the server so they use config.json paths.
  async function runSpecial(kind, label) {
    if (kind === 'review') { $('#doc-input').click(); return; }
    if (kind === 'workshop') return showWorkshop();
    if (kind === 'deliverables') return showDeliverables();
    if (kind === 'focus') {
      if (state.focus) return endFocus(false);
      const a = prompt('Focus on what, and for how many minutes?  (e.g. “45 essay introduction”)', '25 ');
      if (a === null) return;
      const m = a.match(/\d+/);
      return startFocus(m ? Number(m[0]) : 25, a.replace(/\d+\s*(min(ute)?s?)?/i, '').trim());
    }
    let prompts;
    try { prompts = await api('/api/prompts'); } catch (e) { return toast(e.message, true); }
    if (kind === 'briefing') {
      post('/api/briefing/done', {}).catch(() => {});
      return run(prompts.briefing, { provider: 'claude', fresh: true, label: label || 'MORNING BRIEF', show: 'Morning briefing, please.' });
    }
    if (kind === 'debrief') {
      state.convo = true;
      return run(prompts.debrief, { provider: 'claude', label: label || 'DEBRIEF', show: 'Let’s do my end-of-day debrief.' });
    }
    if (kind === 'music') return run(prompts.music, { provider: 'claude', fresh: true, label: label || 'FOCUS MUSIC', show: 'Play some focus music.' });
  }

  // ------------------------------------------------------------ focus sessions
  // The watch counts down, spoken alerts wait, and the session is logged in today's daily note.
  state.focus = store.get('focus', null);
  let focusTimer = null;
  function chime() {
    try {
      const c = audio(); if (!c) return;
      [0, 0.35, 0.7].forEach((t, i) => {
        const o = c.createOscillator(), g = c.createGain();
        o.frequency.value = [880, 660, 990][i]; o.type = 'sine';
        g.gain.setValueAtTime(0.0001, c.currentTime + t); g.gain.exponentialRampToValueAtTime(0.25, c.currentTime + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + t + 0.6);
        o.connect(g).connect(c.destination); o.start(c.currentTime + t); o.stop(c.currentTime + t + 0.65);
      });
    } catch (_) {}
  }
  function focusTick() {
    const f = state.focus;
    const btn = $('#proto-focus span:last-child');
    if (!f) { clearInterval(focusTimer); focusTimer = null; if (btn) btn.textContent = 'Focus Session'; return; }
    const left = f.end - Date.now();
    if (left <= 0) return endFocus(true);
    const mm = Math.floor(left / 60000), ss = Math.floor((left % 60000) / 1000);
    const label = `Focus · ${mm}:${String(ss).padStart(2, '0')}${f.topic ? ' · ' + f.topic : ''}`;
    if (!state.busy && !$('#core').classList.contains('speaking') && !$('#core').classList.contains('listening')) $('#core-label').textContent = label;
    if (btn) btn.textContent = `End Focus (${mm}m)`;
    document.title = `${mm}:${String(ss).padStart(2, '0')} · J.A.R.V.I.S.`;
  }
  function startFocus(minutes, topic) {
    minutes = Math.max(1, Math.min(240, Math.round(minutes || 25)));
    state.focus = { start: Date.now(), end: Date.now() + minutes * 60000, minutes, topic: topic || '' };
    store.set('focus', state.focus);
    sys(`Focus session: ${minutes} minutes${topic ? ` on ${topic}` : ''}. I shall keep quiet and tell you when time is up. Say “stop focus” to end early.`);
    speak(`Very good, sir. ${minutes} minutes${topic ? ` on ${topic}` : ''}. I shan't disturb you.`);
    clearInterval(focusTimer); focusTimer = setInterval(focusTick, 1000); focusTick();
  }
  async function endFocus(completed) {
    const f = state.focus; if (!f) return;
    state.focus = null; store.set('focus', null);
    clearInterval(focusTimer); focusTimer = null;
    document.title = 'J.A.R.V.I.S.';
    $('#proto-focus span:last-child').textContent = 'Focus Session';
    if (!state.busy) setCore('idle');
    const mins = completed ? f.minutes : Math.round((Date.now() - f.start) / 60000);
    if (completed) chime();
    if (mins < 1) return sys('Focus session cancelled.');
    try {
      const r = await post('/api/focus/log', { minutes: mins, topic: f.topic, start: f.start, completed });
      sys(`${completed ? 'Time is up.' : 'Focus ended.'} Logged in today's note: ${r.line.replace(/^- /, '')}`);
    } catch (e) { toast(e.message, true); }
    speak(completed ? `Time is up, sir. ${mins} minutes${f.topic ? ` on ${f.topic}` : ''}, well spent. Perhaps a short break.` : `Focus ended after ${mins} minutes, sir.`, { force: completed });
    for (const a of state.heldAlerts || []) addMsg('alert', '', '⚠ (while you were focusing) ' + esc(a.text));
    state.heldAlerts = [];
  }
  if (state.focus) { if (state.focus.end <= Date.now()) setTimeout(() => endFocus(true), 3000); else focusTimer = setInterval(focusTick, 1000); }

  // ------------------------------------------------------------ provider + session
  function setProvider(p) {
    state.provider = p; store.set('provider', p);
    $$('.provider-switch button').forEach((b) => b.classList.toggle('active', b.dataset.p === p));
  }
  $$('.provider-switch button').forEach((b) => b.addEventListener('click', () => setProvider(b.dataset.p)));
  $('#keep-convo').addEventListener('click', async () => {
    const markdown = transcriptMarkdown();
    if (!markdown.trim()) return toast('Nothing to keep yet, sir.', true);
    try { const r = await post('/api/transcript', { markdown }); toast('Filed in the library, sir.'); sys(`Conversation kept as “${r.path.split('/').pop().replace(/\.md$/, '')}”.`); loadNotes(); }
    catch (e) { toast(e.message, true); }
  });
  // Each conversation has an id; the server saves every exchange under it so JARVIS remembers it later.
  const newConvoId = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  state.convoId = store.get('convoId', null) || newConvoId(); store.set('convoId', state.convoId);
  $('#new-session').addEventListener('click', () => {
    if (state.busy) return toast('Still working on the last request', true);
    state.convoId = newConvoId(); store.set('convoId', state.convoId);
    state.sessions = {}; store.set('sessions', state.sessions);
    state.convo = false;
    $('#console').innerHTML = '';
    sys('A fresh page, sir. The previous conversation is filed under The Butler\'s Book → Chats, and I shall remember it.');
  });
  function setVoiceBtn() { $('#voice-toggle').textContent = 'Voice: ' + (state.voice ? 'on' : 'off'); $('#voice-toggle').classList.toggle('active', state.voice); }
  $('#voice-toggle').addEventListener('click', () => {
    state.voice = !state.voice; store.set('voice', state.voice); setVoiceBtn();
    if (state.voice) speak('Voice systems online.'); else stopSpeaking();
  });

  // ------------------------------------------------------------ console
  const con = $('#console');
  // Messages go to the Study, or to the Workshop while a workshop build is running.
  let msgTarget = null;
  const scroll = () => { const t = msgTarget || con; t.scrollTop = t.scrollHeight; };
  function addMsg(cls, who, html) {
    const d = document.createElement('div');
    d.className = 'msg ' + cls;
    d.innerHTML = (who ? `<div class="who">${who}</div>` : '') + `<div class="body">${html}</div>`;
    (msgTarget || con).appendChild(d); scroll();
    return d;
  }
  const sys = (t) => addMsg('sys', '', esc(t));

  // The Study survives a reload: the last 60 messages are kept in this browser. Restored
  // messages are read-only (their buttons belonged to the old page).
  let saveTimer = null;
  new MutationObserver(() => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const msgs = $$('.msg', con).filter((m) => !m.querySelector('.cursor') && !m.classList.contains('greet') && !m.classList.contains('divider')).slice(-60);
      let html = msgs.map((m) => m.outerHTML).join('');
      if (html.length > 400000) html = html.slice(-400000).replace(/^[\s\S]*?(?=<div class="msg )/, '');
      store.set('console', html);
    }, 800);
  }).observe(con, { childList: true, subtree: true, characterData: true });
  function restoreConsole() {
    const html = store.get('console', '');
    if (!html) return false;
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    tmp.querySelectorAll('button, input, select, a.dl').forEach((b) => b.remove());
    tmp.querySelectorAll('.msg').forEach((m) => m.classList.add('restored'));
    con.innerHTML = tmp.innerHTML;
    addMsg('sys divider', '', '— earlier conversation above —');
    return true;
  }
  // Save the visible conversation as a note in the inbox.
  function transcriptMarkdown() {
    const me = state.status?.user || 'Me';
    return $$('.msg', con).filter((m) => !m.classList.contains('divider') && !m.classList.contains('greet')).map((m) => {
      const who = m.querySelector('.who')?.innerText.trim() || '';
      const body = (m.querySelector('.body .md') || m.querySelector('.body'))?.innerText.trim() || '';
      if (!body) return '';
      if (m.classList.contains('user')) return `**${me}:** ${body}`;
      if (m.classList.contains('ai')) return `**${who.replace(/\s+/g, ' ') || 'J.A.R.V.I.S.'}**\n\n${body}`;
      return `> ${body.replace(/\n/g, '\n> ')}`;
    }).filter(Boolean).join('\n\n');
  }

  // ------------------------------------------------------------ run an agent turn
  // If an engine fails without answering, hand the request to the next one that is up.
  function fallbackFor(provider, workspace, tried, images = []) {
    let order = workspace === 'code' ? ['claude', 'codex', 'gemini', 'grok'] : ['claude', 'gemini', 'grok', 'codex'];
    if (images.length) order = ['claude', 'codex']; // only they can see pictures
    return order.find((p) => !tried.includes(p) && state.status?.[p]?.available && !(state.status.resting || []).includes(p));
  }
  async function run(message, { provider = state.provider, fresh = false, label = '', show = '', workspace = 'vault', routed = null, tried = [], images = [] } = {}) {
    message = String(message || '').trim();
    if (state.view && state.view !== 'study' && !state.busy) showView('study');
    if (!message || state.busy) { if (state.busy) toast('Still working on the last request', true); return; }
    if (provider === 'swarm') return runSwarm(message, { label, show });
    if (provider === 'team') return runTeam(message, { label, show });
    if (provider === 'auto') {
      // JARVIS picks the engine (or the swarm) and whether this is a coding job.
      state.busy = true; setCore('thinking', 'Choosing the right mind…');
      let r;
      try { r = await post('/api/route', { message, last: state.lastRoute }); }
      catch (e) { state.busy = false; setCore('idle'); addMsg('err', '', esc(e.message)); return; }
      state.busy = false;
      state.lastRoute = { engine: r.mode === 'swarm' ? 'swarm' : r.engine, workspace: r.workspace, message };
      if (r.mode === 'swarm') return runSwarm(message, { label: label || 'AUTO', show, reason: r.reason });
      if (r.mode === 'team') return runTeam(message, { label: label || 'AUTO', show, reason: r.reason });
      if (r.mode === 'routine') return addRoutine(message, show);
      // Only Claude and Codex can look at pictures.
      if (images.length && !['claude', 'codex'].includes(r.engine)) { r.engine = 'claude'; r.reason = (r.reason ? r.reason + '; ' : '') + 'Claude reads the image'; }
      return run(message, { provider: r.engine, workspace: r.workspace, fresh, label, show, routed: r, images });
    }
    if (images.length && !['claude', 'codex'].includes(provider)) {
      sys(`${provider.charAt(0).toUpperCase() + provider.slice(1)} cannot see pictures, so Claude shall look at this one.`);
      provider = 'claude';
    }
    const sessKey = workspace === 'vault' ? provider : `${provider}:${workspace}`;
    // A new deliverables task gets a new folder and a fresh session; follow-ups keep both.
    const followUp = /follow-up/.test(routed?.reason || '') || tried.length > 0;
    if (workspace === 'deliver' && !followUp && !fresh) fresh = true;
    const folder = workspace === 'deliver' && followUp ? state.deliverFolder : null;
    const runStart = Date.now();
    if (!state.status?.[provider]?.available) {
      const how = {
        grok: 'GROK CLI is offline. Run `grok login` once in Terminal (needs SuperGrok or X Premium+).',
        gemini: 'GEMINI is offline. Run `agy` once in Terminal and sign in with Google (Antigravity CLI).',
      }[provider] || `${provider.toUpperCase()} CLI is offline. Install it and sign in once in Terminal (see README).`;
      addMsg('err', '', esc(how));
      return;
    }
    stopSpeaking();
    pauseWake();
    state.busy = true;
    $('#send').hidden = true; $('#stop').hidden = false;
    setCore('thinking');
    if (!tried.length) addMsg('user', `${(state.status?.user || 'YOU').toUpperCase()}${label ? ' · ' + esc(label) : ''}`, esc(show || message));
    const nice = provider.charAt(0).toUpperCase() + provider.slice(1);
    const tag = (routed ? 'chose ' : 'via ') + nice + (workspace === 'code' ? ', in the workshop' : workspace === 'deliver' ? ', preparing your files' : '');
    const box = addMsg('ai', `J.A.R.V.I.S. <span class="tag">— ${tag}</span>`, '<div class="tools"></div><div class="md cursor"><span class="thinking-dots">thinking</span></div>');
    const toolsEl = $('.tools', box), out = $('.md', box);
    if (routed) toolsEl.innerHTML = `<div class="tool route"><b>Why</b>${esc(routed.reason || '')}${workspace === 'code' ? ' · working in the workshop' : workspace === 'deliver' ? ' · everything goes into one folder for you' : ''}</div>`;
    let text = '', finalText = '', sawText = false, hadError = false, newParagraph = false, aborted = false;
    const voiceStream = workspace === 'vault' ? speechStream() : null; // code jobs narrate too much to read live
    const render = () => { out.innerHTML = md(text) || '<span class="thinking-dots">working</span>'; scroll(); if (voiceStream) voiceStream.feed(text); };

    const ctrl = new AbortController();
    state.abort = ctrl;
    try {
      const res = await fetch('/api/chat', {
        method: 'POST', signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', 'X-Jarvis': '1' },
        body: JSON.stringify({ provider, message, workspace, images, folder, tier: routed?.tier, label: label || show || message, shown: show || message, convoId: state.convoId, sessionId: fresh ? null : state.sessions[sessKey] }),
      });
      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
          const ev = (chunk.match(/^event: (.*)$/m) || [])[1];
          const dataLine = (chunk.match(/^data: (.*)$/m) || [])[1];
          if (!ev || !dataLine) continue;
          let data; try { data = JSON.parse(dataLine); } catch (_) { continue; }
          handle(ev, data);
        }
      }
    } catch (e) {
      if (e.name === 'AbortError') { aborted = true; stopSpeaking(); sys('Request aborted.'); }
      else { hadError = true; addMsg('err', '', esc(e.message)); }
    }

    function handle(ev, d) {
      if (ev === 'model' && d.model) { const t = $('.who .tag', box); if (t && !/·/.test(t.textContent)) t.textContent += ` · ${d.model.charAt(0).toUpperCase() + d.model.slice(1)}`; if (t) t.title = `Claude ${d.model}: ${d.why || ''}`; }
      if (ev === 'session' && d.sessionId && !fresh) {
        state.sessions[sessKey] = d.sessionId; store.set('sessions', state.sessions);
      } else if (ev === 'text') {
        if (newParagraph && text && !text.endsWith('\n\n')) text += '\n\n';
        newParagraph = false;
        text += d.text; sawText = true; render();
      } else if (ev === 'tool') {
        const t = document.createElement('div');
        t.className = 'tool';
        t.innerHTML = `<b>▸ ${esc(String(d.name).toUpperCase())}</b>${esc(d.detail || '')}`;
        toolsEl.appendChild(t); newParagraph = true; scroll();
      } else if (ev === 'turn') {
        newParagraph = true;
      } else if (ev === 'result') {
        if (d.text && !sawText) { text = d.text; render(); }
        finalText = text;
        if (d.isError) { hadError = true; }
        if (d.denied && d.denied.length) addMsg('sys', '', 'Blocked for safety (not pre-approved): ' + esc([...new Set(d.denied)].join(', ')) + '. Add it to claudeExtraTools in config.json if you trust it.');
      } else if (ev === 'deliverables') {
        state.deliverFolder = d.folder;
        box.appendChild(deliverCard(d)); scroll();
      } else if (ev === 'changes') {
        const c = document.createElement('div');
        c.className = 'changes';
        c.innerHTML = `✎ ${d.count} file${d.count === 1 ? '' : 's'} changed: ${esc(d.files.slice(0, 4).map((f) => f.path.split('/').pop().replace(/\.md$/i, '')).join(', '))}${d.count > 4 ? '…' : ''}<button class="mini">Undo</button>`;
        $('button', c).onclick = undoLast;
        box.appendChild(c); scroll();
      } else if (ev === 'error') {
        hadError = true; addMsg('err', '', esc(d.message));
      }
    }

    out.classList.remove('cursor');
    if (!text) out.innerHTML = hadError ? '' : '<span class="thinking-dots" style="animation:none">Done.</span>';
    state.busy = false; state.abort = null;
    $('#send').hidden = false; $('#stop').hidden = true;
    setCore(hadError ? 'error' : 'idle');
    if (voiceStream && voiceStream.used && !hadError && !aborted) setCore('speaking');
    const reply = finalText || text;
    const next = hadError && !aborted && !reply.trim() && state.status?.autoFallback !== false && !message.startsWith('/') ? fallbackFor(provider, workspace, [...tried, provider], images) : null;
    if (next) {
      sys(`${provider.charAt(0).toUpperCase() + provider.slice(1)} could not oblige; handing the matter to ${next.charAt(0).toUpperCase() + next.slice(1)}.`);
      await loadStatus();
      return run(message, { provider: next, fresh: true, label, show, workspace, images, routed: { reason: `${provider} failed, so ${next} took over` }, tried: [...tried, provider] });
    }
    if (hadError) { state.convo = false; setTimeout(() => setCore('idle'), 2500); resumeWake(); }
    else {
      // In a debrief, keep the conversation going hands-free while JARVIS is asking questions.
      const asking = state.convo && /\?\s*$/.test(plain(reply));
      if (state.convo && !asking) state.convo = false;
      (voiceStream && voiceStream.used ? voiceStream.finish(reply) : reply ? speak(reply) : Promise.resolve()).then(() => {
        if (asking && state.convo && !state.busy && !listening) toggleMic(); else resumeWake();
      });
      if (workspace === 'code') offerWorkshop(runStart);
    }
    loadTasks(); loadNotes(); loadStatus(); loadHealth(); loadHistory(); loadBook();
  }

  // ------------------------------------------------------------ team build: every AI builds together
  const ROLE_ICON = { Architect: '✎', Builder: '⚒', Reviewer: '⌕', Lead: '✓' };
  // attach = the id of a build already running on the server (after a reload or a dropped connection).
  async function runTeam(message, { label = '', show = '', reason = '', project = '', into = null, attach = null } = {}) {
    msgTarget = into;
    if (!into && state.view !== 'study') showView('study');
    stopSpeaking(); pauseWake();
    state.busy = true;
    $('#send').hidden = true; $('#stop').hidden = false;
    setCore('thinking', 'The team assembles…');
    const userLine = (lbl, text) => addMsg('user', `${(state.status?.user || 'YOU').toUpperCase()} · TEAM${lbl ? ' · ' + esc(lbl) : ''}`, esc(text));
    if (!attach) userLine(label, show || message);
    const box = addMsg('ai team', 'J.A.R.V.I.S. <span class="tag">— the whole staff at work</span>', `${reason ? `<div class="tool route"><b>Why</b>${esc(reason)}</div>` : ''}<div class="team-progress">Assembling the team…</div><div class="team-stages"></div><div class="swarm-final"><div class="who">The Result</div><div class="md cursor"><span class="thinking-dots">the architect is drawing up plans</span></div></div>`);
    const list = $('.team-stages', box), finalEl = $('.swarm-final .md', box);
    const cards = {};
    let result = null, hadError = false;
    // Live progress: which stage, how long it has run, and how long since it last produced output.
    const progEl = $('.team-progress', box);
    let teamStart = Date.now();
    let stopped = false;
    const mmss = (ms) => { const t = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
    const mins = (ms) => Math.round(ms / 60000);
    const order = () => $$('.agent-card.stage', list);
    const addCard = (st, beforeId) => {
      const c = document.createElement('div');
      c.className = 'agent-card stage waiting' + (st.fallback ? ' fallback' : '');
      c.innerHTML = `<div class="a-head"><i></i><b>${ROLE_ICON[st.role] || '•'} ${esc(st.role)}${st.fallback ? ' (stand-in)' : ''}</b><span class="who-eng">${esc(cap(st.agent))}</span><em>waiting</em></div><div class="a-tools"></div><div class="a-body md"></div>`;
      c.text = ''; c.role = st.role; c.agent = st.agent; cards[st.id] = c;
      const before = beforeId && cards[beforeId];
      if (before) list.insertBefore(c, before); else list.appendChild(c);
    };
    const tick = () => {
      const now = Date.now();
      const all = order(), live = all.filter((c) => c.classList.contains('working'));
      for (const c of live) {
        const elapsed = now - c.startedAt, quiet = c.quietMs + (now - c.quietAt);
        const stuck = c.stallMs && quiet > c.stallMs / 2;
        c.classList.toggle('quiet', !!stuck);
        $('em', c).textContent = stuck
          ? `quiet for ${mmss(quiet)} · stopped if silent ${mins(c.stallMs)} min`
          : `at work · ${mmss(elapsed)} of ${mins(c.limitMs)} min${quiet > 60000 ? ` · quiet ${mmss(quiet)}` : ''}`;
      }
      const done = all.filter((c) => c.classList.contains('ok') || c.classList.contains('failed')).length;
      const cur = live.length ? live.map((c) => `${c.role} (${cap(c.agent)})`).join(', ') : done === all.length && all.length ? 'finishing' : 'starting';
      const anyStuck = live.some((c) => c.classList.contains('quiet'));
      progEl.className = 'team-progress' + (anyStuck ? ' warn' : '');
      progEl.textContent = `Stage ${Math.min(done + 1, all.length || 1)} of ${all.length || '…'} · ${cur} · ${mmss(now - teamStart)} in total${anyStuck ? ' · no output lately, may be stuck' : ''}`;
    };
    const ticker = setInterval(tick, 1000);
    const ctrl = new AbortController();
    state.abort = ctrl;
    // The build runs on the server whatever happens to this page: if the stream drops, reconnect
    // and replay its progress. Only Belay stops it.
    let runId = attach, tries = 0, announced = false;
    for (;;) {
    try {
      const res = runId
        ? await fetch('/api/team/attach?id=' + encodeURIComponent(runId), { signal: ctrl.signal })
        : await fetch('/api/team', { method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': 'application/json', 'X-Jarvis': '1' }, body: JSON.stringify({ message, label: label || '', project: project || undefined }) });
      if (res.status === 409 && !runId) {
        const j = await res.json().catch(() => ({}));
        if (j.id) { runId = j.id; sys('A team build is already under way, sir; following that one instead.'); continue; }
      }
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      tries = 0;
      const reader = res.body.getReader(), dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
          const ev = (chunk.match(/^event: (.*)$/m) || [])[1];
          const line = (chunk.match(/^data: (.*)$/m) || [])[1];
          if (!ev || !line) continue;
          let d; try { d = JSON.parse(line); } catch (_) { continue; }
          if (ev === 'run') {
            runId = d.id; teamStart = d.startedAt || teamStart;
            store.set('teamRun', { id: d.id, seen: false });
            if (attach && !announced) { const u = userLine(d.label, d.request); box.before(u); }
            announced = true;
            if (d.replay) { list.innerHTML = ''; for (const k of Object.keys(cards)) delete cards[k]; } // rebuilt from the replay
          } else if (ev === 'team') {
            for (const st of d.stages) addCard(st);
            tick();
          } else if (ev === 'stage-add') {
            addCard(d.stage, d.before); tick();
          } else if (ev === 'stage') {
            const c = cards[d.id]; if (!c) continue;
            c.classList.remove('waiting', 'working', 'quiet'); c.classList.add(d.state === 'working' ? 'working' : d.state === 'done' ? 'ok' : 'failed');
            if (d.state === 'working') {
              Object.assign(c, { startedAt: d.startedAt || Date.now(), limitMs: d.limitMs, stallMs: d.stallMs, quietMs: 0, quietAt: Date.now() });
              setCore('thinking', { Architect: 'Drawing up plans…', Builder: 'Building…', Reviewer: 'Under review…', Lead: 'Final touches…' }[c.role] || 'Working…');
            } else if (d.state === 'done') {
              $('em', c).textContent = `done · ${mmss(d.elapsedMs || 0)}`;
            } else {
              c.classList.add('why-' + (d.why || 'empty'));
              $('em', c).textContent = { timeout: `⏱ timed out after ${mins(d.elapsedMs || 0)} min`, stalled: '⚠ stalled, stopped', error: '✗ failed', stopped: 'stopped', empty: '✗ no answer' }[d.why] || '✗ no answer';
              const explain = { timeout: `Ran out of its ${mins(c.limitMs || 0)}-minute limit.`, stalled: `Produced nothing for ${mins(c.stallMs || 0)} minutes, so it was stopped.`, error: 'The engine reported an error.', empty: 'The engine finished without answering.' }[d.why] || '';
              if (d.why !== 'stopped') $('.a-body', c).insertAdjacentHTML('beforeend', `<p class="a-err">${esc(explain)}${d.error && d.why === 'error' ? ' ' + esc(String(d.error).slice(0, 200)) : ''} The team carries on without it.</p>`);
            }
            tick();
          } else if (ev === 'stage-pulse') {
            const c = cards[d.id]; if (!c) continue;
            Object.assign(c, { startedAt: Date.now() - d.elapsedMs, limitMs: d.limitMs, stallMs: d.stallMs, quietMs: d.quietMs, quietAt: Date.now() });
            tick();
          } else if (ev === 'team-note') {
            const n = document.createElement('div');
            n.className = 'team-note ' + (d.level || 'info');
            n.textContent = (d.level === 'warn' ? '⚠ ' : '') + d.text;
            list.appendChild(n); scroll();
          } else if (ev === 'stage-ev') {
            const c = cards[d.id]; if (!c) continue;
            c.quietMs = 0; c.quietAt = Date.now();
            if (d.ev === 'text') { c.text += d.text; $('.a-body', c).innerHTML = md(c.text.length > 1400 ? '…' + c.text.slice(-1400) : c.text); }
            else if (d.ev === 'tool') { const t = document.createElement('div'); t.className = 'tool'; t.innerHTML = `<b>▸ ${esc(String(d.name).toUpperCase())}</b>${esc(d.detail || '')}`; const tl = $('.a-tools', c); tl.appendChild(t); while (tl.children.length > 4) tl.firstChild.remove(); }
            else if (d.ev === 'error') $('.a-body', c).insertAdjacentHTML('beforeend', `<p class="a-err">${esc(d.message)}</p>`);
            scroll();
          } else if (ev === 'project') {
            finalEl.innerHTML = `<span class="thinking-dots">building “${esc(d.name)}”</span>`;
          } else if (ev === 'team-done') {
            result = d;
            if (d.ok) finalEl.innerHTML = md(`**${d.project}**, built by the team in ${d.minutes} minute${d.minutes === 1 ? '' : 's'}.\n\n${d.summary}`);
            else { hadError = true; finalEl.innerHTML = `<p class="a-err">${esc(d.error || 'The team could not finish.')}</p>`; }
            scroll();
          }
        }
      }
      if (result) break;
    } catch (e) {
      if (e.name === 'AbortError') {
        stopped = true;
        if (runId) post('/api/team/stop', { id: runId }).catch(() => {});
        sys('Team build stopped.'); break;
      }
      if (!runId || /no longer on record/.test(e.message)) { hadError = true; addMsg('err', '', esc(e.message)); break; }
    }
    // The stream ended without a result: the connection dropped, the build carries on.
    if (++tries > 100) { hadError = true; addMsg('err', '', 'I have lost touch with the team build, sir. It may still be running: reload the page to reconnect.'); break; }
    progEl.className = 'team-progress warn';
    progEl.textContent = 'Connection lost. The team keeps working; reconnecting…';
    await new Promise((r) => setTimeout(r, 3000));
    if (ctrl.signal.aborted) { stopped = true; post('/api/team/stop', { id: runId }).catch(() => {}); sys('Team build stopped.'); break; }
    }
    clearInterval(ticker);
    if (runId && (result || stopped)) store.set('teamRun', { id: runId, seen: true });
    for (const c of order()) if (c.classList.contains('working')) { c.classList.remove('working', 'quiet'); c.classList.add('failed'); $('em', c).textContent = 'stopped'; }
    const failedN = order().filter((c) => c.classList.contains('failed')).length;
    progEl.className = 'team-progress' + (failedN ? ' warn' : '');
    progEl.textContent = `${stopped ? 'Stopped after' : 'Finished in'} ${mmss(Date.now() - teamStart)}${failedN ? ` · ${failedN} stage${failedN === 1 ? '' : 's'} did not answer` : ' · every stage answered'}`;
    finalEl.classList.remove('cursor');
    state.busy = false; state.abort = null;
    $('#send').hidden = false; $('#stop').hidden = true;
    setCore(hadError ? 'error' : 'idle');
    if (hadError) setTimeout(() => setCore('idle'), 2500);
    if (result && result.ok) {
      const proj = { name: result.project, web: result.web };
      state.lastProject = proj; workshopCard(proj);
      speak(`The team has finished ${result.project}, sir. It is ready to try, package or publish.`).then(resumeWake);
    } else resumeWake();
    msgTarget = null;
    if (into) loadWorkshop();
  }

  // ------------------------------------------------------------ the workshop: try, package, share
  const FILE_ICON = { docx: 'W', doc: 'W', pdf: 'PDF', xlsx: 'X', csv: 'CSV', pptx: 'P', md: 'MD', html: '◇', app: '▶', png: '▣', jpg: '▣', svg: '▣', zip: 'ZIP', txt: 'T' };
  function deliverCard(d) {
    const el = document.createElement('div');
    el.className = 'deliverables';
    const files = d.files.filter((f) => !/^00 Contents\.md$/i.test(f.path));
    const kb = (n) => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
    el.innerHTML = `<div class="dv-head"><b>📁 ${esc(d.folder)}</b><em>${files.length} file${files.length === 1 ? '' : 's'} in ${esc(d.location.replace(/^\/Users\/[^/]+/, '~'))}</em></div>
      <ul class="dv-files">${files.map((f, i) => `<li data-i="${i}" title="Open ${esc(f.path)}"><i class="dv-ico k-${esc(f.kind)}">${FILE_ICON[f.kind] || '•'}</i><span>${esc(f.path)}</span><small>${f.kind === 'app' ? 'app · open index.html' : kb(f.size)}</small></li>`).join('') || '<li class="empty">No files were made.</li>'}</ul>
      <div class="dv-actions"><button class="mini" data-a="reveal">Open the folder</button><button class="mini" data-a="zip">⤓ Zip it all</button>${files.some((f) => /^00 Contents/i.test(f.path)) || d.files.some((f) => /^00 Contents/i.test(f.path)) ? '<button class="mini" data-a="contents">Contents</button>' : ''}</div>`;
    $$('.dv-files li[data-i]', el).forEach((li) => li.onclick = () => {
      const f = files[li.dataset.i];
      post('/api/deliver', { action: 'open', folder: d.folder, file: f.kind === 'app' ? f.path + '/index.html' : f.path }).catch((e) => toast(e.message, true));
    });
    $$('.dv-actions button', el).forEach((b) => b.onclick = async () => {
      try {
        if (b.dataset.a === 'contents') return post('/api/deliver', { action: 'open', folder: d.folder, file: '00 Contents.md' });
        const r = await post('/api/deliver', { action: b.dataset.a, folder: d.folder });
        if (r.zip) toast(`Zipped: ${r.zip}`);
      } catch (e) { toast(e.message, true); }
    });
    return el;
  }
  async function showDeliverables() {
    let r; try { r = await api('/api/deliverables/list'); } catch (e) { return toast(e.message, true); }
    if (!r.folders.length) return sys(`No deliverables yet. Ask for finished files, e.g. “make me a CV, a cover letter and an interview prep sheet as Word and PDF”. They go into ${r.location.replace(/^\/Users\/[^/]+/, '~')}.`);
    const d = addMsg('sys', '', `<b>Your deliverables</b> (newest first), in ${esc(r.location.replace(/^\/Users\/[^/]+/, '~'))}:<ul class="dv-folders">${r.folders.map((f, i) => `<li><a href="#" data-i="${i}">📁 ${esc(f.folder)}</a> <small>${ago(f.modified)}</small></li>`).join('')}</ul>`);
    $$('a[data-i]', d).forEach((a) => a.onclick = async (e) => {
      e.preventDefault();
      try { const list = await api('/api/deliverables?folder=' + encodeURIComponent(r.folders[a.dataset.i].folder)); state.deliverFolder = list.folder; con.appendChild(deliverCard(list)); scroll(); } catch (err) { toast(err.message, true); }
    });
  }

  async function offerWorkshop(since) {
    let list;
    try { list = await api('/api/projects'); } catch (_) { return; }
    const proj = list.find((p) => p.modified >= since - 5000);
    if (proj) { state.lastProject = proj; workshopCard(proj); }
  }
  function workshopCard(proj) {
    const port = state.status?.previewPort || 7778;
    const d = addMsg('sys workshop', '', `<b class="ws-name">${esc(proj.name)}</b>
      ${proj.web ? `<a class="mini" href="http://localhost:${port}/p/${encodeURIComponent(proj.name)}/" target="_blank" rel="noopener">▶ Try it</a>` : ''}
      ${proj.web ? '<button class="mini" data-act="single" title="One .html file anyone can open">⤓ Single file</button>' : ''}
      <button class="mini" data-act="zip" title="Clean .zip without dependencies or secrets">⤓ Package for sharing</button>
      <button class="mini" data-act="finder">Show in Finder</button>
      <button class="mini" data-act="publish" title="Public GitHub repository${proj.web ? ' plus a web link (GitHub Pages)' : ''}">🌐 Publish link</button>
      <button class="mini" data-act="polish" title="The whole team reviews and improves it">⚒ Polish with the team</button>`);
    $$('button', d).forEach((b) => b.onclick = () => {
      if (b.dataset.act === 'polish') {
        if (state.busy) return toast('Still working on the last request', true);
        const what = prompt(`What should the team improve in “${proj.name}”?`, 'Review it end to end and polish it: fix bugs, tighten the design, improve accessibility and mobile use.');
        if (what === null) return;
        return runTeam(`Improve ${proj.name}: ${what}`, { project: proj.name, label: 'POLISH' });
      }
      if (b.dataset.act === 'finder') return post('/api/reveal', { name: proj.name }).catch((e) => toast(e.message, true));
      if (b.dataset.act === 'publish') return publishProj(proj, b);
      shareProj(proj, b.dataset.act === 'single');
    });
  }
  async function publishProj(proj, btn) {
    if (!confirm(`Publish “${proj.name}” publicly on GitHub?\n\nAnyone with the link will be able to see its code${proj.web ? ' and use the app' : ''}. You can delete the repository on github.com at any time.`)) return;
    btn.disabled = true; btn.textContent = 'Publishing…';
    try {
      const r = await post('/api/publish', { name: proj.name });
      const link = r.pages || r.repo;
      const d = addMsg('sys', '', `Published, sir. ${r.pages ? `Share this link: <a href="${esc(r.pages)}" target="_blank" rel="noopener">${esc(r.pages)}</a> (GitHub takes a minute or two to switch it on the first time). ` : ''}Code: <a href="${esc(r.repo)}" target="_blank" rel="noopener">${esc(r.repo)}</a> <button class="mini">Copy link</button>`);
      $('button', d).onclick = () => navigator.clipboard.writeText(link).then(() => toast('Link copied, sir.'));
      btn.textContent = '🌐 Published';
      speak('Published, sir. The link is ready to share.');
    } catch (e) { btn.disabled = false; btn.textContent = '🌐 Publish link'; toast(e.message, true); }
  }
  async function shareProj(proj, single = false) {
    try {
      const r = await post('/api/share', { name: proj.name, single });
      const a = document.createElement('a'); a.href = r.url; a.download = r.fileName; document.body.appendChild(a); a.click(); a.remove();
      const d = addMsg('sys', '', `Packed and ready to send: <b>${esc(r.fileName)}</b>${r.size ? ` (${Math.max(1, Math.round(r.size / 1024))} KB)` : ''}, now in your downloads and in <i>JARVIS-Code/_shared</i>. ${single ? 'Anyone can open it in a browser.' : 'Dependencies and secrets are left out; the README explains how to run it.'} <button class="mini">Show in Finder</button>`);
      $('button', d).onclick = () => post('/api/reveal', { file: r.fileName }).catch((e) => toast(e.message, true));
      toast('Packed for sharing, sir.');
    } catch (e) { toast(e.message, true); }
  }
  async function showWorkshop() {
    let list;
    try { list = await api('/api/projects'); } catch (e) { return toast(e.message, true); }
    if (!list.length) return sys('The workshop is empty, sir. Ask me to build something: a game, a tool, a website…');
    sys(`The workshop holds ${list.length} project${list.length === 1 ? '' : 's'}:`);
    list.slice(0, 8).forEach(workshopCard);
  }

  // ------------------------------------------------------------ swarm: every AI answers, Claude merges
  // attach = the id of a council still sitting on the server (after a reload or dropped connection).
  async function runSwarm(message, { label = '', show = '', reason = '', attach = null } = {}) {
    if (state.view && state.view !== 'study') showView('study');
    stopSpeaking(); pauseWake();
    state.busy = true;
    $('#send').hidden = true; $('#stop').hidden = false;
    setCore('thinking', 'The council convenes…');
    const userLine = (lbl, text) => addMsg('user', `${(state.status?.user || 'YOU').toUpperCase()} · COUNCIL${lbl ? ' · ' + esc(lbl) : ''}`, esc(text));
    if (!attach) userLine(label, show || message);
    const box = addMsg('ai swarm', 'J.A.R.V.I.S. <span class="tag">— the council</span>', '<div class="swarm-grid"></div><div class="swarm-final"><div class="who">The Verdict</div><div class="md cursor"><span class="thinking-dots">the council deliberates</span></div></div>');
    if (reason) $('.swarm-grid', box).insertAdjacentHTML('beforebegin', `<div class="tool route"><b>Why</b>${esc(reason)}</div>`);
    const grid = $('.swarm-grid', box), finalEl = $('.swarm-final .md', box), finalWho = $('.swarm-final .who', box);
    const cards = {};
    let final = '', hadError = false, finished = false, stopped = false;
    const card = (agent) => cards[agent] || (cards[agent] = (() => {
      const c = document.createElement('div');
      c.className = 'agent-card working';
      c.innerHTML = `<div class="a-head"><i></i><b>${esc(agent.toUpperCase())}</b><em>considering</em></div><div class="a-tools"></div><div class="a-body md"></div>`;
      c.text = ''; grid.appendChild(c); return c;
    })());
    const ctrl = new AbortController();
    state.abort = ctrl;
    // The council sits on the server: if the stream drops, reconnect and replay. Only Belay dismisses it.
    let runId = attach, tries = 0, announced = false;
    for (;;) {
    try {
      const res = runId
        ? await fetch('/api/swarm/attach?id=' + encodeURIComponent(runId), { signal: ctrl.signal })
        : await fetch('/api/swarm', {
          method: 'POST', signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json', 'X-Jarvis': '1' },
          body: JSON.stringify({ message, label: show || message }),
        });
      if (res.status === 409 && !runId) {
        const j = await res.json().catch(() => ({}));
        if (j.id) { runId = j.id; sys('The council is already sitting on another question, sir; following that one.'); continue; }
      }
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      tries = 0;
      const reader = res.body.getReader(), dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
          const ev = (chunk.match(/^event: (.*)$/m) || [])[1];
          const line = (chunk.match(/^data: (.*)$/m) || [])[1];
          if (!ev || !line) continue;
          let d; try { d = JSON.parse(line); } catch (_) { continue; }
          if (ev === 'run') {
            runId = d.id;
            store.set('swarmRun', { id: d.id, seen: false });
            if (attach && !announced) box.before(userLine('', d.label || d.request));
            announced = true;
            if (d.replay) { grid.innerHTML = ''; for (const k of Object.keys(cards)) delete cards[k]; final = ''; finalEl.innerHTML = '<span class="thinking-dots">the council deliberates</span>'; }
          } else if (ev === 'done') { finished = true; }
          else if (ev === 'swarm') { d.agents.forEach(card); finalWho.textContent = `The Verdict · weighed by ${d.judge.charAt(0).toUpperCase() + d.judge.slice(1)}`; }
          else if (ev === 'agent') {
            const c = card(d.agent);
            if (d.ev === 'text') { c.text += d.text; $('.a-body', c).innerHTML = md(c.text); $('em', c).textContent = 'speaking'; }
            else if (d.ev === 'tool') { const t = document.createElement('div'); t.className = 'tool'; t.innerHTML = `<b>▸ ${esc(String(d.name).toUpperCase())}</b>${esc(d.detail || '')}`; $('.a-tools', c).appendChild(t); }
            else if (d.ev === 'error') { $('.a-body', c).innerHTML += `<p class="a-err">${esc(d.message)}</p>`; }
            scroll();
          } else if (ev === 'agent-done') {
            const c = card(d.agent);
            c.classList.remove('working'); c.classList.add(d.ok ? 'ok' : 'failed');
            $('em', c).textContent = d.ok ? 'concluded' : 'absent';
            if (!d.ok && d.error && !c.text) $('.a-body', c).innerHTML = `<p class="a-err">${esc(d.error.slice(0, 200))}</p>`;
          } else if (ev === 'judge') { setCore('thinking', 'Weighing the counsel…'); finalEl.innerHTML = `<span class="thinking-dots">${esc(d.agent)} merging answers</span>`; }
          else if (ev === 'final') {
            if (d.ev === 'text') { final += d.text; finalEl.innerHTML = md(final); }
            else if (d.ev === 'error') { hadError = true; finalEl.innerHTML = `<p class="a-err">${esc(d.message)}</p>`; }
            scroll();
          }
        }
      }
      if (finished) break;
    } catch (e) {
      if (e.name === 'AbortError') {
        stopped = true;
        if (runId) post('/api/swarm/stop', { id: runId }).catch(() => {});
        sys('Council dismissed.'); break;
      }
      if (!runId || /no longer on record/.test(e.message)) { hadError = true; addMsg('err', '', esc(e.message)); break; }
    }
    // The stream ended early: the connection dropped, the council carries on.
    if (++tries > 60) { hadError = true; addMsg('err', '', 'I have lost touch with the council, sir. Reload the page to reconnect.'); break; }
    finalEl.innerHTML = '<span class="thinking-dots">connection lost; the council carries on, reconnecting</span>';
    await new Promise((r) => setTimeout(r, 3000));
    if (ctrl.signal.aborted) { stopped = true; post('/api/swarm/stop', { id: runId }).catch(() => {}); sys('Council dismissed.'); break; }
    }
    if (runId && (finished || stopped)) store.set('swarmRun', { id: runId, seen: true });
    finalEl.classList.remove('cursor');
    state.busy = false; state.abort = null;
    $('#send').hidden = false; $('#stop').hidden = true;
    setCore(hadError ? 'error' : 'idle');
    if (hadError) setTimeout(() => setCore('idle'), 2500);
    (final && !stopped ? speak(final) : Promise.resolve()).then(resumeWake);
  }

  // ------------------------------------------------------------ document review
  // Pick or drop a .docx (or PDF, RTF, ODT, text). It waits above the input as an attachment;
  // Proceed sends it for review with whatever you typed as the brief.
  async function uploadDoc(file) {
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) return toast('That file is over 25 MB, sir.', true);
    toast('Receiving “' + file.name + '”…');
    try {
      const res = await fetch('/api/upload', { method: 'POST', headers: { 'X-Jarvis': '1', 'X-Filename': encodeURIComponent(file.name), 'Content-Type': 'application/octet-stream' }, body: file });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || res.statusText);
      state.attachment = d;
      const a = $('#attachment');
      if (d.kind === 'image') {
        const url = URL.createObjectURL(file);
        a.innerHTML = `<img class="att-thumb" src="${url}" alt=""><b>${esc(d.name)}</b><em>image</em><button type="button" class="mini" title="Remove">Remove</button>`;
        a.hidden = false;
        $('button', a).onclick = clearAttachment;
        $('#cmd').placeholder = 'What shall I do with this image? (e.g. “what is this?”, “build this design”)';
        $('#cmd').focus();
        return;
      }
      a.innerHTML = `<span class="att-ico">✒</span><b>${esc(d.name)}</b><em>${d.words ? d.words.toLocaleString('en-GB') + ' words · ' + d.paragraphs + ' paragraphs' : 'PDF, read by Claude'}</em><button type="button" class="mini" title="Remove">Remove</button>`;
      a.hidden = false;
      $('button', a).onclick = clearAttachment;
      sys(`Received “${d.name}”. Add any brief, word limit, referencing style or focus in the box, then press Proceed, or simply press Proceed and I shall check everything.`);
      $('#cmd').placeholder = 'Brief, word limit, referencing style… (optional)';
      $('#cmd').focus();
    } catch (e) { toast(e.message, true); }
  }
  function clearAttachment() {
    state.attachment = null; $('#attachment').hidden = true; $('#attachment').innerHTML = '';
    $('#cmd').placeholder = 'How may I be of service, sir?  (⌘K)';
  }
  async function reviewDoc(att, notes) {
    const swarm = state.provider === 'swarm';
    let r;
    try { r = await post('/api/review', { id: att.id, notes, swarm }); } catch (e) { return toast(e.message, true); }
    clearAttachment();
    state.lastDoc = { id: att.id, name: att.name, pdf: !!r.pdf };
    if (swarm && !r.pdf) await runSwarm(r.prompt, { label: r.label, show: r.show });
    else {
      let engine = state.provider === 'auto' || state.provider === 'swarm' ? 'claude' : state.provider;
      if (r.pdf && engine !== 'claude') { engine = 'claude'; sys('PDFs are read by Claude, so I have handed this one to him.'); }
      await run(r.prompt, { provider: engine, label: r.label, show: r.show });
    }
    if (!r.pdf) offerCorrection(state.lastDoc);
  }
  function offerCorrection(doc) {
    const d = addMsg('sys offer', '', `Shall I correct “${esc(doc.name)}” and hand you back the Word file? <button class="mini">✒ Correct it &amp; return the .docx</button>`);
    $('button', d).onclick = () => { d.remove(); correctDoc(doc, ''); };
  }

  // Apply the corrections inside the Word file and offer it back (clean + tracked changes).
  async function correctDoc(doc, notes) {
    if (state.busy) return toast('Still working on the last request', true);
    if (doc.pdf) return addMsg('err', '', 'A PDF cannot be edited in place, sir. Send me the Word version and I shall correct that.');
    stopSpeaking(); pauseWake();
    state.busy = true; $('#send').hidden = true;
    setCore('thinking', 'Taking up the pen…');
    addMsg('user', `${(state.status?.user || 'YOU').toUpperCase()} · CORRECTIONS`, esc(`Please correct “${doc.name}” and give me the Word file${notes ? ` — ${notes}` : ''}.`));
    const box = addMsg('ai', 'J.A.R.V.I.S. <span class="tag">— with the red pen</span>', '<div class="md cursor"><span class="thinking-dots">correcting, line by line</span></div>');
    const out = $('.md', box);
    let spoken = '';
    try {
      const r = await post('/api/correct', { id: doc.id, notes });
      const n = r.applied.length;
      const byType = {};
      r.applied.forEach((c) => { byType[c.type || 'other'] = (byType[c.type || 'other'] || 0) + 1; });
      const kinds = Object.entries(byType).map(([k, v]) => `${v} ${k}`).join(', ');
      const lines = [
        `**${n} correction${n === 1 ? '' : 's'} made** to “${r.name}”${kinds ? ` (${kinds})` : ''}. Your formatting is untouched.`,
        r.summary ? r.summary : '',
        '',
        ...r.applied.slice(0, 12).map((c) => `- ¶${c.para}: “${c.find}” → ${c.replace ? `“${c.replace}”` : '*(removed)*'}${c.why ? ` — ${c.why}` : ''}`),
        r.applied.length > 12 ? `- …and ${r.applied.length - 12} more, all marked in the tracked-changes copy.` : '',
        r.skipped.length ? `\n${r.skipped.length} edit${r.skipped.length === 1 ? '' : 's'} could not be placed automatically (the text sits across a link or field):\n` + r.skipped.slice(0, 6).map((c) => `- ¶${c.para}: “${c.find}” → “${c.replace}”`).join('\n') : '',
        r.manual.length ? '\n**Still for you, sir:**\n' + r.manual.map((m) => `- ${m}`).join('\n') : '',
      ].filter((x) => x !== '').join('\n');
      out.innerHTML = md(lines) + `<div class="downloads"><a class="dl primary" href="${r.downloads.clean.url}" download="${esc(r.downloads.clean.name)}">⤓ ${esc(r.downloads.clean.name)}</a><a class="dl" href="${r.downloads.tracked.url}" download="${esc(r.downloads.tracked.name)}">⤓ ${esc(r.downloads.tracked.name)}</a></div>`;
      // Hand over the corrected copy straight away; the tracked-changes copy is one click away.
      const a = document.createElement('a'); a.href = r.downloads.clean.url; a.download = r.downloads.clean.name; document.body.appendChild(a); a.click(); a.remove();
      spoken = `I have made ${n} correction${n === 1 ? '' : 's'}, sir. The corrected document is in your downloads, with a tracked-changes copy beside it if you wish to inspect my work.${r.manual.length ? ` There ${r.manual.length === 1 ? 'is one matter' : 'are ' + r.manual.length + ' matters'} I have left for you.` : ''}`;
      setCore('idle');
    } catch (e) {
      out.innerHTML = ''; addMsg('err', '', esc(e.message)); setCore('error'); setTimeout(() => setCore('idle'), 2500);
    }
    out.classList.remove('cursor');
    state.busy = false; $('#send').hidden = false; scroll();
    (spoken ? speak(spoken) : Promise.resolve()).then(resumeWake);
  }
  // Paste a screenshot straight into the command line.
  $('#cmd').addEventListener('paste', (e) => {
    const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'));
    if (!f) return;
    e.preventDefault();
    const ext = (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
    uploadDoc(new File([f], f.name && f.name !== 'image.png' ? f.name : `screenshot-${Date.now()}.${ext}`, { type: f.type }));
  });
  $('#doc-input').addEventListener('change', (e) => { uploadDoc(e.target.files[0]); e.target.value = ''; });
  const studyPanel = $('#study-panel');
  ['dragenter', 'dragover'].forEach((ev) => studyPanel.addEventListener(ev, (e) => {
    if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
    e.preventDefault(); studyPanel.classList.add('dropping');
  }));
  ['dragleave', 'drop'].forEach((ev) => studyPanel.addEventListener(ev, (e) => {
    if (ev === 'dragleave' && studyPanel.contains(e.relatedTarget)) return;
    studyPanel.classList.remove('dropping');
  }));
  studyPanel.addEventListener('drop', (e) => { e.preventDefault(); uploadDoc(e.dataTransfer.files[0]); });
  // A file dropped anywhere else should not make the browser navigate away.
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => { if (!studyPanel.contains(e.target)) e.preventDefault(); });

  // ↑ / ↓ recall earlier commands, like a terminal.
  state.cmdHist = store.get('cmdHist', []); state.histPos = -1;
  $('#cmd').addEventListener('keydown', (e) => {
    if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || !state.cmdHist.length) return;
    const el = $('#cmd');
    if (e.key === 'ArrowUp' && state.histPos === -1 && el.value) return; // do not clobber a draft
    e.preventDefault();
    state.histPos = e.key === 'ArrowUp' ? Math.min(state.cmdHist.length - 1, state.histPos + 1) : state.histPos - 1;
    el.value = state.histPos < 0 ? '' : state.cmdHist[state.cmdHist.length - 1 - state.histPos];
    if (state.histPos < 0) state.histPos = -1;
  });
  function showHelp() {
    addMsg('sys help', '', md([
      '**At your service. A few things I can do, sir:**',
      '- **Ask anything.** ✦ Auto picks the right mind: Claude, Codex, Gemini or Grok, the ⚜ Council for weighty decisions, or the ⚒ Team to build an app.',
      '- **Finished files:** “plan my Lisbon offsite and give me everything I need”: Word, PDF, spreadsheets, slides and shareable apps, all in one folder (see 📁 Deliverables).',
      '- **Build programs:** “build me a budgeting app”. Find them in ⚒ The Workshop to try, package or publish.',
      '- **Documents and pictures:** drop a .docx/PDF to have it checked and corrected; drop or paste a screenshot (⌘V) and ask about it.',
      '- **Remember:** “remember that I prefer morning meetings”. See it under *The Butler\'s Book → Memory*.',
      '- **Routines:** “every weekday at 8:30 give me the market news”. Listed under *Routines*.',
      '- **Calendar and music:** “what\'s on tomorrow?”, “book lunch with Sam Friday at 1”, “play some jazz”.',
      '- **Roll Call** checks every engine is signed in; **Ledger** shows who did the work.',
      '',
      'Keys: **⌘K** focus · **⌘J** speak · **↑/↓** previous commands · **Esc** stop · say **“Jarvis…”** with the wake word on.',
    ].join('\n')));
  }

  $('#cmd-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('#cmd').value;
    $('#cmd').value = '';
    if (v.trim()) { state.cmdHist = [...state.cmdHist.filter((x) => x !== v.trim()), v.trim()].slice(-50); store.set('cmdHist', state.cmdHist); }
    state.histPos = -1;
    if (/^\s*(help|\?|what can you do\??)\s*$/i.test(v) && !state.attachment) return showHelp();
    if (state.focus && /^\s*(stop|end|cancel)( the)? focus( session)?\s*[.!]?\s*$/i.test(v)) return endFocus(false);
    const fm = v.match(/^\s*(?:start (?:a )?)?focus(?: session)?(?: for)? (\d{1,3})\s*(?:min(?:ute)?s?)?(?: (?:on|for) (.+))?$/i);
    if (fm) return startFocus(Number(fm[1]), (fm[2] || '').trim());
    const wantsFix = /\b(correct|fix|apply|repair|proofread)\b/i.test(v);
    if (state.attachment?.kind === 'image') {
      if (state.busy) return toast('Still working on the last request', true);
      const att = state.attachment; clearAttachment();
      return run(v.trim() || 'What is in this image? Describe it briefly and tell me anything useful.', { images: [att.id], show: `${v.trim() || 'What is in this image?'}  🖼 ${att.name}` });
    }
    if (state.attachment) {
      if (state.busy) return toast('Still working on the last request', true);
      // "correct it" with a fresh upload goes straight to the red pen; anything else is a review.
      if (wantsFix && !/\breview\b/i.test(v)) { const att = state.attachment; clearAttachment(); state.lastDoc = { id: att.id, name: att.name, pdf: att.ext === '.pdf' }; return correctDoc(state.lastDoc, v); }
      return reviewDoc(state.attachment, v);
    }
    if (state.lastProject && /\b(publish|github|put (it )?online|public link)\b/i.test(v) && v.length < 80) { const b = document.createElement('button'); return publishProj(state.lastProject, b); }
    if (state.lastProject && /\b(share|package|zip|send|export)\b/i.test(v) && /\b(it|this|that|project|app|game|program|tool|site)\b/i.test(v) && v.length < 80) return shareProj(state.lastProject, /\b(single|html|one file)\b/i.test(v));
    if (state.lastDoc && wantsFix && /\b(it|them|this|that|mistakes|errors|document|docx|essay|file|report|corrections|word)\b/i.test(v)) return correctDoc(state.lastDoc, v);
    run(v);
  });
  $('#stop').addEventListener('click', () => state.abort && state.abort.abort());

  // ------------------------------------------------------------ voice out
  // Neural voice from the local server (Kokoro / macOS), played through a
  // Web Audio "AI" chain. The core pulses with the real speech level.
  // Falls back to the browser's own British voice if the server can't speak.
  const voiceCfg = () => state.status?.tts || { engine: 'browser', voices: [] };
  let actx = null, chain = null, speakToken = 0, currentSrc = null, meterRaf = 0;

  function audio() {
    if (actx) { if (actx.state === 'suspended') actx.resume(); return actx; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    actx = new AC();
    const c = actx;
    const input = c.createGain();
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 85;
    const warm = c.createBiquadFilter(); warm.type = 'lowshelf'; warm.frequency.value = 220; warm.gain.value = 2.5;
    const presence = c.createBiquadFilter(); presence.type = 'peaking'; presence.frequency.value = 3200; presence.Q.value = 0.9; presence.gain.value = 3;
    const air = c.createBiquadFilter(); air.type = 'highshelf'; air.frequency.value = 9000; air.gain.value = -2;
    // metallic sheen: very short modulated delay (gentle flanger)
    const fl = c.createDelay(0.05); fl.delayTime.value = 0.006;
    const flFb = c.createGain(); flFb.gain.value = 0.32;
    const flWet = c.createGain(); flWet.gain.value = 0.22;
    const lfo = c.createOscillator(); lfo.frequency.value = 0.35;
    const lfoAmt = c.createGain(); lfoAmt.gain.value = 0.0018;
    lfo.connect(lfoAmt).connect(fl.delayTime); lfo.start();
    // small "suit interior" room
    const room = c.createDelay(0.2); room.delayTime.value = 0.038;
    const roomFb = c.createGain(); roomFb.gain.value = 0.18;
    const roomLp = c.createBiquadFilter(); roomLp.type = 'lowpass'; roomLp.frequency.value = 4200;
    const roomWet = c.createGain(); roomWet.gain.value = 0.1;
    const dry = c.createGain();
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -20; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.2;
    const out = c.createGain(); out.gain.value = 1.15;
    const analyser = c.createAnalyser(); analyser.fftSize = 1024;

    input.connect(hp).connect(warm).connect(presence).connect(air);
    air.connect(dry).connect(comp);
    air.connect(fl); fl.connect(flFb).connect(fl); fl.connect(flWet).connect(comp);
    air.connect(room); room.connect(roomLp).connect(roomFb).connect(room); roomLp.connect(roomWet).connect(comp);
    comp.connect(out).connect(analyser).connect(c.destination);
    chain = { input, flWet, roomWet, dry, analyser };
    applyFx();
    return c;
  }
  function applyFx() {
    if (!chain) return;
    const on = state.fx;
    chain.flWet.gain.value = on ? 0.22 : 0;
    chain.roomWet.gain.value = on ? 0.1 : 0;
  }

  function startMeter() {
    cancelAnimationFrame(meterRaf);
    const core = $('#core');
    const buf = new Float32Array(chain.analyser.fftSize);
    let smooth = 0;
    const tick = () => {
      chain.analyser.getFloatTimeDomainData(buf);
      let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      smooth = smooth * 0.6 + Math.min(1, rms * 5) * 0.4;
      core.style.setProperty('--lvl', smooth.toFixed(3));
      meterRaf = requestAnimationFrame(tick);
    };
    tick();
  }
  function stopMeter() { cancelAnimationFrame(meterRaf); $('#core').style.setProperty('--lvl', '0'); }

  function chunkText(t) {
    const sentences = t.match(/[^.!?;:]+[.!?;:]+["')\]]*|[^.!?;:]+$/g) || [t];
    const chunks = []; let cur = '';
    for (let s of sentences) {
      s = s.trim(); if (!s) continue;
      if ((cur + ' ' + s).length > 220 && cur) { chunks.push(cur); cur = s; } else cur = cur ? cur + ' ' + s : s;
    }
    if (cur) chunks.push(cur);
    return chunks;
  }

  async function fetchVoice(text) {
    const res = await fetch('/api/tts', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Jarvis': '1' },
      body: JSON.stringify({ text, voice: state.voiceId || undefined }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'voice failed');
    return actx.decodeAudioData(await res.arrayBuffer());
  }

  function stopSpeaking() {
    speakToken++;
    try { currentSrc && currentSrc.stop(); } catch (_) {}
    currentSrc = null;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    stopMeter();
    if (!state.busy && $('#core').classList.contains('speaking')) setCore('idle');
  }

  async function speak(text, { force = false } = {}) {
    if (!state.voice && !force) return;
    stopSpeaking();
    let t = plain(text);
    if (!t) return;
    if (t.length > 900) t = t.slice(0, 900).replace(/[^.!?]*$/, '') + ' The full details are on screen, sir.';
    if (voiceCfg().engine === 'browser' || state.voiceId === 'browser' || !audio()) return browserSpeak(t);
    const token = speakToken;
    const chunks = chunkText(t);
    try {
      let next = fetchVoice(chunks[0]);
      for (let i = 0; i < chunks.length; i++) {
        const buf = await next;
        if (token !== speakToken) return;
        if (i + 1 < chunks.length) next = fetchVoice(chunks[i + 1]);
        await new Promise((resolve) => {
          const src = actx.createBufferSource();
          src.buffer = buf; src.connect(chain.input);
          src.onended = resolve; currentSrc = src;
          if (i === 0) { setCore('speaking'); startMeter(); }
          src.start();
        });
        if (token !== speakToken) return;
      }
    } catch (e) {
      if (token !== speakToken) return;
      console.warn('Local voice failed, using browser voice:', e);
      return browserSpeak(t);
    }
    if (token === speakToken) { stopMeter(); if (!state.busy) setCore('idle'); }
  }

  // Speak a reply while it is still streaming in: each finished sentence is sent to the voice
  // engine at once and played in order. Returns null when the neural voice is not in use.
  function speechStream() {
    if (!state.voice || voiceCfg().engine === 'browser' || state.voiceId === 'browser' || !audio()) return null;
    const token = speakToken;
    const LIMIT = 900;
    let done = 0, total = 0, started = false, playing = Promise.resolve();
    const enqueue = (text) => {
      for (const chunk of chunkText(text)) {
        const buf = fetchVoice(chunk); buf.catch(() => {});
        playing = playing.then(async () => {
          if (token !== speakToken) return;
          let b; try { b = await buf; } catch (_) { return; }
          if (token !== speakToken) return;
          await new Promise((resolve) => {
            const src = actx.createBufferSource();
            src.buffer = b; src.connect(chain.input);
            src.onended = resolve; currentSrc = src;
            if (!started) { started = true; setCore('speaking'); startMeter(); }
            src.start();
          });
        });
      }
    };
    return {
      get used() { return done > 0; },
      feed(full) {
        if (token !== speakToken || total >= LIMIT) return;
        if ((full.match(/```/g) || []).length % 2) return; // inside a code block: wait for it to close
        if (/\[[^\]]*$|\]\([^)]*$/.test(full)) return; // half-written link
        const rest = plain(full).slice(done);
        // Speak up to the last finished sentence (one followed by a space or new line).
        const re = /[.!?]["')\]]*\s/g; let end = -1, mm;
        while ((mm = re.exec(rest))) end = mm.index + mm[0].length;
        if (end < 0 || rest.slice(0, end).trim().length < 60) return; // wait for a decent phrase
        enqueue(rest.slice(0, end).trim()); done += end; total += end;
      },
      finish(full) {
        if (token === speakToken) {
          const rest = plain(full).slice(done).trim();
          if (total >= LIMIT) enqueue('The full details are on screen, sir.');
          else if (rest) enqueue(rest.length + total > LIMIT ? rest.slice(0, LIMIT - total).replace(/[^.!?]*$/, '') + ' The full details are on screen, sir.' : rest);
        }
        return playing.then(() => { if (token === speakToken) { stopMeter(); if (!state.busy) setCore('idle'); } });
      },
    };
  }

  let bVoice = null;
  function pickBrowserVoice() {
    const vs = speechSynthesis.getVoices();
    bVoice = vs.find((v) => /Daniel/.test(v.name) && /en-GB/.test(v.lang)) || vs.find((v) => /en-GB/.test(v.lang)) || vs.find((v) => /^en/.test(v.lang)) || null;
  }
  if ('speechSynthesis' in window) { pickBrowserVoice(); speechSynthesis.onvoiceschanged = pickBrowserVoice; }
  function browserSpeak(t) {
    if (!('speechSynthesis' in window)) return Promise.resolve();
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(t);
      if (bVoice) u.voice = bVoice;
      u.rate = 1.0; u.pitch = 0.85;
      u.onstart = () => setCore('speaking');
      u.onend = u.onerror = () => { if (!state.busy) setCore('idle'); resolve(); };
      speechSynthesis.speak(u);
    });
  }

  // voice picker + FX toggle
  function renderVoicePicker() {
    const sel = $('#voice-select');
    const cfg = voiceCfg();
    const opts = [...(cfg.voices || []), { id: 'browser', label: 'Browser voice (basic)' }];
    if (!state.voiceId || !opts.some((o) => o.id === state.voiceId)) state.voiceId = cfg.voices?.length ? cfg.voice : 'browser';
    sel.innerHTML = opts.map((o) => `<option value="${esc(o.id)}"${o.id === state.voiceId ? ' selected' : ''}>${esc(o.label)}</option>`).join('');
  }
  $('#voice-select').addEventListener('change', (e) => {
    state.voiceId = e.target.value; store.set('voiceId', state.voiceId);
    speak('Voice calibrated. How do I sound, sir?', { force: true });
  });
  function setFxBtn() { $('#fx-toggle').textContent = 'Acoustics: ' + (state.fx ? 'on' : 'off'); $('#fx-toggle').classList.toggle('active', state.fx); }
  $('#fx-toggle').addEventListener('click', () => {
    state.fx = !state.fx; store.set('fx', state.fx); setFxBtn(); applyFx();
    speak(state.fx ? 'Suit acoustics engaged.' : 'Clean signal.', { force: true });
  });
  // Browsers only allow audio after a click/keypress: unlock on first interaction.
  ['pointerdown', 'keydown'].forEach((ev) => addEventListener(ev, () => audio(), { once: true, capture: true }));

  // ------------------------------------------------------------ voice in
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null, listening = false;
  function toggleMic() {
    if (!SR) return toast('Voice input needs Chrome, Edge or Safari', true);
    if (listening) { rec.stop(); return; }
    stopSpeaking();
    pauseWake();
    rec = new SR();
    rec.lang = 'en-GB'; rec.interimResults = true; rec.continuous = false;
    let finalT = '';
    rec.onstart = () => { listening = true; $('#mic').classList.add('live'); setCore('listening'); $('#cmd').placeholder = 'Listening…'; };
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalT += e.results[i][0].transcript; else interim += e.results[i][0].transcript;
      }
      $('#cmd').value = (finalT + interim).trim();
    };
    rec.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') toast('Mic: ' + e.error, true); };
    rec.onend = () => {
      listening = false; $('#mic').classList.remove('live'); $('#cmd').placeholder = 'How may I assist, sir?  ( ⌘K )';
      if (!state.busy) setCore('idle');
      let said = finalT.trim();
      said = said.replace(/^(hey |ok |okay )?jarvis[,.]?\s*/i, '');
      if (said) { $('#cmd').value = ''; run(said); }
      else { state.convo = false; resumeWake(); }
    };
    rec.start();
  }
  $('#mic').addEventListener('click', toggleMic);
  $('#core').addEventListener('click', toggleMic);

  // ------------------------------------------------------------ wake word ("Jarvis, …")
  // A continuous recogniser that only reacts to phrases containing "Jarvis". It pauses while
  // JARVIS is working, speaking or the normal mic is open, so it never hears its own voice.
  let wakeRec = null, wakeWanted = false, wakeHold = false;
  function setWakeBtn() {
    const b = $('#wake-toggle');
    b.textContent = 'Wake: ' + (state.wake ? 'on' : 'off');
    b.classList.toggle('active', state.wake);
  }
  function startWake() {
    if (!SR || !state.wake || wakeRec || wakeHold || state.busy || listening) return;
    wakeWanted = true;
    const r = new SR();
    r.lang = 'en-GB'; r.continuous = true; r.interimResults = false;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (!e.results[i].isFinal) continue;
        const heard = e.results[i][0].transcript.trim();
        const m = heard.match(/\bjarvis\b[,.!?]?\s*(.*)$/i);
        if (!m) continue;
        const rest = m[1].trim();
        stopWake();
        if (rest.split(/\s+/).length >= 2) run(rest);
        else { speak('Sir?', { force: true }).then(() => toggleMic()); }
        return;
      }
    };
    r.onstart = () => $('#wake-toggle').classList.add('hearing');
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        state.wake = false; store.set('wake', false); setWakeBtn();
        toast('Wake word needs microphone permission', true);
      }
    };
    r.onend = () => {
      $('#wake-toggle').classList.remove('hearing');
      wakeRec = null;
      // Browsers end continuous recognition after a silence; restart if still wanted.
      if (wakeWanted && state.wake) setTimeout(startWake, 400);
    };
    wakeRec = r;
    try { r.start(); } catch (_) { wakeRec = null; }
  }
  function stopWake() { wakeWanted = false; if (wakeRec) { try { wakeRec.abort(); } catch (_) {} wakeRec = null; } }
  function pauseWake() { wakeHold = true; stopWake(); }
  function resumeWake() { wakeHold = false; setTimeout(startWake, 300); }
  $('#wake-toggle').addEventListener('click', () => {
    if (!SR) return toast('Wake word needs Chrome, Edge or Safari', true);
    state.wake = !state.wake; store.set('wake', state.wake); setWakeBtn();
    if (state.wake) { wakeHold = false; startWake(); toast('Listening for “Jarvis”'); } else stopWake();
  });

  // ------------------------------------------------------------ agenda
  function fmtTime(iso) { return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); }
  function renderMail(list) {
    const ul = $('#mail');
    $('#mail-head').hidden = ul.hidden = !list || !list.length;
    if (!list || !list.length) return;
    $('#mail-count').textContent = `${list.length} worth reading`;
    ul.innerHTML = '';
    for (const m of list) {
      const li = document.createElement('li');
      li.title = 'Click: JARVIS reads the thread, summarises it and suggests a reply';
      li.innerHTML = `<span class="m-ico">✉</span><span><span class="a-title">${esc(m.from)}${m.source === 'outlook' ? ' <small class="m-src">Outlook</small>' : ''}</span><span class="t-meta">${esc(m.subject)}${m.why ? ' · ' + esc(m.why) : ''}</span></span>`;
      const how = m.source === 'outlook'
        ? `Find the Outlook email from ${m.from} with the subject "${m.subject}" (use outlook_email_search${m.id ? `, message id ${m.id}` : ''}).`
        : `Open the Gmail thread${m.id ? ` with id ${m.id}` : ''} from ${m.from} with the subject "${m.subject}" (use get_thread, or search_threads to find it).`;
      li.onclick = () => run(`${how} Summarise it in three lines and tell me whether it needs a reply. If it does, suggest a short reply and offer to save it as a draft${m.source === 'outlook' ? ' in Outlook' : ''}. Do not send anything.`, { provider: 'claude', fresh: true, label: 'CORRESPONDENCE', show: `✉ ${m.source === 'outlook' ? '[Outlook] ' : ''}${m.from}: ${m.subject}` });
      ul.appendChild(li);
    }
  }
  function renderAgenda(a) {
    renderMail(a.mail);
    const ul = $('#agenda');
    $('#agenda-refresh').classList.toggle('spin', !!a.refreshing);
    $('#agenda-age').textContent = a.fetchedAt ? ago(a.fetchedAt).toUpperCase() : '—';
    if (!a.events.length) {
      ul.innerHTML = `<li class="empty">${a.error ? 'Calendar unavailable: ' + esc(a.error) : a.fetchedAt ? 'Nothing scheduled. A clear runway, sir.' : 'Fetching calendar…'}</li>`;
      return;
    }
    const todayStr = new Date().toLocaleDateString('en-CA');
    const now = Date.now();
    ul.innerHTML = '';
    let lastDay = '';
    for (const e of a.events.slice(0, 12)) {
      const day = e.allDay ? e.start.slice(0, 10) : new Date(e.start).toLocaleDateString('en-CA');
      const li = document.createElement('li');
      const start = new Date(e.start).getTime(), end = new Date(e.end || e.start).getTime();
      if (!e.allDay && start <= now && end > now) li.classList.add('now');
      else if (!e.allDay && start - now < 60 * 60000 && start > now) li.classList.add('soon');
      const dayTag = day !== lastDay && day !== todayStr ? `<span class="a-day">${day > todayStr ? 'TOMORROW' : ''}</span>` : '';
      lastDay = day;
      const mins = Math.round((start - now) / 60000);
      const when = !e.allDay && mins > 0 && mins <= 120 ? `in ${mins < 60 ? mins + ' min' : Math.floor(mins / 60) + ' h ' + (mins % 60 ? (mins % 60) + ' min' : '')}`.trim() : !e.allDay && start <= now && end > now ? 'now' : '';
      const meta = [when, e.location].filter(Boolean).join(' · ');
      li.innerHTML = `<span class="a-time">${dayTag}${e.allDay ? 'All day' : fmtTime(e.start)}</span><span><span class="a-title">${esc(String(e.title).replace(/^["“](.*)["”]$/, '$1'))}</span>${meta ? `<span class="t-meta">${esc(meta)}</span>` : ''}</span>`;
      ul.appendChild(li);
    }
  }
  async function loadAgenda() { try { state.agenda = await api('/api/agenda'); renderAgenda(state.agenda); } catch (_) {} }
  setInterval(() => { if (state.agenda) renderAgenda(state.agenda); }, 60000);
  $('#agenda-refresh').addEventListener('click', async () => {
    $('#agenda-refresh').classList.add('spin');
    try { await post('/api/agenda/refresh', {}); } catch (e) { toast(e.message, true); }
  });

  // ------------------------------------------------------------ vault health
  async function loadHealth() {
    try { state.health = await api('/api/health'); } catch (_) { return; }
    const h = state.health;
    const cell = (k, val, pct, level) => {
      $('#h-' + k).textContent = val;
      $('#hb-' + k).style.width = Math.max(4, Math.min(100, pct)) + '%';
      const btn = $('#h-' + k).parentElement;
      btn.classList.toggle('warn', level === 'warn'); btn.classList.toggle('bad', level === 'bad');
    };
    cell('inbox', h.inbox, h.inbox * 10, h.inbox > 10 ? 'bad' : h.inbox > 5 ? 'warn' : '');
    cell('orphans', h.orphans, h.orphans * 5, h.orphans > 15 ? 'warn' : '');
    const late = h.overdue + h.dueToday;
    cell('overdue', late, late * 15, h.overdue ? 'bad' : h.dueToday ? 'warn' : '');
    cell('streak', h.streak, (h.streak / 30) * 100, h.dailyToday ? '' : 'warn');
    $('#health-note').textContent = h.dailyToday ? "today's page written" : 'no page yet today';
  }
  $$('.health button').forEach((b) => b.addEventListener('click', () => {
    const h = state.health; if (!h) return;
    const k = b.dataset.h;
    if (k === 'inbox') return h.inbox ? runSpecialCmd('/process-inbox', 'PROCESS INBOX') : sys('Inbox is empty.');
    if (k === 'orphans') {
      if (!h.orphanList.length) return sys('Every note is linked. Impeccable, sir.');
      addMsg('sys', '', md('**Unlinked notes** (click one to open, or run CONNECT NOTES):\n' + h.orphanList.map((p) => `- [[${p.split('/').pop().replace(/\.md$/i, '')}]]`).join('\n')));
      return;
    }
    if (k === 'overdue') {
      if (!h.taskList.length) return sys('Nothing due or overdue. Add due dates with 📅 YYYY-MM-DD.');
      addMsg('sys', '', md('**Due and overdue**\n' + h.taskList.map((t) => `- ${t.due < new Date().toLocaleDateString('en-CA') ? '⚠ ' : ''}${t.text} (${t.due}) · [[${t.path.split('/').pop().replace(/\.md$/i, '')}]]`).join('\n')));
      return;
    }
    if (k === 'streak') sys(`${h.streak}-day daily-note streak${h.dailyToday ? '.' : '. No daily note yet today, run DAILY BRIEF to keep it alive.'}`);
  }));
  function runSpecialCmd(cmd, label) { run(cmd, { provider: 'claude', fresh: true, label }); }

  // ------------------------------------------------------------ the butler's book: memory, ledger, routines
  state.book = store.get('book', 'memory');
  function showBook(name) {
    state.book = name; store.set('book', name);
    $$('.book-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.book === name));
    $$('.book').forEach((el) => { el.hidden = el.id !== 'book-' + name; });
    loadBook();
  }
  $$('.book-tabs button').forEach((b) => b.addEventListener('click', () => showBook(b.dataset.book)));
  function loadBook() {
    if (state.book === 'memory') return loadMemory();
    if (state.book === 'ledger') return loadLedger();
    if (state.book === 'routines') return loadRoutines();
    if (state.book === 'chats') return loadChats();
  }
  async function loadChats() {
    let r; try { r = await api('/api/convos'); } catch (_) { return; }
    const q = ($('#chat-filter').value || '').trim().toLowerCase();
    const items = r.items.filter((c) => !q || (c.title + ' ' + (c.summary || '')).toLowerCase().includes(q));
    const ul = $('#chat-list');
    ul.innerHTML = items.length ? '' : `<li class="empty">${q ? 'No conversation matches.' : 'No conversations yet. Everything you discuss is kept here.'}</li>`;
    for (const c of items.slice(0, 80)) {
      const li = document.createElement('li');
      li.className = c.id === state.convoId ? 'current' : '';
      li.title = c.summary || c.title;
      li.innerHTML = `<span class="mem-text"><b>${esc(c.title)}</b><small>${ago(c.updated)} · ${c.turns} exchange${c.turns === 1 ? '' : 's'}${c.id === state.convoId ? ' · current' : ''}</small>${c.summary ? `<em>${esc(c.summary)}</em>` : ''}</span><button class="mini x" title="Delete this conversation">×</button>`;
      $('.mem-text', li).onclick = () => openChat(c.id);
      $('button', li).onclick = async () => {
        if (!confirm(`Delete the conversation “${c.title}”? JARVIS will no longer remember it.`)) return;
        try { await post('/api/convos/delete', { id: c.id }); toast('Struck from the record, sir.'); } catch (e) { toast(e.message, true); }
        loadChats();
      };
      ul.appendChild(li);
    }
  }
  $('#chat-filter').addEventListener('input', () => loadChats());
  async function openChat(id) {
    if (state.busy) return toast('Still working on the last request', true);
    let c; try { c = await api('/api/convo?id=' + encodeURIComponent(id)); } catch (e) { return toast(e.message, true); }
    stopSpeaking();
    state.convoId = c.id; store.set('convoId', c.id);
    state.sessions = {}; store.set('sessions', state.sessions); // the engine is told this conversation afresh
    state.convo = false;
    con.innerHTML = '';
    const me = (state.status?.user || 'YOU').toUpperCase();
    for (const t of c.turns) {
      if (t.role === 'user') addMsg('user restored', me, esc(t.text));
      else addMsg('ai restored', `J.A.R.V.I.S. <span class="tag">— via ${esc(t.provider.charAt(0).toUpperCase() + t.provider.slice(1))}</span>`, `<div class="md">${md(t.text)}</div>`);
    }
    sys(`Resumed “${c.title}” from ${new Date(c.updated).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}. Carry on, sir; I remember all of it.`);
    loadChats();
  }
  async function loadMemory() {
    let m; try { m = await api('/api/memory'); } catch (_) { return; }
    const ul = $('#mem-list');
    ul.innerHTML = m.items.length ? '' : '<li class="empty">Nothing remembered yet. Type a fact above, or say “remember that…”.</li>';
    for (const it of m.items.slice().reverse()) {
      const li = document.createElement('li');
      li.innerHTML = `<span class="mem-text">${esc(it.text.replace(/\s*_\(\d{4}-\d{2}-\d{2}\)_\s*$/, ''))}</span><button class="mini x" title="Forget this">×</button>`;
      $('button', li).onclick = async () => {
        try { await post('/api/memory/forget', { line: it.line, text: it.text }); toast('Forgotten, sir.'); } catch (e) { toast(e.message, true); }
        loadMemory();
      };
      ul.appendChild(li);
    }
  }
  $('#mem-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = $('#mem-input').value.trim(); if (!v) return;
    try { const r = await post('/api/memory/add', { text: v }); $('#mem-input').value = ''; toast(r.duplicate ? 'I already knew that, sir.' : 'Noted, sir. I shall remember.'); } catch (err) { toast(err.message, true); }
    loadMemory();
  });
  async function loadLedger() {
    let l; try { l = await api('/api/ledger'); } catch (_) { return; }
    const max = Math.max(1, ...l.days.map((d) => d.runs));
    const doc = l.doctor;
    const rows = Object.entries(l.engines).map(([p, e]) => {
      const dr = doc?.results?.[p];
      const health = e.resting ? '<i class="bad" title="Failed twice running; AUTO is resting it for 20 minutes">resting</i>'
        : dr ? (dr.ok ? `<i class="ok" title="Answered the last roll call in ${(dr.ms / 1000).toFixed(1)}s">✓</i>` : `<i class="bad" title="${esc(dr.error)}">✗</i>`) : '';
      return `<tr><td>${p}</td><td>${e.today}</td><td>${e.week}</td><td>${e.today ? Math.round(e.ms / e.today / 1000) + 's' : '—'}</td><td>${e.fails || ''}</td><td>${health}</td></tr>`;
    }).join('');
    $('#book-ledger').innerHTML = `
      <table class="ledger"><thead><tr><th></th><th>Today</th><th>Week</th><th>Avg</th><th>Fails</th><th></th></tr></thead><tbody>${rows}</tbody></table>
      <div class="ledger-bars" title="Runs per day, last 7 days">${l.days.map((d) => `<span style="height:${Math.max(3, (d.runs / max) * 100)}%" title="${d.day}: ${d.runs} runs"></span>`).join('')}</div>
      <div class="ledger-foot">Today: ${l.modes.single || 0} single · ${l.modes.swarm || 0} council · ${l.modes.team || 0} team · ${l.modes.routine || 0} routine${doc ? ` · roll call ${ago(doc.at)}` : ''}</div>`;
  }
  async function addRoutine(message, show = '') {
    addMsg('user', (state.status?.user || 'YOU').toUpperCase(), esc(show || message));
    state.busy = true; setCore('thinking', 'Entering it in the book…');
    try {
      const r = await post('/api/routines/add', { message });
      const when = `${r.days === 'daily' ? 'every day' : r.days === 'weekdays' ? 'every weekday' : r.days === 'weekends' ? 'at weekends' : 'on ' + r.days} at ${r.at}`;
      const reply = `Very good, sir. “${r.name}” is in the book: ${when}, handled by ${r.engine.charAt(0).toUpperCase() + r.engine.slice(1)}. Each answer is filed in the library and I shall announce it.`;
      addMsg('ai', 'J.A.R.V.I.S. <span class="tag">— a new routine</span>', `<div class="md">${md(reply + '\n\n> ' + r.prompt)}</div>`);
      speak(reply);
      showBook('routines');
    } catch (e) { addMsg('err', '', esc(e.message)); }
    state.busy = false; setCore('idle');
  }
  async function loadRoutines() {
    let list; try { list = await api('/api/routines'); } catch (_) { return; }
    const el = $('#book-routines');
    if (!list.length) {
      el.innerHTML = `<div class="empty-note">No routines yet. Ask me, for instance: <em>“every weekday at 8:30, give me the market news”</em>, and I shall add one to config.json.</div>`;
      return;
    }
    el.innerHTML = '<ul class="list routines"></ul>';
    for (const r of list) {
      const li = document.createElement('li');
      const last = r.last ? (r.last.status === 'running' ? 'running…' : `${r.last.status} ${ago(r.last.at)}`) : 'not yet run';
      li.innerHTML = `<div><b>${esc(r.name)}</b><small>${esc(r.at || '?')} · ${esc(r.days)} · ${esc(r.engine)}${r.enabled ? '' : ' · paused'}</small><small class="${r.last?.status === 'failed' ? 'bad' : ''}">${esc(last)}</small></div><span><button class="mini open" ${r.last?.file ? '' : 'hidden'}>Read</button><button class="mini run" ${r.running ? 'disabled' : ''}>Run</button><button class="mini pause" title="${r.enabled ? 'Pause' : 'Resume'}">${r.enabled ? 'Ⅱ' : '▶'}</button><button class="mini x" title="Remove this routine">×</button></span>`;
      const edit = async (what) => {
        if (what === 'remove' && !confirm(`Remove the routine “${r.name}”?`)) return;
        try { await post('/api/routines/' + what, { id: r.id, name: r.name }); } catch (e) { toast(e.message, true); }
        loadRoutines();
      };
      $('.pause', li).onclick = () => edit('toggle');
      $('.x', li).onclick = () => edit('remove');
      $('.run', li).onclick = async () => { try { await post('/api/routines/run', { id: r.id }); toast(`Running “${r.name}”, sir.`); setTimeout(loadRoutines, 800); } catch (e) { toast(e.message, true); } };
      $('.open', li).onclick = () => openNote(r.last.file);
      el.firstChild.appendChild(li);
    }
  }
  $('#doctor-btn').addEventListener('click', async () => {
    const b = $('#doctor-btn');
    if (b.disabled) return;
    b.disabled = true; b.textContent = 'Calling the roll…';
    sys('Calling the roll: asking every engine to answer. This takes up to a minute.');
    try {
      const r = await post('/api/doctor', {});
      const lines = Object.entries(r.results).map(([p, x]) => `- **${p}**: ${x.ok ? `present (${(x.ms / 1000).toFixed(1)}s)` : `absent — ${x.error}`}`);
      const bad = Object.values(r.results).filter((x) => !x.ok).length;
      addMsg('sys', '', md(`**Roll call**${bad ? '' : ': the full staff is present, sir.'}\n${lines.join('\n')}${bad ? '\n\nTo sign one back in, open Terminal and run `claude`, `codex login`, `agy` or `grok login`.' : ''}`));
    } catch (e) { addMsg('err', '', esc(e.message)); }
    b.disabled = false; b.textContent = 'Roll Call';
    showBook('ledger'); loadStatus();
  });

  // ------------------------------------------------------------ undo
  async function loadHistory() {
    try {
      const h = await api('/api/history');
      const b = $('#undo');
      b.hidden = !h.last;
      if (h.last) b.title = `Undo “${h.last.label}” (${h.last.count} file${h.last.count === 1 ? '' : 's'}, ${ago(h.last.at)})`;
    } catch (_) {}
  }
  async function undoLast() {
    let h;
    try { h = await api('/api/history'); } catch (e) { return toast(e.message, true); }
    if (!h.last) return toast('Nothing to undo', true);
    const list = h.last.files.map((f) => `${f.status === 'A' ? 'delete' : 'restore'}  ${f.path}`).join('\n');
    if (!confirm(`Undo the last AI run?\n\n“${h.last.label}”\n\n${list}${h.last.count > h.last.files.length ? '\n…' : ''}`)) return;
    try {
      const r = await post('/api/undo', {});
      sys(`Undone: “${r.label}”. ${r.restored.length} file${r.restored.length === 1 ? '' : 's'} put back.${r.skipped.length ? ` Skipped (edited again since): ${r.skipped.join(', ')}.` : ''}`);
      toast('Undone, sir.');
    } catch (e) { toast(e.message, true); }
    loadTasks(); loadNotes(); loadStatus(); loadHealth(); loadHistory(); loadBook();
  }
  $('#undo').addEventListener('click', undoLast);

  // ------------------------------------------------------------ engine health: a green or red dot per engine
  // up = answered its last check or run; down = failed its check or was signed out; unknown = not checked yet.
  function renderHealth(h) {
    if (!h || !h.engines) return;
    const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
    state.engineHealth = h;
    for (const [p, e] of Object.entries(h.engines)) {
      const el = $('#pill-' + p); if (!el) continue;
      const up = e.status === 'up', down = e.status === 'down';
      el.classList.remove('on', 'off', 'unknown', 'resting', 'checking');
      el.classList.add(up ? 'on' : down || e.status === 'missing' || e.status === 'off' ? 'off' : e.status === 'resting' ? 'resting' : 'unknown');
      if (h.checking) el.classList.add('checking');
      $('b', el).textContent = h.checking && !up && !down ? 'checking' : { up: 'up', down: /^signed out/.test(e.why) ? 'signed out' : /^out of quota/.test(e.why) ? 'no quota' : 'down', resting: 'resting', missing: 'absent', off: 'off' }[e.status] || 'unchecked';
      const when = e.at ? ` · ${e.via === 'check' ? 'checked' : 'last run'} ${ago(e.at)}` : '';
      el.title = `${cap(p)}: ${e.status}${e.why ? ' — ' + e.why : ''}${when}${down ? '. Team, Workshop, council and AUTO leave it out until it answers again.' : ''}\nClick to check every engine now.`;
    }
    if (state.view === 'workshop') loadWorkshop();
  }
  $$('.status-row .pill:not(#pill-vault)').forEach((el) => {
    el.style.cursor = 'pointer';
    el.addEventListener('click', async () => {
      toast('Checking every engine, sir…');
      try {
        const h = await api('/api/engine-health?fresh=1'); renderHealth(h);
        const bad = Object.entries(h.engines).filter(([, e]) => e.status === 'down').map(([p]) => cap(p));
        toast(bad.length ? `${bad.join(', ')} ${bad.length === 1 ? 'is' : 'are'} down, sir.` : 'Every engine answers, sir.', !!bad.length);
      } catch (e) { toast(e.message, true); }
    });
  });

  // ------------------------------------------------------------ views: Study, Workshop, Suggestion Box
  function showView(v) {
    state.view = v; store.set('view', v);
    $$('.view-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
    $('#study-panel').hidden = v !== 'study';
    $('#workshop-panel').hidden = v !== 'workshop';
    $('#suggest-panel').hidden = v !== 'suggest';
    if (v === 'workshop') loadWorkshop();
    if (v === 'suggest') loadSuggestions();
  }
  $$('.view-tabs button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));

  const wsLog = $('#ws-log');
  const cap = (p) => p.charAt(0).toUpperCase() + p.slice(1);
  async function loadWorkshop() {
    const eng = state.engineHealth?.engines || {};
    const isOut = (p) => ['down', 'resting'].includes(eng[p]?.status);
    const up = ['claude', 'codex', 'gemini', 'grok'].filter((p) => state.status?.[p]?.available && !isOut(p));
    const benched = ['claude', 'codex', 'gemini', 'grok'].filter((p) => state.status?.[p]?.available && isOut(p));
    $('#ws-staff').textContent = (up.length ? `On duty: ${up.map(cap).join(', ')}` : 'No engines on duty') + (benched.length ? ` · down: ${benched.map(cap).join(', ')}` : '');
    let list = [];
    try { list = await api('/api/projects'); } catch (_) {}
    const sel = $('#ws-project'), keep = sel.value;
    sel.innerHTML = '<option value="">✦ A new project</option>' + list.map((p) => `<option value="${esc(p.name)}">Improve: ${esc(p.name)}</option>`).join('');
    if (list.some((p) => p.name === keep)) sel.value = keep;
    const ul = $('#ws-projects');
    ul.innerHTML = list.length ? '' : '<li class="empty">No projects yet. Describe one above.</li>';
    for (const p of list.slice(0, 30)) {
      const li = document.createElement('li');
      li.className = p.name === sel.value ? 'active' : '';
      li.innerHTML = `<b>${esc(p.name)}</b><small>${p.web ? 'web app · ' : ''}${ago(p.modified)}</small>`;
      li.title = 'Work on ' + p.name;
      li.onclick = () => {
        sel.value = p.name; loadWorkshop();
        msgTarget = wsLog; workshopCard(p); msgTarget = null;
        $('#ws-brief').placeholder = `What should the team improve in “${p.name}”? e.g. add a dark mode and fix the scoring bug`;
        $('#ws-brief').focus();
      };
      ul.appendChild(li);
    }
  }
  $('#ws-project').addEventListener('change', () => {
    const p = $('#ws-project').value;
    $('#ws-brief').placeholder = p ? `What should the team improve in “${p}”?` : 'What shall the staff build, sir? e.g. a habit tracker with streaks that works on my phone';
    loadWorkshop();
  });
  $('#ws-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (state.busy) return toast('Still working on the last request', true);
    const brief = $('#ws-brief').value.trim(), project = $('#ws-project').value;
    if (!brief) return toast(project ? 'Tell the team what to improve, sir.' : 'Describe what to build, sir.', true);
    $('#ws-brief').value = '';
    runTeam(project ? `Improve ${project}: ${brief}` : brief, { project, label: project ? 'IMPROVE ' + project : 'NEW BUILD', show: brief, into: wsLog });
  });
  $('#ws-brief').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) $('#ws-form').requestSubmit(); });

  state.sgFilter = 'new';
  $$('.sg-filters button').forEach((b) => b.addEventListener('click', () => {
    state.sgFilter = b.dataset.sg;
    $$('.sg-filters button').forEach((x) => x.classList.toggle('active', x === b));
    renderSuggestions(state.sg);
  }));
  async function loadSuggestions() {
    try { renderSuggestions(await api('/api/suggestions')); } catch (_) {}
  }
  function renderSuggestions(d) {
    if (!d) return;
    state.sg = d;
    const fresh = d.items.filter((x) => x.status === 'new').length;
    $('#sg-badge').hidden = !fresh; $('#sg-badge').textContent = fresh;
    $('#sg-age').textContent = d.running ? 'the staff are writing…' : d.gatheredAt ? 'last asked ' + ago(d.gatheredAt) : 'never asked';
    $('#sg-gather').disabled = !!d.running;
    const items = d.items.filter((x) => x.status === state.sgFilter);
    const ul = $('#sg-list');
    ul.innerHTML = items.length ? '' : `<li class="empty">${state.sgFilter === 'new' ? (d.running ? 'The staff are reading the code and writing their notes…' : 'Nothing new. Press “Ask the staff” and every AI will say what it would improve.') : 'None here.'}</li>`;
    for (const it of items) {
      const li = document.createElement('li');
      const acts = { new: ['approve', 'dismiss'], approved: ['copy', 'done', 'dismiss'], done: ['reopen'], dismissed: ['reopen'] }[it.status];
      const label = { approve: '✓ Approve', dismiss: '✗ Dismiss', copy: '⧉ Copy as task', done: 'Mark done', reopen: 'Reopen' };
      li.innerHTML = `<div class="sg-head"><i class="sg-eng e-${esc(it.engine)}">${esc(cap(it.engine))}</i><b>${esc(it.title)}</b></div>
        <p>${esc(it.why)}</p>
        <div class="sg-foot"><small>${esc(it.area || 'general')} · ${esc(it.effort)} · ${ago(it.at)}</small>${acts.map((a) => `<button class="mini" data-a="${a}">${label[a]}</button>`).join('')}</div>`;
      $$('button', li).forEach((b) => b.onclick = async () => {
        const a = b.dataset.a;
        if (a === 'copy') {
          const task = `Improve JARVIS (~/JARVIS): ${it.title}. ${it.why} (suggested by ${cap(it.engine)})`;
          return navigator.clipboard.writeText(task).then(() => toast('Copied, sir. Paste it to Claude Code to have it built.'));
        }
        const status = { approve: 'approved', dismiss: 'dismissed', done: 'done', reopen: 'new' }[a];
        try { await post('/api/suggestions/set', { id: it.id, status }); } catch (e) { return toast(e.message, true); }
        loadSuggestions();
      });
      ul.appendChild(li);
    }
  }
  $('#sg-gather').addEventListener('click', async () => {
    $('#sg-gather').disabled = true;
    toast('Very good, sir. The staff are reading the code; this takes a few minutes.');
    try { const r = await post('/api/suggestions/gather', {}); renderSuggestions(r); toast(r.added ? `${r.added} new suggestion${r.added === 1 ? '' : 's'} in the box, sir.` : 'The staff had nothing new to add, sir.'); }
    catch (e) { toast(e.message, true); loadSuggestions(); }
  });

  // A team build still running on the server (or finished while this page was away): show it.
  async function resumeSwarm() {
    let r; try { r = (await api('/api/swarm/current')).run; } catch (_) { return; }
    if (!r || state.busy) return;
    const mine = store.get('swarmRun', null);
    if (r.done && !(mine && mine.id === r.id && !mine.seen)) return;
    runSwarm(null, { attach: r.id });
  }
  async function resumeTeam() {
    let r; try { r = (await api('/api/team/current')).run; } catch (_) { return; }
    if (!r || state.busy) return;
    const mine = store.get('teamRun', null);
    if (r.done && !(mine && mine.id === r.id && !mine.seen)) return;
    showView('workshop');
    runTeam(null, { attach: r.id, into: wsLog });
  }

  // ------------------------------------------------------------ live server events
  function connectEvents() {
    const es = new EventSource('/api/events');
    // Reconnected after a server restart: refresh status (and notice an upgrade).
    es.addEventListener('open', () => { if (state.sseOpened) { loadStatus(); loadAgenda(); } state.sseOpened = true; });
    es.addEventListener('health', (e) => { try { renderHealth(JSON.parse(e.data)); } catch (_) {} });
    es.addEventListener('suggestions', (e) => { try { renderSuggestions(JSON.parse(e.data)); } catch (_) {} });
    es.addEventListener('agenda', (e) => { try { state.agenda = JSON.parse(e.data); renderAgenda(state.agenda); } catch (_) {} });
    es.addEventListener('config', () => { loadStatus().then(renderVoicePicker); toast('Settings refreshed, sir.'); });
    es.addEventListener('notice', (e) => { try { sys(JSON.parse(e.data).message); } catch (_) {} });
    es.addEventListener('alert', (e) => {
      let a; try { a = JSON.parse(e.data); } catch (_) { return; }
      if (a.kind === 'routine') return; // the routine card (below) shows and speaks it
      // During a focus session only events starting soon get through; the rest wait till the end.
      if (state.focus && a.kind !== 'event') { (state.heldAlerts = state.heldAlerts || []).push(a); return; }
      addMsg('alert', '', '⚠ ' + esc(a.text));
      toast('⚠ ' + a.text);
      if (!state.busy && !listening) { pauseWake(); speak(a.speak || a.text).then(resumeWake); }
    });
    es.addEventListener('routine', (e) => {
      let r; try { r = JSON.parse(e.data); } catch (_) { return; }
      if (state.book === 'routines') loadRoutines();
      if (r.status === 'running') return sys(`Routine “${r.name}” under way.`);
      if (r.status === 'failed') return addMsg('err', '', esc(`Routine “${r.name}” failed: ${r.error || 'no answer'}`));
      const box = addMsg('ai', `J.A.R.V.I.S. <span class="tag">— routine: ${esc(r.name)}</span>`, `<div class="md">${md(r.text)}</div>`);
      if (r.file) { const b = document.createElement('button'); b.className = 'mini'; b.textContent = 'Open the note'; b.onclick = () => openNote(r.file); box.appendChild(b); }
      if (!state.busy && !listening) { pauseWake(); speak(`${r.name} is ready, sir.`).then(resumeWake); }
    });
    // EventSource reconnects by itself after a server restart.
  }

  // ------------------------------------------------------------ keys
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#cmd').focus(); }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); toggleMic(); }
    if (e.key === 'Escape') { state.convo = false; if (!$('#viewer').hidden) $('#viewer').hidden = true; else if (state.abort) state.abort.abort(); else stopSpeaking(); }
  });

  // ------------------------------------------------------------ boot
  async function boot() {
    buildCore(); particles(); clock(); setInterval(clock, 1000);
    setProvider(state.provider); setVoiceBtn(); setFxBtn(); setWakeBtn();
    const log = $('#boot-log'), bar = $('#boot-progress');
    const line = async (t, cls = '', ms = 170) => { log.innerHTML += cls ? `<span class="${cls}">${esc(t)}</span>\n` : esc(t) + '\n'; await new Promise((r) => setTimeout(r, ms)); };
    await line('Lighting the lamps…', '', 260); bar.style.width = '20%';
    const s = await loadStatus(); bar.style.width = '45%';
    if (s) {
      await line(`Opening the library, “${s.vaultName}” — ${s.vaultOk ? s.stats.notes + ' volumes on the shelves' : 'I cannot find it, sir'}`, s.vaultOk ? 'ok' : 'warn');
      const staff = [['Claude', s.claude.available], ['Codex', s.codex.available], ['Gemini', s.gemini?.available], ['Grok', s.grok?.available]];
      const present = staff.filter((x) => x[1]).map((x) => x[0]), absent = staff.filter((x) => !x[1]).map((x) => x[0]);
      await line(`Summoning the staff — ${present.length ? present.join(', ') + ' present' : 'no one answers'}${absent.length ? '; ' + absent.join(', ') + ' away' : ''}`, absent.length ? 'warn' : 'ok');
    } else {
      await line('The house is not answering, sir.', 'warn');
    }
    renderVoicePicker();
    if (s && s.tts) await line('Clearing my throat…', 'ok');
    bar.style.width = '75%';
    await Promise.all([loadTasks(), loadNotes(), loadAgenda(), loadHealth(), loadHistory()]);
    showBook(state.book);
    connectEvents();
    showView(store.get("view", "study"));
    loadSuggestions();
    resumeTeam().then(() => resumeSwarm());
    if (s && !s.features?.spotify) $('#proto-music').hidden = true;
    await line('All is in order, sir.', 'ok', 420); bar.style.width = '100%';
    $('#boot').classList.add('gone');
    $('#greeting').textContent = greetingText();
    const st = s && s.stats;
    const restored = restoreConsole();
    const greet = (t) => addMsg('sys greet', '', esc(t));
    greet(`${greetingText()} ${st ? `You have ${st.openTasks} matter${st.openTasks === 1 ? '' : 's'} pending and ${st.inbox ? st.inbox + ' item' + (st.inbox === 1 ? '' : 's') + ' in the post' : 'nothing in the post'}${st.dailyNote ? '.' : '. Today\'s page has not been written; Daily Brief will see to it.'}` : ''}`);
    if (!restored) greet('Type, or touch the watch to speak. I can plan your day, keep your notes, look into anything, or build what you need in the workshop. Type “help” for the full list.');
    if (state.sessions[state.provider]) greet(`Continuing previous ${state.provider} session. Press NEW SESSION to start fresh.`);
    $('#cmd').focus();
    setInterval(() => { if (!state.busy) { loadTasks(); loadStatus(); } }, 30000);
    setInterval(() => { if (!state.busy) { loadHealth(); loadAgenda(); } }, 5 * 60000);
    if (state.wake) startWake();

    // First visit of the day: deliver the morning briefing automatically.
    try {
      const b = await api('/api/briefing');
      if (b.due && s?.claude?.available) {
        if (!actx || actx.state !== 'running') sys('Morning briefing coming up. Click anywhere if you want it read aloud.');
        runSpecial('briefing', 'MORNING BRIEF');
      }
    } catch (_) {}
  }
  boot();
})();
