# 밴드 추천곡 투표 — 3분 설정 가이드

```
[band-vote/index.html]  ⇄  [Google Apps Script 웹 앱]  ⇄  [구글 시트 songs / votes]
   (카톡 링크로 여는 화면)       (Code.gs, 무료·계정 그대로)        (추천곡·투표 저장)
                                      │
                                      ├─ iTunes Search API (무료·키 없음) → 길이·장르·발매연도·앨범아트
                                      ├─ YouTube 검색 (키 없으면 결과 HTML에서 영상 추출, 실패 시 검색 링크)
                                      └─ Gemini API (무료 키, 선택) → 난이도·BPM·키·태그·한 줄 요약
```

- 화면 파일은 `kangyoungrok/hub` 저장소 `band-vote/`에 올라가 있어요.
- `index.html` 안의 `CONFIG.API_URL`이 **비어 있으면 데모 모드**(내 폰 브라우저에만 저장)로 동작하고,
  Apps Script 주소(`…/exec`)를 한 줄 넣으면 구글 시트와 연결돼요.
- 멤버는 **아티스트 + 곡명**만 넣으면 돼요. 유튜브 링크·길이·장르·앨범아트는 자동으로 붙고,
  추천인은 내 닉네임으로 자동 저장돼요.
- 공개 저장소이므로 올라간 파일에는 개인정보가 없어요. (Apps Script 주소는 나중에 들어가는 공개 주소예요.)

---

## 0. 먼저: GitHub Pages 켜기 (한 번만, 30초)

지금 `https://kangyoungrok.github.io/hub/band-vote/` 주소는 아직 **404**예요. Pages가 꺼져 있어서예요.

1. https://github.com/kangyoungrok/hub/settings/pages 열기
2. **Build and deployment → Source**: `Deploy from a branch`
3. **Branch**: `main` / `/ (root)` → **Save**
4. 1~2분 뒤 `https://kangyoungrok.github.io/hub/band-vote/` 가 열려요.

> 이 단계는 저장소 소유자 계정으로 로그인한 브라우저에서 한 번 눌러야 해요.

---

## 1. 구글 시트 만들기 (15초)

1. https://sheets.new 열기 (구글 계정 로그인 상태)
2. 왼쪽 위 문서 이름을 `밴드 추천곡 투표`처럼 바꿔요.
3. 끝! `songs`(곡 목록), `votes`(투표) 시트는 첫 요청 때 자동으로 만들어져요. 헤더 행도 자동이에요.

> **이미 쓰던 시트가 있어도 괜찮아요.** 새 코드로 배포하면 첫 요청 때 `songs` 시트 1행에 빠진 컬럼
> (`duration`, `genre`, `releaseYear`, `artworkUrl`, `difficulty`, `difficultyLabel`, `bpm`, `songKey`,
> `tags`, `aiSummary`, `youtubeMode`)을 자동으로 덧붙여 줘요. 기존 행·투표는 그대로예요.

## 2. Apps Script 붙여넣고 웹 앱 배포 (1~2분)

1. 시트 메뉴에서 **확장 프로그램 → Apps Script** 클릭
2. 편집기에 있는 기본 코드(`function myFunction() {}`)를 전부 지우고,
   아래 주소의 내용을 통째로 복사해서 붙여넣어요.
   - https://raw.githubusercontent.com/kangyoungrok/hub/main/band-vote/Code.gs
   - 또는 저장소 파일: https://github.com/kangyoungrok/hub/blob/main/band-vote/Code.gs
3. **저장** (Ctrl/⌘ + S) — 프로젝트 이름은 `band-vote` 등 아무거나.
4. 오른쪽 위 **배포 → 새 배포**
5. 왼쪽 톱니 **유형 선택 → 웹 앱**
6. 아래처럼 채워요.
   - 설명: `band vote` (아무거나)
   - **실행 계정**: `나`
   - **액세스 권한 있는 사용자**: **`모든 사용자`** ← 꼭 이거! (`모든 Google 계정 사용자`는 로그인 벽이 생겨요)
