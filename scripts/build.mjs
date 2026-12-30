// 看天爬山：組合網頁 → dist/index.html（forecast.json 由 fetch.mjs 另外產生）
// 執行：node scripts/build.mjs
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const mountains = JSON.parse(read('data/mountains.json'));
import {BF} from '../site/beaufort.mjs';
// 網頁只放用得到的欄位：cn（氣象署原始名稱，只給 fetch.mjs 比對用）不放；空白的鄉鎮、備註、別名，以及和山名相同的預報點名稱也省略
// 入山證、入園證（2026-12-30）：np 記「需要或待確認」的證件，r 入山證、k 入園證；都不需要就省略
const permits = JSON.parse(read('site/permits.json'));
const permitKeys = t => new Set(Object.values(permits[t]).flat());
const NP = [['r', permitKeys('入山證')], ['k', permitKeys('入園證')]];
{ // 名單的「類別編號 山名」要和山岳資料一致，避免編號改了卻對錯山
  const known = new Set(mountains.map(m => `${m.c}${m.no} ${m.n}`));
  const bad = NP.flatMap(([, s]) => [...s]).filter(k => !known.has(k));
  if (bad.length) throw new Error('site/permits.json 有對不到的山：' + bad.join('、'));
}
const slim = mountains.map(({cn, ...m}) => {
  const np = NP.filter(([, s]) => s.has(`${m.c}${m.no} ${m.n}`)).map(([c]) => c).join('');
  if (np) m.np = np;
  if (m.pt === m.n) delete m.pt;
  if (!m.tw?.length) delete m.tw;
  if (!m.note) delete m.note;
  if (!m.al?.length) delete m.al;
  return m;
});
const js = read('site/app.js').replace('__DATA__', () => JSON.stringify(slim)).replace('__BF__', () => JSON.stringify(BF));
const tpl = read('site/template.html');
const cut = tpl.indexOf('<style>');                                  // 標題與字型連結放進 <head>
const head = tpl.slice(0, cut).replace(/<meta name="claude:[^>]*>\s*/g, '');
const page = tpl.slice(cut).replace('__JS__', () => js);
const html = `<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="description" content="看天氣，找出適合造訪的山。依交通部中央氣象署預報，比較百岳、小百岳的天氣。">${head}<style>:root{color-scheme:light;padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%}[hidden]{display:none!important}</style></head><body>${page}</body></html>`;
// 版本代碼（2026-10-22 使用者選甲）：網頁內容＋sw.js 算出代碼，寫進網頁並另存 version.json；
// 加到主畫面的 App 回到前景時比對，不同就自動換新版。只更新天氣資料時網頁內容不變，代碼也不變，不會重新載入
const ver = crypto.createHash('sha1').update(html).update(read('site/sw.js')).digest('hex').slice(0, 10);
const out = html.replace('__BUILD__', ver);
fs.mkdirSync(path.join(ROOT, 'dist'), {recursive: true});
fs.writeFileSync(path.join(ROOT, 'dist/index.html'), out);
fs.writeFileSync(path.join(ROOT, 'dist/version.json'), JSON.stringify({v: ver}));
fs.writeFileSync(path.join(ROOT, 'dist/.nojekyll'), '');
fs.copyFileSync(path.join(ROOT, 'site/sw.js'), path.join(ROOT, 'dist/sw.js'));   // 離線查看（2026-10-21）
for (const f of fs.readdirSync(path.join(ROOT, 'site/icons')))     // 圖示（分頁縮圖、加到主畫面的 App 圖示）與 manifest
  fs.copyFileSync(path.join(ROOT, 'site/icons', f), path.join(ROOT, 'dist', f));
console.log('已產生 dist/index.html（' + Math.round(out.length / 1024) + ' KB，版本 ' + ver + '）');
