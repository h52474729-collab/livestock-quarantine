import seed from '../seed.sql';

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const rows = async (db, sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;
const encoder = new TextEncoder();
const rad = n => n * Math.PI / 180;
const aliases = { 경기도:'경기', 강원도:'강원', 강원특별자치도:'강원', 충청북도:'충북', 충청남도:'충남', 전라북도:'전북', 전북특별자치도:'전북', 전라남도:'전남', 경상북도:'경북', 경상남도:'경남', 제주도:'제주', 제주특별자치도:'제주' };
function distance(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
function number(value) {
  if (value == null || !/^\d+$/.test(String(value).replaceAll(',', '').trim())) throw new Error('정수 입력을 확인하세요.');
  const n = Number(String(value).replaceAll(',', ''));
  if (n > 1e8) throw new Error('입력 범위를 초과했습니다.');
  return n;
}
async function key(password) {
  return crypto.subtle.importKey('raw', encoder.encode(password), { name:'HMAC', hash:'SHA-256' }, false, ['sign','verify']);
}
async function authorized(request, env) {
  const cookie = request.headers.get('Cookie')?.match(/(?:^|; )af_session=(\d+)\.([0-9a-f]{64})(?:;|$)/);
  if (!cookie || !env.ADMIN_PASSWORD || Number(cookie[1]) <= Date.now()) return false;
  return crypto.subtle.verify('HMAC', await key(env.ADMIN_PASSWORD),
    Uint8Array.from(cookie[2].match(/../g), byte => parseInt(byte, 16)), encoder.encode('session:' + cookie[1]));
}
async function fetchData(url, format = 'json', redirect = 'manual') {
  const response = await fetch(url, { redirect, signal:AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('외부 데이터 요청에 실패했습니다.');
  return response[format]();
}
async function weather(regions) {
  const params = new URLSearchParams({
    latitude:regions.map(r => r.lat).join(','), longitude:regions.map(r => r.lon).join(','),
    timezone:'Asia/Seoul'
  });
  const forecast = new URLSearchParams(params);
  forecast.set('current','temperature_2m,wind_speed_10m,precipitation');
  forecast.set('daily','temperature_2m_max,precipitation_sum,wind_speed_10m_max');
  forecast.set('forecast_days','7');
  const air = new URLSearchParams(params);
  air.set('current','pm10,pm2_5');
  const [w, q] = await Promise.allSettled([
    fetchData('https://api.open-meteo.com/v1/forecast?' + forecast),
    fetchData('https://air-quality-api.open-meteo.com/v1/air-quality?' + air)
  ]);
  return regions.map((_, i) => ({
    forecast:[w.value].flat()[i] ?? null, air:[q.value].flat()[i]?.current ?? null
  }));
}
function parseCSV(csv) {
  const table = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const char = csv[i];
    if (char === '"' && quoted && csv[i+1] === '"') { cell += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (!quoted && char === ',') { row.push(cell.trim()); cell = ''; }
    else if (!quoted && (char === '\n' || char === '\r')) {
      if (char === '\r' && csv[i+1] === '\n') i++;
      table.push([...row, cell.trim()]); row = []; cell = '';
    } else cell += char;
  }
  if (quoted) throw new Error('CSV 따옴표를 확인하세요.');
  if (cell || row.length) table.push([...row, cell.trim()]);
  const [headers, ...data] = table;
  if (!headers) throw new Error('CSV가 비어 있습니다.');
  return data.filter(fields => fields.some(Boolean)).map(fields => Object.fromEntries(headers.map((header, i) => [header, fields[i]])));
}
const columns = {
  province:['province','시도','시도명','시·도'], district:['district','시군','시군명','시군구','시군구명'],
  period:['period','기준년월','기준연월','기준일자'], hanwoo_farms:['hanwoo_farms','한우농가수'],
  hanwoo_heads:['hanwoo_heads','한우두수','한우사육두수'], beef_farms:['beef_farms','육우농가수'],
  beef_heads:['beef_heads','육우두수','육우사육두수']
};
async function ingest(db, data, kind, source, mode, suppliedPeriod, mapping = {}) {
  const records = new Map();
  for (const row of data) {
    const normalized = Object.fromEntries(Object.entries(row).map(([k,v]) => [k.replace(/[\s()]/g,''),v]));
    const get = field => [mapping[field], ...columns[field]].filter(Boolean)
      .map(name => normalized[name.replace(/[\s()]/g,'')]).find(value => value != null && value !== '');
    const rawProvince = String(get('province') ?? '').trim();
    const province = aliases[rawProvince] ?? rawProvince;
    const district = String(get('district') ?? '').trim();
    const year = String(normalized['년도'] ?? '').trim();
    const month = /^\d{4}$/.test(year) ? year + '-' + (suppliedPeriod?.slice(5) || '01') : suppliedPeriod;
    const match = String(get('period') ?? month ?? '').match(/^(\d{4})[-./]?(0[1-9]|1[0-2])(?:[-./]?\d{2})?$/);
    if (!province || !district || !match) throw new Error('시도, 시군 및 기준년월 열을 확인하세요.');
    const period = match[1] + '-' + match[2];
    const breed = mode === 'auto' ? ({한우:'hanwoo',육우:'beef'})[String(normalized['품종'] ?? '').trim()] ?? 'both' : mode;
    const values = [breed === 'beef' ? null : number(get('hanwoo_farms') ?? (breed === 'hanwoo' ? normalized['전체호수'] : null)),
      breed === 'beef' ? null : number(get('hanwoo_heads') ?? (breed === 'hanwoo' ? normalized['전체두수'] : null)),
      breed === 'hanwoo' ? null : number(get('beef_farms') ?? (breed === 'beef' ? normalized['전체호수'] : null)),
      breed === 'hanwoo' ? null : number(get('beef_heads') ?? (breed === 'beef' ? normalized['전체두수'] : null))];
    const id = JSON.stringify([province,district]);
    const previous = records.get(id);
    if (previous?.period === period) throw new Error('같은 시군과 기준년월이 중복됩니다.');
    if (!previous || previous.period < period) records.set(id, { province,district,period,values });
  }
  if (!records.size || records.size > 500) throw new Error('반영할 시군 수는 1~500개여야 합니다.');
  const statements = [...records.values()].map(({province,district,period,values}) => db.prepare(`
    INSERT INTO cattle_stats (province,district,period,source,hanwoo_farms,hanwoo_heads,beef_farms,beef_heads)
    VALUES (?1,?2,?3,?4,coalesce(?5,0),coalesce(?6,0),coalesce(?7,0),coalesce(?8,0))
    ON CONFLICT (province,district) DO UPDATE SET period=excluded.period,source=excluded.source,
      hanwoo_farms=coalesce(?5, CASE WHEN cattle_stats.source!='DEMO' AND cattle_stats.period=?3 THEN cattle_stats.hanwoo_farms ELSE 0 END),
      hanwoo_heads=coalesce(?6, CASE WHEN cattle_stats.source!='DEMO' AND cattle_stats.period=?3 THEN cattle_stats.hanwoo_heads ELSE 0 END),
      beef_farms=coalesce(?7, CASE WHEN cattle_stats.source!='DEMO' AND cattle_stats.period=?3 THEN cattle_stats.beef_farms ELSE 0 END),
      beef_heads=coalesce(?8, CASE WHEN cattle_stats.source!='DEMO' AND cattle_stats.period=?3 THEN cattle_stats.beef_heads ELSE 0 END),
      updated_at=CURRENT_TIMESTAMP WHERE cattle_stats.source='DEMO' OR cattle_stats.period<=excluded.period
  `).bind(province,district,period,source,...values));
  statements.push(db.prepare("INSERT INTO ingestion_logs (kind,source,raw_rows,affected,status,message) VALUES (?,?,?,0,'OK','수집 완료')").bind(kind,source,data.length));
  const results = await db.batch(statements);
  const log = results.pop();
  const affected = results.reduce((count, result) => count + result.meta.changes, 0);
  await db.prepare('UPDATE ingestion_logs SET affected=? WHERE id=?').bind(affected,log.meta.last_row_id).run();
  return { affected };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const db = env.DB;
    const method = request.method;
    if (path === '/') return env.ASSETS.fetch(new URL('/index.html', url));
    if (path === '/admin') return env.ASSETS.fetch(new URL('/admin.html', url));
    if (!path.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (method === 'POST' && request.headers.has('Origin') && request.headers.get('Origin') !== url.origin) return json({error:'요청 출처를 확인하세요.'},403);
    try {
      if (path === '/api/regions' && method === 'GET') {
        return json(await rows(db, "SELECT * FROM cattle_stats WHERE (?1='' OR province=?1) AND instr(province||' '||district,?2)>0 ORDER BY province,district",
          url.searchParams.get('province') ?? '', url.searchParams.get('q') ?? ''));
      }
      if (path === '/api/calculate' && method === 'POST') {
        const body = await request.json();
        if (typeof body.province !== 'string' || typeof body.district !== 'string') throw new Error('시도와 시군을 선택하세요.');
        const region = await db.prepare('SELECT * FROM cattle_stats WHERE province=? AND district=?').bind(body.province,body.district).first();
        if (!region || !['FMD','LSD'].includes(body.disease)) return json({error:'시군과 시나리오를 선택하세요.'},400);
        const farms = number(body.farms), cull = number(body.cull), target = number(body.target);
        const perVial = number(body.perVial), multiplier = number(body.multiplier);
        const unitPrice = number(body.unitPrice);
        if (!perVial || !multiplier) return json({error:'바이알당 도즈와 두당 도즈는 1 이상이어야 합니다.'},400);
        const doses = target * multiplier;
        if (!Number.isSafeInteger(doses) || !Number.isSafeInteger(Math.ceil(doses/perVial)*unitPrice)) throw new Error('산출 범위를 초과했습니다.');
        const vials = Math.ceil(doses/perVial);
        const neighbors = region.lat == null ? [] : (await rows(db,'SELECT province,district,lat,lon FROM cattle_stats WHERE lat IS NOT NULL AND lon IS NOT NULL AND NOT (province=? AND district=?)',region.province,region.district))
          .map(place => ({...place, km:distance(region,place)})).filter(place => place.km <= 40).sort((a,b) => a.km-b.km);
        await db.prepare('INSERT INTO simulation_logs (disease,province,district,farms,cull_heads,doses,vials) VALUES (?,?,?,?,?,?,?)')
          .bind(body.disease,region.province,region.district,farms,cull,doses,vials).run();
        return json({cull,doses,vials,budget:vials*unitPrice,neighbors,weather:region.lat == null ? null : (await weather([region]))[0]});
      }
      if (path === '/api/news' && method === 'GET') {
        const rss = await fetchData('https://news.google.com/rss/search?q=' + encodeURIComponent('구제역 OR 럼피스킨병') + '&hl=ko&gl=KR&ceid=KR:ko','text','follow');
        return json([...rss.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0,6).map(([,item]) => ({
          title:item.match(/<title>(.*?)<\/title>/s)?.[1], link:item.match(/<link>(.*?)<\/link>/s)?.[1],
          date:item.match(/<pubDate>(.*?)<\/pubDate>/s)?.[1]
        })));
      }
      if (path === '/api/admin/login' && method === 'POST') {
        if (!env.ADMIN_PASSWORD) return json({error:'ADMIN_PASSWORD 설정이 필요합니다.'},503);
        const {password} = await request.json();
        if (typeof password !== 'string') return json({error:'비밀번호를 입력하세요.'},400);
        const signingKey = await key(env.ADMIN_PASSWORD);
        const proof = await crypto.subtle.sign('HMAC',signingKey,encoder.encode('password:' + env.ADMIN_PASSWORD));
        if (!await crypto.subtle.verify('HMAC',signingKey,proof,encoder.encode('password:' + password))) return json({error:'비밀번호가 올바르지 않습니다.'},401);
        const expiry = Date.now() + 3600000;
        const signature = await crypto.subtle.sign('HMAC',signingKey,encoder.encode('session:' + expiry));
        const token = Array.from(new Uint8Array(signature), n => n.toString(16).padStart(2,'0')).join('');
        const response = json({ok:true});
        response.headers.set('Set-Cookie', 'af_session=' + expiry + '.' + token + '; HttpOnly; SameSite=Strict; Path=/api; Max-Age=3600' + (url.protocol === 'https:' ? '; Secure' : ''));
        return response;
      }
      if (!path.startsWith('/api/admin/') && !path.startsWith('/api/ingest/')) return json({error:'경로를 찾을 수 없습니다.'},404);
      if (!await authorized(request, env)) return json({error:'관리자 로그인이 필요합니다.'},401);
      if (path === '/api/admin/overview' && method === 'GET') {
        const [regions, simulations, ingestion, weather] = await Promise.all([
          rows(db,'SELECT * FROM cattle_stats ORDER BY province,district'),
          rows(db,'SELECT * FROM simulation_logs ORDER BY id DESC LIMIT 100'),
          rows(db,'SELECT * FROM ingestion_logs ORDER BY id DESC LIMIT 100'),
          rows(db,'SELECT * FROM weather_snapshots ORDER BY updated_at DESC')
        ]);
        return json({regions,simulations,ingestion,weather});
      }
      if (path === '/api/admin/reseed' && method === 'POST') {
        await db.batch(seed.split(';').map(part => part.trim()).filter(Boolean).map(sql => db.prepare(sql)));
        return json({ok:true});
      }
      if (path === '/api/admin/collect-weather' && method === 'POST') {
        const sites = await rows(db,'SELECT province,district,lat,lon FROM cattle_stats WHERE lat IS NOT NULL AND lon IS NOT NULL ORDER BY total_heads DESC LIMIT 8');
        const snapshots = sites.length ? await weather(sites) : [];
        const statements = sites.flatMap((site,i) => snapshots[i].forecast || snapshots[i].air ? [
          db.prepare('INSERT INTO weather_snapshots (province,district,payload) VALUES (?,?,?) ON CONFLICT (province,district) DO UPDATE SET payload=excluded.payload,updated_at=CURRENT_TIMESTAMP').bind(site.province,site.district,JSON.stringify(snapshots[i]))
        ] : []);
        const affected = statements.length;
        statements.push(db.prepare("INSERT INTO ingestion_logs (kind,source,raw_rows,affected,status,message) VALUES ('WEATHER','Open-Meteo',?,?,?,'거점 기상 수집')").bind(sites.length,affected,affected === sites.length ? 'OK' : 'PARTIAL'));
        await db.batch(statements);
        return json({affected});
      }
      if (path === '/api/ingest/csv' && method === 'POST') {
        const form = await request.formData();
        const file = form.get('file');
        if (!file || typeof file.arrayBuffer !== 'function' || !file.size || file.size > 2000000) return json({error:'2 MB 이하의 CSV를 선택하세요.'},400);
        const bytes = await file.arrayBuffer();
        let csv;
        try { csv = new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
        catch { csv = new TextDecoder('euc-kr',{fatal:true}).decode(bytes); }
        return json(await ingest(db,parseCSV(csv),'CSV',file.name,'auto',form.get('period')));
      }
      if (path === '/api/ingest/mafra' && method === 'POST') {
        const {grid, apiKey, mode, period, mapping} = await request.json();
        const token = apiKey || env.MAFRA_API_KEY;
        if (!token || !/^Grid_\d+(?:_\d+)*$/.test(grid) || !['both','hanwoo','beef'].includes(mode)) throw new Error('API 키, Grid ID 및 축종을 확인하세요.');
        const data = [];
        for (let start = 1; start <= 4001; start += 500) {
          const payload = await fetchData('https://data.mafra.go.kr/opendata/api/' + encodeURIComponent(token) + '/json/' + grid + '/' + start + '/' + (start+499));
          const result = payload[grid];
          if (!Array.isArray(result?.row) || !Number.isInteger(Number(result.list_total_count))) throw new Error('Grid JSON 응답 구조를 확인하세요.');
          data.push(...result.row);
          if (data.length >= Number(result.list_total_count)) return json(await ingest(db,data,'MAFRA',grid,mode,period,mapping));
        }
        throw new Error('수집 행 한도에 도달했습니다.');
      }
      return json({error:'경로 또는 메서드를 확인하세요.'},404);
    } catch (error) {
      const message = error instanceof SyntaxError ? '요청 데이터 형식을 확인하세요.' : error.message;
      if (path.startsWith('/api/ingest/')) {
        await db.prepare("INSERT INTO ingestion_logs (kind,source,raw_rows,affected,status,message) VALUES (?,'',0,0,'ERROR',?)")
          .bind(path.endsWith('/csv') ? 'CSV' : 'MAFRA','수집 실패').run().catch(() => {});
      }
      return json({error:/^(D1_|fetch failed)/i.test(message) || message.includes('https://') ? '데이터 요청을 처리할 수 없습니다.' : message},400);
    }
  }
};
