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
開啟 TimeBoard，「計畫」分頁應出現「回答問題，建立計畫」。`Habits`、`XpEvents`、`Profiles`、`HealthLogs` 四個工作表會自動建立，請勿手動更改欄位順序。

## 規則
- 習慣完成 +10 XP；便條完成得到當下的緊急分數（1–10 XP）；取消完成會扣回。
- 每 100 XP 升一級。
- 每天以台灣時間午夜換日，只能打當天的卡。
- 當天排定的習慣全部完成才累計連續天數；沒有排定的日子略過。
- 困難模式：每漏一個習慣扣 5 XP，最低 0。
