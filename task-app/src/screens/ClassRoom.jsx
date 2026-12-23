// 학급(담임): 조회·종례 전달사항, 출결, 학생 특이사항, 명렬표(구글 시트에서 복사해 붙여넣기).
// 학생 정보는 본인만 볼 수 있고 AI 채팅 커넥터로는 내보내지 않음.
import { useCallback, useEffect, useState } from 'react';
import * as api from '../lib/api.js';
import { addDays, dueLabel, todayKST } from '../lib/date.js';
import Planner from './Planner.jsx';
import { periodText, schoolDaysList } from '../lib/schoolAttendance.js';
import Seating from './Seating.jsx';
import Chairs from './Chairs.jsx';
import Grades from './Grades.jsx';
import ClassExport from './ClassExport.jsx';
import ClassImages, { PickImages, Thumbs } from './ClassImages.jsx';
import { removeImage, uploadAll, usePasteImages, withUrls } from '../lib/classImages.js';
import { isImage, nameCapture } from '../lib/files.js';
import { ATT_REASONS, ATT_TYPES, daySummary, monthSummary, monthSummaryText, noticesText, parseRoster, reasonLabel, typeLabel } from '../lib/classroom.js';

const DOW = ['일', '월', '화', '수', '목', '금', '토'];

// 지각: 마지막으로 빠진 교시(조회~7교시) / 조퇴: 처음 빠진 교시(1교시~종례) / 결과: 빠진 교시 여러 개
function PeriodPicker({ type, value, onChange }) {
  if (type === 'absent') return null;
  const options = type === 'late' ? ['조회', '1', '2', '3', '4', '5', '6', '7'] : type === 'early' ? ['1', '2', '3', '4', '5', '6', '7', '종례'] : ['1', '2', '3', '4', '5', '6', '7'];
  const picked = value ? value.split(',') : [];
  const label = (o) => (/^\d$/.test(o) ? `${o}교시` : o);
  const hint = type === 'late' ? '몇 교시까지 빠졌나요?' : type === 'early' ? '몇 교시부터 빠졌나요?' : '빠진 교시를 모두 고르세요';
  return (
    <div className="stack">
      <span className="small muted">{hint} {value && <b>→ {periodText(type, value)}</b>}</span>
      <div className="row wrap">
        {options.map((o) => (
          <button key={o} type="button" className={picked.includes(o) ? 'chip on' : 'chip'}
            onClick={() => onChange(type === 'result' ? (picked.includes(o) ? picked.filter((x) => x !== o) : [...picked, o].sort((a, b) => Number(a) - Number(b))).join(',') : o)}>{label(o)}</button>
        ))}
      </div>
    </div>
  );
}
const SECTIONS = [
  { key: 'planner', label: '📒 일지' },
  { key: 'morning', label: '☀️ 조회' },
  { key: 'closing', label: '🌙 종례' },
  { key: 'attendance', label: '✅ 출결' },
  { key: 'notes', label: '📝 특이사항' },
  { key: 'roster', label: '👥 명렬표' },
  { key: 'seat', label: '🪑 자리 배치' },
  { key: 'chairs', label: '🙋 의자 체크' },
  { key: 'grades', label: '📊 성적' },
  { key: 'export', label: '📤 저장·인쇄' },
];

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    window.prompt('아래 내용을 복사하세요', text);
    return false;
  }
}

