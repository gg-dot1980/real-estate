// 用雙北的資料檔（dist/data/taipei-newtaipei，和 /api/v1/* 同樣的內容）加上七個縣市的資料列，產生其他分區的資料檔。
// 期別一律跟著雙北的檔走。縣市還沒有的期別留空白，不拿別的數字頂替。
import { CITY, OTHERS, REGIONS, Store, districtsOf, loadExtra, nameOf, range, toIndex, toPeriod, unitOf } from './city-store.mjs';

export const HOME = 'taipei-newtaipei', BOTH = ['taipei', 'newtaipei'], UNKNOWN = '不明';
export const FEEDS = ['ages', 'buyers', 'income', 'index', 'land', 'layouts', 'loanareas', 'mortgage', 'people', 'prices', 'prices-all', 'renewal', 'rents', 'series', 'snapshot', 'supply', 'transfers', 'typeareas', 'types'];
const LVR = 'https://plvr.land.moi.gov.tw/DownloadOpenData', TAINAN = 'https://data.tainan.gov.tw/';
const SITE = { taoyuan: 'https://data.tycg.gov.tw/', tainan: TAINAN };
const SEGMENTS = ['existing', 'new', 'presale'], TYPES = ['tower', 'mid', 'walkup', 'house'], CAUSES = ['sale', 'auction', 'inherit', 'gift', 'spouse'], AGES = ['young', 'work', 'old'];
const entries = (list, f) => Object.fromEntries(list.map(x => [x, f(x)]));
// 只要有一格沒有數字就不加總；loose 時把沒有當成 0，全部都沒有才是 null。
const strict = v => v.length && v.every(x => x != null) ? v.reduce((a, b) => a + b, 0) : null;
const loose = v => v.some(x => x != null) ? v.reduce((a, b) => a + (b || 0), 0) : null;
const months = y => range(`${y}-01`, `${y}-12`), lastOf = (p, n) => range(toPeriod(toIndex(p) - n + 1, unitOf(p)), p);
export const quarterOfMonth = m => `${m.slice(0, 4)}Q${Math.ceil(+m.slice(5) / 3)}`;

// 沒有官方指數的縣市：各區中古屋每坪單價（近 4 季，依件數加權），用最近一季各區的件數當固定權重。2018 年平均＝100。
export function ownIndex(s, city) {
  const sum = new Map(), full = new Set(), key = (a, q) => a + '|' + q;
  let first = Infinity, top = -Infinity;
  for (const [area, seg, l] of s.list('home_unit_price')) {
    if (seg !== 'existing' || area === nameOf(city)) continue;
    l.v.forEach((v, i) => {
      const n = l.n?.[i]; if (!v || !n) return;
      const m = toPeriod(toIndex(l.p) + i, '-'), q = toIndex(quarterOfMonth(m)), x = sum.get(key(area, q)) || [0, 0]; x[0] += v * n; x[1] += n; sum.set(key(area, q), x);
      if (+m.slice(5) % 3 === 0) full.add(q); if (q < first) first = q; if (q > top) top = q;
    });
  }
  const areas = [...new Set([...sum.keys()].map(k => k.split('|')[0]))], last = full.has(top) ? top : top - 1;
  const year = (a, q) => { const x = [0, 1, 2, 3].map(j => sum.get(key(a, q - j))).filter(Boolean), n = x.reduce((t, y) => t + y[1], 0); return [n >= 20 ? x.reduce((t, y) => t + y[0], 0) / n : null, n]; };
  const base = entries(areas, a => year(a, last)), out = [];
  for (let q = first + 3; q <= last; q++) {
    let up = 0, w = 0; for (const a of areas) { const [p] = year(a, q), [b, n] = base[a]; if (p && b) { up += n * p / b; w += n; } }
    out.push(w ? Math.round(1e4 * up / w) / 100 : null);
  }
  const P = range(toPeriod(first + 3, 'Q'), toPeriod(last, 'Q')), y18 = out.filter((_, i) => P[i].startsWith('2018')), mean = y18.reduce((a, b) => a + b, 0) / y18.length;
  return { periods: P, values: out.map(v => v == null ? null : Math.round(v / mean * 1e4) / 100) };
}

