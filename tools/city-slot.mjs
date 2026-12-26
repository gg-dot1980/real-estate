// 讓七個縣市用雙北的抓取程式：把 src/ 和 tools/ 複製到暫存資料夾，「台北市」的位置換成該縣市，再執行 fetch-sources.mjs。
// 這樣定義、核對規則都和雙北相同。每一條替換都要剛好對得上，原程式改寫了就會停下來，不會默默抓錯。
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { districtsOf, nameOf } from './city-store.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// lvr：實價登錄檔名的開頭。jcic：聯徵查詢網的縣市代號。en：財政部報表的英文名。land：地價調幅檔的欄名。
export const CODES = {
  keelung: { lvr: 'c', jcic: 'C', en: 'Keelung City', land: 'Keelung_City' }, taoyuan: { lvr: 'h', jcic: 'H', en: 'Taoyuan City', land: 'Taoyuan_AnnualGrowthRate' },
  hsinchu: { lvr: 'o', jcic: 'O', en: 'Hsinchu City', land: 'Hsinchu_City' }, hsinchucounty: { lvr: 'j', jcic: 'J', en: 'Hsinchu County', land: 'Hsinchu_County' },
  taichung: { lvr: 'b', jcic: 'B', en: 'Taichung City', land: 'Taichung_AnnualGrowthRate' }, tainan: { lvr: 'd', jcic: 'D', en: 'Tainan City', land: 'Tainan_AnnualGrowthRate' },
  kaohsiung: { lvr: 'e', jcic: 'E', en: 'Kaohsiung City', land: 'Kaohsiung_AnnualGrowthRate' } };
export const plain = (city, area) => city === 'keelung' ? area.replace(/^基隆(?=.+區$)/, '') : area; // 來源的區名沒有「基隆」
export const UNKNOWN = '不明', LOAN_SINCE = '2021Q1';

