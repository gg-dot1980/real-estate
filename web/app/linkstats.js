'use strict';
// 「我想🔍」各試算頁和「連動與政策」頁的計算，全部在瀏覽器用本站已有的官方資料算，不碰畫面。測試見 tests/analysis.test.mjs。
// 季以整數表示：年 × 4 ＋ 季 − 1。數列是 Map（季 → 值），缺期就沒有那一季，不補值。
const LS = (() => {
  const LAGS = 9, DRAWS = 5000, BLOCK = 8, MIN = 20; // 看 0 到 8 季後；重抽次數；區塊平均長度；至少要有的配對季數
  const WINDOW = 40, HARD = 200 / 3, EASY = 100 / 3; // 難易度比過去 40 季
  const qi = p => +p.slice(0, 4) * 4 + (p[4] === 'Q' ? +p[5] - 1 : Math.floor((+p.slice(5) - 1) / 3)), qs = i => `${Math.floor(i / 4)}Q${i % 4 + 1}`;
  const avg = a => a.reduce((x, y) => x + y, 0) / a.length;

  // ---------- 數列 ----------
  const quarterly = (P, V) => new Map(P.map((p, i) => [qi(p), V[i]]).filter(r => r[1] != null));
  // 月資料轉季：三個月都有才算。how：sum 加總、mean 平均、end 季底。
  function monthly(P, V, how) {
    const g = new Map(), out = new Map();
    P.forEach((p, i) => { const k = qi(p); (g.get(k) || g.set(k, []).get(k)).push(V[i]); });
    for (const [k, a] of g) if (a.length === 3 && !a.includes(null)) out.set(k, how === 'end' ? a[2] : how === 'sum' ? a[0] + a[1] + a[2] : avg(a));
    return out;
  }
  const change = (s, fn) => new Map([...s].filter(([k]) => s.has(k - 4)).map(([k, v]) => [k, fn(v, s.get(k - 4))]));
  const pct = s => change(s, (a, b) => 100 * (a / b - 1)), log = s => change(s, (a, b) => 100 * Math.log(a / b)), diff = s => change(s, (a, b) => a - b);
  const year = s => new Map([...s].filter(([k]) => [1, 2, 3].every(j => s.has(k - j))).map(([k, v]) => [k, v + s.get(k - 1) + s.get(k - 2) + s.get(k - 3)]));
  const over = (a, b) => new Map([...a].filter(([k]) => b.has(k)).map(([k, v]) => [k, 100 * v / b.get(k)]));

  // ---------- 相關 ----------
  function corr(a, b) {
    const n = a.length, ma = avg(a), mb = avg(b); let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; ab += x * y; aa += x * x; bb += y * y; }
    return aa && bb ? ab / Math.sqrt(aa * bb) : null;
  }
  // 配對：x 早 lag 季，y 在 t。
  function pairs(x, y, lag, lo = -Infinity, hi = Infinity) {
    const t = [...y.keys()].filter(k => x.has(k - lag) && k >= lo && k <= hi).sort((a, b) => a - b);
    return [t.map(k => x.get(k - lag)), t.map(k => y.get(k)), t];
  }
  // 相鄰幾季的年變動很像，所以有效季數比實際季數少；可能範圍用有效季數算。
  function effective(a, b) {
    const n = a.length, L = Math.min(12, Math.floor(n / 4)), acf = v => { const m = avg(v), z = v.map(x => x - m), d = z.reduce((s, x) => s + x * x, 0); return l => { let s = 0; for (let i = l; i < n; i++) s += z[i] * z[i - l]; return s / d; }; };
    const A = acf(a), B = acf(b); let s = 0; for (let l = 1; l <= L; l++) s += (1 - l / n) * A(l) * B(l);
    return Math.min(n, Math.max(3, n / (1 + 2 * Math.max(s, -.4))));
  }
  const range = (r, n) => { if (n <= 4) return [-1, 1]; const z = Math.atanh(r), h = 1.96 / Math.sqrt(n - 3); return [Math.tanh(z - h), Math.tanh(z + h)]; };
  // 固定種子，同一份資料每次算出同樣的結果。
  const random = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  // 排除巧合：把 x 切成一段一段重新排列，看隨機資料在同樣的 9 個落後期裡，挑出同樣高數字的機會。
  function chance(x, y, best) {
    let k1 = Math.max(...x.keys()), k0 = k1; while (x.has(k0 - 1)) k0--; // 重抽要用沒有缺期的一段
    const v = Array.from({ length: k1 - k0 + 1 }, (_, i) => x.get(k0 + i)), n = v.length, rnd = random(7), w = new Float64Array(n);
    const prep = Array.from({ length: LAGS }, (_, l) => {
      const t = [...y.keys()].filter(k => k - l >= k0 && k - l <= k1), Y = t.map(k => y.get(k)), m = avg(Y), norm = Math.sqrt(Y.reduce((s, q) => s + (q - m) ** 2, 0));
      return [Int32Array.from(t, k => k - l - k0), Float64Array.from(Y, q => (q - m) / norm)];
    }).filter(p => p[0].length >= 8);
    let hit = 0;
    for (let d = 0; d < DRAWS; d++) {
      for (let i = 0; i < n;) { let s = Math.floor(rnd() * n), len = Math.max(1, Math.ceil(Math.log(1 - rnd()) / Math.log(1 - 1 / BLOCK))); while (len-- && i < n) w[i++] = v[s++ % n]; }
      for (const [ix, z] of prep) {
        let s = 0, sq = 0, c = 0; for (let j = 0; j < ix.length; j++) { const a = w[ix[j]]; s += a; sq += a * a; c += a * z[j]; } // z 的平均是 0
        if (Math.abs(c) / Math.sqrt(sq - s * s / ix.length) >= best) { hit++; break; }
      }
    }
    const p = (1 + hit) / (DRAWS + 1); return Math.min(1, p + 2 * Math.sqrt(p * (1 - p) / DRAWS)); // 加上抽樣誤差：剛好在門檻邊緣的往保守的一級算，結論不會因為換一組亂數就改變
  }
  const PERIODS = [[2010, 2015], [2016, 2020], [2021, null]];
  function relate(x, y) {
    const lags = Array.from({ length: LAGS }, (_, lag) => { const [a, b] = pairs(x, y, lag); if (a.length < MIN) return null; const r = corr(a, b), n = effective(a, b); return { lag, r, n: a.length, ci: range(r, n) }; });
    if (lags.some(l => !l || l.r == null)) return null;
    const best = lags.reduce((a, b) => Math.abs(b.r) > Math.abs(a.r) ? b : a), t = pairs(x, y, 0)[2], end = Math.max(...y.keys());
    const parts = PERIODS.map(([a, b]) => { const [u, v] = pairs(x, y, best.lag, a * 4, b ? b * 4 + 3 : Infinity); return { name: `${a}–${b || Math.floor(end / 4)}`, n: u.length, r: u.length >= 12 ? corr(u, v) : null }; });
    return { lags, best, parts, span: [t[0], t.at(-1)], p: chance(x, y, Math.abs(best.r) - 1e-12), steady: parts.every(s => s.r == null || Math.sign(best.r) * s.r >= .3) };
  }
  // 一次檢驗很多組，總會有幾組碰巧過關，所以用 Benjamini–Hochberg 校正。
  function classify(list) {
    const s = [...list].sort((a, b) => a.p - b.p); let q = 1;
    for (let i = s.length - 1; i >= 0; i--) { q = Math.min(q, s[i].p * s.length / (i + 1)); s[i].q = q; s[i].k = q < .05 ? s[i].steady ? 'yes' : 'part' : q < .1 ? 'maybe' : 'no'; }
    return list;
  }
  const BUY = [['ltv', 'sale'], ['rate', 'sale'], ['rate', 'ltv'], ['sale', 'hpi'], ['ltv', 'hpi'], ['rate', 'hpi'], ['hpi', 'ltv'], ['hpi', 'sale'], ['sale', 'permit'], ['hpi', 'permit'], ['cost', 'permit'], ['cloan', 'permit']];
  const RENTING = [['cpi', 'rent'], ['hpi', 'rent'], ['rent', 'hpi'], ['sale', 'rent'], ['rate', 'rent']];
  // 利率與成數用百分點差，其餘用對數變動。from：只用這一季以後的年變動。
  function relations(C, list, from = -Infinity) {
    const out = [];
    for (const [c, s] of Object.entries(C)) {
      const V = {}, get = k => V[k] ||= new Map([...(k === 'rate' || k === 'ltv' ? diff : log)(s[k])].filter(r => r[0] >= from));
      for (const [x, y] of list) { if (!s[x]?.size || !s[y]?.size) continue; const r = relate(get(x), get(y)); if (r) out.push({ c, x, y, ...r }); }
    }
    return classify(out);
  }

  // ---------- 難易度 ----------
  // sign 1：數字越高越難；−1：數字越低越難。
  function roles(s) {
    const sale = ['sale4', '近一年買賣移轉', '', 0, -1, year(s.sale)], ltv = ['ltv', '核貸成數', '%', 2, -1, s.ltv];
    return { 買方: [['rate', '房貸利率', '%', 2, 1, s.rate], ltv, ['burden', '房貸負擔率', '%', 2, 1, s.burden]],
      賣方與屋主: [sale, ['hpi', '房價指數年增', '%', 1, -1, pct(s.hpi)]],
      建商: [['ratio', '房價對營造成本', '', 1, -1, over(s.hpi, s.cost)], ['cloan', '建築貸款餘額年增', '%', 1, -1, pct(s.cloan), '全國'], sale],
      銀行放款: [ltv, ['fresh', '五大銀行新承做房貸年增', '%', 1, -1, pct(year(s.fresh)), '全國'], ['hloan', '房貸餘額年增', '%', 1, -1, pct(s.hloan), '全國']] };
  }
  // 比過去多少季難（0 到 100），同值算一半。
  function rank(s, k, sign, window = WINDOW) {
    if (!s.has(k)) return null;
    const h = [...s].filter(([j]) => j <= k && j > k - window).map(r => r[1]); if (h.length < 12) return null;
    const v = s.get(k), below = h.filter(x => sign * x < sign * v).length, same = h.filter(x => x === v).length;
    return { pc: 100 * (below + .5 * (same - 1)) / (h.length - 1), n: h.length };
  }
  function score(items, k, window, skip) {
    const r = items.filter((_, i) => i !== skip).map(x => rank(x[5], k, x[4], window));
    return r.length && !r.includes(null) ? avg(r.map(x => x.pc)) : null;
  }
  const level = s => s >= HARD ? 'hard' : s <= EASY ? 'easy' : 'mid';
  function difficulty(s) {
    const R = roles(s), all = Object.values(R).flat(); if (all.some(x => !x[5].size)) return null;
    let K = Math.min(...all.map(x => Math.max(...x[5].keys()))); while (K > 0 && all.some(x => !x[5].has(K)) && K > 1900 * 4) K--;
    const list = Object.entries(R).map(([name, items]) => {
      const now = score(items, K); if (now == null) return null;
      const other = [score(items, K, Infinity), score(items, K, 20), ...items.map((_, i) => score(items, K, WINDOW, i))].filter(x => x != null), hist = [];
      for (let k = K - WINDOW + 1; k <= Math.max(...items.map(x => Math.max(...x[5].keys()))); k++) { const v = score(items, k); if (v != null) hist.push([k, v]); }
      return { name, score: now, prev: score(items, K - 4), lo: Math.min(now, ...other), hi: Math.max(now, ...other), level: level(now), robust: other.every(x => level(x) === level(now)), hist,
        items: items.map(([id, label, unit, dp, sign, v, scope]) => ({ id, label, unit, dp, scope, now: v.get(K), prev: v.get(K - 4) ?? null, next: v.get(K + 1) ?? null, ...rank(v, K, sign) })) };
    });
    return list.includes(null) ? null : { K, list };
  }

  // ---------- 市場溫度計 ----------
  // 0 到 100 分，越高越熱，每 20 分一個燈號。每項先換成「比過去 40 季的多少季熱」，再加權平均。
  // 成交量和房價有十年以上資料，各算兩份；新案和解約只有幾年，各算一份。解約越多越冷。
  const LIGHTS = ['cold', 'cool', 'mid', 'warm', 'hot'], light = s => LIGHTS[Math.min(4, Math.floor(s / 20))];
  // s：{ sale 買賣移轉（季合計）, hpi 房價指數, cases 新申報預售案數, cancel 預售解約件數（可省略） }，都是季 → 值。
  function thermo(s) {
    const items = [['sale', 1, 2, year(s.sale)], ['hpi', 1, 2, pct(s.hpi)], ['cases', 1, 1, year(s.cases)], ['cancel', -1, 1, s.cancel]].filter(x => x[3]?.size).map(([id, sign, weight, v]) => ({ id, sign, weight, v })), [sale, hpi] = ['sale', 'hpi'].map(id => items.find(x => x.id === id));
    if (!sale || !hpi) return null;
    // 最新一季以成交量為準；其他來源晚公布時，先用它的前一季，再晚就退回前一季的燈號。
    let K = Math.max(...sale.v.keys()); const last = x => Math.max(...x.v.keys()); K = Math.min(K, last(hpi) + 1);
    const at = (x, k) => x.v.has(k) ? k : k === K && x.v.has(k - 1) ? k - 1 : null;
    const pcOf = (x, k, window) => { const j = at(x, k); return j == null ? null : rank(x.v, j, x.sign, window); };
    const total = (k, { window = WINDOW, skip, equal } = {}) => {
      const r = items.filter(x => x !== skip).map(x => [equal ? 1 : x.weight, pcOf(x, k, window), x]).filter(q => q[1]);
      if ([sale, hpi].some(x => x !== skip && !r.some(q => q[2] === x))) return null; // 這兩項是主幹，缺了就不給分
      const w = r.reduce((a, q) => a + q[0], 0); return w ? r.reduce((a, q) => a + q[0] * q[1].pc, 0) / w : null;
    };
    const score = total(K); if (score == null) return null;
    const hist = []; for (let k = Math.min(...sale.v.keys()); k <= K; k++) { const v = total(k); if (v != null) hist.push([k, v]); }
    const used = items.map(x => ({ x, r: pcOf(x, K) })).filter(q => q.r), other = [total(K, { equal: true }), total(K, { window: 20 }), ...used.map(q => total(K, { skip: q.x }))].filter(v => v != null);
    const lo = Math.min(score, ...other), hi = Math.max(score, ...other);
    return { K, score, light: light(score), lo, hi, robust: light(lo) === light(hi), prev: total(K - 1), year: total(K - 4), hist,
      items: used.map(({ x, r }) => { const q = at(x, K); return { id: x.id, weight: x.weight, q, late: q !== K, now: x.v.get(q), before: x.v.get(q - 4) ?? null, pc: r.pc, n: r.n, light: light(r.pc) }; }), parts: k => items.map(x => [x.id, pcOf(x, k)?.pc ?? null]).filter(q => q[1] != null) };
  }

  // ---------- 買或租 ----------
  // 實價登錄的投報率只有幾年，更早的用房租指數 ÷ 房價指數往回推，再對齊有實際值的季。
  function yields(s) {
    const shape = over(s.rent, s.hpi), ks = [...s.yield.keys()].filter(k => shape.has(k)); if (ks.length < 4) return null;
    const k0 = avg(ks.map(k => s.yield.get(k) / shape.get(k))), est = new Map([...shape].map(([k, v]) => [k, v * k0]));
    return { est, n: ks.length, error: avg(ks.map(k => Math.abs(est.get(k) - s.yield.get(k)))) };
  }
  const growth = (s, n = 40) => { const k = Math.max(...s.keys()); return s.has(k - n) ? 100 * ((s.get(k) / s.get(k - n)) ** (4 / n) - 1) : null; };
  // 房地合一稅（個人、境內居住者，所得稅法第 4 條之 5、第 14 條之 4 與申報作業要點）。[持有到第幾個月（含），稅率 %]。法規改了要改這裡。
  const GAIN = [[24, 45], [60, 35], [120, 20], [Infinity, 15]], HOME = { months: 72, free: 400, rate: 10 };
  // 萬元。cost：買價加買進成本；fee：賣出的實際費用，不到成交價 3% 時可用 3%，最多 30 萬。self：持有期間都自住並設籍。賠錢賣不用繳。
  // rise：土地漲價總數額，已課土地增值稅，要從獲利減掉。「買或租」沒有逐戶的公告現值，不扣也不另計土地增值稅。
  function gainTax({ cost, sale, fee, months, self, rise = 0 }) {
    const gain = Math.max(0, sale - cost - Math.max(fee, Math.min(sale * .03, 30)) - rise);
    return self && months >= HOME.months ? Math.max(0, gain - HOME.free) * HOME.rate / 100 : gain * GAIN.find(([m]) => months <= m)[1] / 100;
  }
  // 土地增值稅（土地稅法第 33、34 條，財政部速算表）。萬元：now 現在的土地現值，then 前次移轉現值，cpi 物價調整倍數。
  // 漲價不到調整後前次移轉現值的 1 倍、2 倍、2 倍以上，稅率 20%、30%、40%；[稅率, 累進差額] 依持有超過 20、30、40 年遞減。自用住宅 10%，沒有長期減徵。
  const LAND_RATE = [[[20, 0], [30, 10], [40, 30]], [[20, 0], [28, 8], [36, 24]], [[20, 0], [27, 7], [34, 21]], [[20, 0], [26, 6], [32, 18]]];
  function landTax({ now, then, cpi = 1, months, self }) {
    const base = then * cpi, rise = Math.max(0, now - base), level = rise < base ? 0 : rise < base * 2 ? 1 : 2, [rate, less] = LAND_RATE[[240, 360, 480].filter(m => months > m).length][level];
    return { base, rise, level, landRate: self ? 10 : rate, landTax: self ? rise * .1 : (rise * rate - base * less) / 100 };
  }
  // 貸款還了 months 個月後剩多少，本息平均攤還。
  const left = (loan, rate, months, term = 30) => { const m = rate / 1200, n = term * 12; return months >= n ? 0 : m ? loan * ((1 + m) ** n - (1 + m) ** months) / ((1 + m) ** n - 1) : loan * (1 - months / n); };
  // 賣屋實拿，萬元。cost 是買價加買進成本；old 是 2015 年以前買的，只有房屋部分課所得稅（獲利 × 房屋現值占房地現值的比例 × 所得稅率）。
  function sellNet({ price, cost, debt, months, old, self, landNow, landThen, cpi, house = 0, income = 0, feeRate = 4 }) {
    const fee = price * feeRate / 100, land = landTax({ now: landNow, then: landThen, cpi, months, self }), gain = price - cost - fee, part = house + landNow > 0 ? house / (house + landNow) : 0;
    const relief = !old && !!self && months >= HOME.months, incomeTax = old ? Math.max(0, gain) * part * income / 100 : gainTax({ cost, sale: price, fee, months, self, rise: land.rise });
    return { price, cost, debt, old: !!old, fee, ...land, landNow, landThen, gain, part, relief, rate: GAIN.find(([m]) => months <= m)[1], taxable: Math.max(0, price - cost - Math.max(fee, Math.min(price * .03, 30)) - land.rise), incomeTax, net: price - fee - land.landTax - incomeTax - debt };
  }
  // 住 0 到 years 年，買和租的累計淨成本（萬元，當年的錢）。付出去的錢都加上原本可以賺的投資報酬，買的一邊再扣掉賣房、還清貸款後拿回的錢。
  // x：price 房價萬元、yield 毛投報率、ltv 成數、rate 房貸利率、term 年限、invest 投資報酬、hold 每年持有成本、buyCost、sellCost 買進和賣出的成本占房價 %、rentUp 房租年漲幅、up 房價年漲幅。
  // self：符合自住優惠。tax 是每個月賣掉時的房地合一稅，已含在買的淨成本裡。
  function buyOrRent(x, years = 20) {
    const loan = x.price * x.ltv / 100, m = x.rate / 1200, n = Math.round(x.term * 12), pay = m ? loan * m / (1 - (1 + m) ** -n) : loan / n, hold = x.price * x.hold / 1200, rent = x.price * x.yield / 1200, back = (1 + x.invest / 100) ** (1 / 12);
    let left = loan, paid = x.price - loan + x.price * x.buyCost / 100, rented = 0; const path = [], tax = [];
    for (let k = 0; k <= years * 12; k++) {
      const sale = x.price * (1 + x.up / 100) ** (k / 12), fee = sale * x.sellCost / 100; tax.push(gainTax({ cost: x.price * (1 + x.buyCost / 100), sale, fee, months: k, self: x.self }));
      path.push([paid - (sale - fee - tax[k] - left), rented]);
      paid = paid * back + (k < n ? pay : 0) + hold; left = k < n ? Math.max(0, left * (1 + m) - pay) : 0; rented = rented * back + rent * (1 + x.rentUp / 100) ** Math.floor(k / 12);
    }
    // better：買比較省的月份區段 [開始, 結束]
    const better = []; path.forEach(([b, r], k) => { if (b >= r) return; const last = better.at(-1); if (last && last[1] === k - 1) last[1] = k; else better.push([k, k]); });
    return { buy: pay + hold, rent, down: x.price - loan, path, tax, better };
  }

  // ---------- 買方與建商的成本 ----------
  const payment = (loan, rate, term) => { const m = rate / 1200, n = term * 12; return m ? loan * m / (1 - (1 + m) ** -n) : loan / n; };
  // 寬限期：前 years 年只繳利息，之後把全部本金在剩下的年限本息平均攤還。loan 是萬元；interest、after（每月）是元，total（全部利息）是萬元。years 是 0 就是沒有寬限期。
  const grace = (loan, rate, years = 3, term = 30) => { const interest = loan * rate / 1200, after = payment(loan, rate, term - years); return { interest: interest * 1e4, after: after * 1e4, total: interest * years * 12 + after * (term - years) * 12 - loan }; };
  // 買方和賣方。price、deed、scrivener 是萬元。回傳萬元；pay、interest、capital（第一個月）、hold、month、income 是每月元。
  // 仲介費用最大值：買方 2%、賣方 4%，合計是法定上限 6%。first 是先準備的合計，direct 是直接向建商買（沒有仲介費）的合計，costs 是自備款以外的費用占房價 %。
  // cap 是貸款成數的上限；usual 是沒有上限時的成數，extra 是因為上限多出的自備款。
  function entry({ cap = 100, ltv: usual, ...x }) {
    x.ltv = Math.min(usual, cap);
    const extra = x.price * (usual - x.ltv) / 100, loan = x.price * x.ltv / 100, down = x.price - loan, agentBuy = x.price * .02, stamp = x.price * .002, pledge = loan * 1.2 * .001, pay = payment(loan, x.rate, 30) * 1e4, interest = loan * x.rate / 1200 * 1e4, hold = x.price * .005 / 12 * 1e4, first = down + agentBuy + x.deed + pledge + x.scrivener + stamp;
    return { ...x, usual, extra, loan, down, agentBuy, agentSell: x.price * .04, agentCap: x.price * .06, stamp, pledge, pay, interest, capital: pay - interest, hold, month: pay + hold, income: pay * 3, first, direct: first - agentBuy, costs: 100 * (first - down) / x.price };
  }
  // 官方造價的物價調整：指數增減超過 2.5% 的部分才調整。
  const indexed = (unit, ratio) => { const d = ratio - 1; return Math.abs(d) <= .025 ? unit : unit * (1 + Math.sign(d) * (Math.abs(d) - .025)); };
  // 建商：土地開發分析法 V＝S÷(1＋R)÷(1＋i)－(C＋M)。sale、build 是每坪萬元，費率是 [低, 高] 的 %。
  function builder(x) {
    const run = at => {
      const p = k => at(x[k]) / 100, design = x.build * p('design'), ads = x.sale * p('ads'), admin = x.sale * (p('admin') + p('tax')), cost = x.build + design + ads + admin, net = x.sale / (1 + p('profit'));
      let land = net - cost, i = 0; // 利息率要用土地占比，土地又要扣利息，重複算到穩定
      for (let k = 0; k < 60; k++) { const part = Math.max(0, land) / (Math.max(0, land) + x.build); i = x.interest / 100 * x.years * (part + (1 - part) / 2); land = net / (1 + i) - cost; }
      return { design, ads, admin, land, interest: (land + cost) * i, profit: x.sale - net };
    };
    const mid = run(r => (r[0] + r[1]) / 2), lo = run(r => r[0]), hi = run(r => r[1]), both = k => [mid[k], [lo[k], hi[k]]];
    return { sale: x.sale, build: x.build, land: mid.land, landRange: [hi.land, lo.land], interest: mid.interest, design: both('design'), ads: both('ads'), admin: both('admin'), profit: both('profit') };
  }

  // ---------- 由各介面的資料組成數列 ----------
  // d：{ index, costs, rents, mortgage, transfers, supply, deals }，格式同各 API 的回應。缺任何一項必要資料回傳 null。
  function build(d) {
    const m = d.mortgage || {}, cell = (k, a) => m[k]?.values[a]?.all, out = {};
    for (const [c, k] of CITIES.map(c => [c, ID[c]])) {
      const h = d.index?.[k], cost = d.costs?.[k] || d.costs?.national, sale = d.transfers?.cities?.[c]?.sale, permit = d.supply?.home_permit_floor, build_ = permit?.values[c]?.build;
      if (!h?.values['全市'] || !cost?.values['總指數'] || !sale || !build_ || ['new_mortgage_ltv', 'new_mortgage_rate', 'housing_loan_burden'].some(x => !cell(x, c)) || ['house_loan_balance', 'construction_loan_balance', 'house_loan_amount'].some(x => !cell(x, '全國'))) return null;
      const nat = (x, how) => monthly(m[x].periods, cell(x, '全國'), how), own = x => quarterly(m[x].periods, cell(x, c));
      const s = out[c] = { ltv: own('new_mortgage_ltv'), rate: own('new_mortgage_rate'), burden: own('housing_loan_burden'), sale: monthly(d.transfers.periods, sale, 'sum'), hpi: h.periods[0][4] === 'Q' ? quarterly(h.periods, h.values['全市']) : monthly(h.periods, h.values['全市'], 'mean'), cost: monthly(cost.periods, cost.values['總指數'], 'mean'),
        permit: monthly(permit.periods, build_, 'sum'), cloan: nat('construction_loan_balance', 'end'), hloan: nat('house_loan_balance', 'end'), fresh: nat('house_loan_amount', 'sum') };
      if (['ltv', 'rate', 'sale', 'hpi', 'cost', 'permit', 'cloan'].some(k => s[k].size < WINDOW)) return null; // 太短，算不出先後關係
      const r = d.rents, ri = c === '台北市' ? r?.taipei : r?.national, a = d.deals?.areas?.[c]; // 新北沒有自己的房租指數，用全國
      if (ri?.values.rent && r.national?.values.all && a?.y) Object.assign(s, { rent: monthly(ri.periods, ri.values.rent, 'mean'), cpi: monthly(r.national.periods, r.national.values.all, 'mean'), yield: quarterly(d.deals.periods, a.y), price: quarterly(d.deals.periods, a.p) });
    }
    return out;
  }
  return { qi, qs, pct, build, relations, BUY, RENTING, difficulty, light, thermo, yields, growth, gainTax, landTax, left, sellNet, buyOrRent, entry, grace, builder, indexed, corr, monthly, quarterly, rank };
})();
