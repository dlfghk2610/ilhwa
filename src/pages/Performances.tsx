import { useEffect, useMemo, useState } from "react";
import { AppLayout } from "@/components/AppLayout";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { ReportFormatDialog } from "@/components/performance/ReportFormatDialog";
import type { PerformanceReportRow } from "@/lib/performance-report";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { Download, Loader2, X, FileText, Trash2, ChevronDown, ChevronRight } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { findNameMarks, drawCheckMark } from "@/lib/pdf-name-mark";
import * as pdfjsLib from "pdfjs-dist";
// @ts-ignore - vite worker url import
import pdfjsWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
(pdfjsLib as any).GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

type Period = { start?: string; end?: string };
type Participant = {
  name: string;
  birth_date?: string;
  period_start?: string;
  period_end?: string;
  periods?: Period[];
  specialty?: string;
  duties?: string;
  position?: string;
  responsibility?: string;
};

const formatBirth = (v: string) => {
  const d = (v || "").replace(/[^\d]/g, "").slice(0, 8);
  if (d.length <= 4) return d;
  if (d.length <= 6) return `${d.slice(0, 4)}.${d.slice(4)}`;
  return `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6)}`;
};
const isoToDisplay = (v?: string | null) => (v ? v.replace(/-/g, ".") : "");
const displayToIso = (v: string) => {
  const d = (v || "").replace(/\D/g, "").slice(0, 8);
  if (d.length !== 8) return "";
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
};

function DateInput({ value, onChange, className, placeholder = "YYYY.MM.DD" }: { value: string; onChange: (iso: string) => void; className?: string; placeholder?: string }) {
  const [text, setText] = useState<string>(isoToDisplay(value));
  useEffect(() => { setText(isoToDisplay(value)); }, [value]);
  return (
    <Input className={className} value={text} placeholder={placeholder} maxLength={10} inputMode="numeric"
      onChange={(e) => { const f = formatBirth(e.target.value); setText(f); onChange(displayToIso(f)); }} />
  );
}

const parseAmt = (s: string): number => {
  const n = Number((s || "").replace(/[^\d]/g, ""));
  return isNaN(n) ? 0 : n;
};
const formatAmt = (n: number): string => n.toLocaleString("ko-KR");

function AmountInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <Input
      inputMode="numeric"
      placeholder={placeholder}
      value={value}
      onChange={(e) => {
        const raw = e.target.value.replace(/[^\d]/g, "");
        onChange(raw ? Number(raw).toLocaleString("ko-KR") : "");
      }}
    />
  );
}

const getPeriods = (p: Participant): Period[] => {
  if (Array.isArray(p.periods) && p.periods.length > 0) return p.periods;
  if (p.period_start || p.period_end) return [{ start: p.period_start, end: p.period_end }];
  return [];
};

type Row = {
  id: string;
  project_name: string;
  service_overview: string | null;
  client: string | null;
  contract_start_date: string | null;
  contract_end_date: string | null;
  contract_periods: Period[];
  contract_amount: number | null;
  share_rate: number | null;
  share_amount: number | null;
  evaluation_types: string[];
  service_types: string[];
  company_share_rate: string | null;
  notes: string | null;
  participants: Participant[];
  participant_file_path: string | null;
  cert_pdf_path: string | null;
  is_private: boolean;
  phases?: Array<{ label?: string; participants?: Participant[]; start_date?: string | null; end_date?: string | null; cert_pdf_path?: string | null; participant_file_path?: string | null; contract_amount?: number | null; share_amount?: number | null }>;
};

const getPhaseKey = (value?: string | null) => {
  const matches = Array.from(String(value ?? "").matchAll(/(\d+)(?:\s*[-~]\s*(\d+))?\s*(?:차년도|차년차|차분|차|단계)/g));
  const m = matches[matches.length - 1];
  if (!m) return null;
  return m[2] ? `${m[1]}-${m[2]}` : m[1];
};

const shouldUseRowPhases = (r: Row) => {
  const phases = Array.isArray(r.phases) ? r.phases : [];
  if (phases.length === 0) return false;
  const projectKey = getPhaseKey(r.project_name);
  if (!projectKey) return true;
  return phases.some((p) => getPhaseKey(p.label) === projectKey);
};

// 사후 + phases 입력시: 마지막 차수의 참여자 정보만 사용 (제일 마지막 차수만 건수 집계)
function getEffectiveParticipant(r: Row, techName: string): Participant | null {
  const isPost = (r.evaluation_types || []).includes("사후");
  const phases = Array.isArray(r.phases) ? r.phases : [];
  const topLevelParticipant = (r.participants || []).find((p) => p.name === techName) || null;
  if (isPost && shouldUseRowPhases(r)) {
    for (let i = phases.length - 1; i >= 0; i--) {
      const found = ((phases[i].participants || []) as Participant[]).find((p) => p.name === techName);
      if (found) return found;
    }
    // 차수 참여자 정보가 비어 있거나 누락된 경우 상위 참여자 입력값으로 폴백
    return topLevelParticipant;
  }
  return topLevelParticipant;
}

function getEffectiveParticipants(r: Row): Participant[] {
  const isPost = (r.evaluation_types || []).includes("사후");
  const phases = Array.isArray(r.phases) ? r.phases : [];
  if (isPost && shouldUseRowPhases(r)) {
    const seen = new Set<string>();
    const all: Participant[] = [];
    for (const ph of phases) {
      for (const p of ((ph.participants || []) as Participant[])) {
        if (p.name && !seen.has(p.name)) { seen.add(p.name); all.push(p); }
      }
    }
    if (all.length > 0) return all;
  }
  return r.participants || [];
}

const EVAL_OPTIONS = ["평가", "전략", "사후", "소규모"];

const getContractPeriods = (r: { contract_periods?: Period[]; contract_start_date?: string | null; contract_end_date?: string | null }): Period[] => {
  if (Array.isArray(r.contract_periods) && r.contract_periods.length > 0) return r.contract_periods;
  if (r.contract_start_date || r.contract_end_date) return [{ start: r.contract_start_date || undefined, end: r.contract_end_date || undefined }];
  return [];
};

const daysBetween = (a: string, b: string) => {
  const d1 = new Date(a).getTime();
  const d2 = new Date(b).getTime();
  if (isNaN(d1) || isNaN(d2)) return 0;
  return Math.floor((d2 - d1) / 86400000) + 1;
};

const overlapDays = (aStart: string, aEnd: string, bStart: string, bEnd: string) => {
  const s = new Date(Math.max(new Date(aStart).getTime(), new Date(bStart).getTime()));
  const e = new Date(Math.min(new Date(aEnd).getTime(), new Date(bEnd).getTime()));
  if (e < s) return 0;
  return Math.floor((e.getTime() - s.getTime()) / 86400000) + 1;
};

