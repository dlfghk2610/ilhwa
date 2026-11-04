// PQ 개인별 경력관리 계산 로직

export const ENV_CATEGORIES = [
  "환경영향평가",
  "사전환경성검토",
  "소규모환경영향평가",
  "전략환경영향평가",
  "사후환경영향조사",
];

export type EvalGroup = "환경" | "기타";
export type CalcStandard = "건설기술인협회" | "환경영향평가"; // 계산 기준 타입 추가

// 사업명에 포함되면 평가구분을 "환경"으로 간주하는 키워드
export const ENV_PROJECT_KEYWORDS = [
  "환경영향평가",
  "전략환경영향평가",
  "소규모환경영향평가",
  "사후환경영향조사",
  "사후환경조사",
  "사전환경성검토서",
  "사전환경성검토",
];

export const projectNameIsEnv = (projectName?: string | null): boolean => {
  const v = (projectName || "").trim();
  if (!v) return false;
  return ENV_PROJECT_KEYWORDS.some((k) => v.includes(k));
};

export const classifyEval = (raw?: string | null, projectName?: string | null): EvalGroup => {
  const v = (raw || "").trim();
  if (ENV_CATEGORIES.some((c) => v.includes(c))) return "환경";
  if (projectNameIsEnv(projectName)) return "환경";
  return "기타";
};

export const evalWeight = (g: EvalGroup): number => (g === "환경" ? 1.0 : 0.6);

export const isWorkingNow = (periodEnd?: string | null): boolean => {
  if (!periodEnd) return true;
  const t = String(periodEnd).replace(/\s/g, "");
  return /근무중|재직중|현재|진행중/.test(t);
};

