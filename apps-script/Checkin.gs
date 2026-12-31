/**
 * LINE 直接打卡。與 Habits.gs、Reset.gs、Stats.gs 放在同一個專案。
 * 傳「打卡」「習慣」或「任務」列出今天的項目，點一下完成、再點一下取消；
 * 傳「打卡 閱讀」直接完成名稱符合的項目。
 * 全部使用 LINE 的回覆訊息，不佔推播額度。規則與網頁相同，都由 PLUS_ACTIONS 執行。
 */
const CHECKIN = {
  MAX_ROWS: 30,     // Flex 訊息上限 30 KB
  TARGET_LENGTH: 40
};

/** 主程式 doPost 的事件入口；不是打卡就交回原本的 handleLineEvent_ */
function handleCheckinEvent_(event) {
  const request = checkinRequest_(event);
  if (!request) return handleLineEvent_(event);
  if (!event.replyToken) return;
  if (event.source.type !== 'user') return replyText_(event.replyToken, '請在與 TimeBoard 的一對一聊天中打卡。');
  let result;
  try {
    result = runCheckin_(event.source.userId, request);
  } catch (err) {
    console.error(err.stack || err);
    return replyText_(event.replyToken, '打卡失敗：' + (err.message || String(err)));
  }
  replyCheckin_(event.replyToken, result);
}

/** 解析 LINE 事件；與打卡無關時回傳 null */
function checkinRequest_(event) {
  if (!event || !event.source || !event.source.userId) return null;
  if (event.type === 'postback') {
    const m = String(event.postback && event.postback.data).match(/^checkin:(habit|task):([^:]+):(\d{4}-\d{2}-\d{2}):([01])$/);
    return m && { kind: m[1], id: m[2], date: m[3], done: m[4] === '1' };
  }
  if (event.type !== 'message' || !event.message || event.message.type !== 'text') return null;
  const text = String(event.message.text || '').trim();
  if (/^(打卡|習慣|任務)$/.test(text)) return {};
  const m = text.match(/^打卡\s+(.+)$/);
  return m && { keyword: m[1].trim() };
}

function runCheckin_(userId, request) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const today = plusToday_();
    settleDays_(userId, today);
    let notice = '';
    let target = null;

    if (request.keyword) {
      const found = findCheckin_(checkinData_(userId, today).items, request.keyword);
      if (found.length === 1) target = { kind: found[0].kind, id: found[0].id, done: true };
      else notice = found.length ? '有多個項目符合「' + request.keyword + '」，請直接點選' : '今天沒有「' + request.keyword + '」這個項目';
    } else if (request.kind) {
      // 昨天的卡片不能算進今天
      if (request.date === today) target = request;
      else notice = '那張卡片已過期，這是今天的項目';
    }

    if (target) {
      if (target.kind === 'task') PLUS_ACTIONS.toggleReset(userId, { task: target.id, date: today, done: target.done }, today);
      else PLUS_ACTIONS.toggleHabit(userId, { id: target.id, date: today, done: target.done }, today);
    }
    const data = checkinData_(userId, today);
    if (target) {
      const item = data.items.find(function (i) { return i.kind === target.kind && i.id === target.id; });
      notice = (target.done ? '✅ 已完成：' : '↩️ 已取消：') + (item ? item.name : '');
    }
    return Object.assign(data, { notice: notice });
  } finally {
    lock.releaseLock();
  }
}

/** 今天的任務與習慣，以及卡片要顯示的統計 */
function checkinData_(userId, today) {
  const profile = getProfile_(userId, today);
  const events = plusRows_('XpEvents', userId);
  const keys = resetKeys_(events);
  const reset = getResetData_(profile, resetTasks_(userId), events, today);
  const active = Boolean(reset && reset.active);
  const tasks = (active ? reset.tasks : []).map(function (t) {
    return { kind: 'task', id: t.id, icon: t.icon, name: t.name, target: t.target, xp: t.xp, done: t.done };
  });
  const habits = activeHabits_(userId).filter(function (h) { return isScheduled_(h, today); }).map(function (h) {
    return {
      kind: 'habit', id: h.ID, icon: h.Icon, name: h.Name, target: '', xp: PLUS.HABIT_XP,
      done: Boolean(keys[habitKey_(h.ID, today)])
    };
  });
  return {
    today: today,
    items: tasks.concat(habits),
    day: active ? reset.day : 0,
    threshold: active ? reset.threshold : 0,
    tasksDone: tasks.filter(function (t) { return t.done; }).length,
    streak: active ? reset.streak : streak_(events, habits.map(function (h) { return { scheduled: true, done: h.done }; })),
    xpToday: events.filter(function (e) { return e.Date === today; })
      .reduce(function (sum, e) { return sum + Number(e.Amount); }, 0)
  };
}

