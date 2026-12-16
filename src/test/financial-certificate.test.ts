import { describe, expect, it } from "vitest";
import { compareFinancialOrder, financialSaveEntries, financialExcelFields, matchFinancialProjects, parseFinancialCertificate } from "@/lib/financial-certificate";
import type { PdfLine } from "@/lib/participant-pdf";

const line = (page: number, y: number, items: [string, number][]): PdfLine => ({ page, y, items: items.map(([str, x]) => ({ str, x, w: str.length * 5 })) });
const headers = (page: number) => line(page, 420, [["보증기간", 408], ["용역명", 640]]);
const block = (page: number, y: number, project: string, issued = "2026.12.14") => [
  line(page, y, [["202212000210101604", 220], [issued, 366], ["발주처", 600]]),
  line(page, y - 22, [["계약보증", 305], ["2022.12.16 ~ 2030.07.11", 366], [project, 529]]),
];

describe("금융거래확인원", () => {
  it("PDF 페이지 및 위에서 아래 순서를 유지하고 계약보증 시작·종료일과 발급일을 구분한다", () => {
    const result = parseFinancialCertificate([headers(1), ...block(1, 396, "두번째 사업"), headers(0), ...block(0, 396, "첫번째 사업")]);
    expect(result.map(e => e.project)).toEqual(["첫번째 사업", "두번째 사업"]);
    expect(result[0]).toMatchObject({ order: 0, page: 1, start: "2022-12-16", end: "2030-07-11", issued: "2026-12-14" });
  });
  it("PDF에만 있는 사업도 발주처·보증일을 저장하며 기존 사업 ID를 만들지 않는다", () => {
    const entries = parseFinancialCertificate([headers(0), ...block(0, 396, "PDF 전용 사업")]);
    expect(entries[0].client).toBe("발주처");
    const saved = financialSaveEntries(matchFinancialProjects([], entries));
    expect(saved).toEqual([{ id: null, ord: 0, project: "PDF 전용 사업", client: "발주처", start_date: "2022-12-16", end_date: "2030-07-11", issue_date: "2026-12-14" }]);
  });
  it("두 줄 용역명을 이어 붙이고 발주처는 사업명에 포함하지 않는다", () => {
    const result = parseFinancialCertificate([headers(0), ...block(0, 396, "환경영향평가 용역(기후"), line(0, 364, [["변화영향평가 포함)", 550]])]);
    expect(result[0].project).toBe("환경영향평가 용역(기후변화영향평가 포함)");
  });
  it("PDF에 없는 등록 사업은 착수일이 더 빨라도 맨 하단에 배치한다", () => {
    const entries = parseFinancialCertificate([headers(0), ...block(0, 396, "나 사업"), ...block(0, 340, "가 사업")]);
    const rows = [{ id: "a", project_name: "가사업", start_date: "2020-01-01" }, { id: "b", project_name: "나사업", start_date: "2023-01-01" }, { id: "c", project_name: "PDF에 없는 사업", start_date: "2010-01-01" }];
    const { matches, bottom } = matchFinancialProjects(rows, entries);
    const ordered = rows.map(r => ({ ...r, financial_pdf_order: matches.find(m => m.row.id === r.id)?.entry.order ?? null })).sort(compareFinancialOrder);
    expect(ordered.map(r => r.id)).toEqual(["b", "a", "c"]);
    expect(bottom.map(r => r.id)).toEqual(["c"]);
  });
  it("엑셀에 계약보증일과 발급일을 각각 추출하고 미등록 날짜는 비운다", () => {
    expect(financialExcelFields({ guarantee_start_date: "2022-12-16", guarantee_end_date: "2030-07-11", guarantee_issue_date: "2026-12-14" })).toEqual({ 계약보증시작일: "2022-12-16", 계약보증종료일: "2030-07-11", 보증발급일: "2026-12-14" });
    expect(financialExcelFields({})).toEqual({ 계약보증시작일: "", 계약보증종료일: "", 보증발급일: "" });
  });
  it("같은 사업의 중복 보증은 처음 등장한 순서로 반영한다", () => {
    const entries = parseFinancialCertificate([headers(0), ...block(0, 396, "가 사업"), ...block(0, 340, "가 사업")]);
    const result = matchFinancialProjects([{ id: "a", project_name: "가사업" }], entries);
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0].entry.order).toBe(0);
  });
  it("모호하게 비슷한 사업을 임의로 연결하지 않는다", () => {
    const entries = parseFinancialCertificate([headers(0), ...block(0, 396, "서울도로 환경영향평가용역 3단계")]);
    const result = matchFinancialProjects([{ id: "a", project_name: "서울도로 환경영향평가용역 1단계" }, { id: "b", project_name: "서울도로 환경영향평가용역 2단계" }], entries);
    expect(result.matches).toHaveLength(0);
    expect(result.unmatched).toHaveLength(1);
  });
});