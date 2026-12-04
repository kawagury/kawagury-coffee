(function () {
  const config = window.APP_CONFIG || {};
  const apiUrl = (config.API_URL || '').trim();

  const els = {
    title: document.getElementById('event-title'),
    subtitle: document.getElementById('event-subtitle'),
    meta: document.getElementById('event-meta'),
    when: document.getElementById('event-when'),
    place: document.getElementById('event-place'),
    form: document.getElementById('rsvp-form'),
    submit: document.getElementById('submit-btn'),
    formMessage: document.getElementById('form-message'),
    list: document.getElementById('participant-list'),
    empty: document.getElementById('list-empty'),
    counts: document.getElementById('counts'),
    orgPin: document.getElementById('org-pin'),
    orgActions: document.getElementById('org-actions'),
    orgMessage: document.getElementById('org-message'),
    organizer: document.getElementById('organizer')
  };

  let state = { participants: [], event: null };

  function setMessage(el, text, isError) {
    el.textContent = text || '';
    el.classList.toggle('is-error', Boolean(isError));
  }

  function isConfigured() {
    return apiUrl && !apiUrl.includes('YOUR_DEPLOYMENT_ID');
  }

  /**
   * Apps Script + browser CORS: POST as text/plain avoids preflight.
   */
  async function api(action, payload) {
    if (!isConfigured()) {
      throw new Error('config.js の API_URL を Apps Script の Web App URL に置き換えてください');
    }

    if (action === 'list') {
      const url = apiUrl + (apiUrl.includes('?') ? '&' : '?') + 'action=list';
      const res = await fetch(url, { method: 'GET' });
      if (!res.ok) throw new Error('list_failed_' + res.status);
      return res.json();
    }

    const body = Object.assign({ action: action }, payload || {});
    const res = await fetch(apiUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error('request_failed_' + res.status);
    return res.json();
  }

  function renderEvent(event) {
    if (!event) return;
    els.title.textContent = event.title || 'イベント';
    els.subtitle.textContent = event.subtitle || '';
    const hasWhen = Boolean(event.when);
    const hasPlace = Boolean(event.place);
    els.meta.hidden = !(hasWhen || hasPlace);
    els.when.textContent = event.when || '—';
    els.place.textContent = event.place || '—';
    document.title = (event.title || 'kawagury coffee') + ' · kawagury coffee';
  }

  function renderCounts(counts) {
    if (!counts) {
      els.counts.textContent = '';
      return;
    }
    els.counts.textContent =
      '参加 ' + (counts['参加'] || 0) +
      ' / 未定 ' + (counts['未定'] || 0) +
      ' / 欠席 ' + (counts['欠席'] || 0) +
      '（計 ' + (counts.total || 0) + '）';
  }

  function renderList(participants) {
    els.list.innerHTML = '';
    const items = participants || [];
    els.empty.hidden = items.length > 0;

    items
      .slice()
      .sort(function (a, b) {
        return String(a.createdAt).localeCompare(String(b.createdAt));
      })
      .forEach(function (p, index) {
        const li = document.createElement('li');
        li.style.animationDelay = Math.min(index * 0.04, 0.4) + 's';

        const name = document.createElement('span');
        name.className = 'person__name';
        name.textContent = p.name;

        const badge = document.createElement('span');
        badge.className = 'badge badge--' + p.status;
        badge.textContent = p.status;

        li.appendChild(name);
        li.appendChild(badge);

        if (p.note) {
          const note = document.createElement('span');
          note.className = 'person__note';
          note.textContent = p.note;
          li.appendChild(note);
        }

        els.list.appendChild(li);
      });
  }

  function renderOrganizerActions(participants) {
    const pin = els.orgPin.value.trim();
    if (!pin) {
      els.orgActions.hidden = true;
      els.orgActions.innerHTML = '';
      return;
    }

    els.orgActions.hidden = false;
    els.orgActions.innerHTML = '';

    (participants || []).forEach(function (p) {
      const row = document.createElement('div');
      row.className = 'org-row';

      const label = document.createElement('div');
      label.textContent = p.name;

      const controls = document.createElement('div');
      controls.style.display = 'flex';
      controls.style.gap = '0.35rem';
      controls.style.alignItems = 'center';

      const select = document.createElement('select');
      ['参加', '未定', '欠席'].forEach(function (status) {
        const opt = document.createElement('option');
        opt.value = status;
        opt.textContent = status;
        if (status === p.status) opt.selected = true;
        select.appendChild(opt);
      });
      select.addEventListener('change', function () {
        updateStatus(p.id, select.value);
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'ghost-btn';
      removeBtn.textContent = '削除';
      removeBtn.addEventListener('click', function () {
        removeParticipant(p.id);
      });

      controls.appendChild(select);
      controls.appendChild(removeBtn);
      row.appendChild(label);
      row.appendChild(controls);
      els.orgActions.appendChild(row);
    });
  }

  function applyPayload(data) {
    if (!data || !data.ok) {
      throw new Error((data && data.error) || 'unknown_error');
    }
    state.participants = data.participants || [];
    state.event = data.event || state.event;
    renderEvent(state.event);
    renderCounts(data.counts);
    renderList(state.participants);
    renderOrganizerActions(state.participants);
  }

  async function refresh() {
    const data = await api('list');
    applyPayload(data);
  }

  async function updateStatus(id, status) {
    setMessage(els.orgMessage, '更新中…');
    try {
      const data = await api('update', {
        id: id,
        status: status,
        pin: els.orgPin.value.trim()
      });
      applyPayload(data);
      setMessage(els.orgMessage, '更新しました');
    } catch (err) {
      setMessage(els.orgMessage, humanError(err), true);
    }
  }

  async function removeParticipant(id) {
    if (!window.confirm('この参加者を削除しますか？')) return;
    setMessage(els.orgMessage, '削除中…');
    try {
      const data = await api('remove', {
        id: id,
        pin: els.orgPin.value.trim()
      });
      applyPayload(data);
      setMessage(els.orgMessage, '削除しました');
    } catch (err) {
      setMessage(els.orgMessage, humanError(err), true);
    }
  }

  function humanError(err) {
    const msg = String(err && err.message ? err.message : err);
    if (msg.indexOf('API_URL') !== -1) return msg;
    if (msg.indexOf('invalid_pin') !== -1) return 'PIN が違います';
    if (msg.indexOf('name_required') !== -1) return '名前を入力してください';
    if (msg.indexOf('Failed to fetch') !== -1) return '通信に失敗しました。API_URL とデプロイ設定を確認してください';
    return 'エラー: ' + msg;
  }

  els.form.addEventListener('submit', async function (event) {
    event.preventDefault();
    const name = document.getElementById('name').value.trim();
    const note = document.getElementById('note').value.trim();
    const statusInput = els.form.querySelector('input[name="status"]:checked');
    const status = statusInput ? statusInput.value : '参加';

    if (!name) {
      setMessage(els.formMessage, '名前を入力してください', true);
      return;
    }

    els.submit.disabled = true;
    setMessage(els.formMessage, '送信中…');
    try {
      const data = await api('add', { name: name, status: status, note: note });
      applyPayload(data);
      els.form.reset();
      const attend = els.form.querySelector('input[name="status"][value="参加"]');
      if (attend) attend.checked = true;
      setMessage(els.formMessage, '登録しました');
    } catch (err) {
      setMessage(els.formMessage, humanError(err), true);
    } finally {
      els.submit.disabled = false;
    }
  });

  els.orgPin.addEventListener('input', function () {
    renderOrganizerActions(state.participants);
    setMessage(els.orgMessage, '');
  });

  // Demo data when API is not configured yet (local preview)
  function showDemo() {
    applyPayload({
      ok: true,
      event: {
        title: '土曜のドリップ会',
        subtitle: '設定前のプレビュー表示です。config.js を埋めると本番データに切り替わります。',
        when: '未設定',
        place: '未設定'
      },
      participants: [
        { id: '1', createdAt: '2026-01-01T00:00:00.000Z', name: 'サンプル太郎', status: '参加', note: 'お菓子持っていきます' },
        { id: '2', createdAt: '2026-01-01T01:00:00.000Z', name: 'サンプル花子', status: '未定', note: '' }
      ],
      counts: { '参加': 1, '未定': 1, '欠席': 0, total: 2 }
    });
    setMessage(els.formMessage, 'デモ表示中（API_URL 未設定）', true);
  }

  if (!isConfigured()) {
    showDemo();
  } else {
    refresh().catch(function (err) {
      els.title.textContent = '読み込みに失敗しました';
      setMessage(els.formMessage, humanError(err), true);
    });
  }
})();