// 一個縣市在每個資料檔裡的部分。t(k)：雙北的資料檔。
function cityParts(c, s, extra, t) {
  const name = nameOf(c), ds = districtsOf(c), all = [name, ...ds], F = {}, memo = {};
  // 資料列 → { periods, values: { 地區: { 類別: [] } } }
  const table = (metric, from) => {
    const span = s.span(metric); if (!span) return null;
    const P = range(from || span[0], span[1]), values = {};
    for (const [a, g] of s.list(metric)) if (all.includes(a)) (values[a] ||= {})[g] = s.row(metric, a, g, P);
    return { periods: P, values };
  };
  const yearly = (metric, a, y) => strict(s.row(metric, a, 'all', months(y)));
  F.prices = P => Object.fromEntries(all.map(a => [a, entries(SEGMENTS, g => {
    const get = (m, what) => s.row(m, a, g, P, what);
    return { n: a === name ? P.map((_, i) => loose([...ds, UNKNOWN].map(d => s.get('home_sales', d, g) ? s.row('home_sales', d, g, [P[i]])[0] : null))) : get('home_sales'),
      u: get('home_unit_price'), un: get('home_unit_price', 'n'), m: get('home_unit_price_mean'), t: get('home_total_price'), tn: get('home_total_price', 'n') };
  })]));
  F.rents = (P, Y) => {
    const count = (g, p) => loose(ds.map(d => s.row('home_rentals', d, g, [p])[0])), cell = (pre, a, ps) => {
      const get = (m, what) => s.row(pre + m, a, 'all', ps, what);
      return { r: get('unit'), rn: get('unit', 'n'), t: get('total'), tn: get('total', 'n'), y: get('yield'), yn: get('yield', 'n'), p: get('yield_price') };
    };
    return { areas: entries(all, a => ({ ...cell('home_rent_', a, P), ...entries(['market', 'social', 'sublet'], g => a === name ? P.map(p => count(g, p)) : s.row('home_rentals', a, g, P)) })),
      year: entries(all, a => ({ ...cell('home_rent4_', a, Y), s: s.row('home_rent4_social', a, 'all', Y), sn: s.row('home_rent4_social', a, 'all', Y, 'n') })) };
  };
  F.types = (P, at) => {
    const series = {}, areas = {}, sales = {};
    for (const m of ['home_type_price', 'home_size_price', 'home_age_price']) for (const [a, g] of s.list(m)) {
      const x = { v: s.row(m, a, g, P), n: s.row(m, a, g, P, 'n').map(n => n ?? 0) }; if (x.v.some(v => v != null)) (series[a] ||= {})[g] = x;
      const y = { v: s.row(m, a, g, at), n: s.row(m, a, g, at, 'n').map(n => n ?? 0) }; if (y.v.some(v => v != null)) (areas[a] ||= {})[g] = y;
    }
    for (const [a, g] of s.list('home_type_sales')) if (all.includes(a)) { const v = s.row('home_type_sales', a, g, at); if (v.some(x => x != null)) (sales[a] ||= {})[g] = v; }
    sales[name] = entries(TYPES, g => at.map((_, i) => [...ds, UNKNOWN].reduce((n, a) => n + (s.row('home_type_sales', a, g, at)[i] || 0), 0)));
    return { series, areas, sales };
  };
  // 有各區每月買賣移轉的縣市（桃園、台南）
  const monthly = s.span('district_sales'), DP = monthly && range(...monthly);
  F.transfers = () => {
    const d = table('city_transfer_causes'), out = { periods: d.periods, cities: d.values, districts: {} }; if (!monthly) return out;
    const auctions = !!s.span('district_auctions'), years = [...new Set(DP.map(p => p.slice(0, 4)))].filter(y => ds.some(a => yearly('district_sales', a, y) != null)), L = DP.slice(-12);
    const over = (m, a) => strict(s.row(m, a, 'all', L)), pick = (sale, auction, none) => entries(CAUSES, k => k === 'sale' ? sale : k === 'auction' && auctions ? auction : none);
    out.districts[name] = { years, values: entries(ds, a => pick(years.map(y => yearly('district_sales', a, y)), years.map(y => yearly('district_auctions', a, y)), years.map(() => null))),
      recent: ds.some(a => over('district_sales', a) != null) ? { from: L[0], to: L[11], values: entries(ds, a => pick(over('district_sales', a), over('district_auctions', a), null)) } : null, source_url: SITE[c] };
    return out;
  };
  F.people = (base, priceP) => {
    const { periods: P, points, years } = base, recent = range(base.recent.from, base.recent.to), over = (a, g, ps) => strict(s.row('population_moves', a, g, ps));
    const sum = (m, g) => P.map(p => strict(ds.map(a => s.row(m, a, g, [p])[0]))), net = (a, ps) => { const i = over(a, 'in', ps), o = over(a, 'out', ps); return i == null || o == null ? null : i - o; };
    const homes = (list, ps) => { const v = ps.map(p => strict(list.map(a => s.row('households', a, 'all', [p])[0]))).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const rate = (n, list, ps) => { const h = homes(list, ps); return n == null || !h ? null : [n, Math.round(h), +(n / h * 1000).toFixed(2)]; };
    const { from, to } = base.sales.deals, now = range(from, to), before = lastOf(toPeriod(toIndex(from) - 1, '-'), now.length), price = F.prices(priceP);
    const deals = ps => Object.fromEntries([...ds.map(a => [a, rate(ps.reduce((n, p) => n + (s.row('home_sales', a, 'existing', [p])[0] ?? 0), 0), [a], ps)]), [name, rate(ps.reduce((n, p) => n + (price[name].existing.n[priceP.indexOf(p)] || 0), 0), ds, ps)]]);
    return { cities: { [name]: { households: sum('households', 'all'), ...entries(AGES, g => sum('population', g)), in: sum('population_moves', 'in'), out: sum('population_moves', 'out') } },
      districts: entries(ds, a => ({ households: s.row('households', a, 'all', points), ...entries(AGES, g => s.row('population', a, g, points)), net: years.map(y => net(a, months(y))), recent: { in: over(a, 'in', recent), out: over(a, 'out', recent) } })),
      transfers: entries(Object.keys(base.sales.transfers), y => Object.fromEntries([...ds.map(a => [a, rate(monthly ? yearly('district_sales', a, y) : null, [a], months(y))]), [name, rate(strict(s.row('city_transfer_causes', name, 'sale', months(y))), ds, months(y))]])),
      now: deals(now), before: deals(before) };
  };
  F.price = years => {
    const values = {}, deals = {};
    for (const a of all) {
      if (!s.get('home_unit_price', a, 'existing')) continue;
      const x = years.map(y => { const v = s.row('home_unit_price', a, 'existing', months(y)), n = s.row('home_unit_price', a, 'existing', months(y), 'n'); let k = 0, w = 0; v.forEach((u, i) => { if (n[i]) { k += n[i]; w += u * n[i]; } }); return [k ? +(w / k).toFixed(2) : null, k]; });
      values[a] = x.map(y => y[0]); deals[a] = x.map(y => y[1]);
    }
    return { values, deals };
  };
  F.loanareas = P => {
    const out = {}, get = (m, a, g) => s.row(m, a, g, P);
    for (const a of all) {
      if (!s.get('district_loan_amount', a, 'loan') && !s.get('district_loan_rate', a)) continue;
      const n = P.map(() => null); for (const [m, g] of [['district_loan_amount', 'loan'], ['district_loan_amount', 'appraisal'], ['district_loan_ratio', 'ltv'], ['district_loan_ratio', 'ratio'], ['district_loan_rate', 'all']]) s.row(m, a, g, P, 'n').forEach((x, i) => { if (x != null) n[i] = x; });
      out[a] = { n, loan: get('district_loan_amount', a, 'loan'), appraisal: get('district_loan_amount', a, 'appraisal'), ltv: get('district_loan_ratio', a, 'ltv'), ratio: get('district_loan_ratio', a, 'ratio'), rate: get('district_loan_rate', a, 'all') };
    }
    return out;
  };
  F.loans = ({ period, price_period }) => {
    const x = F.loanareas([period]), out = {};
    for (const a in x) { const d = x[a]; if (d.n[0] == null || d.ltv[0] == null) continue; out[a] = { ...entries(['appraisal', 'n', 'loan', 'ltv', 'ratio', 'rate'], k => d[k][0]), price: s.row('home_type_price', a, 'all', [price_period])[0], deals: s.row('home_type_price', a, 'all', [price_period], 'n')[0] ?? 0 }; }
    return out;
  };
  F.newcases = () => Object.fromEntries(['cases', 'homes'].map(k => [`${c}_presale_list_${k}`, { ...table('presale_list_' + k), source_url: LVR }]));
  F.land = () => { const d = table('district_land_change'); return { city_land_change: table('city_land_change'), ...(d && { [c + '_land_change']: { unit: '%', ...d, source_url: c === 'tainan' ? TAINAN : 'https://www.klcg.gov.tw/' } }) }; };
  F.index = () => { const own = extra.index[c] || {}; if (own[c]) return own; const { periods, values } = ownIndex(s, c); return { [c]: { base: '2018 年平均', est: true, periods, values: { 全市: values }, source_url: LVR }, ...own }; };
  F.series = years => {
    const d = table('city_transfer_causes'), sale = d.values[name].sale, out = { taipei_monthly_transfers: { unit: '棟', periods: d.periods, values: { [name]: sale } } };
    out.taipei_building_transfers = { unit: '棟', periods: years, values: { [name]: years.map(y => strict(s.row('city_transfer_causes', name, 'sale', months(y)))), ...(monthly && entries(ds, a => years.map(y => yearly('district_sales', a, y)))) } };
    if (monthly) out.building_transfers = { unit: '棟', periods: DP, values: { ...entries(ds, a => s.row('district_sales', a, 'all', DP)),
      [name]: s.row('city_transfer_causes', name, 'sale', DP).map((v, i) => v ?? (DP[i] > d.periods.at(-1) ? strict(ds.map(a => s.row('district_sales', a, 'all', [DP[i]])[0])) : null)) } };
    return out;
  };
  const once = k => (...a) => memo[k + JSON.stringify(a)] ||= F[k](...a);
  return { name, table, ...entries(Object.keys(F), once) };
}

// ---- 合併：期別不同的資料對齊到同一段期間，長度等於期數的陣列一起移動。
const isMap = o => !!o && typeof o === 'object' && !Array.isArray(o);
const move = (x, n, map) => Array.isArray(x) ? x.length === n ? map.map(i => i < 0 ? null : x[i]) : x : isMap(x) ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, move(v, n, map)])) : x;
function fill(a, b) { for (const k in b) { if (isMap(a[k]) && isMap(b[k])) fill(a[k], b[k]); else if (a[k] == null) a[k] = b[k]; } return a; }
export function merge(list) {
  const own = list.filter(Boolean); if (!own.length) return null;
  const P = [...new Set(own.flatMap(x => x.periods))].sort(), periods = range(P[0], P.at(-1)), out = {};
  for (const { periods: p, ...rest } of own) { const at = new Map(p.map((x, i) => [x, i])); fill(out, move(rest, p.length, periods.map(x => at.get(x) ?? -1))); }
  return { periods, ...out };
}
const mergeSeries = list => Object.fromEntries([...new Set(list.flatMap(x => Object.keys(x)))].map(k => { const p = list.map(x => x[k]).filter(Boolean); return [k, p.length === 1 ? p[0] : merge(p)]; }));
const national = d => ({ ...d, values: d.values?.['全國'] ? { 全國: d.values['全國'] } : {} });
const nationalSeries = s => Object.fromEntries(Object.entries(s).map(([k, d]) => [k, national(d)]).filter(([, d]) => Object.keys(d.values).length));
const assign = list => Object.assign({}, ...list);

