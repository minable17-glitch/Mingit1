// 📈 향상 순위(반 전체): 두 회차 사이에 성적·등수가 누가 제일 많이 올랐는지
import { useState } from 'react';
import { improvements } from '../lib/grades.js';
import { Diff } from './GradeCompare.jsx';

const SHOWN = 10;
const names = (l) => (l.length > 3 ? `${l.slice(0, 3).map((x) => x.name).join(', ')} 외 ${l.length - 3}명` : l.map((x) => x.name).join(', '));

export default function GradeGrowth({ exams, showRank, onStudent }) {
  const [aId, setA] = useState('');
  const [bId, setB] = useState('');
  const [sort, setSort] = useState('score');
  const [all, setAll] = useState(false);
  const b = exams.find((e) => e.id === bId) ?? exams.at(-1);
  const others = exams.filter((e) => e.id !== b.id);
  const a = others.find((e) => e.id === aId) ?? others.at(-1);
  const { list, missed } = improvements(a, b);
  const by = showRank ? sort : 'score'; // 석차를 끄면 등수 관련은 모두 숨김
  const other = by === 'score' ? 'rank' : 'score';
  const place = by === 'score' ? 'scorePlace' : 'rankPlace';
  const sorted = [...list].sort((x, y) => y[by] - x[by] || y[other] - x[other] || (Number(x.number) || 999) - (Number(y.number) || 999));
  const bestScore = list.filter((x) => x.scorePlace === 1 && x.score > 0);
  const bestRank = list.filter((x) => x.rankPlace === 1 && x.rank > 0);
  const up = list.filter((x) => x.score > 0).length;
  const down = list.filter((x) => x.score < 0).length;

  return (
    <div className="block gd">
      <h2>향상 순위</h2>
      <div className="gd-pick">
        <label className="gd-a"><i /><select value={a.id} onChange={(e) => setA(e.target.value)} aria-label="앞 회차">{others.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
        <span aria-hidden="true">→</span>
        <label className="gd-b"><i /><select value={b.id} onChange={(e) => { if (e.target.value === a.id) setA(b.id); setB(e.target.value); }} aria-label="뒤 회차">{exams.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
      </div>
      {list.length === 0 ? <p className="small notice">두 회차를 다 본 학생이나 같은 이름의 과목이 없어서 비교할 수 없어요.</p> : (
        <>
          <div className="gg-best">
            <div><span className="small muted">성적 향상 1위</span><b>{bestScore.length ? names(bestScore) : '오른 학생 없음'}</b>{bestScore.length > 0 && <span className="gd-diff up">▲{bestScore[0].score}점</span>}</div>
            {showRank && <div><span className="small muted">등수 향상 1위</span><b>{bestRank.length ? names(bestRank) : '오른 학생 없음'}</b>{bestRank.length > 0 && <span className="gd-diff up">▲{bestRank[0].rank}등</span>}</div>}
          </div>
          <p className="small muted">성적이 오른 학생 {up}명 · 내린 학생 {down}명{missed > 0 ? ` · 한 회차만 본 ${missed}명은 뺐어요` : ''}</p>
          {showRank && (
            <div className="gd-forms" role="tablist" aria-label="정렬">
              <button type="button" role="tab" aria-selected={by === 'score'} className={by === 'score' ? 'chip on' : 'chip'} onClick={() => setSort('score')}>성적 향상순</button>
              <button type="button" role="tab" aria-selected={by === 'rank'} className={by === 'rank' ? 'chip on' : 'chip'} onClick={() => setSort('rank')}>등수 향상순</button>
            </div>
          )}
          <table className="grade-table gg-table">
            <thead><tr><th>순위</th><th className="name">이름</th><th>평균</th>{showRank && <th>등수</th>}</tr></thead>
            <tbody>
              {(all ? sorted : sorted.slice(0, SHOWN)).map((x) => (
                <tr key={x.key} className="click" onClick={() => onStudent(x.key)}>
                  <td>{x[place]}</td>
                  <th className="name">{x.name}</th>
                  <td><Diff v={x.score} /><span className="gg-sub">{x.from}→{x.to}</span></td>
                  {showRank && <td><Diff v={x.rank} /><span className="gg-sub">{x.rankFrom}→{x.rankTo}등</span></td>}
                </tr>
              ))}
            </tbody>
          </table>
          {sorted.length > SHOWN && <button type="button" className="link small" onClick={() => setAll(!all)}>{all ? '접기' : `${sorted.length}명 모두 보기`}</button>}
          <p className="small muted">평균은 두 회차에 다 있는 과목끼리 비교해요.{showRank ? ' 등수는 성적표의 석차(그 회차 전 과목 평균)예요.' : ''} 이름을 누르면 학생별로 봐요.</p>
        </>
      )}
    </div>
  );
}
