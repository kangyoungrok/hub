/**
 * 밴드 추천곡 투표 — Google Apps Script 백엔드
 *
 * 사용법
 * 1. 구글 시트를 하나 만들고 [확장 프로그램 > Apps Script]를 엽니다.
 * 2. 이 파일 내용을 통째로 붙여넣고 저장합니다.
 * 3. [배포 > 새 배포 > 웹 앱]으로 배포합니다.
 *    - 실행 계정: 나
 *    - 액세스 권한: 모든 사용자 (Anyone)
 * 4. 나온 웹 앱 URL(…/exec)을 band-vote/index.html의 CONFIG.API_URL에 넣습니다.
 * 5. (선택) AI 난이도·특징 자동 분석을 쓰려면 Script Properties에 GEMINI_API_KEY를 넣습니다.
 *    (추가 기능을 쓰려면 새 버전으로 다시 배포하세요. 웹 앱 URL은 그대로예요.)
 *
 * 시트 구성 (없으면 첫 요청 때 자동으로 만듭니다. 기존 시트에 빠진 헤더가 있으면 자동으로 덧붙입니다)
 * - songs : id | artist | title | youtube_url | video_id | recommender | memo | created_at |
 *           duration | genre | releaseYear | artworkUrl | difficulty | difficultyLabel |
 *           bpm | songKey | tags | aiSummary | youtubeMode
 * - votes : song_id | voter | voted_at
 *
 * 자동으로 채워지는 정보
 * - 유튜브 링크가 비어 있으면: YOUTUBE_API_KEY가 있으면 YouTube Data API v3로 첫 영상 검색,
 *   없으면 유튜브 검색 결과 HTML에서 첫 videoId 추출. 둘 다 안 되면 검색 링크를 저장합니다.
 *   youtubeMode : manual(직접 넣음) / auto_video(영상 자동) / auto_search(검색 링크)
 * - iTunes Search API(무키)로 duration·genre·releaseYear·artworkUrl 자동 저장
 * - GEMINI_API_KEY가 있으면 Gemini로 difficulty·difficultyLabel·bpm·songKey·tags·aiSummary 자동 저장
 *
 * 규칙
 * - 1인 최대 MAX_VOTES표(기본 3표), 같은 곡 중복 투표 불가, 투표 취소·이동 가능
 * - 곡 삭제는 추천인(recommender) 이름이 일치할 때만 가능하며, 그 곡의 투표도 함께 지웁니다.
 * - 닉네임 일치는 간단한 지인용 확인이며 실제 인증은 아닙니다.
 */

var CONFIG = {
  // 비워 두면 이 스크립트가 바인딩된 스프레드시트를 사용합니다.
  // 웹 앱에서 시트를 찾지 못할 때만 시트 주소의 /d/ 뒤 ID를 넣어 주세요.
  SPREADSHEET_ID: '',
  MAX_VOTES: 3,
  SONGS_SHEET: 'songs',
  VOTES_SHEET: 'votes',
  MAX_ARTIST: 40,
  MAX_TITLE: 60,
  MAX_NAME: 12,
  MAX_MEMO: 100,
  MAX_URL: 300,

  // (선택) YouTube Data API v3 키. Script Properties의 YOUTUBE_API_KEY가 있으면 그걸 우선 씁니다.
  // 없어도 유튜브 검색 결과 HTML에서 영상 ID를 추출해 봅니다.
  YOUTUBE_API_KEY: '',

  // (선택) 무료 Gemini API 키. Script Properties의 GEMINI_API_KEY를 권장합니다(코드에 안 남음).
  GEMINI_API_KEY: '',
  // 무료 티어로 쓰는 모델. Google AI Studio 모델 목록에서 무료 모델로 바꿔도 됩니다.
  GEMINI_MODEL: 'gemini-3.5-flash-lite',
  GEMINI_FALLBACK_MODELS: ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-2.5-flash-lite']
};

var SONG_HEADERS = [
  'id', 'artist', 'title', 'youtube_url', 'video_id', 'recommender', 'memo', 'created_at',
  'duration', 'genre', 'releaseYear', 'artworkUrl', 'difficulty', 'difficultyLabel',
  'bpm', 'songKey', 'tags', 'aiSummary', 'youtubeMode'
];
var VOTE_HEADERS = ['song_id', 'voter', 'voted_at'];

var COL = {
  ID: 0, ARTIST: 1, TITLE: 2, YOUTUBE_URL: 3, VIDEO_ID: 4, RECOMMENDER: 5, MEMO: 6, CREATED_AT: 7,
  DURATION: 8, GENRE: 9, RELEASE_YEAR: 10, ARTWORK_URL: 11, DIFFICULTY: 12, DIFFICULTY_LABEL: 13,
  BPM: 14, SONG_KEY: 15, TAGS: 16, AI_SUMMARY: 17, YOUTUBE_MODE: 18
};

