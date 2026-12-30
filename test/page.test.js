// 網頁測試：用 jsdom 載入 dist/index.html，以 dist/forecast.json 模擬伺服器回應
// 執行：cd test && npm i jsdom@24.1.3 && TZ=Asia/Taipei node page.test.js
const {JSDOM, VirtualConsole} = require('jsdom');
const fs = require('fs'), path = require('path');
const dist = path.join(__dirname, '..', 'dist');
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const forecast = JSON.parse(fs.readFileSync(path.join(dist, 'forecast.json'), 'utf8'));
const tick = () => new Promise(r => setTimeout(r, 30));

async function open({data = forecast, fail = false, now = Date.now(), url = 'https://example.org/'} = {}){
  const errors = [], vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(String(e.message || e)));
  const dom = new JSDOM(html, {url, runScripts: 'dangerously', virtualConsole: vc, beforeParse(w){
    const RD = w.Date; class D extends RD{ constructor(...a){ a.length ? super(...a) : super(now); } static now(){ return now; } } w.Date = D;
    w.fetch = async () => { if (fail) throw new Error('offline'); return {ok: true, json: async () => JSON.parse(JSON.stringify(data))}; };
    w.HTMLElement.prototype.focus = function(){};
  }});
  await tick();
  return {w: dom.window, d: dom.window.document, errors};
}
const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', {bubbles: true}));
let fails = 0; const ok = (c, m) => { console.log((c ? '✓ ' : '✗ ') + m); if (!c) fails++; };

