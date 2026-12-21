import { addMonths, parseISO } from "date-fns";

type FinancialProject = {
  pdf_only?: boolean;
  participants: { name: string; start_date?: string | null; end_date?: string | null; excluded?: boolean }[];
  agreement_date?: string | null;
  suspension_date?: string | null;
  suspensions?: { suspension_date: string | null; resume_date?: string | null }[];
};

/** 공고일을 지정하지 않으면 오늘 기준. 종료/제외된 참여자는 미참여로 표시한다. */
export function financialParticipation(row: FinancialProject, name: string, date: string): "Y" | "N" | "" {
  if (row.pdf_only || !row.participants.some(p => p.name === name && !p.excluded &&
    (!p.start_date || p.start_date <= date) && (!p.end_date || p.end_date > date))) return "";
  if (row.agreement_date && row.agreement_date <= date) return "N";
  const cycles = row.suspensions?.length ? row.suspensions : row.suspension_date ? [{ suspension_date: row.suspension_date }] : [];
  const longSuspension = cycles.some(s => s.suspension_date && s.suspension_date <= date &&
    (!s.resume_date || s.resume_date > date) && parseISO(date) >= addMonths(parseISO(s.suspension_date), 3));
  return longSuspension ? "N" : "Y";
}

export function financialTechnicianColumns(row: FinancialProject, names: string[], date: string) {
  return Object.fromEntries(names.map(name => [name, financialParticipation(row, name, date)]));
}