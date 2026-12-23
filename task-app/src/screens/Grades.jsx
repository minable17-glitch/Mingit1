// 📊 학급 성적: 회차마다 엑셀(.xlsx·.csv)이나 시트 붙여넣기로 넣고,
// 반 전체(과목별 반 평균 변화·약한 과목·성적표)와 학생별(평균 변화·과목별 반 평균 비교·부족한 과목)로 봄.
// 학급 기록처럼 본인만 볼 수 있고 AI 커넥터로는 나가지 않음.
import { useEffect, useMemo, useState } from 'react';
import * as api from '../lib/api.js';
import { todayKST } from '../lib/date.js';
import { classTrend, cleanExam, compareRounds, examStats, improvements, matchRoster, parseGradeTable, parsePasted, sortExams, studentHistory, weakSubjects } from '../lib/grades.js';
import GradeCompare from './GradeCompare.jsx';
import GradeGrowth from './GradeGrowth.jsx';

const VIEW_KEY = 'task-keeper.grades-view';
const change = (t) => (t == null ? '' : t === 0 ? ' · 지난번과 같음' : ` · 지난번보다 ${t > 0 ? '▲' : '▼'}${Math.abs(t)}`);

export default function Grades({ students = [] }) {
  const [exams, setExams] = useState(null); // null 불러오는 중, false 표 준비 전
  const [tick, setTick] = useState(0);
  const [adding, setAdding] = useState(false);
  const [view, setViewState] = useState(() => { try { return localStorage.getItem(VIEW_KEY) || 'class'; } catch { return 'class'; } });
  const setView = (v) => { setViewState(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* 괜찮음 */ } };
  const [examId, setExamId] = useState('');
  const [who, setWho] = useState('');
  const [q, setQ] = useState('');
  const [showRank, setShowRankState] = useState(() => { try { return localStorage.getItem('task-keeper.grades-rank') !== '0'; } catch { return true; } });
  const setShowRank = (v) => { setShowRankState(v); try { localStorage.setItem('task-keeper.grades-rank', v ? '1' : '0'); } catch { /* 괜찮음 */ } };

  useEffect(() => {
    let alive = true;
    api.loadExams().then((d) => { if (alive) setExams(d === null ? false : d); });
    return () => { alive = false; };
  }, [tick]);
  const reload = () => setTick((t) => t + 1);

  if (exams === null) return <p className="muted">불러오는 중…</p>;
  if (exams === false) return <p className="notice">성적 기능을 준비하는 중이에요. 잠시 뒤 다시 열어 주세요.</p>;

  const list = sortExams(exams).map(cleanExam); // 합계·평균 줄은 빼고 계산 (저장된 원본은 그대로)
  const exam = list.find((e) => e.id === examId) ?? list.at(-1);
  const people = peopleOf(list, students);
  const found = q.trim() ? people.filter((p) => p.name.includes(q.trim().replace(/\s+/g, ''))) : [];
  // 이름을 치면 그 학생 성적으로 바로
  const search = (text) => {
    setQ(text);
    const t = text.trim().replace(/\s+/g, '');
    const hit = t && people.find((p) => p.name === t) ? people.find((p) => p.name === t) : t ? people.find((p) => p.name.includes(t)) : null;
    if (hit) { setWho(hit.key); setView('student'); }
  };

  return (
    <div className="grades">
      <div className="block grades-head">
        <div className="row wrap">
          <h2 className="grow">학급 성적 <span className="small muted">{list.length ? `${list.length}회차` : ''}</span></h2>
          {list.length > 0 && (
            <span className="seg" role="tablist">
              <button role="tab" aria-selected={view === 'class'} className={view === 'class' ? 'on' : ''} onClick={() => setView('class')}>반 전체</button>
              <button role="tab" aria-selected={view === 'student'} className={view === 'student' ? 'on' : ''} onClick={() => setView('student')}>학생별</button>
            </span>
          )}
          <button className="primary" onClick={() => setAdding((a) => !a)}>{adding ? '닫기' : '＋ 성적 넣기'}</button>
        </div>
        {list.length > 0 && (
          <div className="row wrap grades-tools">
            <input type="search" className="grades-search" placeholder="🔍 학생 이름으로 찾기" value={q} onChange={(e) => search(e.target.value)} aria-label="학생 이름 찾기" />
            {q.trim() && (found.length
              ? found.length > 1 && found.slice(0, 8).map((p) => <button key={p.key} type="button" className={p.key === who ? 'chip on' : 'chip'} onClick={() => { setWho(p.key); setView('student'); }}>{p.number ? `${p.number}번 ` : ''}{p.name}</button>)
              : <span className="small muted">‘{q.trim()}’ 학생을 찾지 못했어요.</span>)}
            <span className="grow" />
            <label className="toggle"><input type="checkbox" checked={showRank} onChange={(e) => setShowRank(e.target.checked)} /> 석차 보기</label>
          </div>
        )}
        {adding && <Importer students={students} count={list.length} onSaved={(e) => { setAdding(false); setExamId(e.id); reload(); }} />}
        {!list.length && !adding && <p className="small muted">‘＋ 성적 넣기’로 시험 회차마다 엑셀 파일을 넣으면, 반 평균 변화와 학생별 부족한 과목을 볼 수 있어요.</p>}
      </div>

      {list.length > 0 && view === 'class' && (
        <ClassView exams={list} exam={exam} setExamId={setExamId} onStudent={(k) => { setWho(k); setView('student'); }} reload={reload} showRank={showRank} />
      )}
      {list.length > 0 && view === 'student' && <StudentView exams={list} people={people} who={who} setWho={setWho} showRank={showRank} />}
      <p className="small muted privacy-line">🔒 성적은 선생님 본인만 볼 수 있어요. 학교 개인정보 지침에 맞게 쓰고, 학년이 끝나면 명렬표의 ‘학급 기록 모두 지우기’로 함께 지울 수 있어요.</p>
    </div>
  );
}

