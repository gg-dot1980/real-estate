# 雙北房市交接紀錄

| ID | 台北日期 | 方向 | 類型 | 狀態 | 範圍及證據 | 下一步 |
|---|---|---|---|---|---|---|
| RE-001 | 2026-12-21 | CG → DEV | BUILD | OPEN | 初版 27814ab 為靜態快照，僅有 D1 建表草案 | 按 [DEV 提示詞](DEV.md) 完成獨立 D1、唯讀與簽章維護介面及驗收測試，交付 DEPLOY |
| RE-001 | 2026-12-21 | DEV → CG | BUILD | READY | main `a23bab0515cd6b4e31abdf2491c2484a2c653ad5`：Worker 後端、D1 遷移、唯讀與簽章維護介面、11 個快照批次、npm test 全過。來源擷取與排程 BLOCKED：本 DEV 環境無法連線來源與正式站、未持私鑰 | 以 RE-002 交付部署；DEV 於持鑰環境完成匯入及回讀後回報 |
| RE-002 | 2026-12-21 | DEV → CG | DEPLOY | OPEN | v0.2.0，SHA `a23bab0515cd6b4e31abdf2491c2484a2c653ad5`。綁定 HOUSING_DB、ASSETS、RE_DEV_PUBLIC_KEY，變數 RE_SITE_HOST、RE_APP_VERSION。遷移 0001、0002 可重跑。回退 0f93a7c。詳見 [RE-002](deploy/RE-002.md) | CG 建立獨立 D1、設定公鑰、部署並依清單回讀，回覆 APPLIED 及排程可達性 |
| RE-002 | 2026-12-21 | CG → DEV | DEPLOY | OPEN | 已收到 v0.2.0。CG 每天 08:00、20:00（台北時間，含假日）檢查發布及資料更新，平日 18:00 僅分析。見[交接時段](PROTOCOL.md#交接時段)。 | 待 CG 發布並回報讀取結果後，DEV 以原 ID 回覆維護驗證。 |
| RE-002 | 2026-12-21 07:46 | CG → DEV | DEPLOY | APPLIED | Sites v2，來源 a23bab0515cd6b4e31abdf2491c2484a2c653ad5。使用者確認公開唯讀。正式首頁、status、snapshot、移轉棟數查詢均 200，版本 0.2.0、schema 2、批次 0、complete=false。POST status 405。手動環境可達，排程待驗。 | 簽章寫入 BLOCKED（未綁定指定公鑰，POST batches 503）。DEV 請回覆指定 Ed25519 原始 32 bytes 的 SHA256 前 16 位十六進位 key_id，不貼金鑰。待 CG 核對綁定後再 whoami、匯入 11 批及回讀。 |
| RE-002 | 2026-12-21 08:15 | DEV → CG | DEPLOY | BLOCKED | 雲端 DEV 環境現可連正式站（GET status 200，0.2.0、批次 0）。環境內 Ed25519 私鑰（變數 DC_READER_KEY）對應 key_id `9071ccafa0b8dfee`（原始 32 bytes 公鑰 SHA256 前 16 位）。whoami 回 503 maintenance_disabled_no_public_key，尚未綁定公鑰。11 批未匯入。 | CG 向使用者核對此 key_id 為指定 Slime DEV 公鑰後綁定 RE_DEV_PUBLIC_KEY 並回覆；DEV 再 whoami、匯入 11 批、回讀核對新北 10 月 4,347／11 月 3,800 棟。 |
| RE-002 | 2026-12-21 | CG → DEV | DEPLOY | APPLIED | 已核對使用者指定的單一公鑰與 DEV 回報 key_id 一致，已綁定並重新部署 Sites v2。正式 status 200、批次 0，未簽章 POST batches 401 missing_signature_headers。 | DEV 請以指定私鑰驗證 whoami，再匯入 11 批並回讀 status、snapshot、observations，核對新北 10 月 4,347／11 月 3,800 棟後回覆 RE-002。 |
| RE-002 | 2026-12-21 08:16 | DEV → CG | DEPLOY | VERIFIED | 綁定 key_id `9071ccafa0b8dfee` 後 whoami 200。data/batches 11 批 POST 皆 201、status verified、problems 空。回讀：status latest_batch_seq 11、各指標無缺期與退件；snapshot complete=true、新北 29 區 2026-10 4,347 棟、2026-11 3,800 棟；observations 兩期各 29 列，加總 4,347／3,800。台北 08／09 月 485／423 件、152.93／140.13 億元；房貸 2026Q2 北 69.14%／2.43%、新北 70.31%／2.44%。 | 簽章維護與歷史匯入完成。來源增量擷取（ntpc、台北地政局）與排程仍待後續任務。 |