function TechNameInput({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const matches = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return options.slice(0, 50);
    return options.filter((n) => n.toLowerCase().includes(q)).slice(0, 50);
  }, [value, options]);
  return (
    <div className="relative">
      <Input
        value={value}
        placeholder="이름을 입력하세요 (예: 김)"
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onFocus={() => { setFocused(true); setOpen(true); }}
        onBlur={() => { setFocused(false); setTimeout(() => setOpen(false), 150); }}
      />
      {open && focused && matches.length > 0 && (
        <div className="absolute z-50 mt-1 w-full max-h-60 overflow-auto rounded-md border bg-popover text-popover-foreground shadow-md">
          {matches.map((n) => (
            <button
              key={n}
              type="button"
              className="w-full text-left px-3 py-1.5 text-sm hover:bg-accent hover:text-accent-foreground"
              onMouseDown={(e) => { e.preventDefault(); onChange(n); setOpen(false); }}
            >
              {n}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Performances() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [addSeqNumbers, setAddSeqNumbers] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [reportDialogOpen, setReportDialogOpen] = useState(false);
  const [reportInitialFormat, setReportInitialFormat] = useState<"xlsx" | "pdf">("xlsx");
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  const [selectedTech, setSelectedTech] = useState<string>("");
  const [techEvalFilter, setTechEvalFilter] = useState<string[]>([]);
  const [techServiceFilter, setTechServiceFilter] = useState<string[]>([]);
  const [techServiceFilterInput, setTechServiceFilterInput] = useState("");
  const [noticeDate, setNoticeDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [techSelectedRowIds, setTechSelectedRowIds] = useState<Set<string>>(new Set());
  const [techSelectionTouched, setTechSelectionTouched] = useState(false);
  const [includeUnder90, setIncludeUnder90] = useState(false);
  const [excludeUnder120, setExcludeUnder120] = useState(false);
  const [excludeLhPhases, setExcludeLhPhases] = useState(false);
  const [excludePrivate, setExcludePrivate] = useState(false);
  const [minContractAmount, setMinContractAmount] = useState<string>("");
  const [projectSearch, setProjectSearch] = useState<string>("");
  const [statusTab, setStatusTab] = useState<"usable" | "limited" | "all">("usable");
  const [minShareAmount, setMinShareAmount] = useState<string>("");
  const [expandedTechRows, setExpandedTechRows] = useState<Set<string>>(new Set());
  const toggleExpandedTechRow = (id: string) => setExpandedTechRows((prev) => {
    const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next;
  });

  // 전체보기 탭 상태
  const [tab, setTab] = useState<string>("single");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "retired" | "pq">("pq");
  const [techCompanyMap, setTechCompanyMap] = useState<Map<string, { id?: string; company: string; status: "active" | "retired" | "pq" }>>(new Map());
  const [expandedAllRows, setExpandedAllRows] = useState<Set<string>>(new Set());
  const toggleAllRow = (name: string) => setExpandedAllRows((prev) => {
    const next = new Set(prev); if (next.has(name)) next.delete(name); else next.add(name); return next;
  });

  const [myCompany, setMyCompany] = useState<string>("");

  useEffect(() => { fetchRows(); fetchTechMeta(); fetchMyCompany(); }, []);

  async function fetchMyCompany() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    setCurrentUserId(user.id);
    const { data } = await supabase.from("profiles").select("company").eq("id", user.id).maybeSingle();
    setMyCompany((data as any)?.company ?? "");
  }


  async function fetchRows() {
    setLoading(true);
    const { data, error } = await supabase
      .from("performance_records")
      .select("*")
      .order("contract_start_date", { ascending: true });
    if (error) toast.error(error.message);
    else setRows((data as any[]).map(normalize));
    setLoading(false);
  }

  // 재직/퇴사/PQ 상태는 실적관리 페이지 자체에서만 로컬 저장 (경력관리와 분리)
  const STATUS_LS_KEY = "perf_emp_status.v2";
  const STATUS_LS_KEY_OLD = "perf_emp_status";
  const loadLocalStatus = (): Record<string, "active" | "retired" | "pq"> => {
    try {
      const cur = JSON.parse(localStorage.getItem(STATUS_LS_KEY) || "{}");
      const old = JSON.parse(localStorage.getItem(STATUS_LS_KEY_OLD) || "{}");
      // 옛 키에 있던 값도 보존 (현재 키 우선)
      return { ...old, ...cur };
    } catch { return {}; }
  };
  const saveLocalStatus = (m: Record<string, "active" | "retired" | "pq">) => {
    try { localStorage.setItem(STATUS_LS_KEY, JSON.stringify(m)); } catch {}
  };

  async function fetchTechMeta() {
    // 경력관리(technicians/personal_careers)와 연동하지 않음 — 실적 데이터에 등장한 이름만 사용
    const stored = loadLocalStatus();
    const map = new Map<string, { id?: string; company: string; status: "active" | "retired" | "pq" }>();
    Object.entries(stored).forEach(([name, status]) => {
      map.set(name, { company: "", status });
    });
    setTechCompanyMap(map);
  }

  async function updateTechStatus(name: string, status: "active" | "retired" | "pq") {
    const meta = techCompanyMap.get(name) ?? { company: "", status: "active" as const };
    setTechCompanyMap((m) => {
      const next = new Map(m);
      next.set(name, { ...meta, status });
      return next;
    });
    const stored = loadLocalStatus();
    stored[name] = status;
    saveLocalStatus(stored);
    const label = status === "active" ? "재직중" : status === "pq" ? "PQ" : "퇴사자";
    toast.success(`${label}로 변경됨`);
  }


  function normalize(r: any): Row {
    return {
      ...r,
      evaluation_types: Array.isArray(r.evaluation_types) ? r.evaluation_types : [],
      service_types: Array.isArray(r.service_types) ? r.service_types : [],
      participants: Array.isArray(r.participants) ? r.participants : [],
      contract_periods: Array.isArray(r.contract_periods) ? r.contract_periods : [],
      phases: Array.isArray(r.phases) ? r.phases : [],
    };
  }

  async function downloadFromBucket(bucket: "performance-certs" | "participant-lists", path: string, filename?: string) {
    try {
      const { data, error } = await supabase.storage.from(bucket).download(path);
      if (error) throw error;
      const url = URL.createObjectURL(data);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename || path.split("/").pop() || "download";
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    } catch (e: any) { toast.error(e?.message ?? "다운로드 실패"); }
  }

  // 선택된 행 (참여기간 오름차순 - 기술자 선택시, 미선택시 착수일).
  // 차수 행(`${id}__p${idx}`)도 해당 차수 데이터로 변환.
  function getTargets(): Row[] {
    const base: Row[] = [];
    techSelectedRowIds.forEach((sid) => {
      const m = sid.match(/^(.+)__p(\d+)$/);
      if (m) {
        const orig = rows.find((r) => r.id === m[1]);
        if (!orig) return;
        const idx = Number(m[2]);
        const phases = Array.isArray(orig.phases) ? orig.phases : [];
        const ph = phases[idx];
        if (!ph) return;
        base.push({
          ...orig,
          id: sid,
          project_name: `${(orig.project_name || "").replace(/\s*\(\s*\d+\s*차\s*\)\s*$/, "").trim()} (${idx + 1}차)`,
          contract_periods: [{ start: ph.start_date || undefined, end: ph.end_date || undefined }] as Period[],
          contract_start_date: ph.start_date || null,
          contract_end_date: ph.end_date || null,
          completion_date: ph.end_date || (orig as any).completion_date,
          participants: (ph.participants || []) as Participant[],
          // 차수에 별도 PDF가 없으면 사업 전체(row-level) PDF로 fallback
          cert_pdf_path: ph.cert_pdf_path ?? orig.cert_pdf_path ?? null,
          participant_file_path: ph.participant_file_path ?? orig.participant_file_path ?? null,
          phases: [],
          evaluation_types: (orig.evaluation_types || []).filter((t) => t !== "사후"),
        } as Row);
      } else {
        const r = rows.find((row) => row.id === sid);
        if (r) base.push(r);
      }
    });
    const tech = selectedTech.trim();
    const partStartOf = (r: Row): string => {
      if (!tech) return "";
      const p = r.participants?.find((x) => x.name === tech);
      if (!p) return "";
      const periods = getPeriods(p);
      const starts = periods.map((pd) => pd.start || "").filter(Boolean).sort();
      return starts[0] ?? "";
    };
    return base.sort((a, b) => {
      const av = tech ? partStartOf(a) || (a.contract_start_date ?? "") : (a.contract_start_date ?? "");
      const bv = tech ? partStartOf(b) || (b.contract_start_date ?? "") : (b.contract_start_date ?? "");
      if (!av && !bv) return 0;
      if (!av) return 1;
      if (!bv) return -1;
      return av.localeCompare(bv);
    });
  }

  function getReportRows(): PerformanceReportRow[] {
    const tech = selectedTech.trim();
    let sorted = getTargets();
    if (tech) {
      sorted = sorted.sort((a, b) => {
        const aPart = a.participants?.find((p) => p.name === tech);
        const bPart = b.participants?.find((p) => p.name === tech);
        const aPeriods = aPart ? getPeriods(aPart) : [];
        const bPeriods = bPart ? getPeriods(bPart) : [];
        const aStart = aPeriods.find((p) => p.start)?.start ?? "";
        const bStart = bPeriods.find((p) => p.start)?.start ?? "";
        return aStart.localeCompare(bStart);
      });
    }
    return sorted.flatMap((r, i) => {
      const cps = getContractPeriods(r);
      const contractDays = cps.reduce((s, pd) => s + (pd.start && pd.end ? daysBetween(pd.start, pd.end) : 0), 0);
      const part = tech ? r.participants?.find((p) => p.name === tech) : undefined;
      const periods = part ? getPeriods(part) : [];
      const partDays = cps.reduce((s, cp) => s + periods.reduce((ss, pd) => ss + (cp.start && cp.end && pd.start && pd.end ? overlapDays(cp.start, cp.end, pd.start, pd.end) : 0), 0), 0);
      const evalWeight = r.evaluation_types.includes("평가") || techEvalFilter.some((type) => r.evaluation_types.includes(type)) ? 1 : 0.6;
      const serviceWeight = techServiceFilter.some((type) => r.service_types.includes(type)) ? 1 : 0.6;
      const ratio = contractDays > 0 ? Math.min(1, partDays / contractDays) : 0;
      const baseRow: PerformanceReportRow = {
        sequence: i + 1,
        projectName: r.project_name,
        serviceOverview: r.service_overview ?? "",
        client: r.client ?? "",
        contractAmount: r.contract_amount != null ? Number(r.contract_amount) : "",
        shareAmount: r.share_amount != null ? Number(r.share_amount) : "",
        shareRate: r.share_rate ?? "",
        evaluationTypes: r.evaluation_types.join(", "),
        serviceTypes: r.service_types.join(", "),
        contractPeriod: cps[0] ? `${isoToDisplay(cps[0].start)} ~ ${isoToDisplay(cps[0].end)}` : "",
        contractStart: cps[0] ? isoToDisplay(cps[0].start) : "",
        contractEnd: cps[0] ? isoToDisplay(cps[0].end) : "",
        participationStart: periods[0] ? isoToDisplay(periods[0].start) : "",
        participationEnd: periods[0] ? isoToDisplay(periods[0].end) : "",
        contractDays: contractDays || "",
        participationPeriod: periods[0] ? `${isoToDisplay(periods[0].start)} ~ ${isoToDisplay(periods[0].end)}` : "",
        participationDays: part ? partDays : "",
        simpleCount: evalWeight * serviceWeight,
        periodCount: ratio * evalWeight * serviceWeight,
        duties: part?.duties ?? "",
        company: (r as any).is_external_company ? ((r as any).external_company_name ?? "") : myCompany,
        position: part?.position ?? "",
        specialty: part?.specialty ?? "",
        responsibility: part?.responsibility ?? "",
        notes: r.notes ?? "",
      };
      const periodRowCount = Math.max(cps.length, periods.length, 1);
      return Array.from({ length: periodRowCount }, (_, periodIndex) => {
        if (periodIndex === 0) return baseRow;
        const contractPeriod = cps[periodIndex];
        const participationPeriod = periods[periodIndex];
        return {
          contractPeriod: contractPeriod ? `${isoToDisplay(contractPeriod.start)} ~ ${isoToDisplay(contractPeriod.end)}` : "",
          participationPeriod: participationPeriod ? `${isoToDisplay(participationPeriod.start)} ~ ${isoToDisplay(participationPeriod.end)}` : "",
          contractStart: contractPeriod ? isoToDisplay(contractPeriod.start) : "",
          contractEnd: contractPeriod ? isoToDisplay(contractPeriod.end) : "",
          participationStart: participationPeriod ? isoToDisplay(participationPeriod.start) : "",
          participationEnd: participationPeriod ? isoToDisplay(participationPeriod.end) : "",
        };
      });
    });
  }

  function openReportDialog(format: "xlsx" | "pdf") {
    if (getTargets().length === 0) { toast.error("선택된 사업이 없습니다"); return; }
    setReportInitialFormat(format);
    setReportDialogOpen(true);
  }

  async function exportMergedPdf(includeParticipants: boolean) {
    const targets = getTargets();
    if (targets.length === 0) { toast.error("내보낼 데이터가 없습니다"); return; }
    setExportingPdf(true);
    try {
      const merged = await PDFDocument.create();
      const seqFont = addSeqNumbers ? await merged.embedFont(StandardFonts.HelveticaBold) : null;
      let added = 0;
      let pdfSeq = 0;
      for (const r of targets) {
        pdfSeq++;
        const paths: { path: string; bucket: "performance-certs" | "participant-lists" }[] = [];
        const isPost = (r.evaluation_types || []).includes("사후");
        const phases = Array.isArray(r.phases) ? r.phases : [];
        if (isPost && phases.length > 0) {
          for (const ph of phases) {
            if (ph.cert_pdf_path) paths.push({ path: ph.cert_pdf_path, bucket: "performance-certs" });
            if (includeParticipants && ph.participant_file_path) paths.push({ path: ph.participant_file_path, bucket: "participant-lists" });
          }
          if (paths.length === 0) {
            if (r.cert_pdf_path) paths.push({ path: r.cert_pdf_path, bucket: "performance-certs" });
            if (includeParticipants && r.participant_file_path) paths.push({ path: r.participant_file_path, bucket: "participant-lists" });
          }
        } else {
          if (r.cert_pdf_path) paths.push({ path: r.cert_pdf_path, bucket: "performance-certs" });
          if (includeParticipants && r.participant_file_path) paths.push({ path: r.participant_file_path, bucket: "participant-lists" });
        }
        let stamped = false;
        const tech = selectedTech.trim();
        for (const { path, bucket } of paths) {
          const { data: blob, error } = await supabase.storage.from(bucket).download(path);
          if (error || !blob) continue;
          if (!path.toLowerCase().endsWith(".pdf")) continue;
          const bytes = await blob.arrayBuffer();
          const isParticipantList = bucket === "participant-lists";
          const nameMarks = isParticipantList && tech ? await findNameMarks(bytes, tech) : [];
          try {
            const src = await PDFDocument.load(bytes);
            const pages = await merged.copyPages(src, src.getPageIndices());
            pages.forEach((pg, idx) => {
              merged.addPage(pg);
              if (addSeqNumbers && seqFont && !stamped && idx === 0) {
                const { height } = pg.getSize();
                pg.drawText(String(pdfSeq), { x: 30, y: height - 50, size: 40, font: seqFont, color: rgb(0, 0, 0) });
                stamped = true;
              }
              if (isParticipantList && tech) {
                const marks = nameMarks.filter((m) => m.pageIndex === idx);
                for (const m of marks) drawCheckMark(pg, m);
              }
            });
            added++;
          } catch {}
        }
      }
      if (added === 0) { toast.message("등록된 PDF가 없어 병합 파일을 만들지 않았습니다"); return; }
      const out = await merged.save();
      const blob = new Blob([out as BlobPart], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = includeParticipants ? "실적증명서_참여자명단_병합.pdf" : "실적증명서_병합.pdf";
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      toast.success(`PDF 병합 완료 (${added}개)`);
    } catch (e: any) { toast.error("PDF 병합 오류: " + (e?.message ?? "")); }
    finally { setExportingPdf(false); }
  }

  const usedServiceTypeTags = useMemo(() => {
    const m = new Map<string, number>();
    rows.forEach((r) => r.service_types.forEach((t) => { const k = String(t).trim(); if (k) m.set(k, (m.get(k) ?? 0) + 1); }));
    return Array.from(m, ([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count || a.type.localeCompare(b.type, "ko"));
  }, [rows]);
  const toggleTechService = (t: string) => { setTechServiceFilter((p) => p.includes(t) ? p.filter((x) => x !== t) : [...p, t]); setTechSelectionTouched(false); };
  const serviceTagPicker = usedServiceTypeTags.length > 0 ? (
    <div className="space-y-1 mt-2">
      <span className="text-[11px] text-muted-foreground">등록된 사업종류 (클릭하여 선택)</span>
      <div className="flex flex-wrap gap-1 max-h-32 overflow-y-auto p-2 rounded-md border bg-background">
        {usedServiceTypeTags.map(({ type, count }) => {
          const on = techServiceFilter.includes(type);
          return (
            <button key={type} type="button" onClick={() => toggleTechService(type)}
              className={`text-xs px-2 py-0.5 rounded-full border transition-colors ${on ? "bg-primary text-primary-foreground border-primary" : "bg-muted/40 border-border hover:bg-muted"}`}>
              {type}<span className="ml-1 opacity-60">{count}</span>
            </button>
          );
        })}
      </div>
    </div>
  ) : null;

  // 데이터베이스에 등록된 참여자 기준 기술자 목록
  const allTechnicians = useMemo(() => {
    const s = new Set<string>();
    rows.forEach((r) => getEffectiveParticipants(r).forEach((p) => p.name && s.add(p.name)));
    return Array.from(s).sort();
  }, [rows]);

  const computeForTech = useMemo(() => {
    const refDateStr = noticeDate || new Date().toISOString().slice(0, 10);
    const refTime = new Date(refDateStr).getTime();
    return (techName: string) => {
      // 사후+차수 입력 시: 각 차수별로 행을 만들어 노출 (마지막 차수만 점수 집계)
      const expanded: Row[] = rows.flatMap((r) => {
        const isPost = (r.evaluation_types || []).includes("사후");
        const phases = Array.isArray(r.phases) ? r.phases : [];
        if (isPost && shouldUseRowPhases(r)) {
          return phases.map((ph, idx) => {
            const labelMatch = String((ph as any)?.label || "").match(/(\d+(?:-\d+)?)/);
            const phaseNo = labelMatch ? labelMatch[1] : String(idx + 1);
            return ({
            ...r,
            id: `${r.id}__p${idx}`,
            project_name: `${(r.project_name || "").replace(/\s*\(\s*\d+\s*차\s*\)\s*$/, "").trim()} (${phaseNo}차)`,
            contract_periods: [{ start: ph.start_date || undefined, end: ph.end_date || undefined }] as Period[],
            contract_start_date: ph.start_date || null,
            contract_end_date: ph.end_date || null,
            completion_date: ph.end_date || (r as any).completion_date,
            contract_amount: (ph as any).contract_amount ?? r.contract_amount,
            share_amount: (ph as any).share_amount ?? r.share_amount,
            participants: Array.isArray(ph.participants) && ph.participants.length > 0 ? (ph.participants as Participant[]) : (r.participants || []),
            cert_pdf_path: ph.cert_pdf_path || r.cert_pdf_path,
            participant_file_path: ph.participant_file_path || r.participant_file_path,
            phases: [],
          } as Row);
          });
        }
        return [r];
      });

      const base = expanded
        .map((r) => {
          const part = getEffectiveParticipant(r, techName);
          if (!part) return null;
          const evalSet = new Set(r.evaluation_types);
          let evalW = 0.6;
          if (evalSet.has("평가")) evalW = 1.0;
          else if (techEvalFilter.length > 0 && techEvalFilter.some((t) => evalSet.has(t))) evalW = 1.0;

          let svcW = 0.6;
          if (techServiceFilter.length > 0 && techServiceFilter.some((t) => r.service_types.includes(t))) svcW = 1.0;

          const simple = evalW * svcW;
          const cps = getContractPeriods(r);
          const total = cps.reduce((s, cp) => s + (cp.start && cp.end ? daysBetween(cp.start, cp.end) : 0), 0);
          const periods = getPeriods(part);
          const partDays = periods.reduce((s, pd) => s + (pd.start && pd.end ? daysBetween(pd.start, pd.end) : 0), 0);
          const ovSum = cps.reduce((s, cp) =>
            s + periods.reduce((ss, pd) => ss + (cp.start && cp.end && pd.start && pd.end ? overlapDays(cp.start, cp.end, pd.start, pd.end) : 0), 0), 0);
          const validPeriods = periods.filter((p) => p.start && p.end).sort((a, b) => a.start!.localeCompare(b.start!));
          const validCps = cps.filter((c) => c.start && c.end).sort((a, b) => a.start!.localeCompare(b.start!));
          const fullCover =
            validPeriods.length > 0 && validCps.length > 0 &&
            validPeriods[0].start === validCps[0].start &&
            validPeriods[validPeriods.length - 1].end === validCps[validCps.length - 1].end;
          const ratio = fullCover ? 1 : total > 0 ? Math.min(1, ovSum / total) : 0;
          const periodCount = ratio * evalW * svcW;

          const completion = (r as any).completion_date as string | null;
          const lastEnd = completion || (validCps.length > 0 ? validCps[validCps.length - 1].end : null);
          let expired = false;
          if (lastEnd && !isNaN(refTime)) {
            const endTime = new Date(lastEnd).getTime();
            const tenYearsMs = 10 * 365.25 * 86400000;
            expired = refTime - endTime > tenYearsMs;
          }

          const isPostEval = evalSet.has("사후");
          const pm = (r.project_name || "").trim().match(/^(.+?)[\s\(\-_]+(\d+(?:-\d+)?)\s*차\s*\)?\s*$/);
          const phaseLabel = pm ? pm[2] : null;
          const phaseNum = isPostEval && phaseLabel ? Number(phaseLabel.split("-")[0]) : null;
          const baseName = pm ? pm[1].trim() : (r.project_name || "");
          const groupKey = `${baseName}__${r.client || ""}`;
          const under90 = partDays > 0 && partDays < 90;
          const under120 = partDays > 0 && partDays < 120;
          const minC = parseAmt(minContractAmount);
          const minS = parseAmt(minShareAmount);
          const contractAmt = Number(r.contract_amount || 0);
          const shareAmt = Number(r.share_amount || 0);
          const belowAmount = (minC > 0 && contractAmt < minC) || (minS > 0 && shareAmt < minS);

          return { row: r, part, evalW, svcW, simple, ratio, periodCount, expired, partDays, under90, under120, belowAmount, isPostEval, phaseNum, phaseLabel, baseName, groupKey };
        })
        .filter(Boolean) as Array<{ row: Row; part: Participant; evalW: number; svcW: number; simple: number; ratio: number; periodCount: number; expired: boolean; partDays: number; under90: boolean; under120: boolean; belowAmount: boolean; isPostEval: boolean; phaseNum: number | null; phaseLabel: string | null; baseName: string; groupKey: string }>;

      const lastPhaseByGroup = new Map<string, { num: number; label: string }>();
      base.forEach((t) => {
        if (t.isPostEval && t.phaseNum != null && t.phaseLabel) {
          // 90일 미만 차수는 후보에서 제외(자동으로 이전 차수로 폴백)
          if (t.under90) return;
          if (excludeUnder120 && t.under120) return;
          const cur = lastPhaseByGroup.get(t.groupKey);
          if (!cur || t.phaseNum > cur.num) lastPhaseByGroup.set(t.groupKey, { num: t.phaseNum, label: t.phaseLabel });
        }
      });
      return base.map((t) => {
        const isPhase = t.isPostEval && t.phaseNum != null;
        const last = isPhase ? lastPhaseByGroup.get(t.groupKey) : undefined;
        // 그룹 내 집계 후보가 없으면(전부 90/120일 미만 등) 이 행을 마지막 차수로 간주
        const isLastPhase = !!(isPhase && (!last || last.num === t.phaseNum));
        const lastPhaseLabel = last?.label ?? null;
        return { ...t, isPhase, isLastPhase, lastPhaseLabel };
      });
    };
  }, [rows, techEvalFilter, techServiceFilter, noticeDate, minContractAmount, minShareAmount, excludeUnder120]);

  const techRows = useMemo(() => {
    if (!selectedTech) return [];
    const rows = computeForTech(selectedTech);
    return rows.sort((a, b) => {
      const aPeriods = getPeriods(a.part);
      const bPeriods = getPeriods(b.part);
      const aStart = aPeriods.find((p) => p.start)?.start ?? "";
      const bStart = bPeriods.find((p) => p.start)?.start ?? "";
      return aStart.localeCompare(bStart);
    });
  }, [computeForTech, selectedTech]);

  const visibleTechRows = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    if (!q) return techRows;
    return techRows.filter((t) => (t.row.project_name || "").toLowerCase().includes(q));
  }, [techRows, projectSearch]);

  // 상태 분류: 사용 제한 = 집계에서 제외되거나 즉시 사용 불가능한 항목 (붉은/노란/주황 배경)
  const isLimitedRow = (t: typeof techRows[number]) => {
    if (t.expired) return true;
    if (!includeUnder90 && t.under90) return true;
    if (excludeUnder120 && t.under120) return true;
    if (t.belowAmount) return true;
    if (t.isPhase && !t.isLastPhase) return true;
    if (excludePrivate && (t.row as any).is_private) return true;
    return false;
  };

  const statusCounts = useMemo(() => {
    let usable = 0, limited = 0;
    visibleTechRows.forEach((t) => (isLimitedRow(t) ? limited++ : usable++));
    return { usable, limited, all: visibleTechRows.length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleTechRows, includeUnder90, excludeUnder120, excludePrivate]);

  const displayedRows = useMemo(() => {
    if (statusTab === "all") return visibleTechRows;
    return visibleTechRows.filter((t) => (statusTab === "usable" ? !isLimitedRow(t) : isLimitedRow(t)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleTechRows, statusTab, includeUnder90, excludeUnder120, excludePrivate]);

  const isDefaultSelected = (t: typeof techRows[number]) => {
    if (t.expired) return false;
    if (!includeUnder90 && t.under90) return false;
    if (excludeUnder120 && t.under120) return false;
    if (excludePrivate && (t.row as any).is_private) return false;
    if (t.belowAmount) return false;
    if (t.isPhase) {
      if (excludeLhPhases) return false;
      if (!t.isLastPhase) return false;
    }
    return true;
  };

  useEffect(() => {
    if (techSelectionTouched) {
      setTechSelectedRowIds((prev) => {
        const next = new Set(prev);
        techRows.forEach((t) => {
          if (t.expired) next.delete(t.row.id);
          if (!includeUnder90 && t.under90) next.delete(t.row.id);
          if (excludeUnder120 && t.under120) next.delete(t.row.id);
          if (excludePrivate && (t.row as any).is_private) next.delete(t.row.id);
          if (t.belowAmount) next.delete(t.row.id);
          if (t.isPhase && (excludeLhPhases || !t.isLastPhase)) next.delete(t.row.id);
        });
        return next;
      });
      return;
    }
    setTechSelectedRowIds(new Set(techRows.filter(isDefaultSelected).map((t) => t.row.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [techRows, techSelectionTouched, includeUnder90, excludeUnder120, excludeLhPhases, excludePrivate, minContractAmount, minShareAmount]);

  const techTotals = useMemo(() => {
    const active = techRows.filter((t) => !t.expired && !(!includeUnder90 && t.under90) && !(excludeUnder120 && t.under120) && !t.belowAmount && techSelectedRowIds.has(t.row.id));
    const simple = active.reduce((a, b) => a + b.simple, 0);
    const period = active.reduce((a, b) => a + b.periodCount, 0);
    return { simple, period };
  }, [techRows, techSelectedRowIds, includeUnder90, excludeUnder120]);

  const techAllSelectableIds = useMemo(
    () => techRows.filter(isDefaultSelected).map((t) => t.row.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [techRows, includeUnder90, excludeUnder120, excludeLhPhases, excludePrivate, minContractAmount, minShareAmount]
  );
  const techAllChecked = techAllSelectableIds.length > 0 && techAllSelectableIds.every((id) => techSelectedRowIds.has(id));


  function toggleTechRow(id: string, checked: boolean) {
    setTechSelectionTouched(true);
    setTechSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id); else next.delete(id);
      return next;
    });
  }
  function toggleTechAll(checked: boolean) {
    setTechSelectionTouched(true);
    setTechSelectedRowIds(checked ? new Set(techAllSelectableIds) : new Set());
  }

  function addTechServiceFilter() {
    const v = techServiceFilterInput.trim();
    if (!v || techServiceFilter.includes(v)) { setTechServiceFilterInput(""); return; }
    setTechServiceFilter([...techServiceFilter, v]);
    setTechServiceFilterInput("");
  }

  // 전체보기: 모든 기술자에 대해 단순/기간대비 집계
  const allTechList = useMemo(() => {
    const s = new Set<string>(allTechnicians);
    techCompanyMap.forEach((_, k) => s.add(k));
    return Array.from(s).sort();
  }, [allTechnicians, techCompanyMap]);

  const allTechStats = useMemo(() => {
    return allTechList.map((name) => {
      const meta = techCompanyMap.get(name) ?? { company: "", status: "active" as const };
      const items = computeForTech(name);
      const active = items.filter((t) => {
        if (t.expired) return false;
        if (!includeUnder90 && t.under90) return false;
        if (excludeUnder120 && t.under120) return false;
        if (excludePrivate && (t.row as any).is_private) return false;
        if (t.belowAmount) return false;
        if (t.isPhase) {
          if (excludeLhPhases) return false;
          if (!t.isLastPhase) return false;
        }
        return true;
      });
      const simple = active.reduce((a, b) => a + b.simple, 0);
      const period = active.reduce((a, b) => a + b.periodCount, 0);
      return { name, company: meta.company, status: meta.status, count: items.length, activeCount: active.length, simple, period };
    });
  }, [allTechList, techCompanyMap, computeForTech, includeUnder90, excludeUnder120, excludeLhPhases, excludePrivate, minContractAmount, minShareAmount]);

  const filteredAllTechStats = useMemo(() => {
    let arr = allTechStats;
    if (statusFilter !== "all") arr = arr.filter((t) => t.status === statusFilter);
    // PQ 위 / 재직중 중간 / 퇴사자 아래 (그 안에서는 이름순)
    const statusOrder = { pq: 0, active: 1, retired: 2 };
    return [...arr].sort((a, b) => {
      if (a.status !== b.status) return statusOrder[a.status] - statusOrder[b.status];
      return a.name.localeCompare(b.name);
    });
  }, [allTechStats, statusFilter]);

  return (
    <AppLayout title="PQ 개인별 실적관리">
      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList>
          <TabsTrigger value="single">개별 보기</TabsTrigger>
          <TabsTrigger value="all">전체 기술자 보기</TabsTrigger>
        </TabsList>
        <TabsContent value="single" className="space-y-4">
        <div className="text-xs text-muted-foreground">
          ※ 실적 데이터는 <strong>실적 데이터베이스 관리</strong>에서 등록한 참여자 명단을 기준으로 자동 표시됩니다.
        </div>


        <Card className="p-4 space-y-3">
          <div className="grid md:grid-cols-3 gap-4">
            <div className="space-y-2">
              <div>
                <Label>기술자명 입력</Label>
                <TechNameInput
                  value={selectedTech}
                  options={allTechnicians}
                  onChange={(v) => { setSelectedTech(v); setTechSelectionTouched(false); }}
                />
              </div>
              <div>
                <Label>공고일 (10년 경과 판정 기준)</Label>
                <DateInput value={noticeDate} onChange={(iso) => { setNoticeDate(iso); setTechSelectionTouched(false); }} />
              </div>
            </div>
            <div>
              <Label>평가종류 필터 (복수)</Label>
              <div className="flex flex-wrap gap-3 mt-2">
                {EVAL_OPTIONS.map((opt) => (
                  <label key={opt} className="flex items-center gap-1.5 text-sm">
                    <Checkbox checked={techEvalFilter.includes(opt)} onCheckedChange={(c) => setTechEvalFilter((p) => c ? [...p, opt] : p.filter((x) => x !== opt))} />
                    {opt}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <Label>사업종류 (기준, 복수선택)</Label>
              {serviceTagPicker}
              <div className="flex gap-1 mt-2">
                <Input value={techServiceFilterInput} onChange={(e) => setTechServiceFilterInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTechServiceFilter(); } }}
                  placeholder="입력 후 Enter" />
                <Button type="button" size="sm" onClick={addTechServiceFilter}>추가</Button>
              </div>
              <div className="flex flex-wrap gap-1 mt-2">
                {techServiceFilter.map((t) => (
                  <Badge key={t} variant="outline" className="gap-1">
                    {t}
                    <button onClick={() => setTechServiceFilter(techServiceFilter.filter((x) => x !== t))}><X className="h-3 w-3" /></button>
                  </Badge>
                ))}
              </div>
            </div>
          </div>
          <div className="grid md:grid-cols-2 gap-3 pt-2 border-t">
            <div>
              <Label className="text-sm">용역금액(계약금액) 최소 (원)</Label>
              <AmountInput value={minContractAmount} onChange={(v) => { setMinContractAmount(v); setTechSelectionTouched(false); }} placeholder="예: 20,000,000" />
            </div>
            <div>
              <Label className="text-sm">지분금액 최소 (원)</Label>
              <AmountInput value={minShareAmount} onChange={(v) => { setMinShareAmount(v); setTechSelectionTouched(false); }} placeholder="예: 20,000,000" />
            </div>
          </div>
          <div className="flex flex-wrap gap-3 pt-2 border-t">
            <label className="flex items-center gap-1.5 text-sm cursor-pointer">
              <Checkbox checked={includeUnder90} onCheckedChange={(c) => { setIncludeUnder90(!!c); setTechSelectionTouched(false); }} />
              참여일수 90일 미만 포함
            </label>
            <label className="flex items-center gap-1.5 text-sm cursor-pointer">
              <Checkbox checked={excludeUnder120} onCheckedChange={(c) => { setExcludeUnder120(!!c); setTechSelectionTouched(false); }} />
              참여일수 120일 미만 제외
            </label>
            <label className="flex items-center gap-1.5 text-sm cursor-pointer">
              <Checkbox checked={excludeLhPhases} onCheckedChange={(c) => { setExcludeLhPhases(!!c); setTechSelectionTouched(false); }} />
              LH사업의 경우 차수분 제외
            </label>
            <label className="flex items-center gap-1.5 text-sm cursor-pointer">
              <Checkbox checked={excludePrivate} onCheckedChange={(c) => { setExcludePrivate(!!c); setTechSelectionTouched(false); }} />
              민간사업 제외
            </label>
          </div>
        </Card>

        <Card className="p-3">
          <Label className="text-xs text-muted-foreground">검색</Label>
          <Input value={projectSearch} onChange={(e) => setProjectSearch(e.target.value)} className="mt-1" />

        </Card>

        {selectedTech && (
          <Card className="p-4 grid grid-cols-2 gap-3">
            <div className="rounded-md border bg-muted/40 p-3 text-center">
              <div className="text-xs text-muted-foreground">단순건수 (선택 합계)</div>
              <div className="text-2xl font-bold text-primary mt-1">{techTotals.simple.toFixed(2)}</div>
            </div>
            <div className="rounded-md border bg-muted/40 p-3 text-center">
              <div className="text-xs text-muted-foreground">기간대비건수 (선택 합계)</div>
              <div className="text-2xl font-bold text-primary mt-1">{techTotals.period.toFixed(2)}</div>
            </div>
          </Card>
        )}

        <div className="flex flex-wrap gap-2 items-center">
          <span className="text-xs text-muted-foreground">선택 항목 내보내기</span>
          <label className="flex items-center gap-1.5 px-2 py-1 rounded-md border bg-background cursor-pointer">
            <Checkbox checked={addSeqNumbers} onCheckedChange={(v) => setAddSeqNumbers(!!v)} />
            <span className="text-xs">연번 기입 (참여기간 오름차순)</span>
          </label>
          <Button variant="outline" onClick={() => openReportDialog("xlsx")}><Download className="h-4 w-4 mr-1" /> 엑셀 내보내기</Button>
          <Button variant="outline" onClick={() => openReportDialog("pdf")}><FileText className="h-4 w-4 mr-1" /> PDF 출력</Button>
          <Button variant="outline" disabled={exportingPdf} onClick={() => exportMergedPdf(false)}>
            {exportingPdf ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <FileText className="h-4 w-4 mr-1" />}
            실적증명서 PDF
          </Button>
          <Button variant="outline" disabled={exportingPdf} onClick={() => exportMergedPdf(true)}>
            {exportingPdf ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <FileText className="h-4 w-4 mr-1" />}
            실적+참여자명단 PDF
          </Button>
        </div>

        <ReportFormatDialog
          open={reportDialogOpen}
          onOpenChange={setReportDialogOpen}
          rows={getReportRows()}
          techName={selectedTech.trim()}
          userId={currentUserId}
          initialFormat={reportInitialFormat}
          includeSequence={addSeqNumbers}
        />

        {selectedTech && visibleTechRows.length > 0 && (
          <Tabs value={statusTab} onValueChange={(v) => setStatusTab(v as "usable" | "limited" | "all")}>
            <TabsList>
              <TabsTrigger value="usable" className="gap-1.5">
                사용 가능
                <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-green-100 text-green-700 text-xs font-semibold">{statusCounts.usable}</span>
              </TabsTrigger>
              <TabsTrigger value="limited" className="gap-1.5">
                사용 제한
                <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-amber-100 text-amber-700 text-xs font-semibold">{statusCounts.limited}</span>
              </TabsTrigger>
              <TabsTrigger value="all" className="gap-1.5">
                전체
                <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-muted text-muted-foreground text-xs font-semibold">{statusCounts.all}</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>
        )}

        {loading ? (
          <Card className="p-8 text-center"><Loader2 className="h-5 w-5 animate-spin inline" /></Card>
        ) : !selectedTech ? (
          <Card className="p-8 text-center text-muted-foreground text-sm">기술자를 선택하세요</Card>
        ) : (
          <>
            <Card className="overflow-x-auto hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <Checkbox checked={techAllChecked} disabled={techAllSelectableIds.length === 0} onCheckedChange={(c) => toggleTechAll(!!c)} />
                    </TableHead>
                    <TableHead>사업명</TableHead>
                    <TableHead>평가종류</TableHead>
                    <TableHead>사업종류</TableHead>
                    <TableHead>계약기간</TableHead>
                    <TableHead>참여기간</TableHead>
                    <TableHead className="text-right">평가건수</TableHead>
                    <TableHead className="text-right">사업건수</TableHead>
                    <TableHead className="text-right">단순건수</TableHead>
                    <TableHead className="text-right">기간비율</TableHead>
                    <TableHead className="text-right">기간대비건수</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {displayedRows.length === 0 ? (
                    <TableRow><TableCell colSpan={11} className="text-center py-8 text-muted-foreground">
                      {statusTab === "usable" ? "사용 가능한 항목이 없습니다" : statusTab === "limited" ? "사용 제한 항목이 없습니다" : "참여 사업이 없습니다"}
                    </TableCell></TableRow>
                  ) : displayedRows.map((t, i) => {
                    const blockUnder90 = !includeUnder90 && t.under90;
                    const blockUnder120 = excludeUnder120 && t.under120 && !blockUnder90;
                    const zeroOut = blockUnder90 || blockUnder120 || t.belowAmount;
                    const dispSimple = zeroOut ? 0 : t.simple;
                    const dispRatio = zeroOut ? 0 : t.ratio;
                    const dispPeriod = zeroOut ? 0 : t.periodCount;
                    const cAmt = Number(t.row.contract_amount || 0);
                    const sAmt = Number(t.row.share_amount || 0);
                    return (
                    <TableRow key={i} className={`${t.expired ? "opacity-60" : ""} ${blockUnder90 || blockUnder120 ? "bg-red-100 hover:bg-red-100" : t.isPhase && !t.isLastPhase ? "bg-yellow-100" : t.belowAmount ? "bg-orange-50" : t.row.is_private ? "bg-lime-50" : ""}`}>

                      <TableCell>
                        {(() => {
                          const disabled = t.expired || blockUnder90 || blockUnder120 || t.belowAmount;
                          return <Checkbox checked={!disabled && techSelectedRowIds.has(t.row.id)} disabled={disabled} onCheckedChange={(c) => toggleTechRow(t.row.id, !!c)} />;
                        })()}
                      </TableCell>
                      <TableCell className="font-medium">
                        {t.row.project_name}{t.row.is_private && <Badge variant="outline" className="ml-1 border-green-600 text-green-700">민간</Badge>}
                        {blockUnder90 && <Badge variant="destructive" className="ml-1">90일미만</Badge>}
                        {blockUnder120 && <Badge variant="destructive" className="ml-1">120일미만</Badge>}
                        {t.isPhase && !t.isLastPhase && t.lastPhaseLabel && (
                          <Badge variant="outline" className="ml-1 border-amber-500 text-amber-700">{t.lastPhaseLabel}차 실적집계중</Badge>
                        )}
                        <div className="text-xs text-muted-foreground mt-0.5">용역금액 {formatAmt(cAmt)}원 / 지분금액 {formatAmt(sAmt)}원</div>
                        {t.expired && <div className="text-xs text-destructive mt-1">⚠ 공고일 기준 10년 경과 - 집계 제외</div>}
                        {!t.expired && t.under90 && !includeUnder90 && <div className="text-xs text-destructive mt-1">⚠ 참여일수 90일 미만 ({t.partDays}일) - 기본 집계 제외</div>}
                        {!t.expired && !t.under90 && excludeUnder120 && t.under120 && <div className="text-xs text-destructive mt-1">⚠ 참여일수 120일 미만 ({t.partDays}일) - 제외 옵션</div>}
                        {!t.expired && t.belowAmount && <div className="text-xs text-orange-600 font-semibold mt-1">⚠ 금액미달 - 집계 제외</div>}
                        {!t.expired && t.isPhase && t.isLastPhase && excludeLhPhases && <div className="text-xs text-destructive mt-1">⚠ LH 차수분 제외 옵션 - 집계 제외</div>}
                        {!t.expired && excludePrivate && (t.row as any).is_private && <div className="text-xs text-destructive mt-1">⚠ 민간사업 - 집계 제외</div>}
                      </TableCell>
                      <TableCell><div className="flex flex-wrap gap-1">{t.row.evaluation_types.map((x) => <Badge key={x} variant="secondary">{x}</Badge>)}</div></TableCell>
                      <TableCell><div className="flex flex-wrap gap-1">{t.row.service_types.map((x) => <Badge key={x} variant="outline">{x}</Badge>)}</div></TableCell>
                      <TableCell className="text-xs whitespace-nowrap">
                        {getContractPeriods(t.row).map((pd, pi) => (<div key={pi}>{isoToDisplay(pd.start)} ~ {isoToDisplay(pd.end)}</div>))}
                      </TableCell>
                      <TableCell className="text-xs whitespace-nowrap">
                        {getPeriods(t.part).map((pd, pi) => (<div key={pi}>{isoToDisplay(pd.start)} ~ {isoToDisplay(pd.end)}</div>))}
                      </TableCell>
                      <TableCell className="text-right">{t.evalW.toFixed(2)}</TableCell>
                      <TableCell className="text-right">{t.svcW.toFixed(2)}</TableCell>
                      <TableCell className="text-right">{dispSimple.toFixed(2)}</TableCell>
                      <TableCell className="text-right">{(dispRatio * 100).toFixed(1)}%</TableCell>
                      <TableCell className="text-right">{dispPeriod.toFixed(2)}</TableCell>
                    </TableRow>
                    );
                  })}
                  {displayedRows.length > 0 && (
                    <TableRow className="font-semibold bg-muted/40">
                      <TableCell colSpan={8} className="text-right">합계 (선택 항목)</TableCell>
                      <TableCell className="text-right">{techTotals.simple.toFixed(2)}</TableCell>
                      <TableCell></TableCell>
                      <TableCell className="text-right">{techTotals.period.toFixed(2)}</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </Card>

            <div className="md:hidden space-y-2">
              <div className="flex items-center gap-2 px-3 py-2 rounded-md border bg-muted/40">
                <Checkbox checked={techAllChecked} disabled={techAllSelectableIds.length === 0} onCheckedChange={(c) => toggleTechAll(!!c)} />
                <span className="text-xs font-medium">전체 선택</span>
              </div>
              {displayedRows.length === 0 ? (
                <Card className="p-4 text-center text-sm text-muted-foreground">
                  {statusTab === "usable" ? "사용 가능한 항목이 없습니다" : statusTab === "limited" ? "사용 제한 항목이 없습니다" : "참여 사업이 없습니다"}
                </Card>
              ) : displayedRows.map((t) => {
                const expanded = expandedTechRows.has(t.row.id);
                const blockUnder90 = !includeUnder90 && t.under90;
                const blockUnder120 = excludeUnder120 && t.under120 && !blockUnder90;
                const zeroOut = blockUnder90 || blockUnder120 || t.belowAmount;
                const dispSimple = zeroOut ? 0 : t.simple;
                const dispRatio = zeroOut ? 0 : t.ratio;
                const dispPeriod = zeroOut ? 0 : t.periodCount;
                const cAmt = Number(t.row.contract_amount || 0);
                const sAmt = Number(t.row.share_amount || 0);
                return (
                  <Card key={t.row.id} className={`p-3 ${t.expired ? "opacity-60" : ""} ${blockUnder90 || blockUnder120 ? "bg-red-100" : t.isPhase && !t.isLastPhase ? "bg-yellow-100" : t.belowAmount ? "bg-orange-50" : t.row.is_private ? "bg-lime-50" : ""}`}>
                    <div className="flex items-start gap-2">
                      <Checkbox className="mt-1" checked={!t.expired && !blockUnder90 && !blockUnder120 && !t.belowAmount && techSelectedRowIds.has(t.row.id)} disabled={t.expired || blockUnder90 || blockUnder120 || t.belowAmount} onCheckedChange={(c) => toggleTechRow(t.row.id, !!c)} />
                      <button type="button" onClick={() => toggleExpandedTechRow(t.row.id)} className="flex-1 text-left">
                        <div className="font-medium text-sm break-words">
                          {t.row.project_name}{t.row.is_private && <Badge variant="outline" className="ml-1 border-green-600 text-green-700">민간</Badge>}
                          {blockUnder90 && <Badge variant="destructive" className="ml-1">90일미만</Badge>}
                          {blockUnder120 && <Badge variant="destructive" className="ml-1">120일미만</Badge>}
                          {t.isPhase && !t.isLastPhase && t.lastPhaseLabel && (
                            <Badge variant="outline" className="ml-1 border-amber-500 text-amber-700">{t.lastPhaseLabel}차 실적집계중</Badge>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">용역 {formatAmt(cAmt)} / 지분 {formatAmt(sAmt)}</div>
                        {t.belowAmount && <div className="text-[11px] text-orange-600 font-semibold mt-0.5">⚠ 금액미달 - 집계 제외</div>}
                      </button>
                      <button type="button" onClick={() => toggleExpandedTechRow(t.row.id)} className="text-xs px-2 py-1 rounded border bg-background shrink-0">
                        {expanded ? "접기" : "펼치기"}
                      </button>
                    </div>
                    {expanded && (
                      <div className="mt-3 space-y-2 text-xs border-t pt-2">
                        <div className="flex flex-wrap gap-1">{t.row.evaluation_types.map((x) => <Badge key={x} variant="secondary">{x}</Badge>)}</div>
                        <div className="flex flex-wrap gap-1">{t.row.service_types.map((x) => <Badge key={x} variant="outline">{x}</Badge>)}</div>
                        <div>계약기간: {getContractPeriods(t.row).map((pd, pi) => (<div key={pi}>{isoToDisplay(pd.start)} ~ {isoToDisplay(pd.end)}</div>))}</div>
                        <div>참여기간: {getPeriods(t.part).map((pd, pi) => (<div key={pi}>{isoToDisplay(pd.start)} ~ {isoToDisplay(pd.end)}</div>))}</div>
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <div>평가 {t.evalW.toFixed(2)}</div>
                          <div>사업 {t.svcW.toFixed(2)}</div>
                          <div>단순 {dispSimple.toFixed(2)}</div>
                          <div>비율 {(dispRatio * 100).toFixed(1)}%</div>
                          <div className="col-span-2">기간대비 {dispPeriod.toFixed(2)}</div>
                        </div>
                      </div>
                    )}
                  </Card>
                );
              })}
              {displayedRows.length > 0 && (
                <Card className="p-3 bg-muted/40 font-semibold text-sm flex justify-between">
                  <span>합계 (선택)</span>
                  <span>단순 {techTotals.simple.toFixed(2)} / 기간대비 {techTotals.period.toFixed(2)}</span>
                </Card>
              )}
            </div>
          </>
        )}
        </TabsContent>

        <TabsContent value="all" className="space-y-4">
          <div className="text-xs text-muted-foreground">
            ※ 위의 <strong>평가종류 / 사업종류 / 공고일</strong> 필터가 그대로 적용되어 각 기술자별 단순/기간대비 건수가 자동 합산됩니다.
          </div>

          <Card className="p-4 space-y-3">
            <div className="grid md:grid-cols-3 gap-4">
              <div>
                <Label>공고일 (10년 경과 판정 기준)</Label>
                <DateInput value={noticeDate} onChange={(iso) => setNoticeDate(iso)} />
              </div>
              <div>
                <Label>평가종류 필터 (복수)</Label>
                <div className="flex flex-wrap gap-3 mt-2">
                  {EVAL_OPTIONS.map((opt) => (
                    <label key={opt} className="flex items-center gap-1.5 text-sm">
                      <Checkbox checked={techEvalFilter.includes(opt)} onCheckedChange={(c) => setTechEvalFilter((p) => c ? [...p, opt] : p.filter((x) => x !== opt))} />
                      {opt}
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <Label>사업종류 (기준, 복수선택)</Label>
              {serviceTagPicker}
                <div className="flex gap-1 mt-2">
                  <Input value={techServiceFilterInput} onChange={(e) => setTechServiceFilterInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTechServiceFilter(); } }}
                    placeholder="입력 후 Enter" />
                  <Button type="button" size="sm" onClick={addTechServiceFilter}>추가</Button>
                </div>
                <div className="flex flex-wrap gap-1 mt-2">
                  {techServiceFilter.map((t) => (
                    <Badge key={t} variant="outline" className="gap-1">
                      {t}
                      <button onClick={() => setTechServiceFilter(techServiceFilter.filter((x) => x !== t))}><X className="h-3 w-3" /></button>
                    </Badge>
                  ))}
                </div>
              </div>
            </div>
            <div className="grid md:grid-cols-2 gap-3 pt-2 border-t">
              <div>
                <Label className="text-sm">용역금액(계약금액) 최소 (원)</Label>
                <AmountInput value={minContractAmount} onChange={setMinContractAmount} placeholder="예: 20,000,000" />
              </div>
              <div>
                <Label className="text-sm">지분금액 최소 (원)</Label>
                <AmountInput value={minShareAmount} onChange={setMinShareAmount} placeholder="예: 20,000,000" />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-4 pt-2 border-t">
              <Tabs value={statusFilter} onValueChange={(v: any) => setStatusFilter(v)} className="w-full">
                <TabsList className="grid w-full max-w-md grid-cols-4">
                  <TabsTrigger value="pq">PQ</TabsTrigger>
                  <TabsTrigger value="active">재직중</TabsTrigger>
                  <TabsTrigger value="retired">퇴사자</TabsTrigger>
                  <TabsTrigger value="all">전체</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
            <div className="flex flex-wrap items-center gap-4 pt-2 border-t">
              <label className="flex items-center gap-1.5 text-sm cursor-pointer">
                <Checkbox checked={includeUnder90} onCheckedChange={(c) => setIncludeUnder90(!!c)} />
                참여일수 90일 미만 포함
              </label>
              <label className="flex items-center gap-1.5 text-sm cursor-pointer">
                <Checkbox checked={excludeUnder120} onCheckedChange={(c) => setExcludeUnder120(!!c)} />
                참여일수 120일 미만 제외
              </label>
              <label className="flex items-center gap-1.5 text-sm cursor-pointer">
                <Checkbox checked={excludeLhPhases} onCheckedChange={(c) => setExcludeLhPhases(!!c)} />
                LH사업의 경우 차수분 제외
              </label>
              <label className="flex items-center gap-1.5 text-sm cursor-pointer">
                <Checkbox checked={excludePrivate} onCheckedChange={(c) => setExcludePrivate(!!c)} />
                민간사업 제외
              </label>
            </div>
          </Card>

          <Card className="overflow-x-auto hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>기술자명</TableHead>
                  <TableHead>회사</TableHead>
                  <TableHead>상태</TableHead>
                  <TableHead className="text-right">참여사업수</TableHead>
                  <TableHead className="text-right">집계대상</TableHead>
                  <TableHead className="text-right">단순건수</TableHead>
                  <TableHead className="text-right">기간대비건수</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredAllTechStats.length === 0 ? (
                  <TableRow><TableCell colSpan={7} className="text-center py-8 text-muted-foreground">표시할 기술자가 없습니다</TableCell></TableRow>
                ) : filteredAllTechStats.map((t) => (
                  <TableRow key={t.name} className="cursor-pointer" onClick={() => { setSelectedTech(t.name); setTechSelectionTouched(false); setTab("single"); }}>
                    <TableCell className="font-medium">{t.name}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{t.company || "-"}</TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <Select value={t.status} onValueChange={(v: "active" | "retired" | "pq") => updateTechStatus(t.name, v)}>
                        <SelectTrigger className="w-28 h-8">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="pq">PQ</SelectItem>
                          <SelectItem value="active">재직중</SelectItem>
                          <SelectItem value="retired">퇴사자</SelectItem>
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell className="text-right">{t.count}</TableCell>
                    <TableCell className="text-right">{t.activeCount}</TableCell>
                    <TableCell className="text-right font-semibold">{t.simple.toFixed(2)}</TableCell>
                    <TableCell className="text-right font-semibold">{t.period.toFixed(2)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>

          {/* 모바일 카드 뷰 */}
          <div className="md:hidden space-y-2">
            {filteredAllTechStats.length === 0 ? (
              <Card className="p-6 text-center text-muted-foreground text-sm">표시할 기술자가 없습니다</Card>
            ) : filteredAllTechStats.map((t) => {
              const open = expandedAllRows.has(t.name);
              return (
                <Card key={t.name} className="p-3">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => toggleAllRow(t.name)}
                      className="flex items-center gap-2 flex-1 min-w-0 text-left"
                    >
                      {open ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
                      <span className="font-semibold truncate">{t.name}</span>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <div className="text-[10px] text-muted-foreground leading-none">단순/기간</div>
                        <div className="text-sm font-semibold">{t.simple.toFixed(2)} / {t.period.toFixed(2)}</div>
                      </div>
                    </div>
                  </div>
                  {open && (
                    <div className="mt-3 pt-3 border-t space-y-2 text-sm">
                      <div className="flex justify-between"><span className="text-muted-foreground">회사</span><span>{t.company || "-"}</span></div>
                      <div className="flex justify-between items-center"><span className="text-muted-foreground">상태</span>
                        <Select value={t.status} onValueChange={(v: "active" | "retired" | "pq") => updateTechStatus(t.name, v)}>
                          <SelectTrigger className="w-28 h-8"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="pq">PQ</SelectItem>
                            <SelectItem value="active">재직중</SelectItem>
                            <SelectItem value="retired">퇴사자</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="flex justify-between"><span className="text-muted-foreground">참여사업수</span><span>{t.count}</span></div>
                      <div className="flex justify-between"><span className="text-muted-foreground">집계대상</span><span>{t.activeCount}</span></div>
                      <div className="flex justify-between"><span className="text-muted-foreground">단순건수</span><span className="font-semibold">{t.simple.toFixed(2)}</span></div>
                      <div className="flex justify-between"><span className="text-muted-foreground">기간대비건수</span><span className="font-semibold">{t.period.toFixed(2)}</span></div>
                      <Button size="sm" variant="outline" className="w-full mt-2" onClick={() => { setSelectedTech(t.name); setTechSelectionTouched(false); setTab("single"); }}>상세 보기</Button>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        </TabsContent>
      </Tabs>
    </AppLayout>
  );
}
