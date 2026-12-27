/**
 * TimeBoard 擴充：習慣、XP、66 天計畫、健康紀錄，以及 LINE 登入驗證。
 * 與主程式放在同一個 Apps Script 專案。所需工作表會在第一次使用時自動建立。
 * 部署步驟見 apps-script/README.md。
 */
const PLUS = {
  LINE_CHANNEL_ID: '2011127663', // LIFF ID「-」前面的數字
  TIME_ZONE: 'Asia/Taipei',
  HABIT_XP: 10,
  MISS_PENALTY: 5,
  MAX_HABITS: 20,
  PLAN_DAYS: 66,
  PARTNERS: ['火絨', '雪絨', '葉芽', '影兔', '水凝'], // 順序與 plus.js 的 PARTNERS 相同
  SHEETS: {
    Habits: ['ID', 'LineUserId', 'Name', 'Icon', 'Days', 'StartDate', 'Active'],
    XpEvents: ['LineUserId', 'Key', 'Date', 'Amount', 'Status', 'Partner'],
    Profiles: ['LineUserId', 'PlanStart', 'HardMode', 'SettledTo', 'Goals', 'Partner', 'Starter'],
    HealthLogs: ['ID', 'LineUserId', 'Date', 'Type', 'Amount', 'Label'],
    ResetTasks: ['ID', 'LineUserId', 'Icon', 'Name', 'Xp', 'Target', 'StartDate', 'Active', 'Stat'],
    ResetPlans: ['ID', 'LineUserId', 'Name', 'Goal', 'Stages', 'Milestones', 'Active'],
    StatProfiles: ['LineUserId', 'Since', 'Date', 'Age', 'Sex', 'Measured', 'voBase', 'vo', 'pushBase', 'push',
      'LangName', 'lang', 'ProName', 'ProTarget', 'pro'],
    StatLogs: ['LineUserId', 'Key', 'Date', 'Stat', 'Amount'],
    // 給人看的紀錄：每位夥伴每天一列
    戰鬥紀錄: ['日期', '計畫天數', '夥伴', '等級', '夥伴 XP', '達標率', '攻擊力', '敵人血量', '累計擊敗', 'LineUserId']
  }
};

/** 所有前端請求的入口：先向 LINE 驗證身分，再執行。前端自報的 userId 一律不採信。 */
function handlePlusApi_(payload) {
  const userId = verifyLineUser_(payload.accessToken);
  if (!userId) {
    return corsJsonOutput_({ ok: false, code: 'AUTH', error: 'LINE 登入已失效，請重新開啟 TimeBoard' });
  }
  payload.userId = userId;
  payload.lineUserId = userId;

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const today = plusToday_();
    settleDays_(userId, today);

    const action = PLUS_ACTIONS[payload.action];
    if (action) {
      action(userId, payload, today);
      return corsJsonOutput_({ ok: true, plus: getPlusData_(userId, today) });
    }
    if (payload.action === 'getAppData') {
      archiveExpiredNotes_(userId);
      return corsJsonOutput_({
        ok: true,
        notes: getNotes_(userId, { includeArchived: false }),
        tags: getTags_(userId),
        plus: getPlusData_(userId, today)
      });
    }
    const output = handleLiffApi_(payload);
    if (payload.action === 'toggleComplete') {
      const note = findNote_(userId, payload.id);
      if (note) syncNoteXp_(note);
    }
    return output;
  } catch (err) {
    console.error(err.stack || err);
    return corsJsonOutput_({ ok: false, error: err.message || String(err) });
  } finally {
    lock.releaseLock();
  }
}

