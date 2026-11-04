/**
 * 경력증명서 PDF에서 사업(경력) 블록을 순서대로 읽고, 등록된 경력 행과 짝지어
 * 증명서 순번·쪽수·책임정도를 정한다.
 *
 * 지원 양식
 *  - 건설기술인협회 경력증명서: 참여기간(시작일 / ~ / 종료일)이 왼쪽 세로로, 책임정도는 전문분야 칸 아래
 *  - 환경영향평가협회 기술자경력증: 연번 + 참여기간 한 줄, 담당업무(총괄·분야별 평가자 등)가 오른쪽
 */
import type { Line } from "@/lib/career-highlight";

export type CareerBlock = {
  index: number;
  page: number; // 0부터
  y: number;
  start: string; // yyyy.mm.dd
  end: string; // yyyy.mm.dd 또는 "" (근무중 등)
  project: string;
  role: string; // 책임정도 (예: *참여기술인, 분야책임기술인, 총괄)
};

export type EntryLike = { project_name?: string | null; period_start?: string | null; period_end_text?: string | null };

export type Placement = { order: number; page: number | null; role: string | null; matched: boolean };

type Item = { page: number; x: number; y: number; s: string };

const DATE = /((?:19|20)\d{2})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/;
const fmt = (m: RegExpMatchArray) => `${m[1]}.${m[2].padStart(2, "0")}.${m[3].padStart(2, "0")}`;

/** 다양한 날짜 표기를 yyyy.mm.dd로 */
export const normDate = (v: any): string => {
  if (v == null || v === "") return "";
  const m = String(v).match(DATE);
  return m ? fmt(m) : "";
};