// "YYYY-MM-DD" 또는 "YYYY.MM.DD" → Date | null
export const parseDate = (s?: string | null): Date | null => {
  if (!s) return null;
  const t = String(s).replace(/\./g, "-").replace(/\//g, "-").trim();
  if (!/^\d{4}-\d{1,2}-\d{1,2}$/.test(t)) return null;
  const [y, m, d] = t.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return isNaN(dt.getTime()) ? null : dt;
};

export const dateDiffDaysInclusive = (a?: string | null, b?: string | null): number => {
  const s = parseDate(a);
  const e = parseDate(b);
  if (!s || !e) return 0;
  return Math.max(0, Math.round((e.getTime() - s.getTime()) / 86400000) + 1);
};

export const daysToYearMonth = (days: number): string => {
  const d = Math.max(0, Math.round(days));
  const y = Math.floor(d / 365);
  const m = Math.floor((d % 365) / 30);
  return `${y}년 ${m}개월`;
};

// [개선] 발주처명 기반 민간/공공 판독 로직 (AI 휴리스틱)
//   판독 우선순위:
//     1) 강한 공공 오버라이드(시청·도청·정부부처·청·선거관리위원회 등) → 관공서
//     2) 회사 법인격 마커((주)/㈜/주식회사 등) → 민간
//     3) 명시적 민간 키워드(대학교/병원/재단법인/(재)/이엔씨/이앤씨/전자/재개발/위원회/조합 등) → 민간
//     4) 행정구역(시/군/구/도/읍/면/동/리) 토큰 → 관공서
//     5) 일반 공공 키워드(공사/공단/공기업/연구원 등, 단 회사형 접미 제외) → 관공서
//     6) 2~4자 한글 단독 → 민간 (개인 이름 추정)
//     7) 기본값 → 민간
export const isPrivateClient = (clientName?: string | null): boolean => {
  if (!clientName) return false;
  const raw = clientName.trim();
  if (!raw) return false;
  // 공백·전각/반각 괄호 정규화
  const name = raw
    .replace(/\s/g, "")
    .replace(/[（(]/g, "(")
    .replace(/[）)]/g, ")");

  // 1) 강한 공공 오버라이드 — 회사 마커보다 먼저
  if (/시청|도청|군청|구청|읍사무소|면사무소|동사무소|주민센터|행정복지센터|환경부|국토교통부|산업통상자원부|보건복지부|농림축산식품부|해양수산부|문화체육관광부|교육부|과학기술정보통신부|외교부|통일부|법무부|국방부|행정안전부|기획재정부|여성가족부|중소벤처기업부|국세청|관세청|특허청|병무청|조달청|통계청|검찰청|감사원|국회|법원|선거관리위원회|국가정보원|경찰청|소방청|기상청|문화재청|산림청|농촌진흥청|재정관리단|수도사업소|종합건설사업소|건설사업소|상수도사업소|하수도사업소|치수사업소|도로사업소|건설관리사업소|도시관리사업소|시설관리사업소|토지관리사업소|환경사업소|해양수산청|지방해양수산청|지방국토관리청|국토관리청|유역환경청|지방환경청|홍수통제소|기상지청|보훈처|국가보훈처|문화재연구소|국립공원/.test(name)) return false;
  // 군대 관련 모두 관공서
  if (/국군|군수사령부|방위사업청|병참|보충대|훈련소|군병원|군악대|국방시설|국방과학|군수지원|기지사령부|함대|비행단|사령부|군단|사단|여단|연대|대대|중대|소대|공군|육군|해군|해병대|특전사|헌병대|정비창|군수처|보병|기갑|포병|공병|통신단|수송단|항공단|군수단|보급창|탄약창|예비군|향토사단|미사일사령부|특수전사령부|작전사령부|군수사|교육사|동원사|군수학교|육군사관학교|해군사관학교|공군사관학교|국방대학교|국군병원|국군수도병원|제[0-9]+(군단|사단|여단|연대|대대|함대|비행단|기지|군|사령부)/.test(name)) return false;
  // 한국토지주택공사/수자원공사/도로공사/철도공사/공항공사 등 명확한 공기업 (과거 명칭 포함)
  if (/한국토지주택|대한주택공사|대한주택|한국토지공사|주택도시보증|수자원공사|도로공사|철도공사|공항공사|한국전력|한국가스|한국수력|한국철도|한국농어촌|농어촌공사|한국환경공단|환경관리공단|한국산업단지|한국감정원|한국부동산원|한국교통안전|교통안전공단|한국시설안전|시설안전공단|건설기술연구원|한국건설기술/.test(name)) return false;
  // 건설기술 진흥법 시행령 §3 — 발주청에 해당하는 시행자/공사 (전기·항만·신항만·새만금·발전 등)
  if (/인천국제공항|인천항만|부산항만|울산항만|여수광양항만|평택지방해양수산|신항만건설|새만금개발|남동발전|남부발전|동서발전|서부발전|중부발전|한국수력원자력|한전KDN|한전KPS|한국전력기술|한국지역난방|한국석유공사|한국가스기술|한국광해광업|한국광물자원|한국에너지공단|국가철도공단|한국공항공사/.test(name)) return false;
  // 출연기관·위탁사업 시행자 키워드 (국가/지자체/공기업 출연·위탁)
  if (/출연기관|출연연구|국가출연|지방출연|공공기관위탁|위탁사업시행자/.test(name)) return false;
  // 띄어쓰기 없는 행정구역 결합 (예: 강원특별자치도춘천시, 경기도수원시, 서울특별시강남구)
  if (/(특별시|광역시|특별자치시|특별자치도|[가-힣]{1,3}도)[가-힣]{1,6}(시|군|구)/.test(name)) return false;
  if (/^[가-힣]{1,4}(시|군|구|도)[가-힣]{1,6}(과|국|실|부|처|청|소|단|원|관)/.test(name)) return false;

  // 2) 회사 법인격 마커 → 무조건 민간
  if (/\(주\)|\(유\)|\(합\)|\(재\)|\(사\)|\(학\)|\(의\)|㈜|㈔|㈐|㈒|㈕|주식회사|유한회사|유한책임회사|합자회사|합명회사|협동조합|영농조합법인|영어조합법인/.test(name)) return true;
  if (/Co\.,?Ltd|Corporation|Corp\.|Inc\.|LLC|Ltd\./i.test(name)) return true;

  // 3) 명시적 민간 키워드 (확장)
  //   - 학교/의료/아파트/조합/엔지니어링/법인 등
  //   - 회사형 접미: 이엔씨/이앤씨/ENC/E&C/전자/전기/산업/건설/개발/기술/엔지니어링/디자인/소프트/시스템/네트웍/네트워크/텔레콤/물산/상사/홀딩스/그룹/파트너스/컨소시엄
  //   - 재단법인/(재)/사단법인/(사)/학교법인/의료법인
  //   - 재개발/재건축/조합/위원회(공공 위원회는 위 1단계에서 이미 처리)
  if (/대학교|대학원|대학|학원|병원|의원|치과|한의원|요양원|요양병원|아파트|입주자대표|재건축|재개발|조합|엔지니어링|이엔씨|이앤씨|건축사사무소|건축사|기술사사무소|컨설팅|컨설턴트|로펌|법무법인|회계법인|세무법인|특허법인|감정평가법인|연합회|협회|단체|재단법인|사단법인|학교법인|의료법인|위원회/.test(name)) return true;
  if (/E&C|ENC/i.test(name)) return true;
  // 회사형 접미사로 끝나는 경우 (한글 2자 이상 + 접미)
  if (/[가-힣A-Za-z0-9]{2,}(이엔씨|이앤씨|전자|전기|산업|건설|개발|기술|디자인|소프트|시스템|네트웍|네트워크|텔레콤|물산|상사|홀딩스|그룹|파트너스|컴퍼니|컴퍼니스|코퍼레이션)$/.test(name)) return true;

  // 4) 행정구역 토큰 → 관공서
  const tokens = raw.split(/\s+/).filter(Boolean);
  const adminTokenRe = /^[가-힣]{1,6}(특별시|광역시|특별자치시|특별자치도|시|군|구|도|읍|면|동|리)$/;
  if (tokens.some((t) => adminTokenRe.test(t))) return false;
  if (/^[가-힣]{2,8}(특별시|광역시|특별자치시|특별자치도)$/.test(name)) return false;
  if (/^[가-힣]{2,8}(시청|도청|군청|구청)$/.test(name)) return false;
  if (/^[가-힣]{2,8}(시|군|구|도)$/.test(name)) return false;

  // 5) 일반 공공 키워드
  //   주의: "공사"는 명사 끝일 때만 공기업으로 본다. "기술개발공사"처럼 회사명에 포함된 케이스를 줄이기 위해
  //   "공사"는 토큰 단독 또는 명확한 공기업 패턴(앞 3단계)에서 처리하고, 여기서는 제외한다.
  if (/청사|국토관리|환경관리|환경청|국립|공립|공단|본부|관리소|관리공단|관리원|연구원|연구소|진흥원|진흥공단|개발원|군부대|사단|여단|부대|정부|교육청|교육지원청|보건소|소방서/.test(name)) return false;

  // 6) 개인 이름 추정
  if (/^[가-힣]{2,4}$/.test(name)) return true;

  // 7) 기본값 → 민간
  return true;
};

export type CareerEntry = {
  id: string;
  technician_id: string;
  project_name?: string | null;
  client?: string | null;
  service_field?: string | null;
  specialty?: string | null;
  duties?: string | null;
  evaluation_category?: string | null;
  participation_company?: string | null;
  participation_position?: string | null;
  responsibility?: string | null; // 책임정도 (참여기술인·분야별책임기술인 등)
  period_start?: string | null;
  period_end_text?: string | null;
  recognized_days?: number | null;
  notes?: string | null;
  manual_private_override?: boolean | null; // null=자동, true=강제 민간, false=강제 비민간
};

// 발주청(공공) 여부의 최종 판정: 수기 override가 있으면 우선 적용
export const effectiveIsPrivate = (entry: CareerEntry): boolean => {
  if (entry.manual_private_override === true) return true;
  if (entry.manual_private_override === false) return false;
  return isPrivateClient(entry.client);
};

export type RecognitionRow = {
  entry: CareerEntry;
  evalGroup: EvalGroup;
  weight: number;
  recognizedDays: number; 
  convertedDays: number; 
  isPrivate: boolean; // 화면에 표시하기 위해 추가
  envByProject: boolean; // 평가구분이 아닌 사업명으로 환경 판정된 경우 true
};

// [수정됨] 파라미터에 excludePrivate (민간제외 여부) 추가
export const computeRecognition = (
  entry: CareerEntry,
  techSpecialty?: string | null,
  excludePrivate: boolean = false
): RecognitionRow => {
  const rawCat = (entry.evaluation_category || "").trim();
  const catIsEnv = ENV_CATEGORIES.some((c) => rawCat.includes(c));
  const evalGroup = classifyEval(entry.evaluation_category, entry.project_name);
  const envByProject = evalGroup === "환경" && !catIsEnv;
  const weight = evalWeight(evalGroup);
  const working = isWorkingNow(entry.period_end_text);
  const specialtyMatch =
    !!techSpecialty &&
    !!entry.specialty &&
    entry.specialty.trim() === techSpecialty.trim();
  
  const isPrivate = effectiveIsPrivate(entry);

  // 민간 제외가 체크되어 있고, 해당 발주처가 민간이면 인정일을 0으로 처리
  if (excludePrivate && isPrivate) {
    return {
      entry,
      evalGroup,
      weight,
      recognizedDays: 0,
      convertedDays: 0,
      isPrivate,
      envByProject,
    };
  }

  const base = working || !specialtyMatch ? 0 : Number(entry.recognized_days || 0);
  return {
    entry,
    evalGroup,
    weight,
    recognizedDays: base,
    convertedDays: +(base * weight).toFixed(2),
    isPrivate,
    envByProject,
  };
};

export type OverlapItem = {
  row: RecognitionRow;
  start: Date;
  end: Date;
  participationDays: number;
};

export type ShiftItem = {
  row: RecognitionRow;
  origStart: Date;
  origEnd: Date;
  adjStart: Date;
  adjEnd: Date;
  participationDays: number;
  convertedDays: number;
};

export const computeShifted = (rows: RecognitionRow[]): ShiftItem[] => {
  const parsed = rows
    .map((r) => {
      const s = parseDate(r.entry.period_start);
      const e = parseDate(r.entry.period_end_text);
      if (!s || !e) return null;
      return { r, s, e };
    })
    .filter((x): x is { r: RecognitionRow; s: Date; e: Date } => x !== null)
    .sort((a, b) => a.s.getTime() - b.s.getTime());

  const out: ShiftItem[] = [];
  let prevEnd: Date | null = null;
  for (const { r, s, e } of parsed) {
    let adjStart = s;
    if (prevEnd && s.getTime() <= prevEnd.getTime()) {
      adjStart = new Date(prevEnd.getTime() + 86400000);
    }
    const days = Math.max(0, Math.round((e.getTime() - adjStart.getTime()) / 86400000) + 1);
    out.push({
      row: r,
      origStart: s,
      origEnd: e,
      adjStart,
      adjEnd: e,
      participationDays: days,
      // convertedDays가 0으로 세팅된 민간 프로젝트는 계산에서도 0으로 유지
      convertedDays: r.convertedDays > 0 ? +(days * r.weight).toFixed(2) : 0,
    });
    prevEnd = e;
  }
  return out;
};

export const fmtDate = (d: Date): string => {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, "0"), dd = String(d.getDate()).padStart(2, "0");
  return `${y}.${m}.${dd}`;
};

