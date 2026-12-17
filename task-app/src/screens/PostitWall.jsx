// 포스트잇 벽: 분류마다 한 판, 업무 하나 = 포스트잇 한 장(색 = 분류).
// 포스트잇을 누르면 그 업무가 열리고, 끌어다 다른 분류 판에 놓으면 분류가 바뀜(컴퓨터).
// × 한 번(또는 휴지통으로 끌어다 놓기)이면 떼어 버림 — 몇 초 안에 '되돌리기' 가능, 그 뒤 지워짐.
// 포스트잇마다 ✎ 로 메모를 바로 남기고(업무 화면의 메모와 같음), 판마다 ＋ 로 새 업무 포스트잇을 붙임.
import { useEffect, useRef, useState } from 'react';
import * as api from '../lib/api.js';
import { sortForBriefing } from '../lib/briefing.js';
import { dueLabel, todayKST } from '../lib/date.js';

export default function PostitWall({ tasks, categories, settings, reload, onOpen }) {
  const today = todayKST();
  const [over, setOver] = useState(null);
  const [busy, setBusy] = useState(false);
  const [memoFor, setMemoFor] = useState(null); // 메모 쓰는 중인 업무 id
  const [adding, setAdding] = useState(null); // 새 포스트잇 붙이는 중인 분류 id
  const [gone, setGone] = useState([]); // 떼어 버린(지우기 대기 중) 업무들
  const [dragging, setDragging] = useState(false);
  const [overTrash, setOverTrash] = useState(false);
  const timers = useRef({});
  const goneRef = useRef(gone);
  useEffect(() => { goneRef.current = gone; }, [gone]);

  // 떼기: 바로 화면에서 빼고, 6초 뒤 진짜로 지움 (그 사이 되돌리기)
  function trash(task) {
    setGone((g) => [...g, task]);
    timers.current[task.id] = setTimeout(async () => {
      delete timers.current[task.id];
      try { await api.deleteTask(task); } catch (err) { alert(`지우지 못했어요: ${err.message}`); }
      setGone((g) => g.filter((x) => x.id !== task.id));
      reload();
    }, 6000);
  }
  function undo(task) {
    clearTimeout(timers.current[task.id]);
    delete timers.current[task.id];
    setGone((g) => g.filter((x) => x.id !== task.id));
  }
  // 화면을 떠나면 기다리던 것은 바로 지움
  useEffect(() => () => {
    for (const t of goneRef.current) {
      if (timers.current[t.id]) { clearTimeout(timers.current[t.id]); api.deleteTask(t).catch(() => {}); }
    }
  }, []);

  const goneIds = new Set(gone.map((t) => t.id));
  const rows = sortForBriefing(tasks.filter((t) => !goneIds.has(t.id)), today, settings.neglect_days, settings.waiting_days);
  const boards = categories
    .map((c) => ({ c, items: rows.filter((r) => r.task.category_id === c.id) }))
    .filter((g) => g.items.length || categories.length <= 8); // 분류가 많으면 빈 판은 숨김
  const orphans = rows.filter((r) => !categories.some((c) => c.id === r.task.category_id));
  if (orphans.length) boards.push({ c: { id: '', name: '기타', color: '#9aa5b8' }, items: orphans });

  async function drop(e, cat) {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData('text/task-id');
    const task = tasks.find((t) => t.id === id);
    if (!task || !cat.id || task.category_id === cat.id) return;
    setBusy(true);
    try { await api.updateTask(task, { category_id: cat.id }); await reload(); } catch (err) { alert(`옮기지 못했어요: ${err.message}`); } finally { setBusy(false); }
  }

  async function saveMemo(task, text) {
    if (!text.trim()) return setMemoFor(null);
    setBusy(true);
    try { await api.addNote(task, text); setMemoFor(null); await reload(); } catch (err) { alert(`메모를 남기지 못했어요: ${err.message}`); } finally { setBusy(false); }
  }
  async function addTask(cat, title) {
    if (!title.trim()) return setAdding(null);
    setBusy(true);
    try { await api.createTask({ title, categoryId: cat.id }); setAdding(null); await reload(); } catch (err) { alert(`붙이지 못했어요: ${err.message}`); } finally { setBusy(false); }
  }

  return (
    <div className={`wall${busy ? ' busy' : ''}`}>
      {boards.map(({ c, items }) => (
        <section
          key={c.id || 'etc'}
          className={`wall-board${over === c.id ? ' over' : ''}`}
          style={{ '--c': c.color || '#9aa5b8' }}
          onDragOver={(e) => { if (c.id) { e.preventDefault(); setOver(c.id); } }}
          onDragLeave={() => setOver(null)}
          onDrop={(e) => drop(e, c)}
        >
          <h2 className="wall-title"><span className="wall-dot" />{c.name} <span className="muted small">{items.length}</span></h2>
          {items.length === 0 && adding !== c.id && <p className="small muted wall-empty">여기로 끌어다 놓으면 이 분류로 옮겨져요</p>}
          {(items.length > 0 || adding === c.id) && (
            <div className="wall-notes">
              {items.map(({ task: t, info }, i) => {
                const steps = t.steps ?? [];
                const done = steps.filter((s) => s.done).length;
                const open = steps.filter((s) => !s.done).sort((a, b) => a.position - b.position).slice(0, 3);
                if (memoFor === t.id) {
                  return <MemoNote key={t.id} task={t} tilt={i % 4} onSave={(text) => saveMemo(t, text)} onCancel={() => setMemoFor(null)} />;
                }
                return (
                  <div key={t.id} className="postit-wrap">
                  <button
                    key={t.id}
                    type="button"
                    className={`postit tilt-${i % 4}${info.overdue ? ' hot' : ''}`}
                    draggable
                    onDragStart={(e) => { e.dataTransfer.setData('text/task-id', t.id); e.dataTransfer.effectAllowed = 'move'; setDragging(true); }}
                    onDragEnd={() => { setDragging(false); setOverTrash(false); }}
                    onClick={() => onOpen(t.id)}
                    title="눌러서 열기 · 끌어서 다른 분류로"
                  >
                    <b className="postit-title">{t.title}</b>
                    {t.waiting_on
                      ? <span className="postit-next">⏳ {t.waiting_on} 기다리는 중</span>
                      : t.next_action && <span className="postit-next">→ {t.next_action}</span>}
                    {t.latest_note && <span className="postit-memo">✎ {t.latest_note}</span>}
                    {open.length > 0 && (
                      <ul className="postit-steps">
                        {open.map((s) => <li key={s.id}>☐ {s.title}</li>)}
                      </ul>
                    )}
                    <span className="postit-foot">
                      {info.due && <span className={info.overdue || info.dueSoon ? 'postit-due hot' : 'postit-due'}>{dueLabel(info.due, today)}</span>}
                      {info.neglected && <span className="postit-due">{info.idle}일 방치</span>}
                      <span className="grow" />
                      {steps.length > 0 && <span>{done}/{steps.length}</span>}
                    </span>
                  </button>
                  <button type="button" className="postit-x" onClick={() => trash(t)} aria-label={`${t.title} 떼어 버리기`} title="떼어 버리기">×</button>
                  <button type="button" className="postit-pen" onClick={() => setMemoFor(t.id)} aria-label={`${t.title}에 메모 남기기`} title="메모 남기기">✎</button>
                  </div>
                );
              })}
              {adding === c.id && <MemoNote tilt={1} placeholder="새 업무 이름" button="붙이기" onSave={(text) => addTask(c, text)} onCancel={() => setAdding(null)} />}
            </div>
          )}
          {c.id && adding !== c.id && <button type="button" className="link small wall-add" onClick={() => setAdding(c.id)}>＋ 포스트잇 붙이기</button>}
        </section>
      ))}
      <p className="small muted wall-hint">포스트잇을 누르면 업무가 열려요. ✎ 메모 · × 떼어 버리기(몇 초 안에 되돌리기). 컴퓨터에서는 끌어다 다른 분류 판이나 🗑 휴지통에 놓을 수 있어요.</p>

      {dragging && (
        <div
          className={`wall-trash${overTrash ? ' over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setOverTrash(true); }}
          onDragLeave={() => setOverTrash(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false); setOverTrash(false);
            const t = tasks.find((x) => x.id === e.dataTransfer.getData('text/task-id'));
            if (t) trash(t);
          }}
        >🗑 여기 놓으면 버려요</div>
      )}
      {gone.length > 0 && (
        <div className="wall-undo" role="status">
          {gone.slice(-3).map((t) => (
            <div key={t.id} className="wall-undo-row">
              <span className="grow">🗑 ‘{t.title}’ 버렸어요</span>
              <button className="link" onClick={() => undo(t)}>되돌리기</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// 포스트잇 위에서 바로 쓰기 (Enter 저장 · Shift+Enter 줄바꿈 · Esc 취소)
function MemoNote({ task, tilt, onSave, onCancel, placeholder = '메모 (어디까지 했고, 다음엔 뭐부터?)', button = '남기기' }) {
  const [text, setText] = useState('');
  return (
    <form className={`postit postit-edit tilt-${tilt}`} onSubmit={(e) => { e.preventDefault(); onSave(text); }}>
      {task && <b className="postit-title">{task.title}</b>}
      <textarea
        autoFocus rows={4} value={text} placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancel();
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); onSave(text); }
        }}
      />
      <span className="postit-foot">
        <button type="button" className="link small" onClick={onCancel}>취소</button>
        <span className="grow" />
        <button className="small primary" disabled={!text.trim()}>{button}</button>
      </span>
    </form>
  );
}
