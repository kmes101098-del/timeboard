/**
 * 能力狀態：依完成的任務估算健康（心肺、肌力）與智力（語言、專業、專注、閱讀）。
 * 與 Habits.gs、Reset.gs 放在同一個專案。數值是依一般研究推估，不是檢測結果，可隨時填入實測校正。
 *
 * StatLogs：每完成一項任務或習慣記一筆訓練量。單位依能力而定：
 *   vo 相當於跑步的分鐘數、push 相當於伏地挺身的次數、lang／pro／focus 小時、read 頁
 * StatProfiles：每人一筆，記錄 Date 當天開始前的數值；之後的數值由 StatLogs 逐日推算。
 */
const STATS = {
  // 成長：每次訓練讓「距離上限的差距」縮小一點，所以越練越慢。退化：停練超過 grace 天才開始，逐漸趨近 floor
  // vo：平均每週 3 次、每次約 30 分鐘，10 週約 +5 mL/kg/min（Milanović 2015 平均 +4.9）；停練 4 週約 -4% 到 -6%（Mujika & Padilla）
  // push：每週 3 次、每次約 50 下，8 週約 +40%（保守估計）；肌力停練約 3–4 週內大致維持，之後才下降
  MODELS: {
    vo: { room: 0.2, rate: 0.0238, unit: 30, maxDose: 2, grace: 10, decay: 0.02, floor: 0.88 },
    push: { room: 1, rate: 0.02, unit: 50, maxDose: 1.5, grace: 21, decay: 0.015, floor: 0.8 },
    // 知識以累積時數計算：直接相加，久未接觸才慢慢遺忘
    lang: { hours: true, maxDose: 8, grace: 30, decay: 0.0005, floor: 0.6 },
    pro: { hours: true, maxDose: 8, grace: 14, decay: 0.003, floor: 0.5 }
  },
  MIN_DOSE: 0.2, // 低於這個量的訓練不足以維持能力，不重新計算停練天數
  // FRIEND 資料庫（Kaminsky 2015）跑步機 VO2max 的第 5、10、25、50、75、90、95 百分位，20 歲起每 10 歲一列
  VO_PERCENTILES: [5, 10, 25, 50, 75, 90, 95],
  VO: {
    M: [[29.0, 32.1, 40.1, 48.0, 55.2, 61.8, 66.3], [27.2, 30.2, 35.9, 42.4, 49.2, 56.5, 59.8], [24.2, 26.8, 31.9, 37.8, 45.0, 52.1, 55.6],
      [20.9, 22.8, 27.1, 32.6, 39.7, 45.6, 50.7], [17.4, 19.8, 23.7, 28.2, 34.5, 40.3, 43.0], [16.3, 17.1, 20.4, 24.4, 30.4, 36.6, 39.7]],
    F: [[21.7, 23.9, 30.5, 37.6, 44.7, 51.3, 56.0], [19.0, 20.9, 25.3, 30.2, 36.1, 41.4, 45.8], [17.0, 18.8, 22.1, 26.7, 32.4, 38.4, 41.7],
      [16.0, 17.3, 19.9, 23.4, 27.6, 32.0, 35.9], [13.4, 14.6, 17.2, 20.0, 23.8, 27.0, 29.4], [13.1, 13.6, 15.6, 18.3, 20.8, 23.1, 24.1]]
  },
  // 標準伏地挺身「平均、平均以上、良好、優秀」的最低次數（Topend Sports 彙整），20 歲起每 10 歲一列
  PUSH: {
    M: [[17, 30, 39, 48], [13, 25, 34, 42], [11, 21, 28, 35], [9, 18, 25, 32], [6, 17, 24, 31]],
    F: [[9, 14, 24, 33], [7, 13, 21, 29], [5, 10, 15, 21], [4, 9, 13, 17], [3, 6, 10, 13]]
  },
  PUSH_LABELS: ['低於平均', '平均', '平均以上', '良好', '優秀'],
  // Cambridge English 建議的累積學習時數
  CEFR: [['A0', 0], ['A1', 95], ['A2', 190], ['B1', 375], ['B2', 550], ['C1', 750], ['C2', 1100]],
  TYPES: ['vo', 'push', 'lang', 'pro', 'focus', 'read', 'none'],
  // 由上往下比對，先符合的優先
  KEYWORDS: [
    ['lang', /英文|英語|日文|日語|韓文|韓語|法文|德文|西班牙文|外語|語言|單字|文法|聽力|口說|多益|雅思|托福|TOEIC|IELTS|TOEFL|JLPT/i],
    ['read', /閱讀|讀書|看書|\d\s*頁/],
    ['pro', /證照|題庫|考古題|\d\s*題|課程|程式|專業|複習|念書|讀書會|學習|作業|論文/],
    ['push', /伏地挺身|深蹲|棒式|核心|重訓|肌力|引體|臥推|硬舉|啞鈴|槓鈴|捲腹|仰臥起坐|臀橋|弓箭步|波比/],
    ['vo', /跑|快走|走路|健走|散步|步行|騎車|單車|腳踏車|飛輪|游泳|跳繩|有氧|間歇|心肺|登山|爬山|球|公里|km|\d\s*步|運動/i]
  ]
};