const PLUS_ACTIONS = {
  saveHabit: function (userId, p, today) {
    const fields = cleanHabit_(p.habit);
    if (p.habit.id) {
      const row = findHabit_(userId, p.habit.id);
      plusUpdate_('Habits', Object.assign(row, fields));
    } else {
      addHabits_(userId, [fields], today);
    }
  },

  deleteHabit: function (userId, p, today) {
    const row = findHabit_(userId, p.id);
    row.Active = '0';
    plusUpdate_('Habits', row);
    removeXp_(userId, habitKey_(row.ID, today));
  },

  toggleHabit: function (userId, p, today) {
    const habit = findHabit_(userId, p.id);
    // 畫面若停留到隔天，避免把昨天的打卡算進今天
    if (p.date !== today) throw new Error('日期已更新，請重新整理後再打卡');
    if (!isScheduled_(habit, today)) throw new Error('今天沒有排定這個習慣');
    const key = habitKey_(habit.ID, today);
    if (p.done) {
      addXp_(userId, key, today, PLUS.HABIT_XP);
      addStatLogs_(userId, key, today, statEffects_(habit.Name, [habit.Name], ''));
    } else {
      removeXp_(userId, key);
    }
  },

  /** 開始（或重新開始）66 天計畫，以新清單取代目前的習慣；XP 與歷史保留 */
  startPlan: function (userId, p, today) {
    const habits = (p.habits || []).map(cleanHabit_);
    if (!habits.length) throw new Error('請至少選擇一個習慣');
    if (habits.length > PLUS.MAX_HABITS) throw new Error('習慣最多 ' + PLUS.MAX_HABITS + ' 個');
    activeHabits_(userId).forEach(function (row) {
      row.Active = '0';
      plusUpdate_('Habits', row);
      removeXp_(userId, habitKey_(row.ID, today));
    });
    addHabits_(userId, habits, today);
    const profile = getProfile_(userId, today);
    profile.PlanStart = today;
    profile.Goals = plusText_((p.goals || []).join(','), 100);
    plusUpdate_('Profiles', profile);
  },

  setHardMode: function (userId, p, today) {
    const profile = getProfile_(userId, today);
    profile.HardMode = p.on ? '1' : '0';
    plusUpdate_('Profiles', profile);
  },

  /** 換夥伴：之後的 XP 都給新夥伴。第一次更換時，至今的 XP 全部留給原本的夥伴（Starter） */
  setPartner: function (userId, p, today) {
    const valid = function (n) { return Number.isInteger(n) && n >= 0 && n < PLUS.PARTNERS.length; };
    if (!valid(p.partner)) throw new Error('找不到這個夥伴');
    const profile = getProfile_(userId, today);
    if (!profile.Starter) profile.Starter = String(valid(p.starter) ? p.starter : p.partner);
    profile.Partner = String(p.partner);
    plusUpdate_('Profiles', profile);
  },

  /** 戰鬥數值由 plus.js 計算，這裡只檢查範圍並記錄；不影響 XP */
  saveBattle: function (userId, p, today) {
    const name = Number.isInteger(p.partner) && PLUS.PARTNERS[p.partner];
    if (!name) throw new Error('找不到這個夥伴');
    const number = function (value, max) {
      if (typeof value !== 'number' || !(value >= 0 && value <= max)) throw new Error('戰鬥數值不正確');
      return Math.round(value);
    };
    const fields = {
      等級: number(p.level, 1000), '夥伴 XP': number(p.xp, 1e9), 攻擊力: number(p.atk, 1e15), 敵人血量: number(p.foeHp, 1e15),
      達標率: p.rate === null ? '' : number(p.rate, 100) + '%',
      累計擊敗: Math.max(number(p.kills, 1e12), battleKills_(userId)) // 多台裝置取最大值
    };
    const profile = getProfile_(userId, today);
    const day = profile.PlanStart ? plusDayDiff_(profile.PlanStart, today) + 1 : 0;
    fields['計畫天數'] = day >= 1 && day <= PLUS.PLAN_DAYS ? day : '';
    const row = plusRows_('戰鬥紀錄', userId).find(function (r) { return r['日期'] === today && r['夥伴'] === name; });
    if (row) plusUpdate_('戰鬥紀錄', Object.assign(row, fields));
    else plusAppend_('戰鬥紀錄', [Object.assign({ LineUserId: userId, 日期: today, 夥伴: name }, fields)]);
  },

  // Life Reset，見 Reset.gs
  startReset: function (userId, p, today) { startReset_(userId, p, today); },
  saveResetTask: function (userId, p, today) { saveResetTask_(userId, p, today); },
  deleteResetTask: function (userId, p, today) { deleteResetTask_(userId, p, today); },
  applyPlan: function (userId, p, today) { applyPlan_(userId, p, today); },
  toggleReset: function (userId, p, today) { toggleReset_(userId, p, today); },
  setShield: function (userId, p, today) { setShield_(userId, p, today); },
  makeupReset: function (userId, p, today) { makeupReset_(userId, p, today); },

  // 能力狀態，見 Stats.gs
  saveStats: function (userId, p, today) { saveStats_(userId, p, today); },

  addHealth: function (userId, p, today) {
    const study = { focus: 1440, pro: 1440, lang: 1440, read: 2000 }; // 會累積到能力狀態
    const limits = Object.assign({ water: 5000, exercise: 1440, meal: 10000 }, study);
    if (typeof limits[p.type] !== 'number') throw new Error('未知的紀錄類型');
    const amount = Math.round(Number(p.amount) || 0);
    if (amount < 0 || amount > limits[p.type]) throw new Error('數值超出範圍');
    const label = plusText_(p.label, 50);
    if (!amount && !(p.type === 'meal' && label)) throw new Error('請輸入數值');
    const id = Utilities.getUuid();
    plusAppend_('HealthLogs', [{
      ID: id, LineUserId: userId, Date: today, Type: p.type, Amount: amount, Label: label
    }]);
    if (study[p.type]) addStatLogs_(userId, 'log:' + id, today, studyEffects_(p.type, amount));
  },

  deleteHealth: function (userId, p) {
    const row = plusRows_('HealthLogs', userId).find(function (r) { return r.ID === p.id; });
    if (!row) return;
    plusSheet_('HealthLogs').deleteRow(row._row);
    removeStatLogs_(userId, 'log:' + row.ID);
  }
};