export default function ClassRoom({ tasks, categories, settings }) {
  const today = todayKST();
  const [day, setDay] = useState(today);
  const [section, setSection] = useState(() => { try { return localStorage.getItem('task-keeper.class-section') || 'planner'; } catch { return 'morning'; } });
  const [data, setData] = useState(undefined); // undefined = 불러오는 중, null = 표 준비 전
  const month = day.slice(0, 7);

  const load = useCallback(async () => setData(await api.loadClassMonth(month)), [month]);
  useEffect(() => {
    let alive = true;
    api.loadClassMonth(month).then((d) => { if (alive) setData(d); });
    return () => { alive = false; };
  }, [month]);
  const pick = (k) => { setSection(k); try { localStorage.setItem('task-keeper.class-section', k); } catch { /* 괜찮음 */ } };
  // 각 칸의 '🖨 인쇄·저장' → 저장·인쇄 칸을 그 기록 종류로 열기
  const [exportKind, setExportKind] = useState('school');
  const toExport = (kind) => { setExportKind(kind); pick('export'); };


  const run = async (fn) => {
    try {
      await fn();
      await load();
    } catch (e) {
      alert(`저장하지 못했어요: ${e.message}`);
    }
  };

  const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
  const students = data?.students ?? [];
  const needRoster = !students.length && (section === 'attendance' || section === 'notes');

  return (
    <section className="classroom">
      <header className="page-head"><h1>학급</h1></header>

      <div className="class-date">
        <button className="icon big" onClick={() => setDay(addDays(day, -1))} aria-label="전날">‹</button>
        <b>{Number(day.slice(5, 7))}월 {Number(day.slice(8))}일 ({DOW[dow]})</b>
        <button className="icon big" onClick={() => setDay(addDays(day, 1))} aria-label="다음 날">›</button>
        {day !== today && <button className="small" onClick={() => setDay(today)}>오늘</button>}
        <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="날짜 고르기" />
      </div>

      <div className="class-tabs" role="tablist">
        {SECTIONS.map((s) => (
          <button key={s.key} role="tab" aria-selected={section === s.key} className={section === s.key ? 'on' : ''} onClick={() => pick(s.key)}>{s.label}</button>
        ))}
      </div>

      {data === undefined && <p className="muted">불러오는 중…</p>}
      {data === null && <p className="notice">학급 기능을 준비하는 중이에요. 잠시 뒤 다시 열어 주세요.</p>}
      {data && needRoster && (
        <div className="block">
          <p>먼저 <b>👥 명렬표</b>를 넣어 주세요. 구글 시트에서 번호·이름 칸을 복사해 붙여넣으면 돼요.</p>
          <button className="primary" onClick={() => pick('roster')}>명렬표 넣으러 가기</button>
        </div>
      )}
      {section === 'planner' && <><Planner day={day} setDay={setDay} bell={settings?.bell_schedule ?? []} /><PrintBar label="일지" onClick={() => toExport('planner')} /></>}
      {data && !needRoster && (section === 'morning' || section === 'closing') && (
        <><Notices kind={section} day={day} today={today} notices={data.notices} tasks={tasks} categories={categories} run={run} /><PrintBar label="조회·종례 전달사항" onClick={() => toExport('notices')} /></>
      )}
      {data && !needRoster && section === 'attendance' && (
        <>
          <div className="print-bar">
            <button className="primary" onClick={() => toExport('school')}>🧾 출결처리현황(학교 양식) 인쇄·엑셀</button>
          </div>
          <Attendance day={day} month={month} students={students} records={data.attendance} run={run} />
        </>
      )}
      {data && !needRoster && section === 'notes' && <><Notes day={day} students={students} notes={data.notes} run={run} /><PrintBar label="특이사항" onClick={() => toExport('notes')} /></>}
      {data && section === 'roster' && <Roster students={students} run={run} />}
      {data && section === 'seat' && <Seating students={students} />}
      {data && section === 'chairs' && <Chairs day={day} setDay={setDay} />}
      {data && section === 'grades' && <Grades students={students} />}
      {section === 'export' && <ClassExport key={exportKind} day={day} initialKind={exportKind} />}

      <p className="small muted privacy-line">🔒 학급 기록은 선생님 본인만 볼 수 있어요. 건강·가정사 같은 민감한 내용은 적지 말고, 학교의 개인정보 지침을 따라 주세요.</p>
    </section>
  );
}

function PrintBar({ label, onClick }) {
  return <div className="print-bar"><button onClick={onClick}>🖨 {label} 인쇄·시트로 저장</button></div>;
}