/* ---------- 任務文字 → 訓練量 ---------- */

function statType_(text) {
  const hit = STATS.KEYWORDS.find(function (k) { return k[1].test(text); });
  return hit ? hit[0] : '';
}

/** lines 是當天要做的各項內容；chosen 是使用者或 AI 指定的能力，空白代表自動判斷。回傳 { 能力: 訓練量 } */
function statEffects_(name, lines, chosen) {
  const effects = {};
  if (chosen === 'none') return effects;
  const add = function (type, amount) {
    if (amount > 0) effects[type] = Math.round(((effects[type] || 0) + amount) * 100) / 100;
  };
  lines.forEach(function (text) {
    const line = statMainPart_(text);
    // 恢復性的伸展和補水不算訓練，即使任務名稱是體能
    const rest = /伸展|拉筋|休息|恢復|瑜伽/.test(line) || /補給|補水/.test(name);
    const focus = /番茄|專注/.test(name + line);
    const type = chosen || (rest ? '' : statType_(line) || statType_(name)) || (focus ? 'focus' : '');
    if (!type) return;
    add(type, statAmount_(type, line, name));
    // 專注完成的讀書時間，同時累積專注時數
    if (focus && (type === 'lang' || type === 'pro')) add('focus', statAmount_('focus', line, name));
  });
  return effects;
}

/** 去掉備案說明，例如「；下雨改原地跑」「（不適改伸展）」，只留原本要做的內容 */
function statMainPart_(line) {
  const backup = /改(?!善|進)|若|如果|不適/;
  const main = line.replace(/（[^）]*）|\([^)]*\)/g, function (note) { return backup.test(note) ? '' : note; })
    .split(/[；;]/).filter(function (part) { return !backup.test(part); }).join('；');
  return main.trim() ? main : line;
}

function statAmount_(type, line, name) {
  const num = function (pattern) {
    const m = line.match(new RegExp('(\\d+(?:\\.\\d+)?)\\s*' + pattern, 'i'));
    return m ? Number(m[1]) : 0;
  };
  const sets = num('組') || 1;
  const minutes = num('(?:分鐘|分(?!之)|min)') + num('(?:小時|hr)') * 60 + num('(?:個|顆)?\\s*番茄') * 25;

  if (type === 'read') return num('頁') || minutes / 1.5 || 10;
  if (type === 'lang' || type === 'pro' || type === 'focus') {
    // 沒寫時間時：一題約 1.5 分鐘、一個單字約 0.5 分鐘，都沒有就以 15 分鐘計
    return (minutes * sets || num('題') * 1.5 || num('個?\\s*(?:單字|字)') * 0.5 || 15) / 60;
  }
  const text = statType_(line) === type ? line : name + line;
  if (type === 'vo') {
    const walk = !/跑/.test(text) && /走|散步|步行|\d\s*步/.test(text);
    const intensity = walk ? (/快走|健走/.test(text) ? 0.6 : 0.4) : /跑走|走跑/.test(text) ? 0.8 : /運動|球/.test(text) ? 0.7 : 1;
    const km = num('(?:公里|km|k(?![a-z]))');
    const pace = walk ? 12 : /騎|單車|腳踏車|飛輪/.test(text) ? 3 : 6.5; // 每公里分鐘數
    return (minutes * sets || km * pace || num('步') / 100 || 15) * intensity;
  }
  // 肌力：上肢動作直接對應伏地挺身，下肢與核心以一半計；「各 35 下」代表每個動作都做
  const upper = (text.match(/伏地挺身|引體|臥推|肩推|啞鈴|槓鈴|重訓|肌力/g) || []).length;
  const other = (text.match(/深蹲|棒式|核心|硬舉|捲腹|仰臥起坐|臀橋|弓箭步|波比/g) || []).length;
  const factor = /各/.test(line) ? upper + other * 0.5 : upper ? 1 : 0.5;
  return (num('(?:下|次|回)') * sets || num('秒') * sets / 3 || minutes * 2 || 20) * (factor || 1);
}

/* ---------- 逐日推算 ---------- */

/**
 * 從 start 當天開始前的 value 推算到 today。doses 是 { 日期: 訓練量 }，包含 start 之前的紀錄以判斷停練天數。
 * 今天還沒過完，所以今天沒訓練不算停練。
 */
