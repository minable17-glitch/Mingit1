// ── 체험판(데모) 모드 ──
// 주소에 ?demo 가 붙어 들어오면, 실제 서버(DB) 대신 이 파일 안의 예시 반 데이터로 앱이 돌아감.
// · 기록·응원·꾸미기 등은 이 탭 안에서만 바뀌고 서버에는 아무것도 저장되지 않음
// · 기기에 저장된 진짜 로그인 정보(localStorage)는 건드리지 않음(이 탭 동안만 sessionStorage 를 대신 씀)
// · 책 검색만 진짜 검색 기능을 그대로 씀(읽기 전용)

const FLAG = 'saesak_demo_mode';
let on = false;
try {
  const q = new URLSearchParams(location.search);
  if (q.has('demo')) sessionStorage.setItem(FLAG, q.get('demo') === 'teacher' ? 'teacher' : 'student');
  on = !!sessionStorage.getItem(FLAG);
} catch { on = false; }
export const isDemo = on;

if (isDemo) {
  // 진짜 로그인 정보와 섞이지 않도록 이 탭에서는 localStorage 대신 sessionStorage 를 씀
  try { Object.defineProperty(window, 'localStorage', { value: window.sessionStorage, configurable: true }); } catch { /* 무시 */ }
}

export function demoRole() { try { return sessionStorage.getItem(FLAG) || 'student'; } catch { return 'student'; } }

// ── 예시 반 데이터 ──
const kst = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const today = kst();
const ME = 'demo-s0';
const TEACHER = 'demo-teacher';
const cls = { id: 'demo-class', name: '새싹 체험반', code: '체험', start_date: addDays(today, -17), goal_pct: 80,
  daily_target_minutes: 1, challenge_days: 30, paused_since: null, paused_days_total: 0, teacher_reads: false };

const names = ['나', '다온', '서준', '하은', '도윤', '예린', '시우', '유나', '지호', '수아', '현우', '채원', '민재', '소율', '준서', '나연', '태오', '지안'];
const days = [14, 14, 11, 9, 5, 17, 7, 2, 13, 15, 4, 12, 10, 8, 1, 6, 3, 0];
const acc = [['apple', 'star'], ['ribbon', 'clover'], ['acorn'], ['butterfly', 'heart'], ['balloon'], ['crown', 'rainbow', 'sun'], ['bell'], [], ['maple', 'bird'], ['blossom', 'sun', 'heart'], [], ['bell', 'apple'], ['moon'], ['ladybug', 'clover'], [], ['acorn'], [], []];
const decors = [['prop_name_sign', 'prop_flower_pot', null], ['prop_lantern', 'prop_mushroom_stool', null], ['prop_book_stack', null, null], ['prop_butterfly_light', 'prop_flower_pot', null], [], ['prop_rainbow_pinwheel', 'prop_firefly_jar', 'prop_name_sign'], ['prop_wood_chair', null, null], [], ['prop_birdhouse_pole', 'prop_watering_can', null], ['prop_low_fence', 'prop_lantern', 'prop_flower_pot'], [], ['prop_stepping_stones', null, null], [], ['prop_mushroom_stool', null, null], [], [], [], []];
const titles = ['어린 왕자', '긴긴밤', '아몬드', '시간을 파는 상점', '푸른 사자 와니니', '책 먹는 여우', '마당을 나온 암탉', '변신', '나의 라임오렌지나무'];
const notes = ['주인공이 끝까지 포기하지 않는 모습이 멋졌다.', '오늘은 조금 어려웠지만 끝까지 읽었다!', '친구에게도 이 책을 추천하고 싶다.', '다음 내용이 너무 궁금하다.'];

