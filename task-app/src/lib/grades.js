// 📊 학급 성적 (순수 함수, 테스트 가능): 엑셀·시트 표 읽기 · 명렬표와 맞추기 · 평균·석차 · 변화 · 부족한 과목
// 회차(exam) = { id, name, day, subjects: ['국어', …], rows: [{ student_id, number, name, scores: { 국어: 87, … } }] }

const SKIP = /^(번호|번|이름|성명|학생|합계|총점|총합|평균|석차|등수|순위|비고|학년|반|학번|성별|과목수|표준편차)$/;
const norm = (v) => String(v ?? '').replace(/\s+/g, '').trim();

export function toNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v ?? '').replace(/,/g, '').replace(/점$/, '').trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// 붙여넣은 글(탭·쉼표 구분)을 표로
export function parsePasted(text) {
  const lines = String(text ?? '').replace(/\r/g, '').split('\n').filter((l) => l.trim());
  const sep = lines.some((l) => l.includes('\t')) ? '\t' : ',';
  return lines.map((l) => l.split(sep).map((c) => c.trim()));
}

// 표(행 배열) → 과목·학생 점수. 머리글 줄은 '이름'(또는 성명) 칸이 있는 첫 줄(10줄 안).
export function parseGradeTable(table) {
  const rows = (table ?? []).map((r) => (r ?? []).map((c) => (c == null ? '' : c)));
  const h = rows.slice(0, 10).findIndex((r) => r.some((c) => /^(이름|성명)$/.test(norm(c))));
  if (h < 0) return { error: "머리글 줄에 '이름' 칸을 찾지 못했어요. 첫 줄을 번호 · 이름 · 과목… 으로 맞춰 주세요." };
  const head = rows[h].map(norm);
  const nameCol = head.findIndex((c) => /^(이름|성명)$/.test(c));
  const numCol = head.findIndex((c) => /^(번호|번)$/.test(c));
  const body = rows.slice(h + 1).filter((r) => norm(r[nameCol]));
  const subjects = [];
  head.forEach((c, i) => {
    if (!c || i === nameCol || i === numCol || SKIP.test(c)) return;
    const vals = body.map((r) => toNumber(r[i])).filter((v) => v !== null);
    if (vals.length && vals.length >= body.length / 2) subjects.push({ name: c, col: i });
  });
  if (!subjects.length) return { error: '점수 칸(과목)을 찾지 못했어요. 과목 이름 아래에 숫자 점수가 있어야 해요.' };
  const names = [...new Set(subjects.map((s) => s.name))];
  return {
    subjects: names,
    rows: body.map((r) => ({
      number: numCol >= 0 ? toNumber(r[numCol]) : null,
      name: norm(r[nameCol]),
      scores: Object.fromEntries(subjects.map((s) => [s.name, toNumber(r[s.col])]).filter(([, v]) => v !== null)),
    })),
  };
}

// 명렬표와 맞추기: 번호+이름 → 이름 → 번호 순서로
export function matchRoster(rows, students) {
  const list = students ?? [];
  return rows.map((r) => {
    const s = list.find((x) => x.name === r.name && (r.number == null || Number(x.number) === Number(r.number)))
      ?? list.find((x) => x.name === r.name)
      ?? (r.number != null && !r.name ? list.find((x) => Number(x.number) === Number(r.number)) : null);
    return { ...r, student_id: s?.id ?? null, number: r.number ?? s?.number ?? null };
  });
}

// 합계·평균 같은 집계 줄(학생이 아님) 이름: '합계', '학급평균', '2학년 합계', '응시자수' …
const SUMMARY = /^(\d*(학년|반)?|학급|전체|전교|과목|남|여|남자|여자)*(합계|총합계|총계|총점|총합|합|계|평균|평균점수|표준편차|편차|최고|최저|최고점|최저점|응시|응시자|응시자수|응시생수|인원|인원수|재적|재적수|석차|등급|만점|중앙값|분산)$/;

