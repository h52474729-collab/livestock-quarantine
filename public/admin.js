const $ = id => document.getElementById(id);
const fields = {
  province:'시도',district:'시군',disease:'질병',farms:'농가 수',lat:'위도',lon:'경도',period:'기준년월',
  hanwoo_farms:'한우 농가',hanwoo_heads:'한우 두수',beef_farms:'육우 농가',beef_heads:'육우 두수',
  total_heads:'합계 두수',source:'출처',updated_at:'갱신 시각',created_at:'기록 시각',
  cull_heads:'살처분 계획',doses:'도즈',vials:'바이알',kind:'수집 유형',raw_rows:'원본 행',affected:'반영 시군',
  status:'상태',message:'메시지',payload:'기상 자료'
};
async function api(path, body) {
  const options = body instanceof FormData ? {method:'POST',body} :
    body === undefined ? {} : {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)};
  const response = await fetch('/api/' + path, options);
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401) { $('lock').hidden = false; $('dashboard').hidden = true; }
    throw Object.assign(new Error(data.error),{status:response.status});
  }
  return data;
}
function table(title, records) {
  const section = document.createElement('section'), heading = document.createElement('h2');
  section.className = 'panel';
  heading.textContent = title + ' (' + records.length + ')';
  section.append(heading);
  if (!records.length) return section;
  const wrapper = document.createElement('div'), grid = document.createElement('table');
  wrapper.className = 'table-wrap';
  const columns = Object.keys(records[0]);
  const headers = grid.createTHead().insertRow();
  for (const column of columns) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = fields[column] ?? column;
    headers.append(th);
  }
  const tbody = grid.createTBody();
  for (const record of records) {
    const row = tbody.insertRow();
    for (const column of columns) row.insertCell().textContent = String(record[column] ?? '—');
  }
  wrapper.append(grid);
  section.append(wrapper);
  return section;
}
async function overview() {
  const result = await api('admin/overview');
  $('tables').replaceChildren(table('수집 이력',result.ingestion),table('시뮬레이션 이력',result.simulations),
    table('전체 사육 자료',result.regions),table('기상 수집 자료',result.weather));
  $('lock').hidden = true;
  $('dashboard').hidden = false;
}
async function run(button, action) {
  button.disabled = true;
  $('status').textContent = '처리 중입니다.';
  try {
    const result = await action();
    await overview();
    $('status').textContent = result.affected == null ? '처리 완료' : result.affected + '개 시군 반영';
  } catch (error) { $('status').textContent = error.message; }
  finally { button.disabled = false; }
}
for (const [id,path] of [['login','admin/login'],['csv','ingest/csv'],['mafra','ingest/mafra']]) {
  $(id).onsubmit = event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    return run(event.submitter, async () => {
      if (id === 'csv') {
        const file = data.get('file');
        if (!file.size || file.size > 2000000) throw new Error('2 MB 이하의 CSV를 선택하세요.');
        const bytes = await file.arrayBuffer();
        try { new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
        catch {
          const text = new TextDecoder('euc-kr',{fatal:true}).decode(bytes);
          data.set('file',new Blob([text],{type:'text/csv;charset=utf-8'}),file.name);
        }
      }
      const fields = Object.fromEntries(data);
      if (fields.mapping) {
        try { fields.mapping = JSON.parse(fields.mapping); }
        catch { throw new Error('열 매핑 JSON 형식을 확인하세요.'); }
      }
      const result = await api(path,id === 'csv' ? data : fields);
      if (id === 'login' || id === 'mafra') form.reset();
      return result;
    });
  };
}
for (const id of ['reseed','collect-weather']) $(id).onclick = event => run(event.currentTarget,() => api('admin/'+id,{}));
overview().catch(error => { if (error.status !== 401) $('status').textContent = error.message; });