// home：雙北的資料檔 { 檔名: 內容 }。kinds：各分區現有的房型租金（tools/rentkind-years.mjs 寫的）。回傳 { 分區: { 檔名: 內容 } }。
export function regionFeeds({ home, stores, extra, kinds }) {
  const t = k => structuredClone(home[k]), parts = Object.fromEntries(OTHERS.map(c => [c, cityParts(c, stores[c], extra, t)])), out = {};
  for (const r of REGIONS) {
    if (r.key === HOME) continue;
    const both = r.cities.includes('taipei'), P = r.cities.filter(c => !BOTH.includes(c)), of = f => P.map(c => structuredClone(f(parts[c], c))), old = f => both ? [f] : [], o = out[r.key] = {};
    const base = { complete: true, batch_seq: 0, version: null };
    o.snapshot = t('snapshot');
    for (const k of ['prices', 'prices-all']) { const d = t(k); o[k] = { ...d, areas: assign([...old(d.areas), ...of(p => p.prices(d.periods))]) }; }
    { const d = t('rents'), x = of(p => p.rents(d.periods, d.year.periods)); o.rents = { ...base, periods: d.periods, areas: assign([...old(d.areas), ...x.map(y => y.areas)]), year: { periods: d.year.periods, areas: assign([...old(d.year.areas), ...x.map(y => y.year)]) }, ...kinds[r.key] }; }
    { const d = t('types'), x = of(p => p.types(d.periods, d.at)), names = P.map(nameOf);
      o.types = { ...d, areas: assign([...old(d.areas), ...x.map(y => y.areas)]), sales: assign([...old(d.sales), ...x.map(y => y.sales)]), series: assign([...old(d.series), ...x.map((y, i) => ({ [names[i]]: y.series[names[i]] || {} }))]) };
      const all = assign([...old(t('typeareas').series), ...x.map(y => y.series)]); for (const n of names) delete all[n]; o.typeareas = { complete: true, series: all }; }
    { const d = t('index'); o.index = { ...base, series: assign([...old(d.series), ...of(p => p.index())]), costs: both ? d.costs : { national: d.costs.national }, rents: d.rents }; }
    { const d = t('supply'), keys = ['home_permit_floor', 'home_permit_cases', 'unsold_new_homes', 'low_use_homes'];
      o.supply = { ...base, series: mergeSeries([...old(d.series), ...of(p => entries(keys, k => p.table(k)))]), newcases: assign([...old(d.newcases), ...of(p => p.newcases())]) }; }
    { const d = t('renewal'), { _, ...central } = extra.central, plans = both ? d.plans : {}, social = both ? d.social : {};
      for (const c of P) for (const k in extra.plans[c] || {}) plans[k] = { ...plans[k], [nameOf(c)]: extra.plans[c][k] };
      social.central = { ...(both ? social.central : _), areas: assign([...old(d.social.central.areas), ...P.map(c => central[c])]) };
      for (const c of P) if (extra.social[c]) social[c] = extra.social[c];
      o.renewal = { ...base, plans, social }; }
    { const d = t('transfers'), x = of(p => p.transfers()); o.transfers = { ...base, ...merge([...old({ periods: d.periods, cities: d.cities }), ...x.map(y => ({ periods: y.periods, cities: y.cities }))]), source_url: both ? d.source_url : 'https://statis.moi.gov.tw/micst/webMain.aspx?sys=100&funid=defjsp', districts: assign([...old(d.districts), ...x.map(y => y.districts)]) }; }
    { const d = t('people'), x = of(p => p.people({ periods: d.periods, points: d.points, years: d.years, recent: d.recent, sales: d.sales }, home['prices-all'].periods)), s = d.sales;
      const cities = assign([...old(d.cities), ...x.map(y => y.cities)]), skip = Math.max(0, d.periods.findIndex((_, i) => Object.values(cities).every(y => y.households[i] != null))); // 新竹市 2015 年 1 月的年齡資料有誤，從大家都有的月份開始
      o.people = { ...d, periods: d.periods.slice(skip), cities: entries(Object.keys(cities), n => entries(Object.keys(cities[n]), k => cities[n][k].slice(skip))), districts: assign([...old(d.districts), ...x.map(y => y.districts)]),
        sales: { transfers: entries(Object.keys(s.transfers), y => assign([...old(s.transfers[y]), ...x.map(z => z.transfers[y])])), deals: { ...s.deals, now: assign([...old(s.deals.now), ...x.map(y => y.now)]), before: assign([...old(s.deals.before), ...x.map(y => y.before)]) } } }; }
    { const d = t('income'), keep = x => both ? x : national(x), put = (x, m) => ({ ...merge([keep(x), ...of(p => p.table(m))]), source_url: x.source_url }), H = d.housetax;
      const own = (x, m) => ({ ...merge([...old(x), ...of(p => p.table(m))]), source_url: x.source_url }), price = of(p => p.price(d.price.years));
      o.income = { ...d, survey: put(d.survey, 'household_income'), tax: put(d.tax, 'district_income'), jobless: put(d.jobless, 'unemployment_rate'), owners: put(d.owners, 'extra_home_owners'),
        price: { years: d.price.years, values: assign([...old(d.price.values), ...price.map(x => x.values)]), deals: assign([...old(d.price.deals), ...price.map(x => x.deals)]) },
        housetax: { cases: own(H.cases, 'house_tax_cases'), amount: own(H.amount, 'house_tax_amount'), kinds: { cases: own(H.kinds.cases, 'home_tax_kind_cases'), amount: own(H.kinds.amount, 'home_tax_kind_amount') } } }; }
    // 雙北有的數列沿用原來的單位和出處；沒有雙北的分區只留全國。
    const joined = (d, list) => { const s = mergeSeries([both ? d.series : nationalSeries(d.series), ...list]); for (const k in s) if (d.series[k]) s[k] = { ...s[k], unit: d.series[k].unit, source_url: d.series[k].source_url, published_at: d.series[k].published_at }; return s; };
    o.buyers = { ...base, series: joined(t('buyers'), of(p => entries(['buyer_age', 'buyer_income', 'buyer_home_age'], k => p.table(k)))) };
    o.land = { ...base, series: joined(t('land'), of(p => p.land())) };
    { const d = t('mortgage'); o.mortgage = { ...base, series: joined(d, of(p => entries(['new_mortgage_ltv', 'new_mortgage_rate', 'housing_loan_burden', 'housing_price_income'], k => p.table(k)))), districts: { ...d.districts, areas: assign([...old(d.districts.areas), ...of(p => p.loans(d.districts))]) } }; }
    { const d = t('loanareas'); o.loanareas = { ...d, areas: assign([...old(d.areas), ...of(p => p.loanareas(d.periods))]) }; }
    { const d = t('layouts'), pick = k => Object.fromEntries(r.cities.map(c => [nameOf(c), BOTH.includes(c) ? d[k][nameOf(c)] : extra.layouts[c][k]])); o.layouts = { ...d, homes: pick('homes'), builder: pick('builder') }; }
    { const d = t('series'), s = mergeSeries([...old(d.series), ...of(p => p.series(d.series.taipei_building_transfers.periods))]), sale = t('transfers');
      for (const k in d.series) s[k] ||= { unit: d.series[k].unit, periods: d.series[k].periods, values: {} };
      if (both) s.taipei_monthly_transfers = merge([{ periods: sale.periods, values: { 台北市: sale.cities['台北市'].sale } }, s.taipei_monthly_transfers]);
      for (const k in s) if (d.series[k]) s[k].unit = d.series[k].unit; o.series = { ...base, series: s }; }
    o.ages = { ...base, cities: assign([...old(t('ages').cities), ...P.filter(c => extra.ages[c]).map(c => ({ [nameOf(c)]: extra.ages[c] }))]) };
  }
  return out;
}
export const loadStores = () => Object.fromEntries(OTHERS.map(c => [c, Store.load(c)]));
export { CITY, loadExtra };
