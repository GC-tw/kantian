// 判斷這次要不要更新天氣資料（update.yml 的 check 使用；2026-12-16）
// 以「網站上實際的資料時間」為準，不看執行紀錄：抓資料成功但部署失敗時，網站仍是舊的，下一次啟動就會補上。
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';

const H = 3600e3, MIN = 60e3;

// 台灣時間 00、03、06…21 時是每一段的開頭（台灣比 UTC 早 8 小時）
export const slotStart = now => Math.floor((now + 8 * H) / (3 * H)) * 3 * H - 8 * H;

// run：data/last-run.json；siteAt：網站資料的抓取時間（毫秒，讀不到為 NaN）
export function decide({now, force, siteAt, run}){
  if (force) return [true, '手動或修改網頁，一定更新'];
  if (!Number.isFinite(siteAt)) return [true, '讀不到網站上的資料時間，直接更新'];
  if (siteAt < slotStart(now)) return [true, '這個 3 小時時段還沒更新'];
  if (now - siteAt < 40 * MIN) return [false, '40 分鐘內剛更新過，略過'];   // 外部服務和 GitHub 排程同時啟動時，不重複抓
  if (run?.ok !== true) return [true, '上一次更新失敗，這次重試'];
  const s = run.summary || {};
  const al = (s.alerts || []).filter(a => /颱風|豪雨|大雨/.test(a.type) && (a.end == null || a.end > now));
  if (al.length || (s.typhoons || []).some(t => t.warn))
    return [true, '有特報，每小時更新：' + ([...new Set(al.map(a => a.type))].join('、') || '颱風警報')];
  return [false, '這個時段已更新、沒有特報，略過'];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href){
  const now = Date.now(), force = process.env.FORCE === 'true';
  let run = {}, siteAt = NaN;
  try{ run = JSON.parse(fs.readFileSync('data/last-run.json', 'utf8')); }catch{}
  if (!force) try{
    const r = await fetch(`${process.env.SITE}/forecast.json?t=${now}`, {cache: 'no-store', signal: AbortSignal.timeout(20000)});
    if (r.ok) siteAt = Date.parse((await r.json()).fetchedAt);
  }catch(e){ console.log('讀取網站資料失敗：' + e.message); }
  const [go, why] = decide({now, force, siteAt, run});
  console.log(`${go ? '更新' : '略過'}：${why}（網站資料時間 ${Number.isFinite(siteAt) ? new Date(siteAt).toISOString() : '—'}）`);
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `go=${go}\n`);
}
