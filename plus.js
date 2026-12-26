// 今天／紀錄／計畫三個分頁。資料來自後端 Habits.gs；state、callApi 等由 index.html 提供。
const Plus = (() => {
  const $ = id => document.getElementById(id);
  const DAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'];
  const LEVEL_XP = 100;
  const GOALS = {
    health: '身體健康', fitness: '運動習慣', study: '學習成長',
    focus: '專注自律', sleep: '改善睡眠', mind: '穩定情緒'
  };
  const LEVELS = ['輕量', '標準', '挑戰'];
  // 每個目標的習慣；{n} 依強度取用 amounts
  const TEMPLATES = {
    health: [['💧', '喝水 {n} ml', [1200, 1500, 2000]], ['🥗', '每天吃蔬菜 {n} 份', [1, 2, 3]]],
    fitness: [['🏃', '運動 {n} 分鐘', [10, 20, 40], true], ['🚶', '走路 {n} 分鐘', [10, 20, 30]]],
    study: [['📖', '閱讀 {n} 頁', [5, 10, 20]], ['✏️', '學習 {n} 分鐘', [15, 30, 60]]],
    focus: [['🎯', '專注工作 {n} 分鐘', [25, 50, 90]], ['📵', '起床後 {n} 分鐘不滑手機', [10, 20, 30]]],
    sleep: [['🌙', '{bed} 前上床'], ['⏰', '{wake} 前起床']],
    mind: [['🧘', '冥想 {n} 分鐘', [3, 5, 10]], ['📝', '寫下 {n} 件感謝的事', [1, 3, 3]]]
  };
  const HEALTH = {
    water: { title: '💧 飲水', unit: 'ml', quick: [200, 300, 500] },
    exercise: { title: '🏃 運動', unit: '分鐘', label: '項目，例如慢跑' },
    meal: { title: '🍱 飲食', unit: 'kcal', label: '吃了什麼' }
  };

  let data = null;
  let tab = 'today';
  let busy = false;
  let quiz = null;    // 問卷答案；null 代表沒有在填
  let editing = null; // 編輯中的習慣

  function setData(next) { data = next || null; renderAll(); }

  async function send(payload) {
    if (busy) return false;
    busy = true;
    showStatus('儲存中…');
    try {
      const res = await callApi(payload);
      setData(res.plus);
      showStatus('');
      return true;
    } catch (error) {
      showStatus(error.message || String(error), true);
      return false;
    } finally { busy = false; }
  }

  function showTab(name) {
    tab = name;
    for (const id of ['today', 'notes', 'health', 'plan']) {
      $('view-' + id).classList.toggle('hidden', id !== name);
      document.querySelector(`[data-tab="${id}"]`).setAttribute('aria-selected', String(id === name));
    }
    window.scrollTo(0, 0);
  }

  function renderAll() {
    renderToday();
    if (!data) {
      const html = `<section class="panel"><h2>尚未啟用</h2><p class="hint">後端更新後，這裡就能使用。便條功能不受影響。</p></section>`;
      $('view-health').innerHTML = html;
      $('view-plan').innerHTML = html;
      return;
    }
    renderHealth();
    renderPlan();
  }

  /* ---------- 今天 ---------- */
  function renderToday() {
    const today = data ? data.today : dateKey(new Date());
    // 今天的便條，加上逾期未完成的
    const notes = state.notes.filter(n => {
      const target = n.DueAt || n.StartAt;
      if (!target) return false;
      const key = dateKey(target);
      return key === today || (key < today && !n.Completed);
    });
    const noteRows = notes.map(n => `
      <button class="row ${n.Completed ? 'done' : ''}" type="button" data-note="${escapeAttr(n.ID)}" aria-pressed="${Boolean(n.Completed)}">
        <span class="tick" aria-hidden="true">✓</span>
        <span class="row-main">${escapeHtml(n.Title || '未命名待辦')}<small>${escapeHtml(formatTimeRange(n.StartAt, n.DueAt))}</small></span>
        <span class="row-side">${n.CalculatedScore} 分</span>
      </button>`).join('');
    const notesPanel = `<section class="panel"><div class="panel-head"><h2>今日便條</h2><span>${notes.filter(n => !n.Completed).length} 件未完成</span></div>
      ${noteRows || '<p class="hint">今天沒有到期的便條。</p>'}</section>`;

    $('view-today').innerHTML = (data ? levelPanel() + habitsPanel() : '') + notesPanel;
  }

  function levelPanel() {
    const level = Math.floor(data.xp / LEVEL_XP) + 1;
    const inLevel = data.xp % LEVEL_XP;
    const plan = !data.planStart ? '尚未開始計畫'
      : data.planDay > data.planDays ? `🎉 已走完 ${data.planDays} 天`
      : `第 ${data.planDay} / ${data.planDays} 天`;
    return `<section class="panel level-panel">
      <div class="level-row"><strong>Lv.${level}</strong><span>🔥 連續 ${data.streak} 天</span></div>
      <div class="bar"><i style="width:${inLevel / LEVEL_XP * 100}%"></i></div>
      <div class="level-row"><span>${inLevel} / ${LEVEL_XP} XP</span><span>${plan}${data.hardMode ? '・困難模式' : ''}</span></div>
    </section>`;
  }

  function habitsPanel() {
    const due = data.habits.filter(h => h.scheduled);
    const rows = due.map(h => `
      <button class="row ${h.done ? 'done' : ''}" type="button" data-habit="${escapeAttr(h.id)}" aria-pressed="${h.done}">
        <span class="tick" aria-hidden="true">✓</span>
        <span class="row-main">${escapeHtml(h.icon)} ${escapeHtml(h.name)}</span>
        <span class="row-side">+10 XP</span>
      </button>`).join('');
    const empty = data.habits.length
      ? '<p class="hint">今天沒有排定的習慣，好好休息。</p>'
      : `<p class="hint">回答幾個問題，建立你的 66 天計畫。</p><button class="primary-button wide" type="button" data-go-plan>建立計畫</button>`;
    return `<section class="panel"><div class="panel-head"><h2>今日習慣</h2><span>${due.filter(h => h.done).length} / ${due.length}</span></div>${rows || empty}</section>`;
  }

  /* ---------- 紀錄 ---------- */
  function renderHealth() {
    // 重繪時保留尚未送出的輸入
    const drafts = {};
    document.querySelectorAll('#view-health input').forEach(i => { drafts[i.id] = i.value; });
    $('view-health').innerHTML = Object.entries(HEALTH).map(([type, cfg]) => {
      const logs = data.health.filter(r => r.type === type);
      const totals = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(Date.parse(data.today) - i * 86400000);
        const key = d.toISOString().slice(0, 10);
        totals.push([DAY_NAMES[d.getUTCDay()], logs.filter(r => r.date === key).reduce((sum, r) => sum + r.amount, 0)]);
      }
      const max = Math.max(1, ...totals.map(t => t[1]));
      const rows = logs.filter(r => r.date === data.today).map(r => `
        <div class="row"><span class="row-main">${escapeHtml(r.label || cfg.title.slice(3))}</span>
          <span class="row-side">${r.amount ? `${r.amount} ${cfg.unit}` : '未填熱量'}</span>
          <button class="text-button danger" type="button" data-del-health="${escapeAttr(r.id)}">刪除</button></div>`).join('');
      const quick = cfg.quick ? `<div class="chip-row">${cfg.quick.map(n => `<button type="button" data-quick="${n}">+${n} ml</button>`).join('')}</div>` : '';
      return `<section class="panel">
        <div class="panel-head"><h2>${cfg.title}</h2><span>今天 ${totals[6][1]} ${cfg.unit}</span></div>
        ${quick}
        <form class="inline-form" data-health-form="${type}">
          ${cfg.label ? `<input id="h-${type}-label" maxlength="50" placeholder="${cfg.label}" aria-label="${cfg.label}">` : ''}
          <input id="h-${type}-amount" type="number" inputmode="numeric" min="0" placeholder="${cfg.unit}" aria-label="${cfg.unit}">
          <button class="primary-button" type="submit">記錄</button>
        </form>
        <div class="week" role="img" aria-label="最近七天：${totals.map(t => `${t[0]} ${t[1]}`).join('，')} ${cfg.unit}">
          ${totals.map(t => `<div><i style="height:${Math.round(t[1] / max * 50)}px"></i>${t[0]}</div>`).join('')}
        </div>${rows}</section>`;
    }).join('');
    for (const id in drafts) if ($(id)) $(id).value = drafts[id];
  }

  /* ---------- 計畫 ---------- */
  function chips(name, options, selected) {
    return `<div class="chip-row">${options.map(([value, label]) =>
      `<button type="button" data-chip="${name}" data-value="${value}" aria-pressed="${selected.includes(String(value))}">${label}</button>`).join('')}</div>`;
  }
  const dayOptions = DAY_NAMES.map((n, i) => [i, n]);
  const daysText = days => days.length === 7 ? '每天' : '每週' + [...days].map(d => DAY_NAMES[d]).join('、');

  function renderPlan() {
    $('view-plan').innerHTML = quiz ? quizPanel() : planPanels();
  }

  function planPanels() {
    const rows = data.habits.map(h => `
      <div class="row"><span class="row-main">${escapeHtml(h.icon)} ${escapeHtml(h.name)}<small>${daysText(h.days)}</small></span>
        <button class="text-button" type="button" data-edit-habit="${escapeAttr(h.id)}">編輯</button></div>`).join('');
    const editor = editing ? `<form id="habitForm">
        <p class="question">${editing.id ? '編輯習慣' : '新增習慣'}</p>
        <div class="inline-form"><input id="habitName" maxlength="60" value="${escapeAttr(editing.name)}" placeholder="例如：閱讀 10 頁" aria-label="習慣名稱"></div>
        ${chips('days', dayOptions, [...editing.days])}
        <div class="inline-form">
          <button class="primary-button" type="submit">儲存</button>
          <button class="ghost-button" type="button" data-cancel-edit>取消</button>
          ${editing.id ? '<button class="danger-button" type="button" data-delete-habit>刪除</button>' : ''}
        </div></form>` : '<button class="text-button" type="button" data-new-habit>＋ 新增習慣</button>';
    return `
      <section class="panel"><div class="panel-head"><h2>66 天計畫</h2><span>${data.planStart ? `${data.planStart} 開始` : '尚未開始'}</span></div>
        <p class="hint">漏打卡會中斷連續天數，但計畫不會重頭開始。</p>
        <button class="${data.planStart ? 'ghost-button' : 'primary-button'} wide" type="button" data-start-quiz>${data.planStart ? '重新規劃' : '回答問題，建立計畫'}</button></section>
      <section class="panel"><div class="panel-head"><h2>我的習慣</h2><span>${data.habits.length} 個</span></div>${rows}${editor}</section>
      <section class="panel"><div class="panel-head"><h2>困難模式</h2>
        <button class="${data.hardMode ? 'primary-button' : 'ghost-button'}" type="button" data-hard aria-pressed="${data.hardMode}">${data.hardMode ? '已開啟' : '已關閉'}</button></div>
        <p class="hint">開啟後，每漏掉一個當天排定的習慣，隔天會扣 5 XP，最低扣到 0。</p></section>`;
  }

  function quizPanel() {
    if (quiz.result) {
      const picks = quiz.result.map((h, i) => `
        <button class="row ${h.on ? 'done' : ''}" type="button" data-pick="${i}" aria-pressed="${h.on}" style="text-decoration:none">
          <span class="tick" aria-hidden="true">✓</span>
          <span class="row-main" style="text-decoration:none;color:inherit">${h.icon} ${escapeHtml(h.name)}<small>${daysText(h.days)}</small></span></button>`).join('');
      return `<section class="panel"><div class="panel-head"><h2>你的計畫</h2><span>點選可取消</span></div>${picks}
        <p class="hint">${data.habits.length ? '開始後會取代目前的習慣清單，並從第 1 天算起；XP 會保留。' : '開始後仍可隨時修改。'}</p>
        <div class="inline-form"><button class="ghost-button" type="button" data-quiz-back>上一步</button>
        <button class="primary-button wide" type="button" data-quiz-start>開始 66 天</button></div></section>`;
    }
    return `<section class="panel"><div class="panel-head"><h2>建立計畫</h2><button class="text-button" type="button" data-quiz-cancel>取消</button></div>
      <p class="question">想改善什麼？（可複選，建議 1–3 項）</p>${chips('goals', Object.entries(GOALS), quiz.goals)}
      <p class="question">強度</p>${chips('level', LEVELS.map((l, i) => [i, l]), [quiz.level])}
      <p class="question">哪幾天可以運動？</p>${chips('exercise', dayOptions, [...quiz.exercise])}
      <p class="question">希望幾點起床、幾點上床？</p>
      <div class="inline-form"><input id="quizWake" type="time" value="${quiz.wake}" aria-label="起床時間"><input id="quizBed" type="time" value="${quiz.bed}" aria-label="上床時間"></div>
      <div class="inline-form"><button class="primary-button wide" type="button" data-quiz-next ${quiz.goals.length ? '' : 'disabled'}>產生計畫</button></div></section>`;
  }

  function buildPlan(q) {
    return q.goals.flatMap(goal => TEMPLATES[goal].map(([icon, name, amounts, exerciseDays]) => ({
      icon, on: true,
      name: name.replace('{n}', amounts ? amounts[q.level] : '').replace('{bed}', q.bed).replace('{wake}', q.wake),
      days: exerciseDays && q.exercise ? q.exercise : '0123456'
    })));
  }

  const toggleChar = (text, c) => text.includes(c) ? text.replace(c, '') : [...text, c].sort().join('');

  function onChip(name, value) {
    if (name === 'days') {
      editing.name = $('habitName').value;
      editing.days = toggleChar(editing.days, value);
    } else {
      keepTimes();
      if (name === 'level') quiz.level = value;
      if (name === 'exercise') quiz.exercise = toggleChar(quiz.exercise, value);
      if (name === 'goals') quiz.goals = quiz.goals.includes(value) ? quiz.goals.filter(g => g !== value) : [...quiz.goals, value];
    }
    renderPlan();
  }
  function keepTimes() {
    quiz.wake = $('quizWake').value || quiz.wake;
    quiz.bed = $('quizBed').value || quiz.bed;
  }

  /* ---------- 事件 ---------- */
  async function onClick(event) {
    const b = event.target.closest('button');
    if (!b || b.type === 'submit') return;
    const d = b.dataset;
    if (d.tab) return showTab(d.tab);
    if (d.note) {
      if (busy) return;
      busy = true;
      try { await toggleComplete(d.note); } finally { busy = false; }
      return;
    }
    if (d.habit) return send({ action: 'toggleHabit', id: d.habit, date: data.today, done: b.getAttribute('aria-pressed') !== 'true' });
    if (d.quick) return send({ action: 'addHealth', type: 'water', amount: Number(d.quick) });
    if (d.delHealth) return send({ action: 'deleteHealth', id: d.delHealth });
    if (d.chip) return onChip(d.chip, d.value);
    if ('goPlan' in d || 'startQuiz' in d) {
      quiz = { goals: [], level: '1', exercise: '135', wake: '07:00', bed: '23:00', result: null };
      renderPlan();
      return showTab('plan');
    }
    if ('quizCancel' in d) { quiz = null; return renderPlan(); }
    if ('quizNext' in d) { keepTimes(); quiz.result = buildPlan(quiz); return renderPlan(); }
    if ('quizBack' in d) { quiz.result = null; return renderPlan(); }
    if (d.pick) { const h = quiz.result[d.pick]; h.on = !h.on; return renderPlan(); }
    if ('quizStart' in d) {
      const habits = quiz.result.filter(h => h.on).map(({ icon, name, days }) => ({ icon, name, days }));
      if (!habits.length) return showStatus('請至少選擇一個習慣', true);
      if (await send({ action: 'startPlan', goals: quiz.goals, habits })) { quiz = null; renderPlan(); showTab('today'); }
      return;
    }
    if ('newHabit' in d) { editing = { id: '', name: '', icon: '✨', days: '0123456' }; renderPlan(); return $('habitName').focus(); }
    if (d.editHabit) { editing = { ...data.habits.find(h => h.id === d.editHabit) }; renderPlan(); return $('habitName').focus(); }
    if ('cancelEdit' in d) { editing = null; return renderPlan(); }
    if ('deleteHabit' in d) {
      if (!confirm(`確定要刪除「${editing.name}」嗎？`)) return;
      if (await send({ action: 'deleteHabit', id: editing.id })) { editing = null; renderPlan(); }
      return;
    }
    if ('hard' in d) return send({ action: 'setHardMode', on: !data.hardMode });
  }

  async function onSubmit(event) {
    const form = event.target;
    if (form.id === 'habitForm') {
      event.preventDefault();
      editing.name = $('habitName').value.trim();
      if (!editing.name || !editing.days) return showStatus('請填寫習慣名稱並至少選擇一天', true);
      const { id, name, icon, days } = editing;
      if (await send({ action: 'saveHabit', habit: { id, name, icon, days } })) { editing = null; renderPlan(); }
    } else if (form.dataset.healthForm) {
      event.preventDefault();
      const type = form.dataset.healthForm;
      const label = $(`h-${type}-label`);
      const amount = $(`h-${type}-amount`);
      if (await send({ action: 'addHealth', type, amount: Number(amount.value), label: label ? label.value : '' })) {
        $(`h-${type}-amount`).value = '';
        if (label) $(`h-${type}-label`).value = '';
      }
    }
  }

  for (const id of ['view-today', 'view-health', 'view-plan', 'tabBar']) $(id).addEventListener('click', onClick);
  document.addEventListener('submit', onSubmit);

  return { setData, renderToday };
})();