function statSimulate_(model, base, value, start, since, today, doses) {
  const unit = model.unit || 1;
  const past = Object.keys(doses).filter(function (d) { return d < start && doses[d] / unit >= STATS.MIN_DOSE; }).sort();
  const last = past.length && past[past.length - 1] > since ? past[past.length - 1] : since;
  let idle = Math.max(0, plusDayDiff_(last, start) - 1);
  let peak = value; // 時數型：遺忘的下限以曾經累積的量計算
  let before = value;
  const top = base * (1 + model.room);
  for (let d = start; d <= today; d = plusAddDays_(d, 1)) {
    if (d === today) before = value;
    const dose = Math.min(model.maxDose, (doses[d] || 0) / unit);
    if (dose > 0) {
      value += model.hours ? dose : Math.max(0, top - value) * (1 - Math.exp(-model.rate * dose));
      peak = Math.max(peak, value);
    }
    if (dose >= (model.hours ? 0.1 : STATS.MIN_DOSE)) { idle = 0; continue; }
    if (d === today) continue;
    idle++;
    const floor = (model.hours ? peak : base) * model.floor;
    if (idle > model.grace && value > floor) value = floor + (value - floor) * (1 - model.decay);
  }
  return { value: value, gain: value - before, idle: idle, grace: model.grace };
}

function statRow_(table, age) { return table[Math.min(table.length - 1, Math.max(0, Math.floor(age / 10) - 2))]; }

/** 依年齡與性別取同齡數據；沒有填性別時取男女平均 */
function statNorm_(table, profile) {
  const age = Number(profile.Age);
  if (table[profile.Sex]) return statRow_(table[profile.Sex], age);
  const f = statRow_(table.F, age);
  return statRow_(table.M, age).map(function (x, i) { return (x + f[i]) / 2; });
}

function statAverages_(profile) {
  const push = statNorm_(STATS.PUSH, profile);
  return { vo: statNorm_(STATS.VO, profile)[3], push: Math.floor((push[0] + push[1] - 1) / 2) };
}

function statPercentile_(value, row) {
  const p = STATS.VO_PERCENTILES;
  if (value <= row[0]) return 5;
  for (let i = 1; i < row.length; i++) {
    if (value <= row[i]) return Math.round(p[i - 1] + (p[i] - p[i - 1]) * (value - row[i - 1]) / (row[i] - row[i - 1]));
  }
  return 95;
}

function statCompute_(profile, logs, today) {
  const result = {};
  Object.keys(STATS.MODELS).forEach(function (type) {
    const doses = {};
    logs.forEach(function (l) { if (l.Stat === type) doses[l.Date] = (doses[l.Date] || 0) + Number(l.Amount); });
    result[type] = statSimulate_(STATS.MODELS[type], Number(profile[type + 'Base']) || 0, Number(profile[type]) || 0,
      profile.Date, profile.Since, today, doses);
  });
  return result;
}

function statProfile_(userId) { return plusRows_('StatProfiles', userId)[0] || null; }

/** 前端需要的能力狀態；還沒設定時 ready 為 false */
function getStats_(userId, today) {
  const profile = statProfile_(userId);
  if (!profile) return { ready: false };
  const logs = plusRows_('StatLogs', userId);
  const now = statCompute_(profile, logs, today);
  const round = function (x, digits) { return Number(x.toFixed(digits)); };
  const pack = function (type, extra) {
    const s = now[type];
    // 剩幾天開始下降；0 代表已經在下降
    return Object.assign({ value: round(s.value, 2), gain: round(s.gain, 2), daysLeft: Math.max(0, s.grace - s.idle) }, extra);
  };
  const monthStart = plusAddDays_(today, -29);
  const month = function (type) {
    const sum = function (from) {
      return round(logs.reduce(function (n, l) { return l.Stat === type && l.Date >= from && l.Date <= today ? n + Number(l.Amount) : n; }, 0), 1);
    };
    return { value: sum(monthStart), gain: sum(today) };
  };

  const pushRow = statNorm_(STATS.PUSH, profile);
  const reps = Math.floor(now.push.value + 0.001);
  const level = STATS.CEFR.reduce(function (n, c, i) { return now.lang.value >= c[1] - 0.001 ? i : n; }, 0);
  const next = STATS.CEFR[level + 1];
  const measured = profile.Measured.split(',');
  return {
    ready: true,
    age: Number(profile.Age), sex: profile.Sex,
    vo: pack('vo', { percentile: statPercentile_(now.vo.value, statNorm_(STATS.VO, profile)), measured: measured.indexOf('vo') >= 0 }),
    push: pack('push', {
      label: STATS.PUSH_LABELS[pushRow.filter(function (x) { return reps >= x; }).length],
      progress: round(Math.min(1, now.push.value / pushRow[3]), 3), measured: measured.indexOf('push') >= 0
    }),
    lang: pack('lang', {
      name: profile.LangName, level: STATS.CEFR[level][0], next: next ? next[0] : '',
      hoursLeft: next ? Math.ceil(next[1] - now.lang.value) : 0,
      progress: next ? round((now.lang.value - STATS.CEFR[level][1]) / (next[1] - STATS.CEFR[level][1]), 3) : 1
    }),
    pro: pack('pro', { name: profile.ProName, target: Number(profile.ProTarget) }),
    focus: month('focus'),
    read: month('read')
  };
}

