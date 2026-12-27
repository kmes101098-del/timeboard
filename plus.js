// 今天／紀錄／計畫三個分頁。資料來自後端 Habits.gs；state、callApi 等由 index.html 提供。
const Plus = (() => {
  const $ = id => document.getElementById(id);
  const DAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'];
  const LEVEL_XP = 100;       // 第 1 級升級所需
  const LEVEL_GROWTH = 1.325; // 每級的倍率；升到 S 級（Lv.12）共約 6,500 XP
  const GOALS = {
    health: '身體健康', fitness: '運動習慣', study: '學習成長',
    focus: '專注自律', sleep: '改善睡眠', mind: '穩定情緒'
  };
  // 任務難度與獎勵，由低到高。試算表只存 XP，難度由 XP 對應回來
  const DIFFICULTIES = [
    { name: '簡單', xp: 10, css: 'easy' }, { name: '普通', xp: 15, css: 'normal' },
    { name: '困難', xp: 30, css: 'hard' }, { name: '史詩', xp: 50, css: 'epic' }
  ];
  /** 以前自訂的分數（例如 20）歸到不超過它的最高難度，獎勵維持原分數 */
  const difficultyOf = xp => DIFFICULTIES.findLast(d => xp >= d.xp) || DIFFICULTIES[0];
  const difficultyBadge = xp => `<i class="difficulty ${difficultyOf(xp).css}">${difficultyOf(xp).name}</i>`;

  // 任務會提升的能力；空白代表由後端依文字自動判斷
  const STAT_NAMES = { vo: '心肺', push: '肌力', lang: '語言', pro: '專業', focus: '專注', read: '閱讀', none: '無' };

  // 不用 AI 時的起點，格式與每日任務設定相同
  const TEMPLATES = {
    health: [['💧', '喝水', 10, '喝水 {1200, 1400, 1600, 1800, 2000} ml'], ['🥗', '蔬菜', 10, '吃蔬菜 {1, 1, 2, 2, 3} 份']],
    fitness: [['🏃', '運動', 30, '一三五：運動 {10, 15, 20, 25, 30} 分鐘\n日：伸展 10 分鐘']],
    study: [['📖', '閱讀', 15, '閱讀 {5, 8, 10, 12, 15} 頁'], ['✏️', '學習', 30, '一二三四五：學習 {15, 20, 25, 30, 40} 分鐘']],
    focus: [['🎯', '專注', 30, '一二三四五：不分心專注 {25, 25, 50, 50, 75} 分鐘']],
    sleep: [['🌙', '早睡', 15, '{23:45, 23:30, 23:15, 23:00} 前上床']],
    mind: [['🧘', '冥想', 15, '冥想 {3, 5, 8, 10} 分鐘']]
  };
  const AI_SITES = { ChatGPT: 'https://chatgpt.com/', Claude: 'https://claude.ai/new', Gemini: 'https://gemini.google.com/app' };
  /** 給 AI 的模板與 parsePlan 使用同一套欄位；修改時兩邊要一起改 */
  const PLAN_TEMPLATE = `【計畫開始】
計畫名稱：（20 字以內）
計畫目標：（一句話，50 字以內）
階段1：（第 1–3 週的階段名稱，6 字以內）
階段2：（第 4–6 週）
階段3：（第 7–9 週）
階段4：（第 10 週）
第1週：（這週要達成的里程碑，30 字以內）
第2週：（里程碑）
第3週：（里程碑）
第4週：（里程碑）
第5週：（里程碑）
第6週：（里程碑）
第7週：（里程碑）
第8週：（里程碑）
第9週：（里程碑）
第10週：（里程碑）

任務：（名稱，12 字以內）
圖示：（一個表情符號）
難度：（簡單、普通、困難、史詩 選一個）
屬性：（心肺、肌力、語言、專業、專注、閱讀、無 選一個）
星期：（每天，或要做的日子，例如 一三五）
內容：（當天要做的事，會逐週變動的數字寫成 {n}）
每週：（第 1 到 10 週的 {n}，共 10 個數字，用逗號分隔；沒有 {n} 就寫 無）
【計畫結束】`;

  const PLAN_RULES = `格式規定：
- 每個欄位各占一行，欄位名稱、順序都不要更改，也不要新增欄位。括號內是說明，請換成實際內容。
- 每個任務都要有「任務、圖示、難度、屬性、星期、內容、每週」七行；多個任務就重複這七行，任務之間空一行。
- 「屬性」是這個任務主要提升的能力：跑步、快走等是心肺，肌肉訓練是肌力，外語是語言，證照、課程、寫程式是專業；喝水、早睡、伸展等填無。
- 「內容」要寫出單位（分鐘、公里、下、秒、頁、題或番茄鐘），才能換算成長。
- 同一件事在不同日子的做法不同時，請拆成兩個任務。
- 「每週」只能填數字或時間（例如 23:30），單位寫在「內容」裡。

任務範例：
任務：跑走訓練
圖示：🏃
難度：困難
屬性：心肺
星期：一三五
內容：跑走交替 {n} 分鐘
每週：10,12,14,16,18,20,22,24,26,28

任務：伸展
圖示：🧘
難度：簡單
屬性：無
星期：每天
內容：伸展 5 分鐘
每週：無`;

  const PLAN_PROMPT = `你是習慣養成教練，請用台灣繁體中文幫我規劃 66 天（10 週）的每日任務。

請先問我想達成什麼目標，以及最多 4 個會影響規劃的問題（例如目前程度、每天可用時間、身體限制）。等我回答後，再依照下面的模板給我完整計畫。

規劃原則：
- 3 到 8 個任務，具體、能明確判斷有沒有完成，每天的總時間不超過我可用的時間。
- 第 1 週要很容易做到，之後逐週小幅增加；運動要安排休息或輕鬆的日子。
- 依我目前的程度判斷難度，越難獎勵越高，請不要全部都給高難度：
  簡單（10 XP）：10 分鐘內、幾乎不費力。
  普通（15 XP）：10 到 25 分鐘，需要一點專注或體力。
  困難（30 XP）：超過 25 分鐘，或很費力、很需要意志力。
  史詩（50 XP）：整個計畫最艱難的關鍵任務，最多 1 個，而且每週最多排 2 天。
- 有傷病時避開相關動作，不要建議極端節食或取代醫療。

最後的計畫請放在同一個程式碼區塊，完全照這個模板：

${PLAN_TEMPLATE}

${PLAN_RULES}`;

  const fixPrompt = errors => `你給的計畫有些地方不符合格式，TimeBoard 無法讀取：
${errors.map((e, i) => `${i + 1}. ${e}`).join('\n')}

請修正這些問題，其他內容維持不變，並重新輸出從【計畫開始】到【計畫結束】的完整計畫，放在同一個程式碼區塊。模板如下：

${PLAN_TEMPLATE}

${PLAN_RULES}`;

  const HEALTH = {
    water: { title: '💧 飲水', unit: 'ml', quick: [200, 300, 500] },
    exercise: { title: '🏃 運動', unit: '分鐘', label: '項目，例如慢跑' },
    meal: { title: '🍱 飲食', unit: 'kcal', label: '吃了什麼' }
  };

  // 階級與最低等級
  const RANKS = [['S', 12], ['A', 10], ['B', 7], ['C', 5], ['D', 3], ['E', 1]];
  const MAP_MARKS = {
    full: ['★', '全勤'], perfect: ['✔', '達標'], miss: ['✖', '未達標'],
    shield: ['◇', '免戰'], today: ['▶', '今日'], rest: ['－', '休息'], future: ['', '未開始']
  };

  let data = null;
  let tab = 'today';
  let busy = false;
  let planner = null; // 規劃中的內容；null 代表沒有在規劃
  let editing = null; // 編輯中的習慣
  let statForm = null; // 填寫中的能力狀態
  let notesOpen = false; // 角色說明是否展開，重繪時保留
  let gainTimer = 0;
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
    keepStatForm();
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

    notesOpen = Boolean(document.querySelector('.character-notes')?.open);
    $('view-today').innerHTML = (data ? levelPanel() + todayMain() : '') + notesPanel;
  }

  /** 每升一級，需要的 XP 是上一級的 LEVEL_GROWTH 倍（取整到 10） */
  const levelNeed = level => Math.round(LEVEL_XP * LEVEL_GROWTH ** (level - 1) / 10) * 10;
  function levelInfo(xp = data.xp) {
    let level = 1;
    let inLevel = Math.max(0, xp);
    while (inLevel >= levelNeed(level)) inLevel -= levelNeed(level++);
    return { level, inLevel, need: levelNeed(level), rank: RANKS.find(r => level >= r[1])[0] };
  }

  const shortDate = key => `${Number(key.slice(5, 7))}/${Number(key.slice(8))}`;

  /** 每日任務與能力狀態左右並排（3:1）；能力狀態還沒設定或正在填寫時，需要完整寬度 */
  function todayMain() {
    const tasks = resetPanel() + penaltyPanel() + habitsPanel();
    if (!data.stats?.ready || statForm) return statsPanel() + tasks;
    return `<div class="today-main"><div>${tasks}</div>${statsPanel()}</div>`;
  }

  function resetPanel() {
    const r = data.reset;
    if (!r || r.day > data.planDays) return '';
    const doneCount = r.tasks.filter(t => t.done).length;
    const rows = r.tasks.map(t => `
      <button class="row ${t.done ? 'done' : ''}" type="button" data-task="${t.id}" aria-pressed="${t.done}" ${r.active ? '' : 'disabled'}>
        <span class="tick" aria-hidden="true">✓</span>
        <span class="row-main">${t.icon} ${escapeHtml(t.name)}${difficultyBadge(t.xp)}<small>${escapeHtml(t.target)}${t.stats?.length ? `<br>提升：${t.stats.map(x => STAT_NAMES[x]).join('、')}` : ''}</small></span>
        <span class="row-side">+${t.xp} XP</span>
      </button>`).join('');
    const shield = !r.active ? '' : r.shieldToday
      ? '<button class="ghost-button wide" type="button" data-shield-off>今天已免戰，點此取消</button>'
      : `<button class="ghost-button wide" type="button" data-shield="${data.today}" ${r.shieldsLeft ? '' : 'disabled'}>今天免戰（剩 ${r.shieldsLeft} 次）</button>`;
    return `<section class="panel"><div class="panel-head"><h2>${r.active ? '今日任務' : '任務預告'}｜Day ${Math.max(1, r.day)}（${shortDate(r.date)}）</h2><span>${doneCount} / ${r.tasks.length}</span></div>
      ${r.plan ? `<p class="milestone"><b>${escapeHtml(r.plan.name)}</b>本週里程碑：${escapeHtml(r.plan.milestones[r.week - 1])}</p>` : ''}
      <p class="hint">${escapeHtml(r.stage)}階段・第 ${r.week} 週<br>${r.tasks.length ? `完成 ${r.threshold} 項即達標，全部完成再加 ${r.bonus} XP。` : '今天沒有排定的任務，好好休息。'}</p>
      ${rows}${shield}</section>`;
  }

  function penaltyPanel() {
    const r = data.reset;
    if (!r || r.day > data.planDays || !r.penalties.length) return '';
    const rows = r.penalties.slice().reverse().map(p => `
      <div class="row"><span class="row-main">${shortDate(p.date)} 漏做任務<small>已扣 ${-p.amount} XP</small></span>
        <button class="text-button" type="button" data-makeup="${p.date}">補救</button>
        ${r.shieldsLeft ? `<button class="text-button" type="button" data-shield="${p.date}">免戰</button>` : ''}</div>`).join('');
    return `<section class="panel"><div class="panel-head"><h2>待補救</h2></div>
      <p class="hint">多做 1 個番茄鐘或 30 下深蹲，再按「補救」，就能取消扣分。生病或受傷請用「免戰」。</p>${rows}</section>`;
  }

  /* ---------- 角色：動物與裝備看階級，體格與配件看能力 ---------- */
  const OUTFITS = {
    E: { animal: 'chick', title: '小雞見習生', fur: '#fde047', cloth: '#94a3b8', trim: '#cbd5e1', pants: '#64748b', gear: 0 },
    D: { animal: 'rabbit', title: '兔子冒險者', fur: '#f5f5f4', cloth: '#16a34a', trim: '#86efac', pants: '#57534e', gear: 1 },
    C: { animal: 'fox', title: '狐狸戰士', fur: '#fb923c', cloth: '#7c2d12', trim: '#fcd34d', pants: '#44403c', gear: 2 },
    B: { animal: 'wolf', title: '灰狼騎士', fur: '#94a3b8', cloth: '#3b82f6', trim: '#dbeafe', pants: '#334155', gear: 3 },
    A: { animal: 'lion', title: '獅子聖騎士', fur: '#fbbf24', cloth: '#f1f5f9', trim: '#f59e0b', pants: '#475569', gear: 4, cape: '#dc2626' },
    S: { animal: 'dragon', title: '神龍英雄', fur: '#34d399', cloth: '#fbbf24', trim: '#fff7ed', pants: '#78350f', gear: 5, cape: '#7c3aed' }
  };

  /** 每種動物的尾巴（身體後面）、耳朵（頭後面）與臉部花紋（五官下面） */
  const ANIMALS = {
    chick: {
      ears: '<path d="M60 25q-9-6-6-14 5 3 6 8 2-7 9-8 1 9-9 14z" fill="#facc15"/>'
    },
    rabbit: {
      tail: '<circle cx="79" cy="118" r="7" fill="#e7e5e4"/>',
      ears: '<g fill="#f5f5f4"><ellipse cx="47" cy="17" rx="7.500" ry="17"/><ellipse cx="73" cy="17" rx="7.500" ry="17"/></g><g fill="#fda4af"><ellipse cx="47" cy="18" rx="3.500" ry="12"/><ellipse cx="73" cy="18" rx="3.500" ry="12"/></g>',
      face: '<ellipse cx="60" cy="58" rx="10" ry="7" fill="#fff"/>', nose: '#fb7185'
    },
    fox: {
      tail: '<path d="M70 114Q92 122 98 98 108 116 94 126 82 134 68 120z" fill="#fb923c"/><path d="M98 98Q108 114 97 123 91 112 98 98z" fill="#fff"/>',
      ears: '<path d="M37 38L36 8 58 26zM83 38L84 8 62 26z" fill="#fb923c"/><path d="M41 30L40 16 51 26zM79 30L80 16 69 26z" fill="#431407"/>',
      face: '<path d="M37 53Q50 50 60 57 70 50 83 53 78 70 60 70T37 53z" fill="#fff"/>', nose: '#292524'
    },
    wolf: {
      tail: '<path d="M70 114Q90 120 96 100 106 116 93 125 82 132 68 120z" fill="#64748b"/>',
      ears: '<path d="M37 38L37 7 58 25zM83 38L83 7 62 25z" fill="#64748b"/><path d="M41 30L41 16 51 25zM79 30L79 16 69 25z" fill="#e2e8f0"/>',
      face: '<path d="M60 40L70 50Q84 50 82 56 76 70 60 70T38 56Q36 50 50 50z" fill="#f1f5f9"/>', nose: '#0f172a'
    },
    lion: {
      tail: '<path d="M72 114Q92 118 94 104" fill="none" stroke="#fbbf24" stroke-width="4"/><circle cx="94" cy="102" r="5.500" fill="#92400e"/>',
      ears: `<g fill="#92400e"><circle cx="60" cy="47" r="28"/>${Array.from({ length: 12 }, (_, i) =>
        `<circle cx="${(60 + 26 * Math.cos(i * Math.PI / 6)).toFixed(1)}" cy="${(47 + 26 * Math.sin(i * Math.PI / 6)).toFixed(1)}" r="8"/>`).join('')}</g><g fill="#fbbf24" stroke="#92400e" stroke-width="2"><circle cx="41" cy="27" r="7"/><circle cx="79" cy="27" r="7"/></g>`,
      face: '<ellipse cx="60" cy="59" rx="12" ry="8.500" fill="#fef3c7"/>', nose: '#78350f'
    },
    dragon: {
      tail: '<path d="M70 114Q96 126 100 100l-5-3 9-7 5 11-5-1Q104 138 68 124z" fill="#34d399"/>',
      ears: '<path d="M42 32Q30 22 33 6 40 18 51 24zM78 32Q90 22 87 6 80 18 69 24z" fill="#fde68a" stroke="#b45309" stroke-width="1"/><path d="M38 44L25 38 33 48 25 56 38 54zM82 44L95 38 87 48 95 56 82 54z" fill="#059669"/>',
      face: '<ellipse cx="60" cy="59" rx="14" ry="9" fill="#a7f3d0"/><g fill="#065f46"><circle cx="55" cy="54.500" r="1.400"/><circle cx="65" cy="54.500" r="1.400"/></g>'
    }
  };

  /** 把能力換算成外觀；還沒建立能力狀態時只顯示階級裝備 */
  function characterTraits(s) {
    if (!s?.ready) return { muscle: 0.4, shoes: 0, medal: 0, orbs: 0, books: 0, lang: '', mood: 'calm' };
    const step = (value, marks) => marks.filter(m => value >= m).length;
    const fading = [s.vo, s.push, s.lang, s.pro].some((x, i) => !x.daysLeft && (i < 3 || x.value > 0) && !(i === 2 && x.level === 'A0'));
    const grew = [s.vo, s.push, s.lang, s.pro, s.focus, s.read].some(x => x.gain > 0);
    return {
      muscle: s.push.progress, shoes: step(s.vo.percentile, [25, 50, 75]), medal: step(s.pro.value / s.pro.target, [0.25, 0.5, 1]),
      orbs: step(s.focus.value, [5, 20, 40]), books: step(s.read.value, [30, 100, 200, 300]),
      lang: s.lang.level, mood: grew ? 'happy' : fading ? 'tired' : 'calm'
    };
  }

  function characterSvg(rank, t, label) {
    const o = OUTFITS[rank];
    const g = o.gear;
    const w = 13 + t.muscle * 8;            // 肩寬的一半
    const arm = 7 + t.muscle * 6;           // 手臂粗細
    const [L, R] = [60 - w, 60 + w];
    const animal = ANIMALS[o.animal];
    const line = '#1e293b';
    const handL = [L - 7, 103], handR = [R + 7, 103];
    const shoe = ['#78716c', '#e2e8f0', '#38bdf8', '#f43f5e'][t.shoes];
    const star = (x, y, size, fill) => `<path fill="${fill}" d="M${x} ${y - size}l${size * .3} ${size * .7} ${size * .7} ${size * .3}-${size * .7} ${size * .3}-${size * .3} ${size * .7}-${size * .3}-${size * .7}-${size * .7}-${size * .3} ${size * .7}-${size * .3}z"/>`;
    const parts = [];
    // 背景光芒與披風
    if (g === 5) parts.push(`<g stroke="#fde68a" stroke-width="3" stroke-linecap="round" opacity=".85">${Array.from({ length: 12 }, (_, i) => {
      const a = i * Math.PI / 6;
      return `<path d="M${(60 + 44 * Math.cos(a)).toFixed(1)} ${(66 + 44 * Math.sin(a)).toFixed(1)}L${(60 + 54 * Math.cos(a)).toFixed(1)} ${(66 + 54 * Math.sin(a)).toFixed(1)}"/>`;
    }).join('')}</g>`);
    if (g >= 3) parts.push(`<circle cx="60" cy="74" r="42" fill="#fff" opacity="${g === 3 ? .18 : .3}"/>`);
    if (o.cape) parts.push(`<path fill="${o.cape}" d="M${L + 2} 72H${R - 2}L${R + 12} 130Q60 138 ${L - 12} 130Z"/>`);
    if (animal.tail) parts.push(animal.tail);
    // 武器在右手（畫面左側）
    if (g === 1) parts.push(`<path d="M${handL[0]} 126V74" stroke="#92400e" stroke-width="4" stroke-linecap="round"/>`);
    if (g >= 2) parts.push(`<g transform="translate(${handL[0]} 103)"><path d="M-3-4V-42L0-49 3-42V-4z" fill="${g === 5 ? '#fef3c7' : '#e2e8f0'}" stroke="${line}" stroke-width="1"/><path d="M-8-4H8M0-4V8" stroke="${g >= 4 ? '#f59e0b' : '#78350f'}" stroke-width="4" stroke-linecap="round"/></g>`);
    // 腿與鞋
    parts.push(`<path d="M52 108V130M68 108V130" stroke="${o.pants}" stroke-width="${10 + t.muscle * 3}" stroke-linecap="round"/>`);
    parts.push(`<g fill="${shoe}" stroke="${line}" stroke-width="1"><path d="M43 137q0-8 8-8h6v8z"/><path d="M77 137q0-8-8-8h-6v8z"/></g>`);
    if (t.shoes === 3) parts.push('<path fill="#fff" stroke="#94a3b8" stroke-width=".8" d="M43 131q-9-1-10-8 5 3 11 3zM77 131q9-1 10-8-5 3-11 3z"/>');
    // 手臂
    parts.push(`<g fill="none" stroke-linecap="round" stroke-width="${arm}"><path stroke="${g >= 2 ? o.trim : o.fur}" d="M${L + 2} 77L${handL[0]} 101M${R - 2} 77L${handR[0]} 101"/><path stroke="${o.cloth}" d="M${L + 2} 77L${L - 1} 86M${R - 2} 77L${R + 1} 86"/></g>`);
    parts.push(`<g fill="${o.fur}"><circle cx="${handL[0]}" cy="103" r="${arm / 2 + .5}"/><circle cx="${handR[0]}" cy="103" r="${arm / 2 + .5}"/></g>`);
    // 身體與裝備
    parts.push(`<path fill="${o.cloth}" d="M${L} 78Q${L} 69 ${L + 9} 69H${R - 9}Q${R} 69 ${R} 78L74 112H46Z"/>`);
    if (g >= 1) parts.push(`<path d="M47 106H73" stroke="${g === 1 ? '#78350f' : o.trim}" stroke-width="5"/><rect x="56" y="102.500" width="8" height="7" rx="1.500" fill="#fbbf24"/>`);
    if (g === 2) parts.push(`<path d="M${L + 5} 71L70 104" stroke="#78350f" stroke-width="4"/>`);
    if (g >= 3) parts.push(`<path d="M60 72V101M50 86H70" stroke="${o.trim}" stroke-width="3" opacity=".9"/><g fill="${g === 3 ? '#1d4ed8' : o.trim}" stroke="${line}" stroke-width=".8"><ellipse cx="${L + 1}" cy="75" rx="${arm * .8}" ry="6.500"/><ellipse cx="${R - 1}" cy="75" rx="${arm * .8}" ry="6.500"/></g>`);
    // 專業獎章
    if (t.medal) parts.push(`<path d="M66 76l3 8 3-8z" fill="#ef4444"/><circle cx="69" cy="87" r="4.500" fill="${['', '#c2783c', '#cbd5e1', '#facc15'][t.medal]}" stroke="${line}" stroke-width=".8"/>`);
    // 頭：小雞用嘴喙，其他動物用鼻子和嘴
    parts.push(`${animal.ears}<circle cx="60" cy="46" r="24" fill="${o.fur}"/>${animal.face || ''}`);
    if (t.mood !== 'tired') parts.push('<g fill="#fb7185" opacity=".5"><circle cx="42" cy="55" r="3.500"/><circle cx="78" cy="55" r="3.500"/></g>');
    parts.push({
      happy: `<path d="M46 47q4-5 8 0M66 47q4-5 8 0" fill="none" stroke="${line}" stroke-width="2.500" stroke-linecap="round"/>`,
      tired: `<path d="M46 47h8M66 47h8" stroke="${line}" stroke-width="2.500" stroke-linecap="round"/><path d="M89 42q6 9 0 11-6-2 0-11z" fill="#7dd3fc"/>`,
      calm: `<g fill="${line}"><ellipse cx="50" cy="46" rx="2.800" ry="4"/><ellipse cx="70" cy="46" rx="2.800" ry="4"/></g><g fill="#fff"><circle cx="51" cy="44.500" r="1"/><circle cx="71" cy="44.500" r="1"/></g>`
    }[t.mood]);
    if (o.animal === 'chick') {
      parts.push(t.mood === 'happy' ? '<path d="M52 53h16l-8 6z" fill="#fb923c"/><path d="M54 57l6 4 6-4-6 9z" fill="#ea580c"/>' : '<path d="M52 54q8-5 16 0l-8 8z" fill="#fb923c"/><path d="M52 54h16" stroke="#c2410c" stroke-width="1.200"/>');
    } else {
      if (animal.nose) parts.push(`<path d="M56 52h8q0 4-4 5-4-1-4-5z" fill="${animal.nose}"/>`);
      parts.push({
        happy: '<path d="M54 59h12q-1 7-6 7t-6-7z" fill="#b91c1c"/>',
        tired: `<path d="M55 63q5-4 10 0" fill="none" stroke="${line}" stroke-width="1.800" stroke-linecap="round"/>`,
        calm: `<path d="M54 59q3 4 6 0 3 4 6 0" fill="none" stroke="${line}" stroke-width="1.800" stroke-linecap="round"/>`
      }[t.mood]);
    }
    // 頭飾
    if (g === 1 || g === 2) parts.push(`<path d="M36 38Q60 28 84 38" fill="none" stroke="${g === 1 ? '#ef4444' : '#fcd34d'}" stroke-width="5"/>`);
    if (g === 3 || g === 4) parts.push(`<path d="M36 38Q60 26 84 38" fill="none" stroke="${g === 3 ? '#cbd5e1' : '#f59e0b'}" stroke-width="6"/><path d="M60 25l5 7-5 7-5-7z" fill="${g === 3 ? '#2563eb' : '#dc2626'}"/>`);
    if (g === 5) parts.push('<path d="M42 27L39 9l11 8L60 5l10 12 11-8-3 18Q60 21 42 27z" fill="#facc15" stroke="#92400e" stroke-width="1"/><circle cx="60" cy="18" r="3" fill="#dc2626"/>');
    // 專注光球、書、外語對話框
    [[20, 62], [16, 42], [27, 24]].slice(0, t.orbs).forEach(([x, y]) => parts.push(star(x, y, 7, '#67e8f9')));
    ['#ef4444', '#22c55e', '#3b82f6', '#a855f7'].slice(0, t.books).forEach((c, i) => parts.push(`<rect x="${93 + i % 2 * 2}" y="${131 - i * 7}" width="22" height="6" rx="1" fill="${c}" stroke="${line}" stroke-width=".8"/><path d="M${96 + i % 2 * 2} ${134 - i * 7}h16" stroke="#fff" stroke-width="1.200"/>`));
    if (t.lang) parts.push(`<path d="M92 12h22q5 0 5 5v10q0 5-5 5h-14l-8 6 1-6q-6 0-6-5V17q0-5 5-5z" fill="#fff" stroke="${line}" stroke-width="1"/><text x="103" y="26.500" text-anchor="middle" font-size="12" font-weight="800" fill="#4f46e5">${t.lang}</text>`);
    return `<svg class="character" viewBox="0 0 120 142" role="img" aria-label="${label}">${parts.join('')}</svg>`;
  }

  /** 說明外觀由來，以及每一項的下一個變化 */
  function characterNotes(level, rank) {
    const s = data.stats;
    const index = RANKS.findIndex(x => x[0] === rank);
    const next = RANKS[index - 1];
    const rows = [['動物', `${rank} 級「${OUTFITS[rank].title}」${next ? `，Lv.${next[1]} 進化為「${OUTFITS[next[0]].title}」` : '，已是最高階級'}`]];
    if (s?.ready) {
      const goal = (value, marks, texts) => { const i = marks.findIndex(m => value < m); return i < 0 ? '已達最高' : texts[i]; };
      rows.push(['體格', '伏地挺身越多越壯'],
        ['鞋子', goal(s.vo.percentile, [25, 50, 75], ['心肺勝過 25% 換運動鞋', '心肺勝過 50% 換藍色跑鞋', '心肺勝過 75% 換飛翼鞋'])],
        ['對話框', `${escapeHtml(s.lang.name)}等級`],
        ['獎章', goal(s.pro.value / s.pro.target, [0.25, 0.5, 1], ['專業時數達目標 25% 得銅牌', '達目標 50% 得銀牌', '達目標得金牌'])],
        ['星光', goal(s.focus.value, [5, 20, 40], ['30 天專注滿 5 小時亮第一顆', '滿 20 小時亮第二顆', '滿 40 小時亮第三顆'])],
        ['書本', goal(s.read.value, [30, 100, 200, 300], ['30 天讀滿 30 頁得第一本', '滿 100 頁得第二本', '滿 200 頁得第三本', '滿 300 頁得第四本'])],
        ['表情', '今天有成長會笑，能力下降中會疲倦']);
    } else rows.push(['體格與配件', '建立能力狀態後，會隨能力變化']);
    return `<details class="character-notes" ${notesOpen ? 'open' : ''}><summary>角色怎麼變化</summary><dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></details>`;
  }

  function levelPanel() {
    const { level, inLevel, need, rank } = levelInfo();
    const plan = !data.planStart ? '尚未開始計畫'
      : data.planDay < 1 ? `還有 ${1 - data.planDay} 天開始`
      : data.planDay > data.planDays ? `🎉 已走完 ${data.planDays} 天`
      : `第 ${data.planDay} / ${data.planDays} 天`;
    const title = OUTFITS[rank].title;
    return `<section class="panel level-panel"><div class="level-main">
      ${characterSvg(rank, characterTraits(data.stats), `角色：Lv.${level} ${title}`)}
      <div class="level-info">
        <div class="level-row"><strong>Lv.${level}<small>${rank} 級・${title}</small></strong></div>
        <div class="bar"><i style="width:${inLevel / need * 100}%"></i></div>
        <span>${Math.round(inLevel)} / ${need} XP</span>
        <span>🔥 連續 ${data.streak} 天${data.reset ? `・最長 ${data.reset.longest} 天` : ''}</span>
        <span>${plan}${data.hardMode ? '・困難模式' : ''}</span>
      </div></div>${characterNotes(level, rank)}
    </section>`;
  }

  /* ---------- 能力狀態（計算在後端 Stats.gs） ---------- */
  function statsPanel() {
    const s = data.stats;
    if (!s) return '';
    if (statForm) return statsFormPanel();
    if (!s.ready) {
      return `<section class="panel"><div class="panel-head"><h2>能力狀態</h2></div>
        <p class="hint">填年齡和性別，先以同齡平均估算你的健康與智力；完成任務會成長，太久沒做會下降。</p>
        <button class="primary-button wide" type="button" data-stat-open>建立能力狀態</button></section>`;
    }
    // 欄位只有四分之一寬，文字要短
    const warn = x => x.daysLeft > 5 ? '' : `<em>${x.daysLeft ? `${x.daysLeft} 天後下降` : '▼ 下降中'}</em>`;
    const card = (icon, name, value, gain, bar, note) => `<div class="stat"><span>${icon} ${name}</span>
        <strong>${value}</strong>${gain > 0 ? `<i class="gain">▲${gain}</i>` : ''}
        ${bar === null ? '' : `<div class="bar" aria-hidden="true"><i style="width:${Math.round(bar * 100)}%"></i></div>`}
        <small>${note}</small></div>`;
    const { vo, push, lang, pro, focus, read } = s;
    const hours = n => n >= 100 ? Math.round(n) : Math.round(n * 10) / 10;
    return `<section class="panel stats"><h2>能力狀態</h2>
      <h3>💪 健康</h3>
      ${card('🫀', '心肺', vo.value.toFixed(1), vo.gain, vo.percentile / 100, warn(vo) || `勝過 ${vo.percentile}%`)}
      ${card('🏋️', '肌力', `${Math.floor(push.value)} 下`, push.gain, push.progress, warn(push) || push.label)}
      <h3>🧠 智力</h3>
      ${card('🗣️', escapeHtml(lang.name), lang.level, lang.gain, lang.progress, warn(lang) || (lang.next ? `離 ${lang.next} ${lang.hoursLeft} 時` : '最高等級'))}
      ${card('🎓', escapeHtml(pro.name), `${hours(pro.value)} 時`, pro.gain, Math.min(1, pro.value / pro.target), (pro.value && warn(pro)) || (pro.value >= pro.target ? '已達標' : `目標 ${pro.target}`))}
      ${card('🎯', '專注', `${hours(focus.value)} 時`, focus.gain, null, '近 30 天')}
      ${card('📖', '閱讀', `${Math.round(read.value)} 頁`, read.gain, null, '近 30 天')}
      <button class="text-button" type="button" data-stat-open>校正</button></section>`;
  }

  function statsFormPanel() {
    const s = data.stats;
    const first = !s.ready;
    const f = statForm;
    const input = (key, label, attrs) => `<label>${label}<input data-stat="${key}" value="${escapeAttr(f[key] ?? '')}" ${attrs}></label>`;
    const number = (min, max) => `type="number" inputmode="decimal" step="any" min="${min}" max="${max}"`;
    const select = (key, label, options) => `<label>${label}<select data-stat="${key}">${options.map(([v, t]) =>
      `<option value="${v}" ${String(f[key] ?? '') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
    const blank = first ? '不知道可留空，會用同齡平均' : '留空就沿用目前的數值';
    return `<section class="panel"><div class="panel-head"><h2>${first ? '建立' : '校正'}能力狀態</h2><button class="text-button" type="button" data-stat-cancel>取消</button></div>
      <form id="statForm">
        <div class="stat-fields">${input('age', '年齡', `${number(13, 90)} required`)}
          ${select('sex', '性別', [['M', '男'], ['F', '女'], ['', '不填']])}</div>
        <p class="question">健康實測（${blank}）</p>
        <div class="stat-fields">${input('push', '伏地挺身最多幾下', number(0, 150))}
          ${input('run12', '12 分鐘跑幾公尺', number(800, 5000))}
          ${input('vo', '或手錶的 VO₂max', number(10, 90))}</div>
        <p class="question">智力</p>
        <div class="stat-fields">${input('langName', '外語', 'maxlength="10"')}
          ${select('langLevel', '目前等級', [...(first ? [] : [['', '不變']]), ['A0', '尚未入門'], ['A1', 'A1 入門'], ['A2', 'A2 基礎'], ['B1', 'B1 中級'], ['B2', 'B2 中高級'], ['C1', 'C1 高級'], ['C2', 'C2 精通']])}
          ${input('proName', '專業或證照', 'maxlength="12"')}
          ${input('proTarget', '目標時數', number(1, 5000))}
          ${input('proHours', '已累積時數', number(0, 5000))}</div>
        <p class="hint">心肺是 VO₂max（與同齡者比較），肌力是伏地挺身次數。數值依一般研究推估，非檢測結果。</p>
        <p class="hint">多益約 550 分為 B1、785 分為 B2、945 分為 C1。資料只有你看得到。</p>
        <button class="primary-button wide" type="submit">儲存</button></form></section>`;
  }

  function openStatForm() {
    const s = data.stats;
    statForm = s.ready
      ? { age: s.age, sex: s.sex, langName: s.lang.name, langLevel: '', proName: s.pro.name, proTarget: s.pro.target }
      : { age: '', sex: 'M', langName: '英文', langLevel: 'B1', proName: '證照', proTarget: 100 };
    renderToday();
    document.querySelector('[data-stat="age"]').focus();
  }

  function keepStatForm() {
    if (statForm) document.querySelectorAll('[data-stat]').forEach(x => { statForm[x.dataset.stat] = x.value; });
  }

  /** 完成任務後，比較前後數值，顯示這次帶來的成長 */
  function showGain(before, xpBefore) {
    const after = data.stats;
    const parts = [];
    const xp = Math.round((data.xp - xpBefore) * 10) / 10;
    if (xp > 0) parts.push(`+${xp} XP`);
    const [was, now] = [levelInfo(xpBefore), levelInfo()];
    if (now.rank !== was.rank && now.level > was.level) parts.push(`🎉 Lv.${now.level}，進化為「${OUTFITS[now.rank].title}」`);
    else if (now.level > was.level) parts.push(`🎉 升上 Lv.${now.level}`);
    if (before?.ready && after?.ready) {
      for (const [key, label, unit] of [['vo', '心肺', ''], ['push', '肌力', ' 下'], ['lang', after.lang.name, ' 小時'],
        ['pro', after.pro.name, ' 小時'], ['focus', '專注', ' 小時'], ['read', '閱讀', ' 頁']]) {
        const change = Math.round((after[key].gain - before[key].gain) * 100) / 100;
        if (change > 0) parts.push(`${label} +${change}${unit}`);
      }
      if (after.lang.level > before.lang.level) parts.push(`🎉 升上 ${after.lang.level}`);
      if (after.push.label !== before.push.label && after.push.value > before.push.value) parts.push(`🎉 肌力達到「${after.push.label}」`);
    }
    if (!parts.length) return;
    let box = $('gainToast');
    if (!box) {
      box = document.createElement('div');
      box.id = 'gainToast';
      box.setAttribute('role', 'status');
      document.body.append(box);
    }
    box.textContent = parts.join('　');
    box.classList.add('show');
    clearTimeout(gainTimer);
    gainTimer = setTimeout(() => box.classList.remove('show'), 3500);
  }

  async function check(payload) {
    const before = data.stats;
    const xp = data.xp;
    if (await send(payload) && payload.done) showGain(before, xp);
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
      : `<p class="hint">說出你的目標，建立 66 天計畫。</p><button class="primary-button wide" type="button" data-go-plan>建立計畫</button>`;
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
    $('view-plan').innerHTML = planner ? plannerPanel() : planPanels();
  }

  /** Life Reset 的開始表單，或 66 天地圖 */
  function resetPlanPanel() {
    const r = data.reset;
    if (!r) {
      return !data.resetTasks.length ? '' : `<section class="panel"><div class="panel-head"><h2>Life Reset 任務系統</h2></div>
        <p class="hint">任務準備好後，選擇開始日期。會取代目前的 66 天計畫並開啟困難模式；XP 會保留，現有習慣改為額外習慣，不影響連續天數。</p>
        <form class="inline-form" id="resetForm"><input id="resetStart" type="date" min="${data.today}" value="${data.today}" aria-label="開始日期" required>
        <button class="primary-button" type="submit">開始</button></form></section>`;
    }
    const cells = r.map.map((status, i) => {
      const [mark, label] = MAP_MARKS[status];
      return `<div class="map-${status}" role="img" aria-label="第 ${i + 1} 天 ${label}"><b>${i + 1}</b>${mark}</div>`;
    }).join('');
    const plan = !r.plan ? '' : `<section class="panel"><div class="panel-head"><h2>${escapeHtml(r.plan.name)}</h2></div>
      <p class="hint">${escapeHtml(r.plan.goal)}</p>${roadmap(r.plan, r.week)}</section>`;
    return `${plan}<section class="panel"><div class="panel-head"><h2>66 天地圖</h2><span>${r.start} 開始</span></div>
      <div class="map">${cells}</div>
      <p class="hint">★ 全勤　✔ 達標　✖ 未達標　◇ 免戰　▶ 今日<br>免戰剩 ${r.shieldsLeft} 次</p></section>`;
  }

  function resetTasksPanel() {
    const rows = data.resetTasks.map(x => `
      <div class="row"><span class="row-main">${escapeHtml(x.icon)} ${escapeHtml(x.name)}${difficultyBadge(x.xp)}<small>${x.xp} XP</small></span>
        <button class="text-button" type="button" data-edit-task="${escapeAttr(x.id)}">編輯</button></div>`).join('');
    const editor = editingTask ? taskEditor() : '<button class="text-button" type="button" data-new-task>＋ 新增任務</button>';
    return `<section class="panel"><div class="panel-head"><h2>每日任務設定</h2><span>${data.resetTasks.length} 項</span></div>
      <p class="hint">內容只存在你的試算表。新增或修改從今天起生效，不影響過去的紀錄。</p>${rows}${editor}</section>`;
  }

  /** 每日任務設定與規劃草稿共用；草稿的 editingTask.draft 是它在清單中的位置 */
  function taskEditor() {
    const t = editingTask;
    const isNew = !t.id && !(t.draft < planner?.tasks.length);
    return `<form id="taskForm">
        <p class="question">${isNew ? '新增任務' : '編輯任務'}</p>
        <div class="inline-form task-fields"><input id="taskIcon" maxlength="8" value="${escapeAttr(t.icon)}" aria-label="圖示">
          <input id="taskName" maxlength="30" value="${escapeAttr(t.name)}" placeholder="名稱，例如：體能" aria-label="任務名稱" required></div>
        <p class="question">難度（越難獎勵越高${data.hardMode || planner ? '，困難模式下漏做也扣越多' : ''}）</p>
        ${chips('difficulty', DIFFICULTIES.map(x => [x.xp, `${x.name} +${x.xp}`]), [String(t.xp)])}
        <div class="stat-fields"><label>提升的能力<select id="taskStat"><option value="">自動判斷</option>${Object.entries(STAT_NAMES).map(([v, n]) =>
          `<option value="${v}" ${t.stat === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
        <textarea id="taskTarget" rows="4" maxlength="600" placeholder="每日目標，例如：走路 20 分鐘" aria-label="每日目標" required>${escapeHtml(t.target)}</textarea>
        <p class="hint">每行一項。只在某幾天做，開頭寫「一三五：」。每週遞增用大括號，例如「一三五：走路 {10, 15, 20} 分鐘」代表第 1、2、3 週，之後沿用最後一個數字。</p>
        <div class="inline-form">
          <button class="primary-button" type="submit">儲存</button>
          <button class="ghost-button" type="button" data-cancel-task>取消</button>
          ${isNew ? '' : '<button class="danger-button" type="button" data-delete-task>刪除</button>'}
        </div></form>`;
  }

  /** 把 {10, 15, 20} 縮短成 10→20，方便瀏覽 */
  const shortTarget = target => target.replace(/\{([^}]*)\}/g, (all, list) => {
    const values = list.split(/[,，]/).map(v => v.trim());
    return values[0] === values.at(-1) ? values[0] : `${values[0]}→${values.at(-1)}`;
  });

  /* ---------- 規劃：把模板交給使用者自己的 AI 填寫 → 貼回檢查 → 草稿 ---------- */
  function plannerPanel() {
    const p = planner;
    const head = title => `<div class="panel-head"><h2>${title}</h2><button class="text-button" type="button" data-plan-cancel>離開</button></div>`;
    const error = p.error ? `<p class="hint error" role="alert">${escapeHtml(p.error)}</p>` : '';

    if (p.step === 'paste') {
      const problems = !p.problems.length ? '' : `<div class="problems" role="alert">
          <p class="question">有 ${p.problems.length} 個地方不符合格式</p>
          <ul>${p.problems.slice(0, 8).map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul>
          ${p.problems.length > 8 ? `<p class="hint">還有 ${p.problems.length - 8} 個，修正詞裡會全部列出。</p>` : ''}
          <button class="primary-button wide" type="button" data-copy="planFix">複製修正詞，貼回給 AI</button>
          <details><summary>查看修正詞</summary><textarea id="planFix" rows="6" readonly aria-label="修正詞">${escapeHtml(fixPrompt(p.problems))}</textarea></details>
          <p class="hint">也可以直接在上面修改，再檢查一次。</p></div>`;
      return `<section class="panel">${head('用 AI 建立計畫')}
        <ol class="steps"><li>複製模板，貼給你常用的 AI。</li><li>告訴它你的目標，回答它的問題。</li><li>複製它給的整份計畫，貼到下面。</li></ol>
        <button class="${p.pasted ? 'ghost-button' : 'primary-button'} wide" type="button" data-copy="planPrompt">複製計畫模板</button>
        <div class="chip-row">${Object.keys(AI_SITES).map(name => `<button type="button" data-site="${name}">${name} ↗</button>`).join('')}</div>
        <details><summary>查看模板</summary><textarea id="planPrompt" rows="8" readonly aria-label="計畫模板">${escapeHtml(PLAN_PROMPT)}</textarea></details>
        <textarea id="planPaste" rows="8" placeholder="貼上從【計畫開始】到【計畫結束】的內容" aria-label="AI 填好的計畫">${escapeHtml(p.pasted)}</textarea>
        ${error}
        <button class="${p.problems.length ? 'ghost-button' : 'primary-button'} wide" type="button" data-plan-parse>檢查格式並產生草稿</button>
        ${problems}
        <button class="text-button wide" type="button" data-plan-templates>不用 AI，從範本開始</button></section>`;
    }

    if (p.step === 'template') {
      return `<section class="panel">${head('從範本開始')}
        <p class="question">想改善什麼？（可複選）</p>${chips('goals', Object.entries(GOALS), p.goals)}
        <div class="inline-form"><button class="ghost-button" type="button" data-plan-back>上一步</button>
        <button class="primary-button wide" type="button" data-plan-template>產生草稿</button></div></section>`;
    }

    const rows = p.tasks.map((t, i) => editingTask?.draft === i ? taskEditor() : `
      <div class="row"><span class="row-main">${escapeHtml(t.icon)} ${escapeHtml(t.name)}${difficultyBadge(t.xp)}<small class="lines">${escapeHtml(shortTarget(t.target))}</small></span>
        <span class="row-side">${t.xp} XP</span>
        <button class="text-button" type="button" data-edit-draft="${i}">編輯</button></div>`).join('');
    const adding = editingTask && editingTask.draft === p.tasks.length;
    const running = data.reset && data.reset.day <= data.planDays;
    const existing = data.resetTasks.length;
    const summary = !p.plan ? '' : `<section class="panel">${head('計畫草稿')}
        <p class="question">${escapeHtml(p.plan.name)}</p><p class="hint">${escapeHtml(p.plan.goal)}</p>${roadmap(p.plan)}
        <p class="hint">要修改名稱、階段或里程碑，請回上一步直接改文字；重新檢查會覆蓋下方改過的任務。</p></section>`;
    const mode = !existing ? '' : `<p class="question">你已經有 ${existing} 項任務</p>
      ${chips('mode', [['add', '加到現有任務'], ['replace', '取代現有任務']], [p.mode])}
      ${p.plan && data.reset?.plan ? `<p class="hint">目前的計畫「${escapeHtml(data.reset.plan.name)}」的名稱、階段與里程碑會換成這一份。</p>` : ''}`;
    const start = running ? `<p class="hint">從今天起生效，66 天計畫維持 ${data.reset.start} 開始。</p>`
      : `<p class="question">開始日期</p><div class="inline-form"><input id="planStart" type="date" min="${data.today}" value="${p.start}" aria-label="開始日期"></div>
         <p class="hint">開始後會開啟困難模式，可在「計畫」關閉；XP 會保留。</p>`;
    return `${summary}<section class="panel">${p.plan ? '<div class="panel-head"><h2>每日任務</h2></div>' : head('任務草稿')}
        <p class="hint">${p.tasks.length ? '還沒儲存，每一項都能修改。「10→30」代表從第 1 週的 10 逐週變成 30。' : '還沒有任務，請新增。'}</p>
        ${rows}${adding ? taskEditor() : '<button class="text-button" type="button" data-new-draft>＋ 新增任務</button>'}</section>
      <section class="panel">${mode}${start}${error}
        <div class="inline-form"><button class="ghost-button" type="button" data-plan-back>上一步</button>
        <button class="primary-button wide" type="button" data-plan-apply ${p.tasks.length && !editingTask ? '' : 'disabled'}>${running ? '套用' : '開始 66 天'}</button></div></section>`;
  }

  /** 階段與每週里程碑；week 是目前週次，草稿不標示 */
  function roadmap(plan, week = 0) {
    const weeks = plan.milestones.map((text, i) => {
      const stage = i % 3 ? '' : `<li class="stage">${escapeHtml(plan.stages[i / 3])}</li>`;
      return `${stage}<li ${i + 1 === week ? 'class="now" aria-current="step"' : ''}><b>第 ${i + 1} 週</b>${escapeHtml(text)}</li>`;
    }).join('');
    return `<details><summary>階段與每週里程碑</summary><ol class="roadmap">${weeks}</ol></details>`;
  }

  /** 重繪前先存下還沒送出的文字 */
  function keepPlanner() {
    if (!planner) return;
    if ($('planStart')) planner.start = $('planStart').value;
    if ($('planPaste')) planner.pasted = $('planPaste').value;
    if (editingTask && $('taskForm')) readTaskForm();
  }

  function readTaskForm() {
    Object.assign(editingTask, {
      icon: $('taskIcon').value.trim(), name: $('taskName').value.trim(),
      stat: $('taskStat').value, target: $('taskTarget').value.trim()
    });
  }

  /** 複製唯讀文字框的內容；內嵌瀏覽器不允許時，展開文字讓使用者手動複製 */
  async function copyBox(id) {
    const box = $(id);
    try {
      await navigator.clipboard.writeText(box.value);
      showStatus('已複製，請貼給 AI');
      setTimeout(() => showStatus(''), 2000);
    } catch (e) {
      box.closest('details').open = true;
      box.focus();
      box.select();
      showStatus('無法自動複製，請長按文字手動複製');
    }
  }

  /**
   * 逐欄檢查 AI 填好的模板，回傳 { plan, tasks, problems }；有任何 problems 就不能產生草稿。
   * 只容許不影響內容的差異：Markdown 符號、全形符號、空白，以及計畫前後的說明文字。
   */
  function parsePlan(text) {
    const problems = [];
    const lines = text.split(/\r?\n/).map(raw => raw.replace(/\*\*|`/g, '').replace(/^\s*(?:[-*•>#]+\s+|\d+[.)]\s+)*/, '')
      .replace(/｛/g, '{').replace(/｝/g, '}').trim());
    const fail = message => ({ plan: null, tasks: [], problems: [message] });
    // 整段對話一起貼上時，採用最後一份計畫
    const from = lines.lastIndexOf('【計畫開始】');
    if (from < 0) return fail('找不到【計畫開始】，請貼上完整的計畫');
    const length = lines.slice(from).indexOf('【計畫結束】');
    if (length < 0) return fail('找不到【計畫結束】，計畫可能沒有輸出完整或沒有複製完整');

    const TASK_KEYS = ['任務', '圖示', '難度', '屬性', '星期', '內容', '每週'];
    const weekKeys = Array.from({ length: 10 }, (_, i) => `第${i + 1}週`);
    const stageKeys = [1, 2, 3, 4].map(n => `階段${n}`);
    const planKeys = ['計畫名稱', '計畫目標', ...stageKeys, ...weekKeys];
    const head = {};
    const blocks = [];
    for (const line of lines.slice(from + 1, from + length)) {
      if (!line || /^[-—=_]+$/.test(line)) continue;
      const m = line.match(/^([^：:]{1,12})[：:]\s*(.*)$/);
      const key = m && m[1].replace(/\s/g, '').replace(/周/g, '週')
        .replace(/^任務\d+$/, '任務').replace(/^(第\d+週)里程碑$/, '$1');
      const isTask = TASK_KEYS.includes(key);
      if (!isTask && !planKeys.includes(key)) { problems.push(`看不懂這一行：「${line.slice(0, 40)}」`); continue; }
      if (key === '任務') blocks.push({});
      const target = isTask ? blocks.at(-1) : head;
      if (!target) problems.push(`「${key}」要寫在「任務」之後`);
      else if (key in target) problems.push(isTask ? `第 ${blocks.length} 個任務的「${key}」重複` : `「${key}」重複`);
      else target[key] = m[2].trim();
    }

    // 沒填、或仍是模板裡的（說明）都算缺少
    const read = (source, key, max, where) => {
      const value = source[key] || '';
      if (!value || /^（[^（）]*）$/.test(value)) problems.push(`${where}缺少「${key}」`);
      else if (value.length > max) problems.push(`${where}「${key}」太長，請縮短到 ${max} 字以內`);
      else return value;
      return '';
    };
    const plan = {
      name: read(head, '計畫名稱', 30, ''), goal: read(head, '計畫目標', 100, ''),
      stages: stageKeys.map(k => read(head, k, 12, '').replace(/(.)階段$/, '$1')),
      milestones: weekKeys.map(k => read(head, k, 60, ''))
    };

    if (!blocks.length) problems.push('沒有任何任務');
    if (blocks.length > 15) problems.push(`任務有 ${blocks.length} 個，最多 15 個`);
    const tasks = blocks.map((b, i) => {
      const where = `第 ${i + 1} 個任務${b['任務'] ? `（${b['任務'].slice(0, 12)}）` : ''}`;
      const [name, icon, level, statText, daysText, content, weekly] = [30, 20, 20, 20, 40, 100, 200].map((max, k) => read(b, TASK_KEYS[k], max, where));
      // 容許「困難（30 XP）」，分數一律以難度為準
      const difficulty = DIFFICULTIES.find(d => d.name === level.replace(/\s*[（(].*$/, ''));
      if (level && !difficulty) problems.push(`${where}「難度」要從「${DIFFICULTIES.map(d => d.name).join('、')}」選一個，目前是「${level}」`);
      const stat = Object.keys(STAT_NAMES).find(k => STAT_NAMES[k] === statText);
      if (statText && !stat) problems.push(`${where}「屬性」要從「${Object.values(STAT_NAMES).join('、')}」選一個，目前是「${statText}」`);
      const days = parseDays(daysText);
      if (daysText && days === null) problems.push(`${where}「星期」要寫「每天」或「一三五」這樣的日子，目前是「${daysText}」`);

      const body = content.replace(/\{\s*n\s*\}/gi, '{n}');
      const varies = body.includes('{n}');
      const values = !weekly || /^(無|没有|沒有)$/.test(weekly) ? [] : weekly.replace(/：/g, ':').split(/\s*[,，、]\s*/);
      if (/[{}]/.test(body.replace(/\{n\}/g, ''))) problems.push(`${where}「內容」的大括號只能寫 {n}`);
      if (/^[日一二三四五六]+\s*[：:]/.test(body)) problems.push(`${where}「內容」不要寫星期，請寫在「星期」`);
      if (content && weekly) {
        if (varies && values.length !== 10) problems.push(`${where}「每週」要有 10 個數字，目前有 ${values.length} 個`);
        if (!varies && values.length) problems.push(`${where}「內容」沒有 {n}，請在會變動的數字位置寫 {n}，或把「每週」改成「無」`);
        if (values.some(v => !/^\d+(\.\d+)?$|^\d{1,2}:\d{2}$/.test(v))) problems.push(`${where}「每週」只能填數字或時間，單位請寫在「內容」`);
      }
      return {
        icon: icon.length > 8 ? '✨' : icon, name, xp: difficulty?.xp, stat,
        target: (days ? `${days}：` : '') + body.replace(/\{n\}/g, `{${values.join(', ')}}`)
      };
    });
    return { plan, tasks, problems };
  }

  /** 「每週一、三、五」「平日」「週一到週五」→「一三五」；每天回傳空字串，看不懂回傳 null */
  function parseDays(text) {
    const week = '一二三四五六日';
    const found = text.replace(/每[天日]/g, week).replace(/平日/g, '一二三四五').replace(/[週周]末/g, '六日').replace(/(星期|禮拜|[週周])天/g, '日')
      .replace(/每|星期|禮拜|[週周、,，\s和及與]/g, '')
      .replace(/([一二三四五六])[到至~～–-]([二三四五六日])/g, (all, a, b) => week.slice(week.indexOf(a), week.indexOf(b) + 1));
    if (!/^[日一二三四五六]+$/.test(found)) return null;
    const days = [...week].filter(d => found.includes(d)).join('');
    return days === week ? '' : days;
  }

  async function applyPlan() {
    keepPlanner();
    const running = data.reset && data.reset.day <= data.planDays;
    const replace = planner.mode === 'replace';
    if (replace && !confirm(`確定要取代現有的 ${data.resetTasks.length} 項任務嗎？過去的紀錄會保留。`)) return;
    if (await send({ action: 'applyPlan', plan: planner.plan, tasks: planner.tasks, replace, start: running ? '' : planner.start })) {
      planner = null;
      renderPlan();
      showTab('today');
    }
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
      <section class="panel"><div class="panel-head"><h2>規劃任務</h2></div>
        <p class="hint">把模板交給你常用的 AI 填寫，貼回來就能產生計畫；也可以從範本開始。確認後才會套用。</p>
        <button class="${data.resetTasks.length ? 'ghost-button' : 'primary-button'} wide" type="button" data-go-plan>開始規劃</button></section>
      ${resetTasksPanel()}
      <section class="panel"><div class="panel-head"><h2>我的習慣</h2><span>${data.habits.length} 個</span></div>${rows}${editor}</section>
      <section class="panel"><div class="panel-head"><h2>困難模式</h2>
        <button class="${data.hardMode ? 'primary-button' : 'ghost-button'}" type="button" data-hard aria-pressed="${data.hardMode}">${data.hardMode ? '已開啟' : '已關閉'}</button></div>
        <p class="hint">${data.reset ? '開啟後，漏做的任務隔天會扣掉該任務一半的 XP，最低扣到 0。' : '開啟後，每漏掉一個當天排定的習慣，隔天會扣 5 XP，最低扣到 0。'}</p></section>`;
  }

  const toggleChar = (text, c) => text.includes(c) ? text.replace(c, '') : [...text, c].sort().join('');

  function onChip(name, value) {
    if (name === 'days') {
      editing.name = $('habitName').value;
      editing.days = toggleChar(editing.days, value);
    } else if (name === 'difficulty') {
      keepPlanner();
      readTaskForm();
      editingTask.xp = Number(value);
    } else {
      keepPlanner();
      planner.error = '';
      if (name === 'mode') planner.mode = value;
      if (name === 'goals') planner.goals = planner.goals.includes(value) ? planner.goals.filter(g => g !== value) : [...planner.goals, value];
    }
    renderPlan();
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
    if (d.habit) return check({ action: 'toggleHabit', id: d.habit, date: data.today, done: b.getAttribute('aria-pressed') !== 'true' });
    if (d.task) return check({ action: 'toggleReset', task: d.task, date: data.today, done: b.getAttribute('aria-pressed') !== 'true' });
    if ('newTask' in d) { editingTask = { id: '', icon: '✨', name: '', xp: 10, target: '' }; renderPlan(); return $('taskName').focus(); }
    if ('newDraft' in d || d.editDraft) {
      keepPlanner();
      const i = d.editDraft ? Number(d.editDraft) : planner.tasks.length;
      editingTask = { icon: '✨', name: '', xp: 10, target: '', ...planner.tasks[i], draft: i };
      renderPlan();
      return $('taskName').focus();
    }
    if (d.editTask) { editingTask = { ...data.resetTasks.find(t => t.id === d.editTask) }; renderPlan(); return $('taskName').focus(); }
    if ('cancelTask' in d) { keepPlanner(); editingTask = null; return renderPlan(); }
    if ('deleteTask' in d) {
      if (planner) { keepPlanner(); planner.tasks.splice(editingTask.draft, 1); editingTask = null; return renderPlan(); }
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
    if ('statOpen' in d) return openStatForm();
    if ('statCancel' in d) { statForm = null; return renderToday(); }
    if (d.quick) return send({ action: 'addHealth', type: 'water', amount: Number(d.quick) });
    if (d.delHealth) return send({ action: 'deleteHealth', id: d.delHealth });
    if (d.chip) return onChip(d.chip, d.value);
    if ('goPlan' in d) {
      planner = { step: 'paste', goals: [], pasted: '', problems: [], plan: null, tasks: [], mode: 'add', start: data.today, error: '' };
      editingTask = null;
      renderPlan();
      return showTab('plan');
    }
    if ('planCancel' in d) { planner = null; editingTask = null; return renderPlan(); }
    if (d.copy) return copyBox(d.copy);
    if ('planTemplates' in d) { keepPlanner(); Object.assign(planner, { step: 'template', error: '' }); return renderPlan(); }
    if ('planParse' in d) {
      keepPlanner();
      planner.error = planner.pasted.trim() ? '' : '請先貼上 AI 填好的計畫';
      const { plan, tasks, problems } = planner.error ? { problems: [] } : parsePlan(planner.pasted);
      planner.problems = problems;
      if (planner.error || problems.length) {
        renderPlan();
        return document.querySelector('#view-plan [role="alert"]').scrollIntoView({ block: 'center' });
      }
      Object.assign(planner, { plan, tasks, step: 'draft' });
      renderPlan();
      return window.scrollTo(0, 0);
    }
    if (d.site) {
      const url = AI_SITES[d.site];
      return liff.isInClient() ? liff.openWindow({ url, external: true }) : window.open(url, '_blank', 'noopener');
    }
    if ('planTemplate' in d) {
      keepPlanner();
      planner.tasks = planner.goals.flatMap(g => TEMPLATES[g]).map(([icon, name, xp, target]) => ({ icon, name, xp, target }));
      planner.plan = null;
      planner.step = 'draft';
      planner.error = '';
      return renderPlan();
    }
    if ('planBack' in d) { keepPlanner(); Object.assign(planner, { step: planner.step === 'draft' && !planner.plan ? 'template' : 'paste', error: '' }); editingTask = null; return renderPlan(); }
    if ('planApply' in d) return applyPlan();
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
      readTaskForm();
      if (planner) {
        const { draft, ...task } = editingTask;
        keepPlanner();
        planner.tasks[draft] = task;
        editingTask = null;
        return renderPlan();
      }
      if (await send({ action: 'saveResetTask', task: editingTask })) { editingTask = null; renderPlan(); }
    } else if (form.id === 'statForm') {
      event.preventDefault();
      keepStatForm();
      const stats = statForm;
      statForm = null; // 儲存成功後會重繪成狀態欄
      if (!await send({ action: 'saveStats', stats })) { statForm = stats; renderToday(); }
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
