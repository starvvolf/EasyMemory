"use client";
// 코드 학습: 문제 설명 + 코드 편집기 + 실행 결과 + 코드 옆 AI. 예제 실행은 예제만 돌려 모두 보여 주고, 제출은 숨은 테스트까지
// 돌려 처음 틀린 하나만 보여 준다. Whether the code is right is the judge's call; the AI next to the code explains,
// hints in three steps, checks an approach before submitting and looks for a counterexample.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { call, errorText, go, handoff, later, shareContext } from "./api";
import { ReviewAfterSolve } from "./ReviewProgress";
import { GapList } from "./scene/Scene";
import { setBranch } from "./shelf";
import { CodeEditor, type EditorHandle } from "./CodeEditor";
import { Rich } from "./Rich";
import PsTutor from "./PsTutor";
import MemoToast, { memo, sheetLine, type SheetLite } from "./MemoToast";
import { LevelBox, LevelChip, NeedsPanel, type Level, type Needs, type SelfLevel } from "./CodeGrade";
import { COACH_ASKS, ModeSwitch, STEP_LABEL, TrainPanel, useLab, useTrain, useWatch, WatchStrip } from "./CodeTrain";

type Lang = "python" | "javascript" | "cpp" | "java" | "csharp";
type LangInfo = { lang: Lang; label: string; ready: boolean; version: string; help: string };
type ProblemLite = { id: string; title: string; kind: "full" | "blank"; knowledge: string[]; folder: string; source: string; status: "new" | "tried" | "wrong" | "solved"; tries: number; lastAt: string; createdAt: string; preparing?: boolean;
  level?: { self: SelfLevel; known?: { site: string; rating: string } } };
type TestCase = { input: string; output: string };
type Problem = { id: string; title: string; statement: string; inputText: string; outputText: string; examples: TestCase[]; hiddenTests: number; compare?: { mode?: "exact" | "approx" | "checker"; eps?: number }; kind: "full" | "blank"; knowledge: string[]; knowledgeIds: string[];
  folder: string; source: { kind: string; title: string; url?: string }; starters: Record<Lang, string>; hasReference: boolean; timeLimitMs: number; memoryLimitMb?: number;
  examplesFrom?: "source" | "made"; constraints?: string;
  /** 바로 열기: the hidden tests are still being made (or failed) */ preparing?: { since: string; error?: string };
  check?: { by: "source" | "cross"; cases: number; tries: number; human?: "match" | "skipped"; tests?: number; maxTests?: number; compared?: number;
    mutation?: { killed: number; total: number; survived: string[]; added: number };
    second?: { model: string; status: string; agreed: number; total: number; unchecked: number } } };
type Result = { index: number; verdict: string; ms: number; input: string; expected: string; got: string; stderr: string; diff?: string; cpuMs?: number; peakKb?: number; near?: "time" | "memory" };
type Judged = { verdict: string; passed: number; total: number; shown: Result[]; compile: string; ms: number };
type SubLite = { id: string; at: string; lang: Lang; mode: "example" | "submit"; verdict: string; passed: number; total: number; hints: number; lines: number };
type Msg = { who: "me" | "ai"; text: string; tag?: string; step?: string; /** 답이 아직 오는 중(스트리밍, 11/11) */ live?: boolean };

const VERDICT: Record<string, [string, string]> = { AC: ["맞았습니다", "good"], WA: ["틀렸습니다", "bad"], TLE: ["시간 초과", "help"], MLE: ["메모리 초과", "help"], RE: ["런타임 에러", "bad"], CE: ["컴파일 에러", "bad"], MISSING: ["실행기 없음", "help"] };
const STATUS: Record<ProblemLite["status"], [string, string]> = { new: ["새 문제", ""], tried: ["풀어 봄", "help"], wrong: ["틀림", "bad"], solved: ["맞음", "good"] };
const storedLang = (): Lang => { try { return (localStorage.getItem("code:lang") as Lang) || "python"; } catch { return "python"; } };
/** 튜터 방식(11/30 사용자): 소크라테스(답 안 줌) · 상황에 맞게(먼저 말하진 않지만 달라면 줌) · 바로 알려 줌. 직접 적은 말도 함께. */
type TutorMode = "socratic" | "flexible" | "direct";
const TUTOR_MODE_LABEL: Record<TutorMode, [string, string]> = {
  socratic: ["소크라테스", "답을 절대 알려 주지 않고 질문으로만 이끌어요."],
  flexible: ["상황에 맞게", "먼저 답을 말하진 않지만, 달라고 하면 언제든 알려 줘요."],
  direct: ["바로 알려 줌", "묻는 대로 바로 답과 코드를 줘요."],
};
const stored = (key: string, fallback: string) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
/** 셋 다 풀어 보기(11/30 사용자 "C++, 자바, 파이썬 동시에"): 맞힌 뒤에도 그 자리에서 다른 언어로 이어 푼다. */
const MAIN_LANGS: Lang[] = ["python", "cpp", "java"];

export default function CodeStudy({ openId }: { openId?: string }) {
  const [list, setList] = useState<ProblemLite[]>([]);
  const [langs, setLangs] = useState<LangInfo[]>([]);
  const [current, setCurrent] = useState<string | null>(() => { const id = openId ?? handoff.codeId ?? null; handoff.codeId = undefined; return id; });
  const [filter, setFilter] = useState<"all" | ProblemLite["status"]>("all");
  const [error, setError] = useState("");
  // PS 튜터(11/8) | 문제 목록: 마지막에 본 쪽을 기억한다.
  const [tab, setTab] = useState<"tutor" | "list">("tutor");
  useEffect(() => later(() => { try { if (localStorage.getItem("code:tab") === "list") setTab("list"); } catch { /* 없음 */ } }), []);
  const pickTab = (t: "tutor" | "list") => { setTab(t); try { localStorage.setItem("code:tab", t); } catch { /* 없음 */ } };
  const load = useCallback(async () => {
    try { const [p, l] = await Promise.all([call<{ problems: ProblemLite[] }>("/api/code/problems"), call<{ langs: LangInfo[] }>("/api/code/langs")]); setList(p.problems); setLangs(l.langs); }
    catch (e) { setError(errorText(e)); }
  }, []);
  useEffect(() => later(() => void load()), [load]);
  useEffect(() => {
    const on = (e: Event) => { const id = (e as CustomEvent<{ id?: string }>).detail?.id; if (id) setCurrent(id); };
    const fresh = () => setCurrent(null); // 새 문제 고르기: 열려 있던 문제를 닫고 고르는 화면으로
    window.addEventListener("recaller:code-open", on);
    window.addEventListener("recaller:code-new", fresh);
    return () => { window.removeEventListener("recaller:code-open", on); window.removeEventListener("recaller:code-new", fresh); };
  }, []);
  // 문제에서 나가면 공부 › 알고리즘 목록으로(위 "← 알고리즘 목록"과 같은 곳, 11/13)
  if (current) return <><MemoToast /><Solve key={current} id={current} langs={langs} onBack={() => { setCurrent(null); void load(); setBranch("code"); go("practice"); }} /></>;
  const shown = list.filter((p) => filter === "all" || p.status === filter);
  const tabs = <div className="ws-seg" role="tablist" style={{ alignSelf: "flex-start" }}>{([["tutor", "PS 튜터"], ["list", "문제 목록"]] as const).map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => pickTab(k)}>{label}</button>)}</div>;
  if (tab === "tutor") return <div className="cs stack"><MemoToast />{tabs}<PsTutor onOpenProblem={(id) => { void load(); setCurrent(id); }} /></div>;
  return (
    <div className="cs stack">
      <MemoToast />
      {tabs}
      <header className="row" style={{ justifyContent: "space-between" }}>
        <div><h2>알고리즘 문제</h2><p className="small muted">직접 짜서 실행하고 채점해요. 기억에는 PS 튜터에서 몰랐다가 배운 것만 남아요.</p></div>
        {langs.some((l) => !l.ready) ? <div className="row small">{langs.filter((l) => !l.ready).map((l) => <span key={l.lang} className="chip help" title={l.help}>{l.label} 설치 안 됨</span>)}</div> : null}
      </header>
      <Calibrated />
      {error ? <p className="ws-err">{error}</p> : null}
      <MakeProblem langs={langs} onMade={(id) => { void load(); setCurrent(id); }} onAdded={() => void load()} />
      <section className="panel stack">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <b>문제 {list.length}</b>
          <div className="kw-filters">{([["all", "전체"], ["new", "새 문제"], ["wrong", "틀린 것"], ["solved", "푼 것"]] as const).map(([k, label]) => <button key={k} className="chip-btn" aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}{k !== "all" ? ` ${list.filter((p) => p.status === k).length}` : ""}</button>)}</div>
        </div>
        {filter === "wrong" && shown.length ? <p className="small muted">틀린 문제예요. 다시 풀어서 맞히면 목록에서 빠져요.</p> : null}
        <ul className="cs-list">
          {shown.map((p) => (
            <li key={p.id}><button className="cs-row" onClick={() => setCurrent(p.id)}>
              <span className={`chip ${p.preparing ? "help" : STATUS[p.status][1]}`}>{p.preparing ? "준비 중" : STATUS[p.status][0]}</span>
              {p.level ? <LevelChip level={p.level.self} /> : null}
              <span className="cs-title">{p.title}</span>
              {p.kind === "blank" ? <span className="chip">빈칸</span> : null}
              <span className="small muted">{p.level?.known?.site ? `${p.level.known.site} ${p.level.known.rating} · ` : ""}{p.knowledge.join(" · ")}</span>
              <span className="small muted num">{p.tries ? `제출 ${p.tries}` : ""}</span>
            </button></li>
          ))}
        </ul>
      </section>
    </div>
  );
}