const S = {
  cls,
  roster: names.map((n, i) => ({ id: i === 0 ? ME : 'demo-s' + i, nickname: n, total_days: days[i],
    communal_minutes: [40, 25, 10, 30, 0, 55, 5, 0, 20, 35, 0, 15, 10, 5, 0, 0, 0, 0][i], total_pages: 30 + days[i] * 14,
    equipped_accessories: acc[i], created_at: addDays(today, -40), is_teacher: false, decor_placed: decors[i] })),
  avatar: null,
  accCounts: { apple: 2, star: 1, ribbon: 1, butterfly: 1, clover: 1 },
  decorCounts: { prop_name_sign: 1, prop_flower_pot: 1, prop_bunny_doll: 1, prop_lantern: 1 },
  books: [
    { id: 'demo-b0', student_id: ME, title: '어린 왕자', author: '생텍쥐페리', cover_url: null, is_completed: false, started_at: addDays(today, -6) + 'T09:00:00Z', completed_at: null },
    { id: 'demo-b1', student_id: ME, title: '긴긴밤', author: '루리', cover_url: null, is_completed: true, started_at: addDays(today, -15) + 'T09:00:00Z', completed_at: addDays(today, -7) + 'T09:00:00Z' },
  ],
  logs: [],
  cheers: [],
  nextId: 1,
};
// 내 지난 기록(오늘은 비워 둬서 체험하는 사람이 직접 남겨 볼 수 있게)
for (let k = 0; k < days[0]; k++) {
  S.logs.push({ id: 'demo-l' + k, student_id: ME, log_date: addDays(today, -(k + 1)), minutes: 10 + (k % 3) * 4, overflow_minutes: 0,
    pages: 12 + k, note: notes[k % notes.length], ocr_excerpt: k % 3 === 1 ? '가장 중요한 것은 눈에 보이지 않아.' : null,
    book_id: k < 6 ? 'demo-b0' : 'demo-b1', watered_at: addDays(today, -(k + 1)) + 'T12:00:00Z' });
}
// 친구들 기록(선생님 화면용)
S.roster.slice(1).forEach((s, i) => {
  for (let k = 0; k < s.total_days; k++) S.logs.push({ id: `demo-t${i}-${k}`, student_id: s.id, log_date: addDays(today, -(k + 1)), minutes: 10 + (k % 4) * 3,
    overflow_minutes: 0, pages: 10 + (k % 5), note: notes[(i + k) % notes.length], ocr_excerpt: null, book_id: 'demo-friend-' + i, watered_at: addDays(today, -(k + 1)) + 'T12:00:00Z', _title: titles[(i + 1) % titles.length] });
});
// 오늘 이미 읽은 친구들
const readToday = [1, 2, 5, 8, 9, 11, 12, 13, 3, 6, 15];
readToday.forEach((i, j) => S.logs.push({ id: 'demo-today' + i, student_id: 'demo-s' + i, log_date: today, minutes: 10 + j, overflow_minutes: 0, pages: 12,
  note: notes[j % notes.length], ocr_excerpt: null, book_id: 'demo-friend-' + (i - 1), watered_at: today + 'T08:00:00Z', _title: titles[i % titles.length] }));

const albumStudents = names.map((n, i) => ({ student_id: S.roster[i].id, nickname: n, days: [30, 28, 25, 22, 18, 29, 20, 14, 26, 27, 12, 24, 21, 19, 9, 16, 11, 7][i],
  minutes: 320 + i * 17, pages: 180 + i * 9, communal_minutes: 20, accessories: acc[(i + 3) % 18], completed_books: i % 2 ? [titles[i % 9]] : [],
  logs: [{ log_date: addDays(cls.start_date, -3), minutes: 12, pages: 15, note: notes[i % notes.length], book_title: titles[i % 9] }] }));
S.albums = [{ id: 'demo-a1', round_no: 1, period_start: addDays(cls.start_date, -30), period_end: addDays(cls.start_date, -1), next_start_date: cls.start_date,
  challenge_days: 30, created_at: cls.start_date, snapshot: { class_name: cls.name, class_pct: 82, communal_minutes: 420, total_students: 18, goal_pct: 80, students: albumStudents } }];

// ── 계산 도우미 ──
const roundStart = () => S.cls.start_date;
const myLogs = () => S.logs.filter((l) => l.student_id === ME);
const titleOf = (l) => l._title || S.books.find((b) => b.id === l.book_id)?.title || '';
const readDays = (id) => S.logs.filter((l) => l.student_id === id && l.watered_at && l.log_date >= roundStart()).length;
function progress() {
  const kids = S.roster.filter((s) => !s.is_teacher);
  const joined = new Set(S.logs.filter((l) => l.log_date === today).map((l) => l.student_id)).size;
  const pct = 61 + Math.max(0, readDays(ME) - 14) * 2; // 예시 반의 숲 진행률(내가 읽으면 조금씩 올라감)
  return [{ joined_today: joined, total_students: kids.length, class_pct: pct, communal_minutes: 250 }];
}
function rosterNow() { return S.roster.map((s) => (s.id === ME ? { ...s, total_days: readDays(ME), equipped_accessories: s.equipped_accessories } : s)); }

// ── 가짜 서버 ──
const REAL_URL = import.meta.env.VITE_SUPABASE_URL;
const REAL_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
export const DEMO_URL = 'https://demo.saesak.invalid';

const res = (body, status = 200) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fakeSession = () => ({ access_token: 'demo', token_type: 'bearer', expires_in: 3600 * 24, expires_at: Math.floor(Date.now() / 1000) + 3600 * 24,
  refresh_token: 'demo', user: { id: 'demo-user', aud: 'authenticated', role: 'authenticated', is_anonymous: true } });