/** 回傳前端需要的全部狀態 */
function getPlusData_(userId, today) {
  const profile = getProfile_(userId, today);
  const events = plusRows_('XpEvents', userId);
  const keys = {};
  const partnerXp = Array(PLUS.PARTNERS.length).fill(0);
  events.forEach(function (e) {
    keys[e.Key] = true;
    // 還沒換過夥伴時的 XP 沒有標記，屬於原本的夥伴
    const i = Number(e.Partner || profile.Starter || 0);
    partnerXp[i] = Math.max(0, partnerXp[i] + Number(e.Amount));
  });

  const habits = activeHabits_(userId).map(function (h) {
    return {
      id: h.ID, name: h.Name, icon: h.Icon, days: h.Days.slice(1),
      scheduled: isScheduled_(h, today), done: Boolean(keys[habitKey_(h.ID, today)])
    };
  });

  const weekStart = plusAddDays_(today, -6);
  const health = plusRows_('HealthLogs', userId)
    .filter(function (r) { return r.Date >= weekStart && r.Date <= today; })
    .map(function (r) {
      return { id: r.ID, date: r.Date, type: r.Type, amount: Number(r.Amount), label: r.Label };
    });

  const resetTasks = resetTasks_(userId);
  const reset = getResetData_(profile, resetTasks, events, today);
  return {
    today: today,
    xp: partnerXp.reduce(function (sum, n) { return sum + n; }, 0),
    partner: profile.Partner === '' ? null : Number(profile.Partner), // null：還沒換過夥伴
    partnerXp: partnerXp,
    streak: reset && reset.active ? reset.streak : streak_(events, habits),
    reset: reset,
    stats: getStats_(userId, today),
    resetTasks: resetTasks.map(function (t) {
      return { id: t.ID, icon: t.Icon, name: t.Name, xp: Number(t.Xp), target: t.Target, stat: t.Stat };
    }),
    hardMode: profile.HardMode === '1',
    planStart: profile.PlanStart,
    planDay: profile.PlanStart ? plusDayDiff_(profile.PlanStart, today) + 1 : 0,
    planDays: PLUS.PLAN_DAYS,
    battleKills: battleKills_(userId),
    habits: habits,
    health: health
  };
}

