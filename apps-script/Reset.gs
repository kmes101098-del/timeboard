/**
 * Life Reset：66 天任務系統。與 Habits.gs 放在同一個專案。
 * 任務內容存在試算表的 ResetTasks 工作表，不寫在程式裡，因為這份程式是公開的。
 *
 * ResetTasks.Target 是每日目標，格式見 resetTarget_。
 * ResetPlans 是計畫名稱、目標、階段與里程碑（選用）；Stages 每行一個階段，Milestones 每行一週。
 * Profiles.Goals 為 RESET.MODE 代表正在使用本系統，PlanStart 是第 1 天。
 * XpEvents 的 Key：
 *   reset:<任務>:<日期>   完成任務
 *   reset:bonus:<日期>    全勤獎勵
 *   reset:shield:<日期>   免戰
 *   reset:makeup:<日期>   已補救
 *   day:<日期>            每日結算（perfect 達標／miss 未達標／shield 免戰），Amount 為扣分
 */
const RESET = {
  MODE: 'life-reset',
  PASS_RATE: 0.8,     // 當天任務完成八成才達標（5 項要完成 4 項）
  BONUS_XP: 20,       // 當天任務全部完成的加給
  PENALTY_RATE: 0.5,  // 漏做扣該任務 XP 的比例
  SHIELDS: 4,         // 免戰次數
  MAX_TASKS: 15,
  WEEKS: 10,
  STAGE_WEEKS: 3,     // 每個階段 3 週，最後一個階段是第 10 週
  STAGES: ['覺醒', '強化', '突破', '最終戰'] // 計畫沒有自訂階段時使用
};

function isReset_(profile) { return profile.Goals === RESET.MODE && Boolean(profile.PlanStart); }

/** 日期落在 66 天內才套用 Life Reset 規則；之前與之後照一般習慣結算 */
function inReset_(profile, date) {
  if (!isReset_(profile)) return false;
  const day = plusDayDiff_(profile.PlanStart, date) + 1;
  return day >= 1 && day <= PLUS.PLAN_DAYS;
}

function resetKey_(kind, date) { return 'reset:' + kind + ':' + date; }

/**
 * 任務當天的目標文字；空字串代表當天沒有排定。
 * Target 每行一項：可用「一三五：」指定星期，沒寫就是每天；{2, 2.2, 2.4} 依週次取值，超過就沿用最後一個。
 */
function resetTarget_(task, day, date) { return resetLines_(task, day, date).join('、'); }

function resetLines_(task, day, date) {
  const weekday = '日一二三四五六'.charAt(new Date(date + 'T00:00:00Z').getUTCDay());
  const week = Math.floor((day - 1) / 7);
  return task.Target.split(/\r?\n/).map(function (line) {
    const m = line.trim().match(/^([日一二三四五六]+)[：:]\s*(.+)$/);
    if (m && m[1].indexOf(weekday) < 0) return '';
    return (m ? m[2] : line.trim()).replace(/\{([^}]*)\}/g, function (all, list) {
      const values = list.split(/[,，]/);
      return values[Math.min(week, values.length - 1)].trim();
    });
  }).filter(Boolean);
}

/** 某一天排定的任務、漏做的任務，以及是否達標 */
function resetDay_(profile, date, tasks, keys) {
  const day = plusDayDiff_(profile.PlanStart, date) + 1;
  const due = tasks.filter(function (t) { return t.StartDate <= date && resetTarget_(t, day, date); });
  const missed = due.filter(function (t) { return !keys[resetKey_(t.ID, date)]; });
  const threshold = Math.ceil(due.length * RESET.PASS_RATE);
  return { due: due, missed: missed, threshold: threshold, passed: due.length > 0 && due.length - missed.length >= threshold };
}

