import React, { useState, useEffect, useRef } from "react";
import * as XLSX from "xlsx";
import forestBg from "./assets/forest-bg.jpg";
// 3D 도서관(시험 기능): 켰을 때만 내려받음 — 평소 앱 용량에는 영향 없음
const Library3D = React.lazy(() => import("./world3d/Library3D.jsx"));
const Garden3D = React.lazy(() => import("./world3d/Garden3D.jsx"));
import {
  createClass, studentLogin, logout as apiLogout,
  getClassById, updateClassSettings, getClassProgress,
  getMyLogs, getTodayLog, getCurrentBook, startBook as apiStartBook, submitLog,
  getClassLogsForTeacher, getClassRoster, searchBooks,
  getClassCurrentBooks, getClassReadingSessions, setReadingSession, sendCheer, getCheersReceivedSince,
  markBookCompleted, getClassCompletedBookCounts, getClassCheersSentCounts, getCompletedBooks, getBestsellers,
  teacherSignUp, teacherSignIn, createClassForAccount, getMyClasses,
  requestPasswordReset, resetTeacherPassword, resetStudentPin, requestUsernameReminder,
  changeTeacherPassword, deleteStudent, deleteClass, deleteLog, updateTodayLog, verifyStudentPin, changeStudentPin,
  getMyAccessories, setEquippedAccessories as apiSetEquippedAccessories, addBonusReading,
  pauseChallenge, resumeChallenge, startNewChallenge, getForestAlbums,
  probeWatering, waterTree, getClassReadDays, getMyAvatar, saveMyAvatar, getTeacherReads, setTeacherReads, teacherReaderEnter, getMyDecor, saveMyDecor, isStillLinked, isLinkLostError,
} from "./lib/api";

const MIN_NOTE_LENGTH = 10; // 느낀점 최소 글자 수
import { getSession, setSession, clearSession, getReadingProgress, setReadingProgress, clearReadingProgress,
  getSavedTeacherUsername, setSavedTeacherUsername, clearSavedTeacherUsername,
  getCheersSeenAt, setCheersSeenAt,
  getPendingReflection, setPendingReflection, clearPendingReflection } from "./lib/session";
import { todayKST, addDaysToDateString, daysBetweenDateStrings } from "./lib/date";
import { isDemo, demoSession } from "./demo/demo.js";

// 나무 성장 6단계(0~5)의 기준 일수를 챌린지 기간에 비례해서 늘리거나 줄임
// (기본값 30일 기준 1/4/10/18/26일 지점에서 자람)
function stageThresholds(challengeDays = 30) {
  const ratio = challengeDays / 30;
  const t1 = Math.max(1, Math.round(4 * ratio));
  const t2 = Math.max(t1 + 1, Math.round(10 * ratio));
  const t3 = Math.max(t2 + 1, Math.round(18 * ratio));
  const t4 = Math.max(t3 + 1, Math.round(26 * ratio));
  return [t1, t2, t3, t4];
}
function stageFromDays(days, challengeDays = 30) {
  if (days <= 0) return 0;
  const [t1, t2, t3, t4] = stageThresholds(challengeDays);
  if (days < t1) return 1;
  if (days < t2) return 2;
  if (days < t3) return 3;
  if (days < t4) return 4;
  return 5;
}
// 나무를 눌렀을 때 "다음 단계까지 며칠 남았는지" 레벨업 정보를 계산
function getStageInfo(days, challengeDays = 30) {
  const d = Math.max(0, days || 0);
  const stage = stageFromDays(d, challengeDays);
  const [t1, t2, t3, t4] = stageThresholds(challengeDays);
  const thresholds = [1, t1, t2, t3, t4]; // 현재 단계를 벗어나는 데 필요한 누적 일수
  const isMax = stage === 5;
  const nextThreshold = isMax ? null : thresholds[stage];
  const daysToNext = isMax ? 0 : Math.max(0, nextThreshold - d);
  return { stage, isMax, daysToNext };
}

// 사진 그대로 OCR에 넣으면 그림자·낮은 대비 때문에 글자를 잘못 읽는 경우가 많아서,
// 흑백으로 바꾸고 대비를 최대한 끌어올려 글자가 또렷해지게 전처리함
async function preprocessImageForOcr(file) {
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = URL.createObjectURL(file);
    });
    const maxSize = 1800;
    const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(img.src);

    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imageData.data;
    const gray = new Uint8ClampedArray(d.length / 4);
    const histogram = new Array(256).fill(0);
    for (let i = 0; i < d.length; i += 4) {
      const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      gray[i / 4] = g;
      histogram[g]++;
    }
    // 최솟값/최댓값 대신 5~95 백분위수로 범위를 잡아서, 픽셀 한두 개의 노이즈 때문에
    // 범위가 왜곡되는 걸 방지함
    const total = gray.length;
    let cum = 0, p5 = 0, p95 = 255;
    for (let v = 0; v < 256; v++) {
      cum += histogram[v];
      if (cum >= total * 0.05) { p5 = v; break; }
    }
    cum = 0;
    for (let v = 255; v >= 0; v--) {
      cum += histogram[v];
      if (cum >= total * 0.05) { p95 = v; break; }
    }
    const range = p95 - p5;

    // 글자가 없는 빈 페이지를 찍으면 명암 범위가 원래 매우 좁은데, 여기에 대비를
    // 억지로 끌어올리면 미세한 그림자·종이 잡티가 글자처럼 보이는 노이즈로 부풀려져서
    // 엉뚱한 글씨로 잘못 인식되는 원인이 됨. 범위가 좁을 땐 대비를 세게 넣지 않음.
    if (range < 40) {
      for (let i = 0; i < d.length; i += 4) {
        d[i] = d[i + 1] = d[i + 2] = gray[i / 4];
      }
    } else {
      const safeRange = Math.max(1, range);
      for (let i = 0; i < d.length; i += 4) {
        const stretched = Math.min(255, Math.max(0, ((gray[i / 4] - p5) / safeRange) * 255));
        d[i] = d[i + 1] = d[i + 2] = stretched;
      }
    }
    ctx.putImageData(imageData, 0, 0);
    return await new Promise((resolve) => canvas.toBlob((b) => resolve(b || file), "image/png"));
  } catch {
    return file; // 전처리에 실패해도 원본 사진으로 계속 진행
  }
}

// DB의 기록 한 줄을 화면에서 쓰는 모양으로 바꿈. watered: 물을 줬는지(정원 물주기를 안 쓰는 경우엔 항상 true)
function mapLog(l) {
  return { id: l.id, log_date: l.log_date, date: formatLogDate(l.log_date), book: l.books?.title || "", note: l.note, quote: l.ocr_excerpt,
    minutes: l.minutes, extra: l.overflow_minutes || 0, pages: l.pages, watered: l.watered_at === undefined ? true : !!l.watered_at };
}

function formatDotDate(isoDate) {
  return isoDate ? isoDate.replaceAll("-", ".") : "";
}

