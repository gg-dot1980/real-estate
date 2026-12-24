// Allowed sources, metrics and data ranges. Anything not listed here is rejected,
// so a valid signature still cannot write outside the housing dataset.
export const NTPC_DISTRICTS = ['板橋區','土城區','中和區','永和區','新莊區','泰山區','五股區','林口區','三重區','蘆洲區','新店區','深坑區','石碇區','坪林區','烏來區','樹林區','三峽區','鶯歌區','汐止區','金山區','萬里區','淡水區','三芝區','石門區','八里區','瑞芳區','平溪區','雙溪區','貢寮區'];
export const TAIPEI_DISTRICTS = ['中正區','大同區','中山區','松山區','大安區','萬華區','信義區','士林區','北投區','內湖區','南港區','文山區'];
export const CITIES = ['台北市','新北市'];
export const HOME_SEGMENTS = ['presale','new','existing']; // 預售屋、新成屋（完工不滿 2 年）、中古屋
// 各類房屋可前後比較的起始交易月。新成屋：2020 年 7 月起才註記預售屋交屋的登記，更早的分不出來；預售屋：2021 年 7 月起才全面限期申報，9 月起件數穩定。
export const HOME_FROM = { existing: '2012-08', new: '2020-07', presale: '2021-09' };
export const homeSegments = period => HOME_SEGMENTS.filter(s => HOME_FROM[s] <= period);
const PERMIT_KINDS = ['build','use'];
export const RENT_KINDS = ['room','suite','one','two','three','four']; // 雅房、分租套房、獨立套房或 1 房、2 房、3 房、4 房以上
export const RENT_SEGMENTS = ['market','social','sublet']; // 一般（房東直租與一般代管）、社會住宅包租代管、一般包租與轉租
// 建物移轉的登記原因：買賣、拍賣（法拍）、繼承、贈與、夫妻（配偶）贈與。信託、交換、判決等另有項目，不收錄。
export const CAUSES = ['sale','auction','inherit','gift','spouse'];
const causeStart = (first, gift = first) => ({ sale: first, auction: first, inherit: first, gift, spouse: gift });
export const causesFrom = { city: causeStart('2003-01'), ntpc: causeStart('2015-01', '2022-01'), taipei: causeStart('2003') };
export const AGES = ['young','work','old']; // 0–14、15–64、65 歲以上
export const MOVES = ['in','out'];
const DISTRICTS = [...TAIPEI_DISTRICTS, ...NTPC_DISTRICTS];
export const LAND_SEGMENTS = ['value', 'price']; // 公告土地現值、公告地價
// 住宅價格指數的分類。新北八個次分區各含一到三個行政區，不是 29 區；北大特區是臺北大學特定區。
export const NTPC_INDEX_SEGMENTS = ['全市','大樓','公寓','板橋土城','中和永和','三重蘆洲','新莊','新店','樹林三峽鶯歌','汐止','淡水'];
export const NTPC_INDEX_QUARTER_SEGMENTS = ['新成屋','北大特區','淡海新市鎮','林口新市鎮','副都心及頭前重劃區','板南線(板橋段)','板南線(土城段)','中和永和線','三重新莊線','三重蘆洲線','新店線','淡水線','環狀線'];
// 營造工程物價指數的基本分類，兩市與全國的分類相同。
export const COST_SEGMENTS = ['總指數','材料類','水泥及其製品類','砂石及級配類','磚瓦瓷類','金屬製品類','木材及其製品類','塑膠製品類','油漆塗裝類','機電設備類','瀝青及其製品類','雜項類','勞務類','工資類','機具設備租金類'];
// 屋齡（年）：不到 10、10～19、20～29、30～39、40～49、50 以上。
export const AGE_BANDS = ['lt10','y10','y20','y30','y40','y50'];
// 中古屋房型：lift 電梯大樓（tower 11 樓以上＋mid 華廈，10 樓以下有電梯）、walkup 公寓（5 樓以下無電梯）、house 透天厝。all 為全部中古屋。
export const HOME_TYPES = ['tower','mid','walkup','house'];
export const TYPE_SEGMENTS = ['all','lift',...HOME_TYPES];
// 坪數（權狀坪數，已扣車位）：不到 15、15～24、25～34、35～49、50 以上。坪數與屋齡都分全部、電梯大樓、公寓三組，避免把房型差異當成坪數或屋齡差異。
export const SIZE_BANDS = ['lt15','s15','s25','s35','s50'];
export const CROSS_TYPES = ['all','lift','walkup'];
const cross = bands => CROSS_TYPES.flatMap(t => bands.map(b => t + '-' + b));
export const SIZE_SEGMENTS = cross(SIZE_BANDS), HOME_AGE_SEGMENTS = cross(AGE_BANDS);
// 新承做購屋貸款的借款人年齡（歲）、年收入（萬元）與房屋屋齡（年）：[下限, 上限)，沒有上限的省略。分界是來源組距的倍數。
export const BUYER_GROUPS = {
  buyer_age: { a20: [20, 30], a30: [30, 40], a40: [40, 50], a50: [50, 60], a60: [60] },
  buyer_income: { i0: [0, 60], i60: [60, 100], i100: [100, 200], i200: [200, 300], i300: [300] },
  buyer_home_age: { h0: [0, 3], h3: [3, 12], h12: [12, 21], h21: [21, 30], h30: [30] },
};
// 房屋稅使用類別。self 自住（含公益出租）、other 非自住住家用、business 營業、half 營業減半、office 醫院診所與事務所、nonhome 非住家非營業、exempt 免稅（只有件數）。
export const HOUSE_TAX_SEGMENTS = ['self', 'other', 'business', 'half', 'office', 'nonhome', 'exempt'];
// 2025 年度起的住家用八類，前三類合計是 self，後五類合計是 other：全國單一自住、其他自住、公益出租、出租達租金標準或繼承共有、起造人待銷售 2 年內、超過 2 年、其他非自住、不計入全國戶數。
export const HOUSE_TAX_NEW = 2025;
export const HOUSE_TAX_KINDS = ['sole', 'self', 'welfare', 'rented', 'unsold2', 'unsold', 'other', 'uncounted'];
export const OWNER_SEGMENTS = ['h1', 'h2', 'h3', 'h4', 'h5']; // 持有 1、2、3、4 戶、5 戶以上
// 建商試算列出的房型格局：'1' 是套房或 1 房（登錄分不出來），其他是「房-衛」。
export const LAYOUT_KEYS = ['1', '2-1', '2-2', '3-2', '3-3', '4-2', '4-3'];
export const SOCIAL_STAGES = ['done', 'building', 'planned']; // 已完工、興建中（含已決標待開工）、規劃中
const HOME_AREAS = [...TAIPEI_DISTRICTS, ...NTPC_DISTRICTS, ...CITIES];