var DIFFICULTY_LABELS_ = { 1: '입문', 2: '초중급', 3: '중급', 4: '중상급', 5: '상급' };

var GEMINI_SCHEMA_ = {
  type: 'OBJECT',
  properties: {
    difficulty: { type: 'INTEGER' },
    difficultyLabel: { type: 'STRING' },
    bpm: { type: 'STRING' },
    key: { type: 'STRING' },
    tags: { type: 'ARRAY', items: { type: 'STRING' } },
    summary: { type: 'STRING' }
  },
  required: ['difficulty', 'difficultyLabel', 'bpm', 'key', 'tags', 'summary']
};

/* ── 진입점 ─────────────────────────────────────────────── */

function doGet(e) {
  try {
    var data = getData_();
    return json_({ ok: true, data: data });
  } catch (err) {
    return json_({ ok: false, error: toClientError_(err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var body = parseBody_(e);
    var action = String(body.action || '');
    if (!lock.tryLock(30000)) {
      return json_({ ok: false, error: { code: 'BUSY', message: '지금 요청이 많아요. 잠시 후 다시 시도해 주세요.' } });
    }
    try {
      ensureSheets_();
      var data;
      if (action === 'add_song') {
        data = addSong_(body);
      } else if (action === 'delete_song') {
        data = deleteSong_(body);
      } else if (action === 'toggle_vote') {
        data = toggleVote_(body);
      } else if (action === 'reanalyze_song') {
        data = reanalyzeSong_(body);
      } else {
        throw appError_('BAD_ACTION', '알 수 없는 요청이에요: ' + action);
      }
      return json_({ ok: true, data: data });
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return json_({ ok: false, error: toClientError_(err) });
  }
}

/** 편집기에서 한 번 실행해 시트를 미리 만들어 둘 때 쓰는 함수(선택) */
function setup() {
  ensureSheets_();
  return 'songs / votes 시트 준비 완료 (빠진 헤더 자동 추가)';
}

/* ── 요청 처리 ──────────────────────────────────────────── */

function addSong_(body) {
  var artist = requireText_(body.artist, CONFIG.MAX_ARTIST, '아티스트');
  var title = requireText_(body.title, CONFIG.MAX_TITLE, '곡명');
  var recommender = requireText_(body.recommender, CONFIG.MAX_NAME, '추천인');
  var memo = optionalText_(body.memo, CONFIG.MAX_MEMO, '메모');
  var ytInput = parseYoutube_(body.youtubeUrl);
  if (ytInput.error) throw appError_('BAD_URL', ytInput.error);

  var s = ensureSheets_();

  // 같은 아티스트 + 곡명이 이미 있으면 거절
  var songRows = readTable_(s.songs);
  var key = norm_(artist) + '|' + norm_(title);
  for (var i = 0; i < songRows.length; i++) {
    var c = songRows[i].cells;
    if (!String(c[COL.ID] || '').trim()) continue;
    if (norm_(c[COL.ARTIST]) + '|' + norm_(c[COL.TITLE]) === key) {
      throw appError_('DUPLICATE_SONG', '이미 추천된 곡이에요: ' + String(c[COL.ARTIST]) + ' - ' + String(c[COL.TITLE]) + ' (추천 ' + String(c[COL.RECOMMENDER]) + ')');
    }
  }

  // 1) 유튜브: 직접 링크 → 자동 영상 → 검색 링크 순서
  var youtube = resolveYoutube_(ytInput, artist, title);

  // 2) iTunes(무키): 길이·장르·발매연도·앨범아트
  var info = fetchItunesInfo_(artist, title) || {};

  // 3) Gemini(키가 있을 때만): 난이도·특징·BPM·키·태그·요약
  var manualDiff = parseDifficulty_(body.difficulty);
  var analysis = analyzeSong_(artist, title, info.genre, info.releaseYear) || {};

  var difficulty = manualDiff || analysis.difficulty || '';
  var difficultyLabel = '';
  if (difficulty) {
    // 직접 고른 별점이 있으면 그걸 우선하고, 없으면 AI 라벨
    difficultyLabel = manualDiff ? (DIFFICULTY_LABELS_[manualDiff] || '') : (analysis.difficultyLabel || DIFFICULTY_LABELS_[difficulty] || '');
  }

  var id = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  var createdAt = new Date().toISOString();
  var row = [];
  for (var z = 0; z < SONG_HEADERS.length; z++) row[z] = '';
  row[COL.ID] = id;
  row[COL.ARTIST] = artist;
  row[COL.TITLE] = title;
  row[COL.YOUTUBE_URL] = youtube.url;
  row[COL.VIDEO_ID] = youtube.videoId;
  row[COL.RECOMMENDER] = recommender;
  row[COL.MEMO] = memo;
  row[COL.CREATED_AT] = createdAt;
  row[COL.DURATION] = info.duration || '';
  row[COL.GENRE] = info.genre || '';
  row[COL.RELEASE_YEAR] = info.releaseYear || '';
  row[COL.ARTWORK_URL] = info.artworkUrl || '';
  row[COL.DIFFICULTY] = difficulty || '';
  row[COL.DIFFICULTY_LABEL] = difficultyLabel;
  row[COL.BPM] = analysis.bpm || '';
  row[COL.SONG_KEY] = analysis.key || '';
  row[COL.TAGS] = (analysis.tags && analysis.tags.length) ? analysis.tags.join(', ') : '';
  row[COL.AI_SUMMARY] = analysis.summary || '';
  row[COL.YOUTUBE_MODE] = youtube.mode;
  s.songs.appendRow(row);

  var data = getData_();
  data.addedId = id;
  return data;
}

/** Gemini 키를 나중에 붙인 뒤 기존 곡을 버튼 하나로 다시 분석 */
function reanalyzeSong_(body) {
  var id = String(body.id || '').trim();
  if (!id) throw appError_('VALIDATION', '곡 정보가 없어요.');
  if (!getGeminiKey_()) {
    throw appError_('NO_AI_KEY', '서버에 Gemini 키가 아직 없어요. SETUP.md의 GEMINI_API_KEY 설정을 먼저 해 주세요.');
  }

  var s = ensureSheets_();
  var rows = readTable_(s.songs);
  var target = null;
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].cells[COL.ID] || '').trim() === id) { target = rows[i]; break; }
  }
  if (!target) throw appError_('NOT_FOUND', '삭제된 곡이에요. 새로고침해 주세요.');

  var vals = [];
  for (var z = 0; z < SONG_HEADERS.length; z++) {
    vals[z] = target.cells[z] === undefined ? '' : target.cells[z];
  }
  var artist = String(vals[COL.ARTIST] || '').trim();
  var title = String(vals[COL.TITLE] || '').trim();
  var genre = String(vals[COL.GENRE] || '').trim();
  var year = String(vals[COL.RELEASE_YEAR] || '').trim();

  // 비어 있는 iTunes 정보가 있으면 같이 채움
  if (!String(vals[COL.DURATION] || '').trim() || !genre || !String(vals[COL.ARTWORK_URL] || '').trim()) {
    var info = fetchItunesInfo_(artist, title);
    if (info) {
      if (info.duration && !String(vals[COL.DURATION] || '').trim()) vals[COL.DURATION] = info.duration;
      if (info.genre) { vals[COL.GENRE] = info.genre; genre = info.genre; }
      if (info.releaseYear && !String(vals[COL.RELEASE_YEAR] || '').trim()) { vals[COL.RELEASE_YEAR] = info.releaseYear; year = info.releaseYear; }
      if (info.artworkUrl && !String(vals[COL.ARTWORK_URL] || '').trim()) vals[COL.ARTWORK_URL] = info.artworkUrl;
    }
  }

  // 유튜브 영상이 아직 없으면 자동으로 찾아봄
  if (!String(vals[COL.YOUTUBE_URL] || '').trim() && !String(vals[COL.VIDEO_ID] || '').trim()) {
    var yt = resolveYoutube_({ url: '', videoId: '' }, artist, title);
    vals[COL.YOUTUBE_URL] = yt.url;
    vals[COL.VIDEO_ID] = yt.videoId;
    vals[COL.YOUTUBE_MODE] = yt.mode;
  }

  var analysis = analyzeSong_(artist, title, genre, year);
  if (!analysis) throw appError_('AI_FAILED', 'AI 분석에 실패했어요. 잠시 후 다시 시도해 주세요.');
  vals[COL.DIFFICULTY] = analysis.difficulty;
  vals[COL.DIFFICULTY_LABEL] = analysis.difficultyLabel;
  vals[COL.BPM] = analysis.bpm;
  vals[COL.SONG_KEY] = analysis.key;
  vals[COL.TAGS] = (analysis.tags || []).join(', ');
  vals[COL.AI_SUMMARY] = analysis.summary;

  s.songs.getRange(target.row, 1, 1, SONG_HEADERS.length).setValues([vals]);

  var data = getData_();
  data.reanalyzedId = id;
  return data;
}