// ── 성적 넣기: 엑셀(.xlsx)·CSV 파일 또는 시트에서 복사해 붙여넣기 ──
function Importer({ students, count, onSaved }) {
  const [name, setName] = useState(`${count + 1}회차`);
  const [day, setDay] = useState(todayKST());
  const [paste, setPaste] = useState('');
  const [parsed, setParsed] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const takeTable = (table) => {
    const p = parseGradeTable(table);
    if (p.error) { setParsed(null); setMsg(p.error); return; }
    setMsg('');
    const c = cleanExam({ subjects: p.subjects, rows: matchRoster(p.rows, students) });
    setParsed({ subjects: p.subjects, rows: c.rows, excluded: c.excluded, badScores: c.badScores });
  };

  async function readFile(file) {
    if (!file) return;
    setMsg('읽는 중…');
    try {
      if (/\.xls$/i.test(file.name)) throw new Error('예전 .xls 파일이에요. 엑셀에서 ‘다른 이름으로 저장 → Excel 통합 문서(.xlsx)’로 저장한 뒤 넣어 주세요.');
      if (/\.(csv|txt|tsv)$/i.test(file.name)) { takeTable(parsePasted(await file.text())); return; }
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());
      const sheets = wb.worksheets.map(sheetTable).filter((t) => t.length);
      const good = sheets.find((t) => !parseGradeTable(t).error) ?? sheets[0];
      if (!good) throw new Error('빈 파일이에요.');
      takeTable(good);
    } catch (e) { setParsed(null); setMsg(e.message); }
  }

  async function save() {
    if (!parsed || !name.trim()) return;
    setBusy(true);
    try { onSaved(await api.saveExam({ name, day, subjects: parsed.subjects, rows: parsed.rows })); } catch (e) { setMsg(`저장하지 못했어요: ${e.message}`); } finally { setBusy(false); }
  }

  const unmatched = parsed?.rows.filter((r) => !r.student_id) ?? [];
  return (
    <div className="grades-import stack">
      <div className="row wrap">
        <label className="grow">회차 이름<input value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 1학기 중간고사" /></label>
        <label>시험 날짜<input type="date" value={day} onChange={(e) => setDay(e.target.value)} /></label>
      </div>
      <div className="row wrap">
        <label className="button-like primary">📂 엑셀 파일 고르기<input type="file" accept=".xlsx,.csv,.tsv,.txt,.xls" hidden onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ''; }} /></label>
        <button type="button" onClick={() => downloadTemplate(students)}>⬇ 빈 양식 내려받기 (명렬표 이름 채워짐)</button>
      </div>
      <details>
        <summary className="small">또는 구글 시트·엑셀에서 표를 복사해 붙여넣기</summary>
        <textarea rows={5} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'번호\t이름\t국어\t수학\t영어\n1\t김하늘\t85\t72\t90'} />
        <button type="button" disabled={!paste.trim()} onClick={() => takeTable(parsePasted(paste))}>붙여넣은 표 읽기</button>
      </details>
      <p className="small muted">첫 줄은 <b>번호 · 이름 · 과목 이름들</b>(합계·평균·석차 칸은 있어도 알아서 빼요). 나이스 성적 파일도 이 모양으로 정리해 넣으면 돼요.</p>
      {msg && <p className="small notice">{msg}</p>}
      {parsed && (
        <div className="stack">
          <p className="small"><b>{parsed.rows.length}명</b> · 과목 {parsed.subjects.length}개: {parsed.subjects.join(', ')}</p>
          {parsed.excluded.length > 0 && <p className="small muted">학생이 아닌 줄 {parsed.excluded.length}개는 뺐어요: {parsed.excluded.join(', ')}</p>}
          {parsed.badScores.length > 0 && <p className="small notice">100점을 넘는 점수는 뺐어요. 엑셀을 확인해 주세요: {parsed.badScores.join(', ')}</p>}
          {unmatched.length > 0 && <p className="small notice">명렬표에 없는 이름 {unmatched.length}명: {unmatched.map((r) => r.name).join(', ')} — 그대로 저장되지만, 명렬표 이름과 같아야 학생별로 이어서 볼 수 있어요.</p>}
          <div className="grade-table-wrap">
            <table className="grade-table">
              <thead><tr><th>번호</th><th className="name">이름</th>{parsed.subjects.map((s) => <th key={s}>{s}</th>)}</tr></thead>
              <tbody>
                {parsed.rows.slice(0, 5).map((r, i) => (
                  <tr key={i}><td>{r.number ?? ''}</td><td className="name">{r.name}</td>{parsed.subjects.map((s) => <td key={s}>{r.scores[s] ?? ''}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
          {parsed.rows.length > 5 && <p className="small muted">…외 {parsed.rows.length - 5}명</p>}
          <button className="primary" disabled={busy || !name.trim()} onClick={save}>{busy ? '저장 중…' : `‘${name}’ 성적 저장`}</button>
        </div>
      )}
    </div>
  );
}

// exceljs 시트 → 글자 표 (수식은 결과값, 서식 글자는 글자만)
function sheetTable(ws) {
  const out = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const vals = [];
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      let v = cell.value;
      if (v && typeof v === 'object') v = v.result ?? v.text ?? (Array.isArray(v.richText) ? v.richText.map((t) => t.text).join('') : v instanceof Date ? v.toISOString().slice(0, 10) : '');
      vals[col - 1] = v ?? '';
    });
    out.push(Array.from(vals, (v) => v ?? ''));
  });
  return out;
}

