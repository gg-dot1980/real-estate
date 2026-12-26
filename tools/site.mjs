// 產生 dist/：由 web/ 的一份程式，加上每個分區的縣市、界線與文字，做出六個分區的網站和全國圖入口。
//   node tools/site.mjs                     正式站（網址是 /taiwan、/taichung#types）
//   node tools/site.mjs --hash 輸出資料夾     單一網址的預覽（網址是 #taichung/types）
// dist/data/<分區>/*.json 是隨版資料，這支程式只改 snapshot.json 的版本號。改了 web/ 或版本號之後要重跑，測試會檢查 dist/ 是不是最新的。
import { readFileSync, writeFileSync, mkdirSync, cpSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coverage, percent } from './coverage.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), read = f => readFileSync(join(root, f), 'utf8'), json = f => JSON.parse(read(f)), J = JSON.stringify;
export const REGIONS = json('web/regions.json'), CITY = json('web/cities.json');
const VERSION = json('package.json').version;
// 載入順序有關係：後面的檔案用到前面的常數。
const ORDER = 'data rent supply newcases transfers people land priceindex costs ages renewal types buyers mortgage loans want linkstats start renthomes landlord sell zone kindrents links thermo app'.split(' ');
const KEY = { taipei: 'taipei', newtaipei: 'ntpc' }; // 資料數列名稱的開頭，其他縣市用自己的代號
const OFFICIAL = ['taipei', 'newtaipei', 'tainan']; // 有自己的官方房價指數，其他縣市用本站推估
const SMALL = ['taipei', 'keelung', 'hsinchu']; // 面積小，地圖一開始就放大
const LABEL = { taipei: '士林區', newtaipei: '烏來區', keelung: '基隆信義區', taoyuan: '大溪區', hsinchu: '香山區', hsinchucounty: '關西鎮', tainan: '新化區', kaohsiung: '六龜區', taichung: '西屯區' }; // 縣市名稱放在這一區上
const CORE = { // 「放大市區」的範圍
  newtaipei: '板橋區 三重區 中和區 永和區 新莊區 土城區 蘆洲區 泰山區 樹林區 五股區', taoyuan: '桃園區 八德區 中壢區 平鎮區 龜山區 蘆竹區',
  taichung: '中區 東區 南區 西區 北區 北屯區 西屯區 南屯區 潭子區 大里區', tainan: '中西區 東區 南區 北區 安平區 永康區 仁德區',
  kaohsiung: '鹽埕區 鼓山區 左營區 楠梓區 三民區 新興區 前金區 苓雅區 前鎮區 小港區 鳳山區', hsinchucounty: '竹北市 湖口鄉 新豐鄉 新埔鎮 竹東鎮 芎林鄉 寶山鄉' };
const HAND = { 'taipei-newtaipei': { box: { 台北市: [112, 82, 260, 250], 新北市: [70, 125, 250, 232] }, spots: { 台北市: [243, 215], 新北市: [330, 370] } } }; // 雙北沿用原來調好的位置
const NONE = { mon: '沒有找到每月買賣移轉棟數', nt: '沒有公布各行政區每月的買賣移轉棟數', ann: '沒有公布各行政區每年的買賣移轉棟數', tx: '沒有像台北市那樣每月公布成交件數新聞稿', amt: '沒有像台北市那樣每月公布成交總額', can: '沒有公布每季的預售解約件數' };
const APART = {
  桃園市: { nt: '桃園市政府公布的各區每月建物買賣移轉棟數，加總和內政部的全市數字相同。', ann: '由各區每月棟數加總，12 個月齊全的年度才列。' },
  台南市: { nt: '臺南市政府公布的各區每月建物買賣移轉棟數；2019 年 9 月和 2024、2025 年缺資料。', ann: '由各區每月棟數加總，2019 年和 2024、2025 年缺月份，所以沒有列。' } };

function bounds(geo, own) {
  const b = [1e9, 1e9, -1e9, -1e9];
  for (const g of geo.filter(own)) for (const [, x, y] of g.p.matchAll(/(-?[\d.]+)[, ](-?[\d.]+)/g)) { b[0] = Math.min(b[0], +x); b[1] = Math.min(b[1], +y); b[2] = Math.max(b[2], +x); b[3] = Math.max(b[3], +y); }
  return [b[0] - 4, b[1] - 4, b[2] - b[0] + 8, b[3] - b[1] + 8].map(v => Math.round(v));
}