type Cal = { speed: number; at: string; via: string; base: Partial<Record<Lang, { cpuMs: number; peakKb: number }>>; ratios: Record<string, number> };
const LANG_SHORT: Record<Lang, string> = { python: "Python", javascript: "JS", cpp: "C++", java: "Java", csharp: "C#" };
/** 채점 보정: this PC's speed against the reference PC and each language's empty-program cost, taken off every run. */
function Calibrated() {
  const [cal, setCal] = useState<Cal | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const get = useCallback(async (again: boolean) => {
    setBusy(true);
    try { setCal((await call<{ calibration: Cal | null }>("/api/code/calibration", again ? {} : undefined)).calibration); } catch { setCal(null); } finally { setBusy(false); }
  }, []);
  useEffect(() => later(() => void get(false)), [get]);
  if (cal === null && !busy) return null; // this PC can't measure (not Windows): judged by the wall clock
  const speed = cal ? (cal.speed >= 1 ? `기준 PC보다 ${cal.speed.toFixed(2)}배 느림` : `기준 PC보다 ${(1 / cal.speed).toFixed(2)}배 빠름`) : "";
  return (
    <details className="small muted">
      <summary>{busy || !cal ? "채점 보정: 이 PC를 재는 중… (처음 한 번, 10~20초)" : `채점 보정: ${Math.abs(cal.speed - 1) < 0.05 ? "기준 PC와 같은 속도" : speed}`}</summary>
      {cal ? <p>시간은 이 PC 속도로 나눠 기준 PC 기준으로 재고, 언어마다 빈 프로그램이 쓰는 양을 빼요: {(Object.keys(LANG_SHORT) as Lang[]).filter((l) => cal.base[l]).map((l) => `${LANG_SHORT[l]} ${(cal.base[l]!.peakKb / 1024).toFixed(1)}MB·${cal.base[l]!.cpuMs}ms`).join(", ")}.
        {" "}벤치마크({cal.via === "cpp" ? "C++" : "JS"}) 계산 {cal.ratios.arith?.toFixed(2)} · 메모리 읽기 {cal.ratios.memory?.toFixed(2)} · 정렬 {cal.ratios.sort?.toFixed(2)}배. {new Date(cal.at).toLocaleDateString("ko-KR")}에 잼.
        {" "}<button className="btn ghost small" disabled={busy} onClick={() => void get(true)}>{busy ? "재는 중…" : "다시 재기"}</button></p> : null}
    </details>
  );
}

