import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classTrend, cleanExam, commonAverages, compareRounds, improvements, examStats, matchRoster, parseGradeTable, parsePasted, studentHistory, weakSubjects } from './grades.js';

test('엑셀·시트 표 읽기: 머리글 찾기, 합계·석차 칸은 빼기', () => {
  const t = [['2학년 1반 성적'], ['번호', '이름', '국어', '수학', '영어', '합계', '석차'], [1, '가', 80, '70', 90, 240, 2], [2, '나', 90, 60, '', 150, 3], ['', '', '', '', '']];
  const p = parseGradeTable(t);
  assert.deepEqual(p.subjects, ['국어', '수학', '영어']);
  assert.equal(p.rows.length, 2);
  assert.deepEqual(p.rows[1].scores, { 국어: 90, 수학: 60 });
  assert.ok(parseGradeTable([['a', 'b']]).error);
  assert.deepEqual(parsePasted('번호\t이름\t국어\n1\t가\t80'), [['번호', '이름', '국어'], ['1', '가', '80']]);
});

test('명렬표와 맞추기', () => {
  const rows = matchRoster([{ number: 1, name: '가', scores: {} }, { number: 9, name: '없음', scores: {} }], [{ id: 's1', number: 1, name: '가' }]);
  assert.equal(rows[0].student_id, 's1');
  assert.equal(rows[1].student_id, null);
});

const e1 = { id: 'e1', name: '중간', day: '2026-05-01', subjects: ['국어', '수학'], rows: [{ student_id: 'a', scores: { 국어: 90, 수학: 50 } }, { student_id: 'b', scores: { 국어: 70, 수학: 90 } }] };
const e2 = { id: 'e2', name: '기말', day: '2026-07-01', subjects: ['국어', '수학'], rows: [{ student_id: 'a', scores: { 국어: 80, 수학: 60 } }, { student_id: 'b', scores: { 국어: 80, 수학: 80 } }] };

test('평균·석차', () => {
  const s = examStats(e1);
  assert.deepEqual(s.subjectAvg, { 국어: 80, 수학: 70 });
  assert.equal(s.students.find((x) => x.key === 'b').rank, 1);
  assert.equal(s.classAvg, 75);
});

test('학생 변화 · 부족한 과목 · 반 전체', () => {
  assert.equal(studentHistory([e2, e1], 'a')[0].exam.id, 'e1');
  const w = weakSubjects([e1, e2], 'a');
  assert.equal(w[0].subject, '수학');
  assert.ok(w[0].gap < 0);
  assert.equal(w[0].trend, 10);
  const c = classTrend([e1, e2]);
  assert.deepEqual(c.series.find((x) => x.subject === '수학').values, [70, 70]);
  assert.equal(c.weakest[0].subject, '수학');
});

test('합계·평균 줄은 학생에서 빼고, 이미 저장된 회차도 바로잡힘', () => {
  const rows = [
    { student_id: 'a', number: 1, name: '가', scores: { 국어: 60 } },
    { student_id: null, number: 2, name: '전학생', scores: { 국어: 80 } },
    { student_id: null, number: null, name: '합계', scores: { 국어: 140 } },
    { student_id: null, number: null, name: '2학년 평균', scores: { 국어: 65 } },
    { student_id: null, number: 3, name: '알수없는줄', scores: { 국어: 21000 } },
  ];
  const c = cleanExam({ subjects: ['국어'], rows });
  assert.deepEqual(c.rows.map((r) => r.name), ['가', '전학생']);
  assert.equal(c.excluded.length, 3);
  assert.equal(c.rawRows.length, 5);
  assert.equal(examStats(c).subjectAvg['국어'], 70);
  const bad = cleanExam({ subjects: ['국어', '수학'], rows: [{ student_id: 'a', number: 1, name: '가', scores: { 국어: 60, 수학: 700 } }, { student_id: 'b', number: 2, name: '나', scores: { 국어: 60, 수학: 70 } }] });
  assert.equal(examStats(bad).subjectAvg['수학'], 70);
  assert.equal(bad.badScores.length, 1);
  assert.equal(cleanExam({ subjects: ['국어'], rows: [{ number: 1, name: '김인원', scores: { 국어: 1 } }, { number: 2, name: '한평균이', scores: { 국어: 2 } }] }).rows.length, 2);
});

test('두 회차 비교: 평균은 둘 다 있는 과목으로만', () => {
  const a = { subjects: ['국어', '수학'], scores: { 국어: 50, 수학: 30 } };
  const b = { subjects: ['국어', '수학', '사회'], scores: { 국어: 60, 수학: 26, 사회: 90 } };
  const c = compareRounds(a, b);
  assert.deepEqual([c.avgA, c.avgB, c.diff, c.up, c.down], [40, 43, 3, 1, 1]);
  assert.deepEqual(c.onlyOne, ['사회']);
  assert.deepEqual(commonAverages([a, b]).values, [40, 43]);
});

test('향상 순위: 성적·등수, 같은 값은 같은 순위, 한 회차만 본 학생은 빠짐', () => {
  const ex = (id, o) => ({ id, subjects: ['국어'], rows: Object.entries(o).map(([k, v]) => ({ student_id: k, name: k, scores: { 국어: v } })) });
  const { list, missed } = improvements(ex('1', { a: 50, b: 90, c: 70, d: 60 }), ex('2', { a: 95, b: 90, c: 70, e: 10 }));
  const g = Object.fromEntries(list.map((x) => [x.key, x]));
  assert.equal(missed, 2);
  assert.deepEqual([g.a.score, g.a.rank, g.a.scorePlace, g.a.rankPlace], [45, 3, 1, 1]);
  assert.deepEqual([g.b.score, g.b.rank, g.b.scorePlace], [0, -1, 2]);
  assert.equal(g.c.scorePlace, 2);
});
