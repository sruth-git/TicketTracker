(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  var ref = null;
  var view = 'queue';
  var sortKey = 'rem';
  var sortDir = 'asc';
  var selected = null;
  var actor = '';
  var listReq = 0;
  var searchTimer = null;

  function store(k, v) {
    try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; }
    return null;
  }

  function api(path, opt) {
    var init;
    if (opt) {
      init = { method: opt.method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(opt.body) };
    }
    return fetch(path, init).then(function (r) {
      if (r.status === 401) { window.location.href = '/login.html'; throw new Error('Sign in required.'); }
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) throw new Error(data.error || 'Something went wrong. Try again.');
        return data;
      });
    });
  }

  function priLabel(code) {
    var p = ref.priorities.filter(function (x) { return x.code === code; })[0];
    return code + ' ' + (p ? p.label : '');
  }
  function stClass(s) {
    return { 'Open': 'st-open', 'In Progress': 'st-prog', 'Resolved': 'st-res', 'Closed': 'st-closed' }[s];
  }
  function agents(team) {
    return ref.people.filter(function (p) { return p.role === 'agent' && (!team || p.team === team); });
  }
  function options(items, first) {
    var h = first ? '<option value="">' + esc(first) + '</option>' : '';
    items.forEach(function (i) {
      var v = typeof i === 'string' ? i : i.value;
      var l = typeof i === 'string' ? i : i.label;
      h += '<option value="' + esc(v) + '">' + esc(l) + '</option>';
    });
    return h;
  }

  var ICON = { ok: '✓ ', warn: '⏱ ', bad: '⚠ ', met: '✓ ', late: '✗ ' };
  function badge(sla) {
    return '<span class="sla ' + sla.state + '">' + ICON[sla.state] + esc(sla.label) + '</span>';
  }

  /* ---------- list ---------- */

  function listQuery() {
    var p = new URLSearchParams();
    p.set('status', $('f-status').value);
    [['q', 'f-q'], ['priority', 'f-priority'], ['category', 'f-category'], ['team', 'f-team'], ['assignee', 'f-assignee']]
      .forEach(function (x) { var v = $(x[1]).value.trim(); if (v) p.set(x[0], v); });
    p.set('sort', sortKey);
    p.set('dir', sortDir);
    if (view === 'mine') { p.set('scope', 'mine'); p.set('reporter', actor); }
    return p.toString();
  }

  function loadList() {
    var n = ++listReq;
    return api('/api/tickets?' + listQuery()).then(function (data) {
      if (n !== listReq) return;
      renderList(data);
    }).catch(function (e) { flash(e.message, true); });
  }

  function renderList(data) {
    var st = data.stats;
    $('stats').innerHTML =
      '<div class="stat bad"><b>' + st.breached + '</b><span>Breached</span></div>' +
      '<div class="stat warn"><b>' + st.atRisk + '</b><span>At risk</span></div>' +
      '<div class="stat ok"><b>' + st.onTrack + '</b><span>On track</span></div>' +
      '<div class="stat all"><b>' + st.active + '</b><span>Active tickets</span></div>';
    $('list-count').textContent = data.total + (data.total === 1 ? ' ticket' : ' tickets') + '. Times are in SGT.';
    $('empty').hidden = data.total > 0;
    $('rows').innerHTML = data.tickets.map(function (t) {
      var s = t.sla;
      var bar = s.pctLeft === null ? '' :
        '<div class="bar"><i style="width:' + (s.state === 'bad' ? 100 : s.pctLeft) + '%;background:var(--' +
        (s.state === 'bad' ? 'bad' : s.state === 'warn' ? 'warn' : 'ok') + '-bar)"></i></div>';
      var team = t.team ? esc(t.team) + '<div class="sm">' + esc(t.assignee || 'Unassigned') + '</div>' :
        '<span class="sm">Unassigned</span>';
      return '<tr tabindex="0" data-id="' + t.id + '" class="s-' + s.state + (t.id === selected ? ' sel' : '') + '">' +
        '<td class="id">' + t.id + '</td>' +
        '<td>' + esc(t.summary) + '<div class="sm">' + esc(t.category) + '</div></td>' +
        '<td><span class="pill p' + t.priority.slice(1) + '">' + esc(priLabel(t.priority)) + '</span></td>' +
        '<td><span class="pill ' + stClass(t.status) + '">' + esc(t.status) + '</span></td>' +
        '<td>' + team + '</td>' +
        '<td>' + esc(t.display.due) + '</td>' +
        '<td>' + badge(s) + '<div class="sm">' + esc(s.text) + '</div>' + bar + '</td></tr>';
    }).join('');
    [].forEach.call(document.querySelectorAll('thead th'), function (th) {
      var on = th.querySelector('button').dataset.key === sortKey;
      th.setAttribute('aria-sort', on ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none');
    });
  }

  /* ---------- detail ---------- */

  function headHtml(t) {
    var s = t.sla;
    var cells = '<div class="cell"><small>Created</small>' + esc(t.display.created) + '</div>' +
      '<div class="cell"><small>SLA target</small>' + t.slaHours + ' hours</div>' +
      '<div class="cell"><small>SLA due</small>' + esc(t.display.due) + '</div>';
    if (t.resolvedAt) cells += '<div class="cell"><small>Resolved</small>' + esc(t.display.resolved) + '</div>';
    if (t.closedAt) cells += '<div class="cell"><small>Closed</small>' + esc(t.display.closed) + '</div>';
    return '<div class="detail-head"><div>' +
      '<span class="id">' + t.id + '</span> <span class="pill p' + t.priority.slice(1) + '">' + esc(priLabel(t.priority)) + '</span> ' +
      '<span class="pill ' + stClass(t.status) + '">' + esc(t.status) + '</span>' +
      '<h3>' + esc(t.summary) + '</h3><div class="sm">' + esc(t.category) + ' - reported by ' + esc(t.reporter) + '</div></div>' +
      '<div style="text-align:right">' + badge(s) + '<div class="sm">' + esc(s.text) + '</div></div></div>' +
      '<p class="desc">' + esc(t.description) + '</p><div class="grid">' + cells + '</div>';
  }

  function auditHtml(audit) {
    return audit.map(function (e) {
      return '<div class="' + (e.type === 'status_changed' ? 'st' : '') + '"><b>' + esc(e.text) + '</b> <span class="sm">' +
        esc(e.atDisplay) + ' - ' + esc(e.actor) + '</span>' +
        (e.note ? '<div class="note">' + esc(e.note) + '</div>' : '') + '</div>';
    }).join('');
  }

  function fillPersons(team, current) {
    var list = team ? agents(team).map(function (p) { return p.name; }) : [];
    $('d-person').innerHTML = options(list, 'Unassigned');
    $('d-person').disabled = !team;
    $('d-person').value = list.indexOf(current) > -1 ? current : '';
  }

  function renderDetail(data, full) {
    var t = data.ticket;
    $('d-head').innerHTML = headHtml(t);
    $('d-audit').innerHTML = auditHtml(data.audit);
    if (!full) return;
    $('d-team').innerHTML = options(ref.teams, 'Unassigned');
    $('d-team').value = t.team || '';
    fillPersons(t.team, t.assignee);
    $('assign-err').textContent = '';
    var later = ref.statuses.slice(ref.statuses.indexOf(t.status) + 1);
    $('status-sect').hidden = later.length === 0;
    $('d-status').innerHTML = options(later);
    $('d-note').value = '';
    $('d-note').removeAttribute('aria-invalid');
    $('status-err').textContent = '';
  }

  function openTicket(id) {
    selected = id;
    return api('/api/tickets/' + id).then(function (data) {
      $('detail').hidden = false;
      renderDetail(data, true);
      markSelected();
      $('detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }).catch(function (e) { flash(e.message, true); });
  }

  function markSelected() {
    [].forEach.call(document.querySelectorAll('#rows tr'), function (r) {
      r.classList.toggle('sel', r.dataset.id === selected);
    });
  }

  /* ---------- messages and views ---------- */

  var flashTimer;
  function flash(msg, isError) {
    var el = $('flash');
    el.textContent = msg;
    el.hidden = false;
    el.style.background = isError ? 'var(--bad-bg)' : '';
    el.style.color = isError ? 'var(--bad)' : '';
    clearTimeout(flashTimer);
    flashTimer = setTimeout(function () { el.hidden = true; }, 5000);
  }

  function setView(v) {
    view = v;
    [].forEach.call(document.querySelectorAll('nav button'), function (b) {
      if (b.dataset.view === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    $('view-list').hidden = v === 'new';
    $('view-new').hidden = v !== 'new';
    $('stats').hidden = v !== 'queue';
    $('list-title').textContent = v === 'mine' ? 'My tickets' : 'Support queue';
    if (v === 'new') {
      $('detail').hidden = true;
      $('new-actor').textContent = actor;
      return;
    }
    $('detail').hidden = !selected;
    $('f-status').value = v === 'mine' ? 'all' : 'active';
    loadList();
  }

  /* ---------- forms ---------- */

  function setFieldError(field, errId, msg) {
    $(errId).textContent = msg || '';
    if (msg) $(field).setAttribute('aria-invalid', 'true'); else $(field).removeAttribute('aria-invalid');
    return !msg;
  }

  function submitNew(ev) {
    ev.preventDefault();
    var v = {
      summary: $('n-summary').value.trim(),
      category: $('n-category').value,
      priority: $('n-priority').value,
      description: $('n-description').value.trim()
    };
    var ok = true;
    ok = setFieldError('n-summary', 'e-summary', v.summary ? '' : 'Enter a summary.') && ok;
    ok = setFieldError('n-category', 'e-category', v.category ? '' : 'Choose a category.') && ok;
    ok = setFieldError('n-priority', 'e-priority', v.priority ? '' : 'Choose a priority.') && ok;
    ok = setFieldError('n-description', 'e-description', v.description ? '' : 'Enter a detailed description.') && ok;
    $('new-err').textContent = '';
    if (!ok) return;
    v.actor = actor;
    api('/api/tickets', { method: 'POST', body: v }).then(function (data) {
      $('new-form').reset();
      selected = data.ticket.id;
      setView('queue');
      renderDetail(data, true);
      $('detail').hidden = false;
      flash(data.ticket.id + ' created. Due ' + data.ticket.display.due + '.');
    }).catch(function (e) { $('new-err').textContent = e.message; });
  }

  function submitAssign(ev) {
    ev.preventDefault();
    $('assign-err').textContent = '';
    api('/api/tickets/' + selected + '/assign', {
      method: 'POST',
      body: { actor: actor, team: $('d-team').value, assignee: $('d-person').value }
    }).then(function (data) {
      renderDetail(data, true);
      flash('Assignment saved.');
      loadList();
    }).catch(function (e) { $('assign-err').textContent = e.message; });
  }

  function submitStatus(ev) {
    ev.preventDefault();
    var note = $('d-note').value.trim();
    if (!setFieldError('d-note', 'status-err', note ? '' : 'Enter a note: say what was done, or why it is not resolved.')) return;
    api('/api/tickets/' + selected + '/status', {
      method: 'POST',
      body: { actor: actor, status: $('d-status').value, note: note }
    }).then(function (data) {
      renderDetail(data, true);
      flash('Status updated to ' + data.ticket.status + '.');
      loadList();
    }).catch(function (e) { $('status-err').textContent = e.message; });
  }

  /* ---------- setup ---------- */

  function init() {
    return api('/api/ref').then(function (r) {
      ref = r;
      var ppl = r.people.map(function (p) {
        return { value: p.name, label: p.name + (p.team ? ' (' + p.team + ')' : ' (requester)') };
      });
      $('actor').innerHTML = options(ppl);
      var saved = store('actor');
      actor = r.people.some(function (p) { return p.name === saved; }) ? saved : r.people[0].name;
      $('actor').value = actor;

      $('f-priority').innerHTML = options(r.priorities.map(function (p) { return { value: p.code, label: p.code + ' ' + p.label }; }), 'All priorities');
      $('f-category').innerHTML = options(r.categories, 'All categories');
      $('f-team').innerHTML = options(r.teams, 'All teams');
      $('f-assignee').innerHTML = options(agents().map(function (p) { return p.name; }), 'All people');
      $('n-category').innerHTML = options(r.categories, 'Choose a category');
      $('n-priority').innerHTML = options(r.priorities.map(function (p) {
        return { value: p.code, label: p.code + ' - ' + p.label + ' (' + p.hours + ' hours)' };
      }), 'Choose a priority');

      if (r.authRequired) {
        $('logout').hidden = false;
        $('logout').addEventListener('click', function () {
          fetch('/api/logout', { method: 'POST' }).then(function () { window.location.href = '/login.html'; });
        });
      }
      $('actor').addEventListener('change', function () {
        actor = this.value;
        store('actor', actor);
        $('new-actor').textContent = actor;
        if (view === 'mine') loadList();
      });
      [].forEach.call(document.querySelectorAll('nav button'), function (b) {
        b.addEventListener('click', function () { setView(b.dataset.view); });
      });
      ['f-status', 'f-priority', 'f-category', 'f-team', 'f-assignee'].forEach(function (id) {
        $(id).addEventListener('change', loadList);
      });
      $('f-q').addEventListener('input', function () {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(loadList, 150);
      });
      $('f-clear').addEventListener('click', function () {
        ['f-q', 'f-priority', 'f-category', 'f-team', 'f-assignee'].forEach(function (id) { $(id).value = ''; });
        $('f-status').value = view === 'mine' ? 'all' : 'active';
        loadList();
      });
      [].forEach.call(document.querySelectorAll('thead th button'), function (b) {
        b.addEventListener('click', function () {
          var k = b.dataset.key;
          if (k === sortKey) sortDir = sortDir === 'asc' ? 'desc' : 'asc'; else { sortKey = k; sortDir = 'asc'; }
          loadList();
        });
      });
      $('rows').addEventListener('click', function (ev) {
        var tr = ev.target.closest('tr');
        if (tr) openTicket(tr.dataset.id);
      });
      $('rows').addEventListener('keydown', function (ev) {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        var tr = ev.target.closest('tr');
        if (tr) { ev.preventDefault(); openTicket(tr.dataset.id); }
      });
      $('d-team').addEventListener('change', function () { fillPersons(this.value, ''); });
      $('new-form').addEventListener('submit', submitNew);
      $('assign-form').addEventListener('submit', submitAssign);
      $('status-form').addEventListener('submit', submitStatus);

      // Live countdown: refresh the list and the open ticket's header every 30 seconds.
      setInterval(function () {
        if (view === 'new') return;
        loadList();
        if (selected && !$('detail').hidden) {
          api('/api/tickets/' + selected).then(function (d) { renderDetail(d, false); }).catch(function () {});
        }
      }, 30000);

      setView('queue');
    });
  }

  init().catch(function (e) { flash('Could not load the app: ' + e.message, true); });
})();