async function downloadTemplate(students) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('성적');
  ws.addRow(['번호', '이름', '국어', '수학', '영어', '사회', '과학']);
  ws.getRow(1).font = { bold: true };
  students.filter((s) => s.active !== false).sort((a, b) => a.number - b.number).forEach((s) => ws.addRow([s.number, s.name]));
  ws.columns = [8, 12, 8, 8, 8, 8, 8].map((width) => ({ width }));
  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = '성적_입력양식.xlsx';
  a.click();
  URL.revokeObjectURL(a.href);
}

// ── 반 전체 ──
function ClassView({ exams, exam, setExamId, onStudent, reload, showRank }) {
  const [renaming, setRenaming] = useState(null); // { name, day }
  const trend = useMemo(() => classTrend(exams), [exams]);
  const st = examStats(exam);
  const sorted = [...st.students].sort((a, b) => (Number(a.row.number) || 999) - (Number(b.row.number) || 999));
  async function remove() {
    if (!confirm(`‘${exam.name}’ 성적을 지울까요? 되돌릴 수 없어요.`)) return;
    try { await api.deleteExam(exam.id); setExamId(''); reload(); } catch (e) { alert(`지우지 못했어요: ${e.message}`); }
  }
  async function rename(e) {
    e.preventDefault();
    if (!renaming?.name.trim()) return;
    try { await api.saveExam({ ...exam, rows: exam.rawRows, name: renaming.name, day: renaming.day || exam.day }); setRenaming(null); reload(); } catch (err) { alert(`바꾸지 못했어요: ${err.message}`); }
  }
  return (
    <>
      <div className="block grades-wide">
        <h2>반에서 약한 과목 <span className="small muted">{exam && trend.exams.at(-1)?.name}</span></h2>
        <div className="weak-list">
          {trend.weakest.slice(0, 3).map((w, i) => (
            <div key={w.subject} className={`weak-card${i === 0 ? ' worst' : ''}`}>
              <b>{w.subject}</b>
              <span className="weak-num">{w.avg}점</span>
              <span className="small muted">반 평균{change(w.trend)}</span>
            </div>
          ))}
        </div>
      </div>

      {exams.length >= 2 && <GradeGrowth exams={trend.exams} showRank={showRank} onStudent={onStudent} />}
      <GradeCompare key="class" title="반 평균 비교" name="반 평균" rounds={trend.exams.map((e) => ({ id: e.id, name: e.name, subjects: e.subjects, scores: examStats(e).subjectAvg }))} />

      <div className="block grades-wide">
        <div className="row wrap">
          <select value={exam.id} onChange={(e) => setExamId(e.target.value)} aria-label="회차">
            {exams.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.day})</option>)}
          </select>
          <span className="small muted grow">반 평균 {st.classAvg ?? '-'}점 · {st.students.length}명</span>
          <button className="link small" onClick={() => setRenaming(renaming ? null : { name: exam.name, day: exam.day })}>✎ 회차 이름 바꾸기</button>
          <button className="link small muted" onClick={remove}>이 회차 지우기</button>
        </div>
        {renaming && (
          <form className="row wrap exam-rename" onSubmit={rename}>
            <input className="grow" autoFocus value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} aria-label="회차 이름" placeholder="회차 이름" />
            <input type="date" value={renaming.day} onChange={(e) => setRenaming({ ...renaming, day: e.target.value })} aria-label="시험 날짜" />
            <button type="button" onClick={() => setRenaming(null)}>취소</button>
            <button className="primary" disabled={!renaming.name.trim()}>저장</button>
          </form>
        )}
        <div className="grade-table-wrap">
          <table className="grade-table">
            <thead>
              <tr><th>번호</th><th className="name">이름</th>{exam.subjects.map((s) => <th key={s}>{s}</th>)}<th>평균</th>{showRank && <th>석차</th>}</tr>
            </thead>
            <tbody>
              {sorted.map((s) => (
                <tr key={s.key} onClick={() => onStudent(s.key)} className="click">
                  <td>{s.row.number ?? ''}</td>
                  <th className="name">{s.row.name}</th>
                  {exam.subjects.map((sub) => {
                    const v = s.row.scores?.[sub];
                    const a = st.subjectAvg[sub];
                    const cls = v == null || a == null ? '' : v <= a - 10 ? 'low' : v >= a + 10 ? 'high' : '';
                    return <td key={sub} className={cls}>{v ?? ''}</td>;
                  })}
                  <td className="sum">{s.avg ?? ''}</td>
                  {showRank && <td>{s.rank ?? ''}</td>}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td /><th className="name">반 평균</th>{exam.subjects.map((s) => <td key={s}>{st.subjectAvg[s] ?? ''}</td>)}<td className="sum">{st.classAvg ?? ''}</td>{showRank && <td />}</tr>
            </tfoot>
          </table>
        </div>
        {exam.excluded.length > 0 && <p className="small muted">학생이 아닌 줄은 빼고 계산했어요: {exam.excluded.join(', ')}</p>}
        <p className="small muted">빨간 칸 = 그 과목 반 평균보다 10점 이상 낮음, 굵은 칸 = 10점 이상 높음. 이름을 누르면 학생별로 봐요.</p>
      </div>
    </>
  );
}

// 회차들에 나온 학생 목록(명렬표 이름 우선), 번호순
function peopleOf(exams, students) {
  const m = new Map();
  for (const e of exams) for (const r of e.rows ?? []) {
    const key = r.student_id || `${r.number}|${r.name}`;
    if (!m.has(key)) m.set(key, { key, number: r.number, name: students.find((s) => s.id === r.student_id)?.name ?? r.name });
  }
  return [...m.values()].sort((a, b) => (Number(a.number) || 999) - (Number(b.number) || 999));
}

// ── 학생별 ──
function StudentView({ exams, people, who, setWho, showRank }) {
  const key = people.some((p) => p.key === who) ? who : people[0]?.key;
  const me = people.find((p) => p.key === key);
  const hist = key ? studentHistory(exams, key) : [];
  const weak = key ? weakSubjects(exams, key) : [];
  const last = hist.at(-1);
  const lacking = weak.filter((w) => w.gap < 0).slice(0, 3);
  const rounds = hist.map((h) => ({ id: h.exam.id, name: h.exam.name, subjects: h.exam.subjects, scores: h.row.scores, ref: h.stats.subjectAvg }));
  const step = rounds.length >= 2 ? compareRounds(rounds.at(-2), rounds.at(-1)) : null;

  return (
    <>
      <div className="block">
        <div className="row wrap">
          <select value={key ?? ''} onChange={(e) => setWho(e.target.value)} aria-label="학생">
            {people.map((p) => <option key={p.key} value={p.key}>{p.number ? `${p.number}번 ` : ''}{p.name}</option>)}
          </select>
          {last && (
            <span className="small grow">
              최근 <b>{last.exam.name}</b> 평균 <b>{last.me.avg}</b>점{showRank && ` · 석차 ${last.me.rank}/${last.stats.students.length}`}
{step?.diff != null && <> · 지난번보다 <b className={step.diff >= 0 ? 'up' : 'down'}>{step.diff === 0 ? '같음' : `${step.diff > 0 ? '▲' : '▼'}${Math.abs(step.diff)}`}</b>{step.onlyOne.length > 0 && ' (같은 과목끼리)'}</>}
            </span>
          )}
        </div>
      </div>

      {last && <GradeCompare key={key} title="성적 비교" name={me?.name ?? ''} rounds={rounds} showRank={showRank} place={(x, y) => {
        const { list } = improvements(exams.find((e) => e.id === x), exams.find((e) => e.id === y));
        const mine = list.find((g) => g.key === key);
        return mine ? { ...mine, n: list.length } : null;
      }} />}

      <div className="block">
        <h3 className="grades-sub">부족한 과목</h3>
        {lacking.length === 0 ? <p className="small muted">{me?.name} 학생은 모든 과목이 반 평균 이상이에요. 👍</p> : (
          <div className="weak-list">
            {lacking.map((w, i) => (
              <div key={w.subject} className={`weak-card${i === 0 ? ' worst' : ''}`}>
                <b>{w.subject}</b>
                <span className="weak-num">반 평균보다 {Math.abs(w.gap)}점 ↓</span>
                <span className="small muted">최근 {w.last}점 (반 {w.lastAvg}){change(w.trend)}</span>
              </div>
            ))}
          </div>
        )}
        <p className="small muted">회차마다 (내 점수 − 반 평균)을 내고, 최근 회차일수록 크게 쳐서 많이 모자란 과목부터 보여요.</p>
      </div>
    </>
  );
}