type Found = { title: string; number: string; url: string; site: string; why: string; level: string; pattern: string };
type Intake = { route: "image" | "paste" | "named" | "find"; say: string; kind: "full" | "blank"; lang?: Lang; from?: string; lesson?: string; assumed?: string[]; candidates?: Found[]; missed?: string };
/** 캡처를 보내기 좋게 줄인다(긴 변 1600px JPEG, 본문 1MB 제한 안으로). */
async function shrinkImage(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("이미지를 읽지 못했어요.")); i.src = url; });
    for (const [side, q] of [[1600, 0.85], [1280, 0.75], [1000, 0.7]] as const) {
      const k = Math.min(1, side / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext("2d"); if (!g) break;
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      const data = c.toDataURL("image/jpeg", q);
      if (data.length < 950_000) return data;
    }
    throw new Error("캡처가 너무 커요. 문제 부분만 잘라서 다시 넣어 주세요.");
  } finally { URL.revokeObjectURL(url); }
}
// 문제 받기(11/16 사용자 "입력창 하나로 가고 각 입력에 따라서 AI가 라우팅"): 캡처 · 붙여 넣은 글 · 문제 이름/번호 · 풀고 싶은 문제를 한 칸에서 받는다.
// AI 1번(/api/code/intake)이 길을 고르고, 만들기는 지금의 /api/code/make(from · lesson)로 한다. 내장 문제집은 쓰지 않는다.
/** 여러 문제 한 번에(11/18 사용자 "onoff로 문제 여러 개, 입력 따로 받아서 최대 10개, < > 버튼으로 넘기면서"): 칸 하나가 문제 하나. */
type Slot = { text: string; image: string | null; status: "" | "busy" | "ok" | "fail" | "pick"; note?: string; id?: string; title?: string };
const MAX_SLOTS = 10;
const emptySlot = (): Slot => ({ text: "", image: null, status: "" });
const newJob = () => `j-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
function MakeProblem({ onMade, onAdded }: { langs: LangInfo[]; onMade: (id: string) => void; onAdded: () => void }) {
  const [open, setOpen] = useState(false);
  const [one, setOne] = useState("");
  const [oneImage, setOneImage] = useState<string | null>(null);
  const [multi, setMulti] = useState(false);
  const [slots, setSlots] = useState<Slot[]>([emptySlot()]);
  const [cur, setCur] = useState(0);
  // 여러 문제 모드에서는 입력 칸이 지금 보고 있는 칸(cur)의 글 · 캡처를 고친다. 나머지 코드는 그대로 text · image를 쓴다.
  const text = multi ? slots[cur]?.text ?? "" : one;
  const image = multi ? slots[cur]?.image ?? null : oneImage;
  const patchSlot = (i: number, p: Partial<Slot>) => setSlots((old) => old.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const setText = (t: string) => (multi ? patchSlot(cur, { text: t, ...(slots[cur]?.status === "ok" ? {} : { status: "" as const, note: "" }) }) : setOne(t));
  const setImage = (img: string | null) => (multi ? patchSlot(cur, { image: img }) : setOneImage(img));
  const [busy, setBusy] = useState<"" | "route" | "make">("");
  const [error, setError] = useState("");
  const [plan, setPlan] = useState<Intake | null>(null);
  const [picking, setPicking] = useState("");
  /** A problem made before from the same address: open it, or make a new one anyway. */
  const [existing, setExisting] = useState<{ id: string; title: string; createdAt: string; count: number; from: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  /** 글을 못 읽었을 때(막힌 페이지 · 사본 없음): 이유와 함께 "비슷한 문제 가져오기 / 캡처나 글 넣기" 중 고르게(11/16 사용자). */
  const [unread, setUnread] = useState<{ reason: string; from: string; hint: string } | null>(null);
  const [ask, setAsk] = useState("");
  // 진행 상황(11/16 사용자 "가져오는 과정 뭐하고 있는지 보이게"): 보낼 때 job 하나를 정하고, 서버가 쌓는 단계를 짧게 물어 읽는다.
  const [job, setJob] = useState("");
  const [steps, setSteps] = useState<Array<{ sec: number; text: string }>>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!job || !busy) return;
    // 끝난 뒤에도 한 번 더 읽어 마지막 단계(실패한 곳 포함)까지 남긴다. 늦게 온 답이 새 job의 목록을 덮지 않게 job을 확인한다.
    const read = async () => { try { const r = await fetch(`/api/code/progress/${job}`, { cache: "no-store" }); if (r.ok) { const j = await r.json() as { steps: Array<{ sec: number; text: string }> }; setSteps((old) => (jobNow.current === job ? j.steps : old)); } } catch { /* 다음에 */ } };
    void read();
    const t = window.setInterval(() => { void read(); setTick((x) => x + 1); }, 800);
    return () => { window.clearInterval(t); void read(); };
  }, [job, busy]);
  const startedAt = useRef(0);
  const jobNow = useRef("");
  useEffect(() => { jobNow.current = job; }, [job]);
  if (!open) return <div className="row"><button className="btn" onClick={() => setOpen(true)}>+ 문제 가져오기 (AI)</button></div>;
  const done = (id: string) => { setOpen(false); setOne(""); setOneImage(null); setPlan(null); setExisting(null); if (multi) { setMulti(false); setSlots([emptySlot()]); setCur(0); } onMade(id); };
  const takeImage = async (file: Blob | null | undefined) => {
    if (!file || !file.type.startsWith("image/")) return;
    setError("");
    try { setImage(await shrinkImage(file)); } catch (e) { setError(errorText(e)); }
  };
  const make = async (args: { from?: string; lesson?: string; topic?: string; kind: "full" | "blank"; lang?: Lang; again?: boolean; job?: string; hint?: string }) => {
    setBusy("make"); setError(""); setExisting(null); setUnread(null);
    try {
      const lang = args.kind === "blank" ? args.lang ?? storedLang() : undefined;
      const made = await call<{ problem?: { id: string }; existing?: { id: string; title: string; createdAt: string; count: number }; unreadable?: { reason: string; from: string } }>("/api/code/make",
        { job: args.job ?? jobRef(), ...(args.from ? { from: args.from } : {}), ...(args.hint ? { hint: args.hint.slice(0, 300) } : {}), ...(args.topic ? { topic: args.topic.slice(0, 300) } : {}), ...(args.lesson ? { lesson: args.lesson } : {}), kind: args.kind, ...(lang ? { lang } : {}), ...(args.again ? { again: true } : {}) });
      if (made.unreadable) setUnread({ ...made.unreadable, hint: args.hint || made.unreadable.from });
      else if (made.existing) setExisting({ ...made.existing, from: args.from ?? "" }); else if (made.problem) done(made.problem.id);
    } catch (e) { setError(errorText(e)); } finally { setBusy(""); }
  };
  const send = async (override?: string) => {
    if (busy) return;
    const text_ = override ?? text;
    setUnread(null); setAsk("");
    const id = newJob();
    setJob(id); setSteps([]); startedAt.current = Date.now();
    setBusy("route"); setError(""); setPlan(null); setExisting(null);
    let got: Intake | null = null;
    try { got = await call<Intake>("/api/code/intake", { job: id, text: text_, ...(image ? { image } : {}) }); setPlan(got); }
    catch (e) { setError(errorText(e)); }
    finally { setBusy(""); }
    if (!got || got.route === "find") return;
    await make({ job: id, hint: text_.trim().slice(0, 200), ...(got.from ? { from: got.from } : {}), ...(got.lesson ? { lesson: got.lesson } : {}), kind: got.kind, ...(got.lang ? { lang: got.lang } : {}) });
  };
  /** 여러 문제: 내용이 있는 칸을 하나씩 차례로(동시에 돌리면 ChatGPT 사용량 제한에 걸리기 쉬움). 고를 후보가 나온 칸은 건너뛰고 알려 준다. */
  const sendAll = async () => {
    if (busy) return;
    const todo = slots.map((x, i) => ({ x, i })).filter(({ x }) => (x.text.trim() || x.image) && x.status !== "ok");
    if (!todo.length) { setError("내용이 있는 칸이 없어요."); return; }
    setError(""); setPlan(null); setExisting(null); setUnread(null); setAsk("");
    let added = 0;
    for (const { x, i } of todo) {
      setCur(i); patchSlot(i, { status: "busy", note: "" });
      const id = newJob();
      setJob(id); setSteps([]); startedAt.current = Date.now(); setBusy("make");
      try {
        const got = await call<Intake>("/api/code/intake", { job: id, text: x.text, ...(x.image ? { image: x.image } : {}) });
        if (got.route === "find") {
          patchSlot(i, { status: "pick", note: got.candidates?.length ? `하나로 정해지지 않았어요. 후보: ${got.candidates.slice(0, 3).map((c) => c.title).join(" · ")} — 번호나 이름을 정확히 적어 다시 보내 주세요.` : got.say || "그 문제를 찾지 못했어요." });
          continue;
        }
        const lang = got.kind === "blank" ? got.lang ?? storedLang() : undefined;
        const made = await call<{ problem?: { id: string; title?: string }; existing?: { id: string; title: string }; unreadable?: { reason: string } }>("/api/code/make",
          { job: id, hint: x.text.trim().slice(0, 200), ...(got.from ? { from: got.from } : {}), ...(got.lesson ? { lesson: got.lesson } : {}), kind: got.kind, ...(lang ? { lang } : {}) });
        if (made.unreadable) patchSlot(i, { status: "fail", note: `${made.unreadable.reason} 문제 글을 가져오지 못했어요. 캡처나 문제 글을 넣어 다시 보내 주세요.` });
        else if (made.existing) patchSlot(i, { status: "ok", id: made.existing.id, title: made.existing.title, note: "이미 가져온 문제예요" });
        else if (made.problem) { added++; patchSlot(i, { status: "ok", id: made.problem.id, title: made.problem.title ?? "", note: "" }); onAdded(); }
      } catch (e) { patchSlot(i, { status: "fail", note: errorText(e) }); }
    }
    setBusy("");
    if (added) onAdded();
  };
  const addSlot = () => { if (slots.length >= MAX_SLOTS) return; setSlots((old) => [...old, emptySlot()]); setCur(slots.length); boxRef.current?.focus(); };
  const dropSlot = () => { if (slots.length <= 1) { setSlots([emptySlot()]); return; } setSlots((old) => old.filter((_, k) => k !== cur)); setCur((c) => Math.max(0, Math.min(c, slots.length - 2))); };
  const toggleMulti = () => {
    if (busy) return;
    if (!multi) { setSlots([{ ...emptySlot(), text: one, image: oneImage }]); setCur(0); setPlan(null); setUnread(null); setExisting(null); }
    else { setOne(slots[cur]?.text ?? ""); setOneImage(slots[cur]?.image ?? null); }
    setMulti(!multi);
  };
  /** 같은 진행 목록에 이어 적는다(보내기 → 만들기). 후보를 고를 때처럼 새로 시작하면 새 job. */
  function jobRef() { if (job) return job; const id = newJob(); setJob(id); startedAt.current = Date.now(); return id; }
  /** 선택지(11/18): 직접 넣기 — 캡처 · 문제 글 · 블로그 주소 */
  const putIn = () => { setUnread(null); setText(""); setPlan(null); setAsk("그 문제를 캡처해서 여기에 Ctrl+V(또는 [캡처 넣기]) 하거나, 문제 글이나 그 문제를 옮겨 적은 블로그 주소를 붙여 넣고 보내 주세요."); boxRef.current?.focus(); };
  /** 선택지(11/18): 그 문제 이름 · 설명을 주제로 AI가 연습 문제를 새로 만든다(원문이 아니라 비슷한 새 문제). */
  const makeLike = async (what: string) => { setPlan(null); await make({ topic: `${what.replace(/\s+/g, " ").trim().slice(0, 240)} (이 문제와 같은 생각을 쓰는 연습 문제)`, kind: plan?.kind ?? "full", ...(plan?.lang ? { lang: plan.lang } : {}) }); };
  const pick = async (c: Found) => { setPicking(c.url); await make({ hint: [c.title, c.site, c.level, c.pattern].filter(Boolean).join(" · "), from: c.number && /acmicpc\.net/.test(c.url) ? c.number : c.url, kind: plan?.kind ?? "full", ...(plan?.lang ? { lang: plan.lang } : {}) }); setPicking(""); };
  const working = busy === "route" ? (image ? "캡처를 읽는 중… (10~30초)" : "무엇을 할지 보는 중… (5~30초)")
    : busy === "make" ? (plan?.route === "named" ? "문제를 가져오는 중… (백준 문제는 몇 초면 열려요)" : "문제를 만드는 중… (30초~1분: 모범 풀이와 숨은 테스트를 확인해요)") : "";
  return (
    <section className="panel stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <b>문제 가져오기</b>
        <label className="small row" style={{ gap: 6, cursor: busy ? "default" : "pointer" }}>
          <input type="checkbox" checked={multi} disabled={Boolean(busy)} onChange={toggleMulti} /> 여러 문제 한 번에 (최대 {MAX_SLOTS}개)
        </label>
      </div>
      {multi ? (
        <div className="row small" style={{ gap: 6 }}>
          <button className="btn ghost small" aria-label="앞 칸" disabled={cur === 0} onClick={() => setCur(cur - 1)}>&lt;</button>
          <b>{cur + 1} / {slots.length}</b>
          <button className="btn ghost small" aria-label="다음 칸" disabled={cur >= slots.length - 1} onClick={() => setCur(cur + 1)}>&gt;</button>
          <button className="btn small" disabled={Boolean(busy) || slots.length >= MAX_SLOTS} onClick={addSlot}>+ 칸 더하기</button>
          <button className="btn ghost small" disabled={Boolean(busy)} onClick={dropSlot}>이 칸 빼기</button>
          <span className="muted">
            {slots.map((x, k) => <span key={k} title={x.title || x.text.slice(0, 40)} style={{ cursor: "pointer", marginRight: 2 }} onClick={() => setCur(k)}>
              {x.status === "ok" ? "✓" : x.status === "fail" ? "✗" : x.status === "pick" ? "?" : x.status === "busy" ? "⏳" : x.text.trim() || x.image ? "●" : "○"}</span>)}
          </span>
        </div>) : null}
      {multi && slots[cur]?.status && slots[cur].status !== "busy" ? (
        <div className="row small">
          <span>{slots[cur].status === "ok" ? <>✓ <b>{slots[cur].title || "만든 문제"}</b>{slots[cur].note ? ` (${slots[cur].note})` : ""}</> : `${slots[cur].status === "pick" ? "?" : "✗"} ${slots[cur].note ?? ""}`}</span>
          {slots[cur].status === "ok" && slots[cur].id ? <button className="btn primary small" onClick={() => done(slots[cur].id!)}>열기</button> : null}
        </div>) : null}
      <p className="small muted">한 칸에 적어요. 백준 번호 · 문제 이름이면 그 문제를, 문제 글을 붙여 넣거나 캡처를 넣으면 그걸로, 풀고 싶은 걸 말하면(비워도 돼요) 지금 수준에 맞는 문제를 찾아 와요. &quot;빈칸으로&quot;, &quot;C++로&quot;처럼 덧붙여도 돼요.</p>
      <textarea ref={boxRef} className="ws-input" rows={text.includes("\n") ? 6 : 2} value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !text.includes("\n")) { e.preventDefault(); if (!multi) void send(); else if (cur < slots.length - 1) setCur(cur + 1); else addSlot(); } }}
        onPaste={(e) => { const f = [...e.clipboardData.items].find((i) => i.type.startsWith("image/"))?.getAsFile(); if (f) { e.preventDefault(); void takeImage(f); } }}
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { const f = e.dataTransfer.files?.[0]; if (f?.type.startsWith("image/")) { e.preventDefault(); void takeImage(f); } }}
        placeholder="예: 7785 · 백준 토마토 · BFS 쉬운 거 · 문제 글 붙여 넣기 · 캡처는 Ctrl+V나 끌어 놓기" />
      {image ? <div className="row small"><img src={image} alt="넣은 캡처" style={{ maxHeight: 120, maxWidth: 240, borderRadius: 8, border: "1px solid var(--line)" }} />
        <button className="btn ghost small" disabled={Boolean(busy)} onClick={() => setImage(null)}>캡처 빼기</button></div> : null}
      <div className="row">
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { void takeImage(e.target.files?.[0]); e.target.value = ""; }} />
        <button className="btn small" disabled={Boolean(busy)} onClick={() => fileRef.current?.click()}>캡처 넣기</button>
        {multi
          ? <button className="btn primary small" disabled={Boolean(busy)} onClick={() => void sendAll()}>{busy ? `${cur + 1}번 칸 ${working || "하는 중…"}` : `모두 보내기 (${slots.filter((x) => (x.text.trim() || x.image) && x.status !== "ok").length}개)`}</button>
          : <button className="btn primary small" disabled={Boolean(busy) || Boolean(picking)} onClick={() => void send()}>{busy ? working : plan ? "다시 보내기" : "보내기"}</button>}
        <button className="btn ghost small" disabled={Boolean(busy)} onClick={() => setOpen(false)}>닫기</button>
      </div>
      {steps.length || busy ? (
        <ol className="small" style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 2 }} aria-live="polite">
          {steps.map((st, i) => <li key={i} style={{ color: i === steps.length - 1 && busy ? "var(--ink)" : "var(--muted)" }}>
            {i === steps.length - 1 && busy ? "⏳ " : i === steps.length - 1 && error ? "✗ " : "✓ "}{st.text} <span className="muted">· {st.sec}초</span></li>)}
          {busy && !steps.length ? <li className="muted">⏳ 시작하는 중…</li> : null}
          {busy && startedAt.current ? <li className="muted" style={{ listStyle: "none", marginLeft: -18 }} data-tick={tick}>지금까지 {Math.round((Date.now() - startedAt.current) / 1000)}초</li> : null}
        </ol>) : null}
      {plan?.say ? <p className="small">{plan.say}</p> : null}
      {plan?.assumed?.length ? <div className="small muted">캡처에서 안 보여 채운 조건:<ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{plan.assumed.map((a, i) => <li key={i}>{a}</li>)}</ul></div> : null}
      {plan?.route === "find" ? (plan.candidates?.length ? (
        <ul className="cs-found">{plan.candidates.map((c) => (
          <li key={c.url}>
            <div className="cs-found-text"><b>{c.title}</b> <span className="small muted">{[c.site, c.level, c.pattern].filter(Boolean).join(" · ")}</span>{c.why ? <p className="small">{c.why}</p> : null}</div>
            <button className="btn small" disabled={Boolean(picking) || Boolean(busy)} onClick={() => void pick(c)}>{picking === c.url ? "가져오는 중…" : "이걸로 풀기"}</button>
          </li>))}
        </ul>) : <p className="small muted">새로 고를 만한 문제를 못 찾았어요. 말을 조금 바꿔서 다시 보내 봐요.</p>) : null}
      {plan?.route === "find" && plan.missed ? (
        <div className="stack small" style={{ border: "1px solid var(--line)", borderRadius: 10, padding: "10px 12px" }}>
          <span>{plan.candidates?.length ? "위의 비슷한 문제 중에서 고르거나, 다른 방법을 골라 주세요." : "다른 방법을 골라 주세요."}</span>
          <div className="row">
            <button className="btn small" disabled={Boolean(busy)} onClick={putIn}>캡처나 글 · 주소 넣기</button>
            <button className="btn small" disabled={Boolean(busy)} onClick={() => void makeLike(plan.missed!)}>이 문제를 바탕으로 연습 문제 만들기</button>
          </div>
        </div>) : null}
      {unread ? (
        <div className="stack small" style={{ border: "1px solid var(--line)", borderRadius: 10, padding: "10px 12px" }}>
          <span>{unread.reason} 문제 글을 가져오지 못했어요. 어떻게 할까요?</span>
          <div className="row">
            <button className="btn primary small" disabled={Boolean(busy)} onClick={() => void send(`이 문제와 비슷한 문제를 찾아 줘: ${unread.hint}. 못 읽은 주소(${unread.from})와 같은 사이트 말고, 백준 문제로.`)}>비슷한 문제 가져오기</button>
            <button className="btn small" disabled={Boolean(busy)} onClick={putIn}>캡처나 글 · 주소 넣기</button>
            <button className="btn small" disabled={Boolean(busy)} onClick={() => void makeLike(unread.hint)}>이 문제를 바탕으로 연습 문제 만들기</button>
          </div>
        </div>) : null}
      {ask ? <p className="small">{ask}</p> : null}
      {existing ? (
        <div className="row small">
          <span>이미 가져온 문제예요: <b>{existing.title}</b> ({existing.createdAt.slice(5, 10).replace("-", "/")}{existing.count > 1 ? ` 외 ${existing.count - 1}개` : ""})</span>
          <button className="btn primary small" onClick={() => done(existing.id)}>열기</button>
          <button className="btn ghost small" disabled={Boolean(busy)} onClick={() => void make({ from: existing.from, kind: plan?.kind ?? "full", ...(plan?.lang ? { lang: plan.lang } : {}), again: true })}>새로 만들기</button>
        </div>
      ) : null}
      {error ? <p className="ws-err">{error}</p> : null}
    </section>
  );
}

function Solve({ id, langs, onBack }: { id: string; langs: LangInfo[]; onBack: () => void }) {
  const [problem, setProblem] = useState<Problem | null>(null);
  const [drafts, setDrafts] = useState<Partial<Record<Lang, string>>>({});
  const [subs, setSubs] = useState<SubLite[]>([]);
  const [grade, setGrade] = useState<{ level: Level; needs: Needs | null; busy: { self: boolean; known: boolean }; error: string; loaded: boolean }>({ level: {}, needs: null, busy: { self: false, known: false }, error: "", loaded: false });
  const [lang, setLang] = useState<Lang>(storedLang());
  const [code, setCode] = useState("");
  const [result, setResult] = useState<(Judged & { mode: "example" | "submit" }) | null>(null);
  const [custom, setCustom] = useState<{ open: boolean; input: string; out: string }>({ open: false, input: "", out: "" });
  const [running, setRunning] = useState("");
  const [reviewPid, setReviewPid] = useState(""); // 맞힌 뒤 리뷰 진행 카드(11/12)
  const [justSolved, setJustSolved] = useState<Lang | null>(null);
  const [tutorMode, setTutorModeState] = useState<TutorMode>(() => { const m = stored("code:tutorMode", "flexible"); return m in TUTOR_MODE_LABEL ? m as TutorMode : "flexible"; });
  const [tutorCustom, setTutorCustomState] = useState(() => stored("code:tutorCustom", ""));
  const setTutorMode = (m: TutorMode) => { setTutorModeState(m); try { localStorage.setItem("code:tutorMode", m); } catch { /* storage off */ } };
  const setTutorCustom = (t: string) => { setTutorCustomState(t); try { localStorage.setItem("code:tutorCustom", t); } catch { /* storage off */ } };
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [hints, setHints] = useState(0);
  // 도움 네 칸(11/11): 작은 도움부터 차례로. 재료(교육용 문제 모델)가 있는 문제에서만 나온다. 연 칸은 서버가 튜터 기록에 남긴다.
  const [help, setHelp] = useState<HelpInfo | null>(null);
  // 뼈대 코드(4칸)는 누르면 편집기에 바로 들어간다(11/11 사용자 "자동으로 덮어 써주면"). 그 전 코드는 [내 코드로 되돌리기]로.
  const [before, setBefore] = useState<string | null>(null);
  // 왼쪽 문제 칸·오른쪽 튜터 칸 높이를 "화면에서 이 칸이 시작하는 곳 ~ 화면 아래"로(11/12 사용자 "채팅창이 너무 밑에 가 있는 느낌"):
  // 예전엔 화면 높이 그대로라 위 머리·탭만큼 아래로 넘쳐 질문 칸이 화면 밖에 있었다.
  const solveRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const fit = () => { const el = solveRef.current; if (!el) return; const top = el.getBoundingClientRect().top + window.scrollY; el.style.setProperty("--cs-h", `max(480px, calc(100vh - ${Math.round(top) + 14}px))`); };
    fit(); const t = setTimeout(fit, 400);
    window.addEventListener("resize", fit);
    return () => { clearTimeout(t); window.removeEventListener("resize", fit); };
  }, [id, Boolean(problem)]); // eslint-disable-line react-hooks/exhaustive-deps -- 문제가 처음 그려진 뒤 한 번 더 잰다
  // 도움 칸(AI 튜터)은 이 문제의 교육용 모델이 있어야 나온다. 방금 만든 백준 문제는 모델을 뒤에서 만드는 중(AI 1번, 20초쯤)이라
  // 처음엔 없다 → 백준 문제면 생길 때까지 4초마다 다시 물어본다(최대 2분). 11/12 사용자 "새로 문제 만들었는데 AI 튜터가 없음".
  const [helpWait, setHelpWait] = useState(false);
  const isBoj = /^BOJ\s*\d+/.test(problem?.title ?? "");
  useEffect(() => { setHelp(null); setBefore(null); void call<{ help: HelpInfo | null }>(`/api/code/problem/${id}/help`).then((r) => setHelp(r.help)).catch(() => undefined); }, [id]);
  useEffect(() => {
    if (help || !isBoj) { setHelpWait(false); return; }
    let n = 0;
    setHelpWait(true);
    const t = setInterval(() => {
      if (++n > 30) { clearInterval(t); setHelpWait(false); return; }
      void call<{ help: HelpInfo | null }>(`/api/code/problem/${id}/help`).then((r) => { if (r.help) { setHelp(r.help); clearInterval(t); setHelpWait(false); } }).catch(() => undefined);
    }, 4000);
    return () => clearInterval(t);
  }, [id, help, isBoj]);
  const [asking, setAsking] = useState(false);
  // 상황 재현의 [튜터와 다시 보기]가 건넨 말을 질문 칸에 미리 넣는다(11/15 [경계] A, scene/Scene.tsx)
  const [question, setQuestion] = useState(() => { try { return sessionStorage.getItem(`code:ask:${id}`) ?? ""; } catch { return ""; } });
  useEffect(() => { try { sessionStorage.removeItem(`code:ask:${id}`); } catch { /* 없음 */ } }, [id]);
  const [error, setError] = useState("");
  const editor = useRef<EditorHandle | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatEnd = useRef<HTMLDivElement>(null);
  // 훈련 모드 · 지켜보기: only where the server switched them on (PS 실험 서버, CodeTrain.tsx).
  const lab = useLab();
  const train = useTrain(id, lab.train);
  const training = lab.train && train.state?.mode === "train";
  // 훈련 모드에서 구현 단계 전에는 AI 칸이 코드 힌트 대신 지금 단계를 돕는 코치가 돼요 (답·코드는 주지 않음).
  const [trainStep, setTrainStep] = useState("");
  const coaching = training && ["understand", "model", "approach", "correct", "complexity"].includes(trainStep);
  // 훈련 모드에서는 단계마다 채팅이 따로예요: 다음 단계로 가면 빈 채팅, 앞 단계로 돌아가면 그 단계 대화가 다시 보여요.
  const stepNow = training ? trainStep : "";
  const watch = useWatch({ id, lang, code, enabled: lab.watch && Boolean(problem), examples: problem?.examples ?? [] });

  useEffect(() => {
    call<{ problem: Problem; drafts: Partial<Record<Lang, string>>; submissions: SubLite[]; level: Level | null; needs: Needs }>(`/api/code/problem/${id}`).then((r) => {
      setProblem(r.problem); setDrafts(r.drafts); setSubs(r.submissions); setGrade({ level: r.level ?? {}, needs: r.needs, busy: { self: false, known: false }, error: "", loaded: true });
      const l = storedLang();
      setCode(r.drafts[l] ?? r.problem.starters[l]);
      shareContext({ view: "code", title: r.problem.title, refs: [`code:${id}`], knowledgeIds: r.problem.knowledgeIds, problemId: id, text: r.problem.statement });
      // 채팅 되살리기(11/12 사용자 "방금까지 얘기한 대화 내용이 날아감"): 대화 장부(서버)에서 이번 풀이의 질문·답을 다시 채운다.
      // 이번 풀이 = 마지막으로 맞힌 제출 뒤, 12시간 안. 화면을 새로 고치거나 앱을 다시 켜도 이어서 볼 수 있다.
      const lastAc = [...r.submissions].reverse().find((x) => x.mode === "submit" && x.verdict === "AC")?.at ?? "";
      const since = new Date(Date.now() - 12 * 3600_000).toISOString();
      void call<{ items: Array<{ at: string; kind: string; q: string; a: string }> }>(`/api/code/tutor/talk?problem=${encodeURIComponent(id)}`).then((t) => {
        const keep = t.items.filter((x) => x.at >= since && x.kind !== "도움 칸");
        if (!keep.length) return;
        const pair = (x: (typeof keep)[number]): Msg[] => [{ who: "me", text: x.q, ...(x.kind !== "질문" ? { tag: x.kind } : {}) }, { who: "ai", text: x.a }];
        const before = keep.filter((x) => x.at <= lastAc), after = keep.filter((x) => x.at > lastAc);
        // 맞힌 뒤 다시 열었으면 그 앞 대화는 "지난 풀이"로 보여 주고(튜터에게는 넘기지 않게 이름표를 붙임), 이번 풀이의 받은 도움 수에는 넣지 않는다.
        const restored: Msg[] = [...before.flatMap((x) => pair(x).map((m) => ({ ...m, tag: "지난 풀이" }))),
          ...(before.length && after.length ? [{ who: "ai" as const, tag: "채점", text: "여기까지 지난 풀이(맞힘)예요. 아래부터 이번 풀이예요." }] : []), ...after.flatMap(pair)];
        setMsgs((m) => (m.length ? m : restored));
        setHints((h) => Math.max(h, after.filter((x) => x.kind === "질문" || x.kind === "힌트").length));
      }).catch(() => undefined);
    }).catch((e) => setError(errorText(e)));
  }, [id]);
  // 바로 열기: while the hidden tests are made in the background, look again every 2 seconds (the code typed so far stays).
  const preparing = problem?.preparing && !problem.preparing.error ? problem.preparing.since : "";
  useEffect(() => {
    if (!preparing) return;
    const timer = setInterval(() => {
      void call<{ problem: Problem; level: Level | null; needs: Needs }>(`/api/code/problem/${id}`).then((r) => {
        if (r.problem.preparing && !r.problem.preparing.error) return;
        setProblem(r.problem);
        shareContext({ view: "code", title: r.problem.title, refs: [`code:${id}`], knowledgeIds: r.problem.knowledgeIds, problemId: id, text: r.problem.statement });
      }).catch(() => undefined);
    }, 2000);
    return () => clearInterval(timer);
  }, [id, preparing]);
  // 난이도·필요한 능력: 받아 둔 판단이 없으면 한 번 묻는다(AI 1번). 숨은 테스트를 만드는 중이면 끝난 뒤에(모범 풀이를 같이 보려고).
  // 먼저 검색 없는 호출(자체 판단 + AI가 아는 등급, 약 3초). 그 뒤에도 등급이 비었을 때만 웹 검색(약 9초).
  const needSelf = grade.loaded && !grade.level.self && !preparing;
  const needKnown = grade.loaded && Boolean(grade.level.self) && (!grade.level.known || grade.level.known.failed) && !preparing;
  useEffect(() => {
    if (!needSelf) return;
    let alive = true;
    setGrade((g) => ({ ...g, busy: { ...g.busy, self: true }, error: "" }));
    call<{ self: NonNullable<Level["self"]>; known: Level["known"] | null; needs: Needs }>(`/api/code/problem/${id}/level/self`, {})
      .then((r) => { if (alive) setGrade((g) => ({ ...g, level: { ...g.level, self: r.self, ...(r.known ? { known: r.known } : {}) }, needs: r.needs, busy: { ...g.busy, self: false } })); })
      .catch((e) => { if (alive) setGrade((g) => ({ ...g, busy: { ...g.busy, self: false }, error: `수준을 받지 못했어요: ${errorText(e)}` })); });
    return () => { alive = false; };
  }, [id, needSelf]);
  useEffect(() => {
    if (!needKnown) return;
    let alive = true;
    setGrade((g) => ({ ...g, busy: { ...g.busy, known: true } }));
    call<{ known: NonNullable<Level["known"]> }>(`/api/code/problem/${id}/level/known`, {})
      .then((r) => { if (alive) setGrade((g) => ({ ...g, level: { ...g.level, known: r.known }, busy: { ...g.busy, known: false } })); })
      .catch(() => { if (alive) setGrade((g) => ({ ...g, level: { ...g.level, known: { site: "", rating: "", from: "", failed: true } }, busy: { ...g.busy, known: false } })); });
    return () => { alive = false; };
  }, [id, needKnown]);
  const retryPrepare = async () => {
    setError("");
    try { await call(`/api/code/problem/${id}/prepare`, {}); setProblem((p) => p ? { ...p, preparing: { since: new Date().toISOString() } } : p); }
    catch (e) { setError(errorText(e)); }
  };
  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs]);
  // 나가기·앱 끄기(11/11 사용자 "인터랙션이 있이 나갔으면 저장", "X를 눌러 앱을 끌 때도"): 한 게 있으면 문제 한 장(하다가 나감)으로
  // 남기고, 그동안 미니 탭으로 보여 준다. 앱을 끄는 중이면 AI 정리는 다음에 켤 때(tutor/sheets.ts).
  const touched = useRef(false);
  const openedAt = useRef("");
  const latest = useRef({ code: "", lang: "python" as Lang });
  useEffect(() => { latest.current = { code, lang }; }, [code, lang]);
  const leave = useRef<(quit: boolean) => Promise<void>>(async () => undefined);
  useEffect(() => {
    if (!openedAt.current) openedAt.current = new Date().toISOString();
    leave.current = async (quit: boolean) => {
      const t = touched.current;
      touched.current = false;
      const { code: c, lang: l } = latest.current;
      if (t) memo({ state: "saving", text: quit ? "끄기 전에 공부하던 것을 남기는 중이에요" : "공부하던 것을 기억에 남기는 중이에요" });
      try {
        const r = await call<{ sheet: SheetLite | null }>(`/api/code/problem/${id}/end`, { ...(t && c ? { lang: l, code: c } : {}), touched: t, quit, since: openedAt.current });
        if (t) memo(r.sheet ? { state: "done", text: sheetLine(r.sheet, quit) } : { state: "hide" });
      } catch { if (t) memo({ state: "hide" }); }
    };
  });
  useEffect(() => {
    const w = window as unknown as { __recallerQuitHooks?: Set<() => Promise<unknown>>; __recallerBeforeQuit?: () => Promise<unknown> };
    const hooks = (w.__recallerQuitHooks ??= new Set());
    // 끄기 전에(desktop/main.js): 남긴 게 있었는지(수)를 돌려준다. 있으면 앱이 미니 탭을 잠깐 보여 주고 끈다.
    w.__recallerBeforeQuit ??= () => Promise.all([...hooks].map((h) => h().catch(() => false))).then((r) => r.filter(Boolean).length);
    const hook = () => { const had = touched.current; return leave.current(true).then(() => had); };
    hooks.add(hook);
    // 데스크톱 앱 밖(브라우저 탭 닫기): 남은 게 있으면 keepalive로 한 번 보낸다(AI 정리는 다음에).
    const onHide = () => {
      if (!touched.current) return;
      touched.current = false;
      try { void fetch(`/api/code/problem/${id}/end`, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...latest.current, touched: true, quit: true, since: openedAt.current }) }); } catch { /* 닫히는 중 */ }
    };
    window.addEventListener("pagehide", onHide);
    return () => { hooks.delete(hook); window.removeEventListener("pagehide", onHide); void leave.current(false); };
  }, [id]);
  const onCode = useCallback((v: string) => {
    touched.current = true;
    setCode(v);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => { void call(`/api/code/problem/${id}/draft`, { lang, code: v }).catch(() => undefined); setDrafts((d) => ({ ...d, [lang]: v })); }, 800);
  }, [id, lang]);
  const switchLang = (next: Lang) => {
    void call(`/api/code/problem/${id}/draft`, { lang, code }).catch(() => undefined);
    const d = { ...drafts, [lang]: code };
    setDrafts(d); setLang(next); setCode(d[next] ?? problem!.starters[next]);
    try { localStorage.setItem("code:lang", next); } catch { /* storage off */ }
  };
  // The editor is the source of truth at the moment of a click (state may lag a keystroke behind).
  const now = () => editor.current?.value() ?? code;
  const judge = async (mode: "example" | "submit") => {
    touched.current = true;
    setRunning(mode); setError("");
    const solvedBefore = subs.some((x) => x.mode === "submit" && x.verdict === "AC");
    try {
      const r = await call<Judged>(`/api/code/problem/${id}/submit`, { lang, code: now(), mode, hints, ...(watch.advice ? { advice: watch.advice } : {}) });
      setResult({ ...r, mode });
      watch.noteRun(mode, r.verdict);
      if (mode === "submit") {
        setSubs((await call<{ submissions: SubLite[] }>(`/api/code/problem/${id}`)).submissions);
        if (r.verdict === "AC" && (training || watch.advice)) { setMsgs((m) => [...m, { step: stepNow, who: "ai", tag: "채점", text: training ? "맞았습니다! 훈련 모드로 푼 문제는 기록에 '훈련 모드로 통과'로 남아요. 왼쪽 7단계 복기에서 배운 것을 남기고, 며칠 뒤 기본 모드로 혼자 풀면 '앎'이 돼요." : `맞았습니다! 지켜보기 조언을 ${watch.advice}번 받고 풀었어요. 며칠 뒤 혼자 다시 풀면 '앎'이 돼요.` }]); setHints(0); watch.resetAdvice(); }
        else if (r.verdict === "AC" && solvedBefore) { setMsgs((m) => [...m, { step: stepNow, who: "ai", tag: "채점", text: `${LANG_SHORT[lang]}로도 맞았습니다!` }]); setHints(0); }
        else if (r.verdict === "AC") { setMsgs((m) => [...m, { step: stepNow, who: "ai", tag: "채점", text: hints ? `맞았습니다! 힌트 ${hints}번을 받고 풀었어요. 며칠 뒤 힌트 없이 다시 풀어 보면 기억이 '앎'이 돼요.` : "맞았습니다! 힌트 없이 풀어서 이 문제의 기억이 '앎'이 됐어요." }]); setHints(0); }
        window.dispatchEvent(new Event("recaller:knowledge-changed-sidebar"));
        // 맞았으면 이 풀이를 문제 한 장으로(11/11): 서버가 정리하는 동안 미니 탭, 끝나면 한 줄.
        if (r.verdict === "AC") setJustSolved(lang);
        // 다른 언어로 또 맞힘: 정리(문제 한 장 · 리뷰 · 상황 재현)는 처음 맞혔을 때 한 번만 — AI를 다시 쓰지 않는다.
        if (r.verdict === "AC" && solvedBefore) { touched.current = false; }
        else if (r.verdict === "AC") {
          touched.current = false;
          memo({ state: "saving", text: "이 문제를 기억에 정리하는 중이에요" });
          // 문제 한 장이 써지면 리뷰(총정리)가 뒤에서 만들어진다(11/12): 그 진행을 카드로 보여 주고, 다 되면 "리뷰 보기".
          void call<{ sheet: SheetLite | null }>(`/api/code/problem/${id}/sheet`).then((x) => { memo({ state: "done", text: sheetLine(x.sheet) }); if (x.sheet) setReviewPid(id); }).catch(() => memo({ state: "hide" }));
        }
      }
    } catch (e) { setError(errorText(e)); } finally { setRunning(""); }
  };
  const runCustom = async () => {
    setRunning("custom");
    try { const r = await call<{ ok: boolean; stdout?: string; stderr?: string; error?: string; timedOut?: boolean; ms?: number }>("/api/code/run", { lang, code: now(), input: custom.input });
      setCustom((c) => ({ ...c, out: r.ok ? `${r.stdout ?? ""}${r.stderr ? `\n[에러]\n${r.stderr}` : ""}${r.timedOut ? "\n[5초 안에 끝나지 않아 멈췄어요]" : ""}` : r.error ?? "" })); }
    catch (e) { setError(errorText(e)); } finally { setRunning(""); }
  };
  const failed = result?.shown.find((s) => s.verdict !== "AC") ?? result?.shown[0];
  // What the tutor sees of the last run. A max-size test is megabytes; the server takes 4,000 characters a field.
  const clip = (text?: string) => text && text.length > 3900 ? `${text.slice(0, 3900)}\n… (${(text.length - 3900).toLocaleString()}자 더)` : text;
  const last = result ? (result.compile ? { verdict: result.verdict, compile: clip(result.compile) } : failed ? { verdict: failed.verdict, input: clip(failed.input), expected: clip(failed.expected), got: clip(failed.got), stderr: clip(failed.stderr) } : { verdict: result.verdict }) : undefined;
  const assist = async (tag: string, me: string, run: () => Promise<{ text?: string; found?: boolean; case?: Result; tried?: number; compile?: string }>) => {
    if (asking) return;
    setAsking(true); setMsgs((m) => [...m, { step: stepNow, who: "me", text: me, tag }]);
    try {
      const r = await run();
      const text = r.text ?? (r.found && r.case ? `반례를 찾았어요 (${r.tried}개 입력 중).\n\n입력:\n\`\`\`\n${r.case.input}\n\`\`\`\n기대 출력:\n\`\`\`\n${r.case.expected}\n\`\`\`\n내 출력:\n\`\`\`\n${r.case.got || "(없음)"}\n\`\`\`${r.case.stderr ? `\n에러: ${r.case.stderr.slice(0, 300)}` : ""}`
        : r.compile ? "컴파일이 안 돼서 반례를 돌려 보지 못했어요." : `작은 입력 ${r.tried ?? 0}개로는 틀리는 경우를 못 찾았어요. 큰 입력에서 시간이나 자료형 범위를 확인해 보세요.`);
      setMsgs((m) => [...m, { step: stepNow, who: "ai", text, tag }]);
    } catch (e) { setMsgs((m) => [...m, { step: stepNow, who: "ai", text: `답을 받지 못했어요: ${errorText(e)}`, tag }]); }
    finally { setAsking(false); }
  };
  const hint = (level: 1 | 2 | 3) => { setHints((h) => h + 1); void assist(`힌트 ${level}`, ["", "방향만 알려 줘", "어느 줄이 문제인지 짚어 줘", "고친 코드를 보여 줘"][level], () => call(`/api/code/problem/${id}/hint`, { lang, code: now(), level, last })); };
  // 도움 칸(11/11 사용자 "강의 탭처럼 넘기는 느낌"): 한 장에 한 칸, 위에 게이지, 오른쪽으로 가면 다음 칸. 이미 연 칸은 다시 봐도 기록이 안 늘어난다.
  const [deck, setDeck] = useState<Deck>({ at: 0, dir: "next", texts: {}, busy: false, err: "" });
  useEffect(() => { setDeck({ at: help?.opened ?? 0, dir: "next", texts: {}, busy: false, err: "" }); }, [id, help === null]); // eslint-disable-line react-hooks/exhaustive-deps -- 문제가 바뀌거나 도움 칸 정보가 처음 올 때만
  // 11/11 사용자 "뼈대 다시 넣기, 새로 고침 버튼 같은 거": 고치다 꼬이면 ↻로 처음 뼈대를 다시 넣는다(그 전 코드는 되돌리기로).
  const refillSkeleton = () => { if (!deck.skel) return; setBefore(now()); onCode(deck.skel); };
  const openHelp = async (rung: number) => {
    if (!help || deck.busy || rung < 1 || rung > Math.min(4, help.opened + 1)) return;
    touched.current = true;
    const fresh = rung > help.opened;
    setDeck((d) => ({ ...d, at: rung, dir: rung < d.at ? "prev" : "next", err: "" }));
    if (deck.texts[rung] && !fresh) return;
    setDeck((d) => ({ ...d, busy: true }));
    try {
      const r = await call<{ text: string; skeleton?: string; opened: number }>(`/api/code/problem/${id}/help`, { rung, lang });
      setHelp((h) => (h ? { ...h, opened: r.opened } : h));
      // 뼈대 코드는 처음 열 때만 편집기에 넣는다(다시 보기로는 덮어쓰지 않음). 그 전 코드는 되돌릴 수 있게.
      if (r.skeleton && fresh) { setBefore(now()); onCode(r.skeleton); }
      setDeck((d) => ({ ...d, busy: false, ...(r.skeleton ? { skel: r.skeleton } : {}), texts: { ...d.texts, [rung]: r.skeleton ? SKEL_SAY : r.text } }));
    } catch (e) { setDeck((d) => ({ ...d, busy: false, err: errorText(e) })); }
  };
  // 스트리밍(11/11 사용자 "질문하는 거, 답 오는 거 스트리밍으로, 부드럽지 않으면 부드럽게"): 글이 오는 대로 마지막 AI 말풍선에 붙이고, 화면은 SmoothText가 고르게 풀어 보여 준다.
  const streamAsk = async (q: string, payload: Record<string, unknown>) => {
    if (asking) return;
    touched.current = true;
    setAsking(true);
    setMsgs((m) => [...m, { step: stepNow, who: "me", text: q }, { step: stepNow, who: "ai", text: "", live: true }]);
    const patch = (f: (last: Msg) => Msg) => setMsgs((m) => { const i = m.length - 1; return i >= 0 && m[i].who === "ai" ? [...m.slice(0, i), f(m[i])] : m; });
    try {
      const res = await fetch("/api/code/explain?stream=1", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      if (!res.ok || !res.body) throw new Error(((await res.json().catch(() => null)) as { message?: string } | null)?.message || `답을 받지 못했어요 (${res.status})`);
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
          if (!line.trim()) continue;
          const o = JSON.parse(line) as { delta?: string; done?: boolean; text?: string; error?: string };
          if (o.delta) patch((l) => ({ ...l, text: l.text + o.delta }));
          if (o.done) patch((l) => ({ ...l, text: o.text ?? l.text, live: false }));
          if (o.error) patch((l) => ({ ...l, text: `${l.text ? `${l.text}\n\n` : ""}답을 다 받지 못했어요: ${o.error}`, live: false }));
        }
      }
      patch((l) => ({ ...l, live: false }));
    } catch (e) { patch((l) => ({ ...l, text: `답을 받지 못했어요: ${errorText(e)}`, live: false })); }
    finally { setAsking(false); }
  };
  const coach = (q: string) => void assist("훈련", q, () => call(`/api/code/problem/${id}/train/ask`, { step: trainStep, question: q }));
  const ask = () => {
    if (!question.trim()) return;
    if (coaching) { const q = question; setQuestion(""); coach(q); return; }
    const sel = editor.current?.selection() ?? "";
    const q = question; setQuestion("");
    setHints((h) => h + 1); // AI에게 물어본 것도 도움 받은 풀이로 남긴다(11/11: 힌트 버튼을 빼고 채팅 하나로)
    // 이 문제에서 나눈 대화를 같이 보낸다(앞에서부터 그대로 → 서버에서 프롬프트 캐시를 탄다). 오래된 것부터 잘리지 않게 최근 8개.
    const history: Array<{ q: string; a: string }> = [];
    for (let i = 0; i + 1 < msgs.length; i++) if (msgs[i].who === "me" && msgs[i + 1].who === "ai" && !msgs[i].tag && !msgs[i + 1].live && !msgs[i + 1].tag) history.push({ q: msgs[i].text.slice(0, 2000), a: msgs[i + 1].text.slice(0, 4000) });
    void streamAsk(q, { problemId: id, lang, code: now(), selection: sel.trim() ? sel : now().slice(0, 6000), question: q, history: history.slice(-200), ...(last ? { last } : {}),
      mode: tutorMode, ...(tutorCustom.trim() ? { custom: tutorCustom.trim().slice(0, 600) } : {}) });
  };
  const openSubmission = async (sid: string) => {
    try { const { submission } = await call<{ submission: { code: string; lang: Lang } }>(`/api/code/problem/${id}/submission/${sid}`); setLang(submission.lang); setCode(submission.code); } catch (e) { setError(errorText(e)); }
  };

  if (!problem) return <div className="panel small muted">{error || "문제를 여는 중…"} <button className="btn ghost small" onClick={onBack}>목록</button></div>;
  const info = langs.find((l) => l.lang === lang);
  const shownMsgs = training ? msgs.filter((m) => m.step === trainStep) : msgs;
  return (
    <div className="cs-solve" ref={solveRef}>
      {reviewPid === id ? <ReviewAfterSolve pid={id} number={/(\d{3,6})/.exec(problem.title)?.[1]} onClose={() => setReviewPid("")}
        onOpen={(key) => { setReviewPid(""); handoff.libraryKey = key; go("knowledge"); setTimeout(() => window.dispatchEvent(new CustomEvent("recaller:library-open", { detail: { key } })), 80); }} /> : null}
      <section className="cs-statement panel">
        {/* 11/13 [경계] A: 안쪽 "← 문제 목록"은 PS 튜터 첫 화면(옛 추천 · 옛 문제)으로 가서 헷갈렸다 — 위의 "← 알고리즘 목록" 하나만 둔다 */}
        {lab.train ? <ModeSwitch mode={training ? "train" : "base"} onMode={(m) => void train.setMode(m)} /> : null}
        <div className="row"><span className="chip">{problem.kind === "blank" ? "빈칸" : "코드"}</span><span className="small muted">{problem.folder}</span></div>
        <h2>{problem.title}</h2>
        <LevelBox source={problem.source} level={grade.level} busy={grade.busy} error={grade.error} />
        {problem.preparing ? (problem.preparing.error
          ? <div className="ws-err small">숨은 테스트를 만들지 못했어요: {problem.preparing.error} <button className="btn small" onClick={() => void retryPrepare()}>다시 시도</button></div>
          : <p className="small muted">숨은 테스트를 만드는 중이에요(보통 15~20초). 그동안 문제를 읽고 코드를 짜고, 예제 실행을 해 볼 수 있어요. 제출은 준비가 끝나면 열려요.</p>) : null}
        <Rich text={problem.statement} />
        <p className="eyebrow">입력</p><Rich text={problem.inputText} className="small" />
        <p className="eyebrow">출력</p><Rich text={problem.outputText} className="small" />
        {problem.examples.map((ex, i) => (
          <div key={i} className="cs-example"><p className="eyebrow">예제 {i + 1}</p><div className="cs-io"><pre aria-label="예제 입력">{ex.input}</pre><pre aria-label="예제 출력">{ex.output}</pre></div></div>
        ))}
        {problem.constraints ? <p className="small muted">제약: {problem.constraints.split("\n").join(" · ")}</p> : null}
        {problem.preparing ? null : <p className="small muted">숨은 테스트 {problem.hiddenTests}개{problem.check?.maxTests ? ` (최대 크기 ${problem.check.maxTests}개)` : ""} · 시간 제한 {problem.timeLimitMs / 1000}초 · 메모리 제한 {problem.memoryLimitMb ?? 256}MB
          {problem.compare?.mode === "checker" ? " · 답이 여러 개인 문제: 예제와 다른 답이어도 맞으면 맞아요" : problem.compare?.mode === "approx" ? ` · 소수점 오차 ${problem.compare.eps ?? 0.000001}까지 맞아요` : ""}
          {problem.check ? ` · 모범 풀이 확인: ${problem.check.by === "source" ? `원문 예제 ${problem.check.cases}개 일치` : `단순 풀이와 작은 입력 ${problem.check.cases}개 일치`}${problem.check.by === "source" && problem.check.compared ? `, 단순 풀이와 작은 입력 ${problem.check.compared}개 일치` : ""}${problem.check.human === "match" ? " · 사람이 쓴 정답 코드와 일치" : ""}` : ""}
          {problem.check?.mutation?.total ? ` · 흔한 실수 풀이 ${problem.check.mutation.total}개 중 ${problem.check.mutation.killed}개를 테스트가 잡음${problem.check.mutation.survived.length ? ` (못 잡음: ${problem.check.mutation.survived.join(", ")})` : ""}` : ""}
          {problem.check?.second && problem.check.second.status !== "skipped" ? ` · ${problem.check.second.status === "agreed" ? `다른 호출의 독립 풀이(${problem.check.second.model})와 테스트 ${problem.check.second.agreed}/${problem.check.second.total}개 일치` : problem.check.second.status === "second-wrong" ? "독립 풀이가 틀려서 큰 입력 대조는 못 함" : "독립 풀이로 대조하지 못함"}` : ""}</p>}
        {subs.length ? <><p className="eyebrow">내 제출</p><ul className="cs-subs">{subs.filter((s) => s.mode === "submit").slice(0, 8).map((s) => <li key={s.id}><button className="linkish small" onClick={() => void openSubmission(s.id)}>
          <span className={`chip ${VERDICT[s.verdict]?.[1] ?? ""}`}>{VERDICT[s.verdict]?.[0] ?? s.verdict}</span> {s.lang} · {new Date(s.at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}{s.hints ? ` · 힌트 ${s.hints}` : ""}</button></li>)}</ul></> : null}
      </section>

      <section className="cs-work">
        <div className="cs-bar">
          <select className="ws-select" value={lang} onChange={(e) => switchLang(e.target.value as Lang)} aria-label="언어">
            {langs.map((l) => <option key={l.lang} value={l.lang} disabled={!l.ready}>{l.label}{l.ready ? "" : " (설치 안 됨)"}</option>)}
          </select>
          <button className="btn ghost small" onClick={() => { if (problem) onCode(problem.starters[lang]); }} title="처음 코드로 되돌려요">처음 코드</button>
          <span className="cs-gap" />
          <button className="btn small" onClick={() => setCustom((c) => ({ ...c, open: !c.open }))}>직접 입력</button>
          <button className="btn small" disabled={Boolean(running) || !info?.ready} onClick={() => void judge("example")}>{running === "example" ? "도는 중…" : "예제 실행"}</button>
          <button className="btn primary small" disabled={Boolean(running) || !info?.ready || Boolean(problem.preparing)} title={problem.preparing ? "숨은 테스트를 만드는 중이에요" : undefined} onClick={() => void judge("submit")}>{running === "submit" ? "채점 중…" : problem.preparing && !problem.preparing.error ? "테스트 준비 중…" : "제출"}</button>
        </div>
        <LangStrip langs={langs} lang={lang} subs={subs} onPick={switchLang} />
        {justSolved === lang && MAIN_LANGS.some((l) => l !== lang && !subs.some((x) => x.lang === l && x.mode === "submit" && x.verdict === "AC")) ? (
          <div className="cs-also small">맞았어요! 정리는 뒤에서 해요. 같은 문제를 다른 언어로도 풀어 볼까요?
            {MAIN_LANGS.filter((l) => l !== lang && !subs.some((x) => x.lang === l && x.mode === "submit" && x.verdict === "AC")).map((l) => {
              const ok = langs.find((x) => x.lang === l)?.ready;
              return <button key={l} className="btn small" disabled={!ok} title={ok ? undefined : "이 PC에 실행기가 없어요"} onClick={() => { setJustSolved(null); switchLang(l); }}>{LANG_SHORT[l]}로 풀기</button>;
            })}
            <button className="linkish small" onClick={() => setJustSolved(null)}>괜찮아요</button>
          </div>) : null}
        {info && !info.ready ? <p className="ws-err">{info.label} 실행기가 없어요. {info.help}</p> : null}
        {lab.watch ? <WatchStrip watch={watch} onHint={() => hint(1)} /> : null}
        <CodeEditor value={code} lang={lang} onChange={onCode} handle={(h) => { editor.current = h; }} />
        {custom.open ? (
          <div className="cs-custom"><div><p className="eyebrow">입력</p><textarea className="ws-input mono" rows={4} value={custom.input} onChange={(e) => setCustom((c) => ({ ...c, input: e.target.value }))} /></div>
            <div><p className="eyebrow">출력 <button className="btn small" disabled={Boolean(running)} onClick={() => void runCustom()}>{running === "custom" ? "도는 중…" : "실행"}</button></p><pre className="cs-out">{custom.out}</pre></div></div>
        ) : null}
        {error ? <p className="ws-err">{error}</p> : null}
        {result ? (
          <div className={`cs-result ${VERDICT[result.verdict]?.[1] ?? ""}`}>
            <div className="row"><b>{VERDICT[result.verdict]?.[0] ?? result.verdict}</b><span className="small muted num">{result.mode === "example" ? "예제" : "제출"} · {result.passed}/{result.total} 통과 · {(result.ms / 1000).toFixed(1)}초</span>
              {result.compile || failed?.stderr ? <button className="btn ghost small" disabled={asking} onClick={() => void assist("에러", "이 에러가 무슨 뜻이야?", () => call("/api/code/error", { problemId: id, lang, code: now(), error: result.compile || failed?.stderr || "" }))}>에러 설명</button> : null}</div>
            {result.compile ? <pre className="cs-out">{result.compile}</pre> : null}
            {result.shown.map((r) => (
              <details key={r.index} open={r.verdict !== "AC"} className="cs-case">
                <summary><span className={`chip ${VERDICT[r.verdict]?.[1] ?? ""}`}>{VERDICT[r.verdict]?.[0]}</span> {result.mode === "example" ? `예제 ${r.index + 1}` : "처음 틀린 테스트"} · {r.cpuMs !== undefined ? `CPU ${r.cpuMs}ms · 메모리 ${(r.peakKb! / 1024).toFixed(1)}MB` : `${r.ms}ms`}</summary>
                {r.near ? <p className="muted small">{r.near === "time" ? "시간 제한을 조금 넘었지만 이 PC와 채점 서버의 차이로 보고 봐줬어요. 실제 저지에서는 시간 초과일 수 있어요." : "메모리 제한을 조금 넘었지만 봐줬어요. 실제 저지에서는 메모리 초과일 수 있어요."}</p> : null}
                <div className="cs-io three"><div><p className="eyebrow">입력</p><pre>{r.input}</pre></div><div><p className="eyebrow">기대 출력</p><pre>{r.expected}</pre></div><div><p className="eyebrow">내 출력</p><pre>{r.got}</pre></div></div>
                {r.diff ? <p className="muted small">{r.diff}</p> : null}
                {r.stderr ? <pre className="cs-out bad">{r.stderr}</pre> : null}
              </details>
            ))}
          </div>
        ) : null}
      </section>

      {/* 오른쪽 열: AI 채팅 아래에 필요한 능력 사다리와 다루는 개념(11/9 사용자) */}
      <div className="cs-side">
      <aside className={`cs-ai panel${training ? " training" : ""}`} aria-label="코드 옆 AI">
        {training ? <div className="cs-ai-train"><b>훈련</b><TrainPanel id={id} train={train} onStep={setTrainStep} timeLimitMs={problem.timeLimitMs} lang={lang} code={now} solved={subs.some((s) => s.mode === "submit" && s.verdict === "AC")} /></div> : null}
        {coaching || !help ? <b>AI</b> : null}{coaching ? <span className="small muted"> · 훈련 코치 ({STEP_LABEL[trainStep]} 단계)</span> : null}
        {coaching ? <>
        <p className="small muted">코드를 쓰기 전이라 AI는 답이나 코드를 주지 않고, 지금 단계를 스스로 생각하도록 도와요. 구현 단계부터는 힌트·반례 버튼이 다시 나와요.</p>
        </> : <>
        {!help && helpWait ? <div className="hd hd-wait"><div className="hd-top"><b>AI 튜터</b><span className="lc2-caret" /></div><p className="small muted">이 문제의 힌트 재료를 만드는 중이에요(처음 한 번, 20초쯤). 그동안 문제를 읽고 먼저 짜 봐요.</p></div> : null}
        {help ? <HelpDeck key={id} help={help} deck={deck} onOpen={(r) => void openHelp(r)} onRefill={refillSkeleton} before={before} onUndo={() => { if (before !== null) { onCode(before); setBefore(null); } }} needs={<PlaceCard place={help.place} basics={(grade.needs?.steps ?? []).filter((x) => x.step <= 2).flatMap((x) => x.needs.map((n) => n.name))} knowledge={problem.knowledge} />} /> : null}
        </>}
        <div className="cs-chat">
          {!shownMsgs.length ? coaching ? <p className="small muted">막히면 아래 예시 질문을 누르거나, 지금 단계에 대해 직접 물어보세요. 쓴 답을 보고 대답해요.</p> : <p className="small muted">AI에게 무엇이든 물어보세요. 코드를 드래그하고 물으면 그 부분을 봐요. 물어본 풀이는 「도움 받고 맞힘」으로 남아요.</p> : null}
          {shownMsgs.map((m, i) => <div key={i} className={`cs-msg ${m.who}`}>{m.tag ? <span className="chip">{m.tag}</span> : null}{m.who === "ai" && (m.live || i === shownMsgs.length - 1) ? <SmoothText text={m.text} live={Boolean(m.live)} onGrow={() => chatEnd.current?.scrollIntoView({ block: "end" })} /> : <Rich text={m.text} className="small" />}</div>)}
          {asking && shownMsgs.at(-1)?.live !== true ? <div className="cs-msg ai"><span className="small muted">생각하는 중…</span></div> : null}
          <div ref={chatEnd} />
        </div>
        {coaching ? <div className="cs-hints">
          {COACH_ASKS.map((q) => <button key={q} className="btn ghost small" disabled={asking} onClick={() => coach(q)}>{q}</button>)}
        </div> : null}
        {coaching ? null : <TutorSetting mode={tutorMode} custom={tutorCustom} onMode={setTutorMode} onCustom={setTutorCustom} />}
        <form className="cs-ask" onSubmit={(e) => { e.preventDefault(); ask(); }}>
          <textarea className="ws-input" rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={coaching ? "지금 단계에 대해 질문" : "질문 (드래그한 코드가 있으면 그 부분에 대해)"}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(); } }} />
          <button className="btn primary small" disabled={asking || !question.trim()}>묻기</button>
        </form>
      </aside>
      {/* [경계] A 3번 판(11/15): 맞힌 뒤 총정리와 함께 상황 재현. 11/30: 문제 · 코드 칸을 밀어내지 않게 맨 아래 한 줄 전체로(맞힌 뒤에도 그 자리에서 다른 언어로 이어 풀게). */}
      {reviewPid === id ? <div className="cs-scene"><GapList problemId={id} auto /></div> : null}
      {/* 도움 칸이 있는 문제는 필요한 능력이 AI 튜터 3번 장으로 들어간다(11/11 사용자). */}
      {!help && (grade.needs || problem.knowledge.length) ? <section className="cs-needs panel" aria-label="이 문제에 필요한 능력">
        {grade.needs ? <NeedsPanel needs={grade.needs} /> : null}
        {problem.knowledge.length ? <div className="row small"><span className="muted">다루는 개념</span>{problem.knowledge.map((k) => <span key={k} className="chip">{k}</span>)}</div> : null}
      </section> : null}
      </div>
    </div>
  );
}