/** 結算過去的一天，回傳要寫入 XpEvents 的內容；當天沒有任務則回傳 null */
function settleReset_(profile, date, tasks, keys) {
  const day = resetDay_(profile, date, tasks, keys);
  const shield = Boolean(keys[resetKey_('shield', date)]);
  if (!day.due.length && !shield) return null;
  const missedXp = day.missed.reduce(function (sum, t) { return sum + Number(t.Xp); }, 0);
  return {
    Amount: profile.HardMode === '1' && !shield && missedXp ? -missedXp * RESET.PENALTY_RATE : 0,
    Status: shield ? 'shield' : day.passed ? 'perfect' : 'miss'
  };
}

function checkResetStart_(value, today) {
  const start = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || isNaN(Date.parse(start)) || plusAddDays_(start, 0) !== start) {
    throw new Error('請選擇開始日期');
  }
  if (start < today || start > plusAddDays_(today, 60)) throw new Error('開始日期必須在今天起 60 天內');
  return start;
}

function startReset_(userId, p, today) {
  const start = checkResetStart_(p.start, today);
  if (!resetTasks_(userId).length) throw new Error('請先新增至少一個任務');
  const profile = getProfile_(userId, today);
  profile.PlanStart = start;
  profile.Goals = RESET.MODE;
  profile.HardMode = '1';
  plusUpdate_('Profiles', profile);
}

function toggleReset_(userId, p, today) {
  if (p.date !== today) throw new Error('日期已更新，請重新整理後再打卡');
  if (!inReset_(getProfile_(userId, today), today)) throw new Error('今天不在 66 天計畫內');
  const task = findResetTask_(userId, p.task);
  const key = resetKey_(task.ID, today);
  const day = plusDayDiff_(getProfile_(userId, today).PlanStart, today) + 1;
  if (!p.done) removeXp_(userId, key);
  else if (!resetTarget_(task, day, today)) throw new Error('今天沒有排定這個任務');
  else {
    addXp_(userId, key, today, Number(task.Xp));
    addStatLogs_(userId, key, today, statEffects_(task.Name, resetLines_(task, day, today), task.Stat));
  }
  syncResetBonus_(userId, today);
}

/** 今天排定的任務全部完成才有全勤獎勵；打卡、新增或刪除任務後都要重算 */
function syncResetBonus_(userId, today) {
  const profile = getProfile_(userId, today);
  if (!inReset_(profile, today)) return;
  const day = resetDay_(profile, today, resetTasks_(userId), resetKeys_(plusRows_('XpEvents', userId)));
  const key = resetKey_('bonus', today);
  if (day.due.length && !day.missed.length) addXp_(userId, key, today, RESET.BONUS_XP);
  else removeXp_(userId, key);
}

function resetTasks_(userId) {
  return plusRows_('ResetTasks', userId).filter(function (t) { return t.Active === '1'; });
}

function findResetTask_(userId, id) {
  const task = resetTasks_(userId).find(function (t) { return t.ID === id; });
  if (!task) throw new Error('找不到這個任務');
  return task;
}

function cleanResetTask_(t) {
  const fields = {
    Icon: plusText_(t && t.icon, 8) || '✨',
    Name: plusText_(t && t.name, 30),
    Xp: Math.round(Number(t && t.xp) || 0),
    Target: plusText_(t && t.target, 600),
    Stat: STATS.TYPES.indexOf(t && t.stat) >= 0 ? t.stat : ''
  };
  if (!fields.Name) throw new Error('請輸入任務名稱');
  if (fields.Xp < 1 || fields.Xp > 100) throw new Error('XP 必須是 1 到 100');
  if (!fields.Target) throw new Error('請輸入每日目標');
  return fields;
}

function addResetTasks_(userId, list, today) {
  plusAppend_('ResetTasks', list.map(function (fields) {
    return Object.assign({ ID: Utilities.getUuid(), LineUserId: userId, StartDate: today, Active: '1' }, fields);
  }));
}

