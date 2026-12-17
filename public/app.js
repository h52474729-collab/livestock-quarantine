const $ = id => document.getElementById(id);
const fmt = new Intl.NumberFormat('ko-KR');
let regions = [], selected, nearby = [], map, markers, heat, overlay;

async function api(path, body) {
  const response = await fetch(path, body ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)} : {});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? '요청에 실패했습니다.');
  return result;
}
function choose(region, pan = false) {
  selected = region;
  nearby = [];
  $('selected').textContent = region.province + ' ' + region.district + ' · ' + (region.source === 'DEMO' ? '시연 자료' : region.period);
  $('result').replaceChildren();
  if (pan && map && region.lat != null) map.setView([region.lat,region.lon],9);
  render();
}
function drawMap(data) {
  if (!map) return;
  [markers,heat,overlay].filter(Boolean).forEach(layer => map.removeLayer(layer));
  const located = data.filter(r => r.lat != null && r.lon != null);
  const max = Math.max(1,...located.map(r => r.total_heads));
  const mode = $('mode').value;
  if (mode !== 'markers' && L.heatLayer) heat = L.heatLayer(located.map(r => [r.lat,r.lon,r.total_heads/max]),{radius:29,blur:22}).addTo(map);
  markers = L.layerGroup().addTo(map);
  if (mode !== 'heat') located.forEach(r => {
    const label = document.createElement('span');
    label.textContent = r.district + ' · ' + fmt.format(r.total_heads) + '두';
    L.circleMarker([r.lat,r.lon],{radius:r === selected ? 8 : 5,color:'#0056aa',fillColor:'#168df7',fillOpacity:.8})
      .bindTooltip(label).on('click',() => choose(r,true)).addTo(markers);
  });
  overlay = L.layerGroup().addTo(map);
  if (selected?.lat != null && selected?.lon != null) {
    const center = [selected.lat,selected.lon];
    for (const radius of [3000,10000]) L.circle(center,{radius,color:'#0071e3',fillOpacity:.06}).addTo(overlay);
    for (const r of nearby) L.polyline([center,[r.lat,r.lon]],{color:'#195382',dashArray:'5 7'}).addTo(overlay);
  }
}
function bars(container, data) {
  const max = Math.max(1,...data.map(r => r.h + r.b));
  container.replaceChildren(...data.map(r => {
    const bar = document.createElement('div');
    bar.className = 'bar';
    const label = document.createElement('small');
    for (const text of [r.name,fmt.format(r.h+r.b)]) {
      const span = document.createElement('span');
      span.textContent = text;
      label.append(span);
    }
    const track = document.createElement('div');
    track.className = 'track';
    for (const count of [r.h,r.b]) {
      const fill = document.createElement('b');
      fill.style.width = 100*count/max + '%';
      track.append(fill);
    }
    bar.append(label,track);
    return bar;
  }));
}
function render() {
  const province = $('province').value, query = $('search').value.trim();
  const data = regions.filter(r => (!province || r.province === province) && (r.province+' '+r.district).includes(query));
  const demo = data.filter(r => r.source === 'DEMO').length;
  $('source').textContent = data.length ? '시연 자료 ' + demo + '개 · 가져온 자료 ' + (data.length-demo) + '개' : '검색 결과가 없습니다.';
  const h = data.reduce((sum,r) => sum+r.hanwoo_heads,0);
  const b = data.reduce((sum,r) => sum+r.beef_heads,0);
  $('districts').textContent = fmt.format(data.length);
  $('hanwoo').textContent = fmt.format(h);
  $('beef').textContent = fmt.format(b);
  $('share').textContent = h+b ? Math.round(100*h/(h+b)) + '% 한우' : '—';
  $('donut').style.setProperty('--share',(h+b ? 100*h/(h+b) : 0)+'%');
  const groups = new Map();
  for (const r of data) {
    const group = groups.get(r.province) ?? {name:r.province,h:0,b:0};
    group.h += r.hanwoo_heads;
    group.b += r.beef_heads;
    groups.set(r.province,group);
  }
  bars($('province-chart'),[...groups.values()]);
  bars($('top-chart'),data.toSorted((a,b) => b.total_heads-a.total_heads).slice(0,8).map(r => ({name:r.district,h:r.hanwoo_heads,b:r.beef_heads})));
  $('district').replaceChildren(new Option('시군 선택',''), ...data.map(r =>
    new Option(r.province + ' ' + r.district, String(regions.indexOf(r)))));
  $('district').value = data.includes(selected) ? String(regions.indexOf(selected)) : '';
  drawMap(data);
}
if (globalThis.L) {
  map = L.map('map').setView([36.35,127.75],7);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
} else $('map').textContent = '지도 라이브러리를 불러오지 못했습니다.';
for (const id of ['province','search','mode']) $(id).addEventListener('input',render);
$('district').addEventListener('change',event => {
  if (event.target.value !== '') choose(regions[Number(event.target.value)],true);
});
$('locate').onclick = () => {
  if (!navigator.geolocation) { $('geo-status').textContent = '현재 환경에서는 위치 기능을 사용할 수 없습니다.'; return; }
  $('geo-status').textContent = '현재 위치를 확인하는 중입니다.';
  navigator.geolocation.getCurrentPosition(({coords}) => {
    const metric = r => (r.lat-coords.latitude)**2 + ((r.lon-coords.longitude)*Math.cos(coords.latitude*Math.PI/180))**2;
    const closest = regions.filter(r => r.lat != null && r.lon != null).toSorted((a,b) => metric(a)-metric(b))[0];
    if (closest) choose(closest,true);
    $('geo-status').textContent = closest ? closest.district + ' 선택됨' : '좌표가 등록된 시군이 없습니다.';
  }, () => { $('geo-status').textContent = '현재 위치를 확인할 수 없습니다.'; }, {timeout:8000});
};
document.querySelectorAll('.preset').forEach(button => button.onclick = () => {
  $('calculate').elements.disease.value = button.dataset.disease;
  $('calculate').elements.farms.value = 1;
});
$('calculate').onsubmit = async event => {
  event.preventDefault();
  if (!selected) { $('result').textContent = '시군을 선택하세요.'; return; }
  const region = selected;
  const form = Object.fromEntries(new FormData(event.currentTarget));
  const button = event.submitter;
  button.disabled = true;
  $('result').textContent = '계산 중입니다.';
  try {
    const result = await api('/api/calculate',{...form,province:region.province,district:region.district});
    if (selected !== region) return;
    nearby = result.neighbors;
    render();
    const fields = [
      ['살처분 계획',fmt.format(result.cull)+'두'],['백신',fmt.format(result.doses)+' 도즈 · '+fmt.format(result.vials)+' 바이알'],
      ['백신 추정 비용',fmt.format(result.budget)+'원'],
      ['인력·소독약',fmt.format(form.staff*form.farms)+'명 · '+fmt.format(form.disinfectant*form.farms)+' L'],
      ['40 km 이내 등록 시군',nearby.map(r => r.district+' '+r.km.toFixed(1)+' km').join(', ') || '해당 자료 없음']
    ];
    const current = result.weather?.forecast?.current;
    const air = result.weather?.air;
    const daily = result.weather?.forecast?.daily;
    if (current) fields.push(['현재 기상',current.temperature_2m+' °C · 풍속 '+current.wind_speed_10m+' km/h · 강수 '+current.precipitation+' mm']);
    if (air) fields.push(['대기질','PM10 '+(air.pm10 ?? '—')+' · PM2.5 '+(air.pm2_5 ?? '—')+' µg/m³']);
    if (daily) fields.push(['7일 예보',daily.time.map((day,i) => day.slice(5)+' '+daily.temperature_2m_max[i]+' °C / '+daily.precipitation_sum[i]+' mm').join(' · ')]);
    if (!current && !air) fields.push(['기상 자료','조회할 수 없습니다.']);
    $('result').replaceChildren(...fields.map(([label,value]) => {
      const p = document.createElement('p');
      const strong = document.createElement('strong');
      strong.textContent = label + ' ';
      p.append(strong,value);
      return p;
    }));
  } catch (error) { if (selected === region) $('result').textContent = error.message; }
  finally { button.disabled = false; }
};
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const intro = document.querySelector('.intro');
  intro.addEventListener('pointermove',event => {
    intro.style.setProperty('--x',event.offsetX+'px');
    intro.style.setProperty('--y',event.offsetY+'px');
  });
  const observer = new IntersectionObserver(entries => entries.forEach(entry => {
    if (entry.isIntersecting) {
      entry.target.animate([{opacity:.65,transform:'translateY(10px)'},{opacity:1,transform:'none'}],{duration:350});
      observer.unobserve(entry.target);
    }
  }));
  document.querySelectorAll('.panel').forEach(panel => observer.observe(panel));
}
api('/api/regions').then(data => {
  regions = data;
  $('province').replaceChildren(...['',...new Set(regions.map(r => r.province))].map(value => new Option(value || '전국',value)));
  render();
}).catch(error => { $('source').textContent = error.message; });
api('/api/news').then(items => {
  const entries = items.filter(item => item.link?.startsWith('https://news.google.com/')).map(item => {
    const li = document.createElement('li'), a = document.createElement('a');
    a.href = item.link;
    a.textContent = (item.title ?? '').replace(/&(amp|quot|apos|lt|gt);/g,(_,key) => ({amp:'&',quot:'"',apos:"'",lt:'<',gt:'>'})[key]);
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    li.append(a);
    return li;
  });
  $('news').replaceChildren(...entries);
  if (!entries.length) $('news').textContent = '표시할 뉴스가 없습니다.';
}).catch(() => { $('news').textContent = '뉴스를 불러오지 못했습니다.'; });