/** 스트리밍 글을 고르게 풀어 보여 준다(11/11): 받은 글보다 늦게, 남은 양에 맞춰 한 번에 몇 글자씩. 다 오면 남은 것을 빨리 따라잡는다. */
function SmoothText({ text, live, onGrow }: { text: string; live: boolean; onGrow?: () => void }) {
  const [shown, setShown] = useState(live ? 0 : text.length);
  const grow = useRef(onGrow);
  useEffect(() => { grow.current = onGrow; });
  useEffect(() => {
    if (shown >= text.length) return;
    // 창이 가려져 있으면 그리기 차례(requestAnimationFrame)가 오지 않아 말풍선이 빈 채로 남았다(11/11 시험): 그때는 한 번에 다 보인다.
    if (typeof document !== "undefined" && document.visibilityState === "hidden") { const t = setTimeout(() => setShown(text.length), 0); return () => clearTimeout(t); }
    const id = requestAnimationFrame(() => {
      const left = text.length - shown;
      setShown((n) => Math.min(text.length, n + Math.max(1, Math.ceil(left / (live ? 18 : 6)))));
      grow.current?.();
    });
    return () => cancelAnimationFrame(id);
  }, [shown, text, live]);
  const behind = shown < text.length;
  if (!text && live) return <span className="small muted">생각하는 중…</span>;
  return <div className="cs-smooth"><Rich text={text.slice(0, shown)} className="small" />{live || behind ? <span className="lc2-caret" /> : null}</div>;
}

