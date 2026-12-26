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

  // Life Reset 的階級與最低等級
  const RANKS = [['S', 12], ['A', 10], ['B', 7], ['C', 5], ['D', 3], ['E', 1]];
  const MAP_MARKS = {
    full: ['★', '全勤'], perfect: ['✔', '達標'], miss: ['✖', '未達標'],
    shield: ['◇', '免戰'], today: ['▶', '今日'], rest: ['－', '休息'], future: ['', '未開始']
  };

  let data = null;
  let tab = 'today';
  let busy = false;
  let quiz = null;    // 問卷答案；null 代表沒有在填
  let editing = null; // 編輯中的習慣
  let editingTask = null; // 編輯中的 Life Reset 任務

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

    $('view-today').innerHTML = (data ? levelPanel() + resetPanel() + habitsPanel() : '') + notesPanel;
  }

  /** Life Reset 從第 N 級升級需要 N × 100 XP；一般計畫每級固定 100 XP */
  function levelInfo() {
    if (!data.reset) {
      return { level: Math.floor(data.xp / LEVEL_XP) + 1, inLevel: data.xp % LEVEL_XP, need: LEVEL_XP, rank: '' };
    }
    const level = Math.floor((1 + Math.sqrt(1 + 8 * data.xp / LEVEL_XP)) / 2);
    return {
      level, need: LEVEL_XP * level, inLevel: data.xp - LEVEL_XP * level * (level - 1) / 2,
      rank: RANKS.find(r => level >= r[1])[0]
    };
  }

  const shortDate = key => `${Number(key.slice(5, 7))}/${Number(key.slice(8))}`;

  function resetPanel() {
    const r = data.reset;
    if (!r || r.day > data.planDays) return '';
    const doneCount = r.tasks.filter(t => t.done).length;
    const rows = r.tasks.map(t => `
      <button class="row ${t.done ? 'done' : ''}" type="button" data-task="${t.id}" aria-pressed="${t.done}" ${r.active ? '' : 'disabled'}>
        <span class="tick" aria-hidden="true">✓</span>
        <span class="row-main">${t.icon} ${escapeHtml(t.name)}<small>${escapeHtml(t.target)}</small></span>
        <span class="row-side">+${t.xp} XP</span>
      </button>`).join('');
    const penalties = r.penalties.slice().reverse().map(p => `
      <div class="row"><span class="row-main">${shortDate(p.date)} 漏做任務<small>已扣 ${-p.amount} XP</small></span>
        <button class="text-button" type="button" data-makeup="${p.date}">補救</button>
        ${r.shieldsLeft ? `<button class="text-button" type="button" data-shield="${p.date}">免戰</button>` : ''}</div>`).join('');
    const shield = !r.active ? '' : r.shieldToday
      ? '<button class="ghost-button wide" type="button" data-shield-off>今天已免戰，點此取消</button>'
      : `<button class="ghost-button wide" type="button" data-shield="${data.today}" ${r.shieldsLeft ? '' : 'disabled'}>今天免戰（剩 ${r.shieldsLeft} 次）</button>`;
    return `<section class="panel"><div class="panel-head"><h2>${r.active ? '今日任務' : '任務預告'}｜Day ${Math.max(1, r.day)}（${shortDate(r.date)}）</h2><span>${doneCount} / ${r.tasks.length}</span></div>
      <p class="hint">${escapeHtml(r.stage)}階段・第 ${r.week} 週<br>${r.tasks.length ? `完成 ${r.threshold} 項即達標，全部完成再加 ${r.bonus} XP。` : '今天沒有排定的任務，好好休息。'}</p>
      ${rows}${shield}</section>
      ${penalties ? `<section class="panel"><div class="panel-head"><h2>待補救</h2></div>
        <p class="hint">多做 1 個番茄鐘或 30 下深蹲，再按「補救」，就能取消扣分。生病或受傷請用「免戰」。</p>${penalties}</section>` : ''}`;
  }

  function levelPanel() {
    const { level, inLevel, need, rank } = levelInfo();
    const plan = !data.planStart ? '尚未開始計畫'
      : data.planDay < 1 ? `還有 ${1 - data.planDay} 天開始`
      : data.planDay > data.planDays ? `🎉 已走完 ${data.planDays} 天`
      : `第 ${data.planDay} / ${data.planDays} 天`;
    return `<section class="panel level-panel">
      <div class="level-row"><strong>Lv.${level}${rank ? `<small>${rank} 級</small>` : ''}</strong><span>🔥 連續 ${data.streak} 天${data.reset ? `・最長 ${data.reset.longest} 天` : ''}</span></div>
      <div class="bar"><i style="width:${inLevel / need * 100}%"></i></div>
      <div class="level-row"><span>${Math.round(inLevel)} / ${need} XP</span><span>${plan}${data.hardMode ? '・困難模式' : ''}</span></div>
    </section>`;
  }

  function habitsPanel() {
    if (data.reset && data.reset.day <= data.planDays && !data.habits.length) return '';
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
    return `<section class="panel"><div class="panel-head"><h2>${data.reset && data.reset.active ? '額外習慣' : '今日習慣'}</h2><span>${due.filter(h => h.done).length} / ${due.length}</span></div>${rows || empty}</section>`;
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

  /** Life Reset 的開始表單，或 66 天地圖 */
  function resetPlanPanel() {
    if (data.reset === undefined) return ''; // 後端尚未更新
    const r = data.reset;
    if (!r) {
      return `<section class="panel"><div class="panel-head"><h2>Life Reset 任務系統</h2></div>
        <p class="hint">先在下方新增每天的任務，再選開始日期。會取代目前的 66 天計畫並開啟困難模式；XP 會保留，現有習慣改為額外習慣，不影響連續天數。</p>
        <form class="inline-form" id="resetForm"><input id="resetStart" type="date" min="${data.today}" value="${data.today}" aria-label="開始日期" required>
        <button class="primary-button" type="submit" ${data.resetTasks.length ? '' : 'disabled'}>開始</button></form></section>` + resetTasksPanel();
    }
    const cells = r.map.map((status, i) => {
      const [mark, label] = MAP_MARKS[status];
      return `<div class="map-${status}" role="img" aria-label="第 ${i + 1} 天 ${label}"><b>${i + 1}</b>${mark}</div>`;
    }).join('');
    return `<section class="panel"><div class="panel-head"><h2>66 天地圖</h2><span>${r.start} 開始</span></div>
      <div class="map">${cells}</div>
      <p class="hint">★ 全勤　✔ 達標　✖ 未達標　◇ 免戰　▶ 今日<br>免戰剩 ${r.shieldsLeft} 次</p></section>` + resetTasksPanel();
  }

  function resetTasksPanel() {
    const t = editingTask;
    const rows = data.resetTasks.map(x => `
      <div class="row"><span class="row-main">${escapeHtml(x.icon)} ${escapeHtml(x.name)}<small>${x.xp} XP</small></span>
        <button class="text-button" type="button" data-edit-task="${escapeAttr(x.id)}">編輯</button></div>`).join('');
    const editor = t ? `<form id="taskForm">
        <p class="question">${t.id ? '編輯任務' : '新增任務'}</p>
        <div class="inline-form task-fields"><input id="taskIcon" maxlength="8" value="${escapeAttr(t.icon)}" aria-label="圖示">
          <input id="taskName" maxlength="30" value="${escapeAttr(t.name)}" placeholder="名稱，例如：體能" aria-label="任務名稱" required>
          <input id="taskXp" type="number" inputmode="numeric" min="1" max="100" value="${t.xp}" aria-label="XP" required></div>
        <textarea id="taskTarget" rows="4" maxlength="600" placeholder="每日目標，例如：走路 20 分鐘" aria-label="每日目標" required>${escapeHtml(t.target)}</textarea>
        <p class="hint">每行一項。只在某幾天做，開頭寫「一三五：」。每週遞增用大括號，例如「一三五：走路 {10, 15, 20} 分鐘」代表第 1、2、3 週，之後沿用最後一個數字。</p>
        <div class="inline-form">
          <button class="primary-button" type="submit">儲存</button>
          <button class="ghost-button" type="button" data-cancel-task>取消</button>
          ${t.id ? '<button class="danger-button" type="button" data-delete-task>刪除</button>' : ''}
        </div></form>` : '<button class="text-button" type="button" data-new-task>＋ 新增任務</button>';
    return `<section class="panel"><div class="panel-head"><h2>每日任務設定</h2><span>${data.resetTasks.length} 項</span></div>
      <p class="hint">內容只存在你的試算表。新增或修改從今天起生效，不影響過去的紀錄。</p>${rows}${editor}</section>`;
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
    return resetPlanPanel() + `
      <section class="panel"><div class="panel-head"><h2>${data.reset ? '改用問卷計畫' : '66 天計畫'}</h2><span>${data.planStart ? `${data.planStart} 開始` : '尚未開始'}</span></div>
        <p class="hint">${data.reset ? '重新規劃會結束 Life Reset 任務系統；XP 會保留。' : '漏打卡會中斷連續天數，但計畫不會重頭開始。'}</p>
        <button class="${data.planStart ? 'ghost-button' : 'primary-button'} wide" type="button" data-start-quiz>${data.planStart ? '重新規劃' : '回答問題，建立計畫'}</button></section>
      <section class="panel"><div class="panel-head"><h2>我的習慣</h2><span>${data.habits.length} 個</span></div>${rows}${editor}</section>
      <section class="panel"><div class="panel-head"><h2>困難模式</h2>
        <button class="${data.hardMode ? 'primary-button' : 'ghost-button'}" type="button" data-hard aria-pressed="${data.hardMode}">${data.hardMode ? '已開啟' : '已關閉'}</button></div>
        <p class="hint">${data.reset ? '開啟後，漏做的任務隔天會扣掉該任務一半的 XP，最低扣到 0。' : '開啟後，每漏掉一個當天排定的習慣，隔天會扣 5 XP，最低扣到 0。'}</p></section>`;
  }

  function quizPanel() {
    if (quiz.result) {
      const picks = quiz.result.map((h, i) => `
        <button class="row ${h.on ? 'done' : ''}" type="button" data-pick="${i}" aria-pressed="${h.on}" style="text-decoration:none">
          <span class="tick" aria-hidden="true">✓</span>
          <span class="row-main" style="text-decoration:none;color:inherit">${h.icon} ${escapeHtml(h.name)}<small>${daysText(h.days)}</small></span></button>`).join('');
      return `<section class="panel"><div class="panel-head"><h2>你的計畫</h2><span>點選可取消</span></div>${picks}
        <p class="hint">${data.reset ? '開始後會結束 Life Reset 任務系統。' : ''}${data.habits.length ? '開始後會取代目前的習慣清單，並從第 1 天算起；XP 會保留。' : '開始後仍可隨時修改。'}</p>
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
    if (d.task) return send({ action: 'toggleReset', task: d.task, date: data.today, done: b.getAttribute('aria-pressed') !== 'true' });
    if ('newTask' in d) { editingTask = { id: '', icon: '✨', name: '', xp: 10, target: '' }; renderPlan(); return $('taskName').focus(); }
    if (d.editTask) { editingTask = { ...data.resetTasks.find(t => t.id === d.editTask) }; renderPlan(); return $('taskName').focus(); }
    if ('cancelTask' in d) { editingTask = null; return renderPlan(); }
    if ('deleteTask' in d) {
      if (!confirm(`確定要刪除「${editingTask.name}」嗎？`)) return;
      if (await send({ action: 'deleteResetTask', id: editingTask.id })) { editingTask = null; renderPlan(); }
      return;
    }
    if (d.shield) {
      if (!confirm(`確定要在 ${shortDate(d.shield)} 使用免戰嗎？剩餘 ${data.reset.shieldsLeft} 次。`)) return;
      return send({ action: 'setShield', date: d.shield, on: true });
    }
    if ('shieldOff' in d) return send({ action: 'setShield', date: data.today, on: false });
    if (d.makeup) {
      if (!confirm('已經多做 1 個番茄鐘或 30 下深蹲了嗎？')) return;
      return send({ action: 'makeupReset', date: d.makeup });
    }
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
    } else if (form.id === 'taskForm') {
      event.preventDefault();
      Object.assign(editingTask, {
        icon: $('taskIcon').value.trim(), name: $('taskName').value.trim(),
        xp: Number($('taskXp').value), target: $('taskTarget').value.trim()
      });
      if (await send({ action: 'saveResetTask', task: editingTask })) { editingTask = null; renderPlan(); }
    } else if (form.id === 'resetForm') {
      event.preventDefault();
      if (await send({ action: 'startReset', start: $('resetStart').value })) showTab('today');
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