// 학생이 아닌 줄과 잘못된 점수를 빼고 계산용 회차로 (원본은 rawRows 에 그대로).
// 명렬표와 맞은 줄은 늘 학생. 안 맞은 줄은 집계 이름이거나, 다른 줄엔 번호가 있는데 혼자 없거나, 100점을 넘으면 집계 줄로 봄.
export function cleanExam(exam) {
  const all = exam?.rows ?? [];
  const vals = all.flatMap((r) => Object.values(r.scores ?? {})).filter((v) => v != null).sort((a, b) => a - b);
  const capped = !vals.length || vals[Math.floor(vals.length / 2)] <= 100; // 100점 만점 시험인지
  const numbered = all.filter((r) => r.number != null).length > all.length / 2;
  const isStudent = (r) => Boolean(r.student_id) || !(
    SUMMARY.test(norm(r.name).replace(/[()[\]:.]/g, ''))
    || (numbered && r.number == null)
    || (capped && Object.values(r.scores ?? {}).some((v) => v > 100)));
  const rows = [];
  const excluded = [];
  const badScores = [];
  for (const r of all) {
    if (!isStudent(r)) { excluded.push(r.name); continue; }
    const entries = Object.entries(r.scores ?? {});
    const bad = capped ? entries.filter(([, v]) => v > 100 || v < 0) : [];
    if (bad.length) badScores.push(...bad.map(([k, v]) => `${r.name} ${k} ${v}`));
    rows.push(bad.length ? { ...r, scores: Object.fromEntries(entries.filter((e) => !bad.includes(e))) } : r);
  }
  return { ...exam, rows, rawRows: exam?.rawRows ?? all, excluded, badScores };
}

const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
export const round1 = (n) => (n == null ? null : Math.round(n * 10) / 10);
const keyOf = (r) => r.student_id || `${r.number}|${r.name}`;

// 한 회차: 과목별 반 평균, 학생별 평균·석차
export function examStats(exam) {
  const subjects = exam?.subjects ?? [];
  const rows = exam?.rows ?? [];
  const subjectAvg = Object.fromEntries(subjects.map((s) => [s, round1(avg(rows.map((r) => r.scores?.[s]).filter((v) => v != null)))]));
  const students = rows.map((r) => {
    const vals = subjects.map((s) => r.scores?.[s]).filter((v) => v != null);
    return { key: keyOf(r), row: r, total: vals.reduce((x, y) => x + y, 0), avg: round1(avg(vals)) };
  });
  const sorted = [...students].sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1));
  for (const s of students) s.rank = s.avg == null ? null : sorted.findIndex((x) => x.avg === s.avg) + 1;
  const classAvg = round1(avg(students.map((s) => s.avg).filter((v) => v != null)));
  return { subjectAvg, students, classAvg };
}

export const sortExams = (exams) => [...(exams ?? [])].sort((a, b) => String(a.day).localeCompare(String(b.day)) || String(a.name).localeCompare(String(b.name), 'ko'));

// 학생 한 명의 회차별 기록
export function studentHistory(exams, key) {
  return sortExams(exams).map((e) => {
    const st = examStats(e);
    const me = st.students.find((s) => s.key === key);
    return { exam: e, stats: st, me, row: me?.row ?? null };
  }).filter((x) => x.row);
}

// 부족한 과목: 최근 회차일수록 크게 쳐서 (내 점수 - 반 평균)을 평균. 음수가 클수록 부족.
// trend: 바로 앞 회차보다 오르내린 점수
export function weakSubjects(exams, key) {
  const hist = studentHistory(exams, key);
  const out = {};
  hist.forEach((h, i) => {
    const w = i + 1;
    for (const s of h.exam.subjects ?? []) {
      const mine = h.row.scores?.[s];
      const a = h.stats.subjectAvg[s];
      if (mine == null || a == null) continue;
      const o = (out[s] ??= { subject: s, sum: 0, w: 0, last: null, prev: null, lastAvg: null });
      o.sum += (mine - a) * w;
      o.w += w;
      o.prev = o.last;
      o.last = mine;
      o.lastAvg = a;
    }
  });
  return Object.values(out)
    .map((o) => ({ subject: o.subject, gap: round1(o.sum / o.w), last: o.last, lastAvg: o.lastAvg, trend: o.prev == null ? null : round1(o.last - o.prev) }))
    .sort((a, b) => a.gap - b.gap);
}