// 每個分區自己的常數，放在程式最前面。CITY 的順序就是界線檔的 c 編號，CITIES 是畫面上的順序。
export function prelude(region, geo) {
  const { key, name, cities, show } = region, named = f => Object.fromEntries(cities.map((c, i) => [CITY[c].name, f(c, i)])), news = show.filter(c => !KEY[c]), hand = HAND[key];
  const box = hand?.box || named((c, i) => bounds(geo, g => g.c === i && (!CORE[c] || CORE[c].split(' ').includes(g.n))));
  const spots = hand?.spots || named((c, i) => geo.find(g => g.c === i && g.n === LABEL[c]).x);
  const high = show.filter(c => CITY[c].lux !== 5000).map(c => `${CITY[c].name.slice(0, 2)} ${CITY[c].lux.toLocaleString('en')} 萬`), other = show.filter(c => CITY[c].lux === 5000).map(c => CITY[c].name);
  const luxury = [...high, ...(other.length ? [other.join('、') + ' 5,000 萬'] : [])].join('、') + '元', pc = v => v.map(x => x + '%').join('、');
  const house = news.length ? show.map(c => `${CITY[c].name}：有申報且達標 ${pc(CITY[c].filed)}；沒有申報或沒達標 ${pc(CITY[c].none)}`).join('。') + '。依序是 1 戶、2 戶、3 到 4 戶、5 到 6 戶、7 戶以上'
    : '出租並申報租金、達當地一般租金標準：全國 4 戶以內 1.5%，5 到 6 戶 2%，7 戶以上 2.4%。沒有申報或沒達標：2 戶以內 3.2%，3 到 4 戶 3.8%，5 到 6 戶 4.2%，7 戶以上 4.8%。兩市相同';
  const calc = named(c => { const { name: _, houseTaxUrl, build, ...x } = CITY[c]; return x; });
  return `const REGION = ${J({ key, name })}, CITY = ${J(cities.map(c => CITY[c].name))}, CITIES = ${J(show.map(c => CITY[c].name))}, NEWS = ${J(news.map(c => CITY[c].name))}, EST = ${J(show.filter(c => !OFFICIAL.includes(c)).map(c => CITY[c].name))};
const ID = ${J(named(c => KEY[c] || c))}, FILE = ${J(named(c => c))}, COLOR = ${J(named((c, i) => `var(--k${i})`))}, LOANCOLOR = ${J(Object.fromEntries(show.map(c => [CITY[c].name, `var(--k${c === 'taipei' ? 0 : c === 'newtaipei' ? 1 : cities.indexOf(c)})`])))};
const BOX = ${J(box)}, ZOOMED = ${J(Object.fromEntries(cities.filter(c => SMALL.includes(c)).map(c => [CITY[c].name, 1])))}, SPOTS = ${J(spots)}, START = Math.max(0, CITY.indexOf(OPT.city));
const LOW = !CITY.includes('台北市'); // 沒有台北的分區房價低很多，地圖用較低的分級才看得出差別
const isCity = x => CITY.includes(x), short = n => { const t = n.replace(/^基隆(?=.+區$)/, ''); return t.length > 2 ? t.slice(0, -1) : t; };
const LACK = t => \`<p class="lack"><b>資料不足</b>\${t}</p>\`, NOTE_NONE = ${J(NONE)};
const APART = k => (${J(APART)})[CITY[S.city]]?.[k] || (k === 'ann' && !hasAreas('ann') ? CITY[S.city] + '各行政區的買賣移轉棟數資料不足，地圖和列表先留空。各區的成交件數可以切到「房價」看。' : k === 'mon' ? '內政部的全市每月買賣移轉棟數。各行政區的數字' + (hasAreas('nt') ? '請切換到「各區每月」。' : '資料不足。') : '');
const CALCS = ${J(calc)}, COSTS = ${J(Object.fromEntries(news.map(c => [CITY[c].name, [CITY[c].build.cost, CITY[c].build.base, CITY[c].build.note, CITY[c].build.url]])))};
const LUXTEXT = ${J(luxury)}, HOUSETEXT = ${J(house)}, HOUSEURL = ${J(Object.fromEntries(show.map(c => [CITY[c].name, [CITY[c].name + '房屋稅率', CITY[c].houseTaxUrl]])))};
const DATA = 'data/${key}/', HASH = OPT, HREF = OPT.paths ? '' : REGION.key + '/', ON = (t, e, f) => t.addEventListener(e, f, { passive: true, signal: OPT.signal });
const location = { get hash() { const h = window.location.hash.slice(1), k = OPT.paths ? h : h.split('/')[1]; return k ? '#' + k : ''; }, set hash(v) { window.location.hash = HREF + v.replace('#', ''); } };
const fetch = u => window.fetch(u + OPT.v).then(r => OPT.signal.aborted ? new Promise(() => {}) : r); // 換到別的分區後，舊的回應不再往下做
`;
}