function deleteSong_(body) {
  var id = String(body.id || '').trim();
  var requester = String(body.recommender || '').replace(/\s+/g, ' ').trim();
  if (!id) throw appError_('VALIDATION', '곡 정보가 없어요.');
  if (!requester) throw appError_('VALIDATION', '추천인 이름이 필요해요.');

  var s = ensureSheets_();
  var songRows = readTable_(s.songs);
  var foundRow = -1;
  var owner = '';
  for (var i = 0; i < songRows.length; i++) {
    if (String(songRows[i].cells[COL.ID]).trim() === id) {
      foundRow = songRows[i].row;
      owner = String(songRows[i].cells[COL.RECOMMENDER]).trim();
      break;
    }
  }
  if (foundRow === -1) throw appError_('NOT_FOUND', '이미 삭제된 곡이에요. 새로고침해 주세요.');
  if (norm_(owner) !== norm_(requester)) throw appError_('FORBIDDEN', '추천한 사람만 삭제할 수 있어요.');

  s.songs.deleteRow(foundRow);

  // 이 곡의 투표도 함께 정리 (아래 행부터 지워야 행 번호가 밀리지 않음)
  var voteRows = readTable_(s.votes);
  for (var k = voteRows.length - 1; k >= 0; k--) {
    if (String(voteRows[k].cells[0]).trim() === id) s.votes.deleteRow(voteRows[k].row);
  }

  var data = getData_();
  data.deletedId = id;
  return data;
}

