(function () {
  const config = window.APP_CONFIG || {};
  const apiUrl = (config.API_URL || '').trim();
  const STORAGE_PREFIX = 'kawagury-drip:';
  const STATUS_SEEN_KEY = STORAGE_PREFIX + 'status-seen';
  const NAME_KEY = STORAGE_PREFIX + 'name';
  const HISTORY_DAYS = 60;
  const SCHEDULE_DAYS = 7;
  const PAST_DAYS = 7;
  const DEFAULT_DEADLINE = '12:50';

  const els = {
    title: document.getElementById('day-title'),
    date: document.getElementById('day-date'),
    dateRow: document.getElementById('day-date-row'),
    viewNote: document.getElementById('day-view-note'),
    status: document.getElementById('day-status'),
    deadline: document.getElementById('day-deadline'),
    updated: document.getElementById('day-updated'),
    subtitle: document.getElementById('day-subtitle'),
    refreshBtn: document.getElementById('refresh-btn'),
    pullIndicator: document.getElementById('pull-indicator'),
    pullLabel: document.getElementById('pull-label'),
    shell: document.querySelector('.shell'),
    formPanel: document.getElementById('form-panel'),
    formHeading: document.getElementById('form-heading'),
    formSummaryHint: document.getElementById('form-summary-hint'),
    todayBtn: document.getElementById('today-btn'),
    editHint: document.getElementById('edit-hint'),
    closedCommentHint: document.getElementById('closed-comment-hint'),
    pastCommentHint: document.getElementById('past-comment-hint'),
    needFieldset: document.getElementById('need-fieldset'),
    noteLabelText: document.getElementById('note-label-text'),
    form: document.getElementById('need-form'),
    name: document.getElementById('name'),
    note: document.getElementById('note'),
    submit: document.getElementById('submit-btn'),
    cancel: document.getElementById('cancel-btn'),
    formMessage: document.getElementById('form-message'),
    listPanel: document.getElementById('list-panel'),
    listHeading: document.getElementById('list-heading'),
    list: document.getElementById('entry-list'),
    empty: document.getElementById('list-empty'),
    counts: document.getElementById('counts'),
    listTab: document.getElementById('tab-list'),
    listBadge: document.getElementById('list-badge'),
    schedulePanel: document.getElementById('schedule-panel'),
    schedule: document.getElementById('week-schedule'),
    scheduleEmpty: document.getElementById('schedule-empty'),
    pastPanel: document.getElementById('past-panel'),
    pastList: document.getElementById('past-list'),
    pastEmpty: document.getElementById('past-empty'),
    organizer: document.getElementById('organizer'),
    orgLogin: document.getElementById('org-login'),
    orgWorkspace: document.getElementById('org-workspace'),
    orgUnlock: document.getElementById('org-unlock'),
    orgLock: document.getElementById('org-lock'),
    orgPin: document.getElementById('org-pin'),
    orgDate: document.getElementById('org-date'),
    orgDeadline: document.getElementById('org-deadline'),
    orgCount: document.getElementById('org-count'),
    orgName: document.getElementById('org-name'),
    orgSetDay: document.getElementById('org-set-day'),
    orgNewPin: document.getElementById('org-new-pin'),
    orgNewPinConfirm: document.getElementById('org-new-pin-confirm'),
    orgChangePin: document.getElementById('org-change-pin'),
    orgHistory: document.getElementById('org-history'),
    orgHistoryEmpty: document.getElementById('org-history-empty'),
    orgActions: document.getElementById('org-actions'),
    orgMessage: document.getElementById('org-message'),
    version: document.getElementById('app-version'),
    statusModal: document.getElementById('status-modal'),
    statusModalDate: document.getElementById('status-modal-date'),
    statusModalStatus: document.getElementById('status-modal-status'),
    statusModalTitle: document.getElementById('status-modal-title'),
    statusModalBody: document.getElementById('status-modal-body'),
    statusModalClose: document.getElementById('status-modal-close'),
    noticeBanner: document.getElementById('notice-banner'),
    noticeBannerLabel: document.getElementById('notice-banner-label'),
    noticeBannerText: document.getElementById('notice-banner-text'),
    noticeBannerClose: document.getElementById('notice-banner-close')
  };

  let state = {
    day: null,
    entries: [],
    mine: null,
    apiVersion: null,
    history: [],
    historyLoadedForPin: '',
    schedule: [],
    past: []
  };
  const appVersion = String(window.APP_VERSION || '0.0.0');
  let historyTimer = null;
  let orgUnlocked = false;
  let scheduleTimer = null;
  let refreshPromise = null;
  let lastResumeRefreshAt = 0;
  let statusModalOpen = false;
  let dateFlashTimer = null;
  let bootActive = true;
  let dayBlockUi = true;
  let schedulePromise = null;
  let pastPromise = null;
  const loadState = {
    day: 'loading',
    schedule: 'pending',
    past: 'pending'
  };
  const loadProgress = {
    schedule: 0,
    past: 0
  };

  function renderVersion() {
    if (!els.version) return;
    if (state.apiVersion && state.apiVersion !== appVersion) {
      els.version.textContent = 'v' + appVersion + ' / API v' + state.apiVersion;
      return;
    }
    els.version.textContent = 'v' + appVersion;
  }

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

  function storageKey(date) {
    return STORAGE_PREFIX + date;
  }

  function loadMine(date) {
    try {
      const raw = localStorage.getItem(storageKey(date));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.id || !parsed.editToken) return null;
      return parsed;
    } catch (err) {
      return null;
    }
  }

  function saveMine(date, mine) {
    localStorage.setItem(storageKey(date), JSON.stringify(mine));
  }

  function clearMine(date) {
    localStorage.removeItem(storageKey(date));
  }

  function loadRememberedName() {
    try {
      return String(localStorage.getItem(NAME_KEY) || '').trim();
    } catch (err) {
      return '';
    }
  }

  function saveRememberedName(name) {
    const value = String(name || '').trim();
    if (!value) return;
    try {
      localStorage.setItem(NAME_KEY, value);
    } catch (err) {}
  }

  function prefillNameInput(input) {
    if (!input || input.dataset.nameTouched === '1' || input.value.trim()) return;
    const name = loadRememberedName();
    if (name) input.value = name;
  }

  function orgCountApplies() {
    const statusInput = document.querySelector('input[name="day-status"]:checked');
    const date = (els.orgDate && els.orgDate.value) || currentDate();
    return Boolean(statusInput && statusInput.value === '営業中' && date && !isPastDate(date));
  }

  function syncOrgCountFields() {
    if (!els.orgCount) return;
    const show = orgCountApplies();
    els.orgCount.hidden = !show;
    if (show) prefillNameInput(els.orgName);
  }

  async function syncAdminCount(date, name, need) {
    const mine = loadMine(date);
    let data;
    if (mine && mine.id && mine.editToken) {
      data = await api('selfUpdate', {
        id: mine.id,
        editToken: mine.editToken,
        name: name,
        need: need,
        note: mine.note || '',
        date: date
      });
    } else {
      data = await api('add', {
        name: name,
        need: need,
        note: '',
        date: date
      });
    }
    if (data && data.id && data.editToken) {
      saveMine(date, {
        id: data.id,
        editToken: data.editToken,
        name: (data.mine && data.mine.name) || name,
        need: (data.mine && data.mine.need) || need,
        note: (data.mine && data.mine.note) || '',
        date: date
      });
    }
    saveRememberedName(name);
    return data;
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

  function formatDateShort(iso) {
    const parts = iso.split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    return new Intl.DateTimeFormat('ja-JP', {
      month: 'numeric',
      day: 'numeric',
      weekday: 'short'
    }).format(d);
  }

  function shiftDateIso(iso, deltaDays) {
    const parts = String(iso).split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    d.setDate(d.getDate() + deltaDays);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function scheduleDatesFromToday() {
    const start = todayJst();
    const dates = [];
    for (let i = 0; i < SCHEDULE_DAYS; i++) {
      dates.push(shiftDateIso(start, i));
    }
    return dates;
  }

  function pastDatesBeforeToday() {
    const start = todayJst();
    const dates = [];
    for (let i = 1; i <= PAST_DAYS; i++) {
      dates.push(shiftDateIso(start, -i));
    }
    return dates;
  }

  function isPastDate(date) {
    return Boolean(date) && date < todayJst();
  }

  function isCommentOnlyDay(day) {
    return Boolean(day) && (day.status === 'お休み' || isPastDate(day.date));
  }

  function displaySubtitle(day) {
    const raw = String((day && day.subtitle) || '').trim();
    if (!day || day.date === todayJst() || !raw) return raw;
    return raw.replace(/本日の/g, 'この日の').replace(/本日は/g, 'この日は');
  }

  function formatUpdatedAt(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('ja-JP', {
      timeZone: 'Asia/Tokyo',
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(d);
  }

  function normalizeDeadline(value) {
    const raw = String(value || '').trim();
    const m = raw.match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return DEFAULT_DEADLINE;
    const hh = Number(m[1]);
    const mm = Number(m[2]);
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return DEFAULT_DEADLINE;
    return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  }

  function nowJstParts() {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tokyo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(new Date());
    const map = {};
    parts.forEach(function (p) {
      if (p.type !== 'literal') map[p.type] = p.value;
    });
    return {
      date: map.year + '-' + map.month + '-' + map.day,
      time: map.hour + ':' + map.minute
    };
  }

  function isPastDeadline(day) {
    if (!day || !day.date) return false;
    const deadline = normalizeDeadline(day.deadline);
    const now = nowJstParts();
    if (now.date > day.date) return true;
    if (now.date < day.date) return false;
    return now.time >= deadline;
  }

  function loadStatusSeen() {
    try {
      const raw = localStorage.getItem(STATUS_SEEN_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.date || !parsed.status) return null;
      return parsed;
    } catch (err) {
      return null;
    }
  }

  function saveStatusSeen(day) {
    if (!day || !day.date) return;
    localStorage.setItem(STATUS_SEEN_KEY, JSON.stringify({
      date: day.date,
      status: day.status || '未設定'
    }));
  }

  function statusModalCopy(day) {
    const status = day.status || '未設定';
    const deadline = normalizeDeadline(day.deadline);
    if (status === 'お休み') {
      return {
        title: '本日はお休みです',
        body: '要否は送れませんが、名前とコメントは書けます。'
      };
    }
    if (status === '未設定') {
      return {
        title: '開催はまだ未設定です',
        body: '管理者の反映前です。要否の送信はできますが、営業中かどうかはこれから決まります。'
      };
    }
    return {
      title: '本日は営業中です',
      body: '締切は ' + deadline + ' です。締切後の送信もできますが「遅れ」と表示されます。'
    };
  }

  function hideStatusModal() {
    if (!els.statusModal) return;
    els.statusModal.hidden = true;
    statusModalOpen = false;
    document.body.style.overflow = '';
  }

  function showStatusModal(day) {
    if (!els.statusModal || !day) return;
    const copy = statusModalCopy(day);
    els.statusModalDate.textContent = formatDateJa(day.date);
    els.statusModalStatus.textContent = day.status || '未設定';
    els.statusModalStatus.className =
      'status-modal__status day-status--' + (day.status || '未設定');
    els.statusModalTitle.textContent = copy.title;
    els.statusModalBody.textContent = copy.body;
    els.statusModal.hidden = false;
    statusModalOpen = true;
    document.body.style.overflow = 'hidden';
    if (els.statusModalClose) els.statusModalClose.focus();
  }

  function progressEl(name) {
    return document.querySelector('[data-progress="' + name + '"]');
  }

  function setTabProgress(name, options) {
    const opts = options || {};
    const box = progressEl(name);
    if (!box) return;
    const label = box.querySelector('.tab-progress__label');
    const fill = box.querySelector('.tab-progress__fill');
    const count = box.querySelector('.tab-progress__count');
    const total = opts.total || 0;
    const done = Math.max(0, Math.min(total || 0, opts.done || 0));
    const indeterminate = Boolean(opts.indeterminate) || !total;
    box.hidden = !opts.visible;
    box.classList.toggle('is-indeterminate', Boolean(opts.visible) && indeterminate);
    box.setAttribute('aria-busy', opts.visible ? 'true' : 'false');
    if (label && opts.label) label.textContent = opts.label;
    if (fill) fill.style.width = indeterminate ? '' : Math.round((done / total) * 100) + '%';
    if (count) {
      count.hidden = indeterminate;
      if (!indeterminate) count.textContent = done + ' / ' + total;
    }
  }

  function panelForProgress(name) {
    if (name === 'form') return els.formPanel;
    if (name === 'list') return els.listPanel;
    if (name === 'schedule') return els.schedulePanel;
    if (name === 'past') return els.pastPanel;
    return null;
  }

  function syncLoadProgress() {
    const dayWaiting = dayBlockUi && loadState.day === 'loading';
    document.body.classList.toggle('is-loading-day', dayWaiting);
    const scheduleWaiting =
      loadState.schedule !== 'error' &&
      loadState.schedule !== 'ready' &&
      !(state.schedule && state.schedule.length);
    const pastWaiting =
      loadState.past !== 'error' &&
      loadState.past !== 'ready' &&
      !(state.past && state.past.length);

    [
      {
        name: 'form',
        waiting: dayWaiting,
        label: 'この日の内容を読み込み中…',
        indeterminate: true
      },
      {
        name: 'list',
        waiting: dayWaiting,
        label: '一覧を読み込み中…',
        indeterminate: true
      },
      {
        name: 'schedule',
        waiting: scheduleWaiting,
        label: loadState.schedule === 'pending' ? '予定の読み込みを準備中…' : '予定を読み込み中…',
        done: loadProgress.schedule,
        total: SCHEDULE_DAYS,
        indeterminate: loadState.schedule === 'pending'
      },
      {
        name: 'past',
        waiting: pastWaiting,
        label: loadState.past === 'pending' ? '過去の記録の読み込みを準備中…' : '過去の記録を読み込み中…',
        done: loadProgress.past,
        total: PAST_DAYS,
        indeterminate: loadState.past === 'pending'
      }
    ].forEach(function (item) {
      const panel = panelForProgress(item.name);
      if (panel) panel.classList.toggle('is-awaiting', item.waiting);
      setTabProgress(item.name, {
        visible: item.waiting,
        label: item.label,
        done: item.done,
        total: item.total,
        indeterminate: item.indeterminate
      });
    });
  }

  function finishBootDayLoad() {
    bootActive = false;
    dayBlockUi = false;
    loadState.day = state.day ? 'ready' : 'error';
    syncLoadProgress();
    if (state.day) maybeShowStatusModal(state.day);
  }

  function maybeShowStatusModal(day) {
    if (bootActive) return;
    if (!day || day.date !== todayJst()) return;
    if (statusModalOpen) return;
    const seen = loadStatusSeen();
    if (seen && seen.date === day.date && seen.status === day.status) return;
    showStatusModal(day);
  }

  function dismissStatusModal() {
    if (state.day) saveStatusSeen(state.day);
    hideStatusModal();
  }

  function setMessage(el, text, isError) {
    el.textContent = text || '';
    el.classList.toggle('is-error', Boolean(isError));
  }

  let noticeTimer = null;

  function hideNotice() {
    if (noticeTimer) {
      window.clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    if (!els.noticeBanner) return;
    els.noticeBanner.hidden = true;
    els.noticeBanner.classList.remove('is-error', 'is-pending');
  }

  function showNotice(text, options) {
    const opts = options || {};
    if (!els.noticeBanner || !els.noticeBannerText) return;
    if (!text) {
      hideNotice();
      return;
    }
    if (noticeTimer) {
      window.clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    const pending = Boolean(opts.pending);
    const isError = Boolean(opts.error);
    els.noticeBanner.hidden = false;
    els.noticeBanner.classList.toggle('is-error', isError);
    els.noticeBanner.classList.toggle('is-pending', pending);
    els.noticeBanner.setAttribute('role', isError ? 'alert' : 'status');
    if (els.noticeBannerLabel) {
      els.noticeBannerLabel.textContent = pending ? '更新中' : (isError ? 'できませんでした' : '更新しました');
    }
    els.noticeBannerText.textContent = text;
    if (!pending && !isError) {
      noticeTimer = window.setTimeout(hideNotice, 4500);
    }
  }

  function setActionMessage(el, text, isError) {
    setMessage(el, text, isError);
    if (!text) {
      hideNotice();
      return;
    }
    showNotice(text, {
      error: Boolean(isError),
      pending: /中…$/.test(text)
    });
  }

  function iconEl(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#icon-' + name);
    svg.appendChild(use);
    return svg;
  }

  function setLabeledText(el, icon, text) {
    if (!el) return;
    el.textContent = '';
    if (icon) el.appendChild(iconEl(icon));
    el.appendChild(document.createTextNode(text));
  }

  function statusIconName(status) {
    if (status === '営業中') return 'cup';
    if (status === 'お休み') return 'moon';
    return 'dot';
  }

  function needIconName(need) {
    if (need === '必要') return 'cup';
    if (need === '不要') return 'cup-empty';
    if (need === 'コメント') return 'bubble';
    return 'dot';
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

  function syncMineFromList() {
    if (!state.mine || !state.day) return;
    const found = (state.entries || []).find(function (p) {
      return p.id === state.mine.id;
    });
    if (!found) {
      clearMine(state.day.date);
      state.mine = null;
      return;
    }
    state.mine = Object.assign({}, state.mine, {
      name: found.name,
      need: found.need,
      note: found.note || '',
      date: state.day.date
    });
    saveMine(state.day.date, state.mine);
  }

  function tabThumbTarget(tab) {
    if (!tab) return null;
    return tab.classList.contains('tab--primary')
      ? tab.querySelector('.tab__fab') || tab
      : tab;
  }

  function layoutBoxIn(el, ancestor) {
    let left = 0;
    let top = 0;
    let node = el;
    while (node && node !== ancestor) {
      left += node.offsetLeft;
      top += node.offsetTop;
      node = node.offsetParent;
    }
    if (node !== ancestor) return null;
    return {
      left: left,
      top: top,
      width: el.offsetWidth,
      height: el.offsetHeight
    };
  }

  const TAB_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
  const TAB_PRESS_MS = 720;
  const TAB_RELEASE_MS = 1100;
  const THUMB_PRESS_MS = 700;
  const THUMB_RELEASE_MS = 1000;
  let pressedTab = null;
  let tabThumbMotionReady = false;

  function tabMotionReduced() {
    return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function stopTabAnimations(el) {
    if (!el || !el.getAnimations) return;
    Array.prototype.forEach.call(el.getAnimations(), function (anim) {
      anim.cancel();
    });
  }

  function playTabAnimation(el, keyframes, duration) {
    if (!el || tabMotionReduced() || !el.animate || !duration) return;
    stopTabAnimations(el);
    el.animate(keyframes, {
      duration: duration,
      easing: TAB_EASE,
      fill: 'none'
    });
  }

  function snapshotTabThumb(thumb) {
    const style = getComputedStyle(thumb);
    return {
      transform: style.transform,
      width: style.width,
      height: style.height,
      borderRadius: style.borderRadius
    };
  }

  function syncTabThumb(tab, options) {
    const bar = document.querySelector('.tabs');
    const thumb = bar && bar.querySelector('.tabs__thumb');
    const active = tab || (bar && bar.querySelector('.tab.is-pressing')) || (bar && bar.querySelector('.tab.is-active'));
    if (!bar || !thumb || !active) return;
    const animate = Boolean(options && options.animate) && tabThumbMotionReady && !tabMotionReduced();
    const from = animate ? snapshotTabThumb(thumb) : null;
    stopTabAnimations(thumb);
    const target = tabThumbTarget(active);
    const pressed = bar.classList.contains('is-pressed') &&
      !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const box = layoutBoxIn(target, bar);
    let left;
    let top;
    let width;
    let height;
    if (box) {
      left = box.left;
      top = box.top;
      width = box.width;
      height = box.height;
    } else {
      const barRect = bar.getBoundingClientRect();
      const rect = target.getBoundingClientRect();
      const scaleX = barRect.width ? bar.offsetWidth / barRect.width : 1;
      const scaleY = barRect.height ? bar.offsetHeight / barRect.height : 1;
      left = (rect.left - barRect.left) * scaleX;
      top = (rect.top - barRect.top) * scaleY;
      width = rect.width * scaleX;
      height = rect.height * scaleY;
    }
    const scale = pressed ? 1.56 : 1;
    if (pressed) {
      const barRect = bar.getBoundingClientRect();
      const currentBarScale = bar.offsetWidth ? barRect.width / bar.offsetWidth : 1;
      const targetBarScale = currentBarScale < 1.04 ? 1.08 : currentBarScale;
      const grow = targetBarScale / currentBarScale;
      const centerX = barRect.left + barRect.width / 2;
      const growX = width * (scale - 1) / 2;
      const margin = 4;
      let visualLeft = barRect.left + (left - growX) * currentBarScale;
      let visualRight = barRect.left + (left + width + growX) * currentBarScale;
      visualLeft = centerX + (visualLeft - centerX) * grow;
      visualRight = centerX + (visualRight - centerX) * grow;
      if (visualLeft < margin) left += (margin - visualLeft) / targetBarScale;
      if (visualRight > window.innerWidth - margin) {
        left -= (visualRight - (window.innerWidth - margin)) / targetBarScale;
      }
    }
    thumb.style.width = width + 'px';
    thumb.style.height = height + 'px';
    thumb.style.transform = 'translate(' + left + 'px, ' + top + 'px) scale(' + scale + ')';
    thumb.classList.toggle('is-round', target !== active);
    bar.classList.add('is-ready');
    if (animate && from) {
      playTabAnimation(thumb, [
        {
          transform: from.transform,
          width: from.width,
          height: from.height,
          borderRadius: from.borderRadius
        },
        {
          transform: thumb.style.transform,
          width: thumb.style.width,
          height: thumb.style.height,
          borderRadius: getComputedStyle(thumb).borderRadius
        }
      ], options.duration || THUMB_RELEASE_MS);
    }
  }

  function tabPressMotionNodes(bar) {
    return Array.prototype.slice.call(bar.querySelectorAll('.tab > .icon, .tab > span, .tab__fab'));
  }

  function setTabPressed(tab, pressed) {
    const bar = document.querySelector('.tabs');
    if (!bar) return;
    const animate = tabThumbMotionReady && !tabMotionReduced();
    const fromBar = getComputedStyle(bar).transform;
    const motionFrom = tabPressMotionNodes(bar).map(function (el) {
      return { el: el, transform: getComputedStyle(el).transform };
    });
    Array.prototype.forEach.call(bar.querySelectorAll('.tab'), function (item) {
      item.classList.toggle('is-pressing', Boolean(pressed) && item === tab);
    });
    bar.classList.toggle('is-pressed', Boolean(pressed));
    stopTabAnimations(bar);
    motionFrom.forEach(function (item) {
      stopTabAnimations(item.el);
    });
    syncTabThumb(tab || null, {
      animate: animate,
      duration: pressed ? THUMB_PRESS_MS : THUMB_RELEASE_MS
    });
    if (!animate) return;
    playTabAnimation(bar, [
      { transform: fromBar },
      { transform: getComputedStyle(bar).transform }
    ], pressed ? TAB_PRESS_MS : TAB_RELEASE_MS);
    motionFrom.forEach(function (item) {
      playTabAnimation(item.el, [
        { transform: item.transform },
        { transform: getComputedStyle(item.el).transform }
      ], pressed ? 500 : 900);
    });
  }

  function selectTab(name) {
    const tabs = document.querySelectorAll('.tab');
    Array.prototype.forEach.call(tabs, function (tab) {
      const selected = tab.getAttribute('data-tab') === name;
      tab.classList.toggle('is-active', selected);
      tab.setAttribute('aria-selected', selected ? 'true' : 'false');
      tab.tabIndex = selected ? 0 : -1;
    });
    Array.prototype.forEach.call(document.querySelectorAll('.tab-panel'), function (panel) {
      panel.hidden = panel.getAttribute('data-tab') !== name;
    });
    window.scrollTo(0, 0);
    syncTabThumb(null, {
      animate: tabThumbMotionReady,
      duration: THUMB_RELEASE_MS
    });
    syncLoadProgress();
  }

  function openPanel(panel) {
    if (!panel) return;
    const tab = panel.getAttribute('data-tab');
    if (tab) selectTab(tab);
  }

  function setupTabs() {
    const tablist = document.querySelector('.tabs');
    if (!tablist) return;
    tablist.addEventListener('pointerdown', function (event) {
      const tab = event.target.closest('.tab');
      if (!tab || event.button) return;
      pressedTab = tab;
      setTabPressed(tab, true);
    });
    function releaseTabPress(event) {
      const tab = pressedTab;
      pressedTab = null;
      const endedOnTab = event && event.type === 'pointerup' && event.target &&
        event.target.closest && event.target.closest('.tab') === tab;
      setTabPressed(endedOnTab ? tab : null, false);
    }
    window.addEventListener('pointerup', releaseTabPress);
    window.addEventListener('pointercancel', releaseTabPress);
    tablist.addEventListener('click', function (event) {
      const tab = event.target.closest('.tab');
      if (!tab) return;
      selectTab(tab.getAttribute('data-tab'));
    });
    tablist.addEventListener('keydown', function (event) {
      const tabs = Array.prototype.slice.call(tablist.querySelectorAll('.tab'));
      const current = tabs.indexOf(document.activeElement);
      if (current < 0) return;
      let next = current;
      if (event.key === 'ArrowRight') next = (current + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') next = (current - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = tabs.length - 1;
      else return;
      event.preventDefault();
      tabs[next].focus();
      selectTab(tabs[next].getAttribute('data-tab'));
    });
    selectTab('form');
    tabThumbMotionReady = true;
    window.addEventListener('resize', function () {
      syncTabThumb();
    });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        syncTabThumb();
      });
    }
  }

  function renderFormMode() {
    const past = state.day && isPastDate(state.day.date);
    const editing = Boolean(state.mine) && !past;
    const closed = state.day && state.day.status === 'お休み';
    const commentOnly = isCommentOnlyDay(state.day);
    const isToday = state.day && state.day.date === todayJst();

    if (els.formHeading) {
      setLabeledText(els.formHeading, commentOnly ? 'bubble' : 'cup', commentOnly ? 'コメント' : '要否');
    }
    const formTabIcon = document.querySelector('#tab-form use');
    if (formTabIcon) {
      formTabIcon.setAttribute('href', commentOnly ? '#icon-bubble' : '#icon-cup');
    }
    if (els.formSummaryHint) {
      if (past) {
        els.formSummaryHint.textContent = '過去の日はコメント追記可';
      } else if (closed) {
        els.formSummaryHint.textContent = editing ? '自分のコメントを変更' : 'お休みでもコメント可';
      } else if (editing) {
        els.formSummaryHint.textContent = '自分の回答を変更';
      } else if (state.day && !isToday) {
        els.formSummaryHint.textContent = formatDateShort(state.day.date) + 'の要否を送る';
      } else {
        els.formSummaryHint.textContent = '名前と要否を送る';
      }
    }
    els.editHint.hidden = !editing;
    if (els.closedCommentHint) els.closedCommentHint.hidden = past || !closed;
    if (els.pastCommentHint) els.pastCommentHint.hidden = !past;
    if (els.todayBtn) els.todayBtn.hidden = !state.day || Boolean(isToday);
    if (els.needFieldset) els.needFieldset.hidden = Boolean(commentOnly);
    if (els.noteLabelText) {
      els.noteLabelText.textContent = '';
      els.noteLabelText.appendChild(iconEl('bubble'));
      if (commentOnly) {
        els.noteLabelText.appendChild(document.createTextNode('コメント'));
      } else {
        els.noteLabelText.appendChild(document.createTextNode('ひとこと '));
        const optional = document.createElement('span');
        optional.className = 'optional';
        optional.textContent = '任意';
        els.noteLabelText.appendChild(optional);
      }
    }
    if (els.note) {
      els.note.placeholder = commentOnly ? 'ひとことどうぞ' : '少し多めに';
    }
    els.cancel.hidden = !editing;
    els.submit.textContent = editing
      ? (closed ? 'コメントを変更' : '変更する')
      : (commentOnly ? 'コメントを送る' : '送信する');

    if (editing) {
      els.name.value = state.mine.name || '';
      els.note.value = state.mine.note || '';
      const needRadio = els.form.querySelector(
        'input[name="need"][value="' + (state.mine.need || '必要') + '"]'
      );
      if (needRadio) needRadio.checked = true;
    } else {
      prefillNameInput(els.name);
    }

    els.formPanel.classList.remove('is-disabled');
    els.submit.disabled = false;
    els.cancel.disabled = false;
    Array.prototype.forEach.call(els.form.elements, function (el) {
      if (el === els.submit || el === els.cancel) return;
      if (commentOnly && (el.name === 'need' || (el.closest && el.closest('#need-fieldset')))) {
        el.disabled = true;
        return;
      }
      el.disabled = false;
    });
  }

  function updateViewNote(day) {
    if (!els.viewNote || !day) return;
    const isToday = day.date === todayJst();
    if (els.dateRow) els.dateRow.classList.toggle('is-switched', !isToday);
    if (isToday) {
      els.viewNote.hidden = true;
      els.viewNote.textContent = '';
      return;
    }
    els.viewNote.hidden = false;
    if (isPastDate(day.date)) {
      els.viewNote.textContent =
        formatDateShort(day.date) + ' を表示中。変更はできず、コメントの追記ができます';
      return;
    }
    els.viewNote.textContent = day.status === 'お休み'
      ? formatDateShort(day.date) + ' を表示中。お休みでもコメントは書けます'
      : formatDateShort(day.date) + ' を表示中。この日の要否も登録できます';
  }

  function emphasizeDateSwitch() {
    if (!els.dateRow) return;
    els.dateRow.classList.remove('is-flash');
    // reflow so the animation can replay
    void els.dateRow.offsetWidth;
    els.dateRow.classList.add('is-flash');
    if (dateFlashTimer) window.clearTimeout(dateFlashTimer);
    dateFlashTimer = window.setTimeout(function () {
      els.dateRow.classList.remove('is-flash');
    }, 900);
    if (els.dateRow && els.dateRow.scrollIntoView) {
      els.dateRow.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function syncBrandOffset() {
    const brand = document.querySelector('.brand');
    const shell = document.querySelector('.shell');
    if (!brand || !shell) return;
    const gap = parseFloat(getComputedStyle(shell).rowGap || getComputedStyle(shell).gap) || 20;
    document.documentElement.style.setProperty('--brand-offset', (brand.offsetHeight + gap) + 'px');
  }

  function renderDay(day) {
    if (!day) return;
    const isToday = day.date === todayJst();
    const deadline = normalizeDeadline(day.deadline);
    const pastDeadline = isPastDeadline(day);
    els.title.textContent = day.title || 'お昼のドリップ';
    els.date.textContent = formatDateJa(day.date);
    els.subtitle.textContent = displaySubtitle(day);
    els.status.hidden = false;
    els.status.textContent = day.status;
    els.status.className = 'day-status day-status--' + day.status;
    document.body.classList.toggle('is-future-day', day.date > todayJst());
    document.body.classList.toggle('is-past-day', isPastDate(day.date));
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute(
        'content',
        isPastDate(day.date) ? '#1a1218' : (day.date > todayJst() ? '#0c1824' : '#1c1410')
      );
    }
    updateViewNote(day);

    if (els.deadline) {
      els.deadline.hidden = false;
      els.deadline.textContent = '締切 ' + deadline + (pastDeadline ? '（以降）' : '');
      els.deadline.classList.toggle('is-past', pastDeadline);
    }

    const updatedLabel = formatUpdatedAt(day.updatedAt);
    if (updatedLabel) {
      els.updated.hidden = false;
      els.updated.textContent = '更新 ' + updatedLabel;
    } else {
      els.updated.hidden = true;
      els.updated.textContent = '';
    }

    if (els.listHeading) {
      setLabeledText(
        els.listHeading,
        'list',
        isToday ? '一覧' : formatDateShort(day.date) + 'の一覧'
      );
    }

    document.title = (day.title || 'お昼のドリップ') + ' · ' + formatDateJa(day.date);
    setViewDate(day.date);

    Array.prototype.forEach.call(
      document.querySelectorAll('input[name="day-status"]'),
      function (radio) {
        radio.checked = radio.value === day.status;
      }
    );
    if (els.orgDeadline) els.orgDeadline.value = deadline;
    syncOrgCountFields();

    renderFormMode();
    renderHistory();

    const msg = els.formMessage.textContent || '';
    const keepActionMsg =
      msg.indexOf('登録') !== -1 ||
      msg.indexOf('変更') !== -1 ||
      msg.indexOf('取消') !== -1 ||
      msg.indexOf('最新') !== -1 ||
      msg.indexOf('表示中') !== -1 ||
      msg.indexOf('戻しました') !== -1 ||
      msg.indexOf('追記') !== -1;

    if (isPastDate(day.date)) {
      if (!keepActionMsg) {
        setMessage(els.formMessage, '過去の日です。コメントの追記はできます');
      }
    } else if (day.status === 'お休み') {
      if (!keepActionMsg) {
        setMessage(els.formMessage, 'お休みの日です。コメントは送れます');
      }
    } else if (day.status === '未設定') {
      if (!keepActionMsg) {
        setMessage(els.formMessage, '開催はまだ未設定です。要否の送信はできます');
      }
    } else if (pastDeadline) {
      if (!keepActionMsg) {
        setMessage(
          els.formMessage,
          '締切（' + deadline + '）を過ぎています。送信はできますが「遅れ」と表示されます'
        );
      }
    } else if (!keepActionMsg &&
               (msg.indexOf('お休み') !== -1 ||
                msg.indexOf('締切') !== -1 ||
                msg.indexOf('未設定') !== -1 ||
                msg.indexOf('過去') !== -1)) {
      setMessage(els.formMessage, '');
    }
    syncBrandOffset();
  }

  function listBadgeInfo(counts) {
    if (!counts) return { count: 0, label: '書き込み' };
    const day = state.day;
    if (day && day.date === todayJst() && day.status !== 'お休み') {
      return { count: Number(counts['必要'] || 0), label: '必要' };
    }
    if (day && day.status === 'お休み') {
      return { count: Number(counts['コメント'] || counts.total || 0), label: 'コメント' };
    }
    return { count: Number(counts.total || 0), label: '書き込み' };
  }

  function renderListBadge(counts) {
    if (!els.listBadge || !els.listTab) return;
    const info = listBadgeInfo(counts);
    const show = info.count > 0;
    els.listBadge.hidden = !show;
    els.listBadge.textContent = info.count > 99 ? '99+' : String(info.count);
    els.listTab.setAttribute('aria-label', show ? '一覧、' + info.label + ' ' + info.count + '件' : '一覧');
  }

  function renderCounts(counts) {
    renderListBadge(counts);
    if (!counts) {
      els.counts.textContent = '';
      return;
    }
    const closed = state.day && state.day.status === 'お休み';
    if (closed) {
      els.counts.textContent = 'コメント ' + (counts['コメント'] || counts.total || 0);
      return;
    }
    if (state.day && isPastDate(state.day.date) && (counts['コメント'] || 0) > 0) {
      els.counts.textContent =
        '必要 ' + (counts['必要'] || 0) +
        ' / 不要 ' + (counts['不要'] || 0) +
        ' / コメント ' + (counts['コメント'] || 0);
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
    const mineId = state.mine && state.mine.id;

    items
      .slice()
      .sort(function (a, b) {
        return String(a.createdAt).localeCompare(String(b.createdAt));
      })
      .forEach(function (p, index) {
        const li = document.createElement('li');
        li.style.animationDelay = Math.min(index * 0.04, 0.4) + 's';
        if (mineId && p.id === mineId) li.classList.add('is-mine');
        if (p.late) li.classList.add('is-late');

        const name = document.createElement('span');
        name.className = 'person__name';
        name.textContent = p.name + (mineId && p.id === mineId ? '（自分）' : '');

        const badges = document.createElement('span');
        badges.className = 'person__badges';

        if (p.need) {
          const badge = document.createElement('span');
          badge.className = 'badge badge--' + p.need;
          badge.appendChild(iconEl(needIconName(p.need)));
          badge.appendChild(document.createTextNode(p.need));
          badges.appendChild(badge);
        }

        if (p.late) {
          const late = document.createElement('span');
          late.className = 'badge badge--late';
          late.appendChild(iconEl('clock'));
          late.appendChild(document.createTextNode('遅れ'));
          badges.appendChild(late);
        }

        li.appendChild(name);
        li.appendChild(badges);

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
    if (!orgUnlocked || !pin) {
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
      const needs = p.need === 'コメント' ? ['コメント'] : ['必要', '不要'];
      needs.forEach(function (need) {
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

  function clearHistoryUi() {
    state.history = [];
    state.historyLoadedForPin = '';
    els.orgHistory.hidden = true;
    els.orgHistory.innerHTML = '';
    els.orgHistoryEmpty.hidden = true;
  }

  function renderHistory() {
    const pin = els.orgPin.value.trim();
    if (!orgUnlocked || !pin) {
      clearHistoryUi();
      return;
    }

    const items = state.history || [];
    els.orgHistory.innerHTML = '';
    els.orgHistoryEmpty.hidden = items.length > 0;
    els.orgHistory.hidden = items.length === 0;
    const current = state.day && state.day.date;

    items.forEach(function (day) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'history-item' + (day.date === current ? ' is-current' : '');

      const dateEl = document.createElement('span');
      dateEl.className = 'history-item__date';
      dateEl.textContent = formatDateShort(day.date) +
        (day.date === todayJst() ? '（本日）' : '');

      const statusEl = document.createElement('span');
      statusEl.className = 'history-item__status history-item__status--' + day.status;
      statusEl.textContent = day.status;

      const meta = document.createElement('span');
      meta.className = 'history-item__meta';
      const counts = day.counts || {};
      const updatedLabel = formatUpdatedAt(day.updatedAt);
      meta.textContent = (day.status === 'お休み'
        ? 'コメント ' + (counts['コメント'] || counts.total || 0)
        : '必要 ' + (counts['必要'] || 0) +
          ' / 不要 ' + (counts['不要'] || 0)) +
        (updatedLabel ? ' · 更新 ' + updatedLabel : '');

      btn.appendChild(dateEl);
      btn.appendChild(statusEl);
      btn.appendChild(meta);
      btn.addEventListener('click', function () {
        loadHistoryDate(day.date);
      });
      li.appendChild(btn);
      els.orgHistory.appendChild(li);
    });
  }

  function setOrgUnlocked(unlocked) {
    orgUnlocked = Boolean(unlocked);
    if (els.orgLogin) els.orgLogin.hidden = orgUnlocked;
    if (els.orgWorkspace) els.orgWorkspace.hidden = !orgUnlocked;
    if (!orgUnlocked) {
      if (els.orgPin) els.orgPin.value = '';
      if (els.orgNewPin) els.orgNewPin.value = '';
      if (els.orgNewPinConfirm) els.orgNewPinConfirm.value = '';
      clearHistoryUi();
      renderOrganizerActions([]);
    } else {
      syncOrgCountFields();
    }
  }

  async function unlockOrganizer() {
    const pin = els.orgPin && els.orgPin.value.trim();
    if (!pin) {
      setActionMessage(els.orgMessage, 'PIN を入力してください', true);
      return;
    }
    if (els.orgUnlock) els.orgUnlock.disabled = true;
    setActionMessage(els.orgMessage, '確認中…');
    try {
      if (!isConfigured()) {
        setOrgUnlocked(true);
        state.history = [{
          date: currentDate(),
          status: (state.day && state.day.status) || '未設定',
          updatedAt: (state.day && state.day.updatedAt) || '',
          counts: { '必要': 1, '不要': 1, total: 2 }
        }];
        state.historyLoadedForPin = pin;
        renderHistory();
        renderOrganizerActions(state.entries);
        setActionMessage(els.orgMessage, '');
        return;
      }
      const data = await api('history', { pin: pin, days: HISTORY_DAYS });
      if (!data || !data.ok) throw new Error((data && data.error) || 'history_failed');
      setOrgUnlocked(true);
      state.history = data.days || [];
      state.historyLoadedForPin = pin;
      renderHistory();
      renderOrganizerActions(state.entries);
      setActionMessage(els.orgMessage, '');
    } catch (err) {
      setActionMessage(els.orgMessage, humanError(err), true);
    } finally {
      if (els.orgUnlock) els.orgUnlock.disabled = false;
    }
  }

  function lockOrganizer() {
    setOrgUnlocked(false);
    setActionMessage(els.orgMessage, '');
    if (els.orgPin) els.orgPin.focus();
  }

  async function loadHistory(force) {
    const pin = els.orgPin.value.trim();
    if (!orgUnlocked || !pin) {
      clearHistoryUi();
      return;
    }
    if (!force && state.historyLoadedForPin === pin && state.history.length) {
      renderHistory();
      return;
    }
    if (!isConfigured()) {
      state.history = [{
        date: currentDate(),
        status: (state.day && state.day.status) || '未設定',
        updatedAt: (state.day && state.day.updatedAt) || '',
        counts: { '必要': 1, '不要': 1, total: 2 }
      }];
      state.historyLoadedForPin = pin;
      renderHistory();
      return;
    }

    try {
      const data = await api('history', { pin: pin, days: HISTORY_DAYS });
      if (!data || !data.ok) throw new Error((data && data.error) || 'history_failed');
      state.history = data.days || [];
      state.historyLoadedForPin = pin;
      renderHistory();
    } catch (err) {
      clearHistoryUi();
      setActionMessage(els.orgMessage, humanError(err), true);
    }
  }

  function scheduleHistoryLoad() {
    if (historyTimer) window.clearTimeout(historyTimer);
    historyTimer = window.setTimeout(function () {
      loadHistory(true);
    }, 350);
  }

  async function loadHistoryDate(date) {
    if (state.day && state.day.date !== date) hideNotice();
    setViewDate(date);
    setMessage(els.orgMessage, '読み込み中…');
    try {
      if (!isConfigured()) {
        showDemo(date);
        setMessage(els.orgMessage, '');
        return;
      }
      await refresh(date);
      setMessage(els.orgMessage, '');
    } catch (err) {
      setActionMessage(els.orgMessage, humanError(err), true);
    }
  }

  function renderSchedule(items) {
    if (!els.schedule) return;
    const list = items || [];
    state.schedule = list;
    els.schedule.innerHTML = '';
    if (els.scheduleEmpty) els.scheduleEmpty.hidden = list.length > 0;
    const current = state.day && state.day.date;

    list.forEach(function (day) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'schedule-item' + (day.date === current ? ' is-current' : '');

      const dateEl = document.createElement('span');
      dateEl.className = 'schedule-item__date';
      dateEl.textContent = formatDateShort(day.date) +
        (day.date === todayJst() ? '（本日）' : '');

      const statusEl = document.createElement('span');
      const status = day.status || '未設定';
      statusEl.className = 'schedule-item__status schedule-item__status--' + status;
      statusEl.appendChild(iconEl(statusIconName(status)));
      statusEl.appendChild(document.createTextNode(status));

      const meta = document.createElement('span');
      meta.className = 'schedule-item__meta';
      meta.textContent = '締切 ' + normalizeDeadline(day.deadline);

      btn.appendChild(dateEl);
      btn.appendChild(statusEl);
      btn.appendChild(meta);
      btn.addEventListener('click', function () {
        loadScheduleDate(day.date);
      });
      li.appendChild(btn);
      els.schedule.appendChild(li);
    });
  }

  async function loadScheduleDate(date) {
    const previous = state.day && state.day.date;
    if (previous && previous !== date) hideNotice();
    setViewDate(date);
    if (!isConfigured()) {
      showDemo(date);
      if (previous !== date) {
        emphasizeDateSwitch();
        selectTab(isPastDate(date) ? 'list' : 'form');
      }
      return;
    }
    dayBlockUi = true;
    loadState.day = 'loading';
    syncLoadProgress();
    setMessage(els.formMessage, '読み込み中…');
    try {
      await refresh(date);
      loadState.day = 'ready';
      if (previous !== date) {
        emphasizeDateSwitch();
        selectTab(isPastDate(date) ? 'list' : 'form');
        const closed = state.day && state.day.status === 'お休み';
        if (date === todayJst()) {
          setMessage(
            els.formMessage,
            closed ? '本日の表示に戻しました。コメントは送れます' : '本日の表示に戻しました'
          );
        } else if (isPastDate(date)) {
          setMessage(
            els.formMessage,
            formatDateShort(date) + ' を表示中。変更はできず、コメントの追記ができます'
          );
        } else if (closed) {
          setMessage(
            els.formMessage,
            formatDateShort(date) + ' を表示中。お休みでもコメントは書けます'
          );
        } else {
          setMessage(
            els.formMessage,
            formatDateShort(date) + ' を表示中。この日の要否を登録できます'
          );
        }
      } else {
        setMessage(els.formMessage, '');
      }
      renderSchedule(state.schedule);
      renderPast(state.past);
    } catch (err) {
      loadState.day = state.day ? 'ready' : 'error';
      setActionMessage(els.formMessage, humanError(err), true);
    } finally {
      dayBlockUi = false;
      syncLoadProgress();
    }
  }

  async function loadWeekSchedule(options) {
    const opts = options || {};
    if (!els.schedule) return;
    if (schedulePromise) return schedulePromise;
    const dates = scheduleDatesFromToday();
    let loaded = 0;
    loadState.schedule = 'loading';
    loadProgress.schedule = 0;
    syncLoadProgress();

    function markScheduleItem() {
      loaded += 1;
      loadProgress.schedule = loaded;
      syncLoadProgress();
      if (opts.onItem) opts.onItem(loaded, dates.length);
    }

    schedulePromise = (async function () {
      if (!isConfigured()) {
        const demo = dates.map(function (date) {
          markScheduleItem();
          return {
            date: date,
            status: date === todayJst() ? ((state.day && state.day.status) || '未設定') : '未設定',
            deadline: DEFAULT_DEADLINE
          };
        });
        renderSchedule(demo);
        loadState.schedule = 'ready';
        return;
      }

      try {
        const results = await Promise.all(dates.map(function (date) {
          return api('list', { date: date }).then(function (data) {
            if (!data || !data.ok || !data.day) {
              return { date: date, status: '未設定', deadline: DEFAULT_DEADLINE };
            }
            return {
              date: data.day.date,
              status: data.day.status || '未設定',
              deadline: data.day.deadline || DEFAULT_DEADLINE
            };
          }).catch(function () {
            return { date: date, status: '未設定', deadline: DEFAULT_DEADLINE };
          }).then(function (item) {
            markScheduleItem();
            return item;
          });
        }));
        renderSchedule(results);
        loadState.schedule = 'ready';
      } catch (err) {
        loadState.schedule = 'error';
        if (els.scheduleEmpty) {
          els.schedule.innerHTML = '';
          els.scheduleEmpty.hidden = false;
        }
      }
    })().finally(function () {
      schedulePromise = null;
      syncLoadProgress();
    });

    return schedulePromise;
  }

  function pastCountsLabel(day) {
    const counts = (day && day.counts) || {};
    if (day && day.status === 'お休み') {
      return 'コメント ' + (counts['コメント'] || counts.total || 0);
    }
    let label =
      '必要 ' + (counts['必要'] || 0) +
      ' / 不要 ' + (counts['不要'] || 0);
    if ((counts['コメント'] || 0) > 0) {
      label += ' / コメント ' + counts['コメント'];
    }
    return label;
  }

  function renderPast(items) {
    if (!els.pastList) return;
    const list = items || [];
    state.past = list;
    els.pastList.innerHTML = '';
    if (els.pastEmpty) els.pastEmpty.hidden = list.length > 0;
    const current = state.day && state.day.date;

    list.forEach(function (day) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'schedule-item' + (day.date === current ? ' is-current' : '');

      const dateEl = document.createElement('span');
      dateEl.className = 'schedule-item__date';
      dateEl.textContent = formatDateShort(day.date);

      const statusEl = document.createElement('span');
      const status = day.status || '未設定';
      statusEl.className = 'schedule-item__status schedule-item__status--' + status;
      statusEl.appendChild(iconEl(statusIconName(status)));
      statusEl.appendChild(document.createTextNode(status));

      const meta = document.createElement('span');
      meta.className = 'schedule-item__meta';
      meta.textContent = pastCountsLabel(day);

      btn.appendChild(dateEl);
      btn.appendChild(statusEl);
      btn.appendChild(meta);
      btn.addEventListener('click', function () {
        loadScheduleDate(day.date);
      });
      li.appendChild(btn);
      els.pastList.appendChild(li);
    });
  }

  async function loadPastWeek(options) {
    const opts = options || {};
    if (!els.pastList) return;
    if (pastPromise) return pastPromise;
    const dates = pastDatesBeforeToday();
    let loaded = 0;
    loadState.past = 'loading';
    loadProgress.past = 0;
    syncLoadProgress();

    function markPastItem() {
      loaded += 1;
      loadProgress.past = loaded;
      syncLoadProgress();
      if (opts.onItem) opts.onItem(loaded, dates.length);
    }

    pastPromise = (async function () {
      if (!isConfigured()) {
        const demo = dates.map(function (date) {
          markPastItem();
          return {
            date: date,
            status: '未設定',
            counts: { '必要': 0, '不要': 0, 'コメント': 0, total: 0 }
          };
        });
        renderPast(demo);
        loadState.past = 'ready';
        return;
      }

      try {
        const results = await Promise.all(dates.map(function (date) {
          return api('list', { date: date }).then(function (data) {
            if (!data || !data.ok || !data.day) {
              return {
                date: date,
                status: '未設定',
                counts: { '必要': 0, '不要': 0, 'コメント': 0, total: 0 }
              };
            }
            return {
              date: data.day.date,
              status: data.day.status || '未設定',
              counts: data.counts || { '必要': 0, '不要': 0, 'コメント': 0, total: 0 }
            };
          }).catch(function () {
            return {
              date: date,
              status: '未設定',
              counts: { '必要': 0, '不要': 0, 'コメント': 0, total: 0 }
            };
          }).then(function (item) {
            markPastItem();
            return item;
          });
        }));
        renderPast(results);
        loadState.past = 'ready';
      } catch (err) {
        loadState.past = 'error';
        if (els.pastEmpty) {
          els.pastList.innerHTML = '';
          els.pastEmpty.hidden = false;
        }
      }
    })().finally(function () {
      pastPromise = null;
      syncLoadProgress();
    });

    return pastPromise;
  }

  function scheduleWeekLoad() {
    if (scheduleTimer) window.clearTimeout(scheduleTimer);
    scheduleTimer = window.setTimeout(function () {
      loadWeekSchedule();
      loadPastWeek();
    }, 200);
  }

  function startBackgroundLoads() {
    loadWeekSchedule();
    loadPastWeek();
  }

  function applyPayload(data) {
    if (!data || !data.ok) {
      throw new Error((data && data.error) || 'unknown_error');
    }
    state.day = data.day || state.day;
    state.entries = data.entries || [];
    if (data.version) state.apiVersion = String(data.version);
    renderVersion();

    if (state.day && isPastDate(state.day.date)) {
      state.mine = null;
    } else if (data.editToken && data.id) {
      state.mine = {
        id: data.id,
        editToken: data.editToken,
        name: (data.mine && data.mine.name) || els.name.value.trim(),
        need: (data.mine && data.mine.need) || '必要',
        note: (data.mine && data.mine.note) || '',
        date: state.day.date
      };
      saveMine(state.day.date, state.mine);
    } else if (state.day) {
      state.mine = loadMine(state.day.date);
      syncMineFromList();
    }

    renderDay(state.day);
    renderCounts(data.counts);
    renderList(state.entries);
    renderOrganizerActions(state.entries);
    maybeShowStatusModal(state.day);
    if (state.schedule && state.schedule.length) {
      renderSchedule(state.schedule);
    }
    if (state.past && state.past.length) {
      renderPast(state.past);
    }
  }

  async function refresh(date) {
    const data = await api('list', { date: date || currentDate() });
    applyPayload(data);
  }

  function setRefreshing(busy) {
    if (!els.refreshBtn) return;
    els.refreshBtn.classList.toggle('is-busy', Boolean(busy));
    els.refreshBtn.disabled = Boolean(busy);
    els.refreshBtn.textContent = busy ? '更新中' : '更新';
  }

  async function softRefresh(options) {
    const opts = options || {};
    if (refreshPromise) return refreshPromise;

    if (!isConfigured()) {
      showDemo(currentDate());
      return true;
    }

    if (opts.blockUi) {
      dayBlockUi = true;
      loadState.day = 'loading';
      syncLoadProgress();
    }

    setRefreshing(true);
    refreshPromise = refresh(opts.date || currentDate())
      .then(function () {
        loadState.day = 'ready';
        if (opts.announce) {
          setActionMessage(els.formMessage, '最新の状態に更新しました');
        }
        if (orgUnlocked && els.orgPin.value.trim()) {
          loadHistory(true);
        }
        if (!bootActive) scheduleWeekLoad();
        return true;
      })
      .catch(function (err) {
        loadState.day = state.day ? 'ready' : 'error';
        setActionMessage(els.formMessage, humanError(err), true);
        return false;
      })
      .then(function (ok) {
        if (opts.blockUi) dayBlockUi = false;
        syncLoadProgress();
        setRefreshing(false);
        refreshPromise = null;
        return ok;
      });

    return refreshPromise;
  }

  function maybeResumeRefresh() {
    if (bootActive) return;
    if (document.visibilityState && document.visibilityState !== 'visible') return;
    const now = Date.now();
    if (now - lastResumeRefreshAt < 4000) return;
    lastResumeRefreshAt = now;
    softRefresh();
  }

  function setupPullToRefresh() {
    if (!els.pullIndicator || !els.shell) return;

    const THRESHOLD = 72;
    const ACTIVATE = 10;
    let startY = 0;
    let startX = 0;
    let tracking = false;
    let pulling = false;
    let armed = false;
    let currentPull = 0;

    function pageScrollTop() {
      return window.scrollY || document.documentElement.scrollTop || 0;
    }

    function resetPull() {
      tracking = false;
      pulling = false;
      armed = false;
      currentPull = 0;
      els.shell.classList.remove('is-pulling');
      els.shell.style.transform = '';
      els.pullIndicator.hidden = true;
      els.pullIndicator.classList.remove('is-visible', 'is-armed');
      els.pullIndicator.style.opacity = '';
      els.pullLabel.textContent = 'ひっぱって更新';
    }

    function setPull(distance) {
      pulling = true;
      currentPull = Math.min(distance, 120);
      const progress = Math.min(currentPull / THRESHOLD, 1);
      els.shell.classList.add('is-pulling');
      els.shell.style.transform = 'translateY(' + (currentPull * 0.35) + 'px)';
      els.pullIndicator.hidden = false;
      els.pullIndicator.classList.add('is-visible');
      armed = currentPull >= THRESHOLD;
      els.pullIndicator.classList.toggle('is-armed', armed);
      els.pullLabel.textContent = armed ? 'はなして更新' : 'ひっぱって更新';
      els.pullIndicator.style.opacity = String(0.35 + progress * 0.65);
    }

    // 入力中だけ除外。パネル・一覧・ラベル上からも引けるようにする。
    function shouldIgnoreStart(target) {
      if (!target || !target.closest) return false;
      if (target.closest('input, textarea, select')) return true;
      const nested = target.closest('.history-list');
      if (nested && nested.scrollTop > 0) return true;
      return false;
    }

    document.addEventListener('touchstart', function (event) {
      if (refreshPromise || event.touches.length !== 1) return;
      if (pageScrollTop() > 0) return;
      if (shouldIgnoreStart(event.target)) return;
      startX = event.touches[0].clientX;
      startY = event.touches[0].clientY;
      tracking = true;
      pulling = false;
      armed = false;
      currentPull = 0;
    }, { passive: true, capture: true });

    document.addEventListener('touchmove', function (event) {
      if (!tracking || refreshPromise) return;
      if (pageScrollTop() > 0) {
        resetPull();
        return;
      }
      const touch = event.touches[0];
      const deltaX = touch.clientX - startX;
      const deltaY = touch.clientY - startY;
      if (!pulling) {
        if (Math.abs(deltaY) < ACTIVATE) return;
        // 横スワイプ優先時は開始しない
        if (Math.abs(deltaX) > Math.abs(deltaY)) {
          resetPull();
          return;
        }
        if (deltaY < 0) {
          resetPull();
          return;
        }
      }
      if (deltaY <= 0) {
        resetPull();
        return;
      }
      if (event.cancelable) event.preventDefault();
      setPull(deltaY);
    }, { passive: false, capture: true });

    document.addEventListener('touchend', function () {
      if (!tracking && !pulling) return;
      const shouldRefresh = armed;
      resetPull();
      if (shouldRefresh) softRefresh({ announce: true });
    }, { passive: true, capture: true });

    document.addEventListener('touchcancel', function () {
      resetPull();
    }, { passive: true, capture: true });
  }

  async function updateNeed(id, need) {
    setActionMessage(els.orgMessage, '更新中…');
    try {
      const data = await api('update', {
        id: id,
        need: need,
        date: currentDate(),
        pin: els.orgPin.value.trim()
      });
      applyPayload(data);
      setActionMessage(els.orgMessage, '更新しました');
      loadHistory(true);
    } catch (err) {
      setActionMessage(els.orgMessage, humanError(err), true);
    }
  }

  async function removeEntry(id) {
    if (!window.confirm('この行を削除しますか？')) return;
    setActionMessage(els.orgMessage, '削除中…');
    try {
      const data = await api('remove', {
        id: id,
        date: currentDate(),
        pin: els.orgPin.value.trim()
      });
      applyPayload(data);
      setActionMessage(els.orgMessage, '削除しました');
      loadHistory(true);
    } catch (err) {
      setActionMessage(els.orgMessage, humanError(err), true);
    }
  }

  function humanError(err) {
    const msg = String(err && err.message ? err.message : err);
    if (msg.indexOf('API_URL') !== -1) return msg;
    if (msg.indexOf('invalid_pin') !== -1) return 'PIN が違います';
    if (msg.indexOf('new_pin_required') !== -1) return '新しい PIN を入力してください';
    if (msg.indexOf('bad_new_pin') !== -1) {
      return '新しい PIN は 4〜32 文字の英数字（と _ -）にしてください';
    }
    if (msg.indexOf('invalid_edit_token') !== -1) {
      return 'この端末の編集権限が見つかりません。もう一度送信するか、管理者に依頼してください';
    }
    if (msg.indexOf('name_required') !== -1) return '名前を入力してください';
    if (msg.indexOf('note_required') !== -1) return 'コメントを入力してください';
    if (msg.indexOf('day_closed') !== -1) return 'この日はお休みです';
    if (msg.indexOf('past_locked') !== -1) return '過去の日は変更や削除はできません';
    if (msg.indexOf('bad_deadline') !== -1) return '締め切り時刻の形式が正しくありません';
    if (msg.indexOf('Failed to fetch') !== -1) {
      return '通信に失敗しました。API_URL とデプロイ設定を確認してください';
    }
    return 'エラー: ' + msg;
  }

  els.form.addEventListener('submit', async function (event) {
    event.preventDefault();
    const past = state.day && isPastDate(state.day.date);
    const closed = state.day && state.day.status === 'お休み';
    const commentOnly = Boolean(past || closed);

    const name = els.name.value.trim();
    const note = els.note.value.trim();
    const needInput = els.form.querySelector('input[name="need"]:checked');
    const need = commentOnly ? 'コメント' : (needInput ? needInput.value : '必要');

    if (!name) {
      setActionMessage(els.formMessage, '名前を入力してください', true);
      return;
    }
    if (commentOnly && !note) {
      setActionMessage(els.formMessage, 'コメントを入力してください', true);
      return;
    }

    const editing = Boolean(state.mine) && !past;
    els.submit.disabled = true;
    setActionMessage(els.formMessage, editing ? '変更中…' : '送信中…');
    try {
      let data;
      if (editing) {
        data = await api('selfUpdate', {
          id: state.mine.id,
          editToken: state.mine.editToken,
          name: name,
          need: need,
          note: note,
          date: currentDate()
        });
      } else {
        data = await api('add', {
          name: name,
          need: need,
          note: note,
          date: currentDate()
        });
      }
      applyPayload(data);
      saveRememberedName(name);
      if (els.name) els.name.dataset.nameTouched = '';
      if (past) {
        els.form.reset();
        if (els.name) els.name.dataset.nameTouched = '';
        prefillNameInput(els.name);
        loadPastWeek();
      }
      setActionMessage(
        els.formMessage,
        editing
          ? (closed ? 'コメントを変更しました' : '変更しました')
          : (commentOnly ? 'コメントを登録しました' : '登録しました')
      );
    } catch (err) {
      setActionMessage(els.formMessage, humanError(err), true);
    } finally {
      els.submit.disabled = false;
    }
  });

  els.cancel.addEventListener('click', async function () {
    if (!state.mine) return;
    if (state.day && isPastDate(state.day.date)) {
      setActionMessage(els.formMessage, '過去の日は変更や削除はできません', true);
      return;
    }
    const closed = state.day && state.day.status === 'お休み';
    if (!window.confirm(closed ? '自分のコメントを取り消しますか？' : '自分の回答を取り消しますか？')) return;
    setActionMessage(els.formMessage, '取り消し中…');
    els.cancel.disabled = true;
    try {
      const date = currentDate();
      const data = await api('selfRemove', {
        id: state.mine.id,
        editToken: state.mine.editToken,
        date: date
      });
      clearMine(date);
      state.mine = null;
      applyPayload(data);
      els.form.reset();
      if (els.name) els.name.dataset.nameTouched = '';
      prefillNameInput(els.name);
      const needDefault = els.form.querySelector('input[name="need"][value="必要"]');
      if (needDefault) needDefault.checked = true;
      setActionMessage(els.formMessage, '取り消しました');
    } catch (err) {
      setActionMessage(els.formMessage, humanError(err), true);
    } finally {
      els.cancel.disabled = false;
    }
  });

  els.orgPin.addEventListener('input', function () {
    setActionMessage(els.orgMessage, '');
  });

  els.orgPin.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      unlockOrganizer();
    }
  });

  if (els.orgUnlock) {
    els.orgUnlock.addEventListener('click', function () {
      unlockOrganizer();
    });
  }

  if (els.orgLock) {
    els.orgLock.addEventListener('click', function () {
      lockOrganizer();
    });
  }

  els.orgDate.addEventListener('change', function () {
    const date = els.orgDate.value;
    if (!date) return;
    if (state.day && state.day.date !== date) hideNotice();
    setViewDate(date);
    if (!isConfigured()) {
      showDemo(date);
      return;
    }
    setMessage(els.orgMessage, '読み込み中…');
    refresh(date)
      .then(function () { setMessage(els.orgMessage, ''); })
      .catch(function (err) {
        setActionMessage(els.orgMessage, humanError(err), true);
      });
  });

  els.orgSetDay.addEventListener('click', async function () {
    const pin = els.orgPin.value.trim();
    if (!orgUnlocked || !pin) {
      setActionMessage(els.orgMessage, 'PIN を入力してください', true);
      return;
    }
    const date = els.orgDate.value || currentDate();
    const statusInput = document.querySelector('input[name="day-status"]:checked');
    if (!statusInput) {
      setActionMessage(els.orgMessage, '営業中かお休みを選んでください', true);
      return;
    }
    const status = statusInput.value;
    const deadline = normalizeDeadline(els.orgDeadline && els.orgDeadline.value);
    const countApplies = status === '営業中' && !isPastDate(date);
    const includeInput = document.querySelector('input[name="org-include"]:checked');
    const adminName = els.orgName ? els.orgName.value.trim() : '';
    if (countApplies && !includeInput) {
      setActionMessage(els.orgMessage, '管理者を頭数に含めるか選んでください', true);
      return;
    }
    if (countApplies && !adminName) {
      setActionMessage(els.orgMessage, '名前を入力してください', true);
      return;
    }
    setActionMessage(els.orgMessage, '反映中…');
    try {
      const data = await api('setDay', {
        date: date,
        status: status,
        deadline: deadline,
        pin: pin
      });
      applyPayload(data);
      let countNote = '';
      if (countApplies) {
        try {
          const countData = await syncAdminCount(date, adminName, includeInput.value);
          if (countData) applyPayload(countData);
          if (els.name && currentDate() === date) {
            els.name.value = adminName;
            els.name.dataset.nameTouched = '';
          }
          countNote = includeInput.value === '必要'
            ? '。一覧に必要として入れました'
            : '。一覧に不要として入れました';
        } catch (countErr) {
          setActionMessage(
            els.orgMessage,
            formatDateJa(date) + ' は反映しましたが、一覧への追加に失敗しました。' + humanError(countErr),
            true
          );
          loadHistory(true);
          scheduleWeekLoad();
          return;
        }
      }
      setActionMessage(
        els.orgMessage,
        formatDateJa(date) + ' を「' + status + '」（締切 ' + deadline + '）にしました' + countNote
      );
      loadHistory(true);
      scheduleWeekLoad();
    } catch (err) {
      setActionMessage(els.orgMessage, humanError(err), true);
    }
  });

  els.orgChangePin.addEventListener('click', async function () {
    const pin = els.orgPin.value.trim();
    const next = els.orgNewPin.value.trim();
    const confirm = els.orgNewPinConfirm.value.trim();
    if (!orgUnlocked || !pin) {
      setActionMessage(els.orgMessage, '先に管理画面を表示してください', true);
      return;
    }
    if (!next) {
      setActionMessage(els.orgMessage, '新しい PIN を入力してください', true);
      return;
    }
    if (next !== confirm) {
      setActionMessage(els.orgMessage, '新しい PIN の確認が一致しません', true);
      return;
    }
    if (next.length < 4 || next.length > 32 || !/^[0-9A-Za-z_-]+$/.test(next)) {
      setActionMessage(els.orgMessage, '新しい PIN は 4〜32 文字の英数字（と _ -）にしてください', true);
      return;
    }
    setActionMessage(els.orgMessage, 'PIN 変更中…');
    try {
      const data = await api('changePin', {
        pin: pin,
        newPin: next,
        date: currentDate()
      });
      applyPayload(data);
      els.orgPin.value = next;
      els.orgNewPin.value = '';
      els.orgNewPinConfirm.value = '';
      state.historyLoadedForPin = next;
      renderOrganizerActions(state.entries);
      setActionMessage(els.orgMessage, 'PIN を変更しました。新しい PIN で続行できます');
      loadHistory(true);
    } catch (err) {
      setActionMessage(els.orgMessage, humanError(err), true);
    }
  });

  function showDemo(date) {
    const d = date || currentDate();
    const saved = loadMine(d);
    loadState.day = 'ready';
    dayBlockUi = false;
    applyPayload({
      ok: true,
      version: appVersion,
      day: {
        title: 'お昼のドリップ',
        subtitle: '設定前のプレビュー表示です。config.js を埋めると本番データに切り替わります。',
        date: d,
        status: '未設定',
        deadline: DEFAULT_DEADLINE,
        updatedAt: ''
      },
      entries: [
        { id: '1', date: d, createdAt: d + 'T03:00:00.000Z', name: 'サンプル太郎', need: '必要', note: '少し多めに', late: false },
        { id: '2', date: d, createdAt: d + 'T04:10:00.000Z', name: 'サンプル花子', need: '不要', note: '', late: true }
      ].concat(saved ? [{
        id: saved.id,
        date: d,
        createdAt: d + 'T04:20:00.000Z',
        name: saved.name || 'あなた',
        need: saved.need || '必要',
        note: saved.note || '',
        late: true
      }] : []),
      counts: { '必要': 1, '不要': 1, total: 2 }
    });
    setMessage(els.formMessage, 'デモ表示中（API_URL 未設定）', true);
    syncLoadProgress();
    if (!bootActive) scheduleWeekLoad();
  }

  if (els.refreshBtn) {
    els.refreshBtn.addEventListener('click', function () {
      softRefresh({ announce: true });
    });
  }

  if (els.statusModal) {
    els.statusModal.addEventListener('click', function (event) {
      const target = event.target;
      if (target && target.getAttribute && target.getAttribute('data-status-dismiss') != null) {
        dismissStatusModal();
      }
    });
  }
  if (els.statusModalClose) {
    els.statusModalClose.addEventListener('click', function () {
      dismissStatusModal();
    });
  }
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && statusModalOpen) dismissStatusModal();
  });

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') maybeResumeRefresh();
  });

  window.addEventListener('pageshow', function (event) {
    if (event.persisted) maybeResumeRefresh();
  });

  window.addEventListener('focus', function () {
    maybeResumeRefresh();
  });

  setupPullToRefresh();

  async function bootLoad() {
    bootActive = true;
    dayBlockUi = true;
    loadState.day = 'loading';
    loadState.schedule = 'pending';
    loadState.past = 'pending';
    loadProgress.schedule = 0;
    loadProgress.past = 0;
    syncLoadProgress();
    try {
      if (!isConfigured()) {
        showDemo();
        return;
      }

      const ok = await softRefresh({ blockUi: true });
      if (!ok && !state.day) {
        els.date.textContent = '読み込みに失敗しました';
      }
    } finally {
      finishBootDayLoad();
      startBackgroundLoads();
    }
  }

  if (els.todayBtn) {
    els.todayBtn.addEventListener('click', function () {
      loadScheduleDate(todayJst()).then(function () {
        selectTab('form');
      });
    });
  }

  els.orgDate.value = currentDate();
  prefillNameInput(els.name);
  if (els.name) {
    els.name.addEventListener('input', function () {
      els.name.dataset.nameTouched = '1';
    });
  }
  if (els.orgName) {
    els.orgName.addEventListener('input', function () {
      els.orgName.dataset.nameTouched = '1';
    });
  }
  if (els.noticeBannerClose) {
    els.noticeBannerClose.addEventListener('click', hideNotice);
  }
  if (els.orgDate) els.orgDate.addEventListener('change', syncOrgCountFields);
  Array.prototype.forEach.call(document.querySelectorAll('input[name="day-status"]'), function (input) {
    input.addEventListener('change', syncOrgCountFields);
  });
  renderVersion();
  lastResumeRefreshAt = Date.now();
  setupTabs();
  syncBrandOffset();
  window.addEventListener('resize', syncBrandOffset);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(syncBrandOffset);
  }
  if (window.ResizeObserver) {
    const brand = document.querySelector('.brand');
    if (brand) new ResizeObserver(syncBrandOffset).observe(brand);
  }
  bootLoad();
})();
