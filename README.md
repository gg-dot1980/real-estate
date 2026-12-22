# 雙北房市觀測站 v0.8

## CG 與 DEV 協作

[CG 提示詞](tasks/CG.md) · [DEV 提示詞](tasks/DEV.md) · [交接協定](tasks/PROTOCOL.md) · [工作佇列](tasks/QUEUE.md) · [資料需求](tasks/METRICS.md)

CG 更新及驗收正式網站，同一排程每天 08:00、20:00 發布及驗收，週一至五 18:00 唯讀分析（台北時間）。詳見[交接時段](tasks/PROTOCOL.md#交接時段)。DEV 負責程式開發及資料維護。首件任務 RE-001。提示詞與佇列不會自行啟動外部工作。實際完成狀態以部署及資料回讀紀錄為準。

開啟 dist/index.html 或執行 python3 -m http.server 8080 --directory dist 可看靜態版（顯示內建快照）。伺服器版見下方。以 node check.cjs 核對快照。

## 初版範圍

- dist/data.js 保存經人工核對的公開統計與原始連結。新北為 2026/10、11 月建物移轉棟數，台北為 8、9 月住宅價格指數。分開比較。房貸為聯徵 2026 Q2，全市平均不能代替第二戶。
- dist/app.js 提供市場總覽（地圖、時間軸、各區熱度、排序、搜尋與 CSV）、房貸與政策、資料查核。dist/geo.js 是 41 區界線，由 taiwan-atlas（MIT）簡化。來源與缺漏見資料查核。總覽與資料期間標籤對應本版快照，更新須同步更換及核對。
- database/001.sql 為獨立 D1 的初始結構，與 migrations/0001_init.sql 相同（測試會比對）。

## 伺服器版本（v0.2，RE-001）

- src/worker.js：Workers 相容後端。綁定 HOUSING_DB（獨立房市 D1）、ASSETS（dist/）、RE_DEV_PUBLIC_KEY（Slime DEV Ed25519 公鑰，secret）；選用 RE_SITE_HOST、RE_READ_TOKEN、RE_APP_VERSION。參考設定見 wrangler.toml。
- migrations/：版本化遷移，只用 IF NOT EXISTS 與 INSERT OR IGNORE，可重跑。schema_version 記錄已套用版本。
- 唯讀：GET /api/v1/status、/api/v1/observations（metric 必填；area、period、segment、batch、cursor、limit）、/api/v1/snapshot（頁面資料）、/api/v1/series（總覽用數列，月資料最多 60 期、年資料最多 10 期，期間內缺值為 null，不補零）。只讀已驗證批次的最新修訂版，分頁游標固定批次序。
- 維護（須 Ed25519 簽章）：POST /api/v1/dev/batches（指定來源批次匯入，自動驗證區數、合計、範圍；未通過標 rejected 不覆蓋前版；值變動才追加修訂版）、POST /api/v1/dev/checks（來源故障、未公布、缺漏與 retry_at）、POST /api/v1/dev/releases（預計與實際發布）、GET /api/v1/dev/whoami、/api/v1/dev/audit。無任意 SQL、代理、刪除或授權變更路由。
- 簽章：標頭 x-re-timestamp、x-re-nonce、x-re-content-sha256、x-re-key-id、x-re-signature；簽署內容含方案、用途、站台、方法、路徑、排序後查詢、時間、nonce、內容摘要。±300 秒、nonce 一次性、HTTPS 與站台綁定。未設定公鑰時維護介面一律 503。
- 前端：先讀 /api/v1/snapshot 與 /api/v1/series（數列失效時以快照兩期顯示）；新北比去年同月、台北月資料比上月，兩市口徑不同故不同時上色；基期不到 10 不算百分比；缺期以斜線標示。有 taipei_building_transfers（年）批次時才顯示「全年移轉」。D1 無完整已驗證批次或介面失效時，顯示內建快照與原期別並標示原因。期別、合計與 KPI 皆來自資料，不寫死在 app.js。
- data/batches/：由 tools/snapshot-to-batches.mjs 從 dist/data.js 產生的歷史快照批次（原期別）。
- tools/dev-client.mjs：DEV 簽章客戶端，私鑰只從本機檔案讀取（OpenSSH 未加密或 PKCS8 PEM）。例：RE_BASE=https://站台 RE_DEV_KEY_FILE=金鑰路徑 node tools/dev-client.mjs import data/batches/*.json。
- 測試：npm test（快照核對與後端測試，Node ≥ 22.5，無相依套件）。npm run dev 以 SQLite 測試庫在本機啟動並匯入快照批次。tests/ui.check.mjs 為 Playwright 瀏覽器測試。

## 來源增量擷取與排程（RE-003）

- tools/sources.mjs：新北市地政局月報 PDF（i.land.ntpc.gov.tw/iland/images/YYYYMM.pdf，買賣移轉棟數統計表，每份含前月與當月兩欄）與臺北市地政局新聞稿（land.gov.taipei 新聞發布「N月臺北市房市交易量…」，全市交易件數、總額、住宅價格指數四類、行政區增減區數及前月比較值）的解析器。批號 live-<指標>-<期別>-<內容雜湊>，內容不變即冪等重放，數值變動才追加修訂版。
- tools/fetch-sources.mjs：讀正式站已驗證期別，抓最新已公布文件及之後各期，經簽章介面匯入（站端驗區數、全市合計與範圍，不合格標 rejected 不覆蓋前版），同步預計／實際發布日；未公布、逾期或來源故障寫入 checks 並附 retry_at（下一個平日 17:30 台北時間）。--dry-run 只解析、--since YYYY-MM 回補歷史、--report 輸出非敏感執行紀錄。需 pdftotext（poppler-utils）。
- 金鑰：RE_DEV_KEY_B64_ENV 指定存放 base64 PKCS8 DER 私鑰的環境變數名稱，私鑰不落地、不輸出；或沿用 RE_DEV_KEY_FILE。例：RE_BASE=https://站台 RE_DEV_KEY_B64_ENV=DC_READER_KEY node tools/fetch-sources.mjs --report run.json
- 排程：DEV 雲端環境的排程任務於週一至五 17:12（台北時間）啟動新工作階段執行上列指令，目標 17:30 前完成首輪、17:50 前彙整缺口；有新期別、修訂或阻塞時才在 QUEUE 追加 DATA 列。發布行事曆為依歷史推估：新北次月 1–2 日、臺北資料月後第 3 個月下旬。
- 臺北 12 區明細取自新聞稿附件「動態資訊重點整理」PDF（www-ws.gov.taipei，批次 source_url 記新聞稿頁、raw_summary 記附件網址），站端以新聞稿全市值核對 12 區合計。2026-08 起的版面可解析；更早期為無區名的長條圖，留缺不推估。行政區交易總額需站台 0.3.0（RE-004）才接受，抓取程式依 status.version 自動切換。
- 新北舊檔分散在 images/、images/NEW/、images/地價科/ 三個資料夾，依序嘗試。2021-2026 版面有標題、無標題（2022 以前）、標題字距與相容字（2023-03）、欄名斷行（2023-10～12）四種，均以「棟數 棟數」欄名列定位第一張表。2024-12 三處皆無檔，留缺。
- 新北可回補到 2018-12（取自 201901 檔的前月欄，--source ntpc --since 2019-01）。2020-07、2020-12 由次月檔的前月欄補上；images/NEW/202010.pdf 檔名有誤，內容是 2020-09（tools/sources.mjs 的 MISFILED）。2020-10、2020-11 找不到檔案，與 2024-12 同樣留缺。
- 臺北年刊（地政統計年刊，land.gov.taipei 列表頁，PDF 在 www-ws.gov.taipei）：表十「建物所有權登記棟數」的「買賣」欄，指標 taipei_building_transfers（期別四位數年、12 區、全市合計核對；拍賣等另列不計）。與 taipei_transactions（實價登錄件數）口徑不同。站台 status 列出此指標後抓取程式才送年刊（--source yearbook，--since YYYY-MM 取其年）。涵蓋 2003 年起；2003～2013 年的 PDF 無法可靠抽出文字，數字由人工讀出放在 TAIPEI_YEARBOOK_READ（附頁碼、sha256），每年 12 區加總都等於表列合計。2001、2002 年沒有拍賣欄、繼承棟數只有 2003 年的三分之一左右，分類不同，不收錄。
- 雲端環境的 Node fetch 須加 NODE_USE_ENV_PROXY=1 才走代理（否則 www-ws.gov.taipei 解析失敗）。

## 實價登錄房價（v0.5）

- 來源：內政部不動產成交案件實際資訊批次檔（plvr.land.moi.gov.tw，每月 1、11、21 日發布）。季檔 DownloadSeason 加上之後每 10 日一包的 DownloadHistory 與當期 Download。每包的 build_time.xml 載明登記起訖日，tools/lvr.mjs 會核對各包首尾相接，有缺就不匯入。
- 指標（來源 moi-lvr，依交易月，segment 為 presale 預售屋、new 新成屋、existing 中古屋）：home_sales 件數（41 區齊全、附合計）、home_unit_price 單價中位（萬元/坪）、home_unit_price_mean 單價平均、home_total_price 總價中位（萬元，含車位）。價格列附樣本數，沒有可計價成交的區不送列。全市中位數由逐筆計算。
- 納入：交易標的為房地、建物型態為住宅大樓／華廈／公寓／透天厝／套房，且用途含「住」；用途為「見其他登記事項」「見使用執照」者須有房間數。排除備註為親友等特殊關係、債務抵償、急買急賣、標讓售、協議價購、合建、瑕疵、地上權、持分買賣，以及已解約的預售屋。
- 預售屋完工後的交屋登記（備註「預售屋、或土地及建物分件登記案件」或交易日早於完工日）不計，因為已算在預售屋且價格是當年簽約價。新成屋為交易日距完工不滿 2 年（本站定義，官方批次檔沒有這個分類）；沒有完工日的多為早年公寓與透天，歸中古屋。
- 單價＝（總價－車位價）÷（建物面積－車位面積）。有車位但價格或面積未分開登記者不進單價，仍計件數與總價。多棟同筆不計價格。單價在 5～500 萬元/坪以外視為登錄錯誤。建物面積不到 10 ㎡ 的不計（RE-013），多是同一屋拆成許多小持分登記，例如 2015-09 中正區有數百件 0.02 ㎡；這條也小幅修訂 2021-09 之後已發布的值。同一編號重複發布時以較新的一包為準。
- 起始月（src/registry.js 的 HOME_FROM，RE-013）：中古屋 2012-08（實價登錄開始登記）；新成屋 2020-07，更早的檔案沒有註記預售屋完工交屋，會混入幾年前簽的約；預售屋 2021-09，2021 年 7 月以前只有代銷業者申報，7、8 月仍在過渡。起始月之前不送列，站端也拒收。2012 年 8～10 月的登記幾乎沒有特殊關係備註，親友交易可能未排除。
- 舊季檔：101S4 起；107S1 以前沒有 build_time.xml，登記期間寫在 build.ttt（Big5），季的截止日也改過兩次，仍逐包核對首尾相接。車位面積欄舊名「車位移轉總面積(平方公尺)」。
- 發布到登記截止月往前 4 個月，歷年約 95% 已登記；每次重算最近 6 個月，值或樣本數變動才追加修訂版。完整回補：--source lvr --since 2012-08（65 個檔，node 加 --max-old-space-size=8192）。需 unzip。
- GET /api/v1/prices：總覽用，預設最近 60 個月，?range=all 為全部月份；41 區與兩市、三種房屋的件數、單價、總價與樣本數，first 是各類房屋最早的月份。頁面按「2012 年起」才讀全部。前端樣本不到 10 件不顯示價格。沒有 home_sales 批次時頁面不出現「房價」切換。

## 實價登錄租金與毛投報率（v0.6，RE-010）

- 來源：同一批次檔的租賃檔（a、f_lvr_land_c.csv），依訂約日分包，比買賣早一個月。tools/lvr.mjs 另外核對租賃的訂約起訖日首尾相接。租金失敗只記租金的 checks，不影響房價。
- 期別：依訂約季，2023Q4 起。出租型態、租賃住宅服務兩欄從 2023 年 8 月中的契約才有，之前分不出整戶與社會住宅，不列也不推估。月資料每區樣本太少，所以用季。
- 納入：出租型態為「整棟(戶)出租」、建物型態與用途同房價的住宅，排除親友等特殊關係。分成三類（home_rentals 件數）：market 一般市場（房東直租與一般代管）、social 社會住宅包租代管、sublet 一般包租與轉租。2023Q4～2026Q3 整戶租約中，社會住宅在新北約占 81%、台北約占 57%，租金為打折後金額，所以租金只取 market。
- 指標：home_rent_unit 租金單價中位（元/坪/月）、home_rent_total 月租中位（元，含附車位的租約）、home_rent_yield 毛投報率（%）、home_rent_yield_price 計算用的同季中古屋單價中位（萬元/坪）。附車位的租約幾乎都沒分開登記車位租金，不進單價；備註為「未計入共有部分」「部分範圍」或多棟者不計租金。200～6000 元/坪以外視為登錄錯誤。
- 毛投報率＝租金單價中位 × 12 ÷ 同季中古屋單價中位，租金與中古屋都滿 10 件才計算，樣本數記較少的一邊。未扣稅費、管理費、修繕與空租。出租與成交的房屋組成不同（例如台北出租以大樓較多），不代表單一房屋的報酬。買賣要等登記，所以投報率比租金晚一季左右。
- 涵蓋限制：只有依法申報的租約，多經仲介或租賃住宅業者，房東自行出租多半沒有登錄。
- GET /api/v1/rents：最多 21 季。前端樣本不到 10 件不顯示。沒有 home_rentals 批次時頁面不出現「租金」。抓取程式也要等站台 status 列出 home_rentals 才送租金。首次回補：--source lvr --since 2023-09。

## 供給量（v0.6，RE-009）

- 只有台北市與新北市的全市數字，來源沒有行政區，不拆分也不推估。頁面為「供給量」，沒有批次時不出現。
- 建照與使照（來源 moi-permit，每月）：內政部統計處「核發建築物建造執照／使用執照統計，按區域別及用途別分」，只取住宿類（H類）住宅。指標 home_permit_floor（總樓地板面積，平方公尺）、home_permit_cases（件數），segment 為 build 建照、use 使照。2006-01 起，約晚兩個月公布。來源的「-」是 0，空白視為錯誤。解析時核對各用途加總等於合計、12 個月加總等於全年。
- 頁面以近 12 個月合計顯示，換算萬坪（÷ 3.305785）。面積含公設與停車空間，不是銷售坪數；建照可能延後、變更或不蓋。
- 待售新成屋（來源 moi-bulletin，指標 unsold_new_homes，期別為季）：內政統計通報 PDF，每半年公布兩季、每份列六季。2022 年第 2 季以前稱「新建餘屋（待售）住宅」。解析時核對 22 縣市加總等於全國、末季增減與表列一致。各季取最新一份通報的值，2019-Q3～2020-Q2 只見於 2021 年 9 月那一份，之後的修訂未必涵蓋。更早的各縣市數字未收錄。
- 低度使用住宅（v0.8，RE-014；來源 moi-bulletin，指標 low_use_homes，期別為半年，如 2025H2）：和待售新成屋同一份通報。segment 的 low 是平均每月用電 60 度以下的宅數，all 是房屋稅籍住宅總數，單位宅；比率由兩者相除，通報自 2025 年 7 月起只公布到小數一位。上半年用 5、6 月帳單（實際用電 3、4 月），下半年用 11、12 月帳單（實際用電 9、10 月），季節不同，只和去年同一個半年比較。解析時核對 22 縣市加總等於全國、宅數相除等於公布比率。
- 低度使用住宅從 2020 年下半年收錄。2019 年與 2020 年上半年只見於 2021 年 9 月的通報，下一份通報把 2020 年下半年的台北市由 67,669 改為 62,671 宅，卻沒有回頭修正更早兩期，前後不能直接比較，所以不收。行政區只公布低於 6% 與高於 20% 的名單，不完整，也不收。
- 擷取：--source permit（預設重算最近 12 個月）、--source unsold（待售新成屋與低度使用住宅，預設只讀列表上最新一份）。首次回補：--source permit --since 2006-01、--source unsold --since 2019-07。需連線 statis.moi.gov.tw、www.moi.gov.tw、ws.moi.gov.tw；統計處網站較慢，回補一次約 1 分鐘。
- GET /api/v1/supply：上述各項的全部期間，缺期為 null。

## 房貸與負擔能力（v0.7，RE-012）

- 只有兩市與全國的數字，不拆行政區。頁面為「房貸與資金」；沒有批次時維持原本的 2026 Q2 快照表格。GET /api/v1/mortgage 回傳全部期間，缺期為 null。
- 新承做房貸（來源 jcic-cbc，季，2009Q1 起）：聯徵中心「表四 房貸統計分析表-縣市別（流量）」ODS，指標 new_mortgage_ltv（核貸成數，以鑑估值加權）與 new_mortgage_rate（平均利率），附樣本數。下載連結每次從說明頁尋找。原本的 2026Q2 快照取自央行轉載的同一張表，數字相同。約季後第 3 個月上旬更新，預設重算最近 8 季。
- 五大銀行購屋貸款利率（來源 cbc-loan，指標 house_loan_rate，月，全國，1997-01 起）：央行開放資料 EH45M01.csv，預設重算最近 12 個月。
- 房價負擔能力（來源 moi-afford，季，2021Q2～2026Q2）：housing_loan_burden 房貸負擔率、housing_price_income 房價所得比。2022Q3 以前取自內政部新聞稿（附表多為圖片，人工轉錄），2022Q4 起取自地政司的統計成果 PDF，全部是官方值。數字在 tools/mortgage.mjs 的 AFFORD，checkAfford 以表列季變動、年變動逐格核對。只在 --since 時匯入。
- 不動產資訊平台（pip.moi.gov.tw）與地政司網站拒絕自動程式，不繞過。新的一季須由人下載 PDF 後交給 DEV，加進 AFFORD。
- 擷取：--source jcic、--source loan、--source afford。首次回補：jcic 用 --since 2009-01，loan 用 --since 1997-01，afford 用 --since 2021-04。需連線 www.jcic.org.tw、www.cbc.gov.tw。站台 status 列出 house_loan_rate 後抓取程式才會送。
- 總覽「毛投報率減房貸利率」改用同一季的新承做房貸利率，歷史各季都能比。

## 繼承、贈與與法拍移轉（v0.8，RE-015）

- 建物所有權移轉的登記原因，單位為棟。segment 為 sale 買賣、auction 拍賣、inherit 繼承、gift 贈與、spouse 夫妻（配偶）贈與。信託、判決、共有物分割、徵收、交換與其他不收錄。頁面為「繼承與法拍」，沒有批次時不出現。
- city_transfer_causes（來源 moi-landreg，兩市，月，2003-01 起）：內政部統計處「建物所有權登記」CSV。解析時核對各原因加總等於移轉登記、12 個月加總等於全年。約晚兩個月公布，預設重算最近 12 個月。更早沒有拍賣與夫妻贈與，不收錄。
- ntpc_transfer_causes（來源 ntpc-land，29 區，月，2015-01 起；贈與、夫妻贈與 2022-01 起）：新北市地政局土地建物登記統計（i.land.ntpc.gov.tw/landsar/landsta/）。2022 年起每月一份 xls，2015～2021 年合在一份 xlsx。tools/xls.mjs 直接讀 xls，不需套件。欄列依標籤定位，每個原因 29 區加總須等於全市表。2025-10～12 三份檔的表頭仍寫 114 年 9 月，數字與內政部當月全市值相同，列為例外；其他月份不符就拒收。
- 同一份報表的買賣欄補上 building_transfers：2015-01～2018-11，以及沒有月報 PDF 的 2020-10、2020-11、2024-12。其他月份仍以月報 PDF 為準。
- taipei_transfer_causes（來源 taipei-land，12 區，年，2003 起）：與 taipei_building_transfers 同一張年刊表，隨 --source yearbook 一起送。只有年資料，不拆成月。2003～2013 年為人工讀表，放在 TAIPEI_CAUSES_READ，每列、每欄都與表列合計相符。
- 核對結果：台北 2003～2025 年各原因的 12 區加總都等於內政部全市值；新北 2015-01～2026-10 只有 2017-05 買賣不同（各區加總 4,278、內政部 4,296），兩者照原值保留。月報 PDF 與登記報表的買賣有三格不同：2024-04 新店（405／403）、2025-05 林口與泰山（133、141／141、133）。
- 頁面以近 12 個月合計顯示全市，贈與含夫妻贈與，比重為每 100 棟買賣對應的棟數，買賣不到 50 棟不計算。買賣含新屋交屋與非住宅。公開統計沒有逐戶編號，無法計算繼承後轉售比例。
- 擷取：--source landreg、--source causes。首次回補：landreg 用 --since 2003-01（286 批）、causes 用 --since 2015-01（193 批）、yearbook 用 --since 2003-01。站台 status 列出指標後抓取程式才會送。需連線 statis.moi.gov.tw、i.land.ntpc.gov.tw。
- GET /api/v1/transfers：兩市逐月全部期間；行政區為年合計（新北 12 個月齊全才加總，另有最近 12 個月），缺值為 null。

## 接入規格

依來源與發布日建立預期清單，區分未到期、缺漏、暫不可得、驗證不合及近似資料。每輪留存 runs 及逐區 checks。先核對期間、單位、去重、區數及全市合計，再新增 observations 版本，修訂保留舊值。缺值不補零。按 retry_at 重試並記錄新一輪。僅同來源同區同期間同類型比較，季值不內插。

後續由唯讀 API 匯出驗證後的資料。先接雙北 41 區同口徑實價與房貸，再接供給與利差。刊登快照僅限來源允許保存的欄位，使用匿名鍵，撤刊不可直接推定成交。公開庫不存個人資料、持有部位、部署憑證或私人資料庫內容。

雙北房市自 2026-12-22 起以 [DEV 交接 PR](tasks/PROTOCOL.md#交接時段) 合併至 main 觸發即時發布檢查，直接 push 由每日 08:00、20:00 備援處理。
