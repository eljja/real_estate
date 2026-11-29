import type { DistrictData } from '../data/seoulDistricts';

export interface HsiResult {
  annualPropertyTax: number; // 연간 재산세
  annualComprehensiveTax: number; // 연간 종부세
  annualMortgage: number; // 연간 대출 원리금
  annualRentalIncome: number; // 연간 순임대수입
  totalAnnualCost: number; // 연간 총 보유비용 (세금 + 대출원리금)
  netAnnualCost: number; // 순 보유비용 (max(0, 총비용 - 임대수입))
  rawNetCashflow: number; // 부호 보존 순지출 (음수면 순임대흑자)
  disposableIncome: number; // 가구 세후 가처분 소득 추정치
  discretionaryCashflow: number; // 생계비 제외 잉여 현금흐름
  hsi: number; // HSI 지수 (순보유비용 / 연소득)
  hsiLevel: 'safe' | 'caution' | 'warning' | 'danger' | 'collapse';
  hsiLabel: string; // 한글 진단 라벨
  distressDescription: string; // 상세 재무 진단
}

export interface CrashRiskResult {
  jeonseRisk: number; // 전세가율 & 역전세 위험도 (0~100)
  gapInvestmentRisk: number; // 갭투자 & 다주택 밀집도 (0~100)
  multiHomeHsiRisk: number; // 다주택자 HSI 부채상환 압력 (0~100)
  supplyInventoryRisk: number; // 미분양 & 3년 입주물량 과잉 위험 (0~100)
  liquidityContractionRisk: number; // 거래 유동성 위축 위험 (0~100)
  populationRisk: number; // 인구 유출/고령화 구조 위험 (0~100)
  totalCrs: number; // 종합 CRS 지수 (0~100)
  crsLevel: '매우 안전' | '안전' | '주의' | '위험' | '붕괴 위기';
  fireSaleProbability: number; // 급매·패닉셀 출회 추정 확률 (%)
  vulnerabilityType: '역전세 취약' | '종부세 고부담' | '공급과잉 우려' | '안정형';
}

export interface CrsWeights {
  jeonse: number; // default 0.25
  gap: number; // default 0.20
  hsi: number; // default 0.20
  supply: number; // default 0.15
  liquidity: number; // default 0.10
  population: number; // default 0.10
}

export interface CrsMacroContext {
  baseRate?: number;
  dsrLimit?: number;
  ltvLimit?: number;
}

export function getHsiLevel(hsi: number): { level: 'safe' | 'caution' | 'warning' | 'danger' | 'collapse'; label: string; desc: string } {
  if (!Number.isFinite(hsi) || hsi < 0.30) {
    return { level: 'safe', label: '안정적 (여유)', desc: '가구 소득 대비 주거비 지출이 30% 미만으로 현금흐름이 매우 건전합니다.' };
  }
  if (hsi < 0.50) {
    return { level: 'caution', label: '경계 (주의)', desc: '주거비가 소득의 30~50%를 차지하여 가처분 소득이 축소되고 있습니다.' };
  }
  if (hsi < 0.70) {
    return { level: 'warning', label: '위험 (현금흐름 악화)', desc: '주거비가 소득의 절반을 초과하여 추가 금리 인상 시 적자 가구 전환 위험이 큽니다.' };
  }
  if (hsi < 1.00) {
    return { level: 'danger', label: '고위험 (한계 가구)', desc: '세금과 원리금 상환만으로 소득의 70~100%가 소진되어 자산 매각을 고려해야 합니다.' };
  }
  return { level: 'collapse', label: '한계 초과 (파산 위기)', desc: '연간 주거 지출이 가구 연소득을 초과하여 원리금 연체 또는 급매 처분이 불가피합니다.' };
}

export function getCrsLevel(crs: number): { level: '매우 안전' | '안전' | '주의' | '위험' | '붕괴 위기'; label: string } {
  if (!Number.isFinite(crs)) return { level: '주의', label: '주의' };
  if (crs < 25) return { level: '매우 안전', label: '매우 안전' };
  if (crs < 45) return { level: '안전', label: '안전' };
  if (crs < 65) return { level: '주의', label: '주의' };
  if (crs < 80) return { level: '위험', label: '고위험' };
  return { level: '붕괴 위기', label: '붕괴 임박' };
}