// ── 조회·종례 전달사항 ─────────────────────
function Notices({ kind, day, today, notices, tasks, categories, run }) {
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  const list = notices.filter((n) => n.kind === kind && n.day === day).sort((a, b) => a.position - b.position);
  const nextPos = list.reduce((m, n) => Math.max(m, n.position + 1), 0);
  const label = kind === 'morning' ? '조회' : '종례';

  // 지난번(같은 달 안에서 가장 최근 날짜) 전달사항
  const earlier = [...new Set(notices.filter((n) => n.kind === kind && n.day < day).map((n) => n.day))].sort().at(-1);
  const prev = earlier ? notices.filter((n) => n.kind === kind && n.day === earlier) : [];

  // 담임 분류 업무 중 1주 안에 마감인 것 → 학생에게 전달할 거리 추천
  const homeroom = new Set(categories.filter((c) => /담임|학급/.test(c.name)).map((c) => c.id));
  const suggestions = tasks
    .filter((t) => homeroom.has(t.category_id) && t.due_date && t.due_date >= today && t.due_date <= addDays(today, 7))
    .filter((t) => !list.some((n) => n.body.includes(t.title)))
    .slice(0, 5);

  const add = (body) => run(() => api.addNotice({ day, kind, body, position: nextPos }));

  return (
    <div className="block stack">
      <div className="row">
        <h2 className="grow">{label} 전달사항</h2>
        {list.length > 0 && <button className="small" onClick={async () => { await copyText(noticesText(notices, kind, day)); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? '복사됨 ✓' : '📋 복사'}</button>}
      </div>
      {list.length > 0 ? (
        <ol className="notice-list">
          {list.map((n) => (
            <li key={n.id} className={n.done ? 'done' : ''}>
              <input type="checkbox" checked={n.done} onChange={() => run(() => api.updateNotice(n.id, { done: !n.done }))} aria-label="전달함" />
              <span className="grow">{n.body}</span>
              <button className="icon" onClick={() => run(() => api.deleteNotice(n.id))} aria-label="지우기">×</button>
            </li>
          ))}
        </ol>
      ) : <p className="small muted">아직 {label} 전달사항이 없어요.</p>}
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { add(text); setText(''); } }}>
        <input className="grow" placeholder={`${label}에 전할 말 (예: 체험학습 신청서 금요일까지)`} value={text} onChange={(e) => setText(e.target.value)} />
        <button className="primary" disabled={!text.trim()}>추가</button>
      </form>
      {prev.length > 0 && list.length === 0 && (
        <button className="link small" onClick={() => run(() => Promise.all(prev.map((n, i) => api.addNotice({ day, kind, body: n.body, position: i }))))}>
          ↩ {Number(earlier.slice(5, 7))}/{Number(earlier.slice(8))} {label} 전달사항 {prev.length}개 가져오기
        </button>
      )}
      {suggestions.length > 0 && (
        <div className="suggest">
          <p className="small muted">담임 업무 중 곧 마감인 것 — 눌러서 전달사항에 넣기</p>
          <div className="row wrap">
            {suggestions.map((t) => (
              <button key={t.id} className="chip" onClick={() => add(`${t.title} (${dueLabel(t.due_date, today)})`)}>＋ {t.title} <span className="muted small">{dueLabel(t.due_date, today)}</span></button>
            ))}
          </div>
        </div>
      )}
      <ClassImages kind={kind} day={day} title={`${label} 그림`} />
      <p className="small muted">체크 = 학생들에게 전달함. 📋 복사로 칠판·메신저에 붙여넣을 수 있어요.</p>
    </div>
  );
}