function toggleVote_(body) {
  var songId = String(body.songId || '').trim();
  var voter = String(body.voter || '').replace(/\s+/g, ' ').trim();
  if (!songId) throw appError_('VALIDATION', '곡 정보가 없어요.');
  if (!voter) throw appError_('VALIDATION', '닉네임을 먼저 정해 주세요.');
  if (voter.length > CONFIG.MAX_NAME) throw appError_('VALIDATION', '닉네임은 ' + CONFIG.MAX_NAME + '자까지 쓸 수 있어요.');

  var s = ensureSheets_();
  var songRows = readTable_(s.songs);
  var exists = false;
  for (var i = 0; i < songRows.length; i++) {
    if (String(songRows[i].cells[COL.ID]).trim() === songId) { exists = true; break; }
  }
  if (!exists) throw appError_('NOT_FOUND', '삭제된 곡이에요. 새로고침해 주세요.');

  var voteRows = readTable_(s.votes);
  var existingRow = -1;
  var mySongs = {};
  var myCount = 0;
  var voterNorm = norm_(voter);

  for (var k = 0; k < voteRows.length; k++) {
    var sid = String(voteRows[k].cells[0]).trim();
    var who = String(voteRows[k].cells[1]).trim();
    if (!sid || !who) continue;
    if (norm_(who) !== voterNorm) continue;
    if (sid === songId) {
      if (existingRow === -1) existingRow = voteRows[k].row;
      continue;
    }
    if (!mySongs[sid]) { mySongs[sid] = true; myCount++; }
  }

  if (existingRow !== -1) {
    // 이미 투표한 곡 → 취소
    s.votes.deleteRow(existingRow);
  } else {
    // 새 투표 → 최대 표 수 확인
    if (myCount >= CONFIG.MAX_VOTES) {
      throw appError_('MAX_VOTES', '표를 모두 썼어요(최대 ' + CONFIG.MAX_VOTES + '표). 다른 곡의 투표를 먼저 취소해 주세요.');
    }
    s.votes.appendRow([songId, voter, new Date().toISOString()]);
  }

  return getData_();
}

/* ── 시트 읽기 / 쓰기 ───────────────────────────────────── */

function getSpreadsheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss && CONFIG.SPREADSHEET_ID) {
    ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  }
  if (!ss) {
    throw appError_('NO_SPREADSHEET', '스프레드시트에 바인딩된 스크립트가 아니에요. 시트의 [확장 프로그램 > Apps Script]에서 열어 배포해 주세요.');
  }
  return ss;
}

function ensureSheet_(ss, name, headers) {
  var sh = ss.getSheetByName(name);
  if (!sh) {
    try {
      sh = ss.insertSheet(name);
    } catch (err) {
      sh = ss.getSheetByName(name);
      if (!sh) throw err;
    }
  }
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  } else {
    syncHeaders_(sh, headers);
  }
  return sh;
}

/** 기존 시트의 1행 헤더에 없는 컬럼만 뒤에 덧붙이는 마이그레이션 */
function syncHeaders_(sh, headers) {
  var lastCol = Math.max(1, sh.getLastColumn());
  var row = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  var existing = {};
  var current = [];
  for (var i = 0; i < row.length; i++) {
    var h = String(row[i] == null ? '' : row[i]).trim();
    current.push(h);
    if (h) existing[h] = true;
  }
  // 1행이 통째로 비어 있으면 전체 헤더를 채움
  var anyHeader = false;
  for (var a = 0; a < current.length; a++) { if (current[a]) { anyHeader = true; break; } }
  if (!anyHeader) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    return;
  }
  var missing = [];
  for (var j = 0; j < headers.length; j++) {
    if (!existing[headers[j]]) missing.push(headers[j]);
  }
  if (!missing.length) return;
  var startCol = lastCol + 1;
  sh.getRange(1, startCol, 1, missing.length).setValues([missing]);
  sh.getRange(1, 1, 1, startCol + missing.length - 1).setFontWeight('bold');
  sh.setFrozenRows(1);
}

