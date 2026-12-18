import * as XLSX from "xlsx";

export type Row = { project: string; start: string; end: string };
export type Box = { page: number; x: number; y: number; w: number; h: number };
export type Line = { page: number; y: number; items: any[] };

export const norm = (s: string) =>
  String(s ?? "").replace(/[\s·ㆍ.,()\[\]{}\-_~'"“”‘’:;/\\&+㈜]/g, "").replace(/\(주\)|주식회사/g, "").toLowerCase();

export const toDate = (v: any): string => {
  if (v == null || v === "") return "";
  if (v instanceof Date) {
    // 한국 시간대에서는 엑셀 날짜가 하루 전 23시대로 읽히는 문제 → 반나절 더해 가장 가까운 날짜로 보정
    const d = new Date(v.getTime() + 12 * 3600 * 1000);
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
  }
  if (typeof v === "number") {
    const d = XLSX.SSF.parse_date_code(v);
    if (d && d.y > 1900) return `${d.y}.${String(d.m).padStart(2, "0")}.${String(d.d).padStart(2, "0")}`;
    return "";
  }
  const m = String(v).match(/((?:19|20)\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/);
  return m ? `${m[1]}.${m[2].padStart(2, "0")}.${m[3].padStart(2, "0")}` : "";
};

const DATE_RE = /^\s*(19|20)\d{2}\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*\d{1,2}/;
const PROJECT_HEAD = /사업명|용역명|공사명|프로젝트/;

/** 시트 이름에 기술자 이름이 들어간 시트만 사용 (없으면 전체) */
export function pickSheets(names: string[], person: string): string[] {
  const p = person.replace(/\s/g, "");
  if (p) {
    const hit = names.filter((n) => n.replace(/\s/g, "").includes(p));
    if (hit.length) return hit;
  }
  // 이름 시트가 없으면 '총괄/집계' 성격 시트를 제외하지 않고 모두 사용
  return names;
}

export function readWorkbook(buf: ArrayBuffer, person: string): { rows: Row[]; sheets: string[] } {
  const wb = XLSX.read(buf, { cellDates: true });
  const out: Row[] = [];
  const seen = new Set<string>();
  const push = (r: Row) => {
    const k = `${norm(r.project)}|${r.start}|${r.end}`;
    if (seen.has(k)) return;
    seen.add(k); out.push(r);
  };
  const sheets = pickSheets(wb.SheetNames, person);
  for (const sn of sheets) {
    const grid = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[sn], { header: 1, defval: "" });
    const hi = grid.slice(0, 15).findIndex((row) => row.some((c) => PROJECT_HEAD.test(String(c).replace(/\s/g, ""))));
    if (hi >= 0) {
      // 병합된 2줄 헤더(참여기간 → 착수일/준공일) 합치기
      const width = Math.max(grid[hi].length, (grid[hi + 1] || []).length);
      const head: string[] = [];
      for (let i = 0; i < width; i++) head.push((String(grid[hi][i] ?? "") + String(grid[hi + 1]?.[i] ?? "")).replace(/\s/g, ""));
      const col = (re: RegExp) => head.findIndex((h) => re.test(h));
      const cp = col(PROJECT_HEAD);
      const cs = col(/착수|시작|From/i), ce = col(/준공|종료|완료|To/i), cperiod = col(/참여기간|기간/);
      let last = "";
      for (const row of grid.slice(hi + 1)) {
        let project = String(row[cp] ?? "").trim();
        let start = cs >= 0 ? toDate(row[cs]) : "", end = ce >= 0 ? toDate(row[ce]) : "";
        if (!start && cperiod >= 0) {
          const v = row[cperiod];
          if (v instanceof Date) start = toDate(v);
          else {
            const ds = String(v).match(/(19|20)\d{2}\D*\d{1,2}\D*\d{1,2}/g) || [];
            start = toDate(ds[0] || ""); end = end || toDate(ds[1] || "");
          }
        }
        if (/^(계|합계|소계|총계)$/.test(project.replace(/\s/g, ""))) { last = ""; continue; }
        // 사업명이 빈 줄 = 위 사업의 추가 참여기간
        if (!project && start && last) project = last;
        if (!project || norm(project).length < 4) continue;
        last = project;
        push({ project, start, end });
      }
      continue;
    }
    // 헤더 없는 시트: 날짜 셀 + 가장 긴 한글 텍스트를 사업명으로 추정
    for (const row of grid) {
      const dates: string[] = [];
      let project = "";
      for (const c of row) {
        if (c instanceof Date || (typeof c === "string" && DATE_RE.test(c))) { const d = toDate(c); if (d) dates.push(d); continue; }
        const s = String(c ?? "").trim();
        if (/[가-힣]/.test(s) && s.length >= 6 && s.length > project.length && !/^\(?[주자]\)/.test(s)) project = s;
      }
      if (!dates.length || !project) continue;
      push({ project, start: dates[0], end: dates[1] || "" });
    }
  }
  return { rows: out, sheets };
}

export async function extractLines(pdfjs: any, bytes: ArrayBuffer): Promise<Line[]> {
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
  const lines: Line[] = [];
  for (let pi = 1; pi <= pdf.numPages; pi++) {
    const page = await pdf.getPage(pi);
    const tc = await page.getTextContent();
    const pageLines: Line[] = [];
    for (const it of tc.items as any[]) {
      if (typeof it.str !== "string" || !it.str.trim()) continue;
      const y = it.transform[5];
      const l = pageLines.find((l) => Math.abs(l.y - y) < 3);
      if (l) l.items.push(it); else pageLines.push({ page: pi - 1, y, items: [it] });
    }
    pageLines.forEach((l) => l.items.sort((a, b) => a.transform[4] - b.transform[4]));
    lines.push(...pageLines);
  }
  return lines;
}

/** 첫 페이지의 한글 '성명' 또는 영문 'Name' 표기에서 이름 탐색 */
export function detectName(lines: Line[]): string {
  const firstPage = lines.filter((l) => l.page === 0).sort((a, b) => b.y - a.y);
  for (const l of firstPage) {
    const t = l.items.map((i) => i.str).join(" ");
    const m = t.match(/성\s*명\s*(?:\(\s*한\s*글\s*\))?\s*[:：]?\s*([가-힣]{2,5})/) ||
      t.match(/\bName\s*[:：]\s*([가-힣]{2,5})/i);
    if (m) return m[1];
  }
  // 표 안에서 '성명'과 이름이 서로 다른 줄로 추출되는 양식 지원
  const label = firstPage.find((l) => /성\s*명/.test(l.items.map((i) => i.str).join("")));
  if (label) {
    const labelX = Math.min(...label.items.map((i) => i.transform[4]));
    const nearby = firstPage
      .filter((l) => Math.abs(l.y - label.y) < 14)
      .flatMap((l) => l.items)
      .filter((i) => i.transform[4] > labelX)
      .sort((a, b) => a.transform[4] - b.transform[4]);
    for (const item of nearby) {
      const m = String(item.str).match(/^\s*([가-힣]{2,5})\s*$/);
      if (m && !/^(성명|인적사항|생년월일)$/.test(m[1])) return m[1];
    }
  }
  return "";
}

const lineText = (l: Line) => norm(l.items.map((i) => i.str).join(""));
/** 줄 안의 날짜들을 yyyy.mm.dd로 통일 (2016.5.4 / 2016-05-04 / 2016년 5월 4일 / 16.05.04 모두 인식) */
const lineDates = (l: Line): string[] => {
  const t = l.items.map((i) => i.str).join("");
  const out: string[] = [];
  for (const m of t.matchAll(/((?:19|20)?\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/g)) {
    let y = m[1]; if (y.length === 2) y = (Number(y) > 50 ? "19" : "20") + y;
    out.push(`${y}.${m[2].padStart(2, "0")}.${m[3].padStart(2, "0")}`);
  }
  return out;
};
const hasDate = (l: Line, d: string) => !!d && (lineDates(l).includes(d) || lineText(l).includes(norm(d)));

const bigrams = (s: string) => { const r = new Set<string>(); for (let i = 0; i < s.length - 1; i++) r.add(s.slice(i, i + 2)); return r; };
/** Dice 유사도 (띄어쓰기·부호 무시, 오타 일부 허용) */
const dice = (a: Set<string>, b: Set<string>) => {
  if (!a.size || !b.size) return 0;
  let n = 0; a.forEach((x) => { if (b.has(x)) n++; });
  return (2 * n) / (a.size + b.size);
};

const itemBox = (line: Line, it: any): Box => {
  const h = it.height || Math.abs(it.transform[3]) || 9;
  return { page: line.page, x: it.transform[4] - 1, y: line.y - h * 0.25, w: it.width + 2, h: h * 1.35 };
};

/** 사업명 끝의 차수 (예: (1차), 2차분, 제3차) — 없으면 "" */
export const phaseOf = (s: string): string => {
  const m = [...norm(s).matchAll(/(\d+)차(?!년)/g)];
  return m.length ? String(Number(m[m.length - 1][1])) : "";
};

const ws = (s: string) => String(s ?? "").replace(/\s/g, "");

const lev = (a: string, b: string, max: number) => {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let mn = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      mn = Math.min(mn, cur[j]);
    }
    if (mn > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
};

type Segment = { line: Line; items: any[]; x: number; right: number; h: number };
type Span = { boxes: Box[]; text: string; distance: number };

/** 같은 줄의 다른 표 칸은 분리하고, 같은 칸에서 줄바꿈된 글자만 연결한다. */
function projectSpans(lines: Line[], target: string, row: Row): Span[] {
  const segments: Segment[] = [];
  for (const line of lines) {
    const ordered = [...line.items].sort((a, b) => a.transform[4] - b.transform[4]);
    let items: any[] = [];
    const flush = () => {
      if (!items.length) return;
      segments.push({ line, items, x: items[0].transform[4],
        right: Math.max(...items.map((it) => it.transform[4] + it.width)),
        h: Math.max(...items.map((it) => it.height || Math.abs(it.transform[3]) || 9)) });
      items = [];
    };
    for (const it of ordered) {
      const prev = items[items.length - 1];
      if (prev && it.transform[4] - (prev.transform[4] + prev.width) > (prev.height || Math.abs(prev.transform[3]) || 9) * 1.2) flush();
      items.push(it);
    }
    flush();
  }
  segments.sort((a, b) => a.line.page - b.line.page || b.line.y - a.line.y || a.x - b.x);
  const spans: Span[] = [];
  const MAX = 2;
  for (const origin of segments) {
    const nextSegments = (current: Segment) => {
      const candidates = segments.filter((next) => {
        const dy = current.line.y - next.line.y;
        if (next.line.page !== origin.line.page || dy < 3 || dy > Math.max(current.h, next.h) * 2.5 + 3) return false;
        const overlap = Math.min(origin.right, next.right) - Math.max(origin.x, next.x);
        return Math.abs(origin.x - next.x) <= Math.max(origin.h, next.h) * 1.5 ||
          overlap >= Math.min(origin.right - origin.x, next.right - next.x) * 0.6;
      });
      // 중간 줄을 건너뛰어 다른 사업과 붙이지 않는다.
      const nearest = Math.max(...candidates.map((next) => next.line.y));
      return candidates.filter((next) => Math.abs(next.line.y - nearest) < 3 &&
        (!row.start || !lineDates(next.line).some((d) => d !== row.start && d !== row.end)));
    };
    for (let start = 0; start < origin.items.length; start++) {
      const visit = (segment: Segment, offset: number, text: string, boxes: Box[], depth: number) => {
        for (let j = offset; j < segment.items.length; j++) {
          const it = segment.items[j];
          text += ws(it.str);
          boxes = [...boxes, itemBox(segment.line, it)];
          if (text.length > target.length + MAX) return;
          if (text.length >= target.length - MAX) {
            const distance = lev(text, target, MAX);
            const ph = phaseOf(target), actualPhase = phaseOf(text);
            if (distance <= MAX && !(ph && actualPhase && ph !== actualPhase)) spans.push({ boxes, text, distance });
          }
        }
        if (depth >= 6 || text.length >= target.length + MAX) return;
        // 사업명 앞부분과 일치할 때만 이어서 탐색해 다른 칸이나 사업과 합치지 않는다.
        const prefixMatch = Array.from({ length: MAX * 2 + 1 }, (_, i) => text.length - MAX + i)
          .some((len) => len > 0 && len <= target.length && lev(text, target.slice(0, len), MAX) <= MAX);
        if (!prefixMatch) return;
        for (const next of nextSegments(segment)) visit(next, 0, text, boxes, depth + 1);
      };
      visit(origin, start, "", [], 1);
    }
  }
  return spans.sort((a, b) => a.distance - b.distance);
}

export type Hit = { boxes: Box[]; key: string; row: number };

/** 착수일 주변의 같은 표 칸에서 사업명(여러 줄 포함)을 찾는다 — 엑셀 1행당 최대 1곳 */
export function matchRows(lines: Line[], rows: Row[]): Hit[] {
  const byPage = new Map<number, Line[]>();
  lines.forEach((l) => { if (!byPage.has(l.page)) byPage.set(l.page, []); byPage.get(l.page)!.push(l); });
  const used = new Set<string>();
  const hits: Hit[] = [];
  for (const [ri, r] of rows.entries()) {
    const t = ws(r.project);
    if (t.length < 2) continue;
    const tryLines = (cands: Line[]) => {
      for (const span of projectSpans(cands, t, r)) {
        const b = span.boxes;
        const key = `${b[0].page}|${Math.round(b[0].y)}|${Math.round(b[0].x)}`;
        if (used.has(key)) continue;
        used.add(key); hits.push({ boxes: b, key, row: ri }); return true;
      }
      return false;
    };
    if (r.start) {
      for (const dl of lines) {
        if (!hasDate(dl, r.start)) continue;
        // 준공일까지 확인 (같은 줄 또는 바로 아래)
        if (r.end && !byPage.get(dl.page)!.some((l) => (l === dl || (l.y < dl.y + 2 && dl.y - l.y < 45)) && hasDate(l, r.end))) continue;
        const pageLines = byPage.get(dl.page)!;
        const boundaries = pageLines.filter((l) => lineDates(l).some((d) => d !== r.start && d !== r.end));
        const cand = pageLines.filter((l) => l.y - dl.y > -32 && l.y - dl.y < 85 &&
          !boundaries.some((other) => other !== l && other.y > Math.min(l.y, dl.y) && other.y < Math.max(l.y, dl.y)) &&
          !lineDates(l).some((d) => d !== r.start && d !== r.end)).sort((a, b) => a.y - b.y);
        if (tryLines(cand)) break;
      }
    } else tryLines(lines);
  }
  return hits;
}