/**
 * 원리금균등상환 연간 납입액 계산기
 */
export function calculateMortgagePayment(principal: number, annualRate: number, years: number): number {
  if (!Number.isFinite(principal) || principal <= 0) return 0;
  const safeYears = Math.max(1, Number.isFinite(years) ? years : 30);
  if (!Number.isFinite(annualRate) || annualRate <= 0) return principal / safeYears;

  const monthlyRate = annualRate / 100 / 12;
  const totalMonths = safeYears * 12;
  const compound = Math.pow(1 + monthlyRate, totalMonths);
  const monthlyPayment = principal * (monthlyRate * compound) / (compound - 1);
  return monthlyPayment * 12;
}

/**
 * 30년 원리금균등상환 기준 스트레스 DSR 최대 대출 한도 역산 (영구채 근사 오류 해결)
 */
export function calculateMaxDsrLoan(
  annualIncome: number,
  dsrLimit: number,
  annualRate: number,
  years: number = 30
): number {
  if (annualIncome <= 0 || dsrLimit <= 0) return 0;
  const maxAnnualPayment = annualIncome * dsrLimit;
  const safeYears = Math.max(1, years);
  if (annualRate <= 0) return maxAnnualPayment * safeYears;

  const monthlyRate = annualRate / 100 / 12;
  const totalMonths = safeYears * 12;
  const compound = Math.pow(1 + monthlyRate, totalMonths);
  const annualAnnuityFactor = 12 * (monthlyRate * compound) / (compound - 1);
  return maxAnnualPayment / annualAnnuityFactor;
}

/**
 * 정밀 주거부담지수 (HSI) 산출 (자금 보존 법칙 준수 & 정확한 세목 분리)
 */
export function calculateHSI(
  annualTax: number,
  annualMortgage: number,
  annualRentalIncome: number,
  annualIncome: number,
  taxBreakdown?: { propertyTax: number; comprehensiveTax: number }
): HsiResult {
  const safeTax = Math.max(0, Number.isFinite(annualTax) ? annualTax : 0);
  const safeMortgage = Math.max(0, Number.isFinite(annualMortgage) ? annualMortgage : 0);
  const safeRent = Math.max(0, Number.isFinite(annualRentalIncome) ? annualRentalIncome : 0);
  const safeIncome = Math.max(0, Number.isFinite(annualIncome) ? annualIncome : 0);

  const totalAnnualCost = safeTax + safeMortgage;
  const rawNetCashflow = totalAnnualCost - safeRent; // 음수일 경우 순임대수익 흑자
  const netAnnualCost = Math.max(0, rawNetCashflow);

  // 실질 가처분소득 (소득세 및 4대보험 실효공제율: 소득 구간별 누진 근사 14~26%)
  const effectiveTaxRate = Math.min(0.28, Math.max(0.12, 0.12 + (safeIncome / 30000) * 0.12));
  const disposableIncome = Math.round(safeIncome * (1 - effectiveTaxRate));
  // 표준 가구 기본 최저생계비 (소득 연계 탄성 반영, 기본 2,800만원~4,200만원)
  const basicLivingCost = Math.round(Math.min(4200, Math.max(2400, 2200 + safeIncome * 0.12)));
  // 자금 보존: 순임대흑자(rawNetCashflow < 0) 시 가처분 잉여 현금흐름이 증가
  const discretionaryCashflow = disposableIncome - rawNetCashflow - basicLivingCost;

  const hsi = safeIncome > 0 ? netAnnualCost / safeIncome : (netAnnualCost > 0 ? 1.5 : 0);
  const safeHsi = Number.isFinite(hsi) ? hsi : 0.5;
  const levelInfo = getHsiLevel(safeHsi);

  const annualPropertyTax = taxBreakdown
    ? Math.round(taxBreakdown.propertyTax)
    : Math.round(safeTax * 0.5);
  const annualComprehensiveTax = taxBreakdown
    ? Math.round(taxBreakdown.comprehensiveTax)
    : Math.round(safeTax - annualPropertyTax);

  return {
    annualPropertyTax,
    annualComprehensiveTax,
    annualMortgage: Math.round(safeMortgage),
    annualRentalIncome: Math.round(safeRent),
    totalAnnualCost: Math.round(totalAnnualCost),
    netAnnualCost: Math.round(netAnnualCost),
    rawNetCashflow: Math.round(rawNetCashflow),
    disposableIncome,
    discretionaryCashflow: Math.round(discretionaryCashflow),
    hsi: safeHsi,
    hsiLevel: levelInfo.level,
    hsiLabel: levelInfo.label,
    distressDescription: levelInfo.desc
  };
}