// AI 튜터(11/11 사용자): 다섯 장을 강의 탭처럼 넘긴다. 1 눈여겨볼 곳 · 2 방법 이름 · 3 필요한 능력 · 4 계획 · 5 뼈대 코드.
// 필요한 능력은 방법 이름 뒤에 둔다(앞에 두면 방법이 먼저 보인다). 이 장은 화면 안의 것이라 기록하지 않는다. 나머지 장은 서버의 도움 칸 1~4.
type HelpInfo = { opened: number; labels: string[]; place: Array<{ code: string; trackName: string; stepName: string; name: string; optional: boolean; mergedInto?: string; prereqs: Array<{ id: string; name: string; solid: boolean }> }> };
/** AI 튜터 3번 장(11/11 "커리큘럼 하나로"): 능력 사다리 대신 커리큘럼 말로. 이 문제가 있는 곳 · 먼저 알 것 · 기본 문법 · 다루는 개념. */
function PlaceCard({ place, basics, knowledge }: { place: HelpInfo["place"]; basics: string[]; knowledge: string[] }) {
  const pre = [...new Map(place.flatMap((p) => p.prereqs).map((r) => [r.id, r])).values()];
  return (
    <dl className="hd-place">
      <dt>이 문제가 있는 곳</dt>
      <dd>{place.length ? place.map((p) => <span key={p.name} className="hd-path"><span className="chip">{p.code}</span> {p.trackName} › {p.stepName} › <b>{p.mergedInto ?? p.name}</b>{p.optional ? <span className="muted"> (선택)</span> : null}</span>) : <span className="muted">커리큘럼에서 아직 자리를 못 찾았어요</span>}</dd>
      {pre.length ? <><dt>먼저 알 것</dt><dd>{pre.map((r) => <span key={r.id} className={`chip${r.solid ? " good" : ""}`}>{r.solid ? "✓ " : ""}{r.name}</span>)}</dd></> : null}
      {basics.length ? <><dt>기본 문법</dt><dd className="small">{basics.join(" · ")}</dd></> : null}
      {knowledge.length ? <><dt>다루는 개념</dt><dd>{knowledge.map((k) => <span key={k} className="chip">{k}</span>)}</dd></> : null}
    </dl>
  );
}
const CARDS: Array<{ label: string; note: string; rung: 0 | 1 | 2 | 3 | 4 }> = [
  { label: "", note: "", rung: 0 },
  { label: "눈여겨볼 곳", note: "문제에서 무엇을 보면 되는지만", rung: 1 },
  { label: "방법 이름", note: "어떤 방법을 쓰는지까지", rung: 2 },
  { label: "필요한 능력", note: "커리큘럼에서 이 문제가 있는 곳과 먼저 알 것", rung: 0 },
  { label: "계획", note: "무엇을 적어 두고 어떻게 바꾸는지까지", rung: 3 },
  { label: "뼈대 코드", note: "핵심 줄만 비운 코드 (편집기에 바로 들어가요)", rung: 4 },
];
const SKEL_SAY = "편집기에 뼈대 코드가 들어갔어요. 큰 틀은 이미 짜여 있고, 비어 있는 「여기를 채워요」 줄이 이 문제의 핵심이에요. 그 줄만 내 손으로 써서 제출해 봐요.\n\n고치다가 꼬이면 오른쪽 위 ↻를 눌러 처음 뼈대로 다시 시작해요.";
type Deck = { at: number; dir: "next" | "prev"; texts: Record<number, string>; busy: boolean; err: string; skel?: string };
function HelpDeck({ help, deck, onOpen, onRefill, before, onUndo, needs }: { help: HelpInfo; deck: Deck; onOpen: (rung: number) => void; onRefill: () => void; before: string | null; onUndo: () => void; needs: ReactNode }) {
  const s = help.opened;
  const [needsSeen, setNeedsSeen] = useState(s >= 3);
  const opened = s >= 3 ? s + 1 : s === 2 && needsSeen ? 3 : s; // 연 장 수(0~5)
  const [view, setView] = useState(opened);
  const [dir, setDir] = useState<"next" | "prev">("next");
  const max = Math.min(5, opened + 1);
  const go = (u: number) => {
    if (u < 1 || u > max || deck.busy) return;
    setDir(u < view ? "prev" : "next"); setView(u);
    const c = CARDS[u];
    if (c.rung) onOpen(c.rung); else setNeedsSeen(true);
  };
  const card = CARDS[view];
  return (
    <div className="hd">
      <div className="hd-top">
        <b>AI 튜터</b>
        <button className="hd-hint" disabled={opened >= 5 || deck.busy} onClick={() => go(opened + 1)} title={opened >= 5 ? "힌트를 다 열었어요" : `다음 힌트: ${CARDS[opened + 1].label}`}>힌트</button>
        <span className="hd-nav">
          <button disabled={view <= 1 || deck.busy} onClick={() => go(view - 1)} aria-label="이전 장">‹</button>
          <button disabled={view >= max || deck.busy} onClick={() => go(view + 1)} aria-label="다음 장">›</button>
        </span>
      </div>
      <div className="hd-gauge" role="group" aria-label="힌트 단계">{[1, 2, 3, 4, 5].map((u) => (
        <span key={u} role="button" tabIndex={u <= max ? 0 : -1} aria-disabled={u > max} aria-label={`${u}. ${CARDS[u].label}${u <= opened ? " (열었음)" : ""}`} data-tip={`${u}. ${CARDS[u].label}`}
          className={`hd-seg${u <= opened ? " done" : ""}${u === view ? " on" : ""}${u > max ? " locked" : ""}`} onClick={() => go(u)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(u); } }} />))}</div>
      {view === 0 ? (
        <div className="hd-box hd-empty">
          <p className="small">혼자 먼저 해 보고, 막히면 [힌트]를 눌러 한 장씩 열어요.</p>
          <p className="small muted">연 힌트는 기록에 남고, 힌트 받고 푼 문제는 하루 뒤 혼자 다시 풀어요.</p>
        </div>
      ) : (
        <section key={view} className={`hd-box lc3-in-${dir}`}>
          <header className="hd-head"><span className="lc3-step num">{view}</span><div className="hd-headtext"><b>{card.label}</b><span className="small muted">{card.note}</span></div>
            {card.rung === 4 && deck.skel ? <button className="hd-refill" onClick={onRefill} title="뼈대 코드 다시 넣기" aria-label="뼈대 코드 다시 넣기">↻</button> : null}</header>
          {card.rung === 0 ? (needs ?? <p className="small muted">이 문제는 필요한 능력을 아직 정리하지 못했어요.</p>)
            : deck.busy && !deck.texts[card.rung] ? <p className="small muted">{card.rung === 4 ? "뼈대 코드를 만드는 중… (처음이면 10~30초)" : "여는 중…"}</p>
            : deck.err && deck.at === card.rung ? <p className="small bad">{deck.err}</p>
            : <Rich text={deck.texts[card.rung] ?? ""} className="hd-say" />}
          {card.rung === 4 && before !== null ? <button className="linkish small" onClick={onUndo}>내 코드로 되돌리기</button> : null}
        </section>
      )}
    </div>
  );
}