function ensureSheets_() {
  var ss = getSpreadsheet_();
  return {
    ss: ss,
    songs: ensureSheet_(ss, CONFIG.SONGS_SHEET, SONG_HEADERS),
    votes: ensureSheet_(ss, CONFIG.VOTES_SHEET, VOTE_HEADERS)
  };
}

/** 헤더를 제외한 데이터 행을 { row: 시트 행 번호(1부터), cells: 값 배열 } 로 돌려줍니다. */
function readTable_(sheet) {
  var values = sheet.getDataRange().getValues();
  var rows = [];
  if (values.length < 2) return rows;
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    var hasAny = false;
    for (var j = 0; j < r.length; j++) {
      if (String(r[j]).trim() !== '') { hasAny = true; break; }
    }
    if (!hasAny) continue;
    rows.push({ row: i + 1, cells: r });
  }
  return rows;
}

function parseDifficultyCell_(v) {
  var s = String(v == null ? '' : v).trim();
  if (!s) return '';
  var n = Number(s);
  if (!isFinite(n) || n < 1 || n > 5) return '';
  return Math.round(n);
}

function parseTagsCell_(v) {
  if (Array.isArray(v)) {
    var arr = [];
    for (var i = 0; i < v.length; i++) {
      var t = String(v[i] == null ? '' : v[i]).replace(/^#+/, '').trim();
      if (t) arr.push(t);
    }
    return arr;
  }
  var s = String(v == null ? '' : v).trim();
  if (!s) return [];
  if (s.charAt(0) === '[') {
    try {
      var parsed = JSON.parse(s);
      if (Array.isArray(parsed)) {
        var out = [];
        for (var k = 0; k < parsed.length; k++) {
          var x = String(parsed[k] == null ? '' : parsed[k]).replace(/^#+/, '').trim();
          if (x) out.push(x);
        }
        return out;
      }
    } catch (err) { /* 쉼표 구분으로 */ }
  }
  var parts = s.split(',');
  var tags = [];
  for (var m = 0; m < parts.length; m++) {
    var p = parts[m].replace(/^#+/, '').trim();
    if (p) tags.push(p);
  }
  return tags;
}

function getData_() {
  var s = ensureSheets_();
  var songRows = readTable_(s.songs);
  var voteRows = readTable_(s.votes);

  var songs = [];
  var byId = {};
  for (var i = 0; i < songRows.length; i++) {
    var c = songRows[i].cells;
    var id = String(c[COL.ID] || '').trim();
    if (!id) continue;
    var videoId = String(c[COL.VIDEO_ID] || '').trim();
    var youtubeUrl = String(c[COL.YOUTUBE_URL] || '').trim();
    var mode = String(c[COL.YOUTUBE_MODE] || '').trim();
    if (!mode) mode = videoId ? 'auto_video' : (youtubeUrl ? 'manual' : 'auto_search');
    var bpmVal = c[COL.BPM];
    var yearVal = c[COL.RELEASE_YEAR];
    var song = {
      id: id,
      artist: String(c[COL.ARTIST] || '').trim(),
      title: String(c[COL.TITLE] || '').trim(),
      youtubeUrl: youtubeUrl,
      videoId: videoId,
      recommender: String(c[COL.RECOMMENDER] || '').trim(),
      memo: String(c[COL.MEMO] || '').trim(),
      createdAt: toIso_(c[COL.CREATED_AT]),
      votes: [],
      duration: String(c[COL.DURATION] || '').trim(),
      genre: String(c[COL.GENRE] || '').trim(),
      releaseYear: yearVal === '' || yearVal == null ? '' : String(yearVal).trim(),
      artworkUrl: String(c[COL.ARTWORK_URL] || '').trim(),
      difficulty: parseDifficultyCell_(c[COL.DIFFICULTY]),
      difficultyLabel: String(c[COL.DIFFICULTY_LABEL] || '').trim(),
      bpm: bpmVal === '' || bpmVal == null ? '' : String(bpmVal).trim(),
      songKey: String(c[COL.SONG_KEY] || '').trim(),
      tags: parseTagsCell_(c[COL.TAGS]),
      aiSummary: String(c[COL.AI_SUMMARY] || '').trim(),
      youtubeMode: mode
    };
    songs.push(song);
    byId[id] = song;
  }

  for (var k = 0; k < voteRows.length; k++) {
    var vc = voteRows[k].cells;
    var sid = String(vc[0] || '').trim();
    var voter = String(vc[1] || '').trim();
    if (!sid || !voter) continue;
    var target = byId[sid];
    if (!target) continue;
    var dup = false;
    for (var m = 0; m < target.votes.length; m++) {
      if (norm_(target.votes[m]) === norm_(voter)) { dup = true; break; }
    }
    if (!dup) target.votes.push(voter);
  }

  return {
    maxVotes: CONFIG.MAX_VOTES,
    aiEnabled: !!getGeminiKey_(),
    songs: songs,
    serverTime: new Date().toISOString()
  };
}

/* ── 자동 정보: 유튜브 ─────────────────────────────────── */

/** 직접 링크 → 자동 영상 → 검색 링크 */
function resolveYoutube_(ytInput, artist, title) {
  if (ytInput && ytInput.url) {
    return { url: ytInput.url, videoId: ytInput.videoId, mode: 'manual' };
  }
  var query = (artist + ' ' + title).replace(/\s+/g, ' ').trim();
  var searchUrl = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(query);
  var found = findYoutubeVideo_(query);
  if (found && found.videoId) {
    return {
      url: 'https://www.youtube.com/watch?v=' + found.videoId,
      videoId: found.videoId,
      mode: 'auto_video'
    };
  }
  return { url: searchUrl, videoId: '', mode: 'auto_search' };
}

function findYoutubeVideo_(query) {
  var key = getYoutubeKey_();
  if (key) {
    var apiUrl = 'https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=1' +
      '&regionCode=KR&relevanceLanguage=ko&q=' + encodeURIComponent(query) +
      '&key=' + encodeURIComponent(key);
    try {
      var apiRes = UrlFetchApp.fetch(apiUrl, { muteHttpExceptions: true });
      if (apiRes.getResponseCode() === 200) {
        var json = JSON.parse(apiRes.getContentText());
        var items = json && json.items ? json.items : [];
        if (items.length && items[0].id) {
          var vid = String(items[0].id.videoId || '');
          if (/^[A-Za-z0-9_-]{11}$/.test(vid)) return { videoId: vid };
        }
      }
    } catch (err) { /* HTML 검색으로 넘어감 */ }
  }

  try {
    var htmlUrl = 'https://www.youtube.com/results?hl=ko&gl=KR&search_query=' + encodeURIComponent(query);
    var res = UrlFetchApp.fetch(htmlUrl, {
      muteHttpExceptions: true,
      headers: { 'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.6' }
    });
    if (res.getResponseCode() !== 200) return null;
    var html = res.getContentText();
    var m = html.match(/"videoRenderer":\{"videoId":"([A-Za-z0-9_-]{11})"/);
    if (!m) m = html.match(/"videoId":"([A-Za-z0-9_-]{11})"/);
    if (m && /^[A-Za-z0-9_-]{11}$/.test(m[1])) return { videoId: m[1] };
  } catch (err2) { /* 검색 링크로 대체 */ }
  return null;
}

/* ── 자동 정보: iTunes Search API (무키) ─────────────────── */

function fetchItunesInfo_(artist, title) {
  var term = (artist + ' ' + title).replace(/\s+/g, ' ').trim();
  if (!term) return null;
  var countries = ['kr', 'us'];
  for (var i = 0; i < countries.length; i++) {
    try {
      var url = 'https://itunes.apple.com/search?term=' + encodeURIComponent(term) +
        '&entity=song&limit=5&country=' + countries[i];
      var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      if (res.getResponseCode() !== 200) continue;
      var json = JSON.parse(res.getContentText());
      var results = json && json.results ? json.results : [];
      if (!results.length) continue;
      var best = pickItunesResult_(results, artist, title);
      if (best) return normalizeItunes_(best);
    } catch (err) { /* 다음 스토어 */ }
  }
  return null;
}

function normalizeMatch_(v) {
  return String(v == null ? '' : v).toLowerCase().replace(/[\s\-_()[\]'\".,!?·]/g, '');
}

function scoreItunesResult_(r, artist, title) {
  var t = normalizeMatch_(title);
  var a = normalizeMatch_(artist);
  var rt = normalizeMatch_(r.trackName);
  var ra = normalizeMatch_(r.artistName);
  var score = 0;
  if (rt && rt === t) score += 100;
  else if (rt && t && (rt.indexOf(t) !== -1 || t.indexOf(rt) !== -1)) score += 45;
  if (a && ra && (ra === a || ra.indexOf(a) !== -1 || a.indexOf(ra) !== -1)) score += 40;
  if (/live|라이브|instrumental|inst\.|cover|karaoke|tribute/i.test(String(r.trackName || ''))) score -= 25;
  if (r.trackTimeMillis) score += 1;
  return score;
}

function pickItunesResult_(results, artist, title) {
  var best = null;
  var bestScore = -Infinity;
  for (var i = 0; i < results.length; i++) {
    var s = scoreItunesResult_(results[i], artist, title);
    if (s > bestScore) { best = results[i]; bestScore = s; }
  }
  return best;
}

function normalizeItunes_(r) {
  var date = String(r.releaseDate || '');
  var ms = Number(r.trackTimeMillis);
  var total = ms > 0 ? Math.round(ms / 1000) : 0;
  var duration = '';
  if (total > 0) {
    var mm = Math.floor(total / 60);
    var ss = total % 60;
    duration = mm + ':' + (ss < 10 ? '0' : '') + ss;
  }
  var art = String(r.artworkUrl100 || r.artworkUrl60 || '').trim()
    .replace(/100x100bb/, '300x300bb').replace(/60x60bb/, '300x300bb');
  return {
    genre: String(r.primaryGenreName || '').trim(),
    releaseYear: /^\d{4}/.test(date) ? date.slice(0, 4) : '',
    duration: duration,
    artworkUrl: art
  };
}

/* ── 자동 정보: Gemini (GEMINI_API_KEY 있을 때만) ─────────── */

function analyzeSong_(artist, title, genre, releaseYear) {
  var key = getGeminiKey_();
  if (!key) return null;

  var lines = [
    '너는 아마추어 밴드의 합주를 돕는 음악 코치야. 아래 곡을 커버하려는 팀을 위해 한국어로 정리해 줘.',
    '아티스트: ' + artist,
    '곡명: ' + title
  ];
  if (genre) lines.push('참고 장르: ' + genre);
  if (releaseYear) lines.push('참고 발매연도: ' + releaseYear);
  lines.push(
    '',
    '아래 JSON 형식으로만 답해:',
    '{',
    '  "difficulty": 1~5 정수 (1=입문, 2=초중급, 3=중급, 4=중상급, 5=상급),',
    '  "difficultyLabel": "입문" | "초중급" | "중급" | "중상급" | "상급" 중 하나,',
    '  "bpm": 추정 BPM 정수 문자열 (예: "124", 모르면 ""),',
    '  "key": 추정 조성 (예: "E minor", 모르면 ""),',
    '  "tags": 분위기·특징 태그 2~3개 (짧은 한국어 단어, 예: ["신나는", "모던록", "떼창"]),',
    '  "summary": 밴드 합주 포인트 한 줄 (한국어 50자 이내, 예: "리듬 기타 16비트 스트로크가 핵심, 후렴 고음 주의")',
    '}',
    '확실하지 않은 값은 일반적인 추정치로 자연스럽게 채워.'
  );
  var prompt = lines.join('\n');

  var models = [CONFIG.GEMINI_MODEL].concat(CONFIG.GEMINI_FALLBACK_MODELS || []);
  var seen = {};
  for (var i = 0; i < models.length; i++) {
    var model = String(models[i] || '').trim();
    if (!model || seen[model]) continue;
    seen[model] = true;
    var parsed = callGeminiModel_(model, key, prompt);
    if (parsed) return parsed;
  }
  return null;
}

function callGeminiModel_(model, key, prompt) {
  var url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
    encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);
  var payload = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.3,
      responseMimeType: 'application/json',
      responseSchema: GEMINI_SCHEMA_
    }
  };
  try {
    var res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) return null;
    var json = JSON.parse(res.getContentText());
    var cand = json && json.candidates && json.candidates[0];
    var parts = cand && cand.content && cand.content.parts ? cand.content.parts : [];
    var text = '';
    for (var p = 0; p < parts.length; p++) {
      if (parts[p].text) text += parts[p].text;
    }
    if (!text) return null;
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    var obj = JSON.parse(text);
    return normalizeAnalysis_(obj);
  } catch (err) {
    return null;
  }
}

function normalizeAnalysis_(obj) {
  if (!obj || typeof obj !== 'object') return null;
  var d = Math.round(Number(obj.difficulty));
  if (!isFinite(d) || d < 1) d = 3;
  if (d > 5) d = 5;

  var allowed = DIFFICULTY_LABELS_[d];
  var label = String(obj.difficultyLabel == null ? '' : obj.difficultyLabel).trim();
  if (label !== allowed) label = allowed;

  var bpm = '';
  var bpmRaw = String(obj.bpm == null ? '' : obj.bpm).replace(/[^0-9]/g, '');
  if (bpmRaw) {
    var b = Number(bpmRaw);
    if (b >= 30 && b <= 300) bpm = String(Math.round(b));
  }

  var songKey = String(obj.key == null ? '' : obj.key).replace(/\s+/g, ' ').trim().slice(0, 24);

  var tags = [];
  if (Array.isArray(obj.tags)) {
    for (var i = 0; i < obj.tags.length && tags.length < 4; i++) {
      var t = String(obj.tags[i] == null ? '' : obj.tags[i]).replace(/^#+/, '').trim().slice(0, 16);
      if (t) tags.push(t);
    }
  }

  var summary = String(obj.summary == null ? '' : obj.summary).replace(/\s+/g, ' ').trim().slice(0, 160);

  return { difficulty: d, difficultyLabel: label, bpm: bpm, key: songKey, tags: tags, summary: summary };
}

/* ── 도우미 ─────────────────────────────────────────────── */

function getScriptProp_(name) {
  try {
    return PropertiesService.getScriptProperties().getProperty(name) || '';
  } catch (err) {
    return '';
  }
}

function getGeminiKey_() {
  return String(getScriptProp_('GEMINI_API_KEY') || CONFIG.GEMINI_API_KEY || '').trim();
}

function getYoutubeKey_() {
  return String(getScriptProp_('YOUTUBE_API_KEY') || CONFIG.YOUTUBE_API_KEY || '').trim();
}

function parseDifficulty_(v) {
  if (v === '' || v == null) return 0;
  var n = Number(v);
  if (!isFinite(n) || n < 1 || n > 5) return 0;
  return Math.round(n);
}

function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function appError_(code, message) {
  var err = new Error(message);
  err.code = code;
  return err;
}

function toClientError_(err) {
  if (err && typeof err.code === 'string' && /^[A-Z_]+$/.test(err.code)) {
    return { code: err.code, message: String(err.message || '') };
  }
  return {
    code: 'SERVER_ERROR',
    message: '서버 오류가 났어요: ' + (err && err.message ? err.message : String(err))
  };
}

function parseBody_(e) {
  var raw = '';
  if (e && e.postData && typeof e.postData.contents === 'string') raw = e.postData.contents;
  if (!raw && e && e.parameter && e.parameter.action) raw = JSON.stringify(e.parameter);
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw appError_('BAD_REQUEST', '요청 형식을 읽지 못했어요.');
  }
}

function norm_(v) {
  return String(v == null ? '' : v).trim().toLowerCase();
}

function requireText_(value, max, label) {
  var s = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  if (!s) throw appError_('VALIDATION', label + '을(를) 입력해 주세요.');
  if (s.length > max) throw appError_('VALIDATION', label + '은(는) ' + max + '자까지 쓸 수 있어요.');
  return s;
}

function optionalText_(value, max, label) {
  var s = String(value == null ? '' : value).replace(/\r\n/g, '\n').trim();
  if (s.length > max) throw appError_('VALIDATION', label + '는 ' + max + '자까지 쓸 수 있어요.');
  return s;
}

/** 유튜브 주소 → { url: 표준 주소, videoId: 11자리 ID } 또는 { error: '...' } */
function parseYoutube_(input) {
  var raw = String(input == null ? '' : input).trim();
  if (!raw) return { url: '', videoId: '' };
  if (raw.length > CONFIG.MAX_URL) return { error: '유튜브 링크가 너무 길어요.' };

  var candidate = /^https?:\/\//i.test(raw) ? raw : 'https://' + raw;
  var m = candidate.match(/^https?:\/\/([^\/?#]+)([^?#]*)(\?[^#]*)?/i);
  if (!m) return { error: '유튜브 링크 형식을 확인해 주세요. (예: https://youtu.be/영상ID)' };

  var host = m[1].toLowerCase().replace(/:\d+$/, '').replace(/^www\./, '').replace(/^m\./, '');
  var path = m[2] || '';
  var query = m[3] ? m[3].slice(1) : '';
  var id = '';
  if (host === 'youtu.be') {
    var seg = path.split('/').filter(function (x) { return !!x; });
    id = seg[0] || '';
  } else if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    if (path === '/watch' || path === '/watch/') {
      var qs = query.split('&');
      for (var i = 0; i < qs.length; i++) {
        var kv = qs[i].split('=');
        if (kv[0] === 'v') { id = kv[1] || ''; break; }
      }
    } else {
      var parts = path.split('/').filter(function (x) { return !!x; });
      if (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live' || parts[0] === 'v') {
        id = parts[1] || '';
      }
    }
  } else {
    return { error: '유튜브 링크만 넣을 수 있어요. (youtube.com, youtu.be)' };
  }

  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) {
    return { error: '유튜브 영상 주소에서 영상 ID를 찾지 못했어요.' };
  }
  return { url: 'https://www.youtube.com/watch?v=' + id, videoId: id };
}

function toIso_(v) {
  if (v instanceof Date) {
    return isNaN(v.getTime()) ? new Date(0).toISOString() : v.toISOString();
  }
  var s = String(v || '').trim();
  if (!s) return new Date(0).toISOString();
  var d = new Date(s);
  if (!isNaN(d.getTime())) return d.toISOString();
  return new Date(0).toISOString();
}
