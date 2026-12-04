// 업무 한눈에: 목록(분류별) · 포스트잇 벽 · 달력.
import { useState } from 'react';
import Calendar from './Calendar.jsx';
import PostitWall from './PostitWall.jsx';
import { AllTasks } from './TaskList.jsx';

// 기본은 '목록'(마감순). 예전 저장값(친구들)과 섞이지 않게 새 이름으로 기억
const VIEW_KEY = 'task-keeper.balance-view2';
const VIEWS = ['list', 'wall', 'cal'];
const readView = () => { try { const v = localStorage.getItem(VIEW_KEY); return VIEWS.includes(v) ? v : 'list'; } catch { return 'list'; } };

export default function Balance({ tasks, categories, categoryById, settings, links = [], reminders = [], todayItems = [], onOpen, reload }) {
  const [view, setView] = useState(readView);
  const pick = (v) => { setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* 저장 안 돼도 괜찮음 */ } };

  if (!tasks.length) {
    return (
      <section>
        <header className="page-head"><h1>업무 한눈에</h1></header>
        <p className="muted">진행 중인 업무가 없어요. 브리핑의 ＋ 추가로 업무를 등록해 보세요.</p>
      </section>
    );
  }

  return (
    <section className="viz-root">
      <header className="page-head"><h1>업무 한눈에</h1></header>
      <div className="view-switch" role="tablist">
        <button role="tab" aria-selected={view === 'list'} className={view === 'list' ? 'on' : ''} onClick={() => pick('list')}>목록</button>
        <button role="tab" aria-selected={view === 'wall'} className={view === 'wall' ? 'on' : ''} onClick={() => pick('wall')}>포스트잇</button>
        <button role="tab" aria-selected={view === 'cal'} className={view === 'cal' ? 'on' : ''} onClick={() => pick('cal')}>달력</button>
      </div>

      {view === 'list' && <AllTasks tasks={tasks} categories={categories} categoryById={categoryById} settings={settings} links={links} reminders={reminders} todayItems={todayItems} reload={reload} onOpen={onOpen} />}
      {view === 'wall' && <PostitWall tasks={tasks} categories={categories} settings={settings} reload={reload} onOpen={onOpen} />}
      {view === 'cal' && <Calendar tasks={tasks} categories={categories} reminders={reminders} onOpen={onOpen} reload={reload} />}
    </section>
  );
}