function saveResetTask_(userId, p, today) {
  const fields = cleanResetTask_(p.task);
  if (p.task.id) {
    plusUpdate_('ResetTasks', Object.assign(findResetTask_(userId, p.task.id), fields));
  } else {
    if (resetTasks_(userId).length >= RESET.MAX_TASKS) throw new Error('任務最多 ' + RESET.MAX_TASKS + ' 個');
    addResetTasks_(userId, [fields], today);
  }
  syncResetBonus_(userId, today);
}

/** 每位使用者最多一筆使用中的計畫資訊；沒有時回傳 null */
function resetPlan_(userId) {
  return plusRows_('ResetPlans', userId).find(function (r) { return r.Active === '1'; }) || null;
}

function cleanResetPlan_(p) {
  const list = function (items, count, max, label) {
    const values = (Array.isArray(items) ? items : []).map(function (x) {
      return plusText_(x, max).replace(/\s+/g, ' ');
    });
    if (values.length !== count || values.some(function (x) { return !x; })) throw new Error('計畫需要 ' + count + ' 個' + label);
    return values.join('\n');
  };
  const fields = {
    Name: plusText_(p.name, 30),
    Goal: plusText_(p.goal, 100),
    Stages: list(p.stages, RESET.STAGES.length, 12, '階段'),
    Milestones: list(p.milestones, RESET.WEEKS, 60, '每週里程碑')
  };
  if (!fields.Name || !fields.Goal) throw new Error('請填寫計畫名稱與目標');
  return fields;
}

/** 套用規劃草稿。全部檢查通過才寫入，避免只套用一半 */
function applyPlan_(userId, p, today) {
  const fields = (Array.isArray(p.tasks) ? p.tasks : []).map(cleanResetTask_);
  if (!fields.length) throw new Error('請至少保留一個任務');
  const plan = p.plan ? cleanResetPlan_(p.plan) : null;
  const existing = resetTasks_(userId);
  if (fields.length + (p.replace ? 0 : existing.length) > RESET.MAX_TASKS) throw new Error('任務最多 ' + RESET.MAX_TASKS + ' 個');
  if (p.start) checkResetStart_(p.start, today);
  else if (!isReset_(getProfile_(userId, today))) throw new Error('請選擇開始日期');

  if (p.replace) {
    existing.forEach(function (task) {
      task.Active = '0';
      plusUpdate_('ResetTasks', task);
      removeXp_(userId, resetKey_(task.ID, today));
    });
  }
  // 新計畫取代舊的計畫資訊；整組換成範本時，舊名稱與里程碑也不再適用
  const oldPlan = plan || p.replace ? resetPlan_(userId) : null;
  if (oldPlan) plusUpdate_('ResetPlans', Object.assign(oldPlan, { Active: '0' }));
  if (plan) plusAppend_('ResetPlans', [Object.assign({ ID: Utilities.getUuid(), LineUserId: userId, Active: '1' }, plan)]);
  addResetTasks_(userId, fields, today);
  if (p.start) startReset_(userId, p, today);
  syncResetBonus_(userId, today);
}

function deleteResetTask_(userId, p, today) {
  const task = findResetTask_(userId, p.id);
  if (isReset_(getProfile_(userId, today)) && resetTasks_(userId).length < 2) throw new Error('計畫至少要保留一個任務');
  task.Active = '0';
  plusUpdate_('ResetTasks', task);
  removeXp_(userId, resetKey_(task.ID, today));
  syncResetBonus_(userId, today);
}

/** 免戰：不扣 XP、不中斷連續天數。過去的日子也能補用，但只有今天的可以取消 */
function setShield_(userId, p, today) {
  const date = String(p.date || '');
  const profile = getProfile_(userId, today);
  if (date > today || !inReset_(profile, date)) throw new Error('這一天不能使用免戰');
  const key = resetKey_('shield', date);
  if (!p.on) {
    if (date !== today) throw new Error('只能取消今天的免戰');
    return removeXp_(userId, key);
  }
  const events = plusRows_('XpEvents', userId);
  if (resetKeys_(events)[key]) return;
  if (resetShieldsLeft_(events, profile) < 1) throw new Error('免戰次數已用完');
  addXp_(userId, key, date, 0);
  if (date < today) updateSettled_(events, date, { Amount: 0, Status: 'shield' });
}

