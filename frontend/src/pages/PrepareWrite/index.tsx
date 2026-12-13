import { ArrowLeft, Cloud, CloudOff } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ApiError, feedbackApi, profileMaterialsApi, scholarshipApi, type ChatTurn, type DdayResult, type ScholarshipDetail } from "@/api/client";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";
import { Layout } from "@/components/common/Layout";
import { PageTitle } from "@/components/common/PageTitle";
import { Loading } from "@/components/common/Loading";
import { useStudent } from "@/hooks/useStudent";
import { formatDeadline } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  EMPTY_ESSAY,
  REVIEW_MIN,
  composeExperiences,
  countChars,
  emptyDoc,
  errorText,
  essayStatus,
  appendToDraft,
  fingerprint,
  loadCoachTurns,
  loadFit,
  saveCoachTurns,
  saveFit,
  COACH_DISTRIBUTE,
  COACH_START,
  DRAFT_MAX,
  feedbackCriteria,
  findTotalLimit,
  localWritingStorage,
  measure,
  parseAllocation,
  shortEssayTitle,
  essayTopic,
  normalizeLimitInput,
  totalLimitLabel,
  totalProgressNote,
  type ProfileFile,
  type WritingDoc,
  type WritingEssay,
  type WritingStorage,
} from "@/pages/Prepare/writing";
import { CoachPanel } from "./CoachPanel";
import { CoachWindow } from "./CoachWindow";
import { DraftPanel, toDraftResult, type DraftResult, type MasterChoice } from "./DraftPanel";
import { FitCard, toFitResult, type FitResult } from "./FitCard";
import { EssayEditor } from "./EssayEditor";
import { EssayTabs, type TabKey } from "./EssayTabs";
import { ExperiencesBox } from "./ExperiencesBox";
import { OverviewTab } from "./OverviewTab";