/** 名稱完全相同的優先；否則找名稱包含關鍵字的 */
function findCheckin_(items, keyword) {
  const key = keyword.toLowerCase();
  const exact = items.filter(function (i) { return i.name.toLowerCase() === key; });
  return exact.length ? exact : items.filter(function (i) { return i.name.toLowerCase().indexOf(key) >= 0; });
}

function checkinSummary_(data) {
  const done = data.items.filter(function (i) { return i.done; }).length;
  const parts = ['完成 ' + done + ' / ' + data.items.length, '🔥 連續 ' + data.streak + ' 天', '今日 ' + data.xpToday + ' XP'];
  return parts.join('・');
}

function checkinText_(data) {
  const lines = data.notice ? [data.notice, ''] : [];
  if (!data.items.length) return lines.concat('今天沒有排定的任務或習慣。\n到「計畫」分頁新增：' + CONFIG.LIFF_URL).join('\n');
  data.items.forEach(function (i) { lines.push((i.done ? '✅ ' : '⬜ ') + i.icon + ' ' + i.name); });
  return lines.concat('', checkinSummary_(data), '傳「打卡 名稱」即可完成').join('\n');
}

function checkinBubble_(data) {
  const text = function (value, style) { return Object.assign({ type: 'text', text: value }, style); };
  const contents = [];
  if (data.notice) contents.push(text(data.notice, { size: 'sm', weight: 'bold', color: '#4f46e5', wrap: true }));
  contents.push(text(checkinSummary_(data), { size: 'xs', color: '#64748b', wrap: true }));
  if (data.threshold) {
    const left = data.threshold - data.tasksDone;
    contents.push(text(left > 0 ? '再完成 ' + left + ' 項任務就達標' : '🎉 今天的任務已達標',
      { size: 'xs', color: left > 0 ? '#64748b' : '#15803d', wrap: true }));
  }

  // 未完成的排前面，項目過多時才不會被截掉
  const items = data.items.filter(function (i) { return !i.done; }).concat(data.items.filter(function (i) { return i.done; }));
  items.slice(0, CHECKIN.MAX_ROWS).forEach(function (i) {
    const label = [text(i.icon + ' ' + i.name, {
      size: 'sm', weight: 'bold', wrap: true, color: i.done ? '#94a3b8' : '#0f172a', decoration: i.done ? 'line-through' : 'none'
    })];
    if (i.target && !i.done) {
      const target = Array.from(i.target);
      label.push(text(target.slice(0, CHECKIN.TARGET_LENGTH).join('') + (target.length > CHECKIN.TARGET_LENGTH ? '…' : ''),
        { size: 'xs', color: '#64748b', wrap: true }));
    }
    contents.push({
      type: 'box', layout: 'horizontal', spacing: 'md', paddingAll: '10px', cornerRadius: '10px', alignItems: 'center',
      backgroundColor: i.done ? '#f0fdf4' : '#f1f5f9',
      action: {
        type: 'postback', label: i.done ? '取消' : '完成',
        data: ['checkin', i.kind, i.id, data.today, i.done ? '0' : '1'].join(':')
      },
      contents: [
        text(i.done ? '✅' : '⬜', { size: 'md', flex: 0 }),
        { type: 'box', layout: 'vertical', flex: 1, contents: label },
        text('+' + i.xp, { size: 'xs', weight: 'bold', color: '#4f46e5', flex: 0 })
      ]
    });
  });
  if (items.length > CHECKIN.MAX_ROWS) contents.push(text('其餘項目請開啟 TimeBoard 查看', { size: 'xs', color: '#64748b' }));

  return {
    type: 'bubble',
    size: 'mega',
    header: {
      type: 'box', layout: 'vertical', backgroundColor: '#4f46e5', paddingAll: '12px',
      contents: [text('今日打卡' + (data.day ? '｜Day ' + data.day + ' / ' + PLUS.PLAN_DAYS : ''), { color: '#ffffff', size: 'sm', weight: 'bold' })]
    },
    body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: contents },
    footer: {
      type: 'box', layout: 'vertical',
      contents: [{ type: 'button', style: 'link', height: 'sm', action: { type: 'uri', label: '開啟 TimeBoard', uri: CONFIG.LIFF_URL } }]
    }
  };
}

function replyCheckin_(replyToken, data) {
  const fallback = checkinText_(data);
  if (!data.items.length) return replyText_(replyToken, fallback);
  const token = PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN');
  const res = UrlFetchApp.fetch(CONFIG.LINE_REPLY_URL, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify({
      replyToken: replyToken,
      messages: [{ type: 'flex', altText: data.notice || '今日打卡：' + checkinSummary_(data), contents: checkinBubble_(data) }]
    })
  });
  if (res.getResponseCode() !== 200) {
    console.warn('打卡卡片發送失敗：' + res.getContentText());
    replyText_(replyToken, fallback);
  }
}