/** 補救：取消某一天的扣分；當天是否達標不變 */
function makeupReset_(userId, p, today) {
  const date = String(p.date || '');
  if (date >= today || !inReset_(getProfile_(userId, today), date)) throw new Error('這一天不能補救');
  updateSettled_(plusRows_('XpEvents', userId), date, { Amount: 0 });
  addXp_(userId, resetKey_('makeup', date), date, 0);
}

function updateSettled_(events, date, changes) {
  const row = events.find(function (e) { return e.Key === 'day:' + date; });
  if (!row) throw new Error('這一天還沒有結算');
  plusUpdate_('XpEvents', Object.assign(row, changes));
}

function resetKeys_(events) {
  const keys = {};
  events.forEach(function (e) { keys[e.Key] = true; });
  return keys;
}

function resetShieldsLeft_(events, profile) {
  const used = events.filter(function (e) {
    return e.Key.indexOf('reset:shield:') === 0 && inReset_(profile, e.Date);
  }).length;
  return Math.max(0, RESET.SHIELDS - used);
}

/** 前端需要的 Life Reset 狀態；沒有使用時回傳 null */
function getResetData_(profile, tasks, events, today) {
  if (!isReset_(profile)) return null;
  const start = profile.PlanStart;
  const day = plusDayDiff_(start, today) + 1;
  const shown = Math.min(Math.max(day, 1), PLUS.PLAN_DAYS); // 開始前預告第 1 天
  const date = plusAddDays_(start, shown - 1);
  const keys = resetKeys_(events);
  const settled = {};
  events.forEach(function (e) { if (e.Status) settled[e.Key.slice(4)] = e; });

  const map = [];
  const penalties = [];
  let streak = 0;
  let longest = 0;
  for (let i = 0; i < PLUS.PLAN_DAYS; i++) {
    const d = plusAddDays_(start, i);
    const full = Boolean(keys[resetKey_('bonus', d)]);
    let status = d === today ? 'today' : 'future';
    if (d < today) {
      const row = settled[d];
      status = row ? row.Status : 'rest';
      if (row && Number(row.Amount) < 0) penalties.push({ date: d, amount: Number(row.Amount) });
    } else if (d === today) {
      if (keys[resetKey_('shield', d)]) status = 'shield';
      else if (resetDay_(profile, d, tasks, keys).passed) status = 'perfect';
    }
    if (status === 'perfect') streak++;
    if (status === 'miss') streak = 0;
    longest = Math.max(longest, streak);
    map.push(status === 'perfect' && full ? 'full' : status);
  }

  const current = resetDay_(profile, date, tasks, keys);
  const week = Math.floor((shown - 1) / 7) + 1;
  const plan = resetPlan_(profile.LineUserId);
  const stages = plan ? plan.Stages.split('\n') : RESET.STAGES;
  return {
    start: start,
    day: day,
    date: date,
    week: week,
    stage: stages[Math.floor((week - 1) / RESET.STAGE_WEEKS)],
    plan: plan && { name: plan.Name, goal: plan.Goal, stages: stages, milestones: plan.Milestones.split('\n') },
    active: inReset_(profile, today),
    tasks: current.due.map(function (t) {
      return {
        id: t.ID, icon: t.Icon, name: t.Name, xp: Number(t.Xp),
        stats: Object.keys(statEffects_(t.Name, resetLines_(t, shown, date), t.Stat)),
        target: resetTarget_(t, shown, date), done: Boolean(keys[resetKey_(t.ID, date)])
      };
    }),
    bonus: RESET.BONUS_XP,
    threshold: current.threshold,
    streak: streak,
    longest: longest,
    shieldsLeft: resetShieldsLeft_(events, profile),
    shieldToday: Boolean(keys[resetKey_('shield', today)]),
    map: map,
    penalties: penalties
  };
}
