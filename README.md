# AegisFarm KR

Cloudflare Workers와 D1 기반의 한우·육우 현황 및 방역 물량 계획 앱입니다.

## Windows에서 시작하기

Node.js LTS와 npm을 설치한 뒤 프로젝트 폴더의 PowerShell에서 실행합니다.

```powershell
npm install
Copy-Item .dev.vars.example .dev.vars
npm run schema
npm run seed
npm run dev
```

Wrangler에 표시되는 로컬 주소를 열면 42개 시군의 시연 자료가 표시됩니다. `/admin`은 로컬 예제 비밀번호 `ax_123`으로 접속할 수 있습니다. 시연 자료는 가상 수치입니다.

## 공공데이터 가져오기

관리자 화면에서 [한우 CSV](https://www.data.go.kr/data/15147310/fileData.do)와 [육우 CSV](https://www.data.go.kr/data/15147316/fileData.do)를 각각 적재합니다. 공식 CSV의 품종, 시도, 시군, 년도, 전체호수, 전체두수를 읽고, 연도만 있는 자료는 기본 1월로 저장합니다. 동일 시군·기준월의 한우와 육우 값은 합쳐집니다. 시연 지역의 좌표는 유지되며 신규 시군은 통계에 포함됩니다. 신규 시군의 지도 표시에는 좌표 입력이 필요합니다.

MAFRA Grid 수집에는 포털에서 발급받은 API 키와 데이터 서비스의 Grid ID가 필요합니다. 서비스의 JSON 응답에 따라 열 매핑을 입력할 수 있습니다. 매핑 키는 `province`, `district`, `period`, `hanwoo_farms`, `hanwoo_heads`, `beef_farms`, `beef_heads`입니다. 실제 Grid 서비스 응답은 키 발급 후 확인해야 합니다.

## GitHub 및 Cloudflare 배포

```powershell
git init -b main
git add .
git commit -m "feat: initialize AegisFarm KR"
gh auth login
gh repo create livestock-quarantine --public --source=. --remote=origin --push
npx wrangler login
npx wrangler d1 create livestock-db
```

D1 생성 결과의 `database_id`를 `wrangler.jsonc`에 넣고 아래 명령을 실행합니다. `ADMIN_PASSWORD`에는 운영용 무작위 비밀번호를 입력합니다. `MAFRA_API_KEY`는 서버에 키를 보관할 때 설정합니다.

```powershell
npx wrangler d1 execute DB --remote --yes --file=schema.sql
npx wrangler d1 execute DB --remote --yes --file=seed.sql
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put MAFRA_API_KEY
npm run deploy
```

배포는 Wrangler가 출력한 HTTPS 주소에서 확인합니다. Workers 설정은 [Cloudflare 공식 문서](https://developers.cloudflare.com/workers/wrangler/configuration/)를 참고하세요.

## 계산 기준

입력한 접종 두수와 두당 도즈를 곱하고, 바이알당 도즈로 나눈 값을 올림합니다. 인력과 소독약은 농가당 계획량을 기준으로 계산합니다. 지도 원과 40 km 인접 시군은 등록 좌표 기준의 직선 거리입니다. 기상과 대기질은 [Open-Meteo](https://open-meteo.com/) 자료를 표시합니다.