(async () => {
  // 1. 正常載入
  let {w, d, errors} = await open();
  const lamps = () => [...d.querySelectorAll('#matrix tbody .lamp')].map(x => x.className.split(' ')[1]);
  ok(d.getElementById('status').hidden, '資料正常時不顯示提示');
  { const ty = d.getElementById('typhoon');
    ok(!ty.hidden && /強烈颱風測試/.test(ty.textContent) && /最接近臺灣/.test(ty.textContent) && !/遠方/.test(ty.textContent), '颱風接近臺灣時顯示提示（遠方的颱風不顯示）'); }
  ok(/資料更新/.test(d.getElementById('issued').textContent), '顯示資料更新時間');
  let plusTotal = 0;
  for (const m of ['today', 'tmr', 'd2', 'd3', 'week']){
    click(w, d.querySelector(`#seg [data-mode="${m}"]`));
    for (let i = 0; i < 30; i++) click(w, d.getElementById('more'));
    const body = d.body.innerHTML.replace(/<script>[\s\S]*<\/script>/, '');
    const L = lamps(), cnt = k => L.filter(x => x === k).length;
    ok(new Set([...d.querySelectorAll('#matrix tbody tr[data-k]')].map(tr => tr.dataset.k)).size === 235, `${m}：235 座都列出`);
    { // 計分排序（A 3、B 2、C 1、D 0；已過與無資料不計）：依畫面上的燈號重算，順序須為 總分 → A 數 → D 少 → 全日總分
      const pk = [...d.querySelectorAll('#matrix thead th[data-c]')].map(th => th.classList.contains('peak'));
      const peakCol = pk.map(x => m === 'week' || x);   // 計分範圍：登山時段（2026-10-21）
      const G = new Map();
      d.querySelectorAll('#matrix tbody tr[data-k]').forEach(tr => { if (!G.has(tr.dataset.k)) G.set(tr.dataset.k, []); G.get(tr.dataset.k).push(tr); });
      const keys = [...G.values()].map(trs => { let s1 = 0, p1 = 0, c1 = 0, s2 = 0, has = 0;
        trs.forEach(tr => [...tr.querySelectorAll('.lamp')].forEach((l, i) => { if (l.classList.contains('past') || l.classList.contains('na')) return;
          const pt = l.classList.contains('p') ? 3 : l.classList.contains('g') ? 2 : l.classList.contains('y') ? 1 : 0;
          has = 1; s2 += pt; if (peakCol[i]){ s1 += pt; if (pt === 3) p1++; if (pt === 0) c1++; } }));
        return [has, s1, p1, -c1, m === 'week' ? 0 : s2]; });
      const cmp = m === 'week' ? (a, b) => a[0]-b[0] || a[1]-b[1] || a[2]-b[2] || a[3]-b[3] : (a, b) => a[0]-b[0] || a[3]-b[3] || a[1]-b[1] || a[2]-b[2] || a[4]-b[4];   // 逐 3 小時：D 少優先（2026-10-21）
      ok(keys.every((k, i) => !i || cmp(keys[i-1], k) >= 0) && new Set(keys.map(String)).size > 1, `${m}：依計分排序（最前 ${keys[0]}、最後 ${keys[keys.length-1]}）`);
    }
    click(w, d.getElementById('pick-info-btn'));
    const info = d.getElementById('pick-info');
    ok(!info.hidden && !/判定標準/.test(info.textContent) && /判定標準/.test(d.getElementById('info-ref').textContent) && /排序/.test(info.textContent) && (m === 'week' ? /7 天的總分/ : /登山時段的總分/).test(info.textContent) && /^(今天|明天|後天|大後天|一週)排序$/.test(d.getElementById('h-picks-t').textContent), `${m}：排序標題旁的 i 只說明排序，判定標準在圖例旁的 i`);
    click(w, d.getElementById('pick-info-x'));
    ok(!/第\s*\d+\s*名|最推薦/.test(d.getElementById('h-matrix').textContent), `${m}：標題不顯示名次與「最推薦」`);
    ok(!d.getElementById('picks') && !d.getElementById('reroll'), `${m}：推薦區與「換一批」已移除`);
    ok(!/undefined|NaN|\[object/.test(body), `${m}：畫面沒有空值或錯誤數字`);
    const plus = d.querySelectorAll('#matrix tbody .lamp.g.p');
    plusTotal += plus.length;
    ok([...plus].every(x => x.textContent === 'A') && [...d.querySelectorAll('#matrix tbody .lamp.g:not(.p)')].every(x => x.textContent === 'B') && [...d.querySelectorAll('#matrix tbody .lamp.y')].every(x => x.textContent === 'C') && [...d.querySelectorAll('#matrix tbody .lamp.r')].every(x => x.textContent === 'D'), `${m}：A ${plus.length} 格、B、C、D 格都寫對應字母`);
    ok(!/\s\d{3}・|E\d\d・/.test(d.getElementById('matrix-cards').textContent), `${m}：卡片不顯示編號`);
    ok(cnt('g') + cnt('y') + cnt('r') > 0, `${m}：有實際燈號（適合 ${cnt('g')}、注意 ${cnt('y')}、不建議 ${cnt('r')}、無資料 ${cnt('na')}）`);
    // 打開每座山的詳情
    let bad = 0;
    d.querySelectorAll('#matrix tbody tr[data-k]:not(.r2)').forEach(tr => { click(w, tr.querySelector('td')); if (/undefined|NaN/.test(d.getElementById('drawer').innerHTML)) bad++; click(w, d.getElementById('d-close')); });
    ok(bad === 0, `${m}：235 座詳情都正常`);
  }
  { // 一週判定：各半天分別判斷；登山時段都在 12 點前時，白天描述的「午後」不計
    const J = (halves, am) => w.judgeDay({halves}, false, null, false, am);
    const h = (wx, day) => ({wx, day, pop: 10, ws: 2});
    ok(J([h('晴', true), h('多雲有霧', false)], false).lv === 1, '一週：晚上有霧時，即使白天晴也判 B');
    ok(J([h('晴', true), h('雨或雪', false)], false).lv === 1 && J([h('下雪', false), h('晴', true)], false).lv === 2, '一週：另一個半天的雪也會判定');
    const pm = J([h('晴午後短暫雷陣雨', true)], true);
    ok(pm.lv === 0 && pm.plus && /午後/.test(pm.why.join()), '一週：登山時段在 12 點前，「晴午後短暫雷陣雨」視為晴（A），原因註明');
    ok(J([h('晴午後短暫雷陣雨', true)], false).lv === 2, '一週：登山時段有 12 點後，午後雷陣雨仍判 C');
    ok(J([h('晴', true), h('晴', false)], false).plus && !J([h('晴', true), h('晴時多雲', false)], false).plus, '一週：所有半天都是晴才算 A');
    const R = wx => w.judge({wx, pop: null, ws: 2}, false, null, true).lv;
    ok(['多雲短暫陣雨', '陰短暫雨', '午後局部雨', '多雲局部短暫陣雨', '短暫雨或雪'].every(x => R(x) === 1), '第 5–7 天：「局部」「短暫」的雨判 C');
    ok(['陰陣雨', '陰有雨', '雨天', '有雨或雪', '陰短暫雨或陣雨', '大雨'].every(x => R(x) === 2), '第 5–7 天：陣雨（不含短暫）、有雨等判 D');
    const P = pop => w.judge({wx: '多雲', pop, ws: 2}, false, null, false).lv;
    ok(P(29) === 0 && P(30) === 1 && P(59) === 1 && P(60) === 2, '降雨機率：未滿 30% 為 B、30–59% 為 C、60% 以上為 D');
    ok(R('多雲時晴') === 0 && w.judge({wx: '陰陣雨', pop: 10, ws: 2}, false, null, false).lv === 0, '前 3 天：雨的描述不影響燈號，只看降雨機率');
    ok(w.eval('amOnly([6, 9])') && !w.eval('amOnly([9, 12])'), '一週：12 點前的判斷（09–12 算，12–15 不算）');
  }
  ok(plusTotal > 0, `天氣描述為「晴」的時段顯示 A（共 ${plusTotal} 格）`);
  // 一週：第 5–7 天沒有降雨機率時，詳情列出原始天氣描述
  click(w, d.querySelector('#seg [data-mode="week"]'));
  ok(d.querySelectorAll('#matrix tbody .lamp.ref').length > 0, '一週：第 5–7 天有虛線燈號');
  let shown = false;
  for (const tr of [...d.querySelectorAll('#matrix tbody tr[data-k]')].slice(0, 30)){
    click(w, tr.querySelector('td'));
    if (/陣雨（第 5–7 天無降雨機率）/.test(d.getElementById('drawer').innerHTML)) shown = true;
    click(w, d.getElementById('d-close'));
    if (shown) break;
  }
  ok(shown, '一週：詳情寫出「陰陣雨（第 5–7 天無降雨機率）」這類原因');
  // 缺資料的山（鹿山）應顯示無資料
  click(w, d.querySelector('#seg [data-mode="tmr"]'));
  const inp = d.getElementById('f-search'); inp.value = '鹿山'; inp.dispatchEvent(new w.Event('input', {bubbles: true}));
  ok(lamps().length && lamps().every(x => x === 'na'), '缺少資料的預報點顯示「無資料」');
  inp.value = ''; inp.dispatchEvent(new w.Event('input', {bubbles: true}));
  { // 篩選防呆：選百岳後「1,000 m 以下」和沒有百岳的縣市不能選；取消後恢復
    const ht0 = d.querySelector('#f-ht [data-ht="0"]'), ph = d.querySelector('#f-county [data-co="澎湖縣"]'), hb = d.querySelector('#f-county [data-co="花蓮縣"]');
    click(w, d.querySelector('#f-cat [data-c="百岳"]'));
    ok(ht0.disabled && ph.disabled && !hb.disabled && !d.querySelector('#f-cat [data-c="百岳"]').disabled, '防呆：選百岳後，1,000 m 以下與澎湖縣不能選，花蓮縣可選');
    click(w, ht0); ok(!w.eval('state.hts.has(0)'), '防呆：被鎖住的選項點了也不會選上');
    click(w, d.querySelector('#f-ht [data-ht="3"]'));
    ok(d.querySelector('#f-cat [data-c="小百岳"]').disabled && d.querySelector('#f-county [data-co="新北市"]').disabled, '防呆：再選 3,000 m 以上，小百岳與新北市不能選');
    click(w, d.getElementById('ht-all')); click(w, d.getElementById('cat-all'));
    ok(![...d.querySelectorAll('#f-cat .chip, #f-ht .chip, #f-county .chip')].some(b => b.disabled), '防呆：全部取消後所有選項恢復可選');
    w.eval('saveFilters()');
  }
  { // 證件篩選（2026-12-30）：免入山證、免入園證；兩項都選＝兩種都不需要
    const pm = v => d.querySelector(`#f-permit [data-pm="${v}"]`), has = n => w.eval(`rows.some(r => r.m.n === '${n}')`);
    click(w, pm('r')); w.eval('refilter()');
    ok(has('雪山') && !has('玉山') && !has('尾寮山') && !has('藤枝山'), '免入山證：有雪山，沒有玉山、尾寮山，待確認的藤枝山也不列');
    click(w, pm('k')); w.eval('refilter()');
    ok(has('合歡主峰') && has('七星山') && !has('雪山') && !has('郡大山') && w.eval('rows.every(r => !r.m.np)'), '兩項都選：有合歡主峰、七星山，沒有雪山（要入園證）、郡大山（要入山證）');
    ok(d.getElementById('filter-done').textContent === `顯示 ${w.eval('rows.length')} 座` && d.getElementById('c-permit').textContent === '入山、入園皆免', '證件篩選：按鈕座數與條件列文字正確');
    w.eval('saveFilters()'); ok(JSON.parse(w.localStorage.getItem('filters')).permits.length === 2, '證件篩選會記住');
    click(w, d.getElementById('permit-all')); w.eval('refilter(); saveFilters()');
    ok(w.eval('rows.length') === 235, '證件選「全部」時恢復 235 座');
  }
  { // 開始搜尋時，類別、標高、縣市篩選回到預設並記住；登山時段不變
    click(w, d.querySelector('#f-cat [data-c="小百岳"]')); click(w, d.querySelector('#f-slots [data-h="18"]'));
    w.eval('saveFilters()');
    inp.value = '玉山東峰'; inp.dispatchEvent(new w.Event('input', {bubbles: true}));
    const found = [...d.querySelectorAll('#matrix tbody tr[data-k]')].some(tr => /玉山東峰/.test(tr.textContent));
    const saved = JSON.parse(w.localStorage.getItem('filters') || '{}');
    ok(found && w.eval('state.cats.size') === 0 && !saved.cats?.length && d.getElementById('cat-all').getAttribute('aria-pressed') === 'true' && w.eval('state.slots.has(18)'),
      '開始搜尋時，類別篩選回到「全部」並記住，登山時段保留，搜得到玉山東峰');
    // 搜尋中再改篩選：照常套用，不符合就顯示「沒有符合條件的山」；繼續打字也不會再重設
    click(w, d.querySelector('#f-cat [data-c="小百岳"]')); w.eval('refilter()');
    inp.value = '玉山東'; inp.dispatchEvent(new w.Event('input', {bubbles: true}));
    ok(w.eval('rows.length') === 0 && w.eval('state.cats.has("小百岳")') && /沒有符合條件的山/.test(d.getElementById('matrix-cards').textContent), '搜尋中改篩選照常套用：只選小百岳時搜尋玉山東峰顯示「沒有符合條件的山」');
    click(w, d.getElementById('cat-all')); w.eval('saveFilters()');
    inp.value = ''; inp.dispatchEvent(new w.Event('input', {bubbles: true}));
    click(w, d.querySelector('#f-slots [data-h="12"]')); w.eval('saveFilters()');
    ok(w.eval('rows.length') === 235, '清掉搜尋後列出全部 235 座');
    const el = d.getElementById('f-search');
    ok(!/name/i.test(el.id + (el.name || '')) && el.getAttribute('autocomplete') === 'off', '搜尋框的 id、name 不含 name，關閉自動填寫（避免 iPhone 跳出聯絡人）');
  }
  // 特報：宜蘭縣今天陸上強風（詳情列出、不列入燈號，2026-10-22）
  click(w, d.querySelector('#seg [data-mode="today"]'));
  inp.value = '南湖北山'; inp.dispatchEvent(new w.Event('input', {bubbles: true}));
  click(w, d.querySelector('#matrix tbody tr[data-k] td'));
  ok(/陸上強風/.test(d.querySelector('#drawer .alert.al-ref')?.textContent || '') && !d.querySelector('#drawer .alert:not(.al-ref)'), '陸上強風特報在詳情列出（參考樣式），不列入燈號');
  click(w, d.getElementById('d-close'));
  click(w, d.querySelector('#seg [data-mode="tmr"]'));
  inp.value = '玉山北峰'; inp.dispatchEvent(new w.Event('input', {bubbles: true}));
  click(w, d.querySelector('#matrix tbody tr[data-k] td'));
  ok(!/低溫/.test(d.getElementById('drawer').innerHTML), '低溫特報不顯示，也不列入燈號');
  click(w, d.querySelector('#seg [data-mode="today"]'));
  click(w, d.getElementById('d-close'));
  // 豪雨特報（2026-10-27 改）：屏東縣的山，降雨機率 30% 以上的時段 D、未滿 30% 的時段 C，不會是 A、B
  inp.value = '笠頂山'; inp.dispatchEvent(new w.Event('input', {bubbles: true}));
  ok([...d.querySelectorAll('#matrix tbody .lamp:not(.past)')].every(x => x.classList.contains('r') || x.classList.contains('y')), '豪雨特報期間，涵蓋縣市的山判 C 或 D');
  click(w, d.querySelector('#matrix tbody tr[data-k] td'));
  ok(/豪雨特報・D／C/.test(d.getElementById('drawer').innerHTML), '詳情顯示豪雨特報・D／C');
  { // 詳情表格逐欄：降雨機率未滿 30% 為 C、30% 以上為 D
    const vt = d.querySelector('#drawer .vt'), rows = [...vt.querySelectorAll('tr')];
    const lampRow = rows.find(r => r.querySelector('.lamp')), popRow = rows.find(r => /降雨/.test(r.cells[0]?.textContent || ''));
    const pairs = [...lampRow.querySelectorAll('td')].map((td, i) => [td.querySelector('.lamp'), parseInt(popRow.querySelectorAll('td')[i]?.textContent)]).filter(([l, p]) => l && !l.classList.contains('past') && !isNaN(p));
    ok(pairs.length > 0 && pairs.every(([l, p]) => l.classList.contains(p >= 30 ? 'r' : 'y') || (p < 30 && l.classList.contains('r'))) && pairs.some(([l, p]) => p < 30 && l.classList.contains('y')), '豪雨特報期間：降雨機率 30% 以上為 D，未滿 30% 為 C（其他項目可能更差）');
  }
  { // 燈號名稱（2026-10-20 定案）：A 佳、B 可、C 注意、D 不建議；說明頁的字母換成小燈號方塊，°C 不上色
    const lg = d.querySelector('.legend').textContent;
    ok(/A佳/.test(lg) && /B可/.test(lg) && /C注意/.test(lg) && /D不建議/.test(lg) && !/A\+/.test(d.body.textContent), '圖例為 A 佳、B 可、C 注意、D 不建議，畫面上沒有 A+');
    const chips = [...d.querySelectorAll('article.doc .lamp.chip')];
    ok(chips.some(x => x.textContent === 'D' && x.classList.contains('r')) && chips.some(x => x.textContent === 'A' && x.classList.contains('p')) && /36°C/.test(d.querySelector('article.doc').textContent), '說明頁的 A–D 換成小燈號方塊，36°C 不受影響');
  }
  click(w, d.getElementById('d-close'));
  // 別名：搜「鳶山」找得到福德坑山，詳情顯示別名
  inp.value = '鳶山'; inp.dispatchEvent(new w.Event('input', {bubbles: true}));
  const rows = [...d.querySelectorAll('#matrix tbody tr[data-k]')];
  ok(rows.length === 1 && /福德坑山/.test(rows[0].textContent), '用別名「鳶山」搜得到福德坑山');
  click(w, rows[0].querySelector('td'));
  ok(/別名：鳶山/.test(d.getElementById('drawer').innerHTML), '詳情顯示別名');
  click(w, d.getElementById('d-close'));
  { // 一週前 4 天＝逐 3 小時登山時段中最差的一段（2026-10-21）；第 4 天不是虛線
    click(w, d.querySelector('#seg [data-mode="week"]'));
    const wk = new Map(w.eval('all').map(r => [r.k, r.cells]));
    let same = 0, n = 0;
    for (const [di, mode] of [[1, 'tmr'], [2, 'd2'], [3, 'd3']]){
      click(w, d.querySelector(`#seg [data-mode="${mode}"]`));
      w.eval('all').forEach(r => { const cs = r.cells.filter((c, i) => w.eval('cols')[i].win && c.lv >= 0); if (!cs.length) return;
        const lv = Math.max(...cs.map(c => c.lv)), plus = lv === 0 && cs.every(c => c.plus), c = wk.get(r.k)[di];
        n++; if (c.lv === lv && !!c.plus === plus) same++; });
    }
    ok(n > 0 && same === n, `一週前 4 天和逐 3 小時登山時段的最差一段一致（${same}/${n}）`);
    click(w, d.querySelector('#seg [data-mode="week"]'));
    const ths = [...d.querySelectorAll('#matrix thead th[data-c]')];
    ok(!ths[3].classList.contains('ref') && ths[4].classList.contains('ref'), '一週：第 4 天不是虛線，第 5 天起是虛線');
  }
  { // 詳情切換日期（2026-10-21）：不影響列表
    click(w, d.querySelector('#seg [data-mode="today"]'));
    click(w, d.querySelector('#matrix tbody tr[data-k] td'));
    click(w, d.querySelector('#drawer [data-dmode="tmr"]'));
    ok(/明天/.test(d.querySelector('#drawer .pt h3').textContent) && w.eval('state.mode') === 'today', '詳情可切換到明天，列表仍是今天');
    ok(!d.querySelector('[data-mode="we"],[data-dmode="we"]'), '沒有「週末」按鈕（2026-10-21 移除）');
    click(w, d.querySelector('#drawer [data-dmode="week"]'));
    ok(d.querySelectorAll('#drawer table.vt thead th').length >= 8, '詳情可切換到一週');
    click(w, d.getElementById('d-close'));
  }
  { // 搜尋提示：打「玉」列出玉山在最前；「台北」搜得到臺北市的山；別名玉山主峰
    const S = q => w.eval(`suggestions(${JSON.stringify(q)})`).map(o => o.x.m.n);
    ok(S('玉')[0] === '玉山' && S('玉').length === 8, '搜尋提示：打「玉」第一個是玉山，最多列 8 座');
    ok(S('玉山主峰')[0] === '玉山' && S('雪山主峰')[0] === '雪山', '別名：玉山主峰、雪山主峰');
    inp.value = '台北'; inp.dispatchEvent(new w.Event('input', {bubbles: true}));
    ok(w.eval('rows.length') > 0 && w.eval('rows').every(r => r.counties.includes('臺北市')), '搜尋「台北」找得到臺北市的山');
    inp.value = ''; inp.dispatchEvent(new w.Event('input', {bubbles: true}));
  }
  { // 鄉鎮預報的山：詳情寫「此為鄉鎮預報，僅供參考」
    click(w, d.querySelector('#seg [data-mode="today"]'));
    w.eval("openDetail('小百岳003')");
    ok(/因氣象署無直接對應點位，此為鄉鎮預報，僅供參考/.test(d.getElementById('drawer').textContent), '鄉鎮預報的山詳情有說明');
    click(w, d.getElementById('d-close'));
  }
  ok(errors.length === 0, '沒有程式錯誤' + (errors.length ? '：' + errors[0] : ''));

  { // 陸上颱風警報：本站更新後 12 小時內 D、之後照預報（2026-10-22；10-23 改 12 小時）
    const now = Date.now(), al = [...forecast.alerts, {county: '臺東縣', type: '颱風警報', lv: 2, start: null, end: now + 12*3600e3, roll: 12}];
    const {d: d2, w: w2} = await open({data: {...forecast, alerts: al}});
    const hits = w2.eval(`(() => { const x = [...MBYK.values()].find(x => x.m.n === '都蘭山'); return [alertFor(x.pts[0], ${now}, ${now + 3600e3}), alertFor(x.pts[0], ${now + 28*3600e3}, ${now + 31*3600e3})].map(a => a ? a.type : null); })()`);
    ok(hits[0] === '颱風警報' && hits[1] === null, '陸上颱風警報：12 小時內列入燈號，之後不列入');
    w2.eval(`dState = {k: [...MBYK.values()].find(x => x.m.n === '都蘭山').k, mode: 'today'}; renderDetail()`);
    ok(/颱風警報・D/.test(d2.getElementById('drawer').textContent) && /12 小時內列 D/.test(d2.getElementById('drawer').textContent), '詳情寫明陸上警報期間 12 小時內列 D');
  }
  ({d} = await open({data: {...forecast, typhoons: []}}));
  ok(d.getElementById('typhoon').hidden, '沒有颱風時不顯示颱風提示');

  // 2. 資料過舊
  ({d} = await open({data: {...forecast, fetchedAt: new Date(Date.now() - 10*3600e3).toISOString()}}));
  ok(!d.getElementById('status').hidden && /可能不是最新/.test(d.getElementById('status').textContent), '超過 9 小時顯示「可能不是最新」');

  // 分享網址（2026-10-28）：?m=山名 直接打開詳情（同名的山加編號），打開後網址拿掉 ?m=
  ({w, d} = await open({url: 'https://example.org/kantian/?m=' + encodeURIComponent('觀音山-075')}));
  ok(!d.getElementById('drawer').hidden && /高雄市/.test(d.querySelector('#drawer .sub').textContent) && !/m=/.test(w.location.href), '分享網址打開觀音山-075（高雄）詳情，網址拿掉 ?m=');
  ok(!!d.querySelector('#drawer #d-share') && d.querySelectorAll('#drawer .vt .lamp:not(.na)').length > 0, '詳情有分享按鈕，資料到了詳情也有燈號');
  ({d} = await open({url: 'https://example.org/?m=' + encodeURIComponent('台灣不存在的山')}));
  ok(d.getElementById('drawer').hidden, '分享網址的山名不存在時不打開詳情');

  // 3. 抓取失敗
  ({d} = await open({fail: true}));
  ok(!d.getElementById('status').hidden && /暫時無法取得/.test(d.getElementById('status').textContent), '抓取失敗顯示提示');
  ok(d.querySelectorAll('#matrix tbody .lamp.na').length > 0, '抓取失敗時燈號顯示「無資料」而不是假燈號');

  console.log(fails ? `\n${fails} 項未通過` : '\n全部通過');
  process.exit(fails ? 1 : 0);
})();