/**
 * 임계 기준금리 역산기 (이진 탐색): 가구 HSI가 targetHsi(예: 0.70 위험선)에 도달하는 BOK 기준금리 계산
 */
export function findCriticalBaseRate(
  annualTax: number,
  mortgagePrincipal: number,
  mortgageYears: number,
  annualRentalIncome: number,
  annualIncome: number,
  targetHsi: number = 0.70
): number | null {
  if (mortgagePrincipal <= 0 || annualIncome <= 0) return null;

  const evalHsi = (baseRate: number) => {
    const mort = calculateMortgagePayment(mortgagePrincipal, baseRate + 1.5, mortgageYears);
    return calculateHSI(annualTax, mort, annualRentalIncome, annualIncome).hsi;
  };

  if (evalHsi(0.0) >= targetHsi) return 0.0;
  if (evalHsi(15.0) < targetHsi) return null; // 15% 금리에서도 안전

  let lo = 0.0;
  let hi = 15.0;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    if (evalHsi(mid) >= targetHsi) hi = mid;
    else lo = mid;
  }
  return Math.round(hi * 100) / 100;
}

/**
 * 서울 자치구별 붕괴 위험도 (CRS 2.0) 종합 산출
 */
export function calculateCrashRiskScore(
  district: DistrictData,
  hsi: number,
  jeonseChangeRate: number = 0,
  weights?: Partial<CrsWeights>,
  macro?: CrsMacroContext
): CrashRiskResult {
  const rawW: CrsWeights = {
    jeonse: weights?.jeonse ?? 0.25,
    gap: weights?.gap ?? 0.20,
    hsi: weights?.hsi ?? 0.20,
    supply: weights?.supply ?? 0.15,
    liquidity: weights?.liquidity ?? 0.10,
    population: weights?.population ?? 0.10
  };

  // 가중치 정규화 (합 = 1.0 보존 법칙)
  const wSum = rawW.jeonse + rawW.gap + rawW.hsi + rawW.supply + rawW.liquidity + rawW.population;
  const norm = wSum > 0 ? 1 / wSum : 1;
  const w: CrsWeights = {
    jeonse: rawW.jeonse * norm,
    gap: rawW.gap * norm,
    hsi: rawW.hsi * norm,
    supply: rawW.supply * norm,
    liquidity: rawW.liquidity * norm,
    population: rawW.population * norm
  };

  // 1. 전세가율 & 역전세 충격 위험 (하락 시 역전세 급증, 상승 시 보증금 반환 압력 완화)
  const jeonseRatio = district?.jeonseRatio ?? 0.5;
  const baseJeonseRisk = Math.min(100, Math.max(0, ((jeonseRatio - 0.38) / 0.30) * 100));
  const jRate = jeonseChangeRate || 0;
  const reverseJeonseEffect = jRate < 0 ? -jRate * 135 : -jRate * 45;
  const jeonseRisk = Math.min(100, Math.max(5, baseJeonseRisk + reverseJeonseEffect));

  // 2. 갭투자 & 다주택 밀집도 위험
  const gapLevelScore = {
    low: 15,
    medium: 42,
    high: 72,
    very_high: 95
  }[district?.gapInvestmentLevel ?? 'medium'] ?? 42;
  const multiHomeHoldingScore = Math.min(100, Math.max(0, ((district?.multiHomeHoldingRatio ?? 25) / 40) * 100));
  const gapInvestmentRisk = Math.round(gapLevelScore * 0.6 + multiHomeHoldingScore * 0.4);

  // 3. 다주택자 HSI 부채상환 압력
  const safeHsi = Number.isFinite(hsi) ? hsi : 0.5;
  const multiHomeHsiRisk = Math.min(100, Math.max(0, (safeHsi / 1.15) * 100));

  // 4. 향후 3년 공급물량 & 미분양 위험
  const pop = Math.max(5, district?.population ?? 35);
  const supplyUnits = district?.supplyNext3Years ?? 3000;
  // 가구수 추정: 인구(만명) * 4,200가구/만명
  const supplyRatio = (supplyUnits / (pop * 4200)) * 100;
  const supplyScore = Math.min(100, supplyRatio * 18);
  const unsoldScore = Math.min(100, ((district?.unsoldUnits ?? 20) / 140) * 100);
  const supplyInventoryRisk = Math.round(supplyScore * 0.7 + unsoldScore * 0.3);

  // 5. 거래 유동성 위축 위험 (금리·DSR·LTV 긴축 시 거래 경색, 완화 시 유동성 회복)
  const baseLiquidityRisk = Math.max(0, 100 - (district?.liquidityScore ?? 75));
  const rateTightening = macro?.baseRate !== undefined ? (macro.baseRate - 3.0) * 6.5 : 0;
  const dsrTightening = macro?.dsrLimit !== undefined ? (0.40 - macro.dsrLimit) * 70 : 0;
  const ltvTightening = macro?.ltvLimit !== undefined ? (0.70 - macro.ltvLimit) * 35 : 0;
  const liquidityContractionRisk = Math.min(100, Math.max(5, baseLiquidityRisk + rateTightening + dsrTightening + ltvTightening));

  // 6. 인구 구조·순이동 위험 (절대 인구수 오진 해결 → 연평균 인구 증감률 기반!)
  const popGrowth = district?.populationGrowthRate ?? 0;
  const populationRisk = Math.min(95, Math.max(10, Math.round(35 - popGrowth * 28)));

  const rawTotalCrs =
    jeonseRisk * w.jeonse +
    gapInvestmentRisk * w.gap +
    multiHomeHsiRisk * w.hsi +
    supplyInventoryRisk * w.supply +
    liquidityContractionRisk * w.liquidity +
    populationRisk * w.population;

  const totalCrs = Number.isFinite(rawTotalCrs) ? Math.min(100, Math.max(0, Math.round(rawTotalCrs * 10) / 10)) : 50;
  const levelInfo = getCrsLevel(totalCrs);
  // 로지스틱 S-커브 급매 출회 확률 (임계치 60점 부근에서 비선형 급증)
  const logisticProb = 100 / (1 + Math.exp(-(totalCrs - 58) / 13));
  const fireSaleProbability = Math.min(95, Math.max(5, Math.round(logisticProb)));

  let vulnerabilityType: '역전세 취약' | '종부세 고부담' | '공급과잉 우려' | '안정형' = '안정형';
  if ((district?.jeonseRatio ?? 0) >= 0.60 && (district?.gapInvestmentLevel === 'very_high' || district?.gapInvestmentLevel === 'high')) {
    vulnerabilityType = '역전세 취약';
  } else if ((district?.avgSalePrice ?? 0) >= 170000 && district?.isRegulated) {
    vulnerabilityType = '종부세 고부담';
  } else if ((district?.supplyNext3Years ?? 0) >= 9000) {
    vulnerabilityType = '공급과잉 우려';
  }

  return {
    jeonseRisk: Math.round(jeonseRisk),
    gapInvestmentRisk: Math.round(gapInvestmentRisk),
    multiHomeHsiRisk: Math.round(multiHomeHsiRisk),
    supplyInventoryRisk: Math.round(supplyInventoryRisk),
    liquidityContractionRisk: Math.round(liquidityContractionRisk),
    populationRisk: Math.round(populationRisk),
    totalCrs,
    crsLevel: levelInfo.level,
    fireSaleProbability,
    vulnerabilityType
  };
}
