# 밴드 추천곡 투표 — 3분 설정 가이드

```
[band-vote/index.html]  ⇄  [Google Apps Script 웹 앱]  ⇄  [구글 시트 songs / votes]
   (카톡 링크로 여는 화면)       (Code.gs, 무료·계정 그대로)        (추천곡·투표 저장)
```

- 화면 파일은 `kangyoungrok/hub` 저장소 `band-vote/`에 올라가 있어요.
- `index.html` 안의 `CONFIG.API_URL`이 **비어 있으면 데모 모드**(내 폰 브라우저에만 저장)로 동작하고,
  Apps Script 주소(`…/exec`)를 한 줄 넣으면 구글 시트와 연결돼요.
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

## 3. 웹 앱 주소를 화면에 넣기 (10초)

`band-vote/index.html` 맨 아래 `<script>` 안의 설정 블록:

```js
const CONFIG = {
  API_URL: '',          // ← 여기에 복사한 …/exec 주소를 따옴표 사이에 붙여넣기
  MAX_VOTES: 3,
  REQUEST_TIMEOUT_MS: 15000
};
```

- `API_URL: 'https://script.google.com/macros/s/AKfy…/exec'` 처럼 한 줄만 바꾸고 저장 → 커밋·푸시하면 끝이에요.
- **은지에게 그 URL만 보내 주면** 대신 넣어서 저장소에 올려 드릴 수 있어요. (브라우저 인계로 0~3단계를 같이 진행하는 것도 가능해요.)

---

## 확인하기

1. `https://kangyoungrok.github.io/hub/band-vote/` 열기
2. 헤더의 **데모 모드** 배지가 사라졌는지 확인
3. 곡 하나 추천 → 시트의 `songs` 탭에 행이 생겼는지 확인
4. 투표 버튼 누르기 → `votes` 탭에 행이 생겼는지 확인
5. 카톡 단톡방에 링크를 붙이면 끝. 멤버는 링크를 누르고 닉네임만 정하면 바로 추천·투표할 수 있어요.

## 나중에 코드를 고칠 때

Apps Script 편집기에서 수정 → **배포 → 배포 관리 → ✏️(수정) → 버전: 새 버전 → 배포**.
이렇게 하면 **웹 앱 URL은 그대로** 유지돼요. (`새 배포`를 또 만들면 주소가 새로 나와요.)

## 규칙 바꾸기

- 표 수: `Code.gs` 맨 위 `CONFIG.MAX_VOTES`(기본 3). 바꿔서 새 버전 배포하면 서버 규칙이 바뀌고, 화면도 서버가 알려 주는 값(`/3`)을 따라가요.
- 글자 수 제한: 같은 `CONFIG`의 `MAX_ARTIST`, `MAX_TITLE`, `MAX_NAME`, `MAX_MEMO`.

## 문제 해결

| 증상 | 원인 | 해결 |
| --- | --- | --- |
| 헤더에 **데모 모드**가 계속 보임 | `index.html`의 `API_URL`이 비어 있음 | 3단계에서 주소 넣고 푸시 |
| "서버에 연결하지 못했어요" | 배포 액세스 권한이 `모든 사용자`가 아님 / 주소가 `/dev` | 배포 관리에서 액세스 권한 수정(새 버전), 주소 끝을 `/exec`로 |
| "서버 응답을 읽지 못했어요" | `/exec` 주소가 아니거나 로그인 페이지로 넘어감 | 액세스 권한을 `모든 사용자`로 다시 배포 |
| 시트에 아무것도 안 쌓임 | 실행 계정이 `나`가 아님 / 시트를 못 찾음 | 배포 설정에서 실행 계정 `나`로. 그래도 안 되면 `Code.gs` 맨 위 `CONFIG.SPREADSHEET_ID`에 시트 주소의 `/d/` 뒤 ID를 넣고 새 버전 배포 |
| 다른 멤버 투표가 안 보임 | 화면이 마지막으로 불러온 상태 | 오른쪽 위 **새로고침** 버튼 (화면을 다시 열면 자동으로 최신) |
| 남의 곡을 삭제하고 싶음 | 서버 규칙상 추천인 이름이 같아야 삭제 가능 | 곡 추천자가 삭제하거나, 시트 `songs`/`votes`에서 직접 행 삭제 |

## 알아 둘 점 (지인용 단순 규칙)

- 닉네임은 **기기 브라우저(localStorage)에만** 저장돼요. 다른 사람이 같은 닉네임을 쓰면 같은 사람으로 취급돼요. (로그인·인증 없음)
- 같은 곡 중복 추천은 막혀 있고, 같은 곡에 같은 닉네임 중복 투표도 막혀 있어요.
- 곡 삭제 권한은 **추천인 이름 일치**만 확인하는 간단한 방식이에요.
- 페이지와 시트 주소를 아는 사람이면 누구나 추천·투표할 수 있어요. (밴드 단톡방 공유용)
- 유튜브 썸네일 이미지는 `i.ytimg.com`에서 불러와요. 막힌 환경에서는 대신 ▶ 아이콘이 보여요.
