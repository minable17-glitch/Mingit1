// 🪑 의자 체크: 의자를 안 올린 학생을 날짜마다 체크 (현재 자리 배치도를 눌러서).
// 같은 날 한 번 더 누르면 취소. 아래 달력 표로 날짜별 체크와 이번 달·전체 누적을 봄.
// 자리 배치 데이터(본인만)의 chairs 에 저장 — 자리 배치·백업과 같이 다님.
import { useEffect, useRef, useState } from 'react';
import * as api from '../lib/api.js';
import { addDays, todayKST } from '../lib/date.js';
import { chairCounts, normalizeSeating, toggleChair } from '../lib/seating.js';
import { Desks } from './Seating.jsx';

const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;

export default function Chairs({ day, setDay }) {
  const [raw, setRaw] = useState(null); // null 불러오는 중, false 표 준비 전
  const [toast, setToast] = useState('');
  const timer = useRef(null);

  useEffect(() => {
    let alive = true;
    api.loadSeating().then((d) => { if (alive) setRaw(d === null ? false : d); });
    return () => { alive = false; };
  }, []);

  if (raw === null) return <p className="muted">불러오는 중…</p>;
  if (raw === false) return <p className="notice">자리 배치를 준비하는 중이에요. 잠시 뒤 다시 열어 주세요.</p>;

  const s = normalizeSeating(raw);
  const chairs = s.chairs;
  const save = (next) => {
    const data = { ...raw, chairs: next };
    setRaw(data);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => api.saveSeating(data).catch((e) => alert(`저장하지 못했어요: ${e.message}`)), 400);
  };
  const say = (m) => { setToast(m); setTimeout(() => setToast(''), 2200); };

  function toggle(name, d = day) {
    const had = chairs.some((x) => x.name === name && x.day === d);
    save(toggleChair(chairs, name, d));
    say(had ? `${name} ${md(d)} 체크 취소` : `${name} ${md(d)} 의자 안 올림 ✓`);
  }

  // 이번 달 표
  const month = day.slice(0, 7);
  const monthFrom = `${month}-01`;
  const counts = chairCounts(chairs, { day, from: monthFrom });
  const allCounts = chairCounts(chairs, { day });
  const marks = Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, { total: v.total, day: v.day }]));
  const dates = [...new Set([day, ...chairs.filter((x) => x.day.startsWith(month)).map((x) => x.day)])].sort();
  const seated = (s.current ?? []).flat().filter(Boolean);
  const names = [...new Set([...seated, ...Object.keys(counts)])];
  const has = (n, d) => chairs.some((x) => x.name === n && x.day === d);
  const todayList = names.filter((n) => has(n, day));
  const dow = DOW[new Date(`${day}T00:00:00Z`).getUTCDay()];

  async function copy() {
    const lines = Object.entries(counts).sort((a, b) => b[1].total - a[1].total).map(([n, v]) => `${n} ${v.total}번 (${[...v.days].reverse().map(md).join(', ')})`);
    const text = `의자 안 올린 학생 (${Number(month.slice(5))}월)\n${lines.join('\n') || '없음'}`;
    try { await navigator.clipboard.writeText(text); say('복사했어요.'); } catch { window.prompt('아래 내용을 복사하세요', text); }
  }

  return (
    <div className="chairs-page">
      {toast && <div className="seat-toast" role="status">✅ {toast}</div>}
      <div className="block seat-board">
        <div className="chair-day">
          <button className="icon big" onClick={() => setDay(addDays(day, -1))} aria-label="전날">‹</button>
          <b>{md(day)} ({dow}) 의자 체크</b>
          <button className="icon big" onClick={() => setDay(addDays(day, 1))} aria-label="다음 날">›</button>
          {day !== todayKST() && <button className="small" onClick={() => setDay(todayKST())}>오늘</button>}
          <span className="grow" />
          <span className="small muted">이날 {todayList.length}명</span>
        </div>
        {!s.current ? (
          <p className="empty">현재 자리 배치가 없어요. <b>🪑 자리 배치</b> 탭에서 자리를 먼저 배치하면 자리표를 눌러 체크할 수 있어요.</p>
        ) : (
          <>
            <Desks grid={s.current} onSeat={(r, c) => s.current[r][c] && toggle(s.current[r][c])} marks={marks} />
            <p className="small muted">의자를 안 올린 학생 자리를 누르세요. 한 번 더 누르면 취소돼요. 빨간 테두리 = 이날 체크, 숫자 = 이번 달 횟수.</p>
          </>
        )}
      </div>

      <div className="block">
        <div className="row">
          <h2 className="grow">{Number(month.slice(5))}월 날짜별 체크</h2>
          <button className="small" onClick={copy}>📋 복사</button>
        </div>
        {names.length === 0 ? <p className="small muted">자리 배치를 하면 학생이 여기 나와요.</p> : (
          <div className="chair-table-wrap">
            <table className="chair-table">
              <thead>
                <tr>
                  <th className="name">이름</th>
                  {dates.map((d) => <th key={d} className={d === day ? 'sel' : ''}><button className="link" onClick={() => setDay(d)}>{md(d)}</button></th>)}
                  <th>이번 달</th>
                  <th>전체</th>
                </tr>
              </thead>
              <tbody>
                {names.map((n) => (
                  <tr key={n} className={counts[n] ? '' : 'zero'}>
                    <th className="name">{n}</th>
                    {dates.map((d) => (
                      <td key={d} className={d === day ? 'sel' : ''}>
                        <button className={`chair-cell${has(n, d) ? ' on' : ''}`} onClick={() => toggle(n, d)} aria-label={`${n} ${md(d)} ${has(n, d) ? '체크됨' : '체크 안 됨'}`}>{has(n, d) ? '✓' : ''}</button>
                      </td>
                    ))}
                    <td className="sum">{counts[n]?.total || ''}</td>
                    <td className="sum muted">{allCounts[n]?.total || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="small muted">표에서 칸을 눌러도 체크·취소돼요. 날짜를 누르면 그날로 가요. 체크한 날만 칸이 생겨요.</p>
        {chairs.length > 0 && (
          <button className="link small muted" onClick={() => confirm(`의자 체크 기록 ${chairs.length}개를 모두 지울까요? 되돌릴 수 없어요.`) && save([])}>기록 모두 지우기</button>
        )}
      </div>
    </div>
  );
}
