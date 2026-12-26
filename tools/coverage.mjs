// 資料完成度：看 dist/data 裡每個縣市實際有哪些資料，27 項等權，有＝1、部分＝0.5、沒有＝0。
// 部分＝只有一部分的行政區或類別，或中間缺年份；開始年份較晚不扣分。本站推估、借用全國的數字不算有。由 tools/site.mjs 寫進全國頁。
const some = x => Array.isArray(x) ? x.some(some) : x && typeof x === 'object' ? Object.values(x).some(some) : x != null;

// feed：讀該分區的資料檔。city：縣市全名。id：數列名稱的開頭。districts：該縣市的行政區。回傳 [項目, 分數, 說明]。
export function coverage(feed, city, id, districts) {
  const at = (f, path) => path.split('/').reduce((o, k) => o?.[k], feed(f));
  const all = (f, ...paths) => paths.every(p => some(at(f, p)?.[city])) ? 1 : 0;
  const areas = (f, path) => { const v = at(f, path), n = districts.filter(d => some(v?.[d])).length; return n > districts.length / 2 ? 1 : 0; };
  const type = k => { const d = feed('transfers').districts[city]?.values; return !!d && districts.filter(a => some(d[a]?.[k])).length > districts.length / 2; };
  const half = (v, why) => v ? [0.5, why] : [0];
  const years = feed('transfers').districts[city]?.years.map(Number) || [], gap = years.length > 0 && years.at(-1) - years[0] + 1 !== years.length;
  const series = feed('index').series, whole = series[id] && !series[id].est, own = feed('renewal').social[id] || feed('renewal').social[id === 'newtaipei' ? 'ntpc' : id];
  const causes = ['inherit', 'gift', 'auction'].filter(type), plans = ['renewal', 'unsafe'].filter(k => some(feed('renewal').plans[k]?.[city]));
  const change = areas('land', `series/${id}_land_change/values`), average = areas('land', `series/${id}_land_avg/values`);
  return [
    ['買賣移轉棟數', at('transfers', 'cities')?.[city]?.sale ? 1 : 0], ['繼承、贈與、法拍', at('transfers', 'cities')?.[city]?.inherit ? 1 : 0],
    ['各區成交件數與單價', areas('prices', 'areas')], ['房型、坪數、屋齡價格', all('types', 'areas', 'series')], ['房型格局', all('layouts', 'homes')], ['租金與投報率', all('rents', 'areas')],
    ['預售新案', some(feed('supply').newcases[`${id}_presale_list_cases`]) || some(feed('supply').newcases[`${id}_presale_cases`]) ? 1 : 0], ['建照與使照', all('supply', 'series/home_permit_floor/values')],
    ['待售新成屋', all('supply', 'series/unsold_new_homes/values')], ['低度使用住宅', all('supply', 'series/low_use_homes/values')],
    ['房貸利率與成數', all('mortgage', 'series/new_mortgage_ltv/values', 'series/new_mortgage_rate/values')], ['各區房貸', ...(areas('loanareas', 'areas') ? [1] : half(all('loanareas', 'areas'), '只有全市'))],
    ['房貸負擔與房價所得比', all('mortgage', 'series/housing_loan_burden/values', 'series/housing_price_income/values')], ['買方年齡、收入、屋齡', all('buyers', 'series/buyer_age/values', 'series/buyer_income/values', 'series/buyer_home_age/values')],
    ['人口與家戶', all('people', 'cities')], ['所得與失業率', all('income', 'survey/values', 'jobless/values')], ['多屋族與房屋稅', all('income', 'owners/values', 'housetax/cases/values')], ['全市地價調幅', all('land', 'series/city_land_change/values')],
    ['官方房價指數', ...(whole ? [1] : half(some(series[`${id}_official`]), { taoyuan: '只含住宅大樓', hsinchu: '只含六層以上電梯大樓，沒有分區' }[id]))],
    ['各區買賣移轉', ...(type('sale') ? gap ? [0.5, '中間缺 2019、2024、2025 年'] : [1] : [0])],
    ['各區繼承、贈與、法拍', ...(causes.length === 3 ? [1] : half(causes.length, '只有' + causes.map(k => ({ inherit: '繼承', gift: '贈與', auction: '法拍' })[k]).join('、')))],
    ['各區屋齡', all('ages', 'cities')], ['都更與危老', ...(plans.length === 2 ? [1] : half(plans.length, plans[0] === 'renewal' ? '只有都更' : '只有危老'))],
    ['社會住宅', ...(some(own?.areas) ? [1] : half(districts.some(d => some(feed('renewal').social.central?.areas[d])), '只有中央興辦的'))],
    ['各區公告現值', ...(change && average ? [1] : half(change || average, change ? '只有調幅，沒有每坪現值' : '只有每坪現值'))],
    ['預售解約', some(feed('series').series.presale_cancellations.values[city]) ? 1 : 0], ['自己的營造成本指數', some(feed('index').costs[id]) ? 1 : 0],
  ];
}
export const percent = items => Math.round(items.reduce((s, i) => s + i[1], 0) / items.length * 100);
