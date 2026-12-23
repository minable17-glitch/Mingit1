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
