import { describe, expect, it } from "vitest";
import { availabilityIds, matchAvailabilityOrder, moveProjectOrder, orderedProjects, parseAvailabilityOrder, projectSequence } from "@/lib/availability-order";
import type { PdfLine } from "@/lib/participant-pdf";
const l = (page: number, y: number, ...parts: [string, number][]): PdfLine => ({ page, y, items: parts.map(([str,x]) => ({ str,x,w:str.length*5 })) });
describe("여유도 순번", () => {
  it("가까운 줄이 하나로 묶여도 원래 위아래 글자 순서를 유지한다", () => {
    const entries = parseAvailabilityOrder([l(2,740,["사업명",250]),l(2,612,["1",67]),
      {page:2,y:640,items:[{x:186,y:636.2,w:100,str:"공장부지 조성 용역"},{x:195,y:640,w:100,str:"경기도 화성시"}]}]);
    expect(entries[0].project).toBe("경기도 화성시공장부지 조성 용역");
  });
  it("PDF의 여러 줄 사업명을 합치고 쪽·위에서 아래 순서를 유지한다", () => {
    const entries = parseAvailabilityOrder([
      l(3,740,["사업명",250]),l(3,600,["8",67]),l(3,625,["다사업 환경영향평가",195]),
      l(2,740,["사업명",250]),l(2,612,["1",67]),l(2,640,["가사업 도로개설공사",195],["발주처",340]),l(2,631,["사후환경영향조사용역",195]),
      l(2,520,["2",67]),l(2,548,["나사업 환경영향평가",195]),l(2,500,["용역개요는 사업명이 아님",195]),
    ]);
    expect(entries.map(e => e.project)).toEqual(["가사업 도로개설공사사후환경영향조사용역","나사업 환경영향평가","다사업 환경영향평가"]);
    expect(entries.map(e => e.order)).toEqual([1,2,3]);
  });
  const rows = [ {id:"a",project_name:"가사업 환경영향평가",start_date:"2025-01-01"}, {id:"b",project_name:"나사업 환경영향평가",start_date:"2024-01-01"}, {id:"c",project_name:"다사업 도로용역",start_date:"2026-01-01"} ];
  it("PDF 일치 사업부터 배치하고 미일치 등록 사업을 하단에 둔다", () => {
    const result = matchAvailabilityOrder(rows,[{order:1,project:rows[2].project_name,page:3},{order:2,project:rows[0].project_name,page:3},{order:3,project:"미등록 독립사업",page:4}]);
    expect(availabilityIds(result)).toEqual(["c","a","b"]);
    expect(result.unmatched).toHaveLength(1);
  });
  it("동명이거나 비슷한 후보가 여러 개면 자동 연결하지 않는다", () => {
    const result = matchAvailabilityOrder([rows[0],{...rows[0],id:"d"}],[{order:1,project:rows[0].project_name,page:3}]);
    expect(result.matches).toEqual([]);
  });
  it("직접 순번을 수정하면 삽입 이동하고 기존 순번을 재배치한다", () => {
    expect(moveProjectOrder(["a","b","c"],"c",1)).toEqual(["c","a","b"]);
    expect(moveProjectOrder(["a","b","c"],"a",3)).toEqual(["b","c","a"]);
  });
  it.each([0,4,1.5,NaN])("잘못된 순번 %s를 저장하지 않는다", n => {
    expect(() => moveProjectOrder(["a","b","c"],"a",n)).toThrow();
  });
  it("화면·엑셀·PDF가 사용할 동일 정렬과 제외된 사업의 순번을 보존한다", () => {
    const sorted = orderedProjects(rows,["c","a","b"]);
    expect(sorted.map(r=>r.id)).toEqual(["c","a","b"]);
    expect(sorted.filter(r=>r.id!=="a").map(r=>projectSequence(sorted.map(x=>x.id),r.id))).toEqual([1,3]);
    expect(rows.map(r=>r.id)).toEqual(["a","b","c"]);
  });
});