# 後端部署步驟

請依順序進行：**先更新前端，再更新後端**。新前端可搭配舊後端使用（便條照常，新分頁顯示「尚未啟用」）；舊前端則無法通過新後端的登入驗證。

## 1. 備份
在 Google 試算表選「檔案 → 建立副本」。

## 2. 新增檔案
在 Apps Script 專案新增指令碼檔案 `Habits`，貼上 `Habits.gs` 的全部內容。

## 3. 修改原本的主程式（四處）

**(1) 將整個 `doGet` 換成下面這段。** 原本的寫法只要知道 `userId` 就能讀取該使用者的便條。

```js
function doGet() {
  return corsJsonOutput_({ ok: true, service: 'TimeBoard' });
}
```

**(2) `doPost` 裡，將**

```js
return handleLiffApi_(payload);
```

**改成**

```js
return handlePlusApi_(payload);
```

**(3) `completeByKeyword_` 裡，在 `updateObject_(note);` 的下一行加入**

```js
syncNoteXp_(note);
```

**(4) `sendDailyMorningBriefing` 裡，將 `const tagInfo = …` 那一行換成**

```js
const tagInfo = n.Tags ? ' #' + String(n.Tags).split(',').join(' #') : '';
```

這是修正既有錯誤：`Tags` 是文字而不是陣列，只要今日待辦有標籤，晨報就會中斷。

## 4. 重新部署
「部署 → 管理部署作業 → 編輯（鉛筆）→ 版本選『新版本』→ 部署」。請**不要**選「新增部署作業」，否則網址會改變，LINE Webhook 和前端都會失效。

## 5. 確認
開啟 TimeBoard，「計畫」分頁應出現「規劃任務」。`Habits`、`XpEvents`、`Profiles`、`HealthLogs` 四個工作表會自動建立，請勿手動更改欄位順序。

## 規則
- 習慣完成 +10 XP；便條完成得到當下的緊急分數（1–10 XP）；取消完成會扣回。
- 升級所需 XP 逐級成指數增加（見下方 Life Reset 規則）。「今天」上方是掛機戰鬥：`battle.js` 負責畫面，戰鬥數值由 `battleStats` 計算：攻擊力看等級與 66 天達標率（達標天數 ÷ 已結算天數，免戰與休息日不算），敵人血量每天增加第 1 天的 20%，其餘看能力。開啟網頁或打卡後，前端用 `saveBattle` 把數值與累計擊敗數寫進 `戰鬥紀錄` 工作表（自動建立，每位夥伴每天一列）；不影響 XP。怪物圖 `battle.png` 取自 32x32 Micro Pixel Art - Elemental Monsters Pack，夥伴圖 `partners.png` 取自 Evolving Creatures by MEKAI GAMES；兩者僅供本專案使用，請勿另外散布、轉售或用於訓練 AI。
- 夥伴各自累積 XP 與等級：每筆 XP（含扣分）記給當下的夥伴，存在 `XpEvents` 的 `Partner`；取消打卡會從原本得到的夥伴扣回。`Profiles` 的 `Partner` 是目前的夥伴，`Starter` 是第一次更換前的夥伴，沒有標記的舊 XP 都屬於它。若這兩個工作表是舊版建立的，請在 `XpEvents` 第一列最後補上 `Partner`，`Profiles` 補上 `Partner`、`Starter`。
- 每天以台灣時間午夜換日，只能打當天的卡。
- 當天排定的習慣全部完成才累計連續天數；沒有排定的日子略過。
- 困難模式：每漏一個習慣扣 5 XP，最低 0。

## Life Reset 任務系統（Reset.gs）

部署：新增指令碼檔案 `Reset`，貼上 `Reset.gs`；再用新的 `Habits.gs` 覆蓋原檔，然後依第 4 節重新部署。兩個檔案必須一起更新，主程式不用改。

任務內容存在試算表的 `ResetTasks` 工作表（自動建立），不寫在程式裡。請在「計畫 → 每日任務設定」新增或修改。

每日目標的格式：
- 每行一項；開頭寫「一三五：」就只在那幾天出現，沒寫就是每天。
- `{10, 15, 20}` 依第 1、2、3 週取值，之後沿用最後一個。

規則：
- 完成當天任務的八成（無條件進位，5 項要 4 項）即達標並累計連續天數；全部完成加 20 XP。
- 任務 XP 由難度決定：簡單 10、普通 15、困難 30、史詩 50（`plus.js` 的 `DIFFICULTIES`）。
- 困難模式：漏做的任務隔天扣該任務一半的 XP，最低 0。「補救」可取消當天扣分，但不改變是否達標。
- 免戰共 4 次：不扣 XP、不中斷連續天數，過去的日子也能補用。
- 第 1 級升級需要 100 XP，之後每級是上一級的 1.325 倍（`plus.js` 的 `LEVEL_GROWTH`）；階級為 E、D（3 級）、C（5）、B（7）、A（10）、S（12）。
- 便條與額外習慣的 XP 一樣給當下的夥伴，但不影響達標與連續天數。

## 規劃任務

「計畫 → 開始規劃」有兩種方式，都會先產生草稿，按「開始」或「套用」後才寫入試算表：
- **交給 AI：** 使用者複製固定格式的模板，貼到 ChatGPT、Claude 或 Gemini 填寫，再把整份計畫貼回來。TimeBoard 逐欄檢查；不符合時列出問題並提供修正詞，全部符合才產生草稿。TimeBoard 不會呼叫 AI，也不需要 API 金鑰。
- **範本：** 依點選的目標帶入，內容在 `plus.js` 的 `TEMPLATES`。