// 반 전체: 과목별 반 평균 변화, 가장 약한 과목(최근 회차 평균이 낮은 순)
export function classTrend(exams) {
  const list = sortExams(exams);
  const subjects = [...new Set(list.flatMap((e) => e.subjects ?? []))];
  const per = list.map((e) => ({ exam: e, stats: examStats(e) }));
  const series = subjects.map((s) => ({ subject: s, values: per.map((p) => p.stats.subjectAvg[s] ?? null) }));
  const last = per.at(-1);
  const prev = per.at(-2);
  const weakest = last ? Object.entries(last.stats.subjectAvg).filter(([, v]) => v != null)
    .map(([s, v]) => ({ subject: s, avg: v, trend: prev?.stats.subjectAvg[s] != null ? round1(v - prev.stats.subjectAvg[s]) : null }))
    .sort((a, b) => a.avg - b.avg) : [];
  return { exams: list, series, overall: per.map((p) => p.stats.classAvg), weakest };
}

// 두 회차 비교: 과목마다 앞·뒤 점수와 차이. 평균은 두 회차에 다 있는 과목으로만(과목 수가 달라도 공평하게)
export function compareRounds(a, b) {
  const subjects = [...new Set([...(b?.subjects ?? []), ...(a?.subjects ?? [])])];
  const rows = subjects.map((s) => {
    const x = a?.scores?.[s] ?? null;
    const y = b?.scores?.[s] ?? null;
    return { subject: s, a: x, b: y, diff: x == null || y == null ? null : round1(y - x), refA: a?.ref?.[s] ?? null, refB: b?.ref?.[s] ?? null };
  }).filter((r) => r.a != null || r.b != null);
  const both = rows.filter((r) => r.diff != null);
  const avgA = round1(avg(both.map((r) => r.a)));
  const avgB = round1(avg(both.map((r) => r.b)));
  return {
    rows, common: both.length, onlyOne: rows.filter((r) => r.diff == null).map((r) => r.subject),
    avgA, avgB, diff: both.length ? round1(avgB - avgA) : null,
    up: both.filter((r) => r.diff > 0).length, down: both.filter((r) => r.diff < 0).length,
  };
}

// 모든 회차에 다 있는 과목만으로 낸 평균 흐름 (key: 'scores' 또는 'ref')
export function commonAverages(rounds, key = 'scores') {
  const subjects = (rounds[0]?.subjects ?? []).filter((s) => rounds.every((r) => r.scores?.[s] != null));
  return { subjects, values: rounds.map((r) => round1(avg(subjects.map((s) => r[key]?.[s]).filter((v) => v != null)))) };
}

// 향상 순위: 두 회차를 다 본 학생마다 성적(둘 다 있는 과목 평균의 차이)과 등수(석차가 오른 칸 수) 변화.
// scorePlace·rankPlace = 많이 오른 순서(같으면 같은 순위)
export function improvements(examA, examB) {
  if (!examA || !examB) return { list: [], missed: 0 };
  const A = new Map(examStats(examA).students.map((s) => [s.key, s]));
  const B = examStats(examB).students;
  const list = [];
  for (const b of B) {
    const a = A.get(b.key);
    if (!a || a.avg == null || b.avg == null) continue;
    const c = compareRounds({ subjects: examA.subjects, scores: a.row.scores }, { subjects: examB.subjects, scores: b.row.scores });
    if (c.diff == null) continue;
    list.push({ key: b.key, number: b.row.number, name: b.row.name, from: c.avgA, to: c.avgB, score: c.diff, rankFrom: a.rank, rankTo: b.rank, rank: a.rank - b.rank });
  }
  for (const x of list) {
    x.scorePlace = 1 + list.filter((y) => y.score > x.score).length;
    x.rankPlace = 1 + list.filter((y) => y.rank > x.rank).length;
  }
  const keys = new Set([...A.keys(), ...B.map((s) => s.key)]);
  return { list, missed: keys.size - list.length };
}
