import { describe, expect, it } from "vitest";
import type { Line } from "@/lib/career-highlight";
import { parseCareerBlocks, placeEntries, roleFromDuties } from "@/lib/career-pdf-order";

const it_ = (str: string, x: number) => ({ str, width: str.length * 5, height: 8, transform: [1, 0, 0, 1, x, 0] });
const line = (page: number, y: number, ...items: [string, number][]): Line => ({
  page, y, items: items.map(([s, x]) => ({ ...it_(s, x), transform: [1, 0, 0, 1, x, y] })),
});

/** 건설기술인협회 경력증명서 한 칸 (시작일 줄 y 기준) */
const koceaBlock = (page: number, y: number, project: string, start: string, end: string, role = ""): Line[] => [
  line(page, y + 16, [project, 78], ["환경", 380], ["사후환경영향조사", 448]),
  line(page, y, [start, 30]),
  line(page, y - 4, ["발주처", 78], ["대기관리", 380], ["상무", 448]),
  line(page, y - 9, ["~", 51]),
  line(page, y - 18, [end, 30]),
  ...(role ? [line(page, y - 28, [role, 380])] : []),
  line(page, y - 36, ["(10일)", 37]),
];

describe("경력증명서 순서 맞추기", () => {
  it("같은 사업명이 해마다 반복돼도 참여시작일이 같은 칸에 짝지어 22년 사업이 23년 사이에 끼지 않는다", () => {
    const lines = [
      ...koceaBlock(0, 661, "별내선 1,2공구 사후환경영향조사", "2022.06.21", "2023.06.20", "*참여기술인"),
      ...koceaBlock(0, 573, "별내선 1,2공구 사후환경영향조사", "2023.07.01", "2024.06.30"),
      ...koceaBlock(1, 661, "안동복합2호기발전소건설사업환경영향평가용역", "2023.08.01", "2023.12.31", "분야별책임기술인"),
    ];
    const blocks = parseCareerBlocks(lines);
    expect(blocks.map((b) => b.start)).toEqual(["2022.06.21", "2023.07.01", "2023.08.01"]);

    const entries = [
      { project_name: "안동복합2호기발전소건설사업환경영향평가용역", period_start: "2023-08-01", period_end_text: "2023.12.31" },
      { project_name: "별내선(8호선연장) 1,2공구 사후환경영향조사", period_start: "2023-07-01", period_end_text: "2024.06.30" },
      { project_name: "별내선(8호선연장) 1,2공구 사후환경영향조사", period_start: "2022-06-21", period_end_text: "2023.06.20" },
    ];
    const placed = placeEntries(entries, blocks);
    expect(placed.map((p) => p.order)).toEqual([3, 2, 1]);
    expect(placed.map((p) => p.page)).toEqual([2, 1, 1]);
  });

  it("책임정도 칸의 참여기술인·분야별책임기술인을 읽는다", () => {
    const blocks = parseCareerBlocks([
      ...koceaBlock(0, 661, "가사업 환경영향평가", "2021.01.01", "2021.02.01", "*참여기술인"),
      ...koceaBlock(0, 573, "나사업 환경영향평가", "2021.03.01", "2021.04.01", "분야별책임기술인"),
    ]);
    expect(blocks.map((b) => b.role)).toEqual(["*참여기술인", "분야별책임기술인"]);
  });

  it("책임정도 칸이 비어 있으면 담당업무 괄호 안의 역할을 쓴다", () => {
    expect(roleFromDuties("소규모환경영향평가(분야별책임기술인)")).toBe("분야별책임기술인");
    expect(roleFromDuties("사후환경영향조사")).toBe("");
  });

  it("환경영향평가협회 경력증은 담당업무(총괄·분야별 평가자)를 책임정도로 읽는다", () => {
    const lines: Line[] = [
      line(0, 664, ["1999.01.01 ~ 2002.12.31", 85]),
      line(0, 659, ["경부선 경산~청도간 선로개량사업(초안)", 192], ["철도청", 357], ["환경영향평가", 415], ["총괄", 497]),
      line(0, 642, ["1999.03.24 ~ 1999.04.03", 86], ["가. 철도건설사업,", 191]),
      line(0, 635, ["1", 66], ["고속철도 건설사업", 190]),
      line(0, 631, ["(7)일", 123]),
    ];
    const blocks = parseCareerBlocks(lines);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ start: "1999.03.24", end: "1999.04.03", role: "총괄" });
    expect(blocks[0].project).toContain("경부선 경산~청도간 선로개량사업");
  });

  it("증명서에서 못 찾은 사업은 참여시작일 순서대로 사이에 끼우고 쪽수는 비운다", () => {
    const blocks = parseCareerBlocks([
      ...koceaBlock(0, 661, "가사업 환경영향평가", "2021.01.01", "2021.02.01"),
      ...koceaBlock(0, 573, "나사업 환경영향평가", "2022.01.01", "2022.02.01"),
    ]);
    const placed = placeEntries([
      { project_name: "나사업 환경영향평가", period_start: "2022-01-01" },
      { project_name: "증명서에없는사업", period_start: "2021-06-01" },
      { project_name: "가사업 환경영향평가", period_start: "2021-01-01" },
    ], blocks);
    expect(placed.map((p) => p.order)).toEqual([3, 2, 1]);
    expect(placed[1]).toMatchObject({ matched: false, page: null });
  });
});
