import type { PdfLine } from "./participant-pdf";
import { nameSim } from "./career-pdf-order";

export type AvailabilityEntry = { order: number; project: string; page: number };
export type OrderProject = { id: string; project_name: string; start_date?: string | null };

/** 평가협회 업무여유도 증명서: 연번 위쪽의 사업명 칸만 읽는다. */
export function parseAvailabilityOrder(lines: PdfLine[]): AvailabilityEntry[] {
  const out: AvailabilityEntry[] = [];
  for (const page of [...new Set(lines.map(l => l.page))].sort((a, b) => a - b)) {
    const ls = lines.filter(l => l.page === page).sort((a, b) => b.y - a.y);
    if (!ls.some(l => l.items.map(i => i.str).join("").replace(/\s/g, "").includes("사업명"))) continue;
    const markers = ls.flatMap(l => l.items.filter(i => i.x >= 50 && i.x < 80 && /^\d{1,4}$/.test(i.str.trim())).map(i => ({ y: l.y, number: Number(i.str) })));
    for (const marker of markers) {
      const project = ls.filter(l => l.y >= marker.y + 12 && l.y <= marker.y + 34)
        .flatMap(l => l.items.filter(i => i.x >= 185 && i.x < 335).map(i => ({ ...i, y: i.y ?? l.y })))
        .sort((a, b) => Math.abs(a.y - b.y) < 2 ? a.x - b.x : b.y - a.y).map(i => i.str).join("").trim();
      if (project.length >= 4) out.push({ order: out.length + 1, project, page: page + 1 });
    }
  }
  return out;
}

export function matchAvailabilityOrder<T extends OrderProject>(rows: T[], entries: AvailabilityEntry[]) {
  const used = new Set<string>();
  const matches: { row: T; entry: AvailabilityEntry }[] = [];
  const unmatched: AvailabilityEntry[] = [];
  for (const entry of entries) {
    const ranked = rows.filter(r => !used.has(r.id)).map(row => ({ row, score: nameSim(row.project_name, entry.project) })).sort((a, b) => b.score - a.score);
    const best = ranked[0];
    if (!best || best.score < 0.82 || (ranked[1] && best.score - ranked[1].score < 0.06)) { unmatched.push(entry); continue; }
    used.add(best.row.id); matches.push({ row: best.row, entry });
  }
  return { matches, unmatched, bottom: rows.filter(r => !used.has(r.id)).sort(defaultOrder) };
}

const defaultOrder = (a: OrderProject, b: OrderProject) => (a.start_date || "9999").localeCompare(b.start_date || "9999") || a.id.localeCompare(b.id);
export function orderedProjects<T extends OrderProject>(rows: T[], ids: string[]): T[] {
  const ranks = new Map(ids.map((id, i) => [id, i]));
  return [...rows].sort((a, b) => (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity) || defaultOrder(a, b));
}

/** 입력한 위치로 삽입 이동해 중복 순번을 남기지 않는다. */
export function moveProjectOrder(ids: string[], id: string, position: number): string[] {
  if (!ids.includes(id) || !Number.isInteger(position) || position < 1 || position > ids.length) throw new Error(`순번은 1~${ids.length} 사이의 정수로 입력해 주세요`);
  const next = ids.filter(x => x !== id);
  next.splice(position - 1, 0, id);
  return next;
}

export function availabilityIds<T extends OrderProject>(result: ReturnType<typeof matchAvailabilityOrder<T>>): string[] {
  return [...result.matches.map(m => m.row.id), ...result.bottom.map(r => r.id)];
}

export function projectSequence(ids: string[], id: string) { return ids.indexOf(id) + 1; }