7. **배포** 클릭 → **액세스 승인** →
   계정 선택 → `Google hasn't verified this app`이 나오면 **고급 → (프로젝트 이름)(안전하지 않음)으로 이동 → 허용**
8. **웹 앱 URL**을 복사해요. `https://script.google.com/macros/s/AKfy…/exec` 형태예요.
   (끝이 `/exec` 인지 확인 — `/dev`면 안 돼요.)

> 이미 이전 버전을 배포했다면: 편집기에 새 `Code.gs`를 붙여넣고 저장 → **배포 → 배포 관리 → ✏️(수정) →
> 버전: 새 버전 → 배포**. 웹 앱 URL은 그대로 유지돼요.

### 2-1. (선택, 1분) 무료 Gemini 키로 난이도·특징 자동 분석

**키가 없어도** 유튜브 링크·길이·장르·발매연도·앨범아트는 자동으로 붙어요. 난이도는 추천 폼의
`직접 수정 / 추가 (선택)` 안에서 별점(1~5)으로 직접 고를 수 있어요.

키를 넣으면 곡을 추가할 때 **난이도 별점·라벨, 추정 BPM, 조성, 특징 태그 2~3개, 한 줄 합주 포인트**까지
자동으로 채워져요.

1. https://aistudio.google.com/apikey 열기 (구글 계정 로그인, **카드 등록 없음**)
2. **Create API key** → 발급된 키 복사 (`AIza…`)
3. Apps Script 편집기 왼쪽 아래 **⚙ 프로젝트 설정** → 맨 아래 **스크립트 속성 → 속성 추가**
   - 속성: `GEMINI_API_KEY`
   - 값: 복사한 키
   - **스크립트 속성 저장**
4. **배포 → 배포 관리 → ✏️(수정) → 버전: 새 버전 → 배포** (URL 그대로)

- `Code.gs`의 `CONFIG.GEMINI_MODEL` 기본값은 무료 티어 모델 `gemini-3.5-flash-lite`예요(2026-12 기준).
  실패하면 `GEMINI_FALLBACK_MODELS`의 다른 무료 모델을 차례로 시도해요.
  Google AI Studio 모델 목록에서 무료 티어인 모델을 확인하고 `CONFIG.GEMINI_MODEL`만 바꿔도 돼요.
- 키를 나중에 붙였다면, 기존 곡 카드에 생기는 **`AI 분석`** 버튼을 누르면 그 곡도 다시 분석돼요.
- 무료 티어에는 하루/분당 요청 한도가 있어요. 곡 추가·재분석 때만 1번씩 호출하니 밴드 단톡방 규모에는 충분해요.

### 2-2. (선택) YouTube Data API 키 — 있으면 더 안정적으로 영상 자동 연결

- 기본은 키 없이 동작해요. 곡을 추가할 때 서버가 유튜브 검색 결과 HTML에서 첫 영상 ID를 추출하고,
  막히면 검색 링크(`youtube.com/results?search_query=…`)를 저장해요. 어느 쪽이든 카드에 **유튜브에서 보기/듣기**
  버튼이 항상 붙어요.
- Google Cloud 콘솔에서 **YouTube Data API v3**를 사용 설정하고 API 키를 발급해
  스크립트 속성 `YOUTUBE_API_KEY`에 넣으면 공식 검색 API로 첫 영상을 찾아요.
- 멤버가 추천 폼의 `직접 수정 / 추가`에 유튜브 링크를 넣으면 그 영상이 항상 우선이에요. (`youtubeMode: manual`)

## 3. 웹 앱 주소를 화면에 넣기 (10초)

`band-vote/index.html` 맨 아래 `<script>` 안의 설정 블록:

