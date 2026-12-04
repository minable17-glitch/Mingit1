// 포스트잇 벽: 분류마다 한 판, 업무 하나 = 포스트잇 한 장(색 = 분류).
// 포스트잇을 누르면 그 업무가 열리고, 끌어다 다른 분류 판에 놓으면 분류가 바뀜(컴퓨터).
import { useState } from 'react';
import * as api from '../lib/api.js';
import { sortForBriefing } from '../lib/briefing.js';
import { dueLabel, todayKST } from '../lib/date.js';

export default function PostitWall({ tasks, categories, settings, reload, onOpen }) {
  const today = todayKST();
  const [over, setOver] = useState(null);
  const [busy, setBusy] = useState(false);
  const rows = sortForBriefing(tasks, today, settings.neglect_days, settings.waiting_days);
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
          {items.length === 0 ? <p className="small muted wall-empty">여기로 끌어다 놓으면 이 분류로 옮겨져요</p> : (
            <div className="wall-notes">
              {items.map(({ task: t, info }, i) => {
                const steps = t.steps ?? [];
                const done = steps.filter((s) => s.done).length;
                const open = steps.filter((s) => !s.done).sort((a, b) => a.position - b.position).slice(0, 3);
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`postit tilt-${i % 4}${info.overdue ? ' hot' : ''}`}
                    draggable
                    onDragStart={(e) => { e.dataTransfer.setData('text/task-id', t.id); e.dataTransfer.effectAllowed = 'move'; }}
                    onClick={() => onOpen(t.id)}
                    title="눌러서 열기 · 끌어서 다른 분류로"
                  >
                    <b className="postit-title">{t.title}</b>
                    {t.waiting_on
                      ? <span className="postit-next">⏳ {t.waiting_on} 기다리는 중</span>
                      : t.next_action && <span className="postit-next">→ {t.next_action}</span>}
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
                );
              })}
            </div>
          )}
        </section>
      ))}
      <p className="small muted wall-hint">포스트잇을 누르면 업무가 열려요. 컴퓨터에서는 끌어다 다른 분류 판에 놓으면 분류가 바뀌어요.</p>
    </div>
  );
}