// 첨부서류: 자주 쓰는 것 누르기 + 직접 입력 (쉼표로 이어 저장)
const DOCS = ['진료확인서', '처방전', '약봉투', '학부모의견서', '담임의견서', '진단서'];
function DocsPicker({ value, onChange }) {
  const [text, setText] = useState('');
  const list = value ? value.split(', ').filter(Boolean) : [];
  const toggle = (d) => onChange((list.includes(d) ? list.filter((x) => x !== d) : [...list, d]).join(', '));
  const add = () => {
    const names = text.split(/[,，]/).map((x) => x.trim()).filter(Boolean).filter((x) => !list.includes(x));
    if (names.length) onChange([...list, ...names].join(', '));
    setText('');
  };
  const custom = list.filter((d) => !DOCS.includes(d));
  return (
    <div className="row wrap small docs-pick">
      <span className="muted">첨부서류</span>
      {DOCS.map((d) => <button key={d} type="button" className={list.includes(d) ? 'chip on' : 'chip'} onClick={() => toggle(d)}>{d}</button>)}
      {custom.map((d) => <button key={d} type="button" className="chip on" onClick={() => toggle(d)} title="눌러서 빼기">{d} ×</button>)}
      <input className="docs-input" placeholder="직접 입력 (Enter)" value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); add(); } }} onBlur={add} />
    </div>
  );
}

