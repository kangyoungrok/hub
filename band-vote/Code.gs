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
 *
 * 시트 구성 (없으면 첫 요청 때 자동으로 만듭니다)
 * - songs : id | artist | title | youtube_url | video_id | recommender | memo | created_at
 * - votes : song_id | voter | voted_at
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
  MAX_URL: 300
};

var SONG_HEADERS = ['id', 'artist', 'title', 'youtube_url', 'video_id', 'recommender', 'memo', 'created_at'];
var VOTE_HEADERS = ['song_id', 'voter', 'voted_at'];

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
    if (!lock.tryLock(15000)) {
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
  return 'songs / votes 시트 준비 완료';
}

/* ── 요청 처리 ──────────────────────────────────────────── */

function addSong_(body) {
  var artist = requireText_(body.artist, CONFIG.MAX_ARTIST, '아티스트');
  var title = requireText_(body.title, CONFIG.MAX_TITLE, '곡명');
  var recommender = requireText_(body.recommender, CONFIG.MAX_NAME, '추천인');
  var memo = optionalText_(body.memo, CONFIG.MAX_MEMO, '메모');
  var yt = parseYoutube_(body.youtubeUrl);
  if (yt.error) throw appError_('BAD_URL', yt.error);

  var s = ensureSheets_();

  // 같은 아티스트 + 곡명이 이미 있으면 거절
  var songRows = readTable_(s.songs);
  var key = norm_(artist) + '|' + norm_(title);
  for (var i = 0; i < songRows.length; i++) {
    var c = songRows[i].cells;
    if (!String(c[0] || '').trim()) continue;
    if (norm_(c[1]) + '|' + norm_(c[2]) === key) {
      throw appError_('DUPLICATE_SONG', '이미 추천된 곡이에요: ' + String(c[1]) + ' - ' + String(c[2]) + ' (추천 ' + String(c[5]) + ')');
    }
  }

  var id = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  var createdAt = new Date().toISOString();
  s.songs.appendRow([id, artist, title, yt.url, yt.videoId, recommender, memo, createdAt]);

  var data = getData_();
  data.addedId = id;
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
    if (String(songRows[i].cells[0]).trim() === id) {
      foundRow = songRows[i].row;
      owner = String(songRows[i].cells[5]).trim();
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
    if (String(songRows[i].cells[0]).trim() === songId) { exists = true; break; }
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
  }
  return sh;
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

function getData_() {
  var s = ensureSheets_();
  var songRows = readTable_(s.songs);
  var voteRows = readTable_(s.votes);

  var songs = [];
  var byId = {};
  for (var i = 0; i < songRows.length; i++) {
    var c = songRows[i].cells;
    var id = String(c[0] || '').trim();
    if (!id) continue;
    var song = {
      id: id,
      artist: String(c[1] || '').trim(),
      title: String(c[2] || '').trim(),
      youtubeUrl: String(c[3] || '').trim(),
      videoId: String(c[4] || '').trim(),
      recommender: String(c[5] || '').trim(),
      memo: String(c[6] || '').trim(),
      createdAt: toIso_(c[7]),
      votes: []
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
    songs: songs,
    serverTime: new Date().toISOString()
  };
}

/* ── 도우미 ─────────────────────────────────────────────── */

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
  var u;
  try {
    u = new URL(candidate);
  } catch (err) {
    return { error: '유튜브 링크 형식을 확인해 주세요. (예: https://youtu.be/영상ID)' };
  }

  var host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  var id = '';
  if (host === 'youtu.be') {
    var seg = u.pathname.split('/').filter(function (x) { return !!x; });
    id = seg[0] || '';
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') {
      id = u.searchParams.get('v') || '';
    } else {
      var parts = u.pathname.split('/').filter(function (x) { return !!x; });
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
