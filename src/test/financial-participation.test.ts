import { describe, expect, it } from "vitest";
import { financialParticipation, financialTechnicianColumns } from "@/lib/financial-participation";

const row = { participants: [{ name: "김만호", start_date: "2026-01-01" }] };
describe("금융거래확인원 기술자별 참여 표시", () => {
  it("참여중은 Y, 미참여는 공란이며 기술자별 이름 열을 만든다", () => {
    expect(financialTechnicianColumns(row, ["김만호", "이기술"], "2026-12-21")).toEqual({ 김만호: "Y", 이기술: "" });
  });
  it("참여 시작 전, 종료일 이후 및 참여 제외는 공란", () => {
    expect(financialParticipation(row, "김만호", "2025-12-31")).toBe("");
    expect(financialParticipation({ participants: [{ name: "김만호", end_date: "2026-12-21" }] }, "김만호", "2026-12-21")).toBe("");
    expect(financialParticipation({ participants: [{ name: "김만호", excluded: true }] }, "김만호", "2026-12-21")).toBe("");
  });
  it("정확히 3개월부터 중지중 참여자는 N, 그 전은 Y", () => {
    const suspended = { ...row, suspensions: [{ suspension_date: "2026-09-21" }] };
    expect(financialParticipation(suspended, "김만호", "2026-12-20")).toBe("Y");
    expect(financialParticipation(suspended, "김만호", "2026-12-21")).toBe("N");
    expect(financialParticipation(suspended, "이기술", "2026-12-21")).toBe("");
  });
  it("재개되면 Y, 기준일 이후 재개 예정이면 N", () => {
    const suspended = { ...row, suspensions: [{ suspension_date: "2026-08-01", resume_date: "2026-12-21" }] };
    expect(financialParticipation(suspended, "김만호", "2026-12-20")).toBe("N");
    expect(financialParticipation(suspended, "김만호", "2026-12-21")).toBe("Y");
  });
  it("협의완료부터 N이며 미래 협의일은 Y", () => {
    expect(financialParticipation({ ...row, agreement_date: "2026-12-21" }, "김만호", "2026-12-21")).toBe("N");
    expect(financialParticipation({ ...row, agreement_date: "2026-12-22" }, "김만호", "2026-12-21")).toBe("Y");
  });
  it("PDF 전용 사업은 공란이고 구형 중지일도 반영한다", () => {
    expect(financialParticipation({ ...row, pdf_only: true }, "김만호", "2026-12-21")).toBe("");
    expect(financialParticipation({ ...row, suspension_date: "2026-09-21" }, "김만호", "2026-12-21")).toBe("N");
  });
});