function formatLogDate(isoDate) {
  if (!isoDate) return "";
  const d = new Date(isoDate + "T00:00:00");
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

// ─────────────────────────────────────────────────────────────
// 새싹책방 — 30일 독서 챌린지 프로토타입 (탭 구조)
// 탭: 숲 · 책 찾기 · 읽기 · 내 기록 · 랭킹
// ※ 책 검색은 목업, OCR·엑셀·백엔드는 다음 단계에서 연결
// ─────────────────────────────────────────────────────────────

const C = {
  skyTop: "#FCEFCF", skyBot: "#E7F1DC", grassA: "#CFE7A6", grassB: "#A9CE78",
  trunk: "#AE7749", trunkDark: "#855834", leafL: "#9BD187", leafM: "#6FB86C", leafD: "#4E9459",
  bloom: "#F79FB5", bloomC: "#FBD968", sun: "#FBD24E", water: "#7CC4D6",
  ink: "#35503F", inkSoft: "#6E8574", gold: "#EDA83A", green: "#57A365", greenDk: "#3F7E4E",
  paper: "#FBF7EE", face: "#3C4E3D",
};
const STAGE_NAME = ["씨앗", "새싹", "줄기", "잎", "꽃봉오리", "활짝 핀 꽃"];
const COVERS = ["#F6C6C6", "#F7DEA6", "#BFE3C0", "#C6D8F6", "#E3C6F6", "#F6D9BF"];

// 역할 선택 화면의 "사용법 보기"에 표시되는 안내 내용
const GUIDE_TEACHER = [
  { title: "1. 계정 만들기", body: "'선생님으로 시작'에서 아이디·비밀번호로 계정을 만들어요.\n이메일은 선택이지만, 비밀번호를 잊었을 때 필요하니 등록해두는 걸 추천해요." },
  { title: "2. 반 만들기", body: "로그인 후 반 이름, 목표 참여율, 챌린지 시작일을 정하면\n'숲123456' 같은 6자리 반 코드가 자동으로 만들어져요." },
  { title: "3. 학생에게 반 코드 알려주기", body: "학생들은 이 반 코드로 접속해서 닉네임을 등록해요.\n처음 로그인할 때 PIN은 기본 0000이고, 이후 학생이 직접 바꿀 수 있어요." },
  { title: "4. 반 관리 화면에서 확인하기", body: "우측 상단(또는 하단 탭)의 '반 관리'에서 학생별 참여일수·시간·기록을 확인할 수 있어요.\n닉네임을 누르면 그 학생의 날짜별 기록을 보고, 필요하면 하나씩 삭제할 수 있어요.\nPIN을 잊은 학생은 여기서 초기화(0000)해줄 수 있어요." },
  { title: "5. 참여율·목표 시간 설정 바꾸기", body: "반 관리 화면에서 목표 참여율, 하루 읽기 목표 시간, 챌린지 기간(일수)을 언제든 수정할 수 있어요." },
  { title: "6. 새 챌린지 시작하기", body: "새 학기나 새 챌린지를 시작할 때 '새 챌린지 시작' 버튼을 누르면\n지금까지 키운 숲과 학생들의 독후감이 '지난 숲 앨범'에 저장되고, 모든 나무가 새싹부터 다시 자라요.\n앨범은 숲 화면 아래 '📚 지난 숲 앨범'에서 언제든 다시 볼 수 있어요." },
  { title: "7. 챌린지 일시정지하기", body: "시험기간처럼 며칠 쉬어야 할 때 '챌린지 일시정지' 버튼을 누르면\n그동안은 D-day가 늘어나지 않아요. 학생들은 원하면 계속 읽을 수 있고, 끝나면 '다시 진행하기'를 눌러주면 돼요." },
  { title: "8. 엑셀로 내려받기", body: "반 관리 화면에서 전체 기록을 엑셀 파일로 내려받아 보관하거나 학부모 안내에 활용할 수 있어요." },
];
const GUIDE_STUDENT = [
  { title: "1. 반 코드로 들어가기", body: "'학생으로 참여'에서 선생님이 알려준 반 코드를 입력하고 닉네임을 골라요.\n처음 로그인할 때 PIN은 0000이고, 이후 원하는 번호로 바꿀 수 있어요." },
  { title: "2. 오늘 읽을 책 정하기", body: "책 제목을 검색하거나, 책 표지를 사진으로 찍으면 자동으로 제목을 인식해줘요." },
  { title: "3. 읽기 시작하기", body: "'목표 시간 채우기'는 정해진 시간을 다 채우면 멈추지 않고 자유롭게 이어서 읽을 수 있고,\n다 읽었으면 '다 읽었어요'를 눌러서 마무리하면 돼요.\n읽는 동안 화면을 벗어나면 타이머가 멈춰요." },
  { title: "4. 오늘의 한 줄 남기기", body: "다 읽으면 마음에 남는 구절(사진으로 스캔 가능)과 느낀 점을 적어요. 읽은 페이지 수도 적으면 '다독왕' 기록에 쌓여요." },
  { title: "5. 우리 반 숲 구경하기", body: "친구들의 나무가 자라는 모습을 구경하고, 이모지로 서로 응원할 수 있어요.\n목표 시간보다 더 많이 읽으면(자유읽기 10분마다) 나무를 꾸밀 아이템도 받아요." },
  { title: "6. 배지·랭킹 확인하기", body: "'이주의 주인공'에서 개근, 다독왕, 완독왕 같은 배지를 확인할 수 있어요." },
];
// 자유롭게 읽기로 목표 시간을 넘겨 읽으면 10분마다 하나씩 받는 나무 꾸미기 악세서리
// (schema.sql의 v_catalog 배열과 반드시 항목이 같아야 함)
const ACCESSORY_CATALOG = {
  apple: { emoji: "🍎", name: "사과" },
  ribbon: { emoji: "🎀", name: "리본" },
  star: { emoji: "⭐", name: "별" },
  butterfly: { emoji: "🦋", name: "나비" },
  maple: { emoji: "🍁", name: "단풍잎" },
  crown: { emoji: "👑", name: "왕관" },
  balloon: { emoji: "🎈", name: "풍선" },
  rainbow: { emoji: "🌈", name: "무지개" },
  bell: { emoji: "🔔", name: "방울" },
  heart: { emoji: "💗", name: "하트" },
  sun: { emoji: "🌞", name: "햇님" },
  moon: { emoji: "🌙", name: "달님" },
  snowflake: { emoji: "❄️", name: "눈꽃" },
  blossom: { emoji: "🌸", name: "벚꽃" },
  ladybug: { emoji: "🐞", name: "무당벌레" },
  clover: { emoji: "🍀", name: "클로버" },
  acorn: { emoji: "🌰", name: "도토리" },
  bird: { emoji: "🐤", name: "작은 새" },
};
const MAX_EQUIPPED_ACCESSORIES = 4;
const ACCESSORY_SLOTS = [[-0.55, -0.15], [0.55, -0.15], [-0.35, 0.6], [0.35, 0.6]];

// 나무 표정 (개인 나무·공동 나무가 함께 씀)
function treeFace(cx, cy, k) {
  return (
    <g>
      <circle cx={cx - 10 * k} cy={cy + 4 * k} r={2.4 * k} fill={C.bloom} opacity="0.5" />
      <circle cx={cx + 10 * k} cy={cy + 4 * k} r={2.4 * k} fill={C.bloom} opacity="0.5" />
      <ellipse cx={cx - 6 * k} cy={cy - 1 * k} rx={1.5 * k} ry={2.1 * k} fill={C.face} />
      <ellipse cx={cx + 6 * k} cy={cy - 1 * k} rx={1.5 * k} ry={2.1 * k} fill={C.face} />
      <path d={`M ${cx - 3.4 * k} ${cy + 3.2 * k} Q ${cx} ${cy + 6 * k} ${cx + 3.4 * k} ${cy + 3.2 * k}`}
        stroke={C.face} strokeWidth={1.2 * k} fill="none" strokeLinecap="round" />
    </g>
  );
}
// 동그란 잎사귀 뭉치 캐노피 (개인 나무·공동 나무의 초·중반 단계가 함께 씀)
function fluffyCanopy(cy, R) {
  const bumps = [[50, cy - R * 0.62, R * 0.52], [50 - R * 0.6, cy - R * 0.18, R * 0.5],
    [50 + R * 0.6, cy - R * 0.18, R * 0.5], [50 - R * 0.34, cy - R * 0.55, R * 0.42], [50 + R * 0.34, cy - R * 0.55, R * 0.42]];
  return (
    <g>
      {bumps.map((b, i) => <circle key={"b" + i} cx={b[0]} cy={b[1]} r={b[2]} fill={C.leafD} />)}
      <ellipse cx="50" cy={cy} rx={R} ry={R * 0.94} fill={C.leafD} />
      <ellipse cx={50 - R * 0.28} cy={cy + R * 0.12} rx={R * 0.66} ry={R * 0.62} fill={C.leafM} />
      <ellipse cx={50 + R * 0.3} cy={cy + R * 0.08} rx={R * 0.58} ry={R * 0.55} fill={C.leafM} />
      <ellipse cx="50" cy={cy - R * 0.28} rx={R * 0.6} ry={R * 0.5} fill={C.leafL} />
    </g>
  );
}
// 꽃봉오리(닫힘)·활짝 핀 꽃(열림) — n송이만큼 그림
function drawFlowers(cy, R, open, n) {
  const spots = [[50, cy - R * 0.72], [50 - R * 0.72, cy - R * 0.1], [50 + R * 0.72, cy - R * 0.1],
    [50 - R * 0.42, cy + R * 0.5], [50 + R * 0.42, cy + R * 0.5], [50, cy + R * 0.66]];
  return spots.slice(0, n).map((s, i) => open ? (
    <g key={"f" + i}>
      {[0, 72, 144, 216, 288].map((a) => { const rad = (a * Math.PI) / 180;
        return <circle key={a} cx={s[0] + Math.cos(rad) * 2.6} cy={s[1] + Math.sin(rad) * 2.6} r={1.9} fill={C.bloom} />; })}
      <circle cx={s[0]} cy={s[1]} r={1.7} fill={C.bloomC} />
    </g>
  ) : <circle key={"f" + i} cx={s[0]} cy={s[1]} r={2.3} fill={C.bloom} opacity="0.9" />);
}

function Tree({ stage = 3, size = 120, communal = false, reading = false, accessories = [] }) {
  const w = size, h = size * 1.25;
  const canopyMap = { 2: [72, 16], 3: [60, 23], 4: [54, 28], 5: [50, 30] };
  const [cy, R] = canopyMap[stage] || canopyMap[3];
  const k = R / 23;
  const trunkTop = stage <= 1 ? 96 : stage === 2 ? 82 : cy + R * 0.7;
  // 악세서리는 나무가 다 자라기 전(씨앗·새싹 단계)에도 바로 눈에 보이도록,
  // 단계별로 알맞은 위치에 걸어줌 (기존엔 stage>=2에서만 보여서 초반엔 얻어도 안 보였음)
  const [accCy, accR] = stage <= 0 ? [90, 9] : stage === 1 ? [88, 12] : [cy, R];
  return (
    <svg viewBox="0 0 100 122" width={w} height={h} style={{ overflow: "visible", display: "block" }}>
      {communal && stage >= 4 && <circle cx="50" cy={cy} r={R + 18} fill={C.sun} opacity="0.13" />}
      {stage <= 0 && (<g>
        <ellipse cx="50" cy="108" rx="10" ry="6" fill={C.trunkDark} />
        <path d="M50 102 q4 -6 1 -11" stroke={C.leafD} strokeWidth="2.4" fill="none" strokeLinecap="round" />
        <circle cx="50" cy="90" r="3.2" fill={C.leafM} /></g>)}
      {stage === 1 && (<g>
        <rect x="48.3" y="90" width="3.4" height="22" rx="1.7" fill={C.leafD} />
        <ellipse cx="42" cy="88" rx="8" ry="5.5" fill={C.leafM} transform="rotate(-28 42 88)" />
        <ellipse cx="58" cy="88" rx="8" ry="5.5" fill={C.leafL} transform="rotate(28 58 88)" />
        {treeFace(50, 96, 0.8)}</g>)}
      {stage >= 2 && (<>
        <rect x={50 - 4} y={trunkTop} width="8" height={112 - trunkTop} rx="4" fill={communal ? C.trunkDark : C.trunk} />
        {fluffyCanopy(cy, R)}{stage >= 4 && drawFlowers(cy, R, stage === 5, stage === 5 ? (communal ? 6 : 5) : 3)}{treeFace(50, cy + 1, k)}
      </>)}
      {accessories.slice(0, MAX_EQUIPPED_ACCESSORIES).map((type, i) => {
        const info = ACCESSORY_CATALOG[type];
        if (!info) return null;
        const [dx, dy] = ACCESSORY_SLOTS[i];
        return <text key={type} x={50 + dx * accR} y={accCy + dy * accR} fontSize={Math.max(9, accR * 0.55)} textAnchor="middle" dominantBaseline="middle">{info.emoji}</text>;
      })}
      {reading && <g className="cs-drip"><path d="M50 20 q3.2 5 0 8.4 q-3.2 -3.4 0 -8.4 z" fill={C.water} /></g>}
    </svg>
  );
}

// 공용 나무 — 0~4단계는 개인 나무처럼 줄기부터 자라다가, 반 전체가 함께
// 목표를 채운 5단계("활짝 핀 꽃")에서만 특별히 크고 웅장한 3단 나무로 변신함
function CommunalTree({ size = 182, pct = 60, stage = 5 }) {
  const w = size, h = size * 1.35;

  if (stage <= 1) {
    return (
      <svg viewBox="0 0 100 132" width={w} height={h} style={{ overflow: "visible", display: "block" }}>
        {stage <= 0 && (<g>
          <ellipse cx="50" cy="122" rx="12" ry="6.5" fill={C.trunkDark} />
          <path d="M50 114 q4.4 -7 1 -13.5" stroke={C.leafD} strokeWidth="2.8" fill="none" strokeLinecap="round" />
          <circle cx="50" cy="99" r="3.8" fill={C.leafM} />
        </g>)}
        {stage === 1 && (<g>
          <rect x="46.5" y="100" width="7" height="24" rx="3.5" fill={C.leafD} />
          <ellipse cx="37" cy="98" rx="11" ry="7" fill={C.leafM} transform="rotate(-28 37 98)" />
          <ellipse cx="63" cy="98" rx="11" ry="7" fill={C.leafL} transform="rotate(28 63 98)" />
          {treeFace(50, 109, 1.1)}
        </g>)}
      </svg>
    );
  }

  if (stage <= 4) {
    // 개인 나무와 같은 방식(fluffyCanopy)으로, 단계가 오를수록 캐노피가 커짐
    const canopyMap = { 2: [96, 15], 3: [86, 21], 4: [78, 27] };
    const [cy, R] = canopyMap[stage];
    const k = R / 16;
    const trunkTop = cy + R * 0.75;
    return (
      <svg viewBox="0 0 100 132" width={w} height={h} style={{ overflow: "visible", display: "block" }}>
        <rect x="46.5" y={trunkTop} width="7" height={122 - trunkTop} rx="3.5" fill={C.trunkDark} />
        {fluffyCanopy(cy, R)}
        {stage === 4 && drawFlowers(cy, R, false, 3)}
        {treeFace(50, cy + 2, k)}
      </svg>
    );
  }

  // 5단계: 반 전체가 다 함께 완성한, 크고 웅장한 3단 캐노피 나무
  const nFruit = Math.min(7, Math.floor(pct / 13));
  const bigBloom = pct >= 90;
  const fruitSpots = [[26, 86], [40, 92], [60, 92], [74, 86], [33, 79], [67, 79], [50, 96]];
  const fCol = ["#F2857E", "#F7B750", "#F79FB5"];
  const flowerSpots = [[30, 44], [50, 30], [70, 44], [38, 58], [62, 58], [50, 50], [22, 56], [78, 56]];
  return (
    <svg viewBox="0 0 100 132" width={w} height={h} style={{ overflow: "visible", display: "block" }}>
      <circle cx="50" cy="56" r="52" fill={C.sun} opacity="0.15" />
      <circle cx="50" cy="56" r="38" fill={C.sun} opacity="0.11" />
      <path d="M41 121 Q39 96 44 76 L56 76 Q61 96 59 121 Z" fill={C.trunkDark} />
      <path d="M47 121 Q46 100 48 80 L51 80 L51 121 Z" fill="#6e4526" opacity="0.45" />
      <ellipse cx="41" cy="121" rx="9" ry="4" fill={C.trunkDark} />
      <ellipse cx="59" cy="121" rx="9" ry="4" fill={C.trunkDark} />
      {/* 3단 캐노피 (뒤 어두운 층) */}
      <ellipse cx="50" cy="72" rx="41" ry="27" fill={C.leafD} />
      <ellipse cx="50" cy="50" rx="33" ry="25" fill={C.leafD} />
      <ellipse cx="50" cy="31" rx="23" ry="19" fill={C.leafD} />
      {/* 앞 밝은 층 */}
      <ellipse cx="43" cy="75" rx="30" ry="20" fill={C.leafM} />
      <ellipse cx="59" cy="73" rx="27" ry="18" fill={C.leafM} />
      <ellipse cx="50" cy="52" rx="25" ry="19" fill={C.leafM} />
      <ellipse cx="42" cy="61" rx="16" ry="13" fill={C.leafL} opacity="0.9" />
      <ellipse cx="50" cy="33" rx="16" ry="13" fill={C.leafL} />
      <circle cx="33" cy="25" r="8" fill={C.leafM} />
      <circle cx="67" cy="27" r="9" fill={C.leafM} />
      {flowerSpots.slice(0, bigBloom ? 8 : 5).map((s, i) => (
        <g key={"fl" + i}>
          {[0, 72, 144, 216, 288].map((a) => { const r = (a * Math.PI) / 180;
            return <circle key={a} cx={s[0] + Math.cos(r) * 2.8} cy={s[1] + Math.sin(r) * 2.8} r={2} fill={C.bloom} />; })}
          <circle cx={s[0]} cy={s[1]} r="1.8" fill={C.bloomC} />
        </g>
      ))}
      {Array.from({ length: nFruit }).map((_, i) => { const s = fruitSpots[i]; return (
        <g key={"fr" + i}>
          <line x1={s[0]} y1={s[1] - 4} x2={s[0]} y2={s[1] - 1} stroke={C.leafD} strokeWidth="0.8" />
          <circle cx={s[0]} cy={s[1]} r="3" fill={fCol[i % 3]} />
          <circle cx={s[0] - 0.9} cy={s[1] - 0.9} r="0.9" fill="#fff" opacity="0.6" />
        </g>
      ); })}
      <g>
        <circle cx="37" cy="60" r="4.2" fill={C.bloom} opacity="0.45" />
        <circle cx="63" cy="60" r="4.2" fill={C.bloom} opacity="0.45" />
        <ellipse cx="44" cy="55" rx="2.3" ry="3.3" fill={C.face} />
        <ellipse cx="56" cy="55" rx="2.3" ry="3.3" fill={C.face} />
        <path d="M43.5 61 Q50 67.5 56.5 61" stroke={C.face} strokeWidth="1.9" fill="none" strokeLinecap="round" />
      </g>
      {bigBloom && [[16, 40], [84, 44], [50, 14]].map((s, i) => (
        <text key={"sp" + i} x={s[0]} y={s[1]} fontSize="7" textAnchor="middle">✨</text>
      ))}
    </svg>
  );
}

const CHEERS = ["❤️", "🔥", "👏", "🌟"];
function Cover({ title, cover, size = 46 }) {
  if (cover) {
    return (
      <img src={cover} alt="" width={size} height={size * 1.3} style={{ width: size, height: size * 1.3, borderRadius: 8,
        objectFit: "cover", flexShrink: 0, boxShadow: "0 2px 5px #0002" }} />
    );
  }
  const c = COVERS[(title?.length || 0) % COVERS.length];
  return (
    <div style={{ width: size, height: size * 1.3, borderRadius: 8, background: c, flexShrink: 0,
      display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 2px 5px #0002" }}>
      <span className="cs-jua" style={{ fontSize: size * 0.5, color: "#fff" }}>{title?.[0] || "?"}</span>
    </div>
  );
}

function BookCard({ book: b, selected, onChoose, onDetail }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 12, background: "#fff", borderRadius: 14,
      padding: 10, border: "1px solid #eee5d3" }}>
      <div onClick={onDetail} style={{ display: "flex", flex: 1, minWidth: 0, gap: 12, cursor: onDetail ? "pointer" : "default" }}>
        <Cover title={b.title} cover={b.cover} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="cs-jua" style={{ fontSize: 15.5, color: C.ink, lineHeight: 1.2 }}>{b.title}</div>
          <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 2 }}>
            {b.author}{b.publisher ? ` · ${b.publisher}` : ""}{b.price ? ` · ${b.price.toLocaleString()}원` : ""}
          </div>
          {b.contents && (
            <div style={{ fontSize: 11, color: "#a7a397", marginTop: 4, lineHeight: 1.4, display: "-webkit-box",
              WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{b.contents}</div>
          )}
          <button onClick={(e) => { e.stopPropagation(); onChoose(); }} className="cs-jua" style={{ border: "none", background: selected ? "#cbd8c3" : C.green,
            color: "#fff", borderRadius: 12, padding: "8px 13px", fontSize: 13, cursor: "pointer", marginTop: 8 }}>
            {selected ? "선택됨" : "이 책 읽기"}</button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [screen, setScreen] = useState("splash");
  const [enter, setEnter] = useState(false);
  const [tab, setTab] = useState("forest");
  // 3D 도서관·정원: 모든 학생에게 기본으로 켜짐. 주소에 ?lab3d=0 을 붙여 들어오면 그 기기에서만 예전 2D 화면(기억됨), ?lab3d=1 이면 다시 3D
  // (3D가 안 되는 기기는 화면을 열 때 자동으로 2D로 바뀜)
  const [lab3d, setLab3d] = useState(() => {
    try {
      const p = new URLSearchParams(window.location.search).get("lab3d");
      if (p === "1") localStorage.removeItem("saesak_lab3d");
      if (p === "0") localStorage.setItem("saesak_lab3d", "0");
      return localStorage.getItem("saesak_lab3d") !== "0";
    } catch { return true; }
  });
  // 정원 물주기(시험 기능): DB에 물주기 SQL이 적용돼 있고 이 기기에서 3D를 켰을 때만 true. 아니면 예전처럼 저장하면 바로 자람
  const [waterReady, setWaterReady] = useState(false);
  const [gardenOrder, setGardenOrder] = useState([]);   // 정원 화분 순서(학생 id, 가입한 순서)
  const waterReadyRef = useRef(false);
  useEffect(() => { waterReadyRef.current = waterReady; }, [waterReady]);

  // ── 역할·학급·학생 세션 ──
  const [role, setRole] = useState(null); // 'teacher' | 'student'
  const [classInfo, setClassInfo] = useState(null); // { id, name, code, start_date, goal_pct }
  const [studentInfo, setStudentInfo] = useState(null); // { id, nickname } — 선생님 함께 읽기를 켜면 선생님 독서 자리도 여기 들어감
  // 읽기·소감·물주기·꾸미기를 하는 사람: 학생, 또는 "선생님 함께 읽기"를 켠 선생님
  const isReader = !!studentInfo?.id && (role === "student" || role === "teacher");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [teacherForm, setTeacherForm] = useState({ name: "", password: "", goalPct: 80 });
  const [teacherAccountForm, setTeacherAccountForm] = useState({ username: getSavedTeacherUsername(), password: "", email: "" });
  const [rememberTeacherId, setRememberTeacherId] = useState(!!getSavedTeacherUsername());
  const [teacherAccountMode, setTeacherAccountMode] = useState("login"); // 'login' | 'signup'
  const [forgotForm, setForgotForm] = useState({ username: "", code: "", newPassword: "" });
  const [forgotStep, setForgotStep] = useState("request"); // 'request' | 'confirm'
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotMessage, setForgotMessage] = useState("");
  const [findIdEmail, setFindIdEmail] = useState("");
  const [findIdBusy, setFindIdBusy] = useState(false);
  const [findIdMessage, setFindIdMessage] = useState("");
  const [changePwForm, setChangePwForm] = useState({ oldPassword: "", newPassword: "" });
  const [changePwBusy, setChangePwBusy] = useState(false);
  const [changePwMessage, setChangePwMessage] = useState("");
  const [deleteClassConfirmName, setDeleteClassConfirmName] = useState("");
  const [viewingStudent, setViewingStudent] = useState(null); // { id, nick } — 학생별 기록 보기
  const [showGuide, setShowGuide] = useState(false);
  const [guideTab, setGuideTab] = useState("teacher");
  const [deleteClassBusy, setDeleteClassBusy] = useState(false);
  const [pinUnlockBusy, setPinUnlockBusy] = useState(false);
  const [pinUnlockError, setPinUnlockError] = useState("");
  const [changePinForm, setChangePinForm] = useState({ oldPin: "", newPin: "" });
  const [changePinBusy, setChangePinBusy] = useState(false);
  const [changePinMessage, setChangePinMessage] = useState("");
  const [accessoryCounts, setAccessoryCounts] = useState({});
  const [equippedAccessories, setEquippedAccessories] = useState([]);
  const [equipBusy, setEquipBusy] = useState(false);
  const [isBonusRead, setIsBonusRead] = useState(false);
  const [myClasses, setMyClasses] = useState([]);
  const [accountCreateMode, setAccountCreateMode] = useState(false);
  const [studentJoinForm, setStudentJoinForm] = useState({ code: "", nickname: "", pin: "" });
  const [createdClass, setCreatedClass] = useState(null);
  const [currentBook, setCurrentBook] = useState(null); // { id, title, author } | null
  const [myBook, setMyBook] = useState(null);
  const [myCompletedBooks, setMyCompletedBooks] = useState([]);
  const [doneToday, setDoneToday] = useState(false);
  const [reading, setReading] = useState(false);
  const [readMode, setReadMode] = useState("target"); // 'target' | 'free'
  const [sessionMinutes, setSessionMinutes] = useState(0);
  const [reflecting, setReflecting] = useState(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const ocrInputRef = useRef(null);
  const [ocrCropSrc, setOcrCropSrc] = useState(null); // 사진 미리보기 URL — 있으면 영역 선택 화면이 열림
  const [ocrCropFile, setOcrCropFile] = useState(null);
  const [ocrCropRect, setOcrCropRect] = useState(null); // {x0,y0,x1,y1} — 표시된 사진 기준 0~1 비율
  const ocrCropImgRef = useRef(null);
  const ocrDragRef = useRef(null);
  const [secs, setSecs] = useState(600);
  const [note, setNote] = useState("");
  const [quote, setQuote] = useState("");
  const [pageCount, setPageCount] = useState("");
  const [toast, setToast] = useState("");
  const [classProgress, setClassProgress] = useState({ joined_today: 0, total_students: 1, class_pct: 0 });
  const [bloomPulse, setBloomPulse] = useState(false);
  const [selected, setSelected] = useState(null);
  const [albums, setAlbums] = useState([]); // 지난 숲 앨범 (최신순)
  const [showAlbums, setShowAlbums] = useState(false);
  const [albumView, setAlbumView] = useState(null); // 앨범 목록에서 고른 숲
  const [albumTree, setAlbumTree] = useState(null); // 앨범 숲에서 누른 학생 나무
  const [showCommunalDetail, setShowCommunalDetail] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [bestsellers, setBestsellers] = useState([]);
  const [bestsellersLoading, setBestsellersLoading] = useState(false);
  const [bestsellersError, setBestsellersError] = useState("");
  const [bookDetail, setBookDetail] = useState(null);
  const [unlocked, setUnlocked] = useState(false);
  const [showTeacher, setShowTeacher] = useState(false);
  const [showFeelings, setShowFeelings] = useState(false);
  const [customChallengeDays, setCustomChallengeDays] = useState("");
  const [customTargetMinutes, setCustomTargetMinutes] = useState("");
  const [dateRangeStart, setDateRangeStart] = useState("");
  const [dateRangeEnd, setDateRangeEnd] = useState("");
  const [editingLog, setEditingLog] = useState(null); // { id, date, note, quote } — 기록 수정 중
  const [editNoteText, setEditNoteText] = useState("");
  const [editQuoteText, setEditQuoteText] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [pin, setPin] = useState("");
  const [myLog, setMyLog] = useState([]);
  // 목표 시간보다 더 읽은 시간(자유 읽기 + 보너스 더 읽기) — 누적과 오늘
  const extraTotal = myLog.reduce((a, l) => a + (l.extra || 0), 0);
  const extraToday = myLog.find((l) => l.log_date === todayKST())?.extra || 0;
  const [teacherLogs, setTeacherLogs] = useState([]);
  const [teacherRoster, setTeacherRoster] = useState([]);
  const [teacherCompletedCounts, setTeacherCompletedCounts] = useState({});
  const [classmates, setClassmates] = useState([]);
  const [badgeStats, setBadgeStats] = useState([]);
  const [classmatesError, setClassmatesError] = useState("");
  const goalPct = classInfo?.goal_pct ?? 80;
  const dailyTargetMinutes = classInfo?.daily_target_minutes ?? 10;
  const challengeDays = classInfo?.challenge_days ?? 30;
  // 학생 로그인이면 학생 id로, 선생님 체험 모드면 학급 id로 저장해서 어느 쪽이든 이어읽기가 되게 함
  const progressKey = studentInfo?.id || classInfo?.id || null;
  // 새 챌린지를 시작하면 그날부터의 기록만 지금 나무에 반영됨 (그 전 기록은 지난 숲 앨범으로 넘어감)
  const roundStart = albums[0]?.next_start_date || null;
  const myDays = myLog.filter((l) => l.watered !== false && (!roundStart || l.log_date >= roundStart)).length;
  // 아직 안 준 물: 지금 챌린지 기간의 기록 중 물을 안 준 것(오래된 것부터 줌)
  const unwatered = waterReady ? myLog.filter((l) => l.watered === false && (!classInfo?.start_date || l.log_date >= classInfo.start_date)) : [];
  const waterLeft = unwatered.length;
  const myStage = stageFromDays(myDays, challengeDays);
  const timerRef = useRef(null);
  const pageVisibleRef = useRef(true);
  const wakeLockRef = useRef(null);

  const refreshClassProgress = async (classId) => {
    try {
      const p = await getClassProgress(classId);
      setClassProgress(p);
    } catch { /* 참여율은 실패해도 화면은 계속 사용 가능 */ }
  };

  useEffect(() => {
    if (screen !== "main" || !classInfo?.id) return;
    refreshClassProgress(classInfo.id);
    if (isReader) {
      getTodayLog(studentInfo.id).then((l) => {
        setDoneToday(!!l);
        if (l) {
          clearPendingReflection(studentInfo.id);
        } else {
          const pending = getPendingReflection(studentInfo.id);
          if (pending) {
            setSessionMinutes(pending.minutes);
            setIsBonusRead(false);
            if (pending.note) setNote(pending.note);
            if (pending.quote) setQuote(pending.quote);
            if (pending.pages) setPageCount(String(pending.pages));
            setReflecting(true);
          }
        }
      }).catch(() => {});
      getMyLogs(studentInfo.id).then((logs) => {
        if (!waterReadyRef.current) setMyLog(logs.map(mapLog));
      }).catch(() => {});
      getCurrentBook(studentInfo.id).then((b) => { setCurrentBook(b); setMyBook(b?.title ?? null); }).catch(() => {});
      getCompletedBooks(studentInfo.id).then(setMyCompletedBooks).catch(() => {});
      getMyAccessories(studentInfo.id).then(({ counts, equipped }) => {
        setAccessoryCounts(counts); setEquippedAccessories(equipped);
      }).catch(() => {});
    }
    if (role === "teacher" && classInfo?.id) {
      getClassLogsForTeacher(classInfo.id).then(setTeacherLogs).catch(() => {});
      getClassRoster(classInfo.id).then((roster) => {
        roster = roster.filter((st) => !st.is_teacher);   // 반 관리 학생 목록에는 선생님 자리를 넣지 않음
        setTeacherRoster(roster);
        const ids = roster.map((s) => s.id);
        getClassCompletedBookCounts(ids).then(setTeacherCompletedCounts).catch(() => {});
      }).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, role, classInfo?.id, studentInfo?.id]);

  // 캐릭터 꾸미기(성별·머리·옷): 기기에 먼저 저장하고, 서버(supabase/avatar_dress.sql 적용 시)에도 저장해 다른 기기에서도 같은 모습
  const [myDress, setMyDress] = useState(null);
  const [dressReady, setDressReady] = useState(false);   // 서버 확인까지 끝났는지(처음 꾸미기 창을 띄울지 정할 때 씀)
  const dressKeyLS = studentInfo?.id ? `saesak_dress_${studentInfo.id}` : null;
  useEffect(() => {
    if (screen !== "main" || !isReader) { setMyDress(null); setDressReady(false); return; }
    let local = null;
    try { local = JSON.parse(localStorage.getItem(`saesak_dress_${studentInfo.id}`) || "null"); } catch { /* 무시 */ }
    setMyDress(local); setDressReady(false);
    let alive = true;
    getMyAvatar(studentInfo.id).then((d) => {
      if (!alive) return;
      if (d) { setMyDress(d); try { localStorage.setItem(`saesak_dress_${studentInfo.id}`, JSON.stringify(d)); } catch { /* 무시 */ } }
      else if (local) saveMyAvatar(local).catch(() => {});     // 기기에만 있던 것을 서버에도 올림
      setDressReady(true);
    }).catch(() => { if (alive) setDressReady(true); });
    return () => { alive = false; };
  }, [screen, role, studentInfo?.id]);
  // 내 화단 꾸미기(supabase/garden_decor.sql): 가진 소품 개수와 화분 둘레 3자리
  const [myDecor, setMyDecor] = useState(null);
  useEffect(() => {
    if (screen !== "main" || !isReader) { setMyDecor(null); return; }
    let alive = true;
    const load = () => getMyDecor(studentInfo.id).then((d) => { if (alive) setMyDecor(d); }).catch(() => {});
    load(); const t = setInterval(load, 60000);   // 읽고 나서 받은 소품이 보이도록 가끔 다시 불러옴
    return () => { alive = false; clearInterval(t); };
  }, [screen, isReader, studentInfo?.id, doneToday]);
  const saveDecor = async (items) => {
    await saveMyDecor(items);
    setMyDecor((d) => ({ ...(d || { counts: {} }), placed: items }));
  };
  const saveDress = async (d) => {
    setMyDress(d);
    try { if (dressKeyLS) localStorage.setItem(dressKeyLS, JSON.stringify(d)); } catch { /* 무시 */ }
    try { await saveMyAvatar(d); return true; } catch { return false; }   // 서버 저장 실패(SQL 적용 전 등)여도 이 기기에는 저장됨
  };

  // 선생님 함께 읽기(반 관리에서 켜고 끔, supabase/teacher_reader.sql): 켜져 있으면 선생님 독서 자리를 studentInfo 로 써서 학생과 똑같이 읽음
  const [teacherReads, setTeacherReadsFlag] = useState(null);   // null: 기능 없음(SQL 적용 전)·확인 중
  const [teacherReadsBusy, setTeacherReadsBusy] = useState(false);
  useEffect(() => {
    if (screen !== "main" || !classInfo?.id) { setTeacherReadsFlag(null); return; }
    let alive = true;
    getTeacherReads(classInfo.id).then(async (on) => {
      if (!alive) return;
      setTeacherReadsFlag(on);
      if (role !== "teacher") return;     // 학생은 선생님 나무를 보일지만 알면 됨
      if (on) {
        try { const r = await teacherReaderEnter(classInfo.id); if (alive && r) setStudentInfo({ id: r.id, nickname: r.nickname, isTeacher: true }); }
        catch { /* 연결 실패 시 예전처럼 반 관리만 */ }
      } else setStudentInfo(null);
    }).catch(() => {});
    return () => { alive = false; };
  }, [screen, role, classInfo?.id]);
  const toggleTeacherReads = async (on) => {
    if (!classInfo?.id || teacherReadsBusy) return;
    setTeacherReadsBusy(true);
    try {
      await setTeacherReads(classInfo.id, on); setTeacherReadsFlag(on);
      if (on) {
        const r = await teacherReaderEnter(classInfo.id);
        if (r) setStudentInfo({ id: r.id, nickname: r.nickname, isTeacher: true });
        showToast("선생님도 함께 읽어요! 정원 가운데에 '선생님 나무'가 생겨요 🌱");
      } else { setStudentInfo(null); showToast("선생님 함께 읽기를 껐어요. 기록은 그대로 남아 있어요."); }
    } catch (e) { showToast(e?.message || "바꾸지 못했어요. 다시 시도해 주세요."); }
    finally { setTeacherReadsBusy(false); }
  };

  // 2D 화면(3D가 안 되는 기기·?lab3d=0)에는 정원 물주기 버튼이 없음 → 3D에서 저장해 두고 아직 안 준 물이 있으면 자동으로 줘서 나무가 자라게 함
  useEffect(() => {
    if (screen !== "main" || lab3d || !isReader) return;
    let alive = true;
    probeWatering().then((ok) => (ok ? waterTree(null) : 0)).then((n) => {
      if (!alive || !n) return;
      getMyLogs(studentInfo.id).then((logs) => { if (alive) setMyLog(logs.map(mapLog)); }).catch(() => {});
      if (classInfo?.id) refreshClassmates(classInfo.id, studentInfo.id);
    }).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, lab3d, role, studentInfo?.id]);

  useEffect(() => {
    if (screen !== "main" || !lab3d || !isReader) { setWaterReady(false); return; }
    let alive = true;
    probeWatering().then((ok) => {
      if (!alive || !ok) return;
      setWaterReady(true); waterReadyRef.current = true;
      getMyLogs(studentInfo.id, true).then((logs) => { if (alive) setMyLog(logs.map(mapLog)); }).catch(() => {});
    }).catch(() => {});
    return () => { alive = false; };
  }, [screen, lab3d, role, studentInfo?.id]);

  // 화면을 계속 켜둔 채로(또는 백그라운드에 있다가 다시 열었을 때) 자정을 넘기면
  // "오늘의 반 목표"·오늘 완료 여부·D-day가 그대로 멈춰있던 문제 — 날짜가 바뀐 걸
  // 감지하면 새로 불러옴. 백그라운드 탭에서는 setInterval이 멈출 수 있어서,
  // 앱을 다시 열 때(visibilitychange)도 똑같이 확인함
  const lastDateRef = useRef(todayKST());
  useEffect(() => {
    if (screen !== "main" || !classInfo?.id) return;
    const checkDateRollover = () => {
      const today = todayKST();
      if (today === lastDateRef.current) return;
      lastDateRef.current = today;
      refreshClassProgress(classInfo.id);
      if (isReader) {
        getTodayLog(studentInfo.id).then((l) => setDoneToday(!!l)).catch(() => {});
      }
    };
    const t = setInterval(checkDateRollover, 60000);
    const handleVisible = () => { if (document.visibilityState === "visible") checkDateRollover(); };
    document.addEventListener("visibilitychange", handleVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", handleVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, classInfo?.id, role, studentInfo?.id]);

  // 반 관리 화면의 "시작일~종료일로 직접 정하기"에 현재 설정된 기간을 기본값으로 채워둠
  useEffect(() => {
    if (!classInfo?.start_date || !classInfo?.challenge_days) return;
    setDateRangeStart(classInfo.start_date);
    setDateRangeEnd(addDaysToDateString(classInfo.start_date, classInfo.challenge_days - 1));
  }, [classInfo?.start_date, classInfo?.challenge_days]);

  const classmatesRef = useRef([]);
  useEffect(() => { classmatesRef.current = classmates; }, [classmates]);

  const checkNewCheers = async () => {
    if (!isReader) return;
    try {
      const sinceIso = getCheersSeenAt(studentInfo.id);
      if (!sinceIso) {
        // 이 기능을 처음 쓰는 경우, 이미 쌓여있던 응원은 알림 없이 넘어가고 지금부터로 기준을 잡음
        setCheersSeenAt(studentInfo.id, new Date().toISOString());
        return;
      }
      const received = await getCheersReceivedSince(studentInfo.id, sinceIso);
      if (received.length > 0) {
        const names = [...new Set(received.map((c) => classmatesRef.current.find((m) => m.id === c.from_student_id)?.nick || "친구"))];
        const emojis = received.map((c) => c.emoji).join(" ");
        const nameText = names.length === 1 ? `${names[0]}님이` : `${names[0]}님 외 ${names.length - 1}명이`;
        showToast(`${nameText} 나를 응원했어요! ${emojis}`);
      }
      setCheersSeenAt(studentInfo.id, new Date().toISOString());
    } catch { /* 응원 알림은 실패해도 무시하고 계속 사용 가능 */ }
  };

  useEffect(() => {
    if (screen !== "main" || !isReader) return;
    checkNewCheers();
    const interval = setInterval(checkNewCheers, 30000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, role, studentInfo?.id]);

  const refreshClassmates = async (classId, myStudentId) => {
    getTeacherReads(classId).then((v) => { if (v !== null) setTeacherReadsFlag(v); }).catch(() => {});   // 선생님이 켜고 끄면 학생 화면에도 반영
    try {
      const roster = await getClassRoster(classId);
      const allIds = roster.map((s) => s.id);
      // 정원 화분 순서(가입 순서). 선생님 자리는 화분 대신 가운데 '선생님 나무' 자리에 따로 그림
      setGardenOrder([...roster].filter((s) => !s.is_teacher).sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")) || String(a.id).localeCompare(String(b.id))).map((s) => s.id));
      const others = roster.filter((s) => s.id !== myStudentId);
      const otherIds = others.map((s) => s.id);
      const [books, sessions, completedCounts, cheerCounts, readDays] = await Promise.all([
        getClassCurrentBooks(otherIds),
        getClassReadingSessions(otherIds),
        getClassCompletedBookCounts(allIds),
        getClassCheersSentCounts(allIds),
        // 읽은 날 수(개근 배지용): 물주기를 쓰는 경우에만. 실패하면 예전처럼 나무 일수를 씀
        waterReady ? getClassReadDays(classId).catch(() => null) : Promise.resolve(null),
      ]);
      setClassmatesError("");
      setClassmates(
        others.map((s) => ({
          id: s.id,
          nick: s.nickname,
          teacher: !!s.is_teacher,
          deco: s.decor_placed || null,
          book: books[s.id] || "아직 책을 안 골랐어요",
          stage: stageFromDays(s.total_days, challengeDays),
          totalDays: s.total_days,
          reading: !!sessions[s.id],
          completedBooks: completedCounts[s.id] || 0,
          accessories: s.equipped_accessories || [],
        }))
      );
      setBadgeStats(   // 랭킹·배지는 학생만(선생님 자리는 뺌)
        roster.filter((s) => !s.is_teacher).map((s) => ({
          id: s.id,
          nick: s.nickname,
          totalDays: s.total_days,
          attendDays: readDays?.[s.id] ?? s.total_days,
          communalMinutes: s.communal_minutes || 0,
          totalPages: s.total_pages || 0,
          completedBooks: completedCounts[s.id] || 0,
          cheersSent: cheerCounts[s.id] || 0,
        }))
      );
    } catch (e) {
      setClassmatesError(e?.message || e?.error_description || JSON.stringify(e) || "알 수 없는 오류");
    }
  };

  const refreshAlbums = (classId) => {
    // 앨범 표/함수가 아직 DB에 없더라도 앱은 그대로 동작하도록 실패는 조용히 무시
    getForestAlbums(classId).then(setAlbums).catch(() => setAlbums([]));
  };

  useEffect(() => {
    if (screen !== "main" || !classInfo?.id) return;
    refreshAlbums(classInfo.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, classInfo?.id, classInfo?.start_date]);

  useEffect(() => {
    if (screen !== "main" || (tab !== "forest" && tab !== "rank") || !classInfo?.id) return;
    refreshClassmates(classInfo.id, studentInfo?.id);
    const t = setInterval(() => refreshClassmates(classInfo.id, studentInfo?.id), 12000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, tab, role, classInfo?.id, studentInfo?.id, waterReady]);

  useEffect(() => {
    if (tab !== "search") return;
    if (!query.trim()) { setResults([]); setSearchError(""); return; }
    setSearching(true);
    setSearchError("");
    const t = setTimeout(() => {
      searchBooks(query.trim())
        .then((books) => setResults(books))
        .catch(() => setSearchError("검색에 실패했어요. 잠시 후 다시 시도해주세요."))
        .finally(() => setSearching(false));
    }, 400);
    return () => clearTimeout(t);
  }, [query, tab]);

  useEffect(() => {
    if (tab !== "search" || bestsellers.length > 0 || bestsellersLoading) return;
    setBestsellersLoading(true);
    setBestsellersError("");
    getBestsellers()
      .then(setBestsellers)
      .catch(() => setBestsellersError("베스트셀러를 불러오지 못했어요."))
      .finally(() => setBestsellersLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const chooseBook = async (b) => {
    if (isReader) {
      try {
        const book = await apiStartBook(studentInfo.id, { title: b.title, author: b.author, coverUrl: b.cover });
        setCurrentBook(book);
      } catch (e) {
        if (isLinkLostError(e) && role === "student") { await relinkNeeded(); return; }
        showToast(isLinkLostError(e) ? "책을 등록하지 못했어요. 앱을 새로고침해 주세요." : (e.message || "책 등록에 실패했어요."));
        return;
      }
    }
    setMyBook(b.title);
    showToast(`'${b.title}'을(를) 내 책으로 골랐어요 📖`);
    setTab("read");
  };

  useEffect(() => {
    if (screen !== "splash") return;
    const t1 = setTimeout(() => setEnter(true), 2600);
    return () => clearTimeout(t1);
  }, [screen]);

  // 체험판: 고른 역할로 예시 반에 바로 들어감
  const startDemo = (r) => {
    const s = demoSession(r);
    setSession(s);
    setRole(r);
    setClassInfo(s.classInfo);
    setStudentInfo(s.studentInfo || null);
    setScreen("main");
    setTimeout(() => showToast(r === "teacher" ? "체험판 선생님 화면이에요. '반 관리'를 눌러 보세요 👩‍🏫" : "체험판이에요! 도서관에서 1분 읽고 기록해 보세요 📖"), 1200);
  };

  const proceedFromSplash = async () => {
    const saved = getSession();
    if (saved && saved.role === "teacher" && saved.classInfo) {
      setRole("teacher");
      setClassInfo(saved.classInfo);
      setScreen("main");
      getClassById(saved.classInfo.id).then(setClassInfo).catch(() => {});
      return;
    }
    if (saved && saved.role === "student" && saved.classInfo && saved.studentInfo) {
      setRole("student");
      setClassInfo(saved.classInfo);
      setStudentInfo(saved.studentInfo);
      setScreen("main");
      getClassById(saved.classInfo.id).then(setClassInfo).catch(() => {});
      return;
    }
    setScreen("role");
  };

  const routeAfterAccountLogin = async () => {
    const classes = await getMyClasses();
    setMyClasses(classes);
    setRole("teacher");
    if (classes.length === 0) {
      setAccountCreateMode(true);
      setScreen("teacher-create");
    } else {
      setScreen("teacher-classes");
    }
  };

  const handleTeacherAccountSubmit = async () => {
    setAuthError("");
    if (!teacherAccountForm.username.trim() || teacherAccountForm.password.length < 4) {
      setAuthError("아이디와 4자리 이상 비밀번호를 입력해주세요.");
      return;
    }
    setAuthBusy(true);
    try {
      if (teacherAccountMode === "signup") {
        await teacherSignUp({ username: teacherAccountForm.username, password: teacherAccountForm.password, email: teacherAccountForm.email });
      } else {
        await teacherSignIn({ username: teacherAccountForm.username, password: teacherAccountForm.password });
      }
      if (rememberTeacherId) setSavedTeacherUsername(teacherAccountForm.username.trim());
      else clearSavedTeacherUsername();
      await routeAfterAccountLogin();
    } catch (e) {
      setAuthError(e.message || "처리에 실패했어요.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRequestFindId = async () => {
    setFindIdMessage("");
    if (!findIdEmail.trim()) { setFindIdMessage("이메일을 입력해주세요."); return; }
    setFindIdBusy(true);
    try {
      await requestUsernameReminder(findIdEmail.trim());
      setFindIdMessage("가입할 때 등록한 이메일이면, 그 이메일로 가입된 아이디를 보내드렸어요. 메일함(스팸함도)을 확인해주세요.");
    } catch (e) {
      setFindIdMessage(e.message || "요청에 실패했어요.");
    } finally {
      setFindIdBusy(false);
    }
  };

  const handleRequestReset = async () => {
    setForgotMessage("");
    if (!forgotForm.username.trim()) { setForgotMessage("아이디를 입력해주세요."); return; }
    setForgotBusy(true);
    try {
      await requestPasswordReset(forgotForm.username.trim());
      setForgotStep("confirm");
      setForgotMessage("가입할 때 등록한 이메일이 있다면, 인증코드를 보냈어요. 메일함(스팸함도)을 확인해주세요.");
    } catch (e) {
      setForgotMessage(e.message || "요청에 실패했어요.");
    } finally {
      setForgotBusy(false);
    }
  };

  const handleConfirmReset = async () => {
    setForgotMessage("");
    if (!forgotForm.code.trim() || forgotForm.newPassword.length < 4) {
      setForgotMessage("인증코드와 4자리 이상 새 비밀번호를 입력해주세요.");
      return;
    }
    setForgotBusy(true);
    try {
      await resetTeacherPassword({ username: forgotForm.username, code: forgotForm.code, newPassword: forgotForm.newPassword });
      setForgotStep("request");
      setForgotForm({ username: "", code: "", newPassword: "" });
      setTeacherAccountMode("login");
      setAuthError("");
      setScreen("teacher-account");
      showToast("비밀번호가 바뀌었어요! 새 비밀번호로 로그인해주세요 🔑");
    } catch (e) {
      setForgotMessage(e.message || "재설정에 실패했어요.");
    } finally {
      setForgotBusy(false);
    }
  };

  const handleSelectMyClass = (cls) => {
    setClassInfo(cls);
    setSession({ role: "teacher", classInfo: cls });
    setScreen("main");
  };

  const handleCreateClass = async () => {
    setAuthError("");
    if (!teacherForm.name.trim() || (!accountCreateMode && teacherForm.password.length < 4)) {
      setAuthError(accountCreateMode ? "학급 이름을 입력해주세요." : "학급 이름과 4자리 이상 비밀번호를 입력해주세요.");
      return;
    }
    setAuthBusy(true);
    try {
      const today = todayKST();
      const created = accountCreateMode
        ? await createClassForAccount({ name: teacherForm.name.trim(), startDate: today, goalPct: teacherForm.goalPct })
        : await createClass({
            name: teacherForm.name.trim(),
            adminPassword: teacherForm.password,
            startDate: today,
            goalPct: teacherForm.goalPct,
          });
      const cls = await getClassById(created.id);
      setCreatedClass(cls);
      setRole("teacher");
      setClassInfo(cls);
      setSession({ role: "teacher", classInfo: cls });
      setScreen("teacher-code");
    } catch (e) {
      setAuthError(e.message || "학급을 만들지 못했어요. 다시 시도해주세요.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleStudentJoin = async () => {
    setAuthError("");
    if (!studentJoinForm.code.trim() || !studentJoinForm.nickname.trim() || studentJoinForm.pin.length !== 4) {
      setAuthError("학급 코드, 닉네임, PIN 4자리를 모두 입력해주세요.");
      return;
    }
    setAuthBusy(true);
    try {
      const student = await studentLogin({
        classCode: studentJoinForm.code.trim(),
        nickname: studentJoinForm.nickname.trim(),
        pin: studentJoinForm.pin,
      });
      const cls = await getClassById(student.class_id);
      setRole("student");
      setClassInfo(cls);
      setStudentInfo({ id: student.id, nickname: student.nickname });
      setSession({ role: "student", classInfo: cls, studentInfo: { id: student.id, nickname: student.nickname } });
      setScreen("main");
    } catch (e) {
      setAuthError(e.message || "참여에 실패했어요. 코드와 PIN을 확인해주세요.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    await apiLogout();
    clearSession();
    setRole(null);
    setClassInfo(null);
    setStudentInfo(null);
    setShowTeacher(false);
    setScreen("role");
  };

  // 같은 닉네임으로 다른 기기(학교 크롬북 등)에서 로그인하면 이 기기의 연결이 풀림 → 영어 오류 대신 다시 로그인 화면으로 안내
  const relinkNeeded = async () => {
    const code = classInfo?.code || "", nickname = studentInfo?.nickname || "";
    await handleLogout();
    setStudentJoinForm({ code, nickname, pin: "" });
    setAuthError("다른 기기에서 같은 닉네임으로 로그인해서 이 기기 연결이 풀렸어요. PIN만 넣고 다시 참여하면 그대로 이어져요! (기록은 모두 남아 있어요)");
    setScreen("student-join");
  };
  useEffect(() => {
    if (screen !== "main" || role !== "student" || !studentInfo?.id) return;
    let alive = true;
    const check = () => {
      if (document.visibilityState === "hidden") return;
      isStillLinked(studentInfo.id).then((ok) => { if (alive && ok === false) relinkNeeded(); }).catch(() => { /* 인터넷 문제면 다음에 다시 확인 */ });
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => { alive = false; document.removeEventListener("visibilitychange", check); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, role, studentInfo?.id]);

  const syncReadingSession = (isReading) => {
    if (isReader) {
      setReadingSession(studentInfo.id, isReading).catch(() => {});
    }
  };

  // 읽는 동안 화면이 자동으로 꺼지거나 어두워지지 않게 붙잡아둠 (지원 안 하는 기기는 그냥 무시)
  const requestWakeLock = async () => {
    try {
      if ("wakeLock" in navigator) {
        wakeLockRef.current = await navigator.wakeLock.request("screen");
      }
    } catch { /* 지원하지 않거나 실패해도 타이머 자체는 정상 동작 */ }
  };

  useEffect(() => {
    if (!reading) {
      wakeLockRef.current?.release().catch(() => {});
      wakeLockRef.current = null;
      return;
    }
    requestWakeLock();
    return () => {
      wakeLockRef.current?.release().catch(() => {});
      wakeLockRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reading]);

  // 화면(탭)을 벗어나면 물주기가 멈추도록 하는 심리적 장치 (강제 차단은 아님)
  useEffect(() => {
    const handleVisibility = () => {
      const wasHidden = !pageVisibleRef.current;
      pageVisibleRef.current = document.visibilityState === "visible";
      if (pageVisibleRef.current && wasHidden && reading) {
        showToast("다시 돌아오셨네요! 화면을 벗어나 있는 동안엔 타이머가 멈춰있었어요 📖");
        requestWakeLock(); // 화면이 꺼졌다 켜지면 붙잡아둔 게 풀리므로 다시 요청함
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reading]);

  useEffect(() => {
    if (!reading) return;
    timerRef.current = setInterval(() => {
      if (!pageVisibleRef.current) return; // 화면을 벗어난 동안엔 시간이 흐르지 않음
      setSecs((s) => {
        if (readMode === "target" && s <= 1) {
          // 목표 시간을 다 채워도 억지로 끝내지 않고, 그대로 자유롭게 이어서 읽을 수 있게 함
          // (다 읽었으면 그때 '다 읽었어요'를 눌러서 느낀점을 남기면 됨)
          const next = dailyTargetMinutes * 60;
          setReadMode("free");
          showToast("목표 시간을 다 채웠어요! 계속 읽어도 되고, 그만 읽으려면 '다 읽었어요'를 눌러주세요 🌱");
          if (progressKey) setReadingProgress(progressKey, { mode: "free", secs: next });
          return next;
        }
        const next = readMode === "free" ? s + 1 : s - 1;
        if (progressKey) setReadingProgress(progressKey, { mode: isBonusRead ? "bonus" : readMode, secs: next });
        return next;
      });
    }, 1000);
    return () => clearInterval(timerRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reading, readMode]);

  // 읽는 동안 주기적으로 "아직 읽는 중"이라는 신호를 보냄. 폰이 꺼지거나 앱이
  // 강제 종료되면 이 신호가 끊기고, 친구들 화면에서는 일정 시간 뒤 자동으로
  // "독서중" 표시가 사라짐 (getClassReadingSessions의 오래된 기록 제외 로직과 한 쌍)
  useEffect(() => {
    if (!reading) return;
    const heartbeat = setInterval(() => {
      if (pageVisibleRef.current) syncReadingSession(true);
    }, 25000);
    return () => clearInterval(heartbeat);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reading]);

  const showToast = (m) => { setToast(m); setTimeout(() => setToast(""), 2600); };

  // 오늘 멈춰둔 기록이 몇 초째까지 읽었는지 (목표/자유 어느 쪽으로 멈췄든 "읽은 시간"으로 통일)
  // 보너스 읽기와 오늘 목표 읽기는 서로 섞이지 않도록 따로 봄
  const getResumeElapsed = (bonus) => {
    const saved = progressKey ? getReadingProgress(progressKey) : null;
    if (!saved) return 0;
    if (bonus ? saved.mode !== "bonus" : saved.mode === "bonus") return 0;
    // 보너스 읽기는 이미 오늘 목표를 채운 뒤라 doneToday가 true인 게 정상이라, 그 경우엔 막지 않음
    if (!bonus && doneToday) return 0;
    const elapsed = saved.mode === "target" ? dailyTargetMinutes * 60 - saved.secs : saved.secs;
    return Math.max(0, elapsed);
  };

  const startReading = (mode, bonus = false) => {
    setIsBonusRead(bonus);
    const elapsed = getResumeElapsed(bonus);
    // 목표 읽기를 눌렀어도 이미 목표 시간을 넘게 읽어둔 상태면 자유 읽기로 이어감
    // (목표를 채우면 자동으로 자유 읽기로 바뀌므로, 멈췄다 다시 와도 같은 상태로 이어져야 함)
    const nextMode = mode === "target" && elapsed >= dailyTargetMinutes * 60 ? "free" : mode;
    const nextSecs = nextMode === "target" ? dailyTargetMinutes * 60 - elapsed : elapsed;
    setReadMode(nextMode);
    setSecs(nextSecs);
    setReading(true);
    syncReadingSession(true);
    if (progressKey) setReadingProgress(progressKey, { mode: bonus ? "bonus" : nextMode, secs: nextSecs });
    if (elapsed > 0) {
      showToast(`아까 멈춘 곳부터 이어서 읽어요 (${Math.floor(elapsed / 60)}분 읽음) ⏱️`);
    }
  };

  const submitBonus = async (minutes) => {
    if (!isReader) {
      showToast("선생님 계정에서는 기록이 저장되지 않아요 (체험용)");
      return;
    }
    try {
      const got = await addBonusReading(minutes);
      const earned = got ?? Math.floor(minutes / 10);     // 서버가 알려 준 실제 개수(예전 서버면 어림값)
      showToast(`우리 반 나무에 ${minutes}분 더 기여했어요! 🌱💧${earned > 0 ? ` (악세서리 ${earned}개 획득 🎁)` : ""}`);
      if (classInfo?.id) refreshClassProgress(classInfo.id);
      getMyAccessories(studentInfo.id).then(({ counts, equipped }) => {
        setAccessoryCounts(counts); setEquippedAccessories(equipped);
      }).catch(() => {});
      getMyLogs(studentInfo.id, waterReady).then((logs) => {
        setMyLog(logs.map(mapLog));
      }).catch(() => {});
    } catch (e) {
      showToast(e.message || "저장에 실패했어요.");
    }
  };

  // 목표 시간을 다 채워야만 느낀점 화면으로 넘어갈 수 있어서, 이 버튼은
  // "자유롭게 읽기"에서 목표 시간(dailyTargetMinutes) 이상(보너스 읽기는 10분 이상) 읽었을 때만 쓸 수 있음
  const finishManual = () => {
    const minRequired = isBonusRead ? 600 : dailyTargetMinutes * 60;
    if (readMode === "free" && secs < minRequired) return;
    clearInterval(timerRef.current);
    setReading(false);
    syncReadingSession(false);
    if (progressKey) clearReadingProgress(progressKey);
    const minutesRead = Math.max(1, Math.round(secs / 60));
    if (isBonusRead) {
      setIsBonusRead(false);
      submitBonus(minutesRead);
    } else {
      setSessionMinutes(minutesRead);
      setReflecting(true);
      if (studentInfo?.id) setPendingReflection(studentInfo.id, { minutes: minutesRead });
    }
  };

  // 잠깐 멈추기: 읽던 시간을 저장해 두고 타이머를 닫음 (나중에 이어서 읽기 가능)
  const pauseReading = () => {
    clearInterval(timerRef.current); setReading(false); syncReadingSession(false);
    if (progressKey) setReadingProgress(progressKey, { mode: isBonusRead ? "bonus" : readMode, secs });
    showToast(readMode === "target"
      ? `잠깐 멈췄어요. 다음에 이어서 읽으면 남은 ${Math.ceil(secs / 60)}분부터 시작해요 ⏱️`
      : `잠깐 멈췄어요. 다음에 이어서 읽으면 ${Math.floor(secs / 60)}분부터 이어서 시작해요 ⏱️`);
  };

  // 정원에서 물 주기: all 이 true 면 남은 물 전부, 아니면 가장 오래된 물 1번. 서버가 확인해 준 횟수만큼만 나무가 자람
  const handleWater = async (all) => {
    if (!waterReady || unwatered.length === 0) return 0;
    const oldest = unwatered[unwatered.length - 1];
    const ids = new Set(all ? unwatered.map((l) => l.id) : [oldest.id]);
    const before = myStage;
    const n = await waterTree(all ? null : oldest.id);
    if (n > 0) {
      setMyLog((list) => list.map((l) => (ids.has(l.id) ? { ...l, watered: true } : l)));
      const after = stageFromDays(myDays + n, challengeDays);
      showToast(after > before ? `물을 줬어요! 나무가 "${STAGE_NAME[after]}" 단계로 자랐어요 🎉` : `물을 ${n}번 줬어요! 나무가 쑥쑥 자라요 🌱💧`);
    }
    return n;
  };

  const handleCompleteBook = async () => {
    if (!currentBook?.id || !isReader) return;
    try {
      await markBookCompleted(currentBook.id);
      const finishedTitle = currentBook.title;
      setMyCompletedBooks((list) => [{ ...currentBook, completed_at: new Date().toISOString() }, ...list]);
      setCurrentBook(null);
      setMyBook(null);
      showToast(`'${finishedTitle}'을(를) 다 읽었어요! 열매가 열렸어요 🍎`);
    } catch (e) {
      showToast(e.message || "완독 처리에 실패했어요.");
    }
  };

  const runOcr = async (fileOrBlob) => {
    setOcrBusy(true);
    let worker;
    try {
      const { default: Tesseract } = await import("tesseract.js");
      const processed = await preprocessImageForOcr(fileOrBlob);
      worker = await Tesseract.createWorker("kor+eng");
      // 사진 한 장 전체가 아니라 한 문단(구절)만 찍는 상황이라, 이 모드가 인식률이 더 좋음
      await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.SINGLE_BLOCK });
      const { data } = await worker.recognize(processed);
      const text = (data?.text || "").trim();
      // 글자가 없는 빈 부분을 찍으면 확신도(confidence)가 낮은 잡음성 텍스트가 나오는
      // 경우가 많아서, 확신도가 너무 낮거나 실제 글자(한글/영문)가 거의 없으면 걸러냄
      const MIN_OCR_CONFIDENCE = 55;
      const looksLikeRealText = /[가-힣a-zA-Z]{2,}/.test(text);
      if (text && looksLikeRealText && (data?.confidence ?? 0) >= MIN_OCR_CONFIDENCE) {
        setQuote((q) => {
          const updated = q.trim() ? `${q.trim()}\n${text}` : text;
          if (studentInfo?.id) setPendingReflection(studentInfo.id, { minutes: sessionMinutes, note, quote: updated, pages: pageCount });
          return updated;
        });
        showToast("구절을 인식했어요. 잘못 읽은 글자는 직접 고쳐주세요 ✏️");
      } else {
        showToast("글자를 잘 못 읽었어요. 그림자 없이 밝은 곳에서, 글자 부분만 크게 찍어볼까요?");
      }
    } catch {
      showToast("구절 스캔에 실패했어요.");
    } finally {
      if (worker) { try { await worker.terminate(); } catch { /* 무시 */ } }
      setOcrBusy(false);
    }
  };

  // 사진을 고르면 바로 스캔하지 않고, 글자가 있는 부분만 선택할 수 있는 화면을 먼저 보여줌
  const handleOcrFileSelected = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setOcrCropFile(file);
    setOcrCropSrc(URL.createObjectURL(file));
    setOcrCropRect(null);
  };

  const closeOcrCrop = () => {
    if (ocrCropSrc) URL.revokeObjectURL(ocrCropSrc);
    setOcrCropSrc(null);
    setOcrCropFile(null);
    setOcrCropRect(null);
  };

  const handleCropPointerDown = (e) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    ocrDragRef.current = { x, y };
    setOcrCropRect({ x0: x, y0: y, x1: x, y1: y });
  };
  const handleCropPointerMove = (e) => {
    if (!ocrDragRef.current) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    setOcrCropRect({ x0: ocrDragRef.current.x, y0: ocrDragRef.current.y, x1: x, y1: y });
  };
  const handleCropPointerUp = () => { ocrDragRef.current = null; };

  const handleScanWholePhoto = async () => {
    const file = ocrCropFile;
    closeOcrCrop();
    if (file) await runOcr(file);
  };

  const handleScanCroppedPhoto = async () => {
    const rect = ocrCropRect;
    const imgEl = ocrCropImgRef.current;
    const hasArea = rect && Math.abs(rect.x1 - rect.x0) > 0.02 && Math.abs(rect.y1 - rect.y0) > 0.02;
    if (!hasArea || !imgEl) {
      showToast("스캔할 부분을 손가락으로 드래그해서 선택해주세요.");
      return;
    }
    const nw = imgEl.naturalWidth, nh = imgEl.naturalHeight;
    const x0 = Math.min(rect.x0, rect.x1) * nw, x1 = Math.max(rect.x0, rect.x1) * nw;
    const y0 = Math.min(rect.y0, rect.y1) * nh, y1 = Math.max(rect.y0, rect.y1) * nh;
    const w = Math.max(1, Math.round(x1 - x0)), h = Math.max(1, Math.round(y1 - y0));
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    canvas.getContext("2d").drawImage(imgEl, x0, y0, w, h, 0, 0, w, h);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    closeOcrCrop();
    if (blob) await runOcr(blob);
  };

  const submit = async () => {
    if (note.trim().length < MIN_NOTE_LENGTH) return;
    const savedNote = note.trim();
    const savedQuote = quote.trim() || null;
    const savedPages = pageCount.trim() ? Math.max(0, parseInt(pageCount, 10) || 0) : null;
    if (!isReader) {
      // 선생님 계정은 체험용으로만 동작 (실제 저장 없음)
      setReflecting(false); setNote(""); setQuote(""); setPageCount(""); setDoneToday(true); setBloomPulse(true);
      setTab("forest");
      showToast("선생님 계정에서는 기록이 저장되지 않아요 (체험용)");
      setTimeout(() => setBloomPulse(false), 1400);
      return;
    }
    setSubmitBusy(true);
    try {
      const overflowMinutes = Math.max(0, sessionMinutes - dailyTargetMinutes);   // 하루 상한 없음(supabase/bonus_uncapped.sql)
      const saved = await submitLog({
        studentId: studentInfo.id,
        bookId: currentBook?.id ?? null,
        minutes: sessionMinutes,
        note: savedNote,
        ocrExcerpt: savedQuote,
        overflowMinutes,
        pages: savedPages,
        deferWater: waterReady,
      });
      clearPendingReflection(studentInfo.id);
      setReflecting(false); setNote(""); setQuote(""); setPageCount("");
      setDoneToday(true); setBloomPulse(true);
      setMyLog((l) => [{ id: saved.id, log_date: saved.log_date, date: "오늘", book: currentBook?.title || "", note: savedNote, quote: savedQuote, minutes: sessionMinutes, extra: overflowMinutes, pages: savedPages, watered: !waterReady }, ...l]);
      setTab("forest");
      const earnedAccessories = Math.floor(overflowMinutes / 10);
      if (waterReady) showToast(`기록을 저장했어요! 정원에서 나무에 물을 주세요 💧${earnedAccessories > 0 ? ` (악세서리 ${earnedAccessories}개 획득 🎁)` : ""}`);
      else showToast(overflowMinutes > 0
        ? `물을 줬어요! 오늘 ${sessionMinutes}분 읽고 우리 반 나무에 ${overflowMinutes}분 더 기여했어요 🌱💧${earnedAccessories > 0 ? ` (악세서리 ${earnedAccessories}개 획득 🎁)` : ""}`
        : `물을 줬어요! 오늘 ${sessionMinutes}분 읽었어요 🌱`);
      setTimeout(() => setBloomPulse(false), 1400);
      if (classInfo?.id) refreshClassProgress(classInfo.id);
      if (earnedAccessories > 0) {
        getMyAccessories(studentInfo.id).then(({ counts, equipped }) => {
          setAccessoryCounts(counts); setEquippedAccessories(equipped);
        }).catch(() => {});
      }
    } catch (e) {
      if (isLinkLostError(e)) {
        // 로그인 연결이 풀려서 본인 확인이 안 되는 경우(다른 기기 로그인 등): 다시 로그인하면 정상화됨.
        // 쓰던 내용은 임시저장돼 있어서 로그인하면 다시 보임.
        showToast("다시 로그인해주세요! (쓰던 내용은 그대로 남아있어요)");
        if (role === "student") await relinkNeeded(); else await handleLogout();
        return;
      }
      showToast(e.message?.includes("duplicate") ? "오늘은 이미 기록했어요." : (e.message || "저장에 실패했어요. 다시 시도해주세요."));
    } finally {
      setSubmitBusy(false);
    }
  };

  const mm = String(Math.floor(secs / 60)).padStart(2, "0");
  const ss = String(secs % 60).padStart(2, "0");

  const TOTAL = classProgress.total_students ?? 0;
  const joinedToday = classProgress.joined_today ?? 0;
  const classPct = classProgress.class_pct || 0;
  const communalMinutesTotal = classProgress.communal_minutes || 0;
  // 우리 반 나무(공동 나무)는 30일 참여도(classPct)를 기본으로 하고,
  // 학생들이 목표 시간을 초과해 기여한 분량만큼 추가로 더 활짝 피어난다.
  const communalBonus = TOTAL > 0 ? Math.min(25, Math.round(communalMinutesTotal / (TOTAL * 10))) : 0;
  const communalPct = Math.min(100, classPct + communalBonus);
  // 우리 반 나무의 "레벨업" 정보는 classPct(평균 참여율)를 평균 참여일수로 환산해서 개인 나무와 같은 기준으로 계산
  const communalAvgDays = Math.round((classPct / 100) * challengeDays);
  const communalStageInfo = getStageInfo(communalAvgDays, challengeDays);
  const todayRate = TOTAL > 0 ? Math.round((joinedToday / TOTAL) * 100) : 0;
  const goalCount = Math.ceil((TOTAL * goalPct) / 100);
  const remain = Math.max(0, goalCount - joinedToday);
  const goalMet = TOTAL > 0 && todayRate >= goalPct;

  const teacherStats = teacherRoster.map((s) => {
    const rows = teacherLogs.filter((l) => l.student_id === s.id && (!roundStart || l.log_date >= roundStart));
    return {
      id: s.id,
      nick: s.nickname,
      days: rows.length,
      min: rows.reduce((sum, r) => sum + (r.minutes || 0), 0),
      done: teacherCompletedCounts[s.id] || 0,
    };
  });

  const handleResetStudentPin = async (studentId, nickname) => {
    if (!window.confirm(`'${nickname}' 학생의 PIN을 0000으로 초기화할까요?`)) return;
    try {
      await resetStudentPin(studentId, '0000');
      showToast(`'${nickname}' 학생 PIN이 0000으로 초기화됐어요. 학생에게 알려주세요!`);
    } catch (e) {
      showToast(e.message || 'PIN 초기화에 실패했어요.');
    }
  };

  const handleDeleteStudent = async (studentId, nickname) => {
    if (!window.confirm(`정말 '${nickname}' 학생을 삭제할까요?\n이 학생의 읽기 기록·느낀점·완독 기록이 모두 함께 삭제되고, 되돌릴 수 없어요.`)) return;
    try {
      await deleteStudent(studentId);
      setTeacherRoster((list) => list.filter((s) => s.id !== studentId));
      showToast(`'${nickname}' 학생을 삭제했어요.`);
    } catch (e) {
      showToast(e.message || '삭제에 실패했어요.');
    }
  };

  const handleDeleteLog = async (log) => {
    if (!window.confirm(`${formatLogDate(log.log_date)} 기록을 삭제할까요?\n되돌릴 수 없어요.`)) return;
    try {
      await deleteLog(log.id);
      setTeacherLogs((list) => list.filter((l) => l.id !== log.id));
      showToast("기록을 삭제했어요.");
    } catch (e) {
      showToast(e.message || "삭제에 실패했어요.");
    }
  };

  const handleOpenEditLog = (log) => {
    setEditingLog(log);
    setEditNoteText(log.note || "");
    setEditQuoteText(log.quote || "");
  };

  const handleSaveEditLog = async () => {
    if (!editingLog?.id) return;
    if (editNoteText.trim().length < MIN_NOTE_LENGTH) {
      showToast(`느낀점은 최소 ${MIN_NOTE_LENGTH}자 이상 적어주세요.`);
      return;
    }
    setEditBusy(true);
    try {
      const savedNote = editNoteText.trim();
      const savedQuote = editQuoteText.trim() || null;
      await updateTodayLog(editingLog.id, { note: savedNote, ocrExcerpt: savedQuote });
      setMyLog((list) => list.map((l) => (l.id === editingLog.id ? { ...l, note: savedNote, quote: savedQuote } : l)));
      setEditingLog(null);
      showToast("기록을 수정했어요 ✏️");
    } catch (e) {
      showToast(e.message || "수정에 실패했어요.");
    } finally {
      setEditBusy(false);
    }
  };

  const handleChangePassword = async () => {
    setChangePwMessage("");
    if (!changePwForm.oldPassword || changePwForm.newPassword.length < 4) {
      setChangePwMessage("현재 비밀번호와 4자리 이상 새 비밀번호를 입력해주세요.");
      return;
    }
    setChangePwBusy(true);
    try {
      await changeTeacherPassword({ oldPassword: changePwForm.oldPassword, newPassword: changePwForm.newPassword });
      setChangePwForm({ oldPassword: "", newPassword: "" });
      setChangePwMessage("비밀번호가 바뀌었어요!");
    } catch (e) {
      setChangePwMessage(e.message || "변경에 실패했어요.");
    } finally {
      setChangePwBusy(false);
    }
  };

  const handleDeleteClass = async () => {
    if (!classInfo?.id || deleteClassConfirmName.trim() !== classInfo.name) return;
    setDeleteClassBusy(true);
    try {
      await deleteClass(classInfo.id);
      clearSession();
      setRole(null);
      setClassInfo(null);
      setShowTeacher(false);
      showToast("학급이 삭제됐어요.");
      setScreen("role");
    } catch (e) {
      showToast(e.message || "삭제에 실패했어요.");
    } finally {
      setDeleteClassBusy(false);
    }
  };

  const handleUnlockPin = () => {
    if (pin.length !== 4) return;
    if (role !== "student" || !studentInfo?.id) {
      // 선생님 체험 모드는 실제 PIN이 없어서 그냥 통과
      setUnlocked(true); setPin(""); setPinUnlockError("");
      return;
    }
    setPinUnlockBusy(true);
    verifyStudentPin(pin).then((ok) => {
      if (ok) { setUnlocked(true); setPin(""); setPinUnlockError(""); }
      else { setPinUnlockError("PIN이 올바르지 않아요."); setPin(""); }
    }).catch((e) => {
      setPinUnlockError(e.message || "확인에 실패했어요.");
      setPin("");
    }).finally(() => setPinUnlockBusy(false));
  };

  const handleChangeStudentPin = async () => {
    setChangePinMessage("");
    if (!/^\d{4}$/.test(changePinForm.oldPin) || !/^\d{4}$/.test(changePinForm.newPin)) {
      setChangePinMessage("현재 PIN과 새 PIN을 각각 숫자 4자리로 입력해주세요.");
      return;
    }
    setChangePinBusy(true);
    try {
      await changeStudentPin({ oldPin: changePinForm.oldPin, newPin: changePinForm.newPin });
      setChangePinForm({ oldPin: "", newPin: "" });
      setChangePinMessage("PIN이 바뀌었어요!");
    } catch (e) {
      setChangePinMessage(e.message || "변경에 실패했어요.");
    } finally {
      setChangePinBusy(false);
    }
  };

  const handleToggleAccessory = async (type) => {
    if (equipBusy) return;
    const isEquipped = equippedAccessories.includes(type);
    if (!isEquipped && (accessoryCounts[type] || 0) < 1) return;
    if (!isEquipped && equippedAccessories.length >= MAX_EQUIPPED_ACCESSORIES) {
      showToast(`악세서리는 최대 ${MAX_EQUIPPED_ACCESSORIES}개까지 달 수 있어요.`);
      return;
    }
    const next = isEquipped ? equippedAccessories.filter((t) => t !== type) : [...equippedAccessories, type];
    const prev = equippedAccessories;
    setEquippedAccessories(next);
    setEquipBusy(true);
    try {
      await apiSetEquippedAccessories(next);
    } catch (e) {
      setEquippedAccessories(prev);
      showToast(e.message || "악세서리 적용에 실패했어요.");
    } finally {
      setEquipBusy(false);
    }
  };

  const handleUpdateGoal = async (g) => {
    if (!classInfo?.id) return;
    try {
      const updated = await updateClassSettings(classInfo.id, { goalPct: g });
      setClassInfo(updated);
      setSession({ role: "teacher", classInfo: updated });
    } catch (e) { showToast(e.message || "설정 저장에 실패했어요."); }
  };

  const handleUpdateTarget = async (m) => {
    if (!classInfo?.id) return;
    try {
      const updated = await updateClassSettings(classInfo.id, { dailyTargetMinutes: m });
      setClassInfo(updated);
      setSession({ role: "teacher", classInfo: updated });
    } catch (e) { showToast(e.message || "설정 저장에 실패했어요."); }
  };

  const handleUpdateChallengeDays = async (d) => {
    if (!classInfo?.id) return;
    try {
      const updated = await updateClassSettings(classInfo.id, { challengeDays: d });
      setClassInfo(updated);
      setSession({ role: "teacher", classInfo: updated });
    } catch (e) { showToast(e.message || "설정 저장에 실패했어요."); }
  };

  const handleApplyCustomChallengeDays = () => {
    const d = parseInt(customChallengeDays, 10);
    if (!d || d < 1 || d > 365) { showToast("1~365 사이의 숫자를 입력해주세요."); return; }
    handleUpdateChallengeDays(d);
    setCustomChallengeDays("");
  };

  const handleApplyDateRange = async () => {
    if (!classInfo?.id) return;
    if (!dateRangeStart || !dateRangeEnd) { showToast("시작일과 종료일을 모두 선택해주세요."); return; }
    const days = daysBetweenDateStrings(dateRangeStart, dateRangeEnd);
    if (days < 1) { showToast("종료일은 시작일과 같거나 이후여야 해요."); return; }
    if (days > 365) { showToast("챌린지 기간은 365일을 넘을 수 없어요."); return; }
    try {
      const updated = await updateClassSettings(classInfo.id, { startDate: dateRangeStart, challengeDays: days });
      setClassInfo(updated);
      setSession({ role: "teacher", classInfo: updated });
      refreshClassProgress(classInfo.id);
      showToast(`챌린지 기간을 ${dateRangeStart} ~ ${dateRangeEnd}(${days}일)로 설정했어요!`);
    } catch (e) { showToast(e.message || "설정 저장에 실패했어요."); }
  };

  const handleApplyCustomTargetMinutes = () => {
    const m = parseInt(customTargetMinutes, 10);
    if (!m || m < 1 || m > 180) { showToast("1~180 사이의 숫자를 입력해주세요."); return; }
    handleUpdateTarget(m);
    setCustomTargetMinutes("");
  };

  const handleResetChallenge = async () => {
    if (!classInfo?.id) return;
    if (!window.confirm(`오늘부터 새로운 ${challengeDays}일 챌린지를 시작할까요?\n\n` +
      `• 지금까지 키운 숲과 학생들의 독후감은 "지난 숲 앨범"에 저장돼요.\n` +
      `• 모든 학생의 나무가 새싹부터 다시 자라요.\n` +
      `• 읽기 기록·독후감 원본도 지워지지 않고 그대로 남아요.`)) return;
    try {
      const updated = await startNewChallenge(classInfo.id);
      setClassInfo(updated);
      setSession({ role: "teacher", classInfo: updated });
      refreshAlbums(classInfo.id);
      refreshClassProgress(classInfo.id);
      refreshClassmates(classInfo.id, studentInfo?.id);
      showToast("지난 숲을 앨범에 저장하고, 새 챌린지를 시작했어요! 🌱");
    } catch (e) { showToast(e.message || "새 챌린지 시작에 실패했어요."); }
  };

  const handleExportAlbum = (album) => {
    try {
      const students = album.snapshot?.students || [];
      const daily = students.flatMap((st) => (st.logs || []).map((l) => ({
        닉네임: st.nickname, 날짜: l.date, 책제목: l.book || "", "읽은시간(분)": l.minutes, "읽은페이지수": l.pages ?? "",
        "인상깊은구절": l.quote ?? "", 느낀점: l.note,
      })));
      const summary = students.map((st) => ({ 닉네임: st.nickname, 완료일수: st.days, "총 독서시간(분)": st.minutes,
        "읽은페이지수": st.pages, 완독한책: (st.completed_books || []).join(", ") }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(daily), "독후감");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary), "학생요약");
      XLSX.writeFile(wb, `새싹책방_${album.round_no}기숲_${album.period_start || ""}~${album.period_end || ""}.xlsx`);
      showToast("엑셀 파일을 내려받았어요 📄");
    } catch {
      showToast("미리보기에선 다운로드가 막힐 수 있어요. 실제 앱에선 저장돼요.");
    }
  };

  const handleTogglePause = async () => {
    if (!classInfo?.id) return;
    try {
      const updated = isPaused ? await resumeChallenge(classInfo.id) : await pauseChallenge(classInfo.id);
      setClassInfo(updated);
      setSession({ role: "teacher", classInfo: updated });
      showToast(isPaused ? "챌린지를 다시 시작했어요! 📖" : "챌린지를 일시정지했어요. 시험기간 등이 끝나면 다시 눌러주세요.");
    } catch (e) { showToast(e.message || "처리에 실패했어요."); }
  };

  const exportExcel = () => {
    try {
      const daily = teacherLogs.map((l) => ({
        닉네임: l.students?.nickname || "", 날짜: formatLogDate(l.log_date), 책제목: l.books?.title || "",
        "읽은시간(분)": l.minutes, "읽은페이지수": l.pages ?? "", "인상깊은구절": l.ocr_excerpt ?? "", 느낀점: l.note, 완료: "O",
      }));
      const summary = teacherStats.map((s) => ({ 닉네임: s.nick, 완료일수: s.days, "총 독서시간(분)": s.min, 완독권수: s.done }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(daily), "일별기록");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary), "학생요약");
      XLSX.writeFile(wb, "새싹책방_독서기록.xlsx");
      showToast("엑셀 파일을 내려받았어요 📄");
    } catch (e) {
      showToast("미리보기에선 다운로드가 막힐 수 있어요. 실제 앱에선 저장돼요.");
    }
  };

  const myNick = isReader ? studentInfo.nickname : "나";
  const shownClassmates = teacherReads ? classmates : classmates.filter((c) => !c.teacher);   // 선생님 함께 읽기를 끄면 선생님 나무는 숨김
  const allTrees = isReader
    ? [{ me: true, teacher: role === "teacher", id: studentInfo?.id, nick: myNick, book: myBook || "아직 책을 안 골랐어요", stage: myStage, totalDays: myDays, accessories: equippedAccessories, deco: myDecor?.placed || null }, ...shownClassmates]
    : shownClassmates;
  const topDays = [...badgeStats]
    .sort((a, b) => b.totalDays - a.totalDays)
    .slice(0, 3)
    .map((s) => ({ nick: s.nick, days: s.totalDays }));
  const myRank = (() => {
    if (!isReader || badgeStats.length === 0) return null;
    const sorted = [...badgeStats].sort((a, b) => b.totalDays - a.totalDays);
    const idx = sorted.findIndex((s) => s.id === studentInfo.id);
    return idx >= 0 ? { rank: idx + 1, total: sorted.length } : null;
  })();
  const topBooks = [...badgeStats]
    .filter((s) => s.completedBooks > 0)
    .sort((a, b) => b.completedBooks - a.completedBooks)
    .slice(0, 3)
    .map((s) => ({ nick: s.nick, count: s.completedBooks }));

  const topByKey = (key) => {
    const top = [...badgeStats].sort((a, b) => b[key] - a[key])[0];
    return top && top[key] > 0 ? top : null;
  };
  const realBadges = [
    { icon: "🐿️", title: "개근 다람쥐", holder: topByKey("attendDays"), detail: (s) => `누적 ${s.attendDays}일 참여` },
    { icon: "☀️", title: "햇살 요정", holder: topByKey("cheersSent"), detail: (s) => `응원 ${s.cheersSent}번 보냄` },
    { icon: "💧", title: "물조리개 대장", holder: topByKey("communalMinutes"), detail: (s) => `우리 반 나무 +${s.communalMinutes}분` },
    { icon: "🍎", title: "열매 부자", holder: topByKey("completedBooks"), detail: (s) => `${s.completedBooks}권 완독` },
    { icon: "📖", title: "다독왕", holder: topByKey("totalPages"), detail: (s) => `누적 ${s.totalPages}쪽 읽음` },
  ];
  const isPaused = !!classInfo?.paused_since;
  const daysSinceStart = classInfo?.start_date
    ? Math.min(challengeDays, Math.max(1,
        Math.floor(((isPaused ? new Date(classInfo.paused_since + "T00:00:00").getTime() : Date.now())
          - new Date(classInfo.start_date + "T00:00:00").getTime()) / 86400000) + 1
        - (classInfo.paused_days_total || 0)))
    : 1;
  // 배경 그림에 그려진 3개의 동심원 오솔길을 따라, 우리 반 나무는 정가운데,
  // 학생들은 가까운 원부터 채워서 바깥 원으로 빙 둘러싸는 형태로 배치한다.
  // (반지름은 배경 그림 속 오솔길 위치를 실제로 측정해서 정한 값)
  const FOREST_CENTER_X = 50.5;
  const FOREST_CENTER_Y = 52.1;
  const FOREST_RING_RADII = [0.167, 0.304, 0.441]; // 배경 그림 속 오솔길 3개의 실제 반지름 — 폭 대비 비율
  const FOREST_RING_MAX_R = 0.46; // 화면 좌우 밖으로 넘어가지 않게 잡아두는 한계 반지름 (학생이 아주 많을 때만 씀)
  const FOREST_RING_ARC_UNIT = 0.19; // 나무 한 명이 원 둘레에서 차지하는 길이 — 클릭하기 편하도록 넉넉하게 잡음
  const FOREST_IMAGE_ASPECT = 941 / 1672; // 가로 기준 비율을 세로 기준으로 바꿀 때 씀 (원이 타원이 되지 않도록)
  const buildForestRings = (trees) => {
    const rings = [];
    const items = [...trees];
    let ringIndex = 0;
    while (items.length) {
      const radius = ringIndex < FOREST_RING_RADII.length ? FOREST_RING_RADII[ringIndex] : FOREST_RING_MAX_R;
      const capacity = Math.max(6, Math.round((2 * Math.PI * radius) / FOREST_RING_ARC_UNIT));
      rings.push({ radius, members: items.splice(0, capacity) });
      ringIndex += 1;
    }
    return rings;
  };
  const forestRings = buildForestRings(allTrees);
  // 앨범 숲: 그때 저장해둔 학생별 일수로 나무 단계를 다시 그림
  const albumTrees = albumView
    ? (albumView.snapshot?.students || []).map((st) => ({
        ...st, id: st.student_id, nick: st.nickname,
        stage: stageFromDays(st.days, albumView.challenge_days), accessories: st.accessories || [],
      }))
    : [];
  const albumRings = buildForestRings(albumTrees);
  const albumCommunal = (() => {
    if (!albumView) return null;
    const snap = albumView.snapshot || {};
    const total = snap.total_students || 0;
    const pct = Number(snap.class_pct) || 0;
    const bonus = total > 0 ? Math.min(25, Math.round((snap.communal_minutes || 0) / (total * 10))) : 0;
    return {
      pct: Math.min(100, pct + bonus),
      classPct: pct,
      stage: getStageInfo(Math.round((pct / 100) * albumView.challenge_days), albumView.challenge_days).stage,
    };
  })();
  const Z = { communal: 15, tabbar: 100, timer: 200, reflect: 210, card: 250, album: 270, albumCard: 280, toast: 400 };

  const TABS = [
    { id: "forest", icon: "🌳", label: "숲" },
    { id: "search", icon: "🔍", label: "책 찾기" },
    { id: "read", icon: "📖", label: "읽기", center: true },
    { id: "log", icon: "📔", label: "내 기록" },
    { id: "rank", icon: "🏆", label: "랭킹" },
  ];

  return (
    <div style={{ fontFamily: "'Gowun Dodum', sans-serif", color: C.ink, width: "100%", minHeight: "100%",
      display: "flex", justifyContent: "center", background: "#DDE9D3" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Jua&family=Gaegu:wght@700&family=Gowun+Dodum&display=swap');
        * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
        .cs-jua { font-family: 'Jua', sans-serif; } .cs-hand { font-family: 'Gaegu', cursive; }
        @keyframes cs-sprout { 0%{transform:scale(0) translateY(20px);opacity:0} 60%{transform:scale(1.1);opacity:1} 100%{transform:scale(1);opacity:1} }
        @keyframes cs-rise { from{transform:translateY(14px);opacity:0} to{transform:translateY(0);opacity:1} }
        @keyframes cs-fade { from{opacity:0} to{opacity:1} }
        @keyframes cs-drip { 0%{transform:translateY(-4px);opacity:0} 30%{opacity:1} 100%{transform:translateY(26px);opacity:0} }
        @keyframes cs-sway { 0%,100%{transform:rotate(-1.5deg)} 50%{transform:rotate(1.5deg)} }
        @keyframes cs-pulse { 0%,100%{transform:translateX(-50%) scale(1)} 50%{transform:translateX(-50%) scale(1.05)} }
        @keyframes cs-shimmer { 0%,100%{opacity:.45} 50%{opacity:1} }
        @keyframes cs-up { from{transform:translateY(100%)} to{transform:translateY(0)} }
        @keyframes cs-float { 0%,100%{transform:translate(0,0) rotate(-6deg)} 50%{transform:translate(12px,-16px) rotate(8deg)} }
        .cs-drip { animation: cs-drip 1.3s ease-in infinite; }
        @media (prefers-reduced-motion: reduce){ *{animation:none!important} }
      `}</style>

      <div style={{ width: "100%", maxWidth: 440, minHeight: "100vh", position: "relative", overflow: "hidden",
        background: `linear-gradient(${C.skyTop}, ${C.skyBot} 66%)` }}>

        {/* 스플래시 */}
        {screen === "splash" && (
          <div onClick={proceedFromSplash} style={{ position: "absolute", inset: 0, display: "flex",
            flexDirection: "column", alignItems: "center", justifyContent: "center", cursor: "pointer",
            background: `linear-gradient(${C.skyTop}, ${C.skyBot})` }}>
            <div style={{ animation: "cs-sprout 1s ease both" }}><Tree stage={2} size={140} /></div>
            <div className="cs-jua" style={{ fontSize: 44, color: C.greenDk, marginTop: 10, animation: "cs-rise .7s ease .9s both" }}>새싹책방</div>
            <div style={{ fontSize: 15, color: C.inkSoft, marginTop: 3, animation: "cs-fade .8s ease 1.5s both" }}>하루 10분, 우리 반이 함께 키우는 숲</div>
            {enter && <div style={{ marginTop: 32, fontSize: 13, color: C.inkSoft, animation: "cs-fade .5s ease both" }}>화면을 눌러 시작하기</div>}
          </div>
        )}

        {/* 역할 선택 */}
        {screen === "role" && isDemo && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column",
            alignItems: "center", justifyContent: "center", padding: 28, gap: 14, textAlign: "center" }}>
            <Tree stage={3} size={100} />
            <div className="cs-jua" style={{ fontSize: 26, color: C.greenDk }}>새싹책방 체험하기</div>
            <div style={{ fontSize: 13.5, color: C.inkSoft, lineHeight: 1.6, marginBottom: 6 }}>
              예시 반 "새싹 체험반"에 들어가 볼 수 있어요.<br />마음껏 눌러 보세요. 기록은 저장되지 않아요 🌱</div>
            <button onClick={() => startDemo("student")} className="cs-jua" style={{ width: "100%", maxWidth: 300,
              padding: "18px 20px", borderRadius: 18, border: "none", fontSize: 17, color: "#fff", cursor: "pointer",
              background: `linear-gradient(${C.green}, ${C.greenDk})`, boxShadow: "0 6px 16px #3f7e4e44" }}>🧒 학생으로 체험하기</button>
            <button onClick={() => startDemo("teacher")} className="cs-jua" style={{ width: "100%", maxWidth: 300,
              padding: "18px 20px", borderRadius: 18, border: `1.5px solid ${C.green}`, fontSize: 17, color: C.greenDk, cursor: "pointer",
              background: "#fff" }}>👩‍🏫 선생님 화면 보기</button>
            <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 6, lineHeight: 1.6 }}>
              체험판은 1분만 읽어도 기록할 수 있어요.<br />'랭킹' 탭 맨 아래 '체험 처음으로'를 누르면 여기로 돌아와요.</div>
            <a href={import.meta.env.BASE_URL} onClick={() => { try { sessionStorage.clear(); } catch { /* 무시 */ } }}
              style={{ color: C.inkSoft, fontSize: 12.5, marginTop: 4 }}>진짜 앱으로 가기 →</a>
          </div>
        )}
        {screen === "role" && !isDemo && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column",
            alignItems: "center", justifyContent: "center", padding: 28, gap: 14 }}>
            <Tree stage={2} size={100} />
            <div className="cs-jua" style={{ fontSize: 26, color: C.greenDk, marginBottom: 6 }}>새싹책방</div>
            <button onClick={() => { setAuthError(""); setTeacherAccountMode("login"); setScreen("teacher-account"); }} className="cs-jua" style={{ width: "100%", maxWidth: 300,
              padding: "18px 20px", borderRadius: 18, border: "none", fontSize: 17, color: "#fff", cursor: "pointer",
              background: `linear-gradient(${C.green}, ${C.greenDk})`, boxShadow: "0 6px 16px #3f7e4e44" }}>👩‍🏫 선생님으로 시작</button>
            <button onClick={() => { setAuthError(""); setScreen("student-join"); }} className="cs-jua" style={{ width: "100%", maxWidth: 300,
              padding: "18px 20px", borderRadius: 18, border: `1.5px solid ${C.green}`, fontSize: 17, color: C.greenDk, cursor: "pointer",
              background: "#fff" }}>🧒 학생으로 참여</button>
            <button onClick={() => { setGuideTab("teacher"); setShowGuide(true); }} style={{ border: "none", background: "transparent",
              color: C.inkSoft, fontSize: 13, cursor: "pointer", marginTop: 6, textDecoration: "underline",
              textDecorationStyle: "dotted" }}>📖 사용법 보기</button>
          </div>
        )}

        {/* 선생님: 계정으로 로그인/가입 */}
        {screen === "teacher-account" && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column",
            padding: "40px 24px", gap: 12, justifyContent: "center" }}>
            <div className="cs-jua" style={{ fontSize: 22, color: C.greenDk, marginBottom: 4 }}>
              {teacherAccountMode === "signup" ? "선생님 계정 만들기" : "선생님 계정 로그인"}</div>
            <label style={{ fontSize: 13, color: C.inkSoft }}>아이디</label>
            <input value={teacherAccountForm.username} onChange={(e) => setTeacherAccountForm((f) => ({ ...f, username: e.target.value }))}
              placeholder="아이디 (영문/숫자)" style={{ padding: "13px 15px", borderRadius: 14, border: "1.5px solid #d9d2c2",
                fontSize: 15, fontFamily: "inherit", outline: "none", background: "#fff", color: C.ink }} />
            <label style={{ fontSize: 13, color: C.inkSoft }}>비밀번호 (4자리 이상)</label>
            <input type="password" value={teacherAccountForm.password} onChange={(e) => setTeacherAccountForm((f) => ({ ...f, password: e.target.value }))}
              placeholder="비밀번호" style={{ padding: "13px 15px", borderRadius: 14, border: "1.5px solid #d9d2c2",
                fontSize: 15, fontFamily: "inherit", outline: "none", background: "#fff", color: C.ink }} />
            {teacherAccountMode === "signup" && (
              <>
                <label style={{ fontSize: 13, color: C.inkSoft }}>이메일 (선택 · 비밀번호를 잊었을 때 필요해요)</label>
                <input type="email" value={teacherAccountForm.email} onChange={(e) => setTeacherAccountForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="you@example.com" style={{ padding: "13px 15px", borderRadius: 14, border: "1.5px solid #d9d2c2",
                    fontSize: 15, fontFamily: "inherit", outline: "none", background: "#fff", color: C.ink }} />
              </>
            )}
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: C.inkSoft, cursor: "pointer" }}>
              <input type="checkbox" checked={rememberTeacherId} onChange={(e) => setRememberTeacherId(e.target.checked)}
                style={{ width: 16, height: 16, cursor: "pointer" }} />
              아이디 저장
            </label>
            {authError && <div style={{ color: "#d15b5b", fontSize: 13 }}>{authError}</div>}
            <button onClick={handleTeacherAccountSubmit} disabled={authBusy} className="cs-jua" style={{ marginTop: 6, padding: 15, borderRadius: 16,
              border: "none", fontSize: 17, color: "#fff", cursor: authBusy ? "default" : "pointer",
              background: authBusy ? "#c3ccbe" : `linear-gradient(${C.green}, ${C.greenDk})` }}>
              {authBusy ? "처리 중..." : (teacherAccountMode === "signup" ? "계정 만들기" : "로그인")}</button>
            <button onClick={() => { setAuthError(""); setTeacherAccountMode((m) => m === "signup" ? "login" : "signup"); }}
              style={{ border: "none", background: "transparent", color: C.greenDk, fontSize: 13, cursor: "pointer" }}>
              {teacherAccountMode === "signup" ? "이미 계정이 있으신가요? 로그인" : "계정이 없으신가요? 계정 만들기"}</button>
            {teacherAccountMode === "login" && (
              <div style={{ display: "flex", justifyContent: "center", gap: 14 }}>
                <button onClick={() => { setFindIdMessage(""); setFindIdEmail(""); setScreen("teacher-find-id"); }}
                  style={{ border: "none", background: "transparent", color: C.inkSoft, fontSize: 12.5, cursor: "pointer" }}>
                  아이디를 잊으셨나요?</button>
                <button onClick={() => { setForgotMessage(""); setForgotStep("request"); setForgotForm({ username: "", code: "", newPassword: "" }); setScreen("teacher-forgot"); }}
                  style={{ border: "none", background: "transparent", color: C.inkSoft, fontSize: 12.5, cursor: "pointer" }}>
                  비밀번호를 잊으셨나요?</button>
              </div>
            )}
            <button onClick={() => setScreen("role")} style={{ border: "none", background: "transparent",
              color: C.inkSoft, fontSize: 13, cursor: "pointer" }}>← 뒤로</button>
          </div>
        )}

        {/* 선생님: 비밀번호 찾기 */}
        {screen === "teacher-forgot" && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column",
            padding: "40px 24px", gap: 12, justifyContent: "center" }}>
            <div className="cs-jua" style={{ fontSize: 22, color: C.greenDk, marginBottom: 4 }}>비밀번호 찾기</div>
            <label style={{ fontSize: 13, color: C.inkSoft }}>아이디</label>
            <input value={forgotForm.username} onChange={(e) => setForgotForm((f) => ({ ...f, username: e.target.value }))}
              disabled={forgotStep === "confirm"} placeholder="아이디" style={{ padding: "13px 15px", borderRadius: 14, border: "1.5px solid #d9d2c2",
                fontSize: 15, fontFamily: "inherit", outline: "none", background: forgotStep === "confirm" ? "#f2ede0" : "#fff", color: C.ink }} />
            {forgotStep === "confirm" && (
              <>
                <label style={{ fontSize: 13, color: C.inkSoft }}>이메일로 받은 인증코드</label>
                <input value={forgotForm.code} onChange={(e) => setForgotForm((f) => ({ ...f, code: e.target.value }))}
                  placeholder="6자리 숫자" style={{ padding: "13px 15px", borderRadius: 14, border: "1.5px solid #d9d2c2",
                    fontSize: 15, fontFamily: "inherit", outline: "none", background: "#fff", color: C.ink }} />
                <label style={{ fontSize: 13, color: C.inkSoft }}>새 비밀번호 (4자리 이상)</label>
                <input type="password" value={forgotForm.newPassword} onChange={(e) => setForgotForm((f) => ({ ...f, newPassword: e.target.value }))}
                  placeholder="새 비밀번호" style={{ padding: "13px 15px", borderRadius: 14, border: "1.5px solid #d9d2c2",
                    fontSize: 15, fontFamily: "inherit", outline: "none", background: "#fff", color: C.ink }} />
              </>
            )}
            {forgotMessage && <div style={{ color: forgotStep === "confirm" ? C.greenDk : "#d15b5b", fontSize: 13 }}>{forgotMessage}</div>}
            <button onClick={forgotStep === "request" ? handleRequestReset : handleConfirmReset} disabled={forgotBusy} className="cs-jua"
              style={{ marginTop: 6, padding: 15, borderRadius: 16, border: "none", fontSize: 17, color: "#fff",
                cursor: forgotBusy ? "default" : "pointer", background: forgotBusy ? "#c3ccbe" : `linear-gradient(${C.green}, ${C.greenDk})` }}>
              {forgotBusy ? "처리 중..." : (forgotStep === "request" ? "인증코드 받기" : "비밀번호 바꾸기")}</button>
            <button onClick={() => { setAuthError(""); setTeacherAccountMode("login"); setScreen("teacher-account"); }}
              style={{ border: "none", background: "transparent", color: C.inkSoft, fontSize: 13, cursor: "pointer" }}>← 뒤로</button>
          </div>
        )}

        {/* 선생님: 아이디 찾기 */}
        {screen === "teacher-find-id" && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column",
            padding: "40px 24px", gap: 12, justifyContent: "center" }}>
            <div className="cs-jua" style={{ fontSize: 22, color: C.greenDk, marginBottom: 4 }}>아이디 찾기</div>
            <label style={{ fontSize: 13, color: C.inkSoft }}>가입할 때 등록한 이메일</label>
            <input type="email" value={findIdEmail} onChange={(e) => setFindIdEmail(e.target.value)}
              placeholder="you@example.com" style={{ padding: "13px 15px", borderRadius: 14, border: "1.5px solid #d9d2c2",
                fontSize: 15, fontFamily: "inherit", outline: "none", background: "#fff", color: C.ink }} />
            {findIdMessage && <div style={{ color: C.greenDk, fontSize: 13 }}>{findIdMessage}</div>}
            <button onClick={handleRequestFindId} disabled={findIdBusy} className="cs-jua"
              style={{ marginTop: 6, padding: 15, borderRadius: 16, border: "none", fontSize: 17, color: "#fff",
                cursor: findIdBusy ? "default" : "pointer", background: findIdBusy ? "#c3ccbe" : `linear-gradient(${C.green}, ${C.greenDk})` }}>
              {findIdBusy ? "처리 중..." : "아이디 찾기"}</button>
            <button onClick={() => { setAuthError(""); setTeacherAccountMode("login"); setScreen("teacher-account"); }}
              style={{ border: "none", background: "transparent", color: C.inkSoft, fontSize: 13, cursor: "pointer" }}>← 뒤로</button>
          </div>
        )}

        {/* 선생님: 내 학급 목록 (계정 로그인) */}
        {screen === "teacher-classes" && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column",
            padding: "40px 24px", gap: 10, overflowY: "auto" }}>
            <div className="cs-jua" style={{ fontSize: 22, color: C.greenDk, marginBottom: 4 }}>내 학급</div>
            {myClasses.map((cls) => (
              <button key={cls.id} onClick={() => handleSelectMyClass(cls)} className="cs-jua" style={{ width: "100%",
                textAlign: "left", padding: "16px 18px", borderRadius: 16, border: "1px solid #eee5d3", background: "#fff",
                fontSize: 16, color: C.ink, cursor: "pointer" }}>
                {cls.name} <span style={{ fontSize: 12, color: C.inkSoft }}>· {cls.code}</span>
              </button>
            ))}
            <button onClick={() => { setTeacherForm({ name: "", password: "", goalPct: 80 }); setAccountCreateMode(true); setAuthError(""); setScreen("teacher-create"); }}
              className="cs-jua" style={{ width: "100%", marginTop: 10, padding: 15, borderRadius: 16, border: "none",
                fontSize: 16, color: "#fff", cursor: "pointer", background: `linear-gradient(${C.green}, ${C.greenDk})` }}>
              + 새 학급 만들기</button>
          </div>
        )}

        {/* 선생님: 새 학급 만들기 폼 */}
        {screen === "teacher-create" && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column",
            padding: "40px 24px", gap: 12, overflowY: "auto" }}>
            <div className="cs-jua" style={{ fontSize: 22, color: C.greenDk, marginBottom: 4 }}>새 학급 만들기</div>
            <label style={{ fontSize: 13, color: C.inkSoft }}>학급 이름</label>
            <input value={teacherForm.name} onChange={(e) => setTeacherForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="예: 3학년 2반" style={{ padding: "13px 15px", borderRadius: 14, border: "1.5px solid #d9d2c2",
                fontSize: 15, fontFamily: "inherit", outline: "none", background: "#fff", color: C.ink }} />
            {!accountCreateMode && (
              <>
                <label style={{ fontSize: 13, color: C.inkSoft }}>관리자 비밀번호 (4자리 이상)</label>
                <input type="password" value={teacherForm.password} onChange={(e) => setTeacherForm((f) => ({ ...f, password: e.target.value }))}
                  placeholder="비밀번호" style={{ padding: "13px 15px", borderRadius: 14, border: "1.5px solid #d9d2c2",
                    fontSize: 15, fontFamily: "inherit", outline: "none", background: "#fff", color: C.ink }} />
              </>
            )}
            <label style={{ fontSize: 13, color: C.inkSoft }}>오늘의 반 목표 참여율</label>
            <div style={{ display: "flex", gap: 8 }}>
              {[70, 80, 90, 100].map((g) => (
                <button key={g} onClick={() => setTeacherForm((f) => ({ ...f, goalPct: g }))} className="cs-jua"
                  style={{ flex: 1, padding: "10px 0", borderRadius: 12, border: teacherForm.goalPct === g ? "none" : "1px solid #e2dac9",
                    background: teacherForm.goalPct === g ? C.green : "#fff", color: teacherForm.goalPct === g ? "#fff" : C.ink,
                    fontSize: 14, cursor: "pointer" }}>{g}%</button>
              ))}
            </div>
            {authError && <div style={{ color: "#d15b5b", fontSize: 13 }}>{authError}</div>}
            <button onClick={handleCreateClass} disabled={authBusy} className="cs-jua" style={{ marginTop: 10, padding: 15, borderRadius: 16,
              border: "none", fontSize: 17, color: "#fff", cursor: authBusy ? "default" : "pointer",
              background: authBusy ? "#c3ccbe" : `linear-gradient(${C.green}, ${C.greenDk})` }}>
              {authBusy ? "만드는 중..." : "학급 만들기"}</button>
            <button onClick={() => setScreen(myClasses.length > 0 ? "teacher-classes" : "role")}
              style={{ border: "none", background: "transparent", color: C.inkSoft, fontSize: 13, cursor: "pointer" }}>← 뒤로</button>
          </div>
        )}

        {/* 선생님: 학급 코드 발급 완료 */}
        {screen === "teacher-code" && createdClass && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column",
            alignItems: "center", justifyContent: "center", padding: 28, gap: 14 }}>
            <div style={{ fontSize: 40 }}>🎉</div>
            <div className="cs-jua" style={{ fontSize: 20, color: C.greenDk }}>학급이 만들어졌어요!</div>
            <div style={{ fontSize: 13, color: C.inkSoft, textAlign: "center" }}>학생들에게 이 코드를 알려주세요.</div>
            <div className="cs-jua" style={{ fontSize: 34, color: C.gold, background: "#fff", padding: "16px 32px",
              borderRadius: 18, border: `2px dashed ${C.gold}`, letterSpacing: 2 }}>{createdClass.code}</div>
            <button onClick={() => setScreen("main")} className="cs-jua" style={{ marginTop: 10, padding: "14px 36px", borderRadius: 16,
              border: "none", fontSize: 16, color: "#fff", cursor: "pointer", background: `linear-gradient(${C.green}, ${C.greenDk})` }}>
              시작하기</button>
          </div>
        )}

        {/* 학생: 학급 코드 + 닉네임 + PIN */}
        {screen === "student-join" && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column",
            padding: "40px 24px", gap: 12, justifyContent: "center" }}>
            <div className="cs-jua" style={{ fontSize: 22, color: C.greenDk, marginBottom: 4 }}>🧒 학생으로 참여</div>
            <label style={{ fontSize: 13, color: C.inkSoft }}>학급 코드</label>
            <input value={studentJoinForm.code} onChange={(e) => setStudentJoinForm((f) => ({ ...f, code: e.target.value }))}
              placeholder="선생님이 알려준 코드" style={{ padding: "13px 15px", borderRadius: 14, border: "1.5px solid #d9d2c2",
                fontSize: 15, fontFamily: "inherit", outline: "none", background: "#fff", color: C.ink }} />
            <label style={{ fontSize: 13, color: C.inkSoft }}>닉네임</label>
            <input value={studentJoinForm.nickname} onChange={(e) => setStudentJoinForm((f) => ({ ...f, nickname: e.target.value }))}
              placeholder="이름 대신 쓸 닉네임" style={{ padding: "13px 15px", borderRadius: 14, border: "1.5px solid #d9d2c2",
                fontSize: 15, fontFamily: "inherit", outline: "none", background: "#fff", color: C.ink }} />
            <label style={{ fontSize: 13, color: C.inkSoft }}>PIN 4자리 (처음이면 새로 정하기, 두 번째면 이전과 동일하게)</label>
            <input value={studentJoinForm.pin} onChange={(e) => setStudentJoinForm((f) => ({ ...f, pin: e.target.value.replace(/\D/g, "").slice(0, 4) }))}
              placeholder="숫자 4자리" inputMode="numeric" style={{ padding: "13px 15px", borderRadius: 14, border: "1.5px solid #d9d2c2",
                fontSize: 15, fontFamily: "inherit", outline: "none", background: "#fff", color: C.ink, letterSpacing: 4 }} />
            {authError && <div style={{ color: "#d15b5b", fontSize: 13 }}>{authError}</div>}
            <button onClick={handleStudentJoin} disabled={authBusy} className="cs-jua" style={{ marginTop: 10, padding: 15, borderRadius: 16,
              border: "none", fontSize: 17, color: "#fff", cursor: authBusy ? "default" : "pointer",
              background: authBusy ? "#c3ccbe" : `linear-gradient(${C.green}, ${C.greenDk})` }}>
              {authBusy ? "확인 중..." : "참여하기"}</button>
            <button onClick={() => setScreen("role")} style={{ border: "none", background: "transparent",
              color: C.inkSoft, fontSize: 13, cursor: "pointer" }}>← 뒤로</button>
          </div>
        )}

        {screen === "main" && (
          <>
            <div style={{ minHeight: "100vh", paddingBottom: 68 }}>

              {/* ── 숲 탭 ── */}
              {tab === "forest" && (
                <>
                  {isPaused && (
                    <div style={{ margin: "10px 18px 0", padding: "9px 14px", borderRadius: 12, background: "#fff3d6",
                      border: "1px solid #f0d99a", color: "#8a6d1f", fontSize: 12.5, textAlign: "center" }}>
                      ⏸ 챌린지가 잠시 멈춰있어요. D-day는 늘어나지 않지만, 읽기는 계속할 수 있어요.</div>
                  )}
                  <div style={{ padding: "16px 18px 10px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <div>
                      <div className="cs-jua" style={{ fontSize: 23, color: C.greenDk }}>🌱 새싹책방</div>
                      {classInfo && (
                        <div style={{ fontSize: 11, color: C.inkSoft, marginTop: 1 }}>
                          {classInfo.name ? `${classInfo.name} · ` : ""}코드 {classInfo.code}
                          {role === "student" && studentInfo ? ` · ${studentInfo.nickname}` : ""}
                        </div>
                      )}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      {role === "teacher" && (
                        <button onClick={() => setShowTeacher(true)} style={{ border: "none", background: "#ffffffcc",
                          borderRadius: 20, padding: "5px 12px", fontSize: 12, color: C.greenDk, cursor: "pointer" }}>👩‍🏫 반 관리</button>
                      )}
                      <div style={{ background: "#ffffffcc", borderRadius: 20, padding: "5px 13px", fontSize: 13 }}>🗓️ {daysSinceStart} / {challengeDays}</div>
                    </div>
                  </div>
                  {classmatesError && (
                    <div style={{ margin: "0 18px 8px", background: "#fde8e8", border: "1px solid #e0a0a0", borderRadius: 10,
                      padding: "8px 12px", fontSize: 12, color: "#8a2c2c" }}>
                      학급원 정보 오류: {classmatesError}
                    </div>
                  )}
                  {lab3d ? (
                    /* 3D 정원일 때: 정원을 크게 보이도록 반 목표·우리 반 숲을 얇은 두 줄로 */
                    <div style={{ padding: "0 14px 2px" }}>
                      <div style={{ background: "#fff", borderRadius: 14, padding: "8px 12px 9px", border: `1px solid ${goalMet ? C.leafL : "#eee5d3"}` }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span className="cs-jua" style={{ fontSize: 13, color: C.greenDk, whiteSpace: "nowrap" }}>🎯 오늘 {joinedToday}/{TOTAL}명</span>
                          <div style={{ flex: 1, position: "relative", height: 8, background: "#eef2e8", borderRadius: 5 }}>
                            <div style={{ width: `${todayRate}%`, height: "100%", borderRadius: 5, transition: "width .5s ease",
                              background: goalMet ? `linear-gradient(90deg, ${C.gold}, #f0b73f)` : `linear-gradient(90deg, ${C.leafL}, ${C.green})` }} />
                            <div style={{ position: "absolute", left: `${goalPct}%`, top: -3, bottom: -3, width: 2, background: C.greenDk, borderRadius: 2 }} />
                          </div>
                          <span className="cs-hand" style={{ fontSize: 13, color: goalMet ? C.gold : C.green, whiteSpace: "nowrap" }}>
                            {TOTAL === 0 ? "아직 없어요" : goalMet ? "달성! 🎉" : `${remain}명 더 🌟`}</span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6 }}>
                          <span style={{ fontSize: 11.5, color: C.inkSoft, whiteSpace: "nowrap" }}>🌳 우리 반 숲 {classPct}%</span>
                          <div style={{ flex: 1, height: 5, background: "#eef2e8", borderRadius: 3, overflow: "hidden" }}>
                            <div style={{ width: `${classPct}%`, height: "100%", borderRadius: 3, background: `linear-gradient(90deg, ${C.leafL}, ${C.green})`, transition: "width .6s ease" }} /></div>
                          <span style={{ fontSize: 11, color: C.inkSoft, whiteSpace: "nowrap" }}>목표 {goalPct}% · {challengeDays}일</span>
                        </div>
                        {TOTAL === 0 && role === "teacher" && classInfo?.code && (
                          <div style={{ fontSize: 11, color: C.inkSoft, marginTop: 4 }}>학급 코드 <b>{classInfo.code}</b>를 학생들에게 알려주세요!</div>
                        )}
                      </div>
                    </div>
                  ) : (<>
                  <div style={{ padding: "0 18px 4px" }}>
                    <div style={{ background: "#fff", borderRadius: 16, padding: "12px 14px", border: `1px solid ${goalMet ? C.leafL : "#eee5d3"}` }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 7 }}>
                        <span className="cs-jua" style={{ fontSize: 14.5, color: C.greenDk }}>🎯 오늘의 반 목표</span>
                        <span style={{ fontSize: 12, color: C.inkSoft }}>목표 참여율 {goalPct}%</span>
                      </div>
                      <div style={{ position: "relative", height: 12, background: "#eef2e8", borderRadius: 7, overflow: "visible" }}>
                        <div style={{ width: `${todayRate}%`, height: "100%", borderRadius: 7,
                          background: goalMet ? `linear-gradient(90deg, ${C.gold}, #f0b73f)` : `linear-gradient(90deg, ${C.leafL}, ${C.green})`, transition: "width .5s ease" }} />
                        <div style={{ position: "absolute", left: `${goalPct}%`, top: -3, bottom: -3, width: 2, background: C.greenDk, borderRadius: 2 }} />
                        <div style={{ position: "absolute", left: `${goalPct}%`, top: -16, transform: "translateX(-50%)", fontSize: 11 }}>🚩</div>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 7 }}>
                        <span style={{ fontSize: 12.5, color: C.ink }}>오늘 {joinedToday}/{TOTAL}명 참여 ({todayRate}%)</span>
                        <span className="cs-hand" style={{ fontSize: 14, color: goalMet ? C.gold : C.green }}>
                          {TOTAL === 0 ? "아직 참여한 학생이 없어요" : goalMet ? "오늘 목표 달성! 다 함께 해냈어요 🎉" : `${remain}명만 더 하면 달성! 🌟`}</span>
                      </div>
                      {TOTAL === 0 && role === "teacher" && classInfo?.code && (
                        <div style={{ fontSize: 11.5, color: C.inkSoft, marginTop: 4 }}>학급 코드 <b>{classInfo.code}</b>를 학생들에게 알려주세요!</div>
                      )}
                    </div>
                  </div>
                  <div style={{ padding: "0 18px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: C.inkSoft, marginBottom: 4 }}>
                      <span>우리 반 숲 ({challengeDays}일 누적)</span><span>{classPct}%</span></div>
                    <div style={{ height: 9, background: "#ffffff88", borderRadius: 6, overflow: "hidden" }}>
                      <div style={{ width: `${classPct}%`, height: "100%", borderRadius: 6, background: `linear-gradient(90deg, ${C.leafL}, ${C.green})`, transition: "width .6s ease" }} /></div>
                  </div>
                  </>)}
                  {lab3d ? (
                    <React.Suspense fallback={<div style={{ padding: 60, textAlign: "center", color: C.inkSoft, fontSize: 14 }}>정원 문을 여는 중…</div>}>
                      <Garden3D
                        classInfo={classInfo} studentInfo={studentInfo} role={isReader ? "student" : role}
                        myDress={myDress} dressReady={dressReady} onSaveDress={saveDress}
                        myDecor={myDecor} onSaveDecor={saveDecor}
                        trees={gardenOrder.map((id) => allTrees.find((t) => t.id === id)).filter((t) => t && !t.teacher).map((t) => ({ id: t.id, deco: t.deco, nick: t.nick, stage: t.stage, me: !!t.me, acc: (t.accessories || []).slice(0, MAX_EQUIPPED_ACCESSORIES) }))}
                        teacherTree={(() => { const t = allTrees.find((x) => x.teacher); return t ? { id: t.id, deco: t.deco, nick: t.nick, stage: t.stage, me: !!t.me, acc: (t.accessories || []).slice(0, MAX_EQUIPPED_ACCESSORIES)  } : null; })()}
                        classStage={communalStageInfo.stage} waterReady={waterReady} waterLeft={waterLeft} onWater={handleWater}
                        onTapTree={(id) => { const t = allTrees.find((x) => x.id === id); if (t) setSelected(t); }}
                        onTapClassTree={() => setShowCommunalDetail(true)}
                        onGoLibrary={() => { setTab("read"); window.scrollTo(0, 0); }}
                        onUnsupported={() => { setLab3d(false); showToast("이 기기에서는 3D 정원을 열 수 없어서 기본 화면으로 보여드려요."); }}
                        showToast={showToast}
                      />
                    </React.Suspense>
                  ) : (
                  <div style={{ position: "relative", width: "100%", aspectRatio: "941 / 1672", marginTop: 4, overflow: "hidden",
                    backgroundImage: `url(${forestBg})`, backgroundSize: "100% 100%", backgroundRepeat: "no-repeat" }}>
                    <div style={{ position: "absolute", left: "14%", top: "18%", fontSize: 20, zIndex: 40, animation: "cs-float 6s ease-in-out infinite" }}>🦋</div>
                    <div style={{ position: "absolute", right: "12%", top: "44%", fontSize: 15, zIndex: 40, animation: "cs-float 7s ease-in-out infinite .8s" }}>🦋</div>
                    <div onClick={() => setShowCommunalDetail(true)} style={{ position: "absolute", left: `${FOREST_CENTER_X}%`, top: `${FOREST_CENTER_Y}%`,
                      transform: "translate(-50%,-100%)", zIndex: Z.communal, cursor: "pointer",
                      display: "flex", flexDirection: "column", alignItems: "center", animation: bloomPulse ? "cs-pulse 1.2s ease" : "none" }}>
                      <div style={{ animation: bloomPulse ? "none" : "cs-sway 8s ease-in-out infinite", transformOrigin: "bottom center" }}>
                        <CommunalTree size={116} pct={communalPct} stage={communalStageInfo.stage} /></div>
                      <div style={{ marginTop: 1, background: "#fff", padding: "3px 13px", borderRadius: 16, fontSize: 12, color: C.greenDk,
                        boxShadow: "0 2px 6px #0002", border: `1px solid ${C.leafL}` }} className="cs-jua">🌳 우리 반 나무</div>
                    </div>
                    {forestRings.map((ring, ringIndex) => {
                      const scale = Math.max(0.62, 1 - ringIndex * 0.1);
                      const n = ring.members.length;
                      const angleOffset = (360 / (2 * Math.max(n, 1))) * (ringIndex % 2);
                      return ring.members.map((t, i) => {
                        const angleDeg = angleOffset + (360 / n) * i - 90;
                        const rad = (angleDeg * Math.PI) / 180;
                        const leftPct = FOREST_CENTER_X + ring.radius * 100 * Math.cos(rad);
                        const topPct = FOREST_CENTER_Y + ring.radius * 100 * Math.sin(rad) * FOREST_IMAGE_ASPECT;
                        return (
                          <div key={t.me ? "me" : t.id} onClick={() => setSelected(t)} style={{ position: "absolute", left: `${leftPct}%`, top: `${topPct}%`,
                            transform: "translate(-50%,-100%)", zIndex: 10 + ringIndex, cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center" }}>
                            <div style={{ animation: t.reading ? "cs-sway 2.6s ease-in-out infinite" : "none", transformOrigin: "bottom center" }}>
                              <Tree stage={t.stage} size={58 * scale} reading={t.reading} accessories={t.accessories} /></div>
                            <div style={{ marginTop: 1, background: t.me ? "#fff" : "#ffffffcc", border: t.me ? `2px solid ${C.gold}` : "1px solid #fff",
                              borderRadius: 9, padding: "1px 5px", textAlign: "center", boxShadow: "0 2px 4px #0000000f" }}>
                              <div className="cs-hand" style={{ fontSize: 12, lineHeight: 1.1, color: C.greenDk, maxWidth: 52, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.nick}</div>
                              {t.reading && <div style={{ fontSize: 7.5, color: C.green, animation: "cs-shimmer 1.4s infinite" }}>독서중…</div>}
                            </div>
                          </div>
                        );
                      });
                    })}
                  </div>
                  )}
                  {/* 3D 정원은 화면 아래까지 꽉 차고 안내는 정원 안에 잠깐 뜸 → 아래 띠는 앨범이 있을 때만 */}
                  {(!lab3d || albums.length > 0) && <div style={{ textAlign: "center", fontSize: 12, color: "#4b6b3f", background: "#DDE9D3", marginTop: lab3d ? 0 : 6, padding: lab3d ? "4px 0 14px" : "16px 0 14px" }}>{!lab3d && "나무를 누르면 그 친구가 읽는 책이 보여요 🌿"}
                    {albums.length > 0 && (
                      <div>
                        <button onClick={() => { setAlbumView(null); setShowAlbums(true); }} className="cs-jua" style={{ marginTop: 10,
                          border: `1.5px solid ${C.green}`, background: "#fff", color: C.greenDk, borderRadius: 16, padding: "9px 18px",
                          fontSize: 13.5, cursor: "pointer" }}>📚 지난 숲 앨범 ({albums.length})</button>
                      </div>
                    )}
                  </div>}
                </>
              )}

              {/* ── 책 찾기 탭 ── */}
              {tab === "search" && (
                <div style={{ padding: "18px 18px 0" }}>
                  <div className="cs-jua" style={{ fontSize: 22, color: C.greenDk }}>🔍 책 찾기</div>
                  <div style={{ fontSize: 12.5, color: C.inkSoft, margin: "3px 0 12px" }}>읽을 책을 골라 내 나무에 걸어두세요.</div>
                  <div style={{ background: "#fff", borderRadius: 14, padding: "10px 14px", marginBottom: 8, display: "flex",
                    alignItems: "center", gap: 8, border: "1px solid #eadfce" }}>
                    <span style={{ fontSize: 14, color: C.greenDk }}>지금 읽는 책</span>
                    <span className="cs-jua" style={{ fontSize: 15, color: C.ink }}>{myBook || "아직 없어요"}</span>
                  </div>
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="제목이나 작가를 검색해보세요"
                    style={{ width: "100%", padding: "13px 15px", borderRadius: 14, border: "1.5px solid #d9d2c2", fontSize: 15,
                      fontFamily: "inherit", outline: "none", background: "#fff", color: C.ink, marginBottom: 12 }} />
                  <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
                    {searching && (
                      <div style={{ textAlign: "center", color: C.inkSoft, fontSize: 13, padding: 20 }}>검색 중...</div>
                    )}
                    {searchError && (
                      <div style={{ textAlign: "center", color: "#d15b5b", fontSize: 13, padding: 20 }}>{searchError}</div>
                    )}
                    {!searching && !searchError && query.trim() && results.map((b, i) => (
                      <BookCard key={i} book={b} selected={myBook === b.title} onChoose={() => chooseBook(b)} onDetail={() => setBookDetail(b)} />
                    ))}
                    {!searching && !searchError && query.trim() && results.length === 0 && (
                      <div style={{ textAlign: "center", color: C.inkSoft, fontSize: 13, padding: "20px 0 4px" }}>검색 결과가 없어요. 다른 낱말로 찾아볼까요?</div>
                    )}
                    {!searching && !searchError && query.trim() && (
                      <button onClick={() => chooseBook({ title: query.trim(), author: "", cover: null })} className="cs-jua"
                        style={{ border: `1.5px dashed ${C.green}`, background: "#fff", color: C.greenDk, borderRadius: 14,
                          padding: "12px 14px", fontSize: 13.5, cursor: "pointer", marginTop: 2 }}>
                        ✏️ 찾는 책이 없나요? "{query.trim()}"(으)로 직접 등록하기</button>
                    )}
                    {!query.trim() && (
                      <>
                        <div className="cs-jua" style={{ fontSize: 15, color: C.greenDk, margin: "6px 0 2px" }}>🔥 요즘 인기있는 책</div>
                        {bestsellersLoading && (
                          <div style={{ textAlign: "center", color: C.inkSoft, fontSize: 13, padding: 20 }}>불러오는 중...</div>
                        )}
                        {bestsellersError && (
                          <div style={{ textAlign: "center", color: "#d15b5b", fontSize: 13, padding: 20 }}>{bestsellersError}</div>
                        )}
                        {!bestsellersLoading && !bestsellersError && bestsellers.length === 0 && (
                          <div style={{ textAlign: "center", color: C.inkSoft, fontSize: 13, padding: 20 }}>베스트셀러 정보가 아직 연결되지 않았어요.</div>
                        )}
                        {bestsellers.map((b, i) => (
                          <BookCard key={i} book={b} selected={myBook === b.title} onChoose={() => chooseBook(b)} onDetail={() => setBookDetail(b)} />
                        ))}
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* ── 읽기 탭 (시험 기능을 켠 기기만): 3D 도서관 ── */}
              {tab === "read" && lab3d && (
                <React.Suspense fallback={<div style={{ padding: 60, textAlign: "center", color: C.inkSoft, fontSize: 14 }}>도서관 문을 여는 중…</div>}>
                  <Library3D
                    classInfo={classInfo} studentInfo={studentInfo} role={isReader ? "student" : role} reading={reading}
                    myDress={myDress} dressReady={dressReady} onSaveDress={saveDress}
                    myBook={myBook} doneToday={doneToday} dailyTargetMinutes={dailyTargetMinutes}
                    resumeMinutes={Math.floor(getResumeElapsed(false) / 60)} bonusResumeMinutes={Math.floor(getResumeElapsed(true) / 60)}
                    extraToday={extraToday} extraTotal={extraTotal}
                    onStartTarget={() => startReading("target")} onStartFree={() => startReading("free")} onStartBonus={() => startReading("free", true)}
                    onPickBook={() => setTab("search")} onCompleteBook={handleCompleteBook}
                    onTapFriend={(f) => { const m = classmates.find((c) => c.id === f.id); if (m) setSelected(m); else showToast(`${f.nick || "친구"}${f.state === "read" ? " · 읽는 중 📖" : ""}`); }}
                    onUnsupported={() => { setLab3d(false); showToast("이 기기에서는 3D 도서관을 열 수 없어서 기본 화면으로 보여드려요."); }}
                    showToast={showToast} waterLeft={waterLeft} onGoGarden={() => { setTab("forest"); window.scrollTo(0, 0); }}
                    timer={reading ? { mm, ss, secs, readMode, isBonusRead, minRequired: isBonusRead ? 600 : dailyTargetMinutes * 60, onPause: pauseReading, onFinish: finishManual } : null}
                  />
                </React.Suspense>
              )}

              {/* ── 읽기 탭 ── */}
              {tab === "read" && !lab3d && (
                <div style={{ padding: "40px 24px", display: "flex", flexDirection: "column", alignItems: "center", minHeight: "70vh", justifyContent: "center" }}>
                  <Tree stage={myStage} size={150} accessories={equippedAccessories} />
                  <div style={{ fontSize: 13, color: C.inkSoft, marginTop: 10 }}>오늘 읽을 책</div>
                  <div className="cs-jua" style={{ fontSize: 22, color: C.greenDk, marginBottom: 4 }}>{myBook || "아직 없어요"}</div>
                  {myBook && (
                    <button onClick={() => setTab("search")} style={{ border: "none", background: "transparent", color: C.inkSoft,
                      fontSize: 12, textDecoration: "underline", textDecorationStyle: "dotted", cursor: "pointer", marginBottom: 4 }}>
                      📚 읽는 책 바꾸기</button>
                  )}
                  {myBook && isReader && (
                    <button onClick={handleCompleteBook} style={{ border: "none", background: "transparent", color: C.gold,
                      fontSize: 12.5, textDecoration: "underline", cursor: "pointer", marginBottom: 8 }}>
                      🍎 이 책 다 읽었어요 (완독하기)</button>
                  )}
                  {doneToday ? (
                    <>
                      <div className="cs-jua" style={{ background: "#fff", color: C.greenDk, textAlign: "center", padding: "16px 24px",
                        borderRadius: 18, fontSize: 16, border: `1px solid ${C.leafL}`, marginTop: 10 }}>오늘 물주기 완료 🌸<br />내일 또 만나요!</div>
                      {isReader && myBook && (
                        <>
                          <div style={{ fontSize: 12, color: C.inkSoft, textAlign: "center", margin: "14px 0 8px", maxWidth: 260 }}>
                            더 읽고 싶으면 자유롭게 읽어서 우리 반 나무에 보너스로 기여하고 악세서리도 받아보세요!
                            <div style={{ marginTop: 4, color: C.greenDk }}>⏱️ 더 읽은 시간: 오늘 {extraToday}분 · 누적 {extraTotal}분</div></div>
                          <button onClick={() => startReading("free", true)} className="cs-jua" style={{ padding: "13px 22px", borderRadius: 18,
                            fontSize: 14.5, color: C.greenDk, cursor: "pointer", background: "#fff", border: `1.5px solid ${C.green}` }}>
                            {getResumeElapsed(true) > 0
                              ? `▶ 보너스 이어서 읽기 (${Math.floor(getResumeElapsed(true) / 60)}분 읽음)`
                              : "⏱ 자유롭게 더 읽기 (보너스)"}</button>
                        </>
                      )}
                    </>
                  ) : !myBook ? (
                    <>
                      <div style={{ fontSize: 13, color: C.inkSoft, textAlign: "center", marginBottom: 20, maxWidth: 260 }}>
                        먼저 읽을 책을 골라주세요.</div>
                      <button onClick={() => setTab("search")} className="cs-jua" style={{ border: "none", padding: "15px 34px", borderRadius: 18,
                        fontSize: 16, color: "#fff", cursor: "pointer", background: `linear-gradient(${C.green}, ${C.greenDk})` }}>
                        🔍 책 찾으러 가기</button>
                    </>
                  ) : (
                    <>
                      <div style={{ fontSize: 13, color: C.inkSoft, textAlign: "center", marginBottom: 22, maxWidth: 260 }}>
                        읽고 느낀 점 한 줄을 남기면 나무에 물을 줄 수 있어요.</div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 10, width: "100%", maxWidth: 280 }}>
                        <button onClick={() => startReading("target")} className="cs-jua" style={{ border: "none", padding: "16px 20px", borderRadius: 20,
                          fontSize: 18, color: "#fff", cursor: "pointer", background: `linear-gradient(${C.green}, ${C.greenDk})`, boxShadow: "0 6px 16px #3f7e4e55" }}>
                          {getResumeElapsed(false) > 0
                            ? `▶ 이어서 읽기 (${Math.floor(getResumeElapsed(false) / 60)}분 읽음)`
                            : `📖 ${dailyTargetMinutes}분 읽기 시작`}</button>
                        <button onClick={() => startReading("free")} className="cs-jua" style={{ padding: "14px 20px", borderRadius: 20,
                          fontSize: 15, color: C.greenDk, cursor: "pointer", background: "#fff", border: `1.5px solid ${C.green}` }}>
                          ⏱ 자유롭게 읽기</button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* ── 내 기록 탭 ── */}
              {tab === "log" && (
                <div style={{ padding: "18px 18px 0" }}>
                  <div className="cs-jua" style={{ fontSize: 22, color: C.greenDk }}>📔 내 기록</div>
                  {!unlocked ? (
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", padding: "50px 0" }}>
                      <div style={{ fontSize: 40 }}>🔒</div>
                      <div style={{ fontSize: 14, color: C.ink, margin: "10px 0 4px" }}>내 느낀점은 나만 볼 수 있어요</div>
                      <div style={{ fontSize: 12, color: C.inkSoft, marginBottom: 18 }}>비밀번호 4자리를 입력하세요</div>
                      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
                        {[0, 1, 2, 3].map((i) => (
                          <div key={i} style={{ width: 16, height: 16, borderRadius: "50%", background: pin.length > i ? C.green : "#d7ddd2" }} />
                        ))}
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 64px)", gap: 10 }}>
                        {[1, 2, 3, 4, 5, 6, 7, 8, 9, "←", 0, "✓"].map((k, i) => (
                          <button key={i} disabled={pinUnlockBusy} onClick={() => {
                            setPinUnlockError("");
                            if (k === "←") setPin((p) => p.slice(0, -1));
                            else if (k === "✓") handleUnlockPin();
                            else setPin((p) => (p.length < 4 ? p + k : p));
                          }} className="cs-jua" style={{ height: 56, borderRadius: 14, border: "none", fontSize: 20,
                            background: k === "✓" ? C.green : "#fff", color: k === "✓" ? "#fff" : C.ink, cursor: "pointer", boxShadow: "0 2px 5px #0000000d" }}>{k}</button>
                        ))}
                      </div>
                      {pinUnlockError && <div style={{ color: "#d15b5b", fontSize: 12.5, marginTop: 14 }}>{pinUnlockError}</div>}
                    </div>
                  ) : (
                    <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
                      <div data-extra-total style={{ background: "#fff", borderRadius: 16, padding: "12px 14px", border: "1px solid #eee5d3", display: "flex", alignItems: "center", gap: 12 }}>
                        <div style={{ fontSize: 26 }}>⏱️</div>
                        <div style={{ flex: 1 }}>
                          <div className="cs-jua" style={{ fontSize: 15, color: C.greenDk }}>더 읽은 시간 누적 {extraTotal}분</div>
                          <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 2 }}>오늘 {extraToday}분 · 목표 시간보다 더 읽은 시간(보너스 포함)이에요</div>
                        </div>
                      </div>
                      {myCompletedBooks.length > 0 && (
                        <div style={{ background: "#fff", borderRadius: 16, padding: 14, border: "1px solid #eee5d3" }}>
                          <div className="cs-jua" style={{ fontSize: 15, color: C.greenDk, marginBottom: 10 }}>
                            🍎 완독한 책장 ({myCompletedBooks.length}권)</div>
                          <div style={{ display: "flex", gap: 12, overflowX: "auto", paddingBottom: 4 }}>
                            {myCompletedBooks.map((b) => (
                              <div key={b.id} style={{ flexShrink: 0, width: 64, textAlign: "center" }}>
                                <Cover title={b.title} cover={b.cover_url} size={56} />
                                <div style={{ fontSize: 10, color: C.inkSoft, marginTop: 5, lineHeight: 1.25,
                                  display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{b.title}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      <div style={{ fontSize: 12.5, color: C.inkSoft }}>지금까지 {myLog.length}일 기록했어요 🌱</div>
                      {myLog.length === 0 && (
                        <div style={{ textAlign: "center", color: C.inkSoft, fontSize: 13, padding: 24 }}>
                          아직 기록이 없어요. 오늘 첫 기록을 남겨볼까요? 📖</div>
                      )}
                      {myLog.map((e, i) => (
                        <div key={i} style={{ background: "#fff", borderRadius: 14, padding: 14, border: "1px solid #eee5d3" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, gap: 8 }}>
                            <span className="cs-jua" style={{ fontSize: 14, color: C.greenDk }}>{e.date}</span>
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <span style={{ fontSize: 11.5, color: C.inkSoft }}>📖 {e.book}{e.minutes ? ` · ${e.minutes}분` : ""}{e.pages ? ` · ${e.pages}쪽` : ""}</span>
                              {e.id && isReader && (
                                <button onClick={() => handleOpenEditLog(e)} style={{ border: "none", background: "transparent",
                                  color: C.green, fontSize: 11, cursor: "pointer", textDecoration: "underline", padding: 0, whiteSpace: "nowrap" }}>✏️ 수정</button>
                              )}
                            </div>
                          </div>
                          {e.quote && (
                            <div style={{ fontSize: 12.5, color: C.greenDk, lineHeight: 1.5, marginBottom: 6, fontStyle: "italic" }}>
                              📖 {e.quote}</div>
                          )}
                          <div style={{ fontSize: 14, color: C.ink, lineHeight: 1.5 }}>“{e.note}”</div>
                        </div>
                      ))}
                      {role === "student" && studentInfo?.id && (
                        <button onClick={() => { setGuideTab("student"); setShowGuide(true); }} style={{ border: "none",
                          background: "transparent", color: C.inkSoft, fontSize: 12.5, cursor: "pointer", padding: 0,
                          textDecoration: "underline", textDecorationStyle: "dotted", alignSelf: "flex-start" }}>📖 사용법 다시 보기</button>
                      )}
                      {isReader && (
                        <div style={{ background: "#fff", borderRadius: 16, padding: 14, border: "1px solid #eee5d3", marginTop: 4 }}>
                          <div className="cs-jua" style={{ fontSize: 14.5, color: C.greenDk, marginBottom: 4 }}>🎀 나무 꾸미기</div>
                          <div style={{ fontSize: 11.5, color: C.inkSoft, marginBottom: 10 }}>
                            자유롭게 읽기로 목표 시간을 10분 넘길 때마다 악세서리를 하나씩 받아요. 눌러서 내 나무에 달아보세요 (최대 {MAX_EQUIPPED_ACCESSORIES}개).</div>
                          <div style={{ display: "flex", justifyContent: "center", marginBottom: 12 }}>
                            <Tree stage={myStage} size={92} accessories={equippedAccessories} />
                          </div>
                          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
                            {Object.entries(ACCESSORY_CATALOG).map(([type, info]) => {
                              const count = accessoryCounts[type] || 0;
                              const isEquipped = equippedAccessories.includes(type);
                              const owned = count > 0;
                              return (
                                <button key={type} onClick={() => handleToggleAccessory(type)} disabled={!owned || equipBusy}
                                  style={{ position: "relative", padding: "10px 4px", borderRadius: 12, textAlign: "center",
                                    border: isEquipped ? `2px solid ${C.green}` : "1px solid #e2dac9",
                                    background: isEquipped ? "#eaf5ec" : owned ? "#fff" : "#f2efe8",
                                    opacity: owned ? 1 : 0.5, cursor: owned ? "pointer" : "not-allowed" }}>
                                  <div style={{ fontSize: 24 }}>{info.emoji}</div>
                                  <div style={{ fontSize: 11, color: C.ink, marginTop: 2 }}>{info.name}</div>
                                  <div style={{ fontSize: 10, color: C.inkSoft }}>{owned ? `${count}개 보유` : "아직 없어요"}</div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      {role === "student" && studentInfo?.id && (
                        <div style={{ background: "#fff", borderRadius: 16, padding: 14, border: "1px solid #eee5d3" }}>
                          <div className="cs-jua" style={{ fontSize: 14.5, color: C.greenDk, marginBottom: 8 }}>🔑 비밀번호(PIN) 바꾸기</div>
                          <input
                            type="password" inputMode="numeric" maxLength={4}
                            value={changePinForm.oldPin}
                            onChange={(e) => setChangePinForm((f) => ({ ...f, oldPin: e.target.value.replace(/\D/g, "").slice(0, 4) }))}
                            placeholder="현재 PIN 4자리"
                            style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: "1px solid #ddd6c3", fontSize: 14, marginBottom: 8, boxSizing: "border-box" }}
                          />
                          <input
                            type="password" inputMode="numeric" maxLength={4}
                            value={changePinForm.newPin}
                            onChange={(e) => setChangePinForm((f) => ({ ...f, newPin: e.target.value.replace(/\D/g, "").slice(0, 4) }))}
                            placeholder="새 PIN 4자리"
                            style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: "1px solid #ddd6c3", fontSize: 14, marginBottom: 8, boxSizing: "border-box" }}
                          />
                          {changePinMessage && <div style={{ fontSize: 12.5, color: changePinMessage === "PIN이 바뀌었어요!" ? C.greenDk : "#d15b5b", marginBottom: 8 }}>{changePinMessage}</div>}
                          <button
                            onClick={handleChangeStudentPin} disabled={changePinBusy}
                            style={{ width: "100%", padding: 11, borderRadius: 10, border: "none", background: C.green, color: "#fff",
                              fontSize: 14, cursor: "pointer", opacity: changePinBusy ? 0.6 : 1 }}
                          >{changePinBusy ? "처리 중..." : "PIN 바꾸기"}</button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ── 랭킹 탭 ── */}
              {tab === "rank" && (
                <div style={{ padding: "18px 18px 0" }}>
                  <div className="cs-jua" style={{ fontSize: 22, color: C.greenDk }}>🏆 이주의 주인공</div>
                  <div style={{ fontSize: 12.5, color: C.inkSoft, margin: "2px 0 16px" }}>매주 월요일 새로 시작해요. 누구나 주인공이 될 수 있어요!</div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    {realBadges.map((b, i) => (
                      <div key={i} style={{ background: "#fff", borderRadius: 16, padding: "16px 12px", textAlign: "center", border: "1px solid #eee5d3" }}>
                        <div style={{ fontSize: 32 }}>{b.icon}</div>
                        <div className="cs-jua" style={{ fontSize: 14, color: C.gold, marginTop: 4 }}>이주의 {b.title}</div>
                        {b.holder ? (
                          <>
                            <div className="cs-hand" style={{ fontSize: 20, color: C.greenDk, lineHeight: 1.1 }}>{b.holder.nick}</div>
                            <div style={{ fontSize: 10.5, color: C.inkSoft, marginTop: 2 }}>{b.detail(b.holder)}</div>
                          </>
                        ) : (
                          <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 6 }}>아직 없어요</div>
                        )}
                      </div>
                    ))}
                  </div>
                  <div style={{ marginTop: 16, background: "#fff", borderRadius: 16, padding: "14px 16px", border: "1px solid #eee5d3" }}>
                    <div className="cs-jua" style={{ fontSize: 15, color: C.greenDk, marginBottom: 8 }}>🐿️ 참여왕 TOP 3</div>
                    {topDays.length === 0 && <div style={{ fontSize: 12.5, color: C.inkSoft, padding: "6px 0" }}>아직 기록이 없어요.</div>}
                    {topDays.map((s, i) => (
                      <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 0", borderBottom: i < topDays.length - 1 ? "1px dashed #eee5d3" : "none" }}>
                        <span style={{ fontSize: 14 }}>{["🥇", "🥈", "🥉"][i]} <span className="cs-hand" style={{ fontSize: 17, color: C.ink }}>{s.nick}</span></span>
                        <span style={{ fontSize: 12.5, color: C.inkSoft }}>누적 {s.days}일</span>
                      </div>
                    ))}
                  </div>
                  <div style={{ marginTop: 12, background: "#fff", borderRadius: 16, padding: "14px 16px", border: "1px solid #eee5d3" }}>
                    <div className="cs-jua" style={{ fontSize: 15, color: C.greenDk, marginBottom: 8 }}>🍎 완독왕 TOP 3</div>
                    {topBooks.length === 0 && <div style={{ fontSize: 12.5, color: C.inkSoft, padding: "6px 0" }}>아직 완독한 책이 없어요.</div>}
                    {topBooks.map((s, i) => (
                      <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 0", borderBottom: i < topBooks.length - 1 ? "1px dashed #eee5d3" : "none" }}>
                        <span style={{ fontSize: 14 }}>{["🥇", "🥈", "🥉"][i]} <span className="cs-hand" style={{ fontSize: 17, color: C.ink }}>{s.nick}</span></span>
                        <span style={{ fontSize: 12.5, color: C.inkSoft }}>{s.count}권 완독</span>
                      </div>
                    ))}
                  </div>
                  {role === "teacher" && (
                    <button onClick={() => setShowTeacher(true)} style={{ width: "100%", marginTop: 16, padding: 12,
                      borderRadius: 14, border: "1px dashed #cbb98a", background: "#fff", color: C.gold, fontSize: 13.5,
                      cursor: "pointer" }}>👩‍🏫 선생님용 · 반 관리 열기</button>
                  )}
                  {isDemo ? (
                    <button onClick={handleLogout} className="cs-jua" style={{ width: "100%", marginTop: 12, padding: 12,
                      borderRadius: 14, border: `1.5px solid ${C.green}`, background: "#fff", color: C.greenDk, fontSize: 14.5,
                      cursor: "pointer" }}>🔄 체험 처음으로 (학생 ↔ 선생님 바꾸기)</button>
                  ) : (
                  <button onClick={handleLogout} style={{ width: "100%", marginTop: 10, padding: 10,
                    borderRadius: 14, border: "none", background: "transparent", color: C.inkSoft, fontSize: 12.5,
                    cursor: "pointer" }}>로그아웃</button>
                  )}
                </div>
              )}
            </div>

            {/* 하단 탭바 */}
            <div style={{ position: "fixed", bottom: 0, left: 0, right: 0, zIndex: Z.tabbar, display: "flex", justifyContent: "center" }}>
              <div style={{ width: "100%", maxWidth: 440, background: "#fff", borderTop: "1px solid #ececdf",
                display: "flex", justifyContent: "space-around", alignItems: "flex-end", padding: "6px 6px 8px", boxShadow: "0 -2px 12px #0000000a" }}>
                {TABS.map((t) => {
                  const active = tab === t.id;
                  if (t.center) return (
                    <button key={t.id} onClick={() => setTab(t.id)} style={{ border: "none", background: "transparent", cursor: "pointer",
                      display: "flex", flexDirection: "column", alignItems: "center", transform: "translateY(-8px)" }}>
                      <div style={{ width: 48, height: 48, borderRadius: "50%", background: `linear-gradient(${C.green}, ${C.greenDk})`,
                        display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, boxShadow: "0 5px 12px #3f7e4e55",
                        border: "3px solid #fff" }}>{t.icon}</div>
                      <span className="cs-jua" style={{ fontSize: 10.5, color: C.greenDk, marginTop: 1 }}>{t.label}</span>
                    </button>
                  );
                  return (
                    <button key={t.id} onClick={() => setTab(t.id)} style={{ border: "none", background: "transparent", cursor: "pointer",
                      display: "flex", flexDirection: "column", alignItems: "center", gap: 2, flex: 1, opacity: active ? 1 : 0.5 }}>
                      <span style={{ fontSize: 19 }}>{t.icon}</span>
                      <span style={{ fontSize: 10.5, color: active ? C.greenDk : C.inkSoft, fontWeight: active ? 700 : 400 }}>{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {/* 지난 숲 앨범 */}
        {showAlbums && (
          <div style={{ position: "fixed", inset: 0, background: C.paper, zIndex: Z.album, overflowY: "auto" }}>
            <div style={{ maxWidth: 440, margin: "0 auto", paddingBottom: 30 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 18px 8px" }}>
                {albumView ? (
                  <button onClick={() => setAlbumView(null)} style={{ border: "none", background: "transparent", color: C.green,
                    fontSize: 14, cursor: "pointer", padding: 0 }}>← 앨범 목록</button>
                ) : (
                  <div className="cs-jua" style={{ fontSize: 22, color: C.greenDk }}>📚 지난 숲 앨범</div>
                )}
                <button onClick={() => { setShowAlbums(false); setAlbumView(null); }} style={{ border: "none", background: "#00000010",
                  borderRadius: 16, width: 32, height: 32, fontSize: 15, color: C.inkSoft, cursor: "pointer" }}>✕</button>
              </div>

              {!albumView && (
                <div style={{ padding: "0 18px", display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ fontSize: 12.5, color: C.inkSoft, marginBottom: 2 }}>새 챌린지를 시작할 때마다 그동안 키운 숲이 여기에 저장돼요.</div>
                  {albums.length === 0 && (
                    <div style={{ textAlign: "center", color: C.inkSoft, fontSize: 13, padding: 24 }}>아직 저장된 숲이 없어요.</div>
                  )}
                  {albums.map((a) => (
                    <button key={a.id} onClick={() => setAlbumView(a)} style={{ textAlign: "left", background: "#fff", borderRadius: 16,
                      border: "1px solid #eee5d3", padding: "14px 16px", cursor: "pointer", display: "flex", alignItems: "center", gap: 12 }}>
                      <div style={{ fontSize: 30 }}>🌳</div>
                      <div style={{ flex: 1 }}>
                        <div className="cs-jua" style={{ fontSize: 17, color: C.greenDk }}>{a.round_no}기 숲</div>
                        <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 2 }}>{formatDotDate(a.period_start)} ~ {formatDotDate(a.period_end)}</div>
                        <div style={{ fontSize: 12, color: C.ink, marginTop: 2 }}>
                          반 진행률 {Number(a.snapshot?.class_pct) || 0}% · 학생 {(a.snapshot?.students || []).length}명</div>
                      </div>
                      <div style={{ color: C.green, fontSize: 18 }}>›</div>
                    </button>
                  ))}
                </div>
              )}

              {albumView && (
                <>
                  <div style={{ padding: "0 18px 8px" }}>
                    <div className="cs-jua" style={{ fontSize: 22, color: C.greenDk }}>🌳 {albumView.round_no}기 숲</div>
                    <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 1 }}>
                      {albumView.snapshot?.class_name ? `${albumView.snapshot.class_name} · ` : ""}
                      {formatDotDate(albumView.period_start)} ~ {formatDotDate(albumView.period_end)}</div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: C.inkSoft, margin: "10px 0 4px" }}>
                      <span>우리 반 숲 ({albumView.challenge_days}일 누적)</span><span>{albumCommunal.classPct}%</span></div>
                    <div style={{ height: 9, background: "#e6eadf", borderRadius: 6, overflow: "hidden" }}>
                      <div style={{ width: `${albumCommunal.classPct}%`, height: "100%", borderRadius: 6, background: `linear-gradient(90deg, ${C.leafL}, ${C.green})` }} /></div>
                  </div>
                  <div style={{ position: "relative", width: "100%", aspectRatio: "941 / 1672", overflow: "hidden",
                    backgroundImage: `url(${forestBg})`, backgroundSize: "100% 100%", backgroundRepeat: "no-repeat" }}>
                    <div style={{ position: "absolute", left: `${FOREST_CENTER_X}%`, top: `${FOREST_CENTER_Y}%`, transform: "translate(-50%,-100%)",
                      zIndex: Z.communal, display: "flex", flexDirection: "column", alignItems: "center" }}>
                      <CommunalTree size={116} pct={albumCommunal.pct} stage={albumCommunal.stage} />
                      <div style={{ marginTop: 1, background: "#fff", padding: "3px 13px", borderRadius: 16, fontSize: 12, color: C.greenDk,
                        boxShadow: "0 2px 6px #0002", border: `1px solid ${C.leafL}` }} className="cs-jua">🌳 우리 반 나무</div>
                    </div>
                    {albumRings.map((ring, ringIndex) => {
                      const scale = Math.max(0.62, 1 - ringIndex * 0.1);
                      const n = ring.members.length;
                      const angleOffset = (360 / (2 * Math.max(n, 1))) * (ringIndex % 2);
                      return ring.members.map((t, i) => {
                        const rad = ((angleOffset + (360 / n) * i - 90) * Math.PI) / 180;
                        const leftPct = FOREST_CENTER_X + ring.radius * 100 * Math.cos(rad);
                        const topPct = FOREST_CENTER_Y + ring.radius * 100 * Math.sin(rad) * FOREST_IMAGE_ASPECT;
                        const isMe = isReader && t.id === studentInfo?.id;
                        return (
                          <div key={t.id || t.nick} onClick={() => setAlbumTree(t)} style={{ position: "absolute", left: `${leftPct}%`, top: `${topPct}%`,
                            transform: "translate(-50%,-100%)", zIndex: 10 + ringIndex, cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center" }}>
                            <Tree stage={t.stage} size={58 * scale} accessories={t.accessories} />
                            <div style={{ marginTop: 1, background: isMe ? "#fff" : "#ffffffcc", border: isMe ? `2px solid ${C.gold}` : "1px solid #fff",
                              borderRadius: 9, padding: "1px 5px", boxShadow: "0 2px 4px #0000000f" }}>
                              <div className="cs-hand" style={{ fontSize: 12, lineHeight: 1.1, color: C.greenDk, maxWidth: 52, overflow: "hidden",
                                textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.nick}</div>
                            </div>
                          </div>
                        );
                      });
                    })}
                  </div>
                  <div style={{ textAlign: "center", fontSize: 12, color: "#4b6b3f", background: "#DDE9D3", padding: "14px 0" }}>
                    나무를 누르면 그때 기록과 독후감을 볼 수 있어요 📖</div>
                  {role === "teacher" && (
                    <div style={{ padding: "12px 18px 0" }}>
                      <button onClick={() => handleExportAlbum(albumView)} className="cs-jua" style={{ width: "100%", padding: 12, borderRadius: 12,
                        border: "none", background: C.greenDk, color: "#fff", fontSize: 14, cursor: "pointer" }}>
                        📄 이 숲의 독후감 전체 엑셀로 저장</button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* 앨범 숲의 나무 상세 (그때 기록 + 독후감) */}
        {albumTree && albumView && (
          <div onClick={() => setAlbumTree(null)} style={{ position: "fixed", inset: 0, background: "#2e3d2f99", zIndex: Z.albumCard,
            display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 440, background: C.paper, borderRadius: "24px 24px 0 0",
              padding: "20px 22px 30px", animation: "cs-up .28s ease", maxHeight: "85vh", overflowY: "auto" }}>
              <div style={{ width: 44, height: 5, background: "#00000018", borderRadius: 3, margin: "0 auto 14px" }} />
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <Tree stage={albumTree.stage} size={64} accessories={albumTree.accessories} />
                <div>
                  <div className="cs-jua" style={{ fontSize: 22, color: C.greenDk }}>{albumTree.nick}</div>
                  <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 2 }}>
                    {albumView.round_no}기 숲 · {STAGE_NAME[albumTree.stage]} 단계까지 자랐어요</div>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
                {[["💧", `${albumTree.days || 0}일`, "물 준 날"], ["⏱", `${albumTree.minutes || 0}분`, "읽은 시간"], ["📄", `${albumTree.pages || 0}쪽`, "읽은 쪽수"]].map(([icon, v, label]) => (
                  <div key={label} style={{ flex: 1, background: "#fff", borderRadius: 14, padding: "10px 6px", textAlign: "center", border: "1px solid #eee5d3" }}>
                    <div style={{ fontSize: 18 }}>{icon}</div>
                    <div className="cs-jua" style={{ fontSize: 15, color: C.greenDk, marginTop: 2 }}>{v}</div>
                    <div style={{ fontSize: 11, color: C.inkSoft }}>{label}</div>
                  </div>
                ))}
              </div>
              {(albumTree.completed_books || []).length > 0 && (
                <div style={{ fontSize: 12.5, color: C.ink, marginTop: 12 }}>🍎 완독: {albumTree.completed_books.join(", ")}</div>
              )}
              <div className="cs-jua" style={{ fontSize: 15, color: C.greenDk, margin: "16px 0 8px" }}>✏️ 독후감</div>
              {!albumTree.logs ? (
                <div style={{ fontSize: 12.5, color: C.inkSoft, background: "#fff", borderRadius: 12, padding: 14, textAlign: "center" }}>
                  🔒 독후감은 본인과 선생님만 볼 수 있어요.</div>
              ) : albumTree.logs.length === 0 ? (
                <div style={{ fontSize: 12.5, color: C.inkSoft, background: "#fff", borderRadius: 12, padding: 14, textAlign: "center" }}>
                  이 기간에 남긴 독후감이 없어요.</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {[...albumTree.logs].reverse().map((l, i) => (
                    <div key={i} style={{ background: "#fff", borderRadius: 12, padding: "11px 13px", border: "1px solid #eee5d3" }}>
                      <div style={{ fontSize: 11.5, color: C.inkSoft }}>
                        {formatLogDate(l.date)}{l.book ? ` · ${l.book}` : ""} · {l.minutes}분{l.pages ? ` · ${l.pages}쪽` : ""}</div>
                      {l.quote && <div style={{ fontSize: 12.5, color: C.green, marginTop: 5, fontStyle: "italic", whiteSpace: "pre-wrap" }}>“{l.quote}”</div>}
                      <div style={{ fontSize: 13.5, color: C.ink, marginTop: 5, whiteSpace: "pre-wrap" }}>{l.note}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 나무 상세 + 응원 */}
        {selected && (
          <div onClick={() => setSelected(null)} style={{ position: "fixed", inset: 0, background: "#2e3d2f99", zIndex: Z.card,
            display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 440, background: C.paper, borderRadius: "24px 24px 0 0",
              padding: "20px 22px 30px", animation: "cs-up .28s ease" }}>
              <div style={{ width: 44, height: 5, background: "#00000018", borderRadius: 3, margin: "0 auto 14px" }} />
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <Tree stage={selected.stage} size={64} accessories={selected.accessories} />
                <div>
                  <div className="cs-jua" style={{ fontSize: 22, color: C.greenDk }}>{selected.nick}</div>
                  <div style={{ fontSize: 13.5, color: C.ink }}>📖 {selected.book}</div>
                  <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 2 }}>지금 {STAGE_NAME[selected.stage]} 단계 · 누적 {selected.totalDays ?? 0}일</div>
                </div>
              </div>
              <div style={{ marginTop: 14 }}>
                <div style={{ display: "flex", gap: 4 }}>
                  {STAGE_NAME.slice(1).map((name, i) => (
                    <div key={i} style={{ flex: 1, height: 7, borderRadius: 4, background: i < selected.stage ? C.green : "#e2dac9" }} />
                  ))}
                </div>
                <div style={{ fontSize: 12.5, color: C.inkSoft, marginTop: 6, textAlign: "center" }}>
                  {getStageInfo(selected.totalDays ?? 0, challengeDays).isMax
                    ? "가장 높은 단계까지 다 자랐어요! 🎉"
                    : `다음 단계 "${STAGE_NAME[selected.stage + 1]}"까지 ${getStageInfo(selected.totalDays ?? 0, challengeDays).daysToNext}일 남았어요 🌿`}
                </div>
              </div>
              {selected.me ? (
                <>
                  <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
                    <div style={{ flex: 1, background: "#fff", borderRadius: 14, padding: "12px 10px", textAlign: "center", border: "1px solid #eee5d3" }}>
                      <div style={{ fontSize: 20 }}>💧</div>
                      <div className="cs-jua" style={{ fontSize: 16, color: C.greenDk, marginTop: 2 }}>{selected.totalDays ?? 0}일</div>
                      <div style={{ fontSize: 11, color: C.inkSoft, marginTop: 1 }}>물을 준 횟수</div>
                    </div>
                    <div style={{ flex: 1, background: "#fff", borderRadius: 14, padding: "12px 10px", textAlign: "center", border: "1px solid #eee5d3" }}>
                      <div style={{ fontSize: 20 }}>🏆</div>
                      <div className="cs-jua" style={{ fontSize: 16, color: C.greenDk, marginTop: 2 }}>
                        {myRank ? `${myRank.rank}등` : "집계 중"}</div>
                      <div style={{ fontSize: 11, color: C.inkSoft, marginTop: 1 }}>
                        {myRank ? `우리 반 ${myRank.total}명 중` : "잠시 후 다시 확인"}</div>
                    </div>
                  </div>
                  <button onClick={() => { setSelected(null); setTab("log"); }} className="cs-jua" style={{ width: "100%", marginTop: 10,
                    padding: 14, borderRadius: 14, border: "none", fontSize: 16, color: "#fff", cursor: "pointer", background: `linear-gradient(${C.green}, ${C.greenDk})` }}>
                    🔒 내 독서기록 보기</button>
                </>
              ) : (
                <div style={{ marginTop: 14 }}>
                  <div style={{ fontSize: 12.5, color: C.inkSoft, textAlign: "center", marginBottom: 8 }}>응원을 보내볼까요? 💬</div>
                  <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
                    {CHEERS.map((c) => (
                      <button key={c} onClick={async () => {
                        const nk = selected.nick; const toId = selected.id; setSelected(null);
                        if (isReader && toId) {
                          try { await sendCheer({ fromStudentId: studentInfo.id, toStudentId: toId, emoji: c }); }
                          catch { showToast("응원 전송에 실패했어요."); return; }
                        }
                        showToast(`${nk}에게 응원을 보냈어요! ${c}`);
                      }}
                        style={{ fontSize: 26, width: 56, height: 56, borderRadius: 16, border: "1px solid #eee5d3", background: "#fff", cursor: "pointer" }}>{c}</button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 우리 반 나무(공동 나무) 상세 */}
        {showCommunalDetail && (
          <div onClick={() => setShowCommunalDetail(false)} style={{ position: "fixed", inset: 0, background: "#2e3d2f99", zIndex: Z.card,
            display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 440, background: C.paper, borderRadius: "24px 24px 0 0",
              padding: "20px 22px 30px", animation: "cs-up .28s ease", maxHeight: "85vh", overflowY: "auto" }}>
              <div style={{ width: 44, height: 5, background: "#00000018", borderRadius: 3, margin: "0 auto 14px" }} />
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <CommunalTree size={72} pct={communalPct} stage={communalStageInfo.stage} />
                <div>
                  <div className="cs-jua" style={{ fontSize: 22, color: C.greenDk }}>🌳 우리 반 나무</div>
                  <div style={{ fontSize: 13.5, color: C.ink }}>우리 반 참여율 {classPct}%</div>
                  <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 2 }}>지금 {STAGE_NAME[communalStageInfo.stage]} 단계</div>
                </div>
              </div>
              <div style={{ marginTop: 14 }}>
                <div style={{ display: "flex", gap: 4 }}>
                  {STAGE_NAME.slice(1).map((name, i) => (
                    <div key={i} style={{ flex: 1, height: 7, borderRadius: 4, background: i < communalStageInfo.stage ? C.green : "#e2dac9" }} />
                  ))}
                </div>
                <div style={{ fontSize: 12.5, color: C.inkSoft, marginTop: 6, textAlign: "center" }}>
                  {communalStageInfo.isMax
                    ? "가장 높은 단계까지 다 자랐어요! 우리 반 최고예요 🎉"
                    : `다음 단계 "${STAGE_NAME[communalStageInfo.stage + 1]}"까지 반 전체가 평균 ${communalStageInfo.daysToNext}일 더 참여하면 돼요 🌿`}
                </div>
              </div>
              <div style={{ marginTop: 14, background: "#fff", borderRadius: 14, padding: "12px 14px", border: "1px solid #eee5d3", fontSize: 12.5, color: C.inkSoft, lineHeight: 1.6 }}>
                반 친구들 모두가 물을 줄수록 우리 반 나무가 자라요. 목표 시간을 넘겨서 읽으면 나무가 더 활짝 피어나요 💧
              </div>
              <div style={{ marginTop: 14 }}>
                <div className="cs-jua" style={{ fontSize: 14.5, color: C.greenDk, marginBottom: 8 }}>🌱 참여 학생 목록 ({allTrees.length}명)</div>
                <div style={{ fontSize: 11.5, color: C.inkSoft, marginBottom: 8 }}>숲에서 나무를 누르기 어려우면, 여기서 이름을 눌러도 그 친구 나무를 볼 수 있어요.</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {allTrees.map((t) => (
                    <button key={t.me ? "me" : t.id} onClick={() => { setShowCommunalDetail(false); setSelected(t); }}
                      style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", textAlign: "left",
                        padding: "9px 12px", borderRadius: 12, border: t.me ? `1.5px solid ${C.gold}` : "1px solid #eee5d3",
                        background: "#fff", cursor: "pointer" }}>
                      <span className="cs-hand" style={{ fontSize: 16, color: C.greenDk }}>{t.nick}{t.me ? " (나)" : ""}</span>
                      <span style={{ fontSize: 11, color: C.inkSoft }}>{STAGE_NAME[t.stage]}{t.reading ? " · 독서중" : ""}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 선생님용 · 반 관리 */}
        {showTeacher && (
          <div onClick={() => setShowTeacher(false)} style={{ position: "fixed", inset: 0, background: "#2e3d2f99", zIndex: 260,
            display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 440, background: C.paper, borderRadius: "24px 24px 0 0",
              padding: "20px 20px 30px", animation: "cs-up .28s ease", maxHeight: "88vh", overflowY: "auto" }}>
              <div style={{ width: 44, height: 5, background: "#00000018", borderRadius: 3, margin: "0 auto 14px" }} />
              <div className="cs-jua" style={{ fontSize: 22, color: C.greenDk }}>👩‍🏫 선생님용 · 반 관리</div>
              <div style={{ fontSize: 12.5, color: C.inkSoft, margin: "2px 0 8px" }}>총 {TOTAL}명 · 오늘 {joinedToday}명 참여 ({todayRate}%)</div>
              {myClasses.length > 1 && (
                <button onClick={async () => { setShowTeacher(false); await routeAfterAccountLogin(); }} style={{ border: "none",
                  background: "transparent", color: C.green, fontSize: 12.5, cursor: "pointer", marginBottom: 10, padding: 0 }}>
                  🔁 다른 학급으로 전환 ({myClasses.length}개)</button>
              )}
              <button onClick={() => { setGuideTab("teacher"); setShowGuide(true); }} style={{ border: "none",
                background: "transparent", color: C.inkSoft, fontSize: 12, cursor: "pointer", marginBottom: 10, padding: 0,
                textDecoration: "underline", textDecorationStyle: "dotted", display: "block" }}>📖 사용법 다시 보기</button>

              {/* 선생님도 함께 읽기 */}
              {teacherReads !== null && (
                <div style={{ background: "#fff", borderRadius: 16, padding: 14, border: `1px solid ${teacherReads ? C.leafL : "#eee5d3"}`, marginBottom: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                    <div className="cs-jua" style={{ fontSize: 14.5, color: C.greenDk }}>🌳 선생님도 함께 읽기</div>
                    <button onClick={() => toggleTeacherReads(!teacherReads)} disabled={teacherReadsBusy} role="switch" aria-checked={teacherReads} data-teacher-reads
                      style={{ position: "relative", width: 52, height: 30, borderRadius: 15, border: "none", cursor: teacherReadsBusy ? "default" : "pointer",
                        background: teacherReads ? C.green : "#d9d2c2", transition: "background .2s", flexShrink: 0 }}>
                      <span style={{ position: "absolute", top: 3, left: teacherReads ? 25 : 3, width: 24, height: 24, borderRadius: 12, background: "#fff",
                        boxShadow: "0 1px 3px #0003", transition: "left .2s" }} />
                    </button>
                  </div>
                  <div style={{ fontSize: 11.5, color: C.inkSoft, marginTop: 6, lineHeight: 1.6 }}>
                    켜면 선생님도 이 계정 그대로 학생처럼 읽고, 소감을 쓰고, 정원 가운데 '선생님 나무'에 물을 줄 수 있어요.
                    선생님 기록은 반 참여율·우리 반 숲·랭킹에는 들어가지 않아요. 꺼도 기록은 남아 있어요.</div>
                </div>
              )}

              {/* 목표 설정 */}
              <div style={{ background: "#fff", borderRadius: 16, padding: 14, border: "1px solid #eee5d3", marginBottom: 12 }}>
                <div className="cs-jua" style={{ fontSize: 14.5, color: C.greenDk, marginBottom: 8 }}>🎯 오늘의 반 참여율 목표</div>
                <div style={{ display: "flex", gap: 8 }}>
                  {[70, 80, 90, 100].map((g) => (
                    <button key={g} onClick={() => handleUpdateGoal(g)} style={{ flex: 1, padding: "10px 0", borderRadius: 12,
                      border: goalPct === g ? "none" : "1px solid #e2dac9", background: goalPct === g ? C.green : "#fff",
                      color: goalPct === g ? "#fff" : C.ink, fontSize: 14, cursor: "pointer" }} className="cs-jua">{g}%</button>
                  ))}
                </div>
                <div style={{ fontSize: 11.5, color: C.inkSoft, marginTop: 8 }}>목표를 정하면 학생들 숲 화면에 "몇 명 더 하면 달성"으로 함께 보여요.</div>
              </div>

              {/* 하루 읽기 목표 시간 */}
              <div style={{ background: "#fff", borderRadius: 16, padding: 14, border: "1px solid #eee5d3", marginBottom: 12 }}>
                <div className="cs-jua" style={{ fontSize: 14.5, color: C.greenDk, marginBottom: 8 }}>⏱ 하루 읽기 챌린지 시간</div>
                <div style={{ display: "flex", gap: 8 }}>
                  {[10, 15, 20, 30].map((m) => (
                    <button key={m} onClick={() => handleUpdateTarget(m)} style={{ flex: 1, padding: "10px 0", borderRadius: 12,
                      border: dailyTargetMinutes === m ? "none" : "1px solid #e2dac9", background: dailyTargetMinutes === m ? C.green : "#fff",
                      color: dailyTargetMinutes === m ? "#fff" : C.ink, fontSize: 14, cursor: "pointer" }} className="cs-jua">{m}분</button>
                  ))}
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}>
                  <input type="number" value={customTargetMinutes} onChange={(e) => setCustomTargetMinutes(e.target.value)}
                    placeholder={`현재 ${dailyTargetMinutes}분 · 직접 입력`} style={{ flex: 1, minWidth: 0, padding: "9px 12px", borderRadius: 10,
                      border: "1.5px solid #d9d2c2", fontSize: 13.5, fontFamily: "inherit", outline: "none", background: "#fff", color: C.ink }} />
                  <button onClick={handleApplyCustomTargetMinutes} className="cs-jua" style={{ border: "none", background: C.greenDk,
                    color: "#fff", borderRadius: 10, padding: "9px 14px", fontSize: 13, cursor: "pointer" }}>적용</button>
                </div>
                <div style={{ fontSize: 11.5, color: C.inkSoft, marginTop: 8 }}>학생 읽기 화면의 기본 타이머 시간이 바뀌어요. "자유롭게 읽기"는 계속 선택할 수 있어요.</div>
              </div>

              {/* 챌린지 기간 */}
              <div style={{ background: "#fff", borderRadius: 16, padding: 14, border: "1px solid #eee5d3", marginBottom: 12 }}>
                <div className="cs-jua" style={{ fontSize: 14.5, color: C.greenDk, marginBottom: 8 }}>📅 챌린지 기간</div>
                <div style={{ display: "flex", gap: 8 }}>
                  {[14, 30, 60, 90].map((d) => (
                    <button key={d} onClick={() => handleUpdateChallengeDays(d)} style={{ flex: 1, padding: "10px 0", borderRadius: 12,
                      border: challengeDays === d ? "none" : "1px solid #e2dac9", background: challengeDays === d ? C.green : "#fff",
                      color: challengeDays === d ? "#fff" : C.ink, fontSize: 14, cursor: "pointer" }} className="cs-jua">{d}일</button>
                  ))}
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}>
                  <input type="number" value={customChallengeDays} onChange={(e) => setCustomChallengeDays(e.target.value)}
                    placeholder={`현재 ${challengeDays}일 · 직접 입력`} style={{ flex: 1, minWidth: 0, padding: "9px 12px", borderRadius: 10,
                      border: "1.5px solid #d9d2c2", fontSize: 13.5, fontFamily: "inherit", outline: "none", background: "#fff", color: C.ink }} />
                  <button onClick={handleApplyCustomChallengeDays} className="cs-jua" style={{ border: "none", background: C.greenDk,
                    color: "#fff", borderRadius: 10, padding: "9px 14px", fontSize: 13, cursor: "pointer" }}>적용</button>
                </div>
                <div style={{ fontSize: 11.5, color: C.inkSoft, margin: "10px 0 6px" }}>또는 시작일 ~ 종료일로 직접 정하기</div>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <input type="date" value={dateRangeStart} onChange={(e) => setDateRangeStart(e.target.value)}
                    style={{ flex: 1, minWidth: 0, padding: "9px 8px", borderRadius: 10, border: "1.5px solid #d9d2c2",
                      fontSize: 12.5, fontFamily: "inherit", outline: "none", background: "#fff", color: C.ink }} />
                  <span style={{ color: C.inkSoft, fontSize: 12.5 }}>~</span>
                  <input type="date" value={dateRangeEnd} onChange={(e) => setDateRangeEnd(e.target.value)}
                    style={{ flex: 1, minWidth: 0, padding: "9px 8px", borderRadius: 10, border: "1.5px solid #d9d2c2",
                      fontSize: 12.5, fontFamily: "inherit", outline: "none", background: "#fff", color: C.ink }} />
                  <button onClick={handleApplyDateRange} className="cs-jua" style={{ border: "none", background: C.greenDk,
                    color: "#fff", borderRadius: 10, padding: "9px 12px", fontSize: 13, cursor: "pointer", flexShrink: 0 }}>적용</button>
                </div>
                <div style={{ fontSize: 11.5, color: C.inkSoft, marginTop: 8 }}>
                  "우리 반 숲" 진행률, D-day 표시, 나무가 자라는 속도가 모두 이 기간을 기준으로 계산돼요. 이미 시작한 챌린지 중에 바꿔도 지금까지 기록은 그대로 유지돼요.</div>
                <button onClick={handleResetChallenge} style={{ width: "100%", marginTop: 10, padding: 11, borderRadius: 10,
                  border: `1px dashed ${C.gold}`, background: "#fff9ec", color: C.gold, fontSize: 13, cursor: "pointer" }} className="cs-jua">
                  🌱 새 챌린지 시작 (지금 숲은 앨범에 저장)</button>
                <div style={{ fontSize: 11, color: C.inkSoft, marginTop: 6 }}>
                  지금까지 키운 숲과 학생들의 독후감이 "지난 숲 앨범"에 저장되고, 모든 나무가 새싹부터 다시 자라요. 기록 원본도 지워지지 않아요.</div>
                <button onClick={() => { setShowTeacher(false); setAlbumView(null); setShowAlbums(true); }} style={{ width: "100%", marginTop: 8,
                  padding: 11, borderRadius: 10, border: `1px solid ${C.green}`, background: "#fff", color: C.greenDk, fontSize: 13,
                  cursor: "pointer" }} className="cs-jua">📚 지난 숲 앨범 보기 ({albums.length})</button>
                <button onClick={handleTogglePause} style={{ width: "100%", marginTop: 10, padding: 11, borderRadius: 10,
                  border: isPaused ? "none" : `1px dashed ${C.inkSoft}`, background: isPaused ? C.green : "#f7f5ee",
                  color: isPaused ? "#fff" : C.inkSoft, fontSize: 13, cursor: "pointer" }} className="cs-jua">
                  {isPaused ? "▶ 챌린지 다시 진행하기" : "⏸ 챌린지 일시정지 (시험기간 등)"}</button>
                <div style={{ fontSize: 11, color: C.inkSoft, marginTop: 6 }}>
                  {isPaused
                    ? "챌린지가 멈춰있어요. D-day가 늘어나지 않고, 학생들도 화면에서 정지 상태를 볼 수 있어요."
                    : "시험기간처럼 며칠 쉬어야 할 때 눌러두면, 그동안은 D-day가 늘어나지 않아요. 읽기 자체는 계속할 수 있어요."}</div>
              </div>

              {/* 학생 요약 미리보기 */}
              <div style={{ background: "#fff", borderRadius: 16, padding: 14, border: "1px solid #eee5d3", marginBottom: 12 }}>
                <div className="cs-jua" style={{ fontSize: 14.5, color: C.greenDk, marginBottom: 8 }}>📊 학생 요약</div>
                <div style={{ display: "flex", fontSize: 11.5, color: C.inkSoft, padding: "0 0 6px", borderBottom: "1px solid #eee5d3" }}>
                  <span style={{ flex: 1 }}>닉네임</span><span style={{ width: 40, textAlign: "right" }}>완료일</span>
                  <span style={{ width: 46, textAlign: "right" }}>총 분</span><span style={{ width: 36, textAlign: "right" }}>완독</span>
                  <span style={{ width: 54, textAlign: "right" }}>PIN</span><span style={{ width: 40, textAlign: "right" }}>삭제</span>
                </div>
                {teacherStats.length === 0 && (
                  <div style={{ textAlign: "center", color: C.inkSoft, fontSize: 12.5, padding: 14 }}>아직 참여한 학생이 없어요.</div>
                )}
                {teacherStats.map((s, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", fontSize: 13, color: C.ink, padding: "6px 0", borderBottom: i < teacherStats.length - 1 ? "1px dashed #f0ead9" : "none" }}>
                    <button onClick={() => setViewingStudent({ id: s.id, nick: s.nick })} style={{ flex: 1, textAlign: "left", border: "none",
                      background: "transparent", padding: 0, cursor: "pointer", textDecoration: "underline", textDecorationStyle: "dotted" }}
                      className="cs-hand">{s.nick}</button>
                    <span style={{ width: 40, textAlign: "right" }}>{s.days}일</span>
                    <span style={{ width: 46, textAlign: "right" }}>{s.min}분</span>
                    <span style={{ width: 36, textAlign: "right" }}>{s.done}권</span>
                    <span style={{ width: 54, textAlign: "right" }}>
                      <button onClick={() => handleResetStudentPin(s.id, s.nick)} style={{ border: "none", background: "transparent",
                        color: C.green, fontSize: 11, cursor: "pointer", textDecoration: "underline", padding: 0 }}>초기화</button>
                    </span>
                    <span style={{ width: 40, textAlign: "right" }}>
                      <button onClick={() => handleDeleteStudent(s.id, s.nick)} style={{ border: "none", background: "transparent",
                        color: "#d15b5b", fontSize: 11, cursor: "pointer", textDecoration: "underline", padding: 0 }}>삭제</button>
                    </span>
                  </div>
                ))}
                <div style={{ fontSize: 10.5, color: "#a7b3a0", marginTop: 8 }}>닉네임을 누르면 그 학생의 날짜별 기록을 볼 수 있어요. PIN 초기화를 누르면 그 학생의 PIN이 0000으로 바뀌어요. 삭제하면 그 학생의 모든 기록이 함께 지워지고 되돌릴 수 없어요.</div>
              </div>

              {/* 비밀번호 변경 */}
              <div style={{ background: "#fff", borderRadius: 16, padding: 14, border: "1px solid #eee5d3", marginBottom: 12 }}>
                <div className="cs-jua" style={{ fontSize: 14.5, color: C.greenDk, marginBottom: 8 }}>🔑 내 비밀번호 변경</div>
                <input type="password" value={changePwForm.oldPassword} onChange={(e) => setChangePwForm((f) => ({ ...f, oldPassword: e.target.value }))}
                  placeholder="현재 비밀번호" style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: "1.5px solid #d9d2c2",
                    fontSize: 13.5, fontFamily: "inherit", outline: "none", background: "#fff", color: C.ink, marginBottom: 8 }} />
                <input type="password" value={changePwForm.newPassword} onChange={(e) => setChangePwForm((f) => ({ ...f, newPassword: e.target.value }))}
                  placeholder="새 비밀번호 (4자리 이상)" style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: "1.5px solid #d9d2c2",
                    fontSize: 13.5, fontFamily: "inherit", outline: "none", background: "#fff", color: C.ink }} />
                {changePwMessage && <div style={{ color: changePwMessage === "비밀번호가 바뀌었어요!" ? C.greenDk : "#d15b5b", fontSize: 12, marginTop: 6 }}>{changePwMessage}</div>}
                <button onClick={handleChangePassword} disabled={changePwBusy} className="cs-jua" style={{ width: "100%", marginTop: 8, padding: 11, borderRadius: 10,
                  border: "none", fontSize: 13.5, color: "#fff", cursor: changePwBusy ? "default" : "pointer",
                  background: changePwBusy ? "#c3ccbe" : `linear-gradient(${C.green}, ${C.greenDk})` }}>
                  {changePwBusy ? "처리 중..." : "비밀번호 바꾸기"}</button>
              </div>

              {/* 학급 삭제 (위험 구역) */}
              <div style={{ background: "#fff5f5", borderRadius: 16, padding: 14, border: "1px solid #f0c9c9", marginBottom: 12 }}>
                <div className="cs-jua" style={{ fontSize: 14.5, color: "#c14d4d", marginBottom: 8 }}>⚠️ 학급 삭제</div>
                <div style={{ fontSize: 11.5, color: "#a06060", marginBottom: 8 }}>
                  학급을 삭제하면 학생, 읽기 기록, 느낀점이 모두 함께 삭제되고 되돌릴 수 없어요.
                  삭제하려면 아래에 학급 이름 <b>"{classInfo?.name}"</b>을(를) 정확히 입력해주세요.</div>
                <input value={deleteClassConfirmName} onChange={(e) => setDeleteClassConfirmName(e.target.value)}
                  placeholder="학급 이름 입력" style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: "1.5px solid #e0b8b8",
                    fontSize: 13.5, fontFamily: "inherit", outline: "none", background: "#fff", color: C.ink, marginBottom: 8 }} />
                <button onClick={handleDeleteClass} disabled={deleteClassBusy || deleteClassConfirmName.trim() !== classInfo?.name}
                  className="cs-jua" style={{ width: "100%", padding: 11, borderRadius: 10, border: "none", fontSize: 13.5, color: "#fff",
                    cursor: (deleteClassBusy || deleteClassConfirmName.trim() !== classInfo?.name) ? "default" : "pointer",
                    background: (deleteClassBusy || deleteClassConfirmName.trim() !== classInfo?.name) ? "#e0b8b8" : "#c14d4d" }}>
                  {deleteClassBusy ? "삭제 중..." : "학급 영구 삭제"}</button>
              </div>

              {/* 느낀점 모아보기 (교사만) */}
              <div style={{ background: "#fff", borderRadius: 16, padding: 14, border: "1px solid #eee5d3", marginBottom: 12 }}>
                <button onClick={() => setShowFeelings((v) => !v)} className="cs-jua" style={{ width: "100%", border: "none", background: "transparent",
                  cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 14.5, color: C.greenDk, padding: 0 }}>
                  <span>📖 학생 느낀점 모아보기</span><span style={{ fontSize: 12, color: C.inkSoft }}>{showFeelings ? "숨기기 ▲" : "보기 ▼"}</span>
                </button>
                {showFeelings && (
                  <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8, maxHeight: 260, overflowY: "auto" }}>
                    {teacherLogs.length === 0 && (
                      <div style={{ textAlign: "center", color: C.inkSoft, fontSize: 12.5, padding: 10 }}>아직 기록이 없어요.</div>
                    )}
                    {teacherLogs.map((l, i) => (
                      <div key={i} style={{ background: C.paper, borderRadius: 12, padding: 10, border: "1px solid #eee5d3" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                          <span className="cs-hand" style={{ fontSize: 14, color: C.greenDk }}>{l.students?.nickname}</span>
                          <span style={{ fontSize: 10.5, color: C.inkSoft }}>{formatLogDate(l.log_date)} · 📖 {l.books?.title || ""}</span>
                        </div>
                        <div style={{ fontSize: 13, color: C.ink, lineHeight: 1.4 }}>"{l.note}"</div>
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ fontSize: 10.5, color: "#a7b3a0", marginTop: 8 }}>느낀점은 학생끼리는 비공개이고, 선생님만 열람할 수 있어요.</div>
              </div>

              <button onClick={exportExcel} className="cs-jua" style={{ width: "100%", padding: 15, borderRadius: 16, border: "none",
                fontSize: 17, color: "#fff", cursor: "pointer", background: `linear-gradient(${C.green}, ${C.greenDk})`, boxShadow: "0 5px 14px #3f7e4e44" }}>
                📄 엑셀로 내보내기 (.xlsx)</button>
              <div style={{ fontSize: 11, color: "#a7b3a0", textAlign: "center", marginTop: 10 }}>
                일별 기록(날짜·책·시간·느낀점)과 학생 요약이 시트 2장으로 저장돼요. 느낀점은 학생끼리는 비공개, 선생님만 볼 수 있어요.</div>
            </div>
          </div>
        )}

        {/* 학생별 기록 보기 (날짜별 삭제 포함) */}
        {viewingStudent && (
          <div onClick={() => setViewingStudent(null)} style={{ position: "fixed", inset: 0, background: "#2e3d2f99", zIndex: 270,
            display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 440, background: C.paper, borderRadius: "24px 24px 0 0",
              padding: "20px 20px 30px", animation: "cs-up .28s ease", maxHeight: "85vh", overflowY: "auto" }}>
              <div style={{ width: 44, height: 5, background: "#00000018", borderRadius: 3, margin: "0 auto 14px" }} />
              <div className="cs-jua" style={{ fontSize: 20, color: C.greenDk }}>📔 {viewingStudent.nick}의 기록</div>
              <div style={{ fontSize: 12, color: C.inkSoft, margin: "3px 0 14px" }}>날짜별로 삭제할 수 있어요. 삭제하면 되돌릴 수 없어요.</div>
              {(() => {
                const logs = [...teacherLogs]
                  .filter((l) => l.student_id === viewingStudent.id)
                  .sort((a, b) => b.log_date.localeCompare(a.log_date));
                if (logs.length === 0) {
                  return <div style={{ textAlign: "center", color: C.inkSoft, fontSize: 13, padding: 24 }}>아직 기록이 없어요.</div>;
                }
                return (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {logs.map((l) => (
                      <div key={l.id} style={{ background: "#fff", borderRadius: 14, padding: 14, border: "1px solid #eee5d3" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, gap: 8 }}>
                          <span className="cs-jua" style={{ fontSize: 14, color: C.greenDk }}>{formatLogDate(l.log_date)}</span>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                            <span style={{ fontSize: 11.5, color: C.inkSoft, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              📖 {l.books?.title || ""}{l.minutes ? ` · ${l.minutes}분` : ""}{l.pages ? ` · ${l.pages}쪽` : ""}</span>
                            <button onClick={() => handleDeleteLog(l)} style={{ border: "none", background: "transparent", color: "#d15b5b",
                              fontSize: 11, cursor: "pointer", textDecoration: "underline", padding: 0, whiteSpace: "nowrap" }}>삭제</button>
                          </div>
                        </div>
                        {l.ocr_excerpt && (
                          <div style={{ fontSize: 12.5, color: C.greenDk, lineHeight: 1.5, marginBottom: 6, fontStyle: "italic" }}>
                            📖 {l.ocr_excerpt}</div>
                        )}
                        <div style={{ fontSize: 14, color: C.ink, lineHeight: 1.5 }}>“{l.note}”</div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* 사용법 안내 */}
        {showGuide && (
          <div onClick={() => setShowGuide(false)} style={{ position: "fixed", inset: 0, background: "#2e3d2f99", zIndex: Z.card,
            display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 440, background: C.paper, borderRadius: "24px 24px 0 0",
              padding: "20px 20px 30px", animation: "cs-up .28s ease", maxHeight: "88vh", display: "flex", flexDirection: "column" }}>
              <div style={{ width: 44, height: 5, background: "#00000018", borderRadius: 3, margin: "0 auto 14px", flexShrink: 0 }} />
              <div className="cs-jua" style={{ fontSize: 20, color: C.greenDk, marginBottom: 12, flexShrink: 0 }}>📖 새싹책방 사용법</div>
              <div style={{ display: "flex", gap: 8, marginBottom: 14, flexShrink: 0 }}>
                <button onClick={() => setGuideTab("teacher")} className="cs-jua" style={{ flex: 1, padding: "10px 0", borderRadius: 12,
                  border: guideTab === "teacher" ? "none" : `1.5px solid ${C.green}55`, cursor: "pointer", fontSize: 14,
                  color: guideTab === "teacher" ? "#fff" : C.greenDk,
                  background: guideTab === "teacher" ? `linear-gradient(${C.green}, ${C.greenDk})` : "#fff" }}>👩‍🏫 선생님용</button>
                <button onClick={() => setGuideTab("student")} className="cs-jua" style={{ flex: 1, padding: "10px 0", borderRadius: 12,
                  border: guideTab === "student" ? "none" : `1.5px solid ${C.green}55`, cursor: "pointer", fontSize: 14,
                  color: guideTab === "student" ? "#fff" : C.greenDk,
                  background: guideTab === "student" ? `linear-gradient(${C.green}, ${C.greenDk})` : "#fff" }}>🧒 학생용</button>
              </div>
              <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 10 }}>
                {(guideTab === "teacher" ? GUIDE_TEACHER : GUIDE_STUDENT).map((step, i) => (
                  <div key={i} style={{ background: "#fff", borderRadius: 14, padding: "12px 14px", border: "1px solid #eee5d3" }}>
                    <div className="cs-jua" style={{ fontSize: 14, color: C.greenDk, marginBottom: 3 }}>{step.title}</div>
                    <div style={{ fontSize: 13, color: C.ink, lineHeight: 1.55, whiteSpace: "pre-line" }}>{step.body}</div>
                  </div>
                ))}
                <div style={{ textAlign: "center", fontSize: 11.5, color: C.inkSoft, marginTop: 6, lineHeight: 1.6 }}>
                  문의: 낙원중학교 교사 민동수 (경기도메신저)<br />이메일: minable17@gmail.com
                </div>
              </div>
              <button onClick={() => setShowGuide(false)} className="cs-jua" style={{ marginTop: 14, padding: 13, borderRadius: 14,
                border: "none", fontSize: 15, color: "#fff", cursor: "pointer", flexShrink: 0,
                background: `linear-gradient(${C.green}, ${C.greenDk})` }}>확인했어요</button>
            </div>
          </div>
        )}

        {/* OCR 스캔 영역 선택 */}
        {ocrCropSrc && (
          <div style={{ position: "fixed", inset: 0, background: "#1c241dee", zIndex: 300,
            display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 16 }}>
            <div style={{ fontSize: 13, color: "#fff", textAlign: "center", marginBottom: 10, maxWidth: 320 }}>
              손가락으로 드래그해서 글자가 있는 부분만 선택해주세요<br />(선택 안 하고 바로 스캔하면 사진 전체를 읽어요)</div>
            <div
              onPointerDown={handleCropPointerDown} onPointerMove={handleCropPointerMove}
              onPointerUp={handleCropPointerUp} onPointerLeave={handleCropPointerUp}
              style={{ position: "relative", maxWidth: "100%", maxHeight: "58vh", touchAction: "none", lineHeight: 0, cursor: "crosshair" }}>
              <img ref={ocrCropImgRef} src={ocrCropSrc} alt="" draggable={false}
                style={{ maxWidth: "100%", maxHeight: "58vh", display: "block", userSelect: "none", pointerEvents: "none" }} />
              {ocrCropRect && (() => {
                const left = Math.min(ocrCropRect.x0, ocrCropRect.x1) * 100;
                const top = Math.min(ocrCropRect.y0, ocrCropRect.y1) * 100;
                const width = Math.abs(ocrCropRect.x1 - ocrCropRect.x0) * 100;
                const height = Math.abs(ocrCropRect.y1 - ocrCropRect.y0) * 100;
                return <div style={{ position: "absolute", left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%`,
                  border: `2px solid ${C.gold}`, background: `${C.gold}33`, pointerEvents: "none" }} />;
              })()}
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 16, width: "100%", maxWidth: 340 }}>
              <button onClick={closeOcrCrop} disabled={ocrBusy} style={{ flex: 1, padding: 13, borderRadius: 14, border: "1.5px solid #ffffff55",
                background: "transparent", color: "#fff", fontSize: 14, cursor: ocrBusy ? "default" : "pointer" }}>취소</button>
              <button onClick={handleScanWholePhoto} disabled={ocrBusy} className="cs-jua" style={{ flex: 1, padding: 13, borderRadius: 14,
                border: "none", background: "#ffffff33", color: "#fff", fontSize: 13, cursor: ocrBusy ? "default" : "pointer" }}>전체 스캔</button>
              <button onClick={handleScanCroppedPhoto} disabled={ocrBusy} className="cs-jua" style={{ flex: 1.4, padding: 13, borderRadius: 14,
                border: "none", background: `linear-gradient(${C.green}, ${C.greenDk})`, color: "#fff", fontSize: 13.5,
                cursor: ocrBusy ? "default" : "pointer" }}>{ocrBusy ? "읽는 중..." : "선택한 부분 스캔"}</button>
            </div>
          </div>
        )}

        {/* 지난 기록 수정 */}
        {editingLog && (
          <div onClick={() => !editBusy && setEditingLog(null)} style={{ position: "fixed", inset: 0, background: "#2e3d2faa", zIndex: Z.reflect,
            display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 440, background: C.paper, borderRadius: "24px 24px 0 0", padding: "22px 20px 30px", animation: "cs-up .28s ease" }}>
              <div style={{ width: 44, height: 5, background: "#00000018", borderRadius: 3, margin: "0 auto 16px" }} />
              <div className="cs-jua" style={{ fontSize: 20, color: C.greenDk }}>{editingLog?.date} 기록 수정 ✏️</div>
              <div style={{ fontSize: 13, color: C.inkSoft, margin: "3px 0 14px" }}>느낀점과 인상 깊은 구절만 고칠 수 있어요.</div>

              <div className="cs-jua" style={{ fontSize: 14.5, color: C.greenDk, marginBottom: 6 }}>📖 인상 깊은 구절 (선택)</div>
              <textarea value={editQuoteText} onChange={(e) => setEditQuoteText(e.target.value)} placeholder="마음에 남는 문장을 적어보세요"
                style={{ width: "100%", minHeight: 56, resize: "none", borderRadius: 14, border: "1.5px solid #d9d2c2", padding: 13, fontSize: 14.5,
                  fontFamily: "inherit", color: C.ink, outline: "none", background: "#fff", marginBottom: 16 }} />

              <div className="cs-jua" style={{ fontSize: 14.5, color: C.greenDk, marginBottom: 6 }}>✏️ 오늘의 소감</div>
              <textarea value={editNoteText} onChange={(e) => setEditNoteText(e.target.value)} placeholder="오늘 읽은 부분에서 느낀 점을 적어보세요"
                style={{ width: "100%", minHeight: 96, resize: "none", borderRadius: 14, border: "1.5px solid #d9d2c2", padding: 13, fontSize: 15,
                  fontFamily: "inherit", color: C.ink, outline: "none", background: "#fff" }} />
              <div style={{ fontSize: 11, color: editNoteText.trim().length >= MIN_NOTE_LENGTH ? C.green : "#c98a8a", textAlign: "right", marginTop: 4 }}>
                {editNoteText.trim().length}/{MIN_NOTE_LENGTH}자 이상</div>

              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <button onClick={() => setEditingLog(null)} disabled={editBusy} style={{ flex: 1, padding: 14, borderRadius: 14,
                  border: `1.5px solid ${C.inkSoft}55`, background: "transparent", color: C.inkSoft, fontSize: 15, cursor: editBusy ? "default" : "pointer" }}>취소</button>
                <button onClick={handleSaveEditLog} disabled={editNoteText.trim().length < MIN_NOTE_LENGTH || editBusy} className="cs-jua"
                  style={{ flex: 1, padding: 14, borderRadius: 14, border: "none", fontSize: 15, color: "#fff",
                    cursor: editNoteText.trim().length >= MIN_NOTE_LENGTH && !editBusy ? "pointer" : "not-allowed",
                    background: editNoteText.trim().length >= MIN_NOTE_LENGTH && !editBusy ? `linear-gradient(${C.green}, ${C.greenDk})` : "#c3ccbe" }}>
                  {editBusy ? "저장 중..." : "저장하기"}</button>
              </div>
            </div>
          </div>
        )}

        {/* 타이머 (3D 도서관 화면에서는 도서관이 보이도록 Library3D 안의 작은 타이머 카드를 대신 씀) */}
        {reading && !(lab3d && tab === "read") && (
          <div style={{ position: "fixed", inset: 0, background: `linear-gradient(${C.skyTop}, ${C.skyBot})`, display: "flex",
            flexDirection: "column", alignItems: "center", justifyContent: "center", zIndex: Z.timer, padding: 24 }}>
            <div style={{ fontSize: 14, color: C.inkSoft }}>지금 읽는 책</div>
            <div className="cs-jua" style={{ fontSize: 20, color: C.greenDk, marginBottom: 4 }}>{myBook}</div>
            <Tree stage={myStage} size={140} reading accessories={equippedAccessories} />
            <div className="cs-jua" style={{ fontSize: 58, color: C.ink, letterSpacing: 3, marginTop: 4 }}>{mm}:{ss}</div>
            <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 2 }}>
              {readMode === "free" ? (isBonusRead ? "보너스로 자유롭게 읽는 중" : "자유롭게 읽는 중") : `목표 ${dailyTargetMinutes}분`}</div>
            <div style={{ fontSize: 13.5, color: C.inkSoft, marginTop: 6, textAlign: "center" }}>읽는 동안 나무에 물이 차올라요.<br />화면을 벗어나면 물주기가 멈춰요.</div>
            <div style={{ display: "flex", gap: 10, marginTop: 24 }}>
              <button onClick={pauseReading} style={{ padding: "11px 20px", borderRadius: 14,
                border: `1.5px solid ${C.inkSoft}55`, background: "transparent", color: C.inkSoft, fontSize: 14, cursor: "pointer" }}>⏸ 잠깐 멈추기</button>
              {readMode === "free" && (() => {
                const minRequired = isBonusRead ? 600 : dailyTargetMinutes * 60;
                const ready = secs >= minRequired;
                return (
                  <button onClick={finishManual} disabled={!ready} className="cs-jua" style={{ padding: "11px 22px", borderRadius: 14, border: "none",
                    background: ready ? C.gold : "#c3ccbe", color: "#fff", fontSize: 14, cursor: ready ? "pointer" : "not-allowed" }}>다 읽었어요 ✓</button>
                );
              })()}
            </div>
            <div style={{ fontSize: 11, color: "#a7b3a0", marginTop: 10, textAlign: "center", maxWidth: 260 }}>
              {readMode === "target"
                ? <>⏸ 잠깐 멈추기: 나중에 이어서 읽을 수 있어요.<br />목표 시간을 다 채우면 멈추지 않고 자유롭게 이어서 읽을 수 있어요.</>
                : (() => {
                    const minRequired = isBonusRead ? 600 : dailyTargetMinutes * 60;
                    if (secs < minRequired) {
                      return isBonusRead
                        ? `최소 10분은 읽어야 보너스를 받을 수 있어요. (지금 ${Math.floor(secs / 60)}분)`
                        : `최소 ${dailyTargetMinutes}분은 읽어야 오늘 물주기를 완료할 수 있어요. (지금 ${Math.floor(secs / 60)}분)`;
                    }
                    return "이제 완료할 수 있어요! 더 읽을수록 우리 반 나무에 더 많이 기여해요 🌱";
                  })()}
            </div>
          </div>
        )}

        {/* 느낀점 */}
        {reflecting && (
          <div onClick={() => setReflecting(false)} style={{ position: "fixed", inset: 0, background: "#2e3d2faa", zIndex: Z.reflect, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 440, background: C.paper, borderRadius: "24px 24px 0 0", padding: "22px 20px 30px", animation: "cs-up .28s ease" }}>
              <div style={{ width: 44, height: 5, background: "#00000018", borderRadius: 3, margin: "0 auto 16px" }} />
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div className="cs-jua" style={{ fontSize: 20, color: C.greenDk }}>오늘의 한 줄 🌱</div>
                <button onClick={() => setReflecting(false)} style={{ border: "none", background: "transparent", color: C.inkSoft, fontSize: 20, cursor: "pointer", lineHeight: 1, padding: 4 }}>✕</button>
              </div>
              <div style={{ fontSize: 13, color: C.inkSoft, margin: "3px 0 14px" }}>{waterReady ? "느낀점을 남기면 정원에서 줄 수 있는 물이 생겨요." : "느낀점을 남겨야 나무에 물이 가요."} (필수, 최소 {MIN_NOTE_LENGTH}자)</div>

              <div className="cs-jua" style={{ fontSize: 14.5, color: C.greenDk, marginBottom: 6 }}>📖 인상 깊은 구절 (선택)</div>
              <input ref={ocrInputRef} type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={handleOcrFileSelected} />
              <button onClick={() => ocrInputRef.current?.click()} disabled={ocrBusy} style={{ width: "100%", padding: 12, borderRadius: 14,
                marginBottom: 6, border: `1.5px dashed ${C.green}`, background: "#fff", color: C.greenDk, fontSize: 14, cursor: ocrBusy ? "default" : "pointer" }}>
                {ocrBusy ? "📷 구절을 읽는 중..." : "📷 마음에 드는 구절 스캔하기"}</button>
              <div style={{ fontSize: 10.5, color: C.inkSoft, marginBottom: 10, textAlign: "center" }}>
                그림자 없이 밝은 곳에서, 글자 부분만 화면 가득 채워 찍으면 더 잘 읽혀요. 인식된 글자는 자유롭게 고쳐도 돼요.</div>
              <textarea value={quote} onChange={(e) => {
                  const v = e.target.value;
                  setQuote(v);
                  if (studentInfo?.id) setPendingReflection(studentInfo.id, { minutes: sessionMinutes, note, quote: v, pages: pageCount });
                }} placeholder="마음에 남는 문장을 적거나, 위 버튼으로 사진을 찍어보세요"
                style={{ width: "100%", minHeight: 64, resize: "none", borderRadius: 14, border: "1.5px solid #d9d2c2", padding: 13, fontSize: 14.5,
                  fontFamily: "inherit", color: C.ink, outline: "none", background: "#fff", marginBottom: 16 }} />

              <div className="cs-jua" style={{ fontSize: 14.5, color: C.greenDk, marginBottom: 6 }}>✏️ 오늘의 소감</div>
              <textarea value={note} onChange={(e) => {
                  const v = e.target.value;
                  setNote(v);
                  if (studentInfo?.id) setPendingReflection(studentInfo.id, { minutes: sessionMinutes, note: v, quote, pages: pageCount });
                }} placeholder="오늘 읽은 부분에서 느낀 점을 적어보세요"
                style={{ width: "100%", minHeight: 96, resize: "none", borderRadius: 14, border: "1.5px solid #d9d2c2", padding: 13, fontSize: 15,
                  fontFamily: "inherit", color: C.ink, outline: "none", background: "#fff" }} />
              <div style={{ fontSize: 11, color: note.trim().length >= MIN_NOTE_LENGTH ? C.green : "#c98a8a", textAlign: "right", marginTop: 4 }}>
                {note.trim().length}/{MIN_NOTE_LENGTH}자 이상</div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10 }}>
                <label style={{ fontSize: 13, color: C.inkSoft, whiteSpace: "nowrap" }}>오늘 읽은 페이지 수 (선택)</label>
                <input type="number" inputMode="numeric" min="0" value={pageCount}
                  onChange={(e) => {
                    const v = e.target.value.replace(/[^0-9]/g, "");
                    setPageCount(v);
                    if (studentInfo?.id) setPendingReflection(studentInfo.id, { minutes: sessionMinutes, note, quote, pages: v });
                  }} placeholder="예: 20"
                  style={{ flex: 1, minWidth: 0, width: "100%", boxSizing: "border-box", padding: "9px 12px", borderRadius: 10, border: "1.5px solid #d9d2c2", fontSize: 14,
                    fontFamily: "inherit", color: C.ink, outline: "none", background: "#fff" }} />
              </div>
              <button onClick={submit} disabled={note.trim().length < MIN_NOTE_LENGTH || submitBusy} className="cs-jua" style={{ width: "100%", marginTop: 10, padding: 15, borderRadius: 16,
                border: "none", fontSize: 17, color: "#fff", cursor: note.trim().length >= MIN_NOTE_LENGTH && !submitBusy ? "pointer" : "not-allowed",
                background: note.trim().length >= MIN_NOTE_LENGTH && !submitBusy ? `linear-gradient(${C.green}, ${C.greenDk})` : "#c3ccbe",
                boxShadow: note.trim().length >= MIN_NOTE_LENGTH ? "0 5px 14px #3f7e4e44" : "none" }}>
                {submitBusy ? "저장 중..." : waterReady ? "📔 기록 저장" : "💧 물 주기"}</button>
            </div>
          </div>
        )}

        {/* 책 상세정보 */}
        {bookDetail && (
          <div onClick={() => setBookDetail(null)} style={{ position: "fixed", inset: 0, background: "#2e3d2f99", zIndex: Z.card,
            display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 440, background: C.paper, borderRadius: "24px 24px 0 0",
              padding: "20px 22px 30px", maxHeight: "82vh", overflowY: "auto", animation: "cs-up .28s ease" }}>
              <div style={{ width: 44, height: 5, background: "#00000018", borderRadius: 3, margin: "0 auto 16px" }} />
              <div style={{ display: "flex", gap: 14 }}>
                <Cover title={bookDetail.title} cover={bookDetail.cover} size={78} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="cs-jua" style={{ fontSize: 18, color: C.greenDk, lineHeight: 1.25 }}>{bookDetail.title}</div>
                  <div style={{ fontSize: 13, color: C.inkSoft, marginTop: 4 }}>{bookDetail.author}</div>
                  {bookDetail.publisher && <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 2 }}>{bookDetail.publisher}</div>}
                  {bookDetail.price && <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 2 }}>{bookDetail.price.toLocaleString()}원</div>}
                </div>
              </div>
              <div style={{ fontSize: 13.5, color: C.ink, lineHeight: 1.6, marginTop: 16, whiteSpace: "pre-wrap" }}>
                {bookDetail.contents || "책 소개 정보가 없어요."}
              </div>
              {bookDetail.url && (
                <a href={bookDetail.url} target="_blank" rel="noreferrer" style={{ display: "block", marginTop: 8, fontSize: 12.5, color: C.green }}>
                  전체 소개 더 보기 →</a>
              )}
              <button onClick={() => { const b = bookDetail; setBookDetail(null); chooseBook(b); }} className="cs-jua"
                style={{ width: "100%", marginTop: 20, padding: 14, borderRadius: 14, border: "none", fontSize: 15.5, color: "#fff",
                  cursor: "pointer", background: `linear-gradient(${C.green}, ${C.greenDk})` }}>
                {myBook === bookDetail.title ? "선택됨" : "📖 이 책 읽기"}</button>
            </div>
          </div>
        )}

        {toast && (
          <div style={{ position: "fixed", bottom: 96, left: "50%", transform: "translateX(-50%)", background: "#2e3d2fee", color: "#fff",
            padding: "11px 18px", borderRadius: 30, fontSize: 13.5, zIndex: Z.toast, maxWidth: "88%", textAlign: "center" }}>{toast}</div>
        )}

        <div style={{ position: "fixed", bottom: 2, right: 4, fontSize: 8, color: "#00000033", zIndex: 9999, pointerEvents: "none" }}>
          v{typeof __BUILD_TIME__ !== "undefined" ? __BUILD_TIME__.slice(5, 16).replace("T", " ") : "?"}
        </div>
      </div>
    </div>
  );
}