function battleKills_(userId) {
  return plusRows_('戰鬥紀錄', userId).reduce(function (max, r) { return Math.max(max, Number(r['累計擊敗']) || 0); }, 0);
}

/** 連續天數：沒有排定習慣的日子略過；今天全部完成才加上今天 */
function streak_(events, habits) {
  const days = events.filter(function (e) { return e.Status; })
    .sort(function (a, b) { return a.Date < b.Date ? 1 : -1; });
  const due = habits.filter(function (h) { return h.scheduled; });
  let count = due.length && due.every(function (h) { return h.done; }) ? 1 : 0;
  for (let i = 0; i < days.length && days[i].Status !== 'miss'; i++) {
    if (days[i].Status === 'perfect') count++;
  }
  return count;
}

/** 結算到昨天為止尚未結算的日子。結果寫死，之後編輯習慣不會改變歷史 */
function settleDays_(userId, today) {
  const profile = getProfile_(userId, today);
  const yesterday = plusAddDays_(today, -1);
  if (profile.SettledTo >= yesterday) return;

  const habits = activeHabits_(userId);
  const keys = {};
  plusRows_('XpEvents', userId).forEach(function (e) { keys[e.Key] = true; });
  const resetTasks = isReset_(profile) ? resetTasks_(userId) : [];
  const rows = [];
  for (let d = plusAddDays_(profile.SettledTo, 1); d <= yesterday; d = plusAddDays_(d, 1)) {
    if (keys['day:' + d]) continue;
    if (inReset_(profile, d)) {
      const settled = settleReset_(profile, d, resetTasks, keys);
      if (settled) rows.push(Object.assign({ LineUserId: userId, Key: 'day:' + d, Date: d, Partner: profile.Partner }, settled));
      continue;
    }
    const due = habits.filter(function (h) { return isScheduled_(h, d); });
    if (!due.length) continue;
    const missed = due.filter(function (h) { return !keys[habitKey_(h.ID, d)]; }).length;
    rows.push({
      LineUserId: userId, Key: 'day:' + d, Date: d,
      Amount: missed && profile.HardMode === '1' ? -PLUS.MISS_PENALTY * missed : 0,
      Status: missed ? 'miss' : 'perfect', Partner: profile.Partner
    });
  }
  plusAppend_('XpEvents', rows);
  profile.SettledTo = yesterday;
  plusUpdate_('Profiles', profile);
}

/** 便條完成得到 1–10 XP；取消完成則扣回。LINE 指令完成時也會呼叫 */
function syncNoteXp_(note) {
  const key = 'note:' + note.ID;
  if (!note.Completed) return removeXp_(note.LineUserId, key);
  const score = calculateTotalScore_(
    Number(note.SubjectiveScore) || 3,
    calculateT_(note.DueAt ? new Date(note.DueAt) : null),
    Number(note.CostScore) || 1
  );
  addXp_(note.LineUserId, key, plusToday_(), score);
}

/** XP 給當下的夥伴 */
function addXp_(userId, key, date, amount) {
  const exists = plusRows_('XpEvents', userId).some(function (e) { return e.Key === key; });
  if (exists) return;
  const profile = plusRows_('Profiles', userId)[0];
  plusAppend_('XpEvents', [{
    LineUserId: userId, Key: key, Date: date, Amount: amount, Status: '', Partner: profile ? profile.Partner : ''
  }]);
}