// ── 출결 ──────────────────────────────
function Attendance({ day, month, students, records, run }) {
  const [editing, setEditing] = useState(null); // student id
  const blank = { type: 'absent', reason: 'sick', memo: '', periods: '', docs: '', until: '', editId: null };
  const [form, setForm] = useState(blank);
  const [copied, setCopied] = useState(false);
  const active = students.filter((s) => s.active);
  const sum = daySummary(students, records, day);
  const monthly = monthSummary(students, records, month);

  function open(s) {
    setEditing(editing === s.id ? null : s.id);
    setForm(blank);
  }

  return (
    <>
      <div className="block stack">
        <div className="att-summary">
          <span>재적 <b>{sum.enrolled}</b></span>
          <span>출석 <b>{sum.enrolled - sum.absent}</b></span>
          {ATT_TYPES.map((t) => <span key={t.key} className={sum[t.key] ? 'has' : ''}>{t.label} <b>{sum[t.key]}</b></span>)}
        </div>
        <ul className="att-list">
          {active.map((s) => {
            const mine = records.filter((r) => r.student_id === s.id && r.day === day);
            return (
              <li key={s.id} className={mine.length ? 'marked' : ''}>
                <button className="att-row" onClick={() => open(s)} aria-expanded={editing === s.id}>
                  <span className="att-num">{s.number}</span>
                  <span className="grow">{s.name}</span>
                  {mine.map((r) => <span key={r.id} className={`att-tag t-${r.type}`}>{reasonLabel(r.reason)}{typeLabel(r.type)}</span>)}
                  {!mine.length && <span className="small muted">출석</span>}
                </button>
                {editing === s.id && (
                  <div className="att-edit stack">
                    {mine.map((r) => (
                      <div key={r.id} className="row small">
                        <span className="grow">{reasonLabel(r.reason)}{typeLabel(r.type)}{r.type !== 'absent' ? ` ${periodText(r.type, r.periods)}` : ''}{r.memo ? ` · ${r.memo}` : ''}{r.docs ? ` · 📎${r.docs}` : ''}</span>
                        <button type="button" className={`chip small${form.editId === r.id ? ' on' : ''}`} onClick={() => setForm(form.editId === r.id ? blank : { ...blank, type: r.type, reason: r.reason, memo: r.memo ?? '', periods: r.periods ?? '', docs: r.docs ?? '', editId: r.id })}>{form.editId === r.id ? '수정 취소' : '수정'}</button>
                        <button type="button" className="chip small danger-chip" onClick={() => confirm(`${s.name} ${reasonLabel(r.reason)}${typeLabel(r.type)} 기록을 지울까요?`) && run(async () => { await api.clearAttendance(r.id); if (form.editId === r.id) setForm(blank); })}>지우기</button>
                      </div>
                    ))}
                    {form.editId && <p className="small edit-note">✎ 위 기록을 고치는 중이에요. 바꾼 뒤 ‘수정 저장’을 누르세요.</p>}
                    <div className="row wrap">
                      {ATT_TYPES.map((t) => <button key={t.key} type="button" className={form.type === t.key ? 'chip on' : 'chip'} onClick={() => setForm({ ...form, type: t.key })}>{t.label}</button>)}
                    </div>
                    <div className="row wrap">
                      {ATT_REASONS.map((r) => <button key={r.key} type="button" className={form.reason === r.key ? 'chip on' : 'chip'} onClick={() => setForm({ ...form, reason: r.key })}>{r.label}</button>)}
                    </div>
                    <PeriodPicker type={form.type} value={form.periods} onChange={(periods) => setForm({ ...form, periods })} />
                    <input placeholder="사유 (예: 감기, 병원진료, 현장체험학습)" value={form.memo} onChange={(e) => setForm({ ...form, memo: e.target.value })} />
                    {form.type === 'absent' && (
                      <>
                        <DocsPicker value={form.docs} onChange={(docs) => setForm({ ...form, docs })} />
                        {form.reason === 'approved' && /체험\s*학습/.test(form.memo) && <p className="small muted">현장체험학습은 첨부서류가 ‘체험학습신청서, 보고서’로 자동으로 적혀요.</p>}
                        <label className="row small">
                          <span className="muted">여러 날이면 ~</span>
                          <input type="date" value={form.until} min={day} onChange={(e) => setForm({ ...form, until: e.target.value })} />
                          <span className="muted">까지 (주말·공휴일 빼고 {form.editId ? '같은 내용으로 이어서 ' : ''}저장)</span>
                        </label>
                      </>
                    )}
                    {form.type !== 'absent' && <p className="small muted">지각·조퇴·결과의 첨부서류는 ‘학부모와연락’으로 자동으로 적혀요.</p>}
                    <div className="row">
                      <span className="grow" />
                      {form.editId && <button type="button" onClick={() => setForm(blank)}>취소</button>}
                      <button className="primary" onClick={() => run(async () => {
                        if (form.editId) {
                          await api.updateAttendance(form.editId, form);
                          // 기간을 넣었으면 다음 날부터 그날까지 같은 내용으로 이어서 저장(이미 있는 같은 종류 기록은 덮어씀)
                          if (form.type === 'absent' && form.until && form.until > day) {
                            const days = schoolDaysList(day, form.until).filter((d) => d > day);
                            if (days.length) await api.setAttendance({ studentId: s.id, day, days, type: form.type, reason: form.reason, memo: form.memo, periods: form.periods, docs: form.docs });
                          }
                          setForm(blank);
                          return;
                        }
                        const days = form.type === 'absent' && form.until && form.until > day ? schoolDaysList(day, form.until) : null;
                        await api.setAttendance({ studentId: s.id, day, days, type: form.type, reason: form.reason, memo: form.memo, periods: form.periods, docs: form.docs });
                        setEditing(null);
                      })}>{form.editId ? '수정 저장' : '저장'}</button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <p className="small muted">이름을 누르면 결석·지각·조퇴·결과와 사유를 적을 수 있어요. 아무것도 없으면 출석이에요.</p>
      </div>

      <details className="block">
        <summary><b>📊 {Number(month.slice(5))}월 출결 요약</b> <span className="small muted">{monthly.length ? `${monthly.length}명 기록 있음` : '특이 없음'}</span></summary>
        {monthly.length > 0 && (
          <ul className="month-att">
            {monthly.map(({ student, list }) => (
              <li key={student.id}>
                <b>{student.number}번 {student.name}</b>
                <span className="small"> {list.map((r) => `${Number(r.day.slice(8))}일 ${reasonLabel(r.reason)}${typeLabel(r.type)}${r.memo ? `(${r.memo})` : ''}`).join(', ')}</span>
              </li>
            ))}
          </ul>
        )}
        <button className="small" onClick={async () => { await copyText(monthSummaryText(monthly, month)); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? '복사됨 ✓' : '📋 요약 복사'}</button>
        <p className="small muted">월말 출결 마감 때 나이스 입력 내용과 맞춰 보세요.</p>
      </details>
    </>
  );
}

// ── 학생 특이사항 ───────────────────────────
function Notes({ day, students, notes, run }) {
  const [studentId, setStudentId] = useState('');
  const [text, setText] = useState('');
  const [filter, setFilter] = useState('');
  const [pending, setPending] = useState([]); // 저장 전 붙인 그림 [{ key, file, url }]
  const [imgs, setImgs] = useState([]);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const byId = Object.fromEntries(students.map((s) => [s.id, s]));
  const shown = notes.filter((n) => !filter || n.student_id === filter);

  useEffect(() => {
    let alive = true;
    api.loadClassImages({ kind: 'notes' }).then(withUrls).then((l) => { if (alive) setImgs(l); });
    return () => { alive = false; };
  }, [tick, notes]);
  const refresh = () => setTick((t) => t + 1);

  const addPending = (files) => setPending((p) => [...p, ...files.filter(isImage).map((file) => ({ key: crypto.randomUUID(), file, name: file.name, url: URL.createObjectURL(file) }))]);
  usePasteImages(addPending);
  const dropPending = (it) => { URL.revokeObjectURL(it.url); setPending((p) => p.filter((x) => x.key !== it.key)); };

  async function save() {
    setBusy(true);
    await run(async () => {
      const note = await api.addClassNote({ studentId, day, body: text.trim() || '(그림)' });
      if (pending.length) await uploadAll(pending.map((p) => p.file), { kind: 'notes', day, noteId: note.id });
      pending.forEach((p) => URL.revokeObjectURL(p.url));
      setPending([]);
      setText('');
    });
    setBusy(false);
    refresh();
  }

  async function addTo(note, files) {
    const list = files.filter(isImage);
    if (!list.length) return;
    setBusy(true);
    await uploadAll(list.map((f) => nameCapture(f)), { kind: 'notes', day: note.day, noteId: note.id });
    setBusy(false);
    refresh();
  }

  return (
    <div className="block stack">
      <h2>학생 특이사항</h2>
      <div className="row wrap note-compose">
        <select value={studentId} onChange={(e) => setStudentId(e.target.value)} aria-label="학생">
          <option value="">학생 고르기</option>
          {students.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.number}번 {s.name}</option>)}
        </select>
        <input className="grow" placeholder="관찰·상담·칭찬 등 (캡처는 Ctrl+V로 같이)" value={text} onChange={(e) => setText(e.target.value)} />
        <PickImages onImages={addPending} disabled={busy} label="🖼" />
        <button className="primary" disabled={busy || !studentId || (!text.trim() && !pending.length)} onClick={save}>{busy ? '저장 중…' : '저장'}</button>
      </div>
      <Thumbs items={pending} onRemove={dropPending} />
      <p className="small muted">고른 날짜({Number(day.slice(5, 7))}/{Number(day.slice(8))})로 저장돼요. 캡처한 그림은 Ctrl+V로 붙이면 이 기록에 같이 저장돼요.</p>

      <div className="row wrap">
        <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="학생별 보기">
          <option value="">전체 학생</option>
          {students.map((s) => <option key={s.id} value={s.id}>{s.number}번 {s.name}{s.active ? '' : ' (전출)'}</option>)}
        </select>
        <span className="small muted">{shown.length}개</span>
      </div>
      {shown.length === 0 ? <p className="small muted">아직 적은 특이사항이 없어요.</p> : (
        <ul className="note-list">
          {shown.map((n) => {
            const mine = imgs.filter((i) => i.note_id === n.id);
            return (
              <li key={n.id} className="note-with-img">
                <div className="row">
                  <span className="note-date">{Number(n.day.slice(5, 7))}/{Number(n.day.slice(8))}</span>
                  <span className="grow"><b>{byId[n.student_id] ? `${byId[n.student_id].number}번 ${byId[n.student_id].name}` : '—'}</b> {n.body}</span>
                  <PickImages onImages={(f) => addTo(n, f)} disabled={busy} label="🖼" />
                  <button className="icon" onClick={() => confirm('이 특이사항을 지울까요? (붙인 그림도 같이 지워져요)') && run(() => api.deleteClassNote(n.id))} aria-label="지우기">×</button>
                </div>
                <Thumbs items={mine} onRemove={(it) => removeImage(it, refresh)} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ── 명렬표 ───────────────────────────────
function Roster({ students, run }) {
  const [paste, setPaste] = useState('');
  const [adding, setAdding] = useState({ number: '', name: '' });
  const parsed = paste.trim() ? parseRoster(paste) : [];

  return (
    <>
      <div className="block stack">
        <h2>명렬표 넣기</h2>
        <ol className="small howto">
          <li>구글 시트(또는 엑셀)에서 <b>번호와 이름 칸</b>을 드래그해 선택하고 복사(Ctrl+C)</li>
          <li>아래 칸에 붙여넣기(Ctrl+V). 학번(10203)이어도 끝 두 자리를 번호로 읽어요.</li>
        </ol>
        <textarea rows={5} placeholder={'번호\t이름\n1\t김하늘\n2\t이바다'} value={paste} onChange={(e) => setPaste(e.target.value)} />
        {parsed.length > 0 && (
          <>
            <p className="small"><b>{parsed.length}명</b>을 읽었어요: {parsed.slice(0, 5).map((s) => `${s.number}번 ${s.name}${s.code ? `(${s.code})` : ''}`).join(', ')}{parsed.length > 5 ? ' …' : ''}</p>
            <div className="row wrap">
              <button className="primary" onClick={() => {
                if (students.length && !confirm(`지금 명렬표(${students.length}명)와 그 학생들의 출결·특이사항을 지우고 새 명렬표로 바꿀까요?`)) return;
                run(async () => { await api.saveRoster(parsed, { replace: true }); setPaste(''); });
              }}>{students.length ? '새 명렬표로 바꾸기' : '명렬표 저장'}</button>
              {students.length > 0 && <button onClick={() => run(async () => { await api.saveRoster(parsed); setPaste(''); })}>지금 명렬표에 추가</button>}
            </div>
          </>
        )}
        {paste.trim() && !parsed.length && <p className="small warn">이름을 찾지 못했어요. 번호와 이름 칸을 같이 복사했는지 확인해 주세요.</p>}
      </div>

      {students.length > 0 && (
        <div className="block stack">
          <h2>우리 반 {students.filter((s) => s.active).length}명</h2>
          <ul className="roster-list">
            {students.map((s) => (
              <li key={s.id} className={s.active ? '' : 'inactive'}>
                <span className="att-num">{s.number}</span>
                <span className="grow">{s.name}{s.student_code ? <span className="small muted"> · {s.student_code}</span> : ''}{s.active ? '' : ' (전출)'}</span>
                <button className="link small" onClick={() => {
                  const name = prompt('이름 고치기', s.name);
                  if (name?.trim()) run(() => api.updateStudent(s.id, { name: name.trim() }));
                }}>고치기</button>
                <button className="link small" onClick={() => run(() => api.updateStudent(s.id, { active: !s.active }))}>{s.active ? '전출' : '되돌리기'}</button>
              </li>
            ))}
          </ul>
          <div className="row">
            <input style={{ width: '4.5em' }} inputMode="numeric" placeholder="번호" value={adding.number} onChange={(e) => setAdding({ ...adding, number: e.target.value.replace(/\D/g, '') })} />
            <input className="grow" placeholder="전입생 이름" value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} />
            <button disabled={!adding.number || !adding.name.trim()} onClick={() => run(async () => { await api.saveRoster([{ number: Number(adding.number), name: adding.name }]); setAdding({ number: '', name: '' }); })}>추가</button>
          </div>
          <button className="link small danger-text" onClick={() => {
            if (!confirm('학급 기록(명렬표·출결·특이사항·전달사항)을 모두 지울까요? 되돌릴 수 없어요. 학년이 바뀔 때 쓰세요.')) return;
            run(() => api.clearClassData());
          }}>학년말 정리: 학급 기록 모두 지우기</button>
        </div>
      )}
    </>
  );
}