// PostgREST 의 eq./in. 같은 조건을 아주 단순하게만 해석
function filters(u) {
  const f = {};
  for (const [k, v] of u.searchParams) { if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)) continue; f[k] = v; }
  return f;
}
const eqv = (f, k) => (f[k] && f[k].startsWith('eq.') ? decodeURIComponent(f[k].slice(3)) : undefined);
const inv = (f, k) => (f[k] && f[k].startsWith('in.') ? f[k].slice(4, -1).split(',').map((x) => decodeURIComponent(x.replace(/^"|"$/g, ''))) : undefined);

async function handle(url, init) {
  const u = new URL(url);
  const p = u.pathname;
  const method = (init?.method || 'GET').toUpperCase();
  const headers = new Headers(init?.headers || {});
  const single = (headers.get('accept') || '').includes('vnd.pgrst.object');
  const sel = u.searchParams.get('select') || '';
  const f = filters(u);
  let body = null;
  try { body = init?.body ? JSON.parse(init.body) : null; } catch { body = null; }
  const out = (rows) => {
    if (!single) return res(rows);
    const arr = Array.isArray(rows) ? rows : [rows];
    if (!arr.length) return res({ code: 'PGRST116', details: 'The result contains 0 rows', hint: null, message: 'JSON object requested, multiple (or no) rows returned' }, 406);
    return res(arr[0]);
  };

  // 로그인(익명) — 가짜 세션
  if (p.startsWith('/auth/v1/')) {
    if (p.endsWith('/logout')) return new Response(null, { status: 204 });
    if (p.endsWith('/user')) return res(fakeSession().user);
    return res(fakeSession());
  }

  // 책 검색·베스트셀러는 진짜 기능 사용(읽기 전용)
  if (p.startsWith('/functions/v1/')) {
    if (!REAL_URL) return res({ books: [] });
    const h = new Headers(init?.headers || {});
    h.set('apikey', REAL_KEY); h.set('Authorization', `Bearer ${REAL_KEY}`);
    try { return await fetch(REAL_URL + p + u.search, { ...init, headers: h }); } catch { return res({ books: [] }); }
  }

  // RPC
  if (p.startsWith('/rest/v1/rpc/')) {
    const fn = p.split('/').pop();
    switch (fn) {
      case 'get_class_progress': return res(progress());
      case 'get_class_read_days': return res(S.roster.map((s) => ({ student_id: s.id, days: s.id === ME ? readDays(ME) : s.total_days })));
      case 'get_forest_albums': return res(S.albums);
      case 'water_tree': {
        const list = myLogs().filter((l) => !l.watered_at && (!body?.p_log_id || l.id === body.p_log_id));
        list.forEach((l) => { l.watered_at = new Date().toISOString(); });
        return res(list.length);
      }
      case 'student_verify_pin': return res(true);
      case 'student_set_avatar': S.avatar = body?.p_avatar || null; return res(null);
      case 'student_set_equipped': S.roster[0].equipped_accessories = body?.p_types || []; return res(null);
      case 'student_set_decor': S.roster[0].decor_placed = body?.p_items || []; return res(null);
      case 'add_bonus_reading': { const n = Math.max(0, Math.floor((body?.p_extra_minutes || 0) / 10)); if (n) S.accCounts.clover = (S.accCounts.clover || 0) + n; return res(n); }
      case 'student_update_log': { const l = S.logs.find((x) => x.id === body?.p_log_id); if (l) { if ('p_note' in body) l.note = body.p_note; if ('p_ocr_excerpt' in body) l.ocr_excerpt = body.p_ocr_excerpt; } return res(null); }
      case 'teacher_delete_log': S.logs = S.logs.filter((x) => x.id !== body?.p_log_id); return res(null);
      case 'teacher_delete_student': S.roster = S.roster.filter((x) => x.id !== body?.p_student_id); return res(null);
      case 'pause_challenge': S.cls.paused_since = today; return res([S.cls]);
      case 'resume_challenge': S.cls.paused_since = null; return res([S.cls]);
      case 'set_teacher_reads': S.cls.teacher_reads = !!body?.p_on; return res(null);
      case 'teacher_reader_enter': return res([{ id: TEACHER, nickname: '선생님' }]);
      case 'start_new_challenge': return res([{ round_no: S.albums.length + 1 }]);
      default: return res(null);
    }
  }

  const table = p.replace('/rest/v1/', '');
  if (table === 'classes') {
    if (method === 'PATCH') { Object.assign(S.cls, body || {}); return out([S.cls]); }
    if (sel === 'teacher_reads') return out([{ teacher_reads: S.cls.teacher_reads }]);
    return out([S.cls]);
  }
  if (table === 'students') {
    const id = eqv(f, 'id');
    if (sel === 'id') return out(id ? [{ id }] : []);
    if (sel === 'avatar') return out([{ avatar: S.avatar }]);
    if (sel.startsWith('decor_counts')) return out([{ decor_counts: S.decorCounts, decor_placed: S.roster[0].decor_placed }]);
    if (sel.includes('accessory_counts')) return out([{ accessory_counts: S.accCounts, equipped_accessories: S.roster[0].equipped_accessories }]);
    return out(rosterNow());
  }
  if (table === 'logs') {
    if (method === 'POST') {
      const row = { id: 'demo-new' + S.nextId++, overflow_minutes: 0, ocr_excerpt: null, pages: null, watered_at: new Date().toISOString(), ...(Array.isArray(body) ? body[0] : body) };
      S.logs.unshift(row);
      return out([row]);
    }
    if (sel.includes('students!inner')) {
      const nick = (id) => S.roster.find((s) => s.id === id)?.nickname;
      return out(S.logs.filter((l) => nick(l.student_id)).sort((a, b) => (a.log_date < b.log_date ? 1 : -1))
        .map((l) => ({ ...l, books: { title: titleOf(l) }, students: { nickname: nick(l.student_id), class_id: S.cls.id } })));
    }
    if (sel === 'watered_at') return out([]);
    const sid = eqv(f, 'student_id') || ME;
    let rows = S.logs.filter((l) => l.student_id === sid);
    const d = eqv(f, 'log_date'); if (d) rows = rows.filter((l) => l.log_date === d);
    rows = rows.sort((a, b) => (a.log_date < b.log_date ? 1 : -1)).map((l) => ({ ...l, books: { title: titleOf(l) } }));
    return out(rows);
  }
  if (table === 'books') {
    if (method === 'POST') {
      const r = Array.isArray(body) ? body[0] : body;
      const bk = { id: 'demo-b' + S.nextId++, is_completed: false, started_at: new Date().toISOString(), completed_at: null, ...r };
      S.books.unshift(bk);
      return out([bk]);
    }
    if (method === 'PATCH') { const bk = S.books.find((b) => b.id === eqv(f, 'id')); if (bk) Object.assign(bk, body || {}); return out(bk ? [bk] : []); }
    if (sel.includes('is_completed') && !sel.includes('completed_at')) return out(S.books.filter((b) => b.student_id === ME && !b.is_completed));
    if (sel.includes('completed_at')) return out(S.books.filter((b) => b.student_id === ME && b.is_completed).sort((a, b) => (a.completed_at < b.completed_at ? 1 : -1)));
    if (sel.includes('started_at')) return out(S.roster.slice(1).map((s, i) => ({ student_id: s.id, title: titles[(i + 1) % titles.length], started_at: today })));
    if (sel.startsWith('student_id')) {
      const ids = inv(f, 'student_id') || [];
      const extra = S.books.filter((b) => b.is_completed).map((b) => ({ student_id: b.student_id }));
      return out([...extra, ...S.roster.slice(1).flatMap((s, i) => Array.from({ length: i % 3 }, () => ({ student_id: s.id })))].filter((r) => !ids.length || ids.includes(r.student_id)));
    }
    return out([]);
  }
  if (table === 'cheers') {
    if (method === 'POST') { S.cheers.push(Array.isArray(body) ? body[0] : body); return out([]); }
    if (sel.startsWith('from_student_id,')) return out([]);
    return out(S.roster.flatMap((s, i) => Array.from({ length: (i * 7) % 5 }, () => ({ from_student_id: s.id }))));
  }
  if (table === 'reading_sessions') {
    if (method !== 'GET') return out([]);
    return out(['demo-s1', 'demo-s5', 'demo-s9'].map((id) => ({ student_id: id, is_reading: true, updated_at: new Date().toISOString() })));
  }
  return out([]);
}

export async function demoFetch(input, init) {
  const url = typeof input === 'string' ? input : input.url;
  if (!url.startsWith(DEMO_URL)) return fetch(input, init);
  await new Promise((r) => setTimeout(r, 60)); // 진짜 서버처럼 아주 살짝 기다림
  return handle(url, init);
}

// 체험 시작용 로그인 정보
export function demoSession(role) {
  const classInfo = { ...S.cls };
  if (role === 'teacher') return { role: 'teacher', classInfo };
  return { role: 'student', classInfo, studentInfo: { id: ME, nickname: '나', class_id: S.cls.id } };
}