export const SOURCES = {
  'ntpc-land': { org: '新北市地政局', title: '買賣移轉棟數', cadence: 'monthly', host: 'i.land.ntpc.gov.tw', also: ['data.ntpc.gov.tw'] },
  'taipei-land': { org: '臺北市地政局', title: '房市交易與住宅價格指數', cadence: 'monthly', host: 'land.gov.taipei', also: ['data.taipei', 'maps.land.gov.taipei'] },
  'jcic-cbc': { org: '聯徵中心', title: '新承做房貸縣市統計', cadence: 'quarterly', host: 'www.jcic.org.tw', also: ['www.cbc.gov.tw', 'member.jcic.org.tw'] },
  'cbc-loan': { org: '中央銀行', title: '五大銀行新承做購屋貸款、房貸與建築貸款餘額', cadence: 'monthly', host: 'www.cbc.gov.tw' },
  'moi-afford': { org: '內政部地政司', title: '房價負擔能力指標', cadence: 'quarterly', host: 'www.moi.gov.tw', also: ['www.land.moi.gov.tw', 'pip.moi.gov.tw'] },
  'moi-lvr': { org: '內政部', title: '不動產成交案件實際資訊', cadence: 'every 10 days', host: 'plvr.land.moi.gov.tw' },
  'moi-landreg': { org: '內政部統計處', title: '建物所有權登記', cadence: 'monthly', host: 'statis.moi.gov.tw' },
  'moi-ris': { org: '內政部戶政司', title: '村里戶數、單一年齡人口與遷入遷出', cadence: 'monthly', host: 'data.gov.tw' },
  'dgbas-cost': { org: '行政院主計總處', title: '營造工程物價指數', cadence: 'monthly', host: 'data.gov.tw', also: ['ws.dgbas.gov.tw'] },
  'dgbas-cpi': { org: '行政院主計總處', title: '消費者物價指數', cadence: 'monthly', host: 'data.gov.tw', also: ['ws.dgbas.gov.tw'] },
  'taipei-dbas': { org: '臺北市政府主計處', title: '臺北市營造工程物價指數與房租指數', cadence: 'monthly', host: 'data.gov.tw', also: ['tsis.dbas.gov.taipei'] },
  'ntpc-dbas': { org: '新北市政府主計處', title: '新北市營造工程物價指數', cadence: 'monthly', host: 'data.gov.tw', also: ['data.ntpc.gov.tw'] },
  'dgbas-fies': { org: '行政院主計總處', title: '家庭收支調查', cadence: 'yearly', host: 'www.stat.gov.tw' },
  'dgbas-labour': { org: '行政院主計總處', title: '人力資源調查縣市別失業率', cadence: 'every 6 months', host: 'data.gov.tw' },
  'fia-tax': { org: '財政部財政資訊中心', title: '綜合所得稅各區所得統計、非自住房屋歸戶統計、房屋稅使用類別統計', cadence: 'yearly', host: 'data.gov.tw', also: ['www.fia.gov.tw'] },
  'moi-land': { org: '內政部地政司', title: '歷年公告土地現值與公告地價調幅', cadence: 'yearly', host: 'opdadm.moi.gov.tw' },
  'moi-permit': { org: '內政部統計處', title: '核發建築物建造執照與使用執照統計', cadence: 'monthly', host: 'statis.moi.gov.tw' },
  'moi-bulletin': { org: '內政部統計處', title: '內政統計通報：低度使用住宅與待售新成屋', cadence: 'every 6 months', host: 'ws.moi.gov.tw' },
  'taipei-uro': { org: '臺北市都市更新處', title: '核定之都市更新案清冊', cadence: 'monthly', host: 'uro.gov.taipei' },
  'taipei-cmo': { org: '臺北市建築管理工程處', title: '危老重建計畫核准案件', cadence: 'monthly', host: 'cmo.gov.taipei' },
  'ntpc-uro': { org: '新北市政府都市更新處', title: '都市更新與危老重建核准案件', cadence: 'irregular', host: 'www.uro.ntpc.gov.tw', also: ['data.ntpc.gov.tw'] },
  'taipei-social': { org: '臺北市政府都市發展局', title: '社會住宅興建工程戰情中心', cadence: 'irregular', host: 'hms.udd.gov.taipei' },
  'ntpc-social': { org: '新北市政府城鄉發展局', title: '社會住宅推動統計表', cadence: 'irregular', host: 'www.planning.ntpc.gov.tw' },
  'hurc-social': { org: '國家住宅及都市更新中心', title: '中央興辦社會住宅進度', cadence: 'irregular', host: 'sh.hurc.org.tw' },
};

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/, QUARTER = /^\d{4}Q[1-4]$/, HALF = /^\d{4}H[12]$/, YEAR = /^\d{4}$/;