// [檔案, 原文, 改成, 出現次數]。這時「台北市」「臺北市」已經換成該縣市。
function rules(city, name, official, all) {
  const k = CODES[city], n = all.length + 29;
  return [
    ['src/registry.js', /export const TAIPEI_DISTRICTS = \[[^\]]*\];/g, `export const TAIPEI_DISTRICTS = ${JSON.stringify(all)};`, 1],
    ['tools/lvr.mjs', /'a_lvr_land_/g, `'${k.lvr}_lvr_land_`, 3],
    ['tools/lvr.mjs', 'export const CITY = { a: [', `export const CITY = { ${k.lvr}: [`, 1], ['tools/lvr.mjs', 'CITY.a[0]', `CITY.${k.lvr}[0]`, 5],
    ['tools/lvr.mjs', 'need(other <= seen / 100,', 'need(other <= seen / 50,', 1], // 透天多的縣市，歸不進四種房型的稍多
    ['tools/lvr.mjs', /(export function parse(?:Lvr|Rent)Csv\([^\n]*\) \{\n)/g, '$1  if (text == null) return [];\n', 2],
    ['tools/rentkinds.mjs', /(export function parseRentKinds\([^\n]*\) \{\n)/g, '$1  if (text == null) return [];\n', 1],
    // 件數少的縣市，有些檔沒有預售或租賃的部分。新竹市沒有行政區，用路名判斷。
    ['tools/fetch-sources.mjs', 'if (r.error || r.status !== 0) throw new Error(`unzip ${n}', `if (r.status === 11 && /^${k.lvr}_lvr_land_[bc]/.test(n)) return [n, null];\n      if (r.error || r.status !== 0) throw new Error(\`unzip \${n}`, 1],
    ...(city === 'hsinchu' ? [['tools/fetch-sources.mjs', "return [n, r.stdout.toString('utf8')];", "const text = r.stdout.toString('utf8');\n      if (/^o_lvr_land_[abc]/.test(n)) { const land = read(n.replace('.csv', '_land.csv')); return [n, hsinchuDistricts(text, HSINCHU_ROADS, land.status === 0 ? land.stdout.toString('utf8') : '', HSINCHU_SECTIONS)]; }\n      return [n, n === 'o_lvr_buildcase.csv' ? hsinchuCases(text, HSINCHU_ROADS, HSINCHU_SECTIONS) : text];", 1],
      ['tools/fetch-sources.mjs', "import { spawnSync } from 'node:child_process';", "import { hsinchuCases, hsinchuDistricts } from './rentkind-years.mjs';\nconst [HSINCHU_ROADS, HSINCHU_SECTIONS] = await Promise.all(['roads', 'sections'].map(async f => JSON.parse((await import('node:fs')).readFileSync(new URL(`./hsinchu-${f}.json`, import.meta.url), 'utf8'))));\nimport { spawnSync } from 'node:child_process';", 1]] : []),
    ['tools/buyers.mjs', `${name}: 'A'`, `${name}: '${k.jcic}'`, 1],
    // 查詢網短時間內查太多次會暫時不給結果。七個縣市的查詢多，放慢速度，被擋時多等一下。
    ['tools/buyers.mjs', 'for (let i = 0; i < 4; i++) {', 'for (let i = 0; i < 6; i++) {', 1], ['tools/buyers.mjs', 'await wait(pause.ms * (i ? 4 : 1));', 'await wait(i ? 20000 * i : 2000);', 1],
    // 查詢網不列 0 筆的季別；各組相加仍要等於全市。
    ['tools/buyers.mjs', "const ps = [...out.keys()].sort(); contiguous(ps, 'query');", "for (let q = from; q <= to; q = nextQuarter(q)) if (!out.has(q)) out.set(q, 0);\n  const ps = [...out.keys()].sort(); contiguous(ps, 'query');", 1],
    ['tools/housetax.mjs', "'Taipei City'", `'${k.en}'`, 1], ['tools/owners.mjs', "'Taipei City'", `'${k.en}'`, 1],
    ['tools/income.mjs', `${official}_Taipei_City_`, `${official}_${k.en.replace(' ', '_')}_`, 1], ['tools/income.mjs', '=== 41,', `=== ${n},`, 1], ['tools/income.mjs', 'areas: 41 }', `areas: ${n} }`, 1],
    ['tools/income.mjs', `|新北市)(.+區)$/`, '|新北市)(.+[區市鎮鄉])$/', 1],
    ['tools/people.mjs', `|新北市)(.+區)$/`, '|新北市)(.+[區市鎮鄉])$/', 1], ['tools/people.mjs', 'String(c[iArea]).match', `String(c[iArea]).replace(/\\s/g, '').replace(/^(${official})(三民|鳳山)[一二]$/, '$1$2區').match`, 1],
    ['tools/people.mjs', '.size === 41,', `.size === ${n},`, 1], ['tools/people.mjs', 'areas: 41,', `areas: ${n},`, 1], ['tools/people.mjs', 'codspc0=0,2,3,2,', 'codspc0=0,28,', 1],
    ['tools/land.mjs', "at('Taipei_AnnualGrowthRate')", `at('${k.land}')`, 1],
    ['tools/loanarea.mjs', '< .01, `${p} ${c}: district', '< .02, `${p} ${c}: district', 1], // 10 筆以下的區不公布，小區多的縣市差得多一點
    ['tools/mortgage.mjs', `if (r[1] !== '${name}' && r[1] !== '新北市') continue;`, `if ((r[1] !== '${name}' && r[1] !== '新北市') || r[0] < '${LOAN_SINCE}') continue;`, 1],
    ['tools/loanarea.mjs', 'if (!CITIES.includes(r[1])) continue;', `if (!CITIES.includes(r[1]) || r[0] < '${LOAN_SINCE}'${city === 'hsinchu' ? " || (area && r[1] === '新竹市')" : ''}) continue;`, 1], // 縣市合併、升格以前用舊名稱，已經存好，不重讀
    ...(city === 'hsinchu' ? [['tools/loanarea.mjs', 'for (const p of ps) for (const c of CITIES) {', "for (const p of ps) for (const c of CITIES) { if (c === '新竹市') continue; // 只有全市", 1]] : []),
    ['tools/newcases.mjs', "'f_lvr_buildcase.csv'", `'${k.lvr}_lvr_buildcase.csv'`, 1], ['tools/newcases.mjs', 'if (NTPC_DISTRICTS.includes(l.split', 'if (TAIPEI_DISTRICTS.includes(l.split', 1],
    ['tools/newcases.mjs', 'rows = NTPC_DISTRICTS.map(a => { const v = mine', 'rows = TAIPEI_DISTRICTS.map(a => { const v = mine', 1],
    ['tools/newcases.mjs', 'if (date && id) { need(date === id, `case number says ${id}, not ${date}`); both++; }', 'if (date && id) { off += date !== id; both++; }', 1], // 少數案號和日期不符，以日期為準
    ['tools/newcases.mjs', 'let filled = 0, both = 0;', 'let filled = 0, both = 0, off = 0;', 1], ['tools/newcases.mjs', "need(both > 100, 'case list", "need(both > 20 && off <= Math.max(2, both / 100), 'case list", 1],
    ['tools/newcases.mjs', 'periods = [...new Set(list.cases.map(c => c.period))].filter(p => p >= from && p <= to).sort();', 'periods = []; for (let q = from; q <= to; q = back(q, -1)) periods.push(q);', 1], // 整季沒有新案的縣市也要存 0
    ['tools/newcases.mjs', "await part('taipei-land'", "if (0) await part('taipei-land'", 1], ['tools/newcases.mjs', "await part('ntpc-land'", "if (0) await part('ntpc-land'", 1],
    ...(['keelung', 'hsinchu', 'hsinchucounty'].includes(city) ? [['tools/income.mjs', 'export function parseSurvey(buf, year) {', SURVEY, 1]] : []),
  ];
}
// 直轄市和其他縣市在家庭收支調查表的不同欄組，分開讀。
const SURVEY = `export function parseSurvey(buf, year) {
  const got = {}, title = \`民國\${+year - 1911}年\`;
  for (const area of Object.values(AREAS)) for (const s of readXls(buf)) {
    const label = Object.keys(AREAS).find(k => AREAS[k] === area); let col = -1;
    for (let r = 0; r < 300; r++) {
      const v = Array.from({ length: 32 }, (_, c) => s.cell(r, c)), t = v.map(clean);
      if (/^民國\\d+年$/.test(t[0])) { need(t[0] === title, \`survey: table is for \${t[0]}\`); col = -1; }
      const at = t.indexOf(label); if (at > 0) { col = at; continue; }
      if (t.some(x => x === '總平均' || /^..[縣市]$/.test(x))) col = -1;
      const key = /^(一|二)、所得收入總計(\\(平均數\\))?$/.test(t[0]) ? 'receipts' : /^(二|三)、非消費支出$/.test(t[0]) ? 'fees' : t[0] === '可支配所得(平均數)' ? 'mean' : t[0] === '可支配所得(中位數)' ? 'median' : null;
      if (col > 0 && key && (got[key] ||= {})[area] == null) { need(typeof v[col] === 'number' && v[col] > 0, \`survey: bad \${key} for \${area}\`); got[key][area] = v[col]; }
    }
  }
  for (const a of Object.values(AREAS)) {
    need(['receipts', 'fees', 'mean', 'median'].every(k => got[k]?.[a] > 0), \`survey: \${year} \${a} incomplete\`);
    need(Math.abs(got.receipts[a] - got.fees[a] - got.mean[a]) <= 2 && got.median[a] < got.mean[a], \`survey: \${year} \${a} does not add up\`);
  }
  return { mean: got.mean, median: got.median };
}
function parseSurveyOfTaipei(buf, year) {`;

export function slotFiles(city, read) {
  const name = nameOf(city), official = name.replace('台', '臺'), out = {};
  const all = [...districtsOf(city).map(a => plain(city, a)), ...(city === 'hsinchu' ? [UNKNOWN] : [])];
  for (const dir of ['src', 'tools']) for (const f of read.list(dir)) out[`${dir}/${f}`] = read.text(`${dir}/${f}`).replaceAll('台北市', name).replaceAll('臺北市', official);
  const people = city === 'hsinchu' ? all.length - 1 : all.length;
  for (const [f, from, to, times] of rules(city, name, official, all)) {
    const n = from instanceof RegExp ? (out[f]?.match(from) || []).length : (out[f] || '').split(from).length - 1;
    if (n !== times) throw new Error(`${city} ${f}: 「${String(from).slice(0, 60)}」出現 ${n} 次，應該是 ${times} 次`);
    out[f] = from instanceof RegExp ? out[f].replace(from, to) : out[f].split(from).join(to);
  }
  // 戶籍和所得有行政區，不需要「不明」。
  if (people !== all.length) for (const f of ['tools/people.mjs', 'tools/income.mjs']) out[f] = out[f].replaceAll(`${all.length + 29}`, `${people + 29}`).replace(/import \{([^}]*)\bTAIPEI_DISTRICTS\b([^}]*)\} from '..\/src\/registry.js';/, `import {$1TAIPEI_DISTRICTS as ALL_DISTRICTS$2} from '../src/registry.js';\nconst TAIPEI_DISTRICTS = ALL_DISTRICTS.filter(a => a !== '${UNKNOWN}');`);
  return out;
}
const disk = { list: dir => readdirSync(join(root, dir)).filter(f => /\.(m?js)$/.test(f) && !/^(city|refresh)-/.test(f)), text: f => readFileSync(join(root, f), 'utf8') };
export const slotSource = city => slotFiles(city, disk);
// 寫到 dir，回傳可以執行的 fetch-sources.mjs。
export function writeSlot(city, dir) {
  rmSync(dir, { recursive: true, force: true });
  for (const d of ['src', 'tools', 'web']) mkdirSync(join(dir, d), { recursive: true });
  for (const [f, text] of Object.entries(slotSource(city))) writeFileSync(join(dir, f), text);
  for (const f of ['package.json', 'tools/hsinchu-roads.json', 'tools/hsinchu-sections.json', 'web/regions.json', 'web/cities.json']) cpSync(join(root, f), join(dir, f));
  cpSync(join(root, 'web/geo'), join(dir, 'web/geo'), { recursive: true });
  return join(dir, 'tools/fetch-sources.mjs');
}