模板在 `plus.js` 的 `PLAN_TEMPLATE`，檢查規則在 `parsePlan`，兩邊要一起修改。計畫名稱、目標、階段與每週里程碑存在 `ResetPlans` 工作表（自動建立），一樣只有本人看得到。

部署時請先更新後端（`Habits.gs`、`Reset.gs`），再更新前端。

## 能力狀態（Stats.gs）

部署：新增指令碼檔案 `Stats`，貼上 `Stats.gs`，並同時更新 `Habits.gs`、`Reset.gs`，再依第 4 節重新部署，最後更新前端。`StatProfiles`、`StatLogs` 工作表會自動建立。若 `ResetTasks` 是舊版建立的，請在第一列最後補上 `Stat` 標題。

- 起點：依年齡與性別取同齡平均，或填入實測。心肺用 FRIEND 資料庫（Kaminsky 2015）的 VO₂max 百分位，肌力用標準伏地挺身次數，語言用 Cambridge English 的 CEFR 累積學習時數。
- 成長：從任務文字讀出分鐘、公里、次數、頁數等換算訓練量，越接近上限進步越慢。完成任務或習慣才計算，取消打卡會扣回。「下雨改…」「不適改…」等備案文字不列入判斷。「紀錄」分頁的專注、專業、外語、閱讀也會累積（`StatLogs` 的 Key 為 `log:<ID>`），不加 XP，刪除時一併扣回。
- 下降：心肺停練超過 10 天、肌力 21 天、專業 14 天、語言 30 天後開始，逐漸趨近下限。專注與閱讀是近 30 天累計。
- 數值是推估，不是檢測結果，也不顯示智商。參數都在 `STATS`。

## LINE 晨報加入今日任務

晨報會把當天的任務、習慣與便條合併成一則訊息；三者都沒有的使用者不會收到。計畫開始前與 66 天結束後不會有任務。

更新 `Habits.gs` 後，將主程式的 `sendDailyMorningBriefing` 整個換成下面這段。定時觸發條件執行的是編輯器裡的最新版本，存檔後就會生效，不需要重新部署。

```js
function sendDailyMorningBriefing() {
  const token = PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN');
  if (!token) return;

  const sheet = getSheet_();
  const data = sheet.getDataRange().getValues();

  // 1. 取得所有不重複的使用者 ID（有便條，或用過計畫與習慣）
  const users = [...new Set(data.slice(1).map(r => r[1]).concat(plusUserIds_()).filter(Boolean))];

  users.forEach(function(userId) {
    // 取得該使用者今天的所有有效待辦
    const todayNotes = getNotes_(userId, { todayOnly: true, includeArchived: false })
      .filter(n => !n.Completed);
    const tasksText = todayTasksText_(userId);

    // 關鍵：若當日無未完成行程與任務，直接 pass 不發送推播（0 消耗）
    if (!todayNotes.length && !tasksText) {
      Logger.log(`使用者 ${userId} 今日無行程，Pass 不推播。`);
      return;
    }

    // 2. 彙整今日任務清單
    const todayStr = Utilities.formatDate(new Date(), "GMT+8", "yyyy/MM/dd");
    let msg = `🌅 【TimeBoard 晨間行程報】\n🗓️ 日期：${todayStr}`;
    if (tasksText) msg += `\n\n${tasksText}`;
    if (todayNotes.length) msg += `\n\n📌 今日待辦共 ${todayNotes.length} 項：\n`;

    todayNotes.forEach((n, idx) => {
      let timeInfo = '';
      if (n.DueAt) {
        timeInfo = ' (' + Utilities.formatDate(new Date(n.DueAt), "GMT+8", "HH:mm") + ' 截止)';
      }
      const tagInfo = n.Tags ? ' #' + String(n.Tags).split(',').join(' #') : '';
      msg += `\n${idx + 1}. ${n.Title}${timeInfo}${tagInfo}`;
    });

    msg += `\n\n👉 點選下方選單「開啟 TimeBoard」查看詳細資訊！`;

    // 3. 執行主動 Push 推播（當日合併為 1 則訊息）
    try {
      UrlFetchApp.fetch("https://api.line.me/v2/bot/message/push", {
        method: "post",
        contentType: "application/json",
        headers: { Authorization: "Bearer " + token },
        payload: JSON.stringify({
          to: userId,
          messages: [{ type: "text", text: msg }]
        })
      });
      Logger.log(`已成功推播晨報給 ${userId}`);
    } catch (e) {
      Logger.log(`推播失敗 (${userId}): ` + e.toString());
    }
  });
}
```


## LINE 直接打卡（Checkin.gs）

- 傳「打卡」「習慣」或「任務」：列出今天的項目，點一下完成，再點一下取消。
- 傳「打卡 閱讀」：直接完成名稱符合的項目；有多個符合時會列出來讓你選。

XP、全勤加給、達標、能力狀態與夥伴的規則都和網頁相同。使用回覆訊息，不佔推播額度。只能在一對一聊天中使用；隔天點舊卡片不會打卡，會改為顯示今天的項目。

部署：
1. 新增指令碼檔案 `Checkin`，貼上 `Checkin.gs`。
2. 主程式 `doPost` 裡，將 `(payload.events || []).forEach(handleLineEvent_);` 改成 `(payload.events || []).forEach(handleCheckinEvent_);`
3. 依第 4 節重新部署。前端不用更新。