const clean = (s: string) =>
  String(s ?? "").replace(/\(주\)|주식회사|㈜/g, "").replace(/[\s·ㆍ.,()\[\]{}\-_~'"“”‘’:;/\\&+～]/g, "").toLowerCase();

const bigrams = (s: string) => { const r = new Set<string>(); for (let i = 0; i < s.length - 1; i++) r.add(s.slice(i, i + 2)); return r; };

/** 사업명 유사도 0~1 (띄어쓰기·기호 무시) */
export const nameSim = (a: string, b: string): number => {
  const x = clean(a), y = clean(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const A = bigrams(x), B = bigrams(y);
  if (!A.size || !B.size) return 0;
  let n = 0; A.forEach((g) => { if (B.has(g)) n++; });
  return (2 * n) / (A.size + B.size);
};

/** 사업명 끝의 차수 (1차, 2차분 …) */
const phase = (s: string) => {
  const m = [...clean(s).matchAll(/(\d+)차(?!년)/g)];
  return m.length ? String(Number(m[m.length - 1][1])) : "";
};

const flatten = (lines: Line[]): Item[] =>
  lines.flatMap((l) => l.items.map((it: any) => ({ page: l.page, x: it.transform[4], y: it.transform[5], s: String(it.str ?? "") })));

const joinText = (its: Item[]) =>
  its.slice().sort((a, b) => b.y - a.y || a.x - b.x).map((i) => i.s.trim()).filter(Boolean).join("");

/** 담당업무 괄호 안의 역할 (예: 소규모환경영향평가(분야별책임기술인) → 분야별책임기술인) */
export const roleFromDuties = (duties: string | null | undefined): string => {
  const m = String(duties ?? "").replace(/\s/g, "").match(/\(([^()]*(?:기술인|기술자|평가자))\)?$/);
  return m ? m[1] : "";
};

function parseKocea(items: Item[]): Omit<CareerBlock, "index">[] {
  const out: Omit<CareerBlock, "index">[] = [];
  const byPage = new Map<number, Item[]>();
  items.forEach((i) => { if (!byPage.has(i.page)) byPage.set(i.page, []); byPage.get(i.page)!.push(i); });
  for (const [page, its] of byPage) {
    const starts = its.filter((i) => i.x < 60 && /^\s*(19|20)\d{2}\.\d{1,2}\.\d{1,2}\s*$/.test(i.s));
    for (const st of starts) {
      const hasTilde = its.some((i) => i.x < 70 && i.s.trim() === "~" && i.y < st.y - 3 && i.y > st.y - 15);
      if (!hasTilde) continue;
      const endIt = its.find((i) => i.x < 70 && i.y < st.y - 13 && i.y > st.y - 25 && i !== st);
      const end = endIt ? normDate(endIt.s) : "";
      const inWin = (i: Item, lo: number, hi: number) => i.y > st.y + lo && i.y <= st.y + hi;
      const project = joinText(its.filter((i) => i.x >= 70 && i.x < 375 && inWin(i, 3, 28)));
      let role = joinText(its.filter((i) => i.x >= 375 && i.x < 445 && i.y >= st.y - 50 && i.y <= st.y - 12));
      if (!role) role = roleFromDuties(joinText(its.filter((i) => i.x >= 445 && i.x < 525 && inWin(i, 3, 28))));
      out.push({ page, y: st.y, start: normDate(st.s), end, project, role });
    }
  }
  return out;
}

function parseKeia(items: Item[]): Omit<CareerBlock, "index">[] {
  const out: Omit<CareerBlock, "index">[] = [];
  const byPage = new Map<number, Item[]>();
  items.forEach((i) => { if (!byPage.has(i.page)) byPage.set(i.page, []); byPage.get(i.page)!.push(i); });
  const RANGE = /((?:19|20)\d{2}\.\d{1,2}\.\d{1,2})\s*~\s*((?:19|20)\d{2}\.\d{1,2}\.\d{1,2})?/;
  for (const [page, its] of byPage) {
    const nums = its.filter((i) => i.x > 50 && i.x < 80 && /^\s*\d{1,4}\s*$/.test(i.s));
    for (const n of nums) {
      const part = its.find((i) => i.x >= 78 && i.x < 105 && i.y >= n.y + 3 && i.y <= n.y + 14 && RANGE.test(i.s));
      if (!part) continue;
      const m = part.s.match(RANGE)!;
      const win = its.filter((i) => i.y >= n.y + 12 && i.y <= n.y + 34);
      const project = joinText(
        win.filter((i) => i.x >= 75 && i.x < 330).map((i) => ({
          ...i,
          s: i.s.replace(new RegExp(RANGE.source, "g"), "").replace(/\(\s*[\d.]*\s*\)\s*일/g, ""),
        })),
      );
      const role = joinText(win.filter((i) => i.x >= 470));
      out.push({ page, y: n.y, start: normDate(m[1]), end: normDate(m[2] || ""), project, role });
    }
  }
  return out;
}

/** 경력증명서 PDF 줄 → 사업 블록 (증명서에 나온 순서) */
export function parseCareerBlocks(lines: Line[]): CareerBlock[] {
  const items = flatten(lines);
  const a = parseKocea(items), b = parseKeia(items);
  const raw = a.length >= b.length ? a : b;
  return raw
    .filter((r) => r.start)
    .sort((p, q) => p.page - q.page || q.y - p.y)
    .map((r, index) => ({ ...r, index }));
}

const dayNum = (d: string) => { const m = d.match(DATE); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 : NaN; };

/**
 * 등록된 경력 행들을 증명서 블록과 짝지어 순번·쪽수·책임정도를 돌려준다.
 * 1) 시작일이 같은 블록 중 사업명이 가장 비슷한 것 (종료일 같으면 가산, 차수 다르면 제외)
 * 2) 시작일이 조금 다른 경우: 사업명이 거의 같고 시작일 차이 45일 이내
 * 3) 그래도 없으면 시작일 기준으로 증명서 순서 사이에 끼워 넣음 (쪽수는 비움)
 */
export function placeEntries(entries: EntryLike[], blocks: CareerBlock[]): Placement[] {
  type Pair = { e: number; b: number; score: number };
  const pairs: Pair[] = [];
  const eInfo = entries.map((e) => ({ name: e.project_name || "", start: normDate(e.period_start), end: normDate(e.period_end_text) }));
  eInfo.forEach((e, ei) => {
    if (!e.name) return;
    const ph = phase(e.name);
    blocks.forEach((b, bi) => {
      const bp = phase(b.project);
      if (ph && bp && ph !== bp) return;
      const sim = nameSim(e.name, b.project);
      const sameEnd = !!e.end && e.end === b.end;
      if (e.start && e.start === b.start) {
        if (sim >= 0.35 || (sameEnd && sim >= 0.2)) pairs.push({ e: ei, b: bi, score: 2 + sim + (sameEnd ? 0.5 : 0) });
      } else if (sim >= 0.8) {
        const d = Math.abs(dayNum(e.start) - dayNum(b.start));
        if (d <= 45) pairs.push({ e: ei, b: bi, score: sim + (sameEnd ? 0.3 : 0) - d / 1000 });
      }
    });
  });
  pairs.sort((p, q) => q.score - p.score);
  const eUsed = new Map<number, number>();
  const bUsed = new Set<number>();
  for (const p of pairs) {
    if (eUsed.has(p.e) || bUsed.has(p.b)) continue;
    eUsed.set(p.e, p.b); bUsed.add(p.b);
  }

  // 정렬 키: 짝지어진 행 = 블록 번호, 못 찾은 행 = 시작일이 같거나 이전인 마지막 블록 뒤
  const keys = entries.map((_, ei) => {
    const bi = eUsed.get(ei);
    if (bi != null) return { k: bi, sub: 0 };
    const s = eInfo[ei].start;
    let after = -1;
    if (s) blocks.forEach((b, i) => { if (b.start && b.start <= s) after = i; });
    return { k: after + 0.5, sub: s ? dayNum(s) : Infinity };
  });
  const order = entries.map((_, i) => i).sort((a, b) => keys[a].k - keys[b].k || keys[a].sub - keys[b].sub || a - b);
  const rank = new Map<number, number>();
  order.forEach((ei, i) => rank.set(ei, i + 1));

  return entries.map((_, ei) => {
    const bi = eUsed.get(ei);
    const b = bi != null ? blocks[bi] : null;
    return { order: rank.get(ei)!, page: b ? b.page + 1 : null, role: b?.role || null, matched: !!b };
  });
}