function removeXp_(userId, key) {
  if (/^(habit:|reset:(?!bonus:|shield:|makeup:))/.test(key)) removeStatLogs_(userId, key);
  const row = plusRows_('XpEvents', userId).find(function (e) { return e.Key === key; });
  if (row) plusSheet_('XpEvents').deleteRow(row._row);
}

function habitKey_(id, date) { return 'habit:' + id + ':' + date; }

function activeHabits_(userId) {
  return plusRows_('Habits', userId).filter(function (h) { return h.Active === '1'; });
}

function findHabit_(userId, id) {
  const row = activeHabits_(userId).find(function (h) { return h.ID === id; });
  if (!row) throw new Error('找不到這個習慣');
  return row;
}

function addHabits_(userId, habits, today) {
  if (activeHabits_(userId).length + habits.length > PLUS.MAX_HABITS) {
    throw new Error('習慣最多 ' + PLUS.MAX_HABITS + ' 個');
  }
  plusAppend_('Habits', habits.map(function (h) {
    return Object.assign({ ID: Utilities.getUuid(), LineUserId: userId, StartDate: today, Active: '1' }, h);
  }));
}

function cleanHabit_(h) {
  const name = plusText_(h && h.name, 60);
  if (!name) throw new Error('請輸入習慣名稱');
  const days = '0123456'.split('').filter(function (d) { return String(h.days || '').indexOf(d) >= 0; }).join('');
  if (!days) throw new Error('請至少選擇一天');
  // 前面加 d，避免試算表把 0123456 當成數字
  return { Name: name, Icon: plusText_(h.icon, 8) || '✨', Days: 'd' + days };
}

function isScheduled_(habit, date) {
  return habit.StartDate <= date && habit.Days.indexOf(String(new Date(date + 'T00:00:00Z').getUTCDay())) > 0;
}

function getProfile_(userId, today) {
  const row = plusRows_('Profiles', userId)[0];
  if (row) return row;
  plusAppend_('Profiles', [{
    LineUserId: userId, PlanStart: '', HardMode: '0', SettledTo: plusAddDays_(today, -1), Goals: ''
  }]);
  return plusRows_('Profiles', userId)[0];
}

/** 用 LINE access token 換回真正的 userId；確認 token 屬於本服務。結果快取 10 分鐘 */
function verifyLineUser_(token) {
  if (!token) return '';
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(token));
  const cacheKey = 'line:' + Utilities.base64Encode(digest);
  const cache = CacheService.getScriptCache();
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const check = UrlFetchApp.fetch(
    'https://api.line.me/oauth2/v2.1/verify?access_token=' + encodeURIComponent(token),
    { muteHttpExceptions: true }
  );
  if (check.getResponseCode() !== 200) return '';
  const info = JSON.parse(check.getContentText());
  if (String(info.client_id) !== PLUS.LINE_CHANNEL_ID || !(info.expires_in > 0)) return '';

  const res = UrlFetchApp.fetch('https://api.line.me/v2/profile', {
    headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) return '';
  const userId = JSON.parse(res.getContentText()).userId || '';
  if (userId) cache.put(cacheKey, userId, Math.min(600, info.expires_in));
  return userId;
}

/* ---------- 工作表存取 ---------- */

