// 두 회차 성적을 한눈에 비교: 같은 자료를 여러 그래프로 바꿔 봄 (막대 · 변화 · 방사형 · 꺾은선 · 반 평균 · 표).
// rounds = [{ id, name, subjects, scores: { 국어: 87 }, ref?: { 국어: 반 평균 } }] 날짜순
import { useLayoutEffect, useRef, useState } from 'react';
import { commonAverages, compareRounds } from '../lib/grades.js';

const COLORS = ['#3182f6', '#f2711c', '#12a150', '#8b5cf6', '#e5488e', '#0f9d9a', '#b8860b', '#64748b', '#c2410c', '#4f5bd5'];
const FORM_KEY = 'task-keeper.grades-chart';
const FORMS = [['bars', '막대'], ['change', '변화'], ['radar', '방사형'], ['line', '꺾은선'], ['ref', '반 평균'], ['table', '표']];
const clamp = (v) => Math.max(0, Math.min(100, v));
const short = (t, n = 7) => (t.length > n ? `${t.slice(0, n)}…` : t);

export function Diff({ v }) {
  if (v == null) return <span className="gd-diff none">–</span>;
  return <span className={`gd-diff ${v > 0 ? 'up' : v < 0 ? 'down' : 'none'}`}>{v > 0 ? `▲${v}` : v < 0 ? `▼${Math.abs(v)}` : '같음'}</span>;
}

// place(앞 회차 id, 뒤 회차 id) = 이 학생의 향상 기록(improvements 한 줄 + n) — 학생별 화면에서만
export default function GradeCompare({ title, name, rounds, place, showRank = false }) {
  const [saved, setSaved] = useState(() => { try { return localStorage.getItem(FORM_KEY) || 'bars'; } catch { return 'bars'; } });
  const [aId, setA] = useState('');
  const [bId, setB] = useState('');
  const pick = (f) => { setSaved(f); try { localStorage.setItem(FORM_KEY, f); } catch { /* 괜찮음 */ } };

  const b = rounds.find((r) => r.id === bId) ?? rounds.at(-1);
  const others = rounds.filter((r) => r.id !== b.id);
  const a = others.find((r) => r.id === aId) ?? others.at(-1);
  const hasRef = rounds.some((r) => r.ref);
  const forms = FORMS.filter(([k]) => (k === 'ref' ? hasRef : a || k === 'table'));
  const form = forms.some(([k]) => k === saved) ? saved : forms[0][0];
  const cmp = compareRounds(a, b);
  const grow = a && place ? place(a.id, b.id) : null;

  return (
    <div className="block gd">
      <h2>{title}</h2>
      {a ? (
        <>
          <div className="gd-pick">
            <label className="gd-a"><i /><select value={a.id} onChange={(e) => setA(e.target.value)} aria-label="비교할 앞 회차">{others.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
            <span aria-hidden="true">→</span>
            <label className="gd-b"><i /><select value={b.id} onChange={(e) => { if (e.target.value === a.id) setA(b.id); setB(e.target.value); }} aria-label="비교할 뒤 회차">{rounds.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          </div>
          {cmp.common > 0 ? (
            <div className="gd-sum">
              <span className="gd-from">{cmp.avgA}</span><span aria-hidden="true">→</span><b className="gd-to">{cmp.avgB}점</b><Diff v={cmp.diff} />
              <span className="small muted">오른 과목 {cmp.up} · 내린 과목 {cmp.down}</span>
            </div>
          ) : <p className="small notice">두 회차에 같은 이름의 과목이 없어서 바로 비교할 수 없어요.</p>}
          {grow && (
            <p className="small gd-grow">
              {showRank && <span>석차 {grow.rankFrom}등 → <b>{grow.rankTo}등</b> <Diff v={grow.rank} /></span>}
              <span>성적 향상 <b>{grow.n}명 중 {grow.scorePlace}번째</b></span>
              {showRank && <span>등수 향상 <b>{grow.rankPlace}번째</b></span>}
            </p>
          )}
          {cmp.common > 0 && cmp.onlyOne.length > 0 && <p className="small muted gd-note">한 회차에만 있는 과목은 평균 비교에서 뺐어요: {cmp.onlyOne.join(', ')}</p>}
        </>
      ) : <p className="small muted">회차를 하나 더 넣으면 두 성적을 나란히 비교할 수 있어요.</p>}

      <div className="gd-forms" role="tablist" aria-label="그래프 모양">
        {forms.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={form === k} className={form === k ? 'chip on' : 'chip'} onClick={() => pick(k)}>{l}</button>)}
      </div>

      {form === 'bars' && <Bars rows={cmp.rows} a={a} b={b} hasRef={hasRef} />}
      {form === 'change' && <Change rows={cmp.rows} a={a} b={b} />}
      {form === 'radar' && <Radar rows={cmp.rows} a={a} b={b} hasRef={hasRef} />}
      {form === 'line' && <Lines rounds={rounds} name={name} hasRef={hasRef} />}
      {form === 'ref' && <RefBars round={b} />}
      {form === 'table' && <Table rows={cmp.rows} a={a} b={b} hasRef={hasRef} />}
    </div>
  );
}

// 그림 폭을 실제 화면 폭에 맞춤 → 폰에서도 글씨가 작아지지 않음
function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => setW(el.clientWidth);
    read();
    const ob = new ResizeObserver(read);
    ob.observe(el);
    return () => ob.disconnect();
  }, []);
  return [ref, w];
}