```js
const CONFIG = {
  API_URL: '',          // ← 여기에 복사한 …/exec 주소를 따옴표 사이에 붙여넣기
  MAX_VOTES: 3,
  REQUEST_TIMEOUT_MS: 15000,
  ADD_TIMEOUT_MS: 45000,
  ITUNES_TIMEOUT_MS: 6000
};
```

- `API_URL: 'https://script.google.com/macros/s/AKfy…/exec'` 처럼 한 줄만 바꾸고 저장 → 커밋·푸시하면 끝이에요.
- **은지에게 그 URL만 보내 주면** 대신 넣어서 저장소에 올려 드릴 수 있어요. (브라우저 인계로 0~3단계를 같이 진행하는 것도 가능해요.)

---

## 자동으로 달리는 정보 한눈에

| 정보 | 어디서 | 키 필요? | 비고 |
| --- | --- | --- | --- |
| 유튜브 링크·썸네일 | 서버 자동 검색(영상) → 안 되면 검색 링크 · 데모는 즉시 검색 링크 | 아니오 (`YOUTUBE_API_KEY`는 선택) | 직접 넣은 링크가 있으면 그걸 우선 |
| 곡 길이·장르·발매연도·앨범아트 | iTunes Search API (`country=kr` → 결과 없으면 `us`) | 아니오 | 무료·CORS 허용 |
| 난이도(1~5 별점)·라벨·추정 BPM·조성·특징 태그·한 줄 합주 포인트 | Gemini API (`GEMINI_API_KEY`) | 선택 — 무료 키 | 키 없으면 추천 폼에서 별점만 직접 선택 가능 |
| 추천인 | 내 닉네임 자동 | 아니오 | 곡 추천 폼에서 따로 입력하지 않음 |

- 추천 폼은 **아티스트 + 곡명**만 필수예요. 입력하는 동안 iTunes에서 찾은 장르·길이·연도·앨범아트를 미리 보여 줘요.
- 유튜브 링크·난이도 별점·메모는 **`직접 수정 / 추가 (선택)`** 접기 영역 안에 있어요.

## 확인하기

1. `https://kangyoungrok.github.io/hub/band-vote/` 열기
2. 헤더의 **데모 모드** 배지가 사라졌는지 확인
3. 곡 하나 추천(아티스트+곡명만!) → 시트 `songs` 탭에 새 컬럼까지 채워진 행이 생겼는지 확인
4. 카드에 유튜브 버튼·난이도 별점·태그·길이/장르·한 줄 요약이 보이는지 확인
5. 투표 버튼 누르기 → `votes` 탭에 행이 생겼는지 확인
6. 카톡 단톡방에 링크를 붙이면 끝. 멤버는 링크를 누르고 닉네임만 정하면 바로 추천·투표할 수 있어요.

## 나중에 코드를 고칠 때

Apps Script 편집기에서 수정 → **배포 → 배포 관리 → ✏️(수정) → 버전: 새 버전 → 배포**.
이렇게 하면 **웹 앱 URL은 그대로** 유지돼요. (`새 배포`를 또 만들면 주소가 새로 나와요.)

## 규칙 바꾸기

- 표 수: `Code.gs` 맨 위 `CONFIG.MAX_VOTES`(기본 3). 바꿔서 새 버전 배포하면 서버 규칙이 바뀌고, 화면도 서버가 알려 주는 값(`/3`)을 따라가요.
- 글자 수 제한: 같은 `CONFIG`의 `MAX_ARTIST`, `MAX_TITLE`, `MAX_NAME`, `MAX_MEMO`.
- AI 모델: `CONFIG.GEMINI_MODEL`(기본 `gemini-3.5-flash-lite`), 대체 모델 `CONFIG.GEMINI_FALLBACK_MODELS`.

## 문제 해결

