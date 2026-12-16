import type { PdfLine } from "./participant-pdf";

export type Guarantee = { project: string; client: string; order: number; page: number; start: string; end: string; issued: string };
const norm = (s: string) => s.normalize("NFKC").replace(/[^가-힣a-zA-Z0-9]/g, "").toLowerCase();
const dates = (s: string) => [...s.matchAll(/(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/g)].map(m => `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`);

/** EGI 발급 현황: 증서번호로 행 블록을 나누고 용역명 칸만 읽는다. */
export function parseFinancialCertificate(lines: PdfLine[]): Guarantee[] {
  const out: Guarantee[] = [];
  for (const page of [...new Set(lines.map(l => l.page))].sort((a, b) => a - b)) {
    const ls = lines.filter(l => l.page === page).sort((a, b) => b.y - a.y);
    const header = ls.flatMap(l => l.items).find(i => norm(i.str) === "용역명");
    if (!header) continue;
    // 가운데 정렬된 머리글이 아닌 보증기간 칸의 오른쪽을 경계로 삼는다.
    const period = ls.flatMap(l => l.items).find(i => norm(i.str) === "보증기간");
    const boundary = period ? period.x + period.w + 25 : header.x - 100;
    const starts = ls.map((l, i) => l.items.some(t => /^\d{16,20}$/.test(t.str.replace(/\s/g, ""))) ? i : -1).filter(i => i >= 0);
    starts.forEach((at, idx) => {
      const block = ls.slice(at, starts[idx + 1] ?? ls.length);
      if (!block.some(l => l.items.some(i => norm(i.str).includes("계약보증")))) return;
      const periodLine = block.find(l => dates(l.items.filter(i => i.x < boundary).map(i => i.str).join(" ")).length >= 2);
      if (!periodLine) return;
      const ds = dates(periodLine.items.filter(i => i.x < boundary).map(i => i.str).join(" "));
      const project = block.filter(l => l.y <= periodLine.y + 12).flatMap(l => l.items.filter(i => i.x >= boundary).map(i => i.str)).join("").trim();
      if (!project || ds.length < 2) return;
      const issued = dates(ls[at].items.map(i => i.str).join(" "))[0] || "";
      const client = block.filter(l => l.y > periodLine.y + 12).flatMap(l => l.items.filter(i => i.x >= boundary).map(i => i.str)).join("").trim();
      out.push({ project, client, order: out.length, page: page + 1, start: ds[0], end: ds[1], issued });
    });
  }
  return out;
}

function similarity(a: string, b: string) {
  if (a === b) return 1;
  const pairs = (s: string) => { const m = new Map<string, number>(); for (let i = 0; i < s.length - 1; i++) { const p = s.slice(i, i + 2); m.set(p, (m.get(p) || 0) + 1); } return m; };
  const x = pairs(a), y = pairs(b);
  let shared = 0; x.forEach((v, k) => { shared += Math.min(v, y.get(k) || 0); });
  return 2 * shared / Math.max(1, a.length + b.length - 2);
}

export function matchFinancialProjects<T extends { id: string; project_name: string; start_date?: string | null }>(rows: T[], entries: Guarantee[]) {
  const matches: { row: T; entry: Guarantee }[] = [];
  const unmatched: Guarantee[] = [];
  const used = new Set<string>();
  // 동일 사업의 변경보증은 PDF에서 처음 나온 항목을 사용한다.
  const seen = new Set<string>();
  for (const entry of entries) {
    const key = norm(entry.project);
    if (seen.has(key)) continue;
    seen.add(key);
    const ranked = rows.filter(r => !used.has(r.id)).map(row => ({ row, score: similarity(norm(row.project_name), key) })).sort((a, b) => b.score - a.score);
    const best = ranked[0];
    if (!best || best.score < 0.82 || (best.score < 1 && ranked[1] && best.score - ranked[1].score < 0.06)) { unmatched.push(entry); continue; }
    used.add(best.row.id); matches.push({ row: best.row, entry });
  }
  return { matches, unmatched, bottom: rows.filter(r => !used.has(r.id)) };
}

export function compareFinancialOrder(a: { financial_pdf_order?: number | null; start_date?: string | null; id: string }, b: { financial_pdf_order?: number | null; start_date?: string | null; id: string }) {
  return (a.financial_pdf_order ?? Infinity) - (b.financial_pdf_order ?? Infinity) || (a.start_date || "9999").localeCompare(b.start_date || "9999") || a.id.localeCompare(b.id);
}

export function financialExcelFields(r: { guarantee_start_date?: string | null; guarantee_end_date?: string | null; guarantee_issue_date?: string | null }) {
  return { 계약보증시작일: r.guarantee_start_date || "", 계약보증종료일: r.guarantee_end_date || "", 보증발급일: r.guarantee_issue_date || "" };
}

export function financialSaveEntries(result: ReturnType<typeof matchFinancialProjects>) {
  return [
    ...result.matches.map(({ row, entry }) => ({ id: row.id, ord: entry.order, start_date: entry.start, end_date: entry.end, issue_date: entry.issued || null })),
    ...result.unmatched.map(e => ({ id: null, ord: e.order, project: e.project, client: e.client, start_date: e.start, end_date: e.end, issue_date: e.issued || null })),
  ];
}