function Legend({ a, b, hasRef }) {
  return (
    <div className="lc-legend">
      <span><i className="gd-key a" />{a.name}</span>
      <span><i className="gd-key b" />{b.name}</span>
      {hasRef && <span><i className="gd-key ref" />반 평균</span>}
    </div>
  );
}

// ① 막대: 과목마다 앞·뒤 회차를 나란히, 아래에 오르내린 점수
function Bars({ rows, a, b, hasRef }) {
  const [ref, w] = useWidth();
  const W = Math.max(w, rows.length * 56);
  const H = 250; const T = 22; const B = 50;
  const slot = W / rows.length;
  const bw = Math.min(34, slot * 0.34);
  const y = (v) => T + ((100 - clamp(v)) * (H - T - B)) / 100;
  const bar = (cx, v, r, cls) => v != null && (
    <g>
      <rect x={cx - bw / 2} y={y(v)} width={bw} height={Math.max(1, H - B - y(v))} rx="4" className={cls} />
      {r != null && <line x1={cx - bw / 2 - 2} x2={cx + bw / 2 + 2} y1={y(r)} y2={y(r)} className="gd-refline" />}
      <text x={cx} y={y(v) - 6} textAnchor="middle" className={`gd-val ${cls}`}>{v}</text>
    </g>
  );
  return (
    <>
      <div className="gd-scroll" ref={ref}>
        {w > 0 && (
          <svg width={W} height={H} role="img" aria-label="과목별 두 회차 막대 비교">
            {[0, 50, 100].map((v) => <line key={v} x1="0" x2={W} y1={y(v)} y2={y(v)} className="lc-grid" />)}
            {rows.map((r, i) => {
              const cx = slot * (i + 0.5);
              return (
                <g key={r.subject}>
                  {bar(cx - bw / 2 - 1, r.a, r.refA, 'a')}
                  {bar(cx + bw / 2 + 1, r.b, r.refB, 'b')}
                  <text x={cx} y={H - 30} textAnchor="middle" className="gd-subj">{short(r.subject, 5)}</text>
                  <text x={cx} y={H - 10} textAnchor="middle" className={`gd-delta ${r.diff > 0 ? 'up' : r.diff < 0 ? 'down' : ''}`}>{r.diff == null ? '–' : r.diff > 0 ? `▲${r.diff}` : r.diff < 0 ? `▼${Math.abs(r.diff)}` : '같음'}</text>
                </g>
              );
            })}
          </svg>
        )}
      </div>
      <Legend a={a} b={b} hasRef={hasRef} />
    </>
  );
}