/** 작성 내용 자동저장. 저장소 어댑터만 바꾸면 서버 저장으로 옮길 수 있다 (지금은 이 브라우저의 localStorage). */
function useWritingStore(studentId: string, scholarshipId: string, storage: WritingStorage = localWritingStorage) {
  const [doc, setDoc] = useState<WritingDoc>(emptyDoc);
  const [loaded, setLoaded] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoaded(false);
    void storage.load(studentId, scholarshipId).then((saved) => {
      if (!alive) return;
      setDoc(saved ?? emptyDoc());
      setSavedAt(saved?.updatedAt ?? null);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [studentId, scholarshipId, storage]);

  // 입력이 멈추고 1초 뒤 저장
  useEffect(() => {
    if (!loaded || !doc.updatedAt || doc.updatedAt === savedAt) return;
    const timer = window.setTimeout(() => {
      void storage.save(studentId, scholarshipId, doc).then(() => setSavedAt(doc.updatedAt));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [doc, loaded, savedAt, storage, studentId, scholarshipId]);

  // 저장 버튼: 1초를 기다리지 않고 지금 바로 저장
  const saveNow = useCallback(() => {
    if (!doc.updatedAt) return;
    void storage.save(studentId, scholarshipId, doc).then(() => setSavedAt(doc.updatedAt));
  }, [doc, storage, studentId, scholarshipId]);

  const updateEssay = useCallback((index: number, patch: Partial<WritingEssay>) => {
    setDoc((d) => ({
      ...d,
      updatedAt: new Date().toISOString(),
      essays: { ...d.essays, [index]: { ...EMPTY_ESSAY, ...d.essays[index], ...patch } },
    }));
  }, []);

  /** 초안 칸의 글을 지금 값을 바탕으로 바꾼다. 답을 기다리는 동안 학생이 쓴 글을 덮어쓰지 않도록 최신 값으로 계산한다. */
  const updateDraftWith = useCallback((index: number, fn: (current: string) => string) => {
    setDoc((d) => ({
      ...d,
      updatedAt: new Date().toISOString(),
      essays: { ...d.essays, [index]: { ...EMPTY_ESSAY, ...d.essays[index], draft: fn(d.essays[index]?.draft ?? "") } },
    }));
  }, []);

  const updateDoc = useCallback((patch: Partial<Omit<WritingDoc, "version" | "updatedAt" | "essays">>) => {
    setDoc((d) => ({ ...d, ...patch, updatedAt: new Date().toISOString() }));
  }, []);

  const clearAll = useCallback(() => {
    void storage.clear(studentId, scholarshipId);
    setDoc(emptyDoc());
    setSavedAt(null);
  }, [storage, studentId, scholarshipId]);

  return { doc, loaded, saving: loaded && !!doc.updatedAt && doc.updatedAt !== savedAt, savedAt, saveNow, updateEssay, updateDraftWith, updateDoc, clearAll };
}

function savedLabel(iso: string | null): string {
  if (!iso) return "아직 저장한 내용이 없어요";
  const d = new Date(iso);
  return `이 브라우저에 자동저장됨 · ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export default function PrepareWritePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { studentId } = useStudent();
  const scholarshipId = searchParams.get("scholarship_id");
  const [scholarship, setScholarship] = useState<ScholarshipDetail | null>(null);
  const [dday, setDday] = useState<DdayResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!scholarshipId) return;
    setError(null);
    setScholarship(null);
    try {
      const [s, d] = await Promise.all([scholarshipApi.get(scholarshipId), scholarshipApi.dday(scholarshipId)]);
      setScholarship(s);
      setDday(d);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "장학금 정보를 불러오지 못했어요.");
    }
  }, [scholarshipId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!studentId) return null;
  if (!scholarshipId) {
    return (
      <Layout>
        <EmptyState title="장학금을 먼저 골라 주세요" description="나의 장학금에서 장학금을 고른 뒤 「지원서 작성하기」를 눌러 주세요." />
      </Layout>
    );
  }

  return (
    <Layout>
      {!scholarship && (
        <Link to={`/prepare?scholarship_id=${encodeURIComponent(scholarshipId)}`} className="mb-5 inline-flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-900">
          <ArrowLeft className="h-4 w-4" />지원 준비로
        </Link>
      )}
      {error ? (
        <EmptyState title="장학금 정보를 불러오지 못했어요" description={error} actionLabel="다시 불러오기" onAction={() => void load()} />
      ) : !scholarship ? (
        <Loading label="지원서 작성 화면을 준비하고 있어요." />
      ) : (
        <Writer key={`${studentId}:${scholarship.id}`} studentId={studentId} scholarship={scholarship} dday={dday} searchParams={searchParams} setSearchParams={setSearchParams} />
      )}
    </Layout>
  );
}

function Writer({
  studentId,
  scholarship,
  dday,
  searchParams,
  setSearchParams,
}: {
  studentId: string;
  scholarship: ScholarshipDetail;
  dday: DdayResult | null;
  searchParams: URLSearchParams;
  setSearchParams: ReturnType<typeof useSearchParams>[1];
}) {
  const app = scholarship.application;
  const essays = app?.essays ?? [];
  const writingForms = (app?.forms ?? []).filter((f) => f.feedback_upload);
  const multi = essays.length > 1;
  const criteria = useMemo(() => feedbackCriteria(scholarship), [scholarship]);
  const totalLimit = findTotalLimit(app?.writing_rules);
  const { doc, loaded, saving, savedAt, saveNow, updateEssay, updateDraftWith, updateDoc } = useWritingStore(studentId, scholarship.id);

  // 탭: ?essay=all | 0,1,2… (문항이 1개 이하면 탭 없이 0)
  const param = searchParams.get("essay");
  const active: TabKey = !multi ? 0 : param === null || param === "all" ? "all" : Math.min(Math.max(Number(param) || 0, 0), essays.length - 1);
  const setActive = (key: TabKey) => {
    const next = new URLSearchParams(searchParams);
    next.set("essay", String(key));
    setSearchParams(next, { replace: true });
  };
  // 탭을 옮기면 새 화면을 맨 위부터 보여 준다 (이전 탭에서 내려 둔 스크롤 위치가 남아 중간으로 보이는 것을 막는다)
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [active]);

  // 소재 찾기 대화는 이 브라우저에 저장해서, 페이지를 나갔다 와도 「새 대화」 전까지 이어서 한다
  const [turns, setTurns] = useState<Record<string, ChatTurn[]>>(() => loadCoachTurns(studentId, scholarship.id) as Record<string, ChatTurn[]>);
  useEffect(() => {
    saveCoachTurns(studentId, scholarship.id, turns);
  }, [turns, studentId, scholarship.id]);
  const [insertNotice, setInsertNotice] = useState<string | null>(null); // 초안에 넣다가 6,000자를 넘겨 잘랐을 때 안내
  const [inserted, setInserted] = useState<Record<string, number[]>>({}); // 「초안에 넣기」 한 메시지 번호 (문항별)

  // 이 공고에서만 더한 경험 (doc에 저장)
  const experiences = doc.experiences ?? "";
  const setExperiences = (value: string, file?: string | null) =>
    updateDoc(file !== undefined ? { experiences: value, experiencesFile: file } : value.trim() ? { experiences: value } : { experiences: value, experiencesFile: null });

  // 프로필에 올려 둔 이력 자료: 기본으로 모두 쓰고, 이 공고에서 뺀 자료·줄만 doc에 저장한다 (프로필 원본은 그대로)
  const [profileFiles, setProfileFiles] = useState<ProfileFile[]>([]);
  useEffect(() => {
    let alive = true;
    profileMaterialsApi
      .files(studentId)
      .then((res) => alive && setProfileFiles(res.files.map((f) => ({ id: f.id, name: f.name, text: f.text }))))
      .catch(() => {}); // 못 불러와도 직접 입력은 그대로 쓸 수 있다
    return () => {
      alive = false;
    };
  }, [studentId]);
  // 프로필에 쓴 마스터 자소서 항목(쓴 것만). 이 공고의 초안 만들기에서 항목 단위로 뺄 수 있다
  const [masterItems, setMasterItems] = useState<MasterChoice[]>([]);
  useEffect(() => {
    let alive = true;
    profileMaterialsApi
      .master(studentId)
      .then((res) => alive && setMasterItems(res.items.filter((i) => i.text).map((i) => ({ id: i.id, title: i.title }))))
      .catch(() => {}); // 못 불러오면 경험 목록만으로 초안을 만든다
    return () => {
      alive = false;
    };
  }, [studentId]);
  const masterOff = doc.masterOff ?? [];
  const toggleMaster = (id: string) => updateDoc({ masterOff: masterOff.includes(id) ? masterOff.filter((x) => x !== id) : [...masterOff, id] });

  const profileOff = doc.profileOff ?? [];
  const profileLinesOff = doc.profileLinesOff ?? {};
  const toggleProfileFile = (id: number) => updateDoc({ profileOff: profileOff.includes(id) ? profileOff.filter((x) => x !== id) : [...profileOff, id] });
  const toggleProfileLine = (id: number, line: string) => {
    const current = profileLinesOff[String(id)] ?? [];
    updateDoc({ profileLinesOff: { ...profileLinesOff, [String(id)]: current.includes(line) ? current.filter((l) => l !== line) : [...current, line] } });
  };
  // 소재 찾기(코치)에 보내는 경험 목록 = 프로필 이력(뺀 것 제외) + 이 공고에서 더한 경험
  const composed = composeExperiences(profileFiles, profileOff, profileLinesOff, experiences);

  // 소재 찾기 시작 버튼은 경험 목록 섹션 안에 두고, 누르면 오른쪽 코치 패널에 시작 신호를 보낸다
  // 문항 탭 안에서 소재 찾기(대화)와 초안 받기 중 무엇을 볼지. 둘 다 화면에 두고 숨기기만 해 대화가 끊기지 않는다
  const [coachOpen, setCoachOpen] = useState(false);
  const [coachStart, setCoachStart] = useState(0);
  const [coachStartMsg, setCoachStartMsg] = useState<{ text: string; force: boolean }>({ text: COACH_START, force: false });
  const [coachReset, setCoachReset] = useState(0);
  const [confirmDraft, setConfirmDraft] = useState(false);
  const experiencesBox = (
    <ExperiencesBox
      onDistribute={multi ? () => {
        setCoachOpen(true);
        setCoachStartMsg({ text: COACH_DISTRIBUTE, force: true }); // 대화가 있어도 바로 문항별 소재 배분을 요청한다
        setCoachStart((n) => n + 1);
      } : undefined}
      saving={saving}
      onSave={saveNow}
      value={experiences}
      fileName={doc.experiencesFile ?? null}
      onChange={setExperiences}
      profileFiles={profileFiles}
      profileOff={profileOff}
      profileLinesOff={profileLinesOff}
      onToggleProfileFile={toggleProfileFile}
      onToggleProfileLine={toggleProfileLine}
      composedChars={composed.text.length}
      truncated={composed.truncated}
    />
  );
  const [reviewing, setReviewing] = useState<Record<number, boolean>>({});
  const [reviewErrors, setReviewErrors] = useState<Record<number, string | null>>({});

  // 내 자료로 초안 만들기: 결과는 서버에도 이 브라우저에도 저장하지 않는다 (초안에 넣은 문단만 저장됨)
  const [draftResults, setDraftResults] = useState<Record<number, DraftResult | null>>({});
  const [draftLimits, setDraftLimits] = useState<Record<number, string | null>>({});
  const [draftBusy, setDraftBusy] = useState<Record<number, boolean>>({});
  const [draftErrors, setDraftErrors] = useState<Record<number, string | null>>({});
  // 적합성 분석은 공고 전체에 대한 것이라 문항 탭과 상관없이 하나만 둔다 (저장하지 않음)
  // 비교 결과는 이 브라우저에 저장한다. 비교에 쓴 자료(경험 목록·마스터 자소서 선택)가 그대로면 다시 받지 않고 그대로 보여 준다.
  const fitKeyNow = fingerprint([composed.text, [...masterOff].sort(), masterItems.map((m) => `${m.id}:${m.title}`)]);
  const [fitSaved, setFitSaved] = useState<{ key: string; result: FitResult } | null>(() => loadFit<FitResult>(studentId, scholarship.id));
  const fitFresh = !!fitSaved && fitSaved.key === fitKeyNow; // 저장된 결과가 지금 자료와 같은 자료로 만든 것인지
  const fitResult = fitFresh ? fitSaved.result : null;
  const [fitOpen, setFitOpen] = useState(true); // 「결과 닫기」는 접어 둘 뿐 지우지 않는다
  const [fitBusy, setFitBusy] = useState(false);
  const [fitError, setFitError] = useState<string | null>(null);
  const hasDraftResult = Object.values(draftResults).some((r) => r && !r.blocked && r.paragraphs.length > 0);
  useEffect(() => {
    if (!hasDraftResult) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasDraftResult]);

  const essayCount = Math.max(essays.length, 1); // 문항이 없는 공고도 초안 하나는 쓸 수 있다
  const essayOf = (i: number) => doc.essays[i] ?? EMPTY_ESSAY;

  /** 코치·초안 패널의 문단을 지금 문항의 초안 끝에 붙인다. 6,000자를 넘으면 들어가는 만큼만 붙이고 알려 준다. */
  const insertIntoDraft = (text: string) => {
    if (active === "all") return;
    const { value, cut } = appendToDraft(essayOf(active).draft, text);
    updateEssay(active, { draft: value });
    setInsertNotice(cut ? `초안은 ${DRAFT_MAX.toLocaleString()}자까지 쓸 수 있어서 들어가는 만큼만 넣었어요. 나머지는 직접 줄여서 넣어 주세요.` : null);
  };
  const limitTextOf = (i: number) => essays[i]?.limit ?? (normalizeLimitInput(essayOf(i).limitOverride) || null);
  const titleOf = (i: number) => (essays[i] ? shortEssayTitle(essays[i].title, i) : "지원서");

  const onAnswer = (key: TabKey) => (answer: string) => {
    if (key === "all") {
      const allocation = parseAllocation(answer);
      Object.entries(allocation).forEach(([i, lines]) => updateEssay(Number(i), { carryOver: lines }));
    } else if (answer.includes("글의 구성 제안") || answer.includes("소재 메모")) {
      updateEssay(key, { plan: answer }); // 편집기 위 정리 카드와 초안 점검의 구성 점검에 쓴다
    }
  };

  /** 같은 지원서의 다른 문항에 이미 있는 글(편집기 글, 없으면 받아 둔 초안). 서버가 같은 경험을 되풀이하지 않게 AI에 알린다 */
  const otherDrafts = (index: number) =>
    essays.flatMap((e, i) => {
      if (i === index) return [];
      const text = (essayOf(i).draft.trim() || draftResults[i]?.text?.trim() || "").slice(0, 500);
      return text ? [`${e.title ?? `문항 ${i + 1}`}: ${text}`] : [];
    });

  /**
   * 「채팅으로 초안 고치기」 한 턴: 소재 찾기 코치와 대화하고, 학생이 반영에 동의하거나 요청하면(자연어) 서버가 편집기의 글에 이어서 반영·수정한다.
   * 편집기의 지금 글(학생이 직접 고친 것 포함)을 매번 보내 코치가 그 글을 읽고 이어 간다. 학생에게 보일 안내 문구를 돌려준다.
   */
  // 채팅으로 반영·수정하기 직전의 글(문항별). 「이전 글로 되돌리기」용
  const [undoDrafts, setUndoDrafts] = useState<Record<number, string>>({});
  const chatDraft = async (index: number, message: string, history: { role: "user" | "assistant"; content: string }[]): Promise<string> => {
    const essay = essayOf(index);
    const res = await feedbackApi.chat({
      scholarship_id: scholarship.id,
      essay_index: essays.length ? index : null,
      scope: "essay",
      message,
      history: history.slice(-40).map((t) => ({ role: t.role, content: t.content.slice(0, 4000) })),
      experiences: composed.text || null,
      carry_over: essay.plan ?? essay.carryOver ?? null,
      other_materials: allocatedMaterials || null,
      current_draft: essay.draft.trim() ? essay.draft.slice(0, DRAFT_MAX) : null,
      student_id: studentId,
      exclude_items: masterOff,
      limit_override: !essays[index]?.limit && essay.limitOverride.trim() ? normalizeLimitInput(essay.limitOverride) : null,
      other_drafts: otherDrafts(index),
    });
    const notes: string[] = [res.answer.trim()];
    if (res.action && res.draft) {
      if (res.draft.blocked) {
        notes.push(res.draft.reason ?? "이 공고는 AI 활용 규정이 있어서 초안을 고칠 수 없어요.");
      } else {
        const text = (res.draft.text ?? "").trim();
        if (text) {
          setUndoDrafts((prev) => ({ ...prev, [index]: essay.draft }));
          updateEssay(index, { draft: text.slice(0, DRAFT_MAX) });
          const count = res.draft.count?.chars_with_spaces ?? text.length;
          notes.push(`아래 「초안 쓰기」 칸의 글에 반영했어요. (${count.toLocaleString()}자) 마음에 안 들면 직접 고치거나 다시 말씀해 주세요.${res.draft.length_note ? `\n${res.draft.length_note}` : ""}`);
        } else {
          notes.push("고친 글을 받지 못했어요. 요청을 조금 바꿔서 다시 말씀해 주세요.");
        }
      }
    } else if (res.action && res.draft_error) {
      notes.push(res.draft_error);
    }
    return notes.filter(Boolean).join("\n\n");
  };

  // 방금 초안 칸에 넣은 AI 초안(문항별). 「다시 만들기」 때 그 글만 새 글로 바꾸고, 학생이 쓴 다른 글은 그대로 둔다
  const lastGenerated = useRef<Record<number, string>>({});
  const generateDraft = async (index: number) => {
    const essay = essayOf(index);
    setDraftBusy((b) => ({ ...b, [index]: true }));
    setDraftErrors((e) => ({ ...e, [index]: null }));
    try {
      const res = await feedbackApi.draft({
        scholarship_id: scholarship.id,
        essay_index: essays.length ? index : null,
        student_id: studentId,
        exclude_items: masterOff,
        experiences: composed.text || null,
        limit_override: !essays[index]?.limit && essay.limitOverride.trim() ? normalizeLimitInput(essay.limitOverride) : null,
        other_drafts: otherDrafts(index),
        plan: essay.plan ?? essay.carryOver ?? null,
      });
      setDraftResults((r) => ({ ...r, [index]: toDraftResult(res) }));
      const text = (res.text ?? "").trim();
      if (!res.blocked && text) {
        // 만든 초안을 바로 초안 칸에 넣는다: 칸이 비어 있으면 그대로, 쓴 글이 있으면 뒤에 붙이고, 직전에 넣은 AI 초안이 그대로 있으면 새 글로 바꾼다
        const prev = lastGenerated.current[index];
        const before = essayOf(index).draft;
        updateDraftWith(index, (cur) => (prev && cur.includes(prev) ? cur.replace(prev, text).slice(0, DRAFT_MAX) : appendToDraft(cur, text).value));
        lastGenerated.current[index] = text;
        setInsertNotice(before.length + text.length > DRAFT_MAX && !(prev && before.includes(prev)) ? `초안은 ${DRAFT_MAX.toLocaleString()}자까지 쓸 수 있어서 들어가는 만큼만 넣었어요. 나머지는 직접 줄여서 넣어 주세요.` : null);
      }
      setDraftLimits((l) => ({ ...l, [index]: limitTextOf(index) }));
    } catch (e) {
      setDraftErrors((er) => ({ ...er, [index]: errorText(e, "초안을 받지 못했어요. 잠시 후 다시 시도해 주세요.") }));
    } finally {
      setDraftBusy((b) => ({ ...b, [index]: false }));
    }
  };

  const runFit = async () => {
    setFitBusy(true);
    setFitError(null);
    try {
      const res = await feedbackApi.fit({
        scholarship_id: scholarship.id,
        student_id: studentId,
        exclude_items: masterOff,
        experiences: composed.text || null,
      });
      const saved = { key: fitKeyNow, result: toFitResult(res) };
      setFitSaved(saved);
      saveFit(studentId, scholarship.id, saved);
      setFitOpen(true);
    } catch (e) {
      setFitError(errorText(e, "분석 결과를 받지 못했어요. 잠시 후 다시 시도해 주세요."));
    } finally {
      setFitBusy(false);
    }
  };

  const runReview = async (index: number) => {
    const essay = essayOf(index);
    setReviewing((r) => ({ ...r, [index]: true }));
    setReviewErrors((r) => ({ ...r, [index]: null }));
    try {
      const others = Array.from({ length: essays.length }, (_, i) => i)
        .filter((i) => i !== index && essayOf(i).draft.trim())
        .map((i) => ({ essay_index: i, draft: essayOf(i).draft }));
      const res = await feedbackApi.review({
        scholarship_id: scholarship.id,
        essay_index: essays.length ? index : null,
        draft: essay.draft,
        limit_override: !essays[index]?.limit && essay.limitOverride.trim() ? normalizeLimitInput(essay.limitOverride) : null,
        plan: essay.plan ? essay.plan : null,
        other_answers: others,
      });
      updateEssay(index, { review: res, reviewedDraft: essay.draft });
    } catch (e) {
      setReviewErrors((r) => ({ ...r, [index]: errorText(e, "점검 결과를 받지 못했어요. 잠시 후 다시 시도해 주세요.") }));
    } finally {
      setReviewing((r) => ({ ...r, [index]: false }));
    }
  };

  const rows = essays.map((e, i) => ({
    index: i,
    title: titleOf(i),
    topic: essayTopic(e.prompt),
    prompt: e.prompt,
    limitText: limitTextOf(i),
    draft: essayOf(i).draft,
    status: essayStatus(essayOf(i), limitTextOf(i)),
    hasCarryOver: !!essayOf(i).carryOver,
    carryOver: essayOf(i).carryOver ?? null,
    plan: essayOf(i).plan ?? essayOf(i).carryOver ?? null,
  }));

  // 자기소개서 전체 분량: 모든 문항 초안 합계
  const totalNow = totalLimit ? Array.from({ length: essayCount }, (_, i) => measure(essayOf(i).draft, totalLimit.unit)).reduce((a, b) => a + b, 0) : 0;
  const totalNote = totalLimit ? totalProgressNote(totalLimit, totalNow) : null;
  const totalUnit = totalLimit?.unit === "bytes" ? "바이트" : "자";

  const deadline = dday?.school ?? dday?.foundation ?? null;
  const formsNote = writingForms.length ? `공고 본문에는 문항이 없어요. 첨부 양식(${writingForms.map((f) => f.name).join(", ")})의 문항을 보며 써 주세요.` : null;

  if (!loaded) return <Loading label="저장해 둔 초안을 불러오고 있어요." />;

  // 소재 찾기 챗봇은 하나: 어느 탭에서 열어도 같은 대화이고, 모든 문항을 함께 보며 소재를 나눠 준다
  const essayKey = "all";
  // 이미 문항에 나눠 둔 소재(줄마다 "- 문항 N (제목): 소재 → 이유"). 코치가 이어서 대화할 때 겹치지 않게 같이 보낸다
  const allocatedMaterials = essays
    .map((_, i) => essayOf(i).carryOver?.trim() ?? "")
    .filter(Boolean)
    .join("\n")
    .slice(0, 3000);

  const coach = (
    <CoachPanel
      key={`${essayKey}-${coachReset}`}
      scholarshipId={scholarship.id}
      scope="all"
      essayIndex={null}
      turns={turns[essayKey] ?? []}
      onTurns={(t) => {
        setTurns((prev) => ({ ...prev, [essayKey]: t }));
        if (t.length === 0) setInserted((prev) => ({ ...prev, [essayKey]: [] }));
      }}
      experiences={composed.text}
      carryOver={null}
      otherMaterials={allocatedMaterials}
      onAnswer={onAnswer("all")}
      intro={!multi ? experiencesBox : undefined}
      startToken={coachStart}
      startMessage={coachStartMsg.text}
      startForce={coachStartMsg.force}
      inserted={inserted[essayKey] ?? []}
      onInserted={(i) => setInserted((prev) => ({ ...prev, [essayKey]: [...(prev[essayKey] ?? []), i] }))}
    />
  );

  return (
    <>
      <PageTitle
        eyebrow="APPLICATION WRITING"
        title="지원서 작성"
        description={
          <>
            {scholarship.organization} · {scholarship.name}
            {scholarship.rolling ? " · 상시 모집" : deadline ? ` · ${deadline.closed ? "마감" : deadline.label} (${dday?.school ? "교내 마감" : "재단 마감"} ${formatDeadline(deadline.deadline)})` : ""}
          </>
        }
        back={{
          to: `/prepare?scholarship_id=${encodeURIComponent(scholarship.id)}`,
          label: "지원 준비로",
        }}
        action={
          <span className="flex items-center gap-1.5 text-xs text-ink-muted" aria-live="polite">
            {saving ? <CloudOff className="h-3.5 w-3.5" /> : <Cloud className="h-3.5 w-3.5" />}
            {saving ? "저장 중…" : savedLabel(savedAt)}
          </span>
        }
      />

      {multi && <div className="mb-4"><EssayTabs items={rows.map(({ index, title, prompt, status, draft }) => ({ index, title, topic: essayTopic(prompt), status, length: countChars(draft) }))} active={active} onChange={setActive} /></div>}

      {insertNotice && (
        <p role="status" className="text-wrap-ko mb-4 rounded-xl bg-purple-50 px-4 py-2.5 text-[13px] font-bold text-primary">{insertNotice}</p>
      )}

      {totalLimit && (
        <div className="text-wrap-ko mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-purple-50/60 px-4 py-2.5" title={`공고 원문: ${totalLimit.source}`}>
          <span className="whitespace-nowrap rounded-lg border border-brand-line bg-brand-soft px-2 py-0.5 text-xs font-bold text-brand">{totalLimitLabel(totalLimit, essays.length)}</span>
          <span className="text-[13px] tabular-nums text-ink-sub">
            지금 합계 {totalNow.toLocaleString()}{totalUnit}
            {totalNote && (
              <span className={cn("ml-1 font-bold", totalNote.tone === "ineligible" ? "text-ineligible" : totalNote.tone === "check" ? "text-primary" : "text-eligible")}>({totalNote.text})</span>
            )}
          </span>
        </div>
      )}

      <div className="flex flex-col gap-6">
        {active === "all" ? (
          <>
          <OverviewTab
            rows={rows}
            onOpen={(i) => setActive(i)}
            experiencesBox={experiencesBox}
            fitCard={
              <FitCard
                embedded
                aiPolicy={app?.ai_policy ?? null}
                noMaterials={masterItems.every((m) => masterOff.includes(m.id)) && composed.text.length === 0}
                busy={fitBusy}
                error={fitError}
                result={fitResult}
                open={fitOpen}
                upToDate={fitFresh}
                changed={!!fitSaved && !fitFresh}
                onRun={() => void runFit()}
                onToggle={() => setFitOpen((v) => !v)}
              />
            }
          />
          </>
        ) : (
          <EssayEditor
            onChat={app?.ai_policy ? undefined : (message, history) => chatDraft(active, message, history)}
            canUndo={undoDrafts[active] !== undefined}
            onUndo={() => {
              const before = undoDrafts[active];
              if (before === undefined) return;
              updateEssay(active, { draft: before });
              setUndoDrafts((prev) => { const next = { ...prev }; delete next[active]; return next; });
            }}
            saving={saving}
            onSave={saveNow}
            key={active}
            number={active + 1}
            title={essays[active] ? essays[active].title ?? `문항 ${active + 1}` : "지원서"}
            prompt={essays[active]?.prompt ?? null}
            promptSummary={essays[active]?.summary ?? null}
            formsNote={formsNote}
            announcedLimit={essays[active]?.limit ?? null}
            criteria={criteria}
            essay={essayOf(active)}
            onChange={(patch) => updateEssay(active, patch)}
            onReview={() => void runReview(active)}
            reviewing={!!reviewing[active]}
            reviewError={reviewErrors[active] ?? null}
            otherTitles={rows.filter((r) => r.index !== active && r.draft.trim()).map((r) => r.title)}
            essayTitle={titleOf}
            draftPanel={
              <div className="flex flex-col gap-4">
              <DraftPanel
                saving={saving}
                onSave={saveNow}
                essayTitle={titleOf(active)}
                aiPolicy={app?.ai_policy ?? null}
                hasEssay={essays.length > 0}
                masters={masterItems}
                masterOff={masterOff}
                onToggleMaster={toggleMaster}
                composedChars={composed.text.length}
                truncated={composed.truncated}
                profileFilesUsed={profileFiles.filter((f) => !profileOff.includes(f.id)).length}
                profileFileNames={profileFiles.filter((f) => !profileOff.includes(f.id)).map((f) => f.name)}
                extraText={experiences}
                planText={essayOf(active).plan ?? essayOf(active).carryOver ?? null}
                generating={!!draftBusy[active]}
                error={draftErrors[active] ?? null}
                result={draftResults[active] ?? null}
                onGenerate={() => void generateDraft(active)}
                onClose={() => setDraftResults((r) => ({ ...r, [active]: null }))}
                planUsed={!!(essayOf(active).plan ?? essayOf(active).carryOver)}
                onOpenCoach={() => setCoachOpen(true)}
              />
              </div>
            }
          />
        )}
      </div>

      <CoachWindow
        open={coachOpen}
        onClose={() => { setCoachOpen(false); setConfirmDraft(false); }}
        title="지원서 소재 찾기"
        subtitle="경험을 모아 문항마다 나눠 줘요 · 글은 대신 써 주지 않아요"
        canReset={(turns[essayKey] ?? []).length > 0}
        onReset={() => {
          setTurns((prev) => ({ ...prev, [essayKey]: [] }));
          setInserted((prev) => ({ ...prev, [essayKey]: [] }));
          setCoachReset((n) => n + 1);
        }}
        footer={
          active === "all" || !(essayOf(active).plan || essayOf(active).carryOver) ? undefined : confirmDraft ? (
            <div className="flex flex-col gap-2">
              <p className="text-[13px] font-bold text-ink">이 내용을 반영해 「{titleOf(active)}」 초안을 만들까요?</p>
              <ul className="flex flex-col gap-1 text-xs leading-5 text-ink-sub">
                <li>· 소재·구성: 이 대화에서 정리한 내용이 중심이 돼요.</li>
                <li>· 내 자료: 마스터 자소서 {masterItems.filter((m) => !masterOff.includes(m.id)).length}개{composed.text ? ` · 경험 목록 ${composed.text.length.toLocaleString()}자` : ""}</li>
                {otherDrafts(active).length > 0 && <li>· 다른 문항 {otherDrafts(active).length}개의 글과 겹치지 않게 써요.</li>}
              </ul>
              <details className="rounded-lg border border-line bg-purple-50/60 px-3 py-2">
                <summary className="cursor-pointer text-xs font-semibold text-ink-sub">반영될 소재·구성 보기</summary>
                <p className="text-wrap-ko mt-1.5 max-h-40 overflow-y-auto whitespace-pre-wrap text-xs leading-5 text-ink-sub">{essayOf(active).plan ?? essayOf(active).carryOver}</p>
              </details>
              <div className="flex gap-2">
                <Button
                  className="flex-1"
                  onClick={() => {
                    const i = active;
                    setConfirmDraft(false);
                    setCoachOpen(false);
                    void generateDraft(i);
                  }}
                >
                  초안 만들기
                </Button>
                <Button variant="outline" onClick={() => setConfirmDraft(false)}>취소</Button>
              </div>
            </div>
          ) : (
            <Button className="w-full" onClick={() => setConfirmDraft(true)}>이 소재로 초안 받기</Button>
          )
        }
      >
        {coach}
      </CoachWindow>

      {app?.ai_policy && <p className="mt-6 text-[13px] font-semibold text-primary">AI 활용 규정(공고 원문): {app.ai_policy}</p>}
    </>
  );
}