/** 設定或校正。沒有填的項目：第一次用同齡平均，之後沿用目前推算的數值 */
function saveStats_(userId, p, today) {
  const input = p.stats || {};
  const read = function (key, min, max, label) {
    if (input[key] === undefined || input[key] === null || input[key] === '') return null;
    const n = Number(input[key]);
    if (!(n >= min && n <= max)) throw new Error(label + '要在 ' + min + ' 到 ' + max + ' 之間');
    return n;
  };
  const old = statProfile_(userId);
  const age = read('age', 13, 90, '年齡');
  if (age === null) throw new Error('請輸入年齡');
  const run = read('run12', 800, 5000, '12 分鐘跑距離');
  // Cooper 12 分鐘跑換算 VO2max
  const vo = run === null ? read('vo', 10, 90, 'VO₂max') : Math.max(10, (run - 504.9) / 44.73);
  const push = read('push', 0, 150, '伏地挺身次數');
  const proHours = read('proHours', 0, 5000, '已累積時數');
  const proTarget = read('proTarget', 1, 5000, '目標時數');
  const level = STATS.CEFR.findIndex(function (c) { return c[0] === input.langLevel; });

  const row = {
    LineUserId: userId, Since: old ? old.Since : today, Date: today, Age: Math.floor(age),
    Sex: input.sex === 'M' || input.sex === 'F' ? input.sex : '',
    LangName: plusText_(input.langName, 10) || '英文',
    ProName: plusText_(input.proName, 12) || '專業',
    ProTarget: proTarget || (old ? old.ProTarget : 100)
  };
  // 今天的訓練會在讀取時重新加上，所以這裡只推算到昨天結束
  const current = old && old.Date < today ? statCompute_(old, plusRows_('StatLogs', userId).filter(function (l) { return l.Date < today; }), today) : null;
  const keep = function (type) { return current ? current[type].value : Number(old[type]); };
  const measured = old ? old.Measured.split(',').filter(Boolean) : [];
  const average = statAverages_(row);
  [['vo', vo], ['push', push]].forEach(function (x) {
    const type = x[0];
    const samePerson = old && Number(old.Age) === row.Age && old.Sex === row.Sex;
    if (x[1] !== null) {
      if (measured.indexOf(type) < 0) measured.push(type);
      row[type] = x[1];
      row[type + 'Base'] = Math.max(x[1], type === 'push' ? 5 : 0); // 從 0 下開始也要能進步
    } else if (old && (samePerson || measured.indexOf(type) >= 0)) {
      row[type] = keep(type);
      row[type + 'Base'] = old[type + 'Base'];
    } else {
      row[type] = row[type + 'Base'] = average[type];
    }
  });
  if (level >= 0) {
    // 同一等級內的實際位置未知，取中間值；C2 沒有上限，取門檻值
    const next = STATS.CEFR[level + 1];
    row.lang = level === 0 ? 0 : next ? (STATS.CEFR[level][1] + next[1]) / 2 : STATS.CEFR[level][1];
  } else {
    row.lang = old ? keep('lang') : 0;
  }
  row.pro = proHours !== null ? proHours : old ? keep('pro') : 0;
  row.Measured = measured.join(',');
  if (old) plusUpdate_('StatProfiles', Object.assign({ _row: old._row }, row));
  else plusAppend_('StatProfiles', [row]);
}

/* ---------- 打卡與學習紀錄 ---------- */

/** 「紀錄」分頁記下的學習，單位是分鐘（閱讀是頁），換成 StatLogs 的單位 */
function studyEffects_(type, amount) {
  const effects = {};
  effects[type] = type === 'read' ? amount : Math.round(amount / 60 * 100) / 100;
  return effects;
}

function addStatLogs_(userId, key, today, effects) {
  removeStatLogs_(userId, key);
  plusAppend_('StatLogs', Object.keys(effects).map(function (type) {
    return { LineUserId: userId, Key: key, Date: today, Stat: type, Amount: effects[type] };
  }));
}

function removeStatLogs_(userId, key) {
  plusRows_('StatLogs', userId).filter(function (l) { return l.Key === key; }).reverse()
    .forEach(function (l) { plusSheet_('StatLogs').deleteRow(l._row); });
}