export const selectOptimal = (rows: RecognitionRow[]): OverlapItem[] => {
  const items: OverlapItem[] = rows
    .map((r) => {
      const s = parseDate(r.entry.period_start);
      const e = parseDate(r.entry.period_end_text);
      // 민간 제외 등으로 convertedDays가 0이 된 항목은 자동 탈락
      if (!s || !e || r.convertedDays <= 0) return null;
      return {
        row: r,
        start: s,
        end: e,
        participationDays: dateDiffDaysInclusive(r.entry.period_start, r.entry.period_end_text),
      };
    })
    .filter((x): x is OverlapItem => x !== null)
    .sort((a, b) => a.end.getTime() - b.end.getTime());

  const n = items.length;
  if (n === 0) return [];

  const p: number[] = items.map((it, idx) => {
    let lo = 0, hi = idx - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (items[mid].end.getTime() < it.start.getTime()) {
        ans = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return ans;
  });

  const dp: number[] = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const incl = items[i].row.convertedDays + (p[i] >= 0 ? dp[p[i]] : 0);
    const excl = i > 0 ? dp[i - 1] : 0;
    dp[i] = Math.max(incl, excl);
  }

  const chosen: OverlapItem[] = [];
  let i = n - 1;
  while (i >= 0) {
    const incl = items[i].row.convertedDays + (p[i] >= 0 ? dp[p[i]] : 0);
    const excl = i > 0 ? dp[i - 1] : 0;
    if (incl >= excl) {
      chosen.push(items[i]);
      i = p[i];
    } else {
      i -= 1;
    }
  }
  return chosen.reverse();
};
