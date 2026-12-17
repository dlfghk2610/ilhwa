import { describe, expect, it } from "vitest";
import { matchRows, type Line, type Row } from "@/lib/career-highlight";

const line = (y: number, parts: [string, number][], page = 0): Line => ({ page, y,
  items: parts.map(([str, x]) => ({ str, width: str.length * 5, height: 9, transform: [1, 0, 0, 1, x, y] })) });
const row: Row = { project: "무주 설천-무풍 도로시설개량공사 사후환경영향조사용역", start: "2023.01.01", end: "2023.12.31" };
const dates = [line(500, [[row.start, 20]]), line(482, [[row.end, 20]])];

describe("경력증명서 줄바꿈 형광펜", () => {
  it("두 줄 사업명을 연결하고 두 줄의 원래 글자 위치를 표시한다", () => {
    const hits = matchRows([line(520, [["무주 설천-무풍 도로시설개량공사", 100], ["발주처", 400]]),
      line(506, [["사후환경영향조사용역", 100], ["담당업무", 400]]), ...dates], [row]);
    expect(hits).toHaveLength(1);
    expect(hits[0].boxes).toHaveLength(2);
    expect(hits[0].boxes.map((b) => b.x)).toEqual([99, 99]);
    expect(hits[0].boxes[0].y).toBeGreaterThan(hits[0].boxes[1].y);
  });
  it("단어 중간에서 끊긴 세 줄 사업명과 조각난 PDF 글자를 인식한다", () => {
    const hits = matchRows([line(544, [["무주 설천-무풍", 100], [" 도로시설", 145]]),
      line(530, [["개량공사 사후환경영", 100]]), line(516, [["향조사용역", 100]]), ...dates], [row]);
    expect(hits).toHaveLength(1);
    expect(new Set(hits[0].boxes.map((b) => b.y)).size).toBe(3);
  });
  it("사업명의 마지막 두 글자만 다음 줄에 있어도 누락 없이 표시한다", () => {
    const hits = matchRows([line(520, [[row.project.slice(0, -2), 100]]),
      line(506, [[row.project.slice(-2), 100]]), ...dates], [row]);
    expect(hits).toHaveLength(1);
    expect(hits[0].boxes).toHaveLength(2);
  });
  it("착수일 아래로 이어지는 사업명도 인식한다", () => {
    const hits = matchRows([line(500, [[row.start, 20], ["무주 설천-무풍 도로시설개량공사", 100]]),
      line(486, [["사후환경영향조사용역", 100]]), line(482, [[row.end, 20]])], [row]);
    expect(hits).toHaveLength(1);
    expect(hits[0].boxes).toHaveLength(2);
  });
  it("한 줄 사업명의 기존 날짜 비교와 표시도 유지한다", () => {
    expect(matchRows([line(516, [[row.project, 100]]), ...dates], [row])).toHaveLength(1);
    expect(matchRows([line(516, [[row.project, 100]]), ...dates], [{ ...row, start: "2024.01.01" }])).toEqual([]);
  });
  it("서로 다른 칸이나 페이지에 있는 글자는 합치지 않는다", () => {
    expect(matchRows([line(520, [["무주 설천-무풍 도로시설개량공사", 100]]),
      line(506, [["사후환경영향조사용역", 400]]), ...dates], [row])).toEqual([]);
    expect(matchRows([line(520, [["무주 설천-무풍 도로시설개량공사", 100]]),
      line(506, [["사후환경영향조사용역", 100]], 1), ...dates], [row])).toEqual([]);
  });
  it("중간 줄이나 다른 사업의 날짜를 건너뛰어 붙이지 않는다", () => {
    expect(matchRows([line(534, [["무주 설천-무풍 도로시설개량공사", 100]]),
      line(520, [["다른 사업명", 100]]), line(506, [["사후환경영향조사용역", 100]]), ...dates], [row])).toEqual([]);
    expect(matchRows([line(530, [["무주 설천-무풍 도로시설개량공사", 100]]),
      line(516, [["2022.01.01", 20], ["사후환경영향조사용역", 100]]), ...dates], [row])).toEqual([]);
  });
  it("다음 줄의 차수도 비교해 1차와 2차를 혼동하지 않는다", () => {
    const lines = [line(520, [[row.project, 100]]), line(506, [["(2차)", 100]]), ...dates];
    expect(matchRows(lines, [{ ...row, project: row.project + "(1차)" }])).toEqual([]);
    expect(matchRows(lines, [{ ...row, project: row.project + "(2차)" }])[0].boxes).toHaveLength(2);
  });
  it("날짜 없는 엑셀도 줄바꿈을 인식하고 경력·실적이 동일한 위치를 사용한다", () => {
    const lines = [line(520, [["무주 설천-무풍 도로시설개량공사", 100]]), line(506, [["사후환경영향조사용역", 100]])];
    const career = matchRows(lines, [{ ...row, start: "", end: "" }]);
    expect(career).toHaveLength(1);
    expect(matchRows(lines, [{ ...row, start: "", end: "" }])).toEqual(career);
  });
});