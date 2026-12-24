# 初始任務｜雙北房市觀測站

給沒有記憶的新對話或新排程。先讀 [AGENTS.md](../AGENTS.md)，再做自己那一段。這裡只放固定步驟，不放當日狀態。

## 共同：開始前回答五題

1. 專案目標是什麼？
2. 我的角色是什麼，依據哪句指示？
3. 正式站是哪一版？在哪裡、什麼時間查到？
4. 下一步是什麼？
5. 我不能做什麼？

查不到就寫「未知」並說明缺什麼。

## ChatGPT｜CG 發布

1. 讀 [PROTOCOL](PROTOCOL.md)、[CG](CG.md) 與 QUEUE 檔尾的未結 DEPLOY。
2. 讀正式站 `/api/v1/status`。已是請求版本就不重發，只補驗收與回報。
3. 核對完整 SHA 在 main、測試、綁定、遷移與回退；不符時標 BLOCKED 並寫明原因。
4. 記錄 WORKING，發布一次，依交付檔驗收，再寫 APPLIED。
5. 從 main 讀回確認紀錄已寫入。
6. 若前一輪沒有執行，回報停在哪一步：排程或合併事件未觸發、讀不到檔案、缺權限、核對不符或發布失敗。沒有證據就寫未知。

## ChatGPT｜CG 分析

1. 只執行 [CG](CG.md) 的唯讀分析段，不發布、不寫庫。
2. 分開正式、近似與缺漏；缺漏以 DATA 交給 DEV。

## Claude｜DEV

1. fetch main，讀 [DEV](DEV.md)、[PROTOCOL](PROTOCOL.md) 與 QUEUE 未結項，查進行中的分支和 PR。
2. 讀正式站 status 核對版本與資料期別；連不到就標示未核實。
3. 先跑 `npm test` 取得基線，再開始修改。
4. 查 CG 是否已回應上一筆 DEPLOY。已逾期就通知使用者，不再新增發布項目。
5. 在工作分支完成修改與測試後開 PR；合併前提醒使用者這會觸發 CG 檢查。
6. CG 回覆 APPLIED 後匯入所需資料並回讀，通過才寫 VERIFIED。

## 使用者

1. 確認角色表仍正確，合併這份入口。合併會觸發 CG 檢查，請先看 QUEUE 是否有未結 DEPLOY。
2. 更新 ChatGPT 排程與合併觸發的提示詞，第一步加上：「讀 gg-dot1980/real-estate main 的 AGENTS.md，再做 tasks/START.md 中屬於你角色的段落。」repo 內的副本不會自動套用。
3. 核對排程與合併觸發都已啟用，而且能讀 repo、能發布指定網站。
4. 分別開沒有記憶的 ChatGPT 與 Claude 對話，貼上下方開場並核對五題。

```text
專案：gg-dot1980/real-estate
先讀 main 的 AGENTS.md，再做 tasks/START.md 中屬於你角色的段落。
你的角色：<DEV／CG 發布／CG 分析>
本次任務：先回答五題，不做任何修改或發布。
讀不到檔案就停下告訴我，不要猜。
```