function plusSheet_(name) {
  const book = getSheet_().getParent();
  let sheet = book.getSheetByName(name);
  if (!sheet) {
    const headers = PLUS.SHEETS[name];
    sheet = book.insertSheet(name);
    // 全部存成純文字，避免日期與數字被自動轉換
    sheet.getRange(1, 1, sheet.getMaxRows(), headers.length).setNumberFormat('@');
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function plusRows_(name, userId) {
  const headers = PLUS.SHEETS[name];
  const sheet = plusSheet_(name);
  const count = sheet.getLastRow() - 1;
  if (count < 1) return [];
  return sheet.getRange(2, 1, count, headers.length).getDisplayValues().map(function (row, i) {
    const obj = { _row: i + 2 };
    headers.forEach(function (h, col) { obj[h] = row[col]; });
    return obj;
  }).filter(function (obj) { return obj.LineUserId === String(userId); });
}

function plusValues_(name, obj) {
  return PLUS.SHEETS[name].map(function (h) { return obj[h] === undefined ? '' : String(obj[h]); });
}

function plusAppend_(name, objects) {
  if (!objects.length) return;
  const sheet = plusSheet_(name);
  const start = sheet.getLastRow() + 1;
  const missing = start + objects.length - 1 - sheet.getMaxRows();
  if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing + 200);
  sheet.getRange(start, 1, objects.length, PLUS.SHEETS[name].length)
    .setNumberFormat('@')
    .setValues(objects.map(function (o) { return plusValues_(name, o); }));
}

function plusUpdate_(name, obj) {
  plusSheet_(name).getRange(obj._row, 1, 1, PLUS.SHEETS[name].length).setValues([plusValues_(name, obj)]);
}

/** 去除開頭的 = + ' ，避免被試算表當成公式 */
function plusText_(value, max) {
  return String(value === undefined || value === null ? '' : value).trim().replace(/^[=+']+/, '').slice(0, max);
}

/* ---------- LINE 晨報（由主程式的 sendDailyMorningBriefing 呼叫） ---------- */

/** 用過計畫或習慣的所有使用者，包含沒有便條的人 */
function plusUserIds_() {
  const sheet = plusSheet_('Profiles');
  const count = sheet.getLastRow() - 1;
  return count < 1 ? [] : sheet.getRange(2, 1, count, 1).getDisplayValues().map(function (row) { return row[0]; });
}

/** 這位使用者今天的任務與習慣；沒有時回傳空字串。只讀取，不結算 */
function todayTasksText_(userId) {
  try {
    const today = plusToday_();
    const profile = plusRows_('Profiles', userId)[0];
    const reset = profile && getResetData_(profile, resetTasks_(userId), plusRows_('XpEvents', userId), today);
    const parts = [];
    if (reset && reset.active && reset.tasks.length) {
      const lines = ['⚔️ 今日任務｜Day ' + reset.day + ' / ' + PLUS.PLAN_DAYS + '・' + reset.stage + '階段'];
      if (reset.plan) lines.push('🚩 本週里程碑：' + reset.plan.milestones[reset.week - 1]);
      reset.tasks.forEach(function (t) {
        lines.push('\n' + t.icon + ' ' + t.name + '（+' + t.xp + ' XP）\n' + t.target);
      });
      lines.push('\n完成 ' + reset.threshold + ' 項即達標，全部完成再加 ' + reset.bonus + ' XP。');
      parts.push(lines.join('\n'));
    }
    const habits = activeHabits_(userId).filter(function (h) { return isScheduled_(h, today); });
    if (habits.length) {
      parts.push('🔁 今日習慣\n' + habits.map(function (h) { return h.Icon + ' ' + h.Name; }).join('\n'));
    }
    return parts.join('\n\n').slice(0, 3500); // LINE 單則上限 5000 字，保留空間給便條
  } catch (err) {
    console.error(err.stack || err); // 任務讀取失敗時，便條晨報仍要照常發送
    return '';
  }
}

/* ---------- 日期（一律 yyyy-MM-dd，台灣時間午夜換日） ---------- */

function plusToday_() { return Utilities.formatDate(new Date(), PLUS.TIME_ZONE, 'yyyy-MM-dd'); }

function plusAddDays_(date, n) {
  return new Date(Date.parse(date + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
}

function plusDayDiff_(from, to) { return Math.round((Date.parse(to) - Date.parse(from)) / 86400000); }