// complete: every listed area×segment must be present (no zero filling).
// total: batch must carry expect.total and the sum of rows must equal it.
// from: first period in which a segment is comparable; earlier rows are refused and not expected.
export const METRICS = {
  building_transfers: { source: 'ntpc-land', unit: '棟', period: MONTH, areas: NTPC_DISTRICTS, segments: ['all'], integer: true, complete: true, total: true, min: 0 },
  taipei_transactions: { source: 'taipei-land', unit: '件', period: MONTH, areas: [...TAIPEI_DISTRICTS, '台北市'], segments: ['all'], integer: true, min: 0 },
  taipei_transaction_amount: { source: 'taipei-land', unit: '億元', period: MONTH, areas: [...TAIPEI_DISTRICTS, '台北市'], segments: ['all'], min: 0 },
  taipei_district_change: { source: 'taipei-land', unit: '區', period: MONTH, areas: ['台北市'], segments: ['up','down','flat'], integer: true, min: 0, max: 12 },
  // Taipei yearbook table 10: building ownership transfers by sale (買賣), per district per year. Not the same as taipei_transactions (實價登錄件數).
  taipei_building_transfers: { source: 'taipei-land', unit: '棟', period: YEAR, areas: TAIPEI_DISTRICTS, segments: ['all'], integer: true, complete: true, total: true, min: 0 },
  // 建物移轉棟數，按登記原因。三個指標口徑相同：全市每月（內政部）、新北各區每月、台北各區每年。
  city_transfer_causes: { source: 'moi-landreg', unit: '棟', period: MONTH, areas: CITIES, segments: CAUSES, from: causesFrom.city, integer: true, complete: true, min: 0 },
  ntpc_transfer_causes: { source: 'ntpc-land', unit: '棟', period: MONTH, areas: NTPC_DISTRICTS, segments: CAUSES, from: causesFrom.ntpc, integer: true, complete: true, total: true, min: 0 },
  taipei_transfer_causes: { source: 'taipei-land', unit: '棟', period: YEAR, areas: TAIPEI_DISTRICTS, segments: CAUSES, from: causesFrom.taipei, integer: true, complete: true, total: true, min: 0 },
  // 台北市預售屋解約，依申報季。行政區從 2025Q1 起，更早只有全市。filings 是同季預售屋買賣申報總件數，用來算占比。
  presale_cancellations: { source: 'taipei-land', unit: '件', period: QUARTER, areas: [...TAIPEI_DISTRICTS, '台北市'], segments: ['all'], integer: true, min: 0 },
  presale_filings: { source: 'taipei-land', unit: '件', period: QUARTER, areas: ['台北市'], segments: ['all'], integer: true, complete: true, min: 1 },
  // 預售新案：銷售前向地政局申報備查的建案數與總戶數，依申報季。台北的戶數只有全市。新北季報到 2025Q2 為止，
  // list 是內政部「預售備查建案」清冊逐案歸季，會漏掉後來撤銷或沒有日期的案子，比季報略少，所以分開存，不接成同一列數字。
  taipei_presale_cases: { source: 'taipei-land', unit: '案', period: QUARTER, areas: TAIPEI_DISTRICTS, segments: ['all'], integer: true, complete: true, total: true, min: 0 },
  taipei_presale_homes: { source: 'taipei-land', unit: '戶', period: QUARTER, areas: ['台北市'], segments: ['all'], integer: true, complete: true, min: 0 },
  ntpc_presale_cases: { source: 'ntpc-land', unit: '案', period: QUARTER, areas: NTPC_DISTRICTS, segments: ['all'], integer: true, complete: true, total: true, min: 0 },
  ntpc_presale_homes: { source: 'ntpc-land', unit: '戶', period: QUARTER, areas: NTPC_DISTRICTS, segments: ['all'], integer: true, complete: true, total: true, min: 0 },
  ntpc_presale_list_cases: { source: 'moi-lvr', unit: '案', period: QUARTER, areas: NTPC_DISTRICTS, segments: ['all'], integer: true, complete: true, total: true, min: 0 },
  ntpc_presale_list_homes: { source: 'moi-lvr', unit: '戶', period: QUARTER, areas: NTPC_DISTRICTS, segments: ['all'], integer: true, complete: true, total: true, min: 0 },
  // 公告土地現值（value，每年）與公告地價（price，重新規定地價的年份才有）的調幅，和上一次公告比。官方公布值，不由總額推算。
  city_land_change: { source: 'moi-land', unit: '%', period: YEAR, areas: CITIES, segments: LAND_SEGMENTS, min: -50, max: 150 },
  taipei_land_change: { source: 'taipei-land', unit: '%', period: YEAR, areas: [...TAIPEI_DISTRICTS, '台北市'], segments: LAND_SEGMENTS, min: -50, max: 150 },
  ntpc_land_change: { source: 'ntpc-land', unit: '%', period: YEAR, areas: [...NTPC_DISTRICTS, '新北市'], segments: LAND_SEGMENTS, min: -50, max: 150 },
  // 公告土地現值總額 ÷ 土地面積。all 全部土地、urban 都市土地；台北全市都是都市土地，兩者相同，只存 urban。
  taipei_land_avg: { source: 'taipei-land', unit: '元/平方公尺', period: YEAR, areas: [...TAIPEI_DISTRICTS, '台北市'], segments: ['urban'], integer: true, complete: true, min: 1 },
  ntpc_land_avg: { source: 'ntpc-land', unit: '元/平方公尺', period: YEAR, areas: [...NTPC_DISTRICTS, '新北市'], segments: ['all', 'urban'], integer: true, min: 1 },
  // 已登記建物（含店面、辦公等非住宅）依屋齡分組，每月一期快照。新北 undated 為沒有完工日期；台北的來源把這類建物併入 50 年以上，分不出來。
  ntpc_building_age: { source: 'ntpc-land', unit: '棟', period: MONTH, areas: NTPC_DISTRICTS, segments: [...AGE_BANDS, 'undated'], integer: true, complete: true, total: true, min: 0 },
  taipei_building_age: { source: 'taipei-land', unit: '棟', period: MONTH, areas: TAIPEI_DISTRICTS, segments: AGE_BANDS, integer: true, complete: true, total: true, min: 0 },
  housing_price_index: { source: 'taipei-land', unit: '點', period: MONTH, areas: ['台北市'], segments: ['全市','大樓','公寓','小宅'], complete: true, min: 1, max: 1000 },
  // 官方住宅價格指數，兩市各自編製、基期不同，數值不能直接相比：台北 107 年＝100，新北 114 年＝100。台北各區只有季資料。
  taipei_district_price_index: { source: 'taipei-land', unit: '點', period: QUARTER, areas: [...TAIPEI_DISTRICTS, '台北市'], segments: ['all'], complete: true, min: 1, max: 1000 },
  ntpc_price_index: { source: 'ntpc-land', unit: '點', period: MONTH, areas: ['新北市'], segments: NTPC_INDEX_SEGMENTS, complete: true, min: 1, max: 1000 },
  ntpc_price_index_quarter: { source: 'ntpc-land', unit: '點', period: QUARTER, areas: ['新北市'], segments: NTPC_INDEX_QUARTER_SEGMENTS, complete: true, min: 1, max: 1000 },
  // 營造工程物價指數，110 年＝100，涵蓋所有營造工程（含道路、橋梁），不只住宅。新北只公布總指數；建築工程（不含土木）只有全國有。
  // 台北總指數從 1981 年起，分項從 2003 年起。
  taipei_construction_cost: { source: 'taipei-dbas', unit: '點', period: MONTH, areas: ['台北市'], segments: COST_SEGMENTS, from: Object.fromEntries(COST_SEGMENTS.map(s => [s, s === '總指數' ? '1981-01' : '2003-01'])), complete: true, min: 1, max: 1000 },
  ntpc_construction_cost: { source: 'ntpc-dbas', unit: '點', period: MONTH, areas: ['新北市'], segments: ['總指數'], complete: true, min: 1, max: 1000 },
  national_construction_cost: { source: 'dgbas-cost', unit: '點', period: MONTH, areas: ['全國'], segments: [...COST_SEGMENTS, '建築工程'], complete: true, min: 1, max: 1000 },
  // 消費者物價指數的房租類，110 年＝100，含還在住的舊租約，所以變動比新簽租金慢。新北沒有自己的房租指數。all 是總指數，rent 是房租。
  taipei_rent_index: { source: 'taipei-dbas', unit: '點', period: MONTH, areas: ['台北市'], segments: ['rent'], complete: true, min: 1, max: 1000 },
  national_cpi: { source: 'dgbas-cpi', unit: '點', period: MONTH, areas: ['全國'], segments: ['all', 'rent'], complete: true, min: 1, max: 1000 },
  new_mortgage_ltv: { source: 'jcic-cbc', unit: '%', period: QUARTER, areas: CITIES, segments: ['all'], complete: true, min: 0.01, max: 100 },
  new_mortgage_rate: { source: 'jcic-cbc', unit: '%', period: QUARTER, areas: CITIES, segments: ['all'], complete: true, min: 0.01, max: 30 },
  // 各行政區新承做房貸，含兩市合計，樣本數是貸款筆數。來源不列不到 10 筆的區，所以不要求每區都有。
  // loan 平均貸款額度、appraisal 平均銀行鑑價；ltv 貸款占鑑價（加權）、ratio 鑑價占成交價。
  district_loan_amount: { source: 'jcic-cbc', unit: '千元', period: QUARTER, areas: HOME_AREAS, segments: ['loan', 'appraisal'], integer: true, min: 1 },
  district_loan_ratio: { source: 'jcic-cbc', unit: '%', period: QUARTER, areas: HOME_AREAS, segments: ['ltv', 'ratio'], min: 1, max: 200 },
  district_loan_rate: { source: 'jcic-cbc', unit: '%', period: QUARTER, areas: HOME_AREAS, segments: ['all'], min: 0.01, max: 30 },
  // 買方輪廓：新承做購屋貸款的筆數，只含有貸款的買方。各組相加等於該地區全部筆數，來源進階查詢查不到的個位數筆數除外。
  ...Object.fromEntries(Object.entries(BUYER_GROUPS).map(([m, g]) => [m, { source: 'jcic-cbc', unit: '筆', period: QUARTER, areas: [...CITIES, '全國'], segments: Object.keys(g), integer: true, complete: true, min: 0 }])),
  // 全國數字，沒有縣市別。五大銀行：台銀、合庫、土銀、華銀、一銀。
  house_loan_rate: { source: 'cbc-loan', unit: '%', period: MONTH, areas: ['全國'], segments: ['all'], complete: true, min: 0.01, max: 30 },
  // 資金面，全國。餘額為月底未償還總額；金額為五大銀行當月新承做，2008-11 起銀行名單由彰銀換成土銀。
  house_loan_amount: { source: 'cbc-loan', unit: '百萬元', period: MONTH, areas: ['全國'], segments: ['all'], integer: true, complete: true, min: 1 },
  house_loan_balance: { source: 'cbc-loan', unit: '百萬元', period: MONTH, areas: ['全國'], segments: ['all'], integer: true, complete: true, min: 1 },
  construction_loan_balance: { source: 'cbc-loan', unit: '百萬元', period: MONTH, areas: ['全國'], segments: ['all'], integer: true, complete: true, min: 1 },
  // 房貸負擔率＝中位數住宅價格貸款月攤還額 ÷ 中位數月家戶可支配所得；房價所得比＝中位數住宅價格 ÷ 中位數家戶可支配所得。
  housing_loan_burden: { source: 'moi-afford', unit: '%', period: QUARTER, areas: [...CITIES, '全國'], segments: ['all'], complete: true, min: 1, max: 200 },
  housing_price_income: { source: 'moi-afford', unit: '倍', period: QUARTER, areas: [...CITIES, '全國'], segments: ['all'], complete: true, min: 1, max: 50 },
  // 實價登錄逐筆彙總，依交易月。價格列附樣本數，沒有可用成交的區不送列；全市中位數由逐筆計算，不是各區平均。
  home_sales: { source: 'moi-lvr', unit: '件', period: MONTH, areas: [...TAIPEI_DISTRICTS, ...NTPC_DISTRICTS], segments: HOME_SEGMENTS, from: HOME_FROM, integer: true, complete: true, total: true, min: 0 },
  home_unit_price: { source: 'moi-lvr', unit: '萬元/坪', period: MONTH, areas: HOME_AREAS, segments: HOME_SEGMENTS, from: HOME_FROM, min: 5, max: 500 },
  home_unit_price_mean: { source: 'moi-lvr', unit: '萬元/坪', period: MONTH, areas: HOME_AREAS, segments: HOME_SEGMENTS, from: HOME_FROM, min: 5, max: 500 },
  home_total_price: { source: 'moi-lvr', unit: '萬元', period: MONTH, areas: HOME_AREAS, segments: HOME_SEGMENTS, from: HOME_FROM, min: 1 },
  // 中古屋依房型、坪數、屋齡，期別為季，但每期都是到該季為止的近 4 季合計，各區樣本才夠。2021Q2 是第一期：2020 年 7 月起不再另列「套房」，更早的分類不同。
  home_type_sales: { source: 'moi-lvr', unit: '件', period: QUARTER, areas: DISTRICTS, segments: HOME_TYPES, integer: true, complete: true, total: true, min: 0 },
  home_type_price: { source: 'moi-lvr', unit: '萬元/坪', period: QUARTER, areas: HOME_AREAS, segments: TYPE_SEGMENTS, min: 5, max: 500 },
  home_size_price: { source: 'moi-lvr', unit: '萬元/坪', period: QUARTER, areas: HOME_AREAS, segments: SIZE_SEGMENTS, min: 5, max: 500 },
  home_age_price: { source: 'moi-lvr', unit: '萬元/坪', period: QUARTER, areas: HOME_AREAS, segments: HOME_AGE_SEGMENTS, min: 5, max: 500 },
  // 房型格局，每期是到該月為止的 12 個月。件數是單戶大樓、華廈、公寓；各價位的格局、坪數與車位統計是批次附的 doc，存在 batches.detail，每批整份換掉。
  home_layouts: { source: 'moi-lvr', unit: '件', period: MONTH, areas: CITIES, segments: HOME_SEGMENTS, integer: true, complete: true, total: true, min: 0, doc: 'layouts' },
  // 戶籍統計，月底數，41 區。遷入遷出是當月人數，含同市其他區，不含同一區內搬家。
  households: { source: 'moi-ris', unit: '戶', period: MONTH, areas: DISTRICTS, segments: ['all'], integer: true, complete: true, total: true, min: 1 },
  population: { source: 'moi-ris', unit: '人', period: MONTH, areas: DISTRICTS, segments: AGES, integer: true, complete: true, total: true, min: 0 },
  population_moves: { source: 'moi-ris', unit: '人', period: MONTH, areas: DISTRICTS, segments: MOVES, integer: true, complete: true, total: true, min: 0 },
  // 所得與就業。household_income 是每戶可支配所得；district_income 是每個申報戶的綜合所得總額，兩者定義不同，不可相接。
  household_income: { source: 'dgbas-fies', unit: '元', period: YEAR, areas: [...CITIES, '全國'], segments: ['median', 'mean'], integer: true, complete: true, min: 100000 },
  district_income: { source: 'fia-tax', unit: '千元', period: YEAR, areas: DISTRICTS, segments: ['median', 'mean'], integer: true, complete: true, min: 1 },
  // 非自住住家用房屋的持有人數，依在該市持有的戶數。年度 N 是 N-1 年 7 月到 N 年 6 月。不含法人與共有房屋；戶數不含自住的房子。
  // 兩市各自歸戶，同一人在兩市都有就各算一次，不可相加。2025 年度起來源不分縣市。
  extra_home_owners: { source: 'fia-tax', unit: '人', period: YEAR, areas: CITIES, segments: OWNER_SEGMENTS, integer: true, complete: true, min: 0 },
  // 房屋稅使用類別，年度同上，2015 年度起。2025 年度起自住要設戶籍，self 與 other 不可和以前直接比；kind 是新制的住家用八類，2025 年度起才有。
  house_tax_cases: { source: 'fia-tax', unit: '件', period: YEAR, areas: CITIES, segments: HOUSE_TAX_SEGMENTS, integer: true, complete: true, total: true, min: 0 },
  house_tax_amount: { source: 'fia-tax', unit: '千元', period: YEAR, areas: CITIES, segments: HOUSE_TAX_SEGMENTS.filter(s => s !== 'exempt'), integer: true, complete: true, total: true, min: 0 },
  home_tax_kind_cases: { source: 'fia-tax', unit: '件', period: YEAR, areas: CITIES, segments: HOUSE_TAX_KINDS, integer: true, complete: true, total: true, min: 0 },
  home_tax_kind_amount: { source: 'fia-tax', unit: '千元', period: YEAR, areas: CITIES, segments: HOUSE_TAX_KINDS, integer: true, complete: true, total: true, min: 0 },
  unemployment_rate: { source: 'dgbas-labour', unit: '%', period: HALF, areas: [...CITIES, '全國'], segments: ['all'], complete: true, min: 0.1, max: 30 },
  // 供給量：來源只到縣市層級，不拆行政區。build 建照（核准興建）、use 使照（完工），只取住宿類（H類）住宅。
  home_permit_floor: { source: 'moi-permit', unit: '平方公尺', period: MONTH, areas: CITIES, segments: PERMIT_KINDS, integer: true, complete: true, min: 0 },
  home_permit_cases: { source: 'moi-permit', unit: '件', period: MONTH, areas: CITIES, segments: PERMIT_KINDS, integer: true, complete: true, min: 0 },
  unsold_new_homes: { source: 'moi-bulletin', unit: '宅', period: QUARTER, areas: CITIES, segments: ['all'], integer: true, complete: true, min: 1 },
  // 低度使用（用電）住宅，每半年。low 是平均每月用電 60 度以下的宅數，all 是同一張表的房屋稅籍住宅總數；比率由兩者相除。
  low_use_homes: { source: 'moi-bulletin', unit: '宅', period: HALF, areas: CITIES, segments: ['low', 'all'], integer: true, complete: true, min: 1 },
  // 都市更新與危老重建，依核定（核准）年，件數。一案算在核定那一年，不代表開工；最後一年只到清冊的截止日（批次的 source_version）。
  // 台北都更分成核定未開工 approved、施工中 building、已完工 done；台北危老分成有效 valid、核准已失效 void。新北的清冊沒有這些欄位。
  taipei_renewal_cases: { source: 'taipei-uro', unit: '件', period: YEAR, areas: TAIPEI_DISTRICTS, segments: ['approved', 'building', 'done'], integer: true, complete: true, total: true, min: 0 },
  ntpc_renewal_cases: { source: 'ntpc-uro', unit: '件', period: YEAR, areas: NTPC_DISTRICTS, segments: ['all'], integer: true, complete: true, total: true, min: 0 },
  taipei_unsafe_cases: { source: 'taipei-cmo', unit: '件', period: YEAR, areas: TAIPEI_DISTRICTS, segments: ['valid', 'void'], integer: true, complete: true, total: true, min: 0 },
  ntpc_unsafe_cases: { source: 'ntpc-uro', unit: '件', period: YEAR, areas: NTPC_DISTRICTS, segments: ['all'], integer: true, complete: true, total: true, min: 0 },
  // 社會住宅戶數現況，每月一次。樣本數為案件數。分不出行政區的記在全市那一列（不是全市合計）。shared：台北的都更、聯開分回，來源不分進度。
  taipei_social_homes: { source: 'taipei-social', unit: '戶', period: MONTH, areas: [...TAIPEI_DISTRICTS, '台北市'], segments: [...SOCIAL_STAGES, 'shared'], integer: true, complete: true, total: true, min: 0 },
  ntpc_social_homes: { source: 'ntpc-social', unit: '戶', period: MONTH, areas: [...NTPC_DISTRICTS, '新北市'], segments: SOCIAL_STAGES, integer: true, complete: true, total: true, min: 0 },
  central_social_homes: { source: 'hurc-social', unit: '戶', period: MONTH, areas: [...TAIPEI_DISTRICTS, ...NTPC_DISTRICTS], segments: SOCIAL_STAGES, integer: true, complete: true, total: true, min: 0 },
  // 整戶住宅租賃，依訂約季。租金只取一般市場案件；件數另列社會住宅與包租轉租，看得出排除了多少。
  home_rentals: { source: 'moi-lvr', unit: '件', period: QUARTER, areas: [...TAIPEI_DISTRICTS, ...NTPC_DISTRICTS], segments: RENT_SEGMENTS, integer: true, complete: true, total: true, min: 0 },
  home_rent_unit: { source: 'moi-lvr', unit: '元/坪', period: QUARTER, areas: HOME_AREAS, segments: ['all'], min: 200, max: 6000 },
  home_rent_total: { source: 'moi-lvr', unit: '元', period: QUARTER, areas: HOME_AREAS, segments: ['all'], min: 1000 },
  // 毛投報率＝租金單價中位 × 12 ÷ 同季中古屋單價中位。兩邊都滿 10 件才有；樣本數記較少的一邊。
  home_rent_yield: { source: 'moi-lvr', unit: '%', period: QUARTER, areas: HOME_AREAS, segments: ['all'], min: 0.1, max: 20 },
  home_rent_yield_price: { source: 'moi-lvr', unit: '萬元/坪', period: QUARTER, areas: HOME_AREAS, segments: ['all'], min: 5, max: 500 },
  // 同上四項，但每期是到該季為止的近 4 季合計，2024Q3 起。由逐筆租約計算，不是四個單季中位數的平均。
  home_rent4_unit: { source: 'moi-lvr', unit: '元/坪', period: QUARTER, areas: HOME_AREAS, segments: ['all'], min: 200, max: 6000 },
  home_rent4_total: { source: 'moi-lvr', unit: '元', period: QUARTER, areas: HOME_AREAS, segments: ['all'], min: 1000 },
  home_rent4_yield: { source: 'moi-lvr', unit: '%', period: QUARTER, areas: HOME_AREAS, segments: ['all'], min: 0.1, max: 20 },
  home_rent4_yield_price: { source: 'moi-lvr', unit: '萬元/坪', period: QUARTER, areas: HOME_AREAS, segments: ['all'], min: 5, max: 500 },
  // 估算值：社會住宅包租代管的租金還原成市價。只做新北（台北誤差太大），只供對照，不計入上面任何一項。
  home_rent4_social: { source: 'moi-lvr', unit: '元/坪', period: QUARTER, areas: NTPC_DISTRICTS, segments: ['all'], min: 200, max: 6000 },
  // 各區各房型的月租，每期是到該季為止的近 4 季。件數是兩市各房型用到的租約；各區的月租範圍是批次附的 doc，存在 batches.detail，每批整份換掉。
  home_rent_kinds: { source: 'moi-lvr', unit: '件', period: QUARTER, areas: CITIES, segments: RENT_KINDS, integer: true, complete: true, total: true, min: 0, doc: 'rentkinds' },
};

export const LIMITS = { bodyBytes: 256 * 1024, rows: 2000, pageSize: 500, clockSkewSec: 300 };