// ② 변화: 앞 점수 ○ 에서 뒤 점수 ● 까지. 초록 = 오름, 빨강 = 내림
function Change({ rows, a, b }) {
  const sorted = [...rows].sort((x, y) => (y.diff ?? -999) - (x.diff ?? -999));
  return (
    <>
      <ul className="gd-change">
        {sorted.map((r) => (
          <li key={r.subject}>
            <span className="bc-name">{r.subject}</span>
            <span className="gd-track">
              {r.diff != null && <span className={`gd-link ${r.diff >= 0 ? 'up' : 'down'}`} style={{ left: `${clamp(Math.min(r.a, r.b))}%`, width: `${Math.abs(clamp(r.b) - clamp(r.a))}%` }} />}
              {r.a != null && <span className="gd-dot a" style={{ left: `${clamp(r.a)}%` }} />}
              {r.b != null && <span className={`gd-dot b ${r.diff == null ? '' : r.diff >= 0 ? 'up' : 'down'}`} style={{ left: `${clamp(r.b)}%` }} />}
            </span>
            <span className="gd-change-num"><span className="muted">{r.a ?? '없음'} →</span> <b>{r.b ?? '없음'}</b></span>
            <Diff v={r.diff} />
          </li>
        ))}
      </ul>
      <p className="small muted">○ {a.name} → ● {b.name} · 초록은 오른 과목, 빨강은 내린 과목 · 많이 오른 과목부터</p>
    </>
  );
}

// ③ 방사형: 두 회차 모양 겹쳐 보기 (둘 다 있는 과목이 3개 이상일 때)
function Radar({ rows, a, b, hasRef }) {
  const use = rows.filter((r) => r.diff != null);
  if (use.length < 3) return <p className="small muted">방사형은 두 회차에 다 있는 과목이 3개 이상일 때 볼 수 있어요.</p>;
  const R = 105; const cx = 170; const cy = 150;
  const at = (i, v) => { const t = -Math.PI / 2 + (2 * Math.PI * i) / use.length; return [cx + (Math.cos(t) * R * v) / 100, cy + (Math.sin(t) * R * v) / 100]; };
  const poly = (f) => use.map((r, i) => at(i, clamp(f(r))).join(',')).join(' ');
  return (
    <>
      <svg viewBox="0 0 340 300" className="gd-radar" role="img" aria-label="두 회차 방사형 비교">
        {[25, 50, 75, 100].map((v) => <polygon key={v} points={poly(() => v)} className="gd-web" />)}
        {use.map((r, i) => { const [x, y] = at(i, 100); return <line key={r.subject} x1={cx} y1={cy} x2={x} y2={y} className="gd-web" />; })}
        {hasRef && use.every((r) => r.refB != null) && <polygon points={poly((r) => r.refB)} className="gd-area ref" />}
        <polygon points={poly((r) => r.a)} className="gd-area a" />
        <polygon points={poly((r) => r.b)} className="gd-area b" />
        {use.map((r, i) => {
          const [x, y] = at(i, 122);
          return (
            <text key={r.subject} x={x} y={y} textAnchor={Math.abs(x - cx) < 12 ? 'middle' : x > cx ? 'start' : 'end'} className="gd-subj">
              <tspan>{short(r.subject, 5)}</tspan>
              <tspan x={x} dy="15" className="gd-small">{r.a}→{r.b}</tspan>
            </text>
          );
        })}
      </svg>
      <Legend a={a} b={b} hasRef={hasRef} />
    </>
  );
}

// ④ 꺾은선: 모든 회차의 흐름
function Lines({ rounds, name, hasRef }) {
  const labels = rounds.map((r) => r.name);
  const mine = commonAverages(rounds);
  const cls = commonAverages(rounds, 'ref');
  const subjects = [...new Set(rounds.flatMap((r) => r.subjects))];
  return (
    <>
      {mine.subjects.length > 0 && (
        <LineChart
          title={`평균 변화 (${mine.subjects.join('·')})`}
          labels={labels}
          series={[{ name: name === '반 평균' ? name : `${name} 평균`, color: 'var(--primary)', values: mine.values }, ...(hasRef ? [{ name: '반 평균', color: '#8b929a', dashed: true, values: cls.values }] : [])]}
        />
      )}
      <LineChart title="과목별 변화" labels={labels} series={subjects.map((s, i) => ({ name: s, color: COLORS[i % COLORS.length], values: rounds.map((r) => r.scores?.[s] ?? null) }))} />
      <p className="small muted">그래프에서 회차를 누르면 그 회차 점수가 아래에 나와요.</p>
    </>
  );
}