| 증상 | 원인 | 해결 |
| --- | --- | --- |
| 헤더에 **데모 모드**가 계속 보임 | `index.html`의 `API_URL`이 비어 있음 | 3단계에서 주소 넣고 푸시 |
| "서버에 연결하지 못했어요" | 배포 액세스 권한이 `모든 사용자`가 아님 / 주소가 `/dev` | 배포 관리에서 액세스 권한 수정(새 버전), 주소 끝을 `/exec`로 |
| "서버 응답을 읽지 못했어요" | `/exec` 주소가 아니거나 로그인 페이지로 넘어감 | 액세스 권한을 `모든 사용자`로 다시 배포 |
| 시트에 아무것도 안 쌓임 | 실행 계정이 `나`가 아님 / 시트를 못 찾음 | 배포 설정에서 실행 계정 `나`로. 그래도 안 되면 `Code.gs` 맨 위 `CONFIG.SPREADSHEET_ID`에 시트 주소의 `/d/` 뒤 ID를 넣고 새 버전 배포 |
| 카드에 **유튜브에서 보기**만 뜸(검색 링크) | 영상 자동 추출이 막힘(정상 fallback) | 그대로 둬도 검색으로 열려요. 정확한 영상이 필요하면 추천 폼에서 링크 직접 입력 또는 `YOUTUBE_API_KEY` 설정 |
| 길이·장르가 비어 있음 | iTunes에 그 곡이 없거나 검색어가 안 맞음 | 곡명을 정확히 입력해 보거나, 없어도 투표는 정상 동작 |
| **AI 분석** 버튼이 안 보임 | 서버에 `GEMINI_API_KEY`가 없음 | 2-1 단계로 키 추가 후 새 버전 배포 |
| AI 분석이 "실패했어요" | 모델명 변경·무료 한도 초과·일시 오류 | AI Studio에서 무료 모델명 확인 → `CONFIG.GEMINI_MODEL` 수정, 잠시 후 다시. 키가 없어도 앱은 정상 동작 |
| 다른 멤버 투표가 안 보임 | 화면이 마지막으로 불러온 상태 | 오른쪽 위 **새로고침** 버튼 (화면을 다시 열면 자동으로 최신) |
| 남의 곡을 삭제하고 싶음 | 서버 규칙상 추천인 이름이 같아야 삭제 가능 | 곡 추천자가 삭제하거나, 시트 `songs`/`votes`에서 직접 행 삭제 |

## 시트 `songs` 컬럼

`id` · `artist` · `title` · `youtube_url` · `video_id` · `recommender` · `memo` · `created_at` ·
`duration` · `genre` · `releaseYear` · `artworkUrl` · `difficulty` · `difficultyLabel` · `bpm` · `songKey` ·
`tags` · `aiSummary` · `youtubeMode`

- `youtubeMode`: `manual`(직접 링크) / `auto_video`(영상 자동 연결) / `auto_search`(검색 링크)
- `difficulty`: 1~5 정수(1=입문, 2=초중급, 3=중급, 4=중상급, 5=상급), 비어 있으면 미입력
- `tags`: 쉼표로 구분 (`신나는, 모던록, 떼창`)

## 알아 둘 점 (지인용 단순 규칙)

- 닉네임은 **기기 브라우저(localStorage)에만** 저장돼요. 다른 사람이 같은 닉네임을 쓰면 같은 사람으로 취급돼요. (로그인·인증 없음)
- 같은 곡 중복 추천은 막혀 있고, 같은 곡에 같은 닉네임 중복 투표도 막혀 있어요.
- 곡 삭제 권한은 **추천인 이름 일치**만 확인하는 간단한 방식이에요.
- 페이지와 시트 주소를 아는 사람이면 누구나 추천·투표할 수 있어요. (밴드 단톡방 공유용)
- 유튜브 썸네일 이미지는 `i.ytimg.com`, 앨범아트는 `is1-ssl.mzstatic.com`에서 불러와요. 막힌 환경에서는 대신 ▶ · ♪ 표시가 보여요.
- 곡 추가는 서버가 유튜브·iTunes·Gemini를 조회하느라 몇 초 걸릴 수 있어요(보통 2~8초).