// web/app 的文字以雙北為準。其他分區換掉名稱、區數與「兩市」；「雙北等 8 縣市」是法規用語，不換。
export function wording(text, region, count) {
  if (region.key === 'taipei-newtaipei') return text;
  const names = region.cities.map(c => CITY[c].name), n = names.length, group = n === 1 ? '全市' : n === 2 ? '兩市' : names.some(x => x.endsWith('縣')) ? '三縣市' : '三市';
  const one = [['<p class="mute">兩市的刻度相同，可以直接比較。</p>', '<p class="mute"></p>'], ['<p class="mute">兩市口徑和刻度相同，可以直接比較。</p>', '<p class="mute"></p>'], ['兩市圖表的刻度相同。', ''], ['兩市口徑相同，用同一個色階。', '各區用同一個色階。'],
    ['兩市分開統計，在兩市都有房子的人各算一次，所以兩個數字不能相加。在其他縣市的房子也不算在內。', '只算在本市的房子，其他縣市的不算在內。'], ['兩市走勢', '走勢'], ['兩市調幅', '每年調幅'], ['兩市與各區的完整歷史', '全市與各區的完整歷史'], ['兩市與全國', '全市與全國']];
  const three = [['兩個數字不能相加', '各縣市的數字不能相加'], ['在兩市都有房子', '在不只一個縣市有房子']];
  for (const [a, b] of [['雙北等 8 縣市', '@8'], ['雙北 41 區', `${region.name} ${count} 區`], ["line('41 區每個", `line('${count} 區每個`], ['雙北', region.name], ...(n === 1 ? one : n === 3 ? three : []), ['兩市', group], ['@8', '雙北等 8 縣市']]) text = text.replaceAll(a, b);
  return text;
}

export function appCode(region) {
  const geo = json(`web/geo/${region.key}.json`), code = ORDER.flatMap(f => [...(f === 'rent' ? [`const geo = ${J(geo)};`] : []), read(`web/app/${f}.js`)]).join('\n');
  return `window.startRegion = OPT => {\n${prelude(region, geo)}${wording(code, region, geo.length).replace(/^\/\/ .*$/gm, '')}\n};\n`;
}

// 全國頁的資料完成度：每個縣市看它所在的第一個分區，依固定順序列出，不隨百分比改變。[代號, 百分比, 沒有的項目, [部分有的項目, 說明]]
const LISTED = ['keelung', 'taipei', 'newtaipei', 'taoyuan', 'hsinchu', 'hsinchucounty', 'taichung', 'tainan', 'kaohsiung'];
export function completeness() {
  return LISTED.map(c => {
    const r = REGIONS.find(r => r.cities.includes(c)), geo = json(`web/geo/${r.key}.json`), n = r.cities.indexOf(c), files = {}, feed = f => files[f] ||= json(`dist/data/${r.key}/${f}.json`);
    const items = coverage(feed, CITY[c].name, KEY[c] || c, geo.filter(g => g.c === n).map(g => g.n));
    return [c, percent(items), items.filter(i => !i[1]).map(i => i[0]), items.filter(i => i[1] === 0.5).map(i => [i[0], i[2]])];
  });
}

export function build(paths = true) {
  const out = { 'main.js': read('web/main.js').replace('/*COVER*/[]', J(completeness())).replace("/*REGIONS*/[]", J(REGIONS.map(r => [r.key, r.name, r.show]))).replace('/*NAMES*/{}', J(Object.fromEntries(Object.entries(CITY).map(([k, c]) => [k, c.name])))), 'style.css': read('web/style.css'), 'data/nation.json': read('web/geo/nation.json') };
  out['index.html'] = read('web/index.html').replace('<!--region-->', () => read('web/page.html').trim()).replaceAll('?v=', '?v=' + VERSION).replace('>v0.17<', `>v${VERSION.replace(/\.0$/, '')}<`).replace('<html ', paths ? '<html data-paths ' : '<html ');
  for (const r of REGIONS) { out[`app-${r.key}.js`] = appCode(r); const f = `data/${r.key}/snapshot.json`; out[f] = J({ ...json('dist/' + f), version: VERSION }); }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--hash'), dir = i > 0 ? resolve(process.argv[i + 1]) : join(root, 'dist');
  if (i > 0) cpSync(join(root, 'dist/data'), join(dir, 'data'), { recursive: true });
  mkdirSync(join(dir, 'data'), { recursive: true });
  const files = build(i < 0); for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text);
  console.log(`${VERSION}：${Object.keys(files).length} 個檔案寫入 ${dir}`);
}