function LineChart({ title, labels, series }) {
  const [box, w] = useWidth();
  const [hover, setHover] = useState(null);
  const H = 230; const L = 30; const R = 16; const T = 14; const B = 32;
  const W = Math.max(w, labels.length * 60);
  const all = series.flatMap((s) => s.values).filter((v) => v != null);
  if (!all.length) return null;
  const lo = Math.max(0, Math.floor((Math.min(...all) - 5) / 10) * 10);
  const hi = Math.max(lo + 20, Math.min(100, Math.ceil((Math.max(...all) + 5) / 10) * 10));
  const x = (i) => (labels.length === 1 ? (L + W - R) / 2 : L + 14 + (i * (W - L - R - 28)) / (labels.length - 1));
  const y = (v) => T + ((hi - v) * (H - T - B)) / (hi - lo);
  const ticks = [];
  for (let v = lo; v <= hi; v += hi - lo > 40 ? 20 : 10) ticks.push(v);
  const gap = (W - L - R) / Math.max(1, labels.length);
  const end = (i) => (i === 0 ? 'start' : i === labels.length - 1 ? 'end' : 'middle');
  return (
    <figure className="line-chart">
      <figcaption>{title}</figcaption>
      <div className="gd-scroll" ref={box}>
        {w > 0 && (
          <svg width={W} height={H} role="img" aria-label={title} onMouseLeave={() => setHover(null)}>
            {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="lc-grid" /><text x={L - 6} y={y(v) + 4} textAnchor="end" className="lc-tick">{v}</text></g>)}
            {labels.map((l, i) => <text key={i} x={end(i) === 'start' ? L : end(i) === 'end' ? W - R : x(i)} y={H - 10} textAnchor={end(i)} className="lc-tick">{short(l, 8)}</text>)}
            {hover != null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="lc-cross" />}
            {series.map((s) => {
              const pts = s.values.map((v, i) => (v == null ? null : [x(i), y(v)]));
              const d = pts.map((p, i) => (p ? `${pts[i - 1] ? 'L' : 'M'}${p[0]},${p[1]}` : '')).join('');
              return (
                <g key={s.name} style={{ color: s.color }}>
                  <path d={d} fill="none" stroke="currentColor" strokeWidth="2.5" strokeDasharray={s.dashed ? '6 5' : undefined} />
                  {pts.map((p, i) => p && <circle key={i} cx={p[0]} cy={p[1]} r={hover === i ? 6 : 4.5} fill="currentColor" stroke="var(--card)" strokeWidth="2" />)}
                </g>
              );
            })}
            {labels.map((l, i) => <rect key={i} x={x(i) - gap / 2} y={T} width={gap} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />)}
          </svg>
        )}
      </div>
      {/* 고른 회차(없으면 마지막)의 점수를 이름 옆에 바로 */}
      <div className="lc-legend">
        <b>{labels[hover ?? labels.length - 1]}</b>
        {series.map((s) => <span key={s.name}><i className={s.dashed ? 'dash' : ''} style={{ background: s.color }} />{s.name} <b>{s.values[hover ?? labels.length - 1] ?? '–'}</b></span>)}
      </div>
    </figure>
  );
}

// ⑤ 반 평균과 비교 (고른 뒤 회차 하나)
function RefBars({ round }) {
  return (
    <>
      <p className="small"><b>{round.name}</b> · 반 평균과 비교</p>
      <ul className="bar-compare">
        {round.subjects.map((s) => {
          const v = round.scores?.[s];
          const r = round.ref?.[s];
          return (
            <li key={s}>
              <span className="bc-name">{s}</span>
              <span className="bc-track">
                {v != null && <span className={`bc-bar${r != null && v < r ? ' low' : ''}`} style={{ width: `${clamp(v)}%` }} />}
                {r != null && <span className="bc-avg" style={{ left: `${clamp(r)}%` }} />}
              </span>
              <span className="bc-num"><b>{v ?? '-'}</b> <span className="muted small">/ 반 {r ?? '-'}</span></span>
            </li>
          );
        })}
      </ul>
      <p className="small muted">막대 = 학생 점수(반 평균보다 낮으면 빨강), 세로 선 = 반 평균</p>
    </>
  );
}

// ⑥ 표
function Table({ rows, a, b, hasRef }) {
  return (
    <div className="grade-table-wrap">
      <table className="grade-table">
        <thead><tr><th className="name">과목</th>{a && <th>{a.name}</th>}<th>{b.name}</th>{a && <th>차이</th>}{hasRef && <th>반 평균</th>}</tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.subject}><th className="name">{r.subject}</th>{a && <td>{r.a ?? '–'}</td>}<td className="sum">{r.b ?? '–'}</td>{a && <td><Diff v={r.diff} /></td>}{hasRef && <td>{r.refB ?? '–'}</td>}</tr>)}
        </tbody>
      </table>
    </div>
  );
}
