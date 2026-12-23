import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classTrend, examStats, matchRoster, parseGradeTable, parsePasted, studentHistory, weakSubjects } from './grades.js';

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