/** 언어마다 맞혔는지(11/30): Python · C++ · Java는 늘 보이고, 다른 언어는 제출한 적이 있으면. 누르면 그 언어로 바꾼다. */
function LangStrip({ langs, lang, subs, onPick }: { langs: LangInfo[]; lang: Lang; subs: SubLite[]; onPick: (l: Lang) => void }) {
  const solved = (l: Lang) => subs.some((x) => x.lang === l && x.mode === "submit" && x.verdict === "AC");
  const tried = (l: Lang) => subs.some((x) => x.lang === l && x.mode === "submit");
  const shown = langs.filter((l) => MAIN_LANGS.includes(l.lang) || tried(l.lang));
  return <div className="cs-langs" role="group" aria-label="언어별로 푼 것">
    {shown.map((l) => <button key={l.lang} className={`chip-btn${solved(l.lang) ? " solved" : ""}`} aria-pressed={l.lang === lang} disabled={!l.ready}
      title={l.ready ? (solved(l.lang) ? `${l.label}로 맞혔어요` : tried(l.lang) ? `${l.label}로 아직 못 맞혔어요` : `${l.label}로 아직 안 풀었어요`) : l.help}
      onClick={() => { if (l.lang !== lang) onPick(l.lang); }}>{solved(l.lang) ? "✓ " : ""}{LANG_SHORT[l.lang]}{l.ready ? "" : " (설치 안 됨)"}</button>)}
  </div>;
}
/** 튜터 방식(11/30): 고르기 셋 + 직접 적기. 이 PC(브라우저)에 저장되고, 다음 질문부터 적용된다. */
function TutorSetting({ mode, custom, onMode, onCustom }: { mode: TutorMode; custom: string; onMode: (m: TutorMode) => void; onCustom: (t: string) => void }) {
  return <details className="cs-tutor-set">
    <summary className="small">튜터 방식: <b>{TUTOR_MODE_LABEL[mode][0]}</b>{custom.trim() ? " + 내 설정" : ""}</summary>
    <div className="cs-tutor-modes" role="radiogroup" aria-label="튜터 방식">
      {(Object.keys(TUTOR_MODE_LABEL) as TutorMode[]).map((m) => <label key={m} className="small">
        <input type="radio" name="tutor-mode" checked={mode === m} onChange={() => onMode(m)} /> <b>{TUTOR_MODE_LABEL[m][0]}</b> <span className="muted">{TUTOR_MODE_LABEL[m][1]}</span>
      </label>)}
    </div>
    <textarea className="ws-input small" rows={2} maxLength={600} value={custom} onChange={(e) => onCustom(e.target.value)}
      placeholder="직접 적기 (선택): 예) 답은 C++로, 반말로 짧게, 시간 복잡도는 꼭 같이 말해 줘" />
    <p className="small muted">다음 질문부터 적용돼요.</p>
  </details>;
}
