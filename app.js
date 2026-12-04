(function () {
  const config = window.APP_CONFIG || {};
  const apiUrl = (config.API_URL || '').trim();

  const els = {
    title: document.getElementById('day-title'),
    date: document.getElementById('day-date'),
    status: document.getElementById('day-status'),
    subtitle: document.getElementById('day-subtitle'),
    formPanel: document.getElementById('form-panel'),
    form: document.getElementById('need-form'),
    submit: document.getElementById('submit-btn'),
    formMessage: document.getElementById('form-message'),
    list: document.getElementById('entry-list'),
    empty: document.getElementById('list-empty'),
    counts: document.getElementById('counts'),
    orgPin: document.getElementById('org-pin'),
    orgDate: document.getElementById('org-date'),
    orgSetDay: document.getElementById('org-set-day'),
    orgActions: document.getElementById('org-actions'),
    orgMessage: document.getElementById('org-message')
  };

  let state = { day: null, entries: [] };

  function todayJst() {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tokyo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
  }

  function currentDate() {
    const params = new URLSearchParams(window.location.search);
    const q = params.get('date');
    if (q && /^\d{4}-\d{2}-\d{2}$/.test(q)) return q;
    return todayJst();
  }

  function setViewDate(date) {
    const url = new URL(window.location.href);
    if (date === todayJst()) {
      url.searchParams.delete('date');
    } else {
      url.searchParams.set('date', date);
    }
    window.history.replaceState({}, '', url);
    els.orgDate.value = date;
  }

  function formatDateJa(iso) {
    const parts = iso.split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    return new Intl.DateTimeFormat('ja-JP', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      weekday: 'short'
    }).format(d);
  }

  function setMessage(el, text, isError) {
    el.textContent = text || '';
    el.classList.toggle('is-error', Boolean(isError));
  }

  function isConfigured() {
    return apiUrl && !apiUrl.includes('YOUR_DEPLOYMENT_ID');
  }

  async function api(action, payload) {
    if (!isConfigured()) {
      throw new Error('config.js の API_URL を Apps Script の Web App URL に置き換えてください');
    }

    if (action === 'list') {
      const date = (payload && payload.date) || currentDate();
      const url = apiUrl + (apiUrl.includes('?') ? '&' : '?') +
        'action=list&date=' + encodeURIComponent(date);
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

  function renderDay(day) {
    if (!day) return;
    els.title.textContent = day.title || 'お昼のドリップ';
    els.date.textContent = formatDateJa(day.date);
    els.subtitle.textContent = day.subtitle || '';
    els.status.hidden = false;
    els.status.textContent = day.status;
    els.status.className = 'day-status day-status--' + day.status;

    const closed = day.status === 'お休み';
    els.formPanel.classList.toggle('is-disabled', closed);
    els.submit.disabled = closed;
    Array.prototype.forEach.call(els.form.elements, function (el) {
      if (el === els.submit) return;
      el.disabled = closed;
    });
    if (closed) {
      setMessage(els.formMessage, 'この日はお休みです', true);
    } else if (els.formMessage.classList.contains('is-error') &&
               els.formMessage.textContent.indexOf('お休み') !== -1) {
      setMessage(els.formMessage, '');
    }

    document.title = (day.title || 'お昼のドリップ') + ' · ' + formatDateJa(day.date);
    setViewDate(day.date);

    var statusRadio = document.querySelector(
      'input[name="day-status"][value="' + day.status + '"]'
    );
    if (statusRadio) statusRadio.checked = true;
  }

  function renderCounts(counts) {
    if (!counts) {
      els.counts.textContent = '';
      return;
    }
    els.counts.textContent =
      '必要 ' + (counts['必要'] || 0) +
      ' / 不要 ' + (counts['不要'] || 0) +
      '（計 ' + (counts.total || 0) + '）';
  }

  function renderList(entries) {
    els.list.innerHTML = '';
    const items = entries || [];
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
        badge.className = 'badge badge--' + p.need;
        badge.textContent = p.need;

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

  function renderOrganizerActions(entries) {
    const pin = els.orgPin.value.trim();
    if (!pin) {
      els.orgActions.hidden = true;
      els.orgActions.innerHTML = '';
      return;
    }

    els.orgActions.hidden = false;
    els.orgActions.innerHTML = '';

    (entries || []).forEach(function (p) {
      const row = document.createElement('div');
      row.className = 'org-row';

      const label = document.createElement('div');
      label.textContent = p.name;

      const controls = document.createElement('div');
      controls.style.display = 'flex';
      controls.style.gap = '0.35rem';
      controls.style.alignItems = 'center';

      const select = document.createElement('select');
      ['必要', '不要'].forEach(function (need) {
        const opt = document.createElement('option');
        opt.value = need;
        opt.textContent = need;
        if (need === p.need) opt.selected = true;
        select.appendChild(opt);
      });
      select.addEventListener('change', function () {
        updateNeed(p.id, select.value);
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'ghost-btn';
      removeBtn.textContent = '削除';
      removeBtn.addEventListener('click', function () {
        removeEntry(p.id);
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
    state.day = data.day || state.day;
    state.entries = data.entries || [];
    renderDay(state.day);
    renderCounts(data.counts);
    renderList(state.entries);
    renderOrganizerActions(state.entries);
  }

  async function refresh(date) {
    const data = await api('list', { date: date || currentDate() });
    applyPayload(data);
  }

  async function updateNeed(id, need) {
    setMessage(els.orgMessage, '更新中…');
    try {
      const data = await api('update', {
        id: id,
        need: need,
        date: currentDate(),
        pin: els.orgPin.value.trim()
      });
      applyPayload(data);
      setMessage(els.orgMessage, '更新しました');
    } catch (err) {
      setMessage(els.orgMessage, humanError(err), true);
    }
  }

  async function removeEntry(id) {
    if (!window.confirm('この行を削除しますか？')) return;
    setMessage(els.orgMessage, '削除中…');
    try {
      const data = await api('remove', {
        id: id,
        date: currentDate(),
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
    if (msg.indexOf('day_closed') !== -1) return 'この日はお休みです';
    if (msg.indexOf('Failed to fetch') !== -1) {
      return '通信に失敗しました。API_URL とデプロイ設定を確認してください';
    }
    return 'エラー: ' + msg;
  }

  els.form.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (state.day && state.day.status === 'お休み') {
      setMessage(els.formMessage, 'この日はお休みです', true);
      return;
    }

    const name = document.getElementById('name').value.trim();
    const note = document.getElementById('note').value.trim();
    const needInput = els.form.querySelector('input[name="need"]:checked');
    const need = needInput ? needInput.value : '必要';

    if (!name) {
      setMessage(els.formMessage, '名前を入力してください', true);
      return;
    }

    els.submit.disabled = true;
    setMessage(els.formMessage, '送信中…');
    try {
      const data = await api('add', {
        name: name,
        need: need,
        note: note,
        date: currentDate()
      });
      applyPayload(data);
      els.form.reset();
      const needDefault = els.form.querySelector('input[name="need"][value="必要"]');
      if (needDefault) needDefault.checked = true;
      setMessage(els.formMessage, '登録しました');
    } catch (err) {
      setMessage(els.formMessage, humanError(err), true);
    } finally {
      if (!(state.day && state.day.status === 'お休み')) {
        els.submit.disabled = false;
      }
    }
  });

  els.orgPin.addEventListener('input', function () {
    renderOrganizerActions(state.entries);
    setMessage(els.orgMessage, '');
  });

  els.orgDate.addEventListener('change', function () {
    const date = els.orgDate.value;
    if (!date) return;
    setViewDate(date);
    if (!isConfigured()) {
      showDemo(date);
      return;
    }
    setMessage(els.orgMessage, '読み込み中…');
    refresh(date)
      .then(function () { setMessage(els.orgMessage, ''); })
      .catch(function (err) {
        setMessage(els.orgMessage, humanError(err), true);
      });
  });

  els.orgSetDay.addEventListener('click', async function () {
    const pin = els.orgPin.value.trim();
    if (!pin) {
      setMessage(els.orgMessage, 'PIN を入力してください', true);
      return;
    }
    const date = els.orgDate.value || currentDate();
    const statusInput = document.querySelector('input[name="day-status"]:checked');
    const status = statusInput ? statusInput.value : '営業中';
    setMessage(els.orgMessage, '反映中…');
    try {
      const data = await api('setDay', { date: date, status: status, pin: pin });
      applyPayload(data);
      setMessage(els.orgMessage, formatDateJa(date) + ' を「' + status + '」にしました');
    } catch (err) {
      setMessage(els.orgMessage, humanError(err), true);
    }
  });

  function showDemo(date) {
    const d = date || currentDate();
    applyPayload({
      ok: true,
      day: {
        title: 'お昼のドリップ',
        subtitle: '設定前のプレビュー表示です。config.js を埋めると本番データに切り替わります。',
        date: d,
        status: '営業中'
      },
      entries: [
        { id: '1', date: d, createdAt: '2026-01-01T00:00:00.000Z', name: 'サンプル太郎', need: '必要', note: '少し多めに' },
        { id: '2', date: d, createdAt: '2026-01-01T01:00:00.000Z', name: 'サンプル花子', need: '不要', note: '' }
      ],
      counts: { '必要': 1, '不要': 1, total: 2 }
    });
    setMessage(els.formMessage, 'デモ表示中（API_URL 未設定）', true);
  }

  els.orgDate.value = currentDate();

  if (!isConfigured()) {
    showDemo();
  } else {
    refresh().catch(function (err) {
      els.date.textContent = '読み込みに失敗しました';
      setMessage(els.formMessage, humanError(err), true);
    });
  }
})();
