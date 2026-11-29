import type { DistrictData } from '../data/seoulDistricts';
import { loanRegulationsConfig } from '../data/taxBrackets';
import { calculateMaxDsrLoan } from './stressEngine';

export interface ForecastParams {
  baseRate: number; // 기준금리 (%)
  jeonseChangeRate: number; // 전세가 변동률 (-0.30 ~ +0.30)
  dsrLimit: number; // DSR 한도 (0.20 ~ 0.60)
  ltvLimit: number; // LTV 한도 (0.10 ~ 0.90)
  taxBurdenChange: number; // 세부담 변동 지수 (-1.0 ~ +2.0)
  supplyChange: number; // 공급 변동 (입주물량 충격 지수)
}

export interface ForecastFactors {
  rateAndDsr: number; // 금리·스트레스DSR·LTV 매수여력 기여도 (연 %p)
  jeonseMomentum: number; // 전세가·갭 레버리지 전이 기여도 (연 %p)
  supplyShock: number; // 3년 입주물량 공급 충격 (연 %p)
  taxAndPolicy: number; // 보유세·규제·재건축 사업성 충격 (연 %p)
  meanReversion: number; // 펀더멘털 균형가(User Cost) 복원력 (연 %p)
}

export interface DistrictForecast {
  districtId: string;
  districtName: string;
  region: string;
  currentPrice: number;
  currentJeonse: number;
  fundamentalPrice: number; // 포터바 사용자비용 기반 이론 균형가격 (만원)
  predicted1YearPrice: number;
  predicted3YearPrice: number;
  priceChangeRate1Year: number; // 1년 후 변동률 (%)
  priceChangeRate3Year: number; // 3년 후 누적 변동률 (%)
  jeonseChangeRate3Year: number; // 3년 후 전세가 변동률 (%)
  sellPressure: number; // 매도 압력 지수 (0~100)
  buyingPower: number; // 실수요 매수 여력 지수 (0~100)
  riskDirection: 'crash' | 'down' | 'stable' | 'up' | 'surge';
  riskLabel: string;
  riskSummary: string;
  factors: ForecastFactors; // 투명한 요인별 기여도 분해
  volatilityAnnual: number; // 연율화 추정 변동성 (%)
}

export interface TimeSeriesPoint {
  quarter: number; // 분기 (1~12)
  quarterLabel: string; // "1Q", "2Q", ... "12Q (3년)"
  basePrice: number; // 기준 예측 매매가
  bullPrice: number; // 낙관 시나리오 상한가 (Bull)
  bearPrice: number; // 비관 시나리오 하한가 (Bear)
  confidenceBand: [number, number]; // Recharts Range Area [bearPrice, bullPrice]
  jeonsePrice: number; // 예상 전세가
  hsiStress: number; // 누적 HSI 스트레스
  marketLiquidity: number; // 거래 유동성 지수
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/**
 * 자치구별 3개년 물리·계량경제 결합 예측 모델
 * - 30년 원리금균등상환 + 수도권 스트레스 DSR(+1.2%p) 정밀 대출여력 계산
 * - 포터바 주택사용자비용(User Cost of Housing) 균형가격 복원력(Mean Reversion)
 * - 비선형 포화 감쇠(tanh) + 거래 마찰(Impulse-Response Damping)로 비물리적 발산/붕괴 방지
 */
export function forecastDistrict(
  district: DistrictData,
  params: ForecastParams,
  hsi: number,
  crs: number
): DistrictForecast {
  const mortgageRate = params.baseRate + 1.5; // 시중 주담대 금리
  const stressRate = mortgageRate + loanRegulationsConfig.dsr.stressCapitalArea; // 수도권 스트레스 DSR 가산 (+1.2%p)

  // 1. 30년 원리금균등상환 기준 정밀 DSR·LTV 매수 여력 (영구채 특이점 제거)
  const maxDsrLoan = calculateMaxDsrLoan(district.avgHouseholdIncome, params.dsrLimit, stressRate, 30);
  const maxLtvLoan = district.avgSalePrice * params.ltvLimit;
  const maxBorrowing = Math.min(maxDsrLoan, maxLtvLoan);

  // 기준(2026 현행: 금리 3.0%, DSR 40%, LTV 70%) 대비 매수여력 변화율 (중립점 교정)
  const baseMaxDsrLoan = calculateMaxDsrLoan(
    district.avgHouseholdIncome,
    0.40,
    3.0 + 1.5 + loanRegulationsConfig.dsr.stressCapitalArea,
    30
  );
  const baseBorrowing = Math.min(baseMaxDsrLoan, district.avgSalePrice * 0.70);
  const borrowingRatioDelta = baseBorrowing > 0 ? (maxBorrowing - baseBorrowing) / district.avgSalePrice : 0;

  // 2. 포터바(Poterba) 주택사용자비용 기반 이론 균형가격 (Fundamental Anchor)
  // u = 실효 자본비용 + 유지보수/보유세(0.9%) - 장기 기대상승률(2.2%)
  const userCostRate = Math.max(0.024, (mortgageRate / 100) * 0.78 + 0.009 - 0.022);
  const impliedAnnualRent = district.avgJeonsePrice * Math.max(0.035, (params.baseRate + 1.8) / 100);
  const rawFundamental = impliedAnnualRent / userCostRate;
  // 학군·입지 프리미엄(장기 구조적 격차)을 반영하여 현재가 대비 합리적 앵커 범위(0.65x ~ 1.35x)로 보정
  const locationPremium = district.isRegulated ? 1.28 : 1.05;
  const fundamentalPrice = Math.round(
    Math.min(district.avgSalePrice * 1.35, Math.max(district.avgSalePrice * 0.65, rawFundamental * locationPremium))
  );
  const mispricingRatio = (fundamentalPrice - district.avgSalePrice) / district.avgSalePrice;

  // 3. 5대 물리·경제 요인별 연간 변동 기여도 (%p/년)
  const rateDeltaFromBase = params.baseRate - 3.0;
  // (a) 금리 & DSR/LTV 신용 여력 충격
  const rateAndDsr = borrowingRatioDelta * 18.0 - rateDeltaFromBase * 2.1;

  // (b) 전세가 변동 및 갭 레버리지 전이 (전세가율이 높은 구일수록 전세 충격 민감도 증가)
  const jeonseSensitivity = 0.28 + Math.max(0, district.jeonseRatio - 0.45) * 0.9;
  const jeonseMomentum = params.jeonseChangeRate * 100 * jeonseSensitivity;

  // (c) 3년 입주물량 공급 충격 (기준선 1.5% 초과 공급 시 하방 압력, 공급 부족 시 소폭 상방 지지)
  const householdBase = Math.max(10000, district.population * 4200);
  const supplyRatio = (district.supplyNext3Years / householdBase) * (1 + params.supplyChange);
  const supplyShock = (0.018 - supplyRatio) * 38.0; // 공급과잉(강동/동대문)은 음수, 희소지역은 양수

  // (d) 보유세 & 규제 & 재건축 금리 민감도
  let taxAndPolicy = -params.taxBurdenChange * (district.isRegulated ? 3.2 : 1.6);
  if (district.reconstructionPremium && params.baseRate > 3.75) {
    taxAndPolicy -= (params.baseRate - 3.75) * 1.1; // 고금리 시 재건축 분담금 급증 반영
  }
  // 다주택 HSI 강제 매도 피드백 (실제 계산된 자치구 HSI & CRS 결합!)
  if (hsi > 0.70) {
    taxAndPolicy -= (hsi - 0.70) * 3.5;
  }

  // (e) 평균회귀 복원력 (Ornstein-Uhlenbeck Restoring Force: F = -k(P - P*))
  const meanReversion = mispricingRatio * 4.5;

  const rawAnnualImpulse = rateAndDsr + jeonseMomentum + supplyShock + taxAndPolicy + meanReversion;

  // 4. 비선형 포화 감쇠 (tanh): 극단 시나리오에서도 연 -16% ~ +16% 범위 내 물리적 포화
  const saturatedYear1Rate = 16.5 * Math.tanh(rawAnnualImpulse / 16.5);

  // 5. 감쇠 응답 (Impulse-Response Relaxation):
  // 정책·금리 충격은 1년차에 100%, 2년차에 72%, 3년차에 50%로 점진적 균형 수렴(감쇠 상수)
  const year1Rate = saturatedYear1Rate;
  const year2Rate = saturatedYear1Rate * 0.72 + meanReversion * 0.25;
  const year3Rate = saturatedYear1Rate * 0.50 + meanReversion * 0.35;

  const factor1Y = Math.max(0.55, 1 + year1Rate / 100);
  const factor2Y = Math.max(0.55, 1 + year2Rate / 100);
  const factor3Y = Math.max(0.55, 1 + year3Rate / 100);

  // 물리적 대체비용 바닥 저항선 (현 시세의 52% 이하로는 토지·건축원가 저항선으로 붕괴 제한)
  const raw3YMultiplier = factor1Y * factor2Y * factor3Y;
  const clamped3YMultiplier = Math.min(1.60, Math.max(0.52, raw3YMultiplier));
  const clamped1YMultiplier = Math.min(1.20, Math.max(0.80, factor1Y));

  const predicted1YearPrice = Math.round(district.avgSalePrice * clamped1YMultiplier);
  const predicted3YearPrice = Math.round(district.avgSalePrice * clamped3YMultiplier);

  const priceChangeRate1Year = round1((predicted1YearPrice / district.avgSalePrice - 1) * 100);
  const priceChangeRate3Year = round1((predicted3YearPrice / district.avgSalePrice - 1) * 100);

  // 매도 압력 지수 (0~100): 실제 HSI + CRS + 다주택 비중 + 역전세 충격 결합
  const safeHsi = Number.isFinite(hsi) ? hsi : 0.5;
  const safeCrs = Number.isFinite(crs) ? crs : 50;
  let sellPressure = safeHsi * 36 + safeCrs * 0.42 + district.multiHomeHoldingRatio * 0.65;
  if (params.jeonseChangeRate < 0) sellPressure += Math.abs(params.jeonseChangeRate) * 65;
  sellPressure = Math.min(100, Math.max(5, Math.round(sellPressure)));

  // 매수 여력 지수 (0~100): 실질 대출가능액 비율 + 금리 부담
  const loanToPriceRatio = district.avgSalePrice > 0 ? maxBorrowing / district.avgSalePrice : 0;
  let buyingPower = loanToPriceRatio * 95 + params.dsrLimit * 45 - params.baseRate * 7;
  buyingPower = Math.min(100, Math.max(5, Math.round(buyingPower)));

  // 연율화 변동성 σ (확률 확산 원뿔 σ√t 산출용: 기본 3.2% + CRS/금리 리스크)
  const volatilityAnnual = round1(
    Math.min(11.0, Math.max(2.5, 3.0 + (safeCrs / 100) * 3.5 + Math.abs(rateDeltaFromBase) * 0.6))
  );

  // 위험 방향 분류
  let riskDirection: 'crash' | 'down' | 'stable' | 'up' | 'surge' = 'stable';
  let riskLabel = '보합세';
  let riskSummary = '수급과 금융 여건이 균형을 이루며 제한적 등락을 보입니다.';

  if (priceChangeRate3Year <= -15.0) {
    riskDirection = 'crash';
    riskLabel = '폭락 경보';
    riskSummary = '고금리와 역전세 충격으로 다주택자 투매 및 경매 낙찰률 급락이 우려됩니다.';
  } else if (priceChangeRate3Year < -4.0) {
    riskDirection = 'down';
    riskLabel = '하락 국면';
    riskSummary = '대출 한도 축소 및 세부담 증가로 매수세가 위축되어 가격 조정을 받습니다.';
  } else if (priceChangeRate3Year > 15.0) {
    riskDirection = 'surge';
    riskLabel = '급등 과열';
    riskSummary = '저금리 유동성과 공급 부족으로 매물 잠김 및 갭투자 쏠림이 발생합니다.';
  } else if (priceChangeRate3Year > 4.0) {
    riskDirection = 'up';
    riskLabel = '상승 흐름';
    riskSummary = '실수요 매수 여력이 견고하여 완만한 가격 상승세를 유지합니다.';
  }

  return {
    districtId: district.id,
    districtName: district.name,
    region: district.region,
    currentPrice: district.avgSalePrice,
    currentJeonse: district.avgJeonsePrice,
    fundamentalPrice,
    predicted1YearPrice,
    predicted3YearPrice,
    priceChangeRate1Year,
    priceChangeRate3Year,
    jeonseChangeRate3Year: round1(params.jeonseChangeRate * 100),
    sellPressure,
    buyingPower,
    riskDirection,
    riskLabel,
    riskSummary,
    factors: {
      rateAndDsr: round1(rateAndDsr),
      jeonseMomentum: round1(jeonseMomentum),
      supplyShock: round1(supplyShock),
      taxAndPolicy: round1(taxAndPolicy),
      meanReversion: round1(meanReversion)
    },
    volatilityAnnual
  };
}

/**
 * 12개 분기 시계열 궤적 시뮬레이션
 * - 4Q === predicted1YearPrice, 12Q === predicted3YearPrice 완벽 일치 (감쇠 곡선 보간)
 * - 기하 브라운 운동(GBM) 확산 법칙: 불확실성 신뢰구간 폭 ∝ σ · √(q / 4)
 */
export function generateTimeSeriesProjection(
  district: DistrictData,
  params: ForecastParams,
  quarters: number = 12,
  forecastResult?: DistrictForecast
): TimeSeriesPoint[] {
  const result: TimeSeriesPoint[] = [];
  const startPrice = district.avgSalePrice;
  const startJeonse = district.avgJeonsePrice;

  const forecast = forecastResult ?? forecastDistrict(district, params, 0.55, 50);
  const price1Y = forecast.predicted1YearPrice;
  const price3Y = forecast.predicted3YearPrice;
  const targetJeonse3Y = Math.round(startJeonse * Math.max(0.55, 1 + forecast.jeonseChangeRate3Year / 100));

  // 구간별 부드러운 감쇠 복리 성장률: Q1~Q4 -> price1Y 도달, Q5~Q12 -> price3Y 도달
  const q1To4Rate = Math.pow(Math.max(0.2, price1Y / startPrice), 1 / 4) - 1;
  const q5To12Rate = Math.pow(Math.max(0.2, price3Y / Math.max(1, price1Y)), 1 / Math.max(1, quarters - 4)) - 1;
  const jeonseQRate = Math.pow(Math.max(0.2, targetJeonse3Y / Math.max(1, startJeonse)), 1 / quarters) - 1;

  // 연간 변동성 σ (소수)
  const sigmaAnnual = (forecast.volatilityAnnual ?? 4.5) / 100;
  // 하방 꼬리 비대칭성 (고위험 시장일수록 Bear 밴드가 Bull보다 넓음)
  const downsideSkew = forecast.sellPressure > 60 ? 1.25 : 1.05;

  for (let q = 1; q <= quarters; q++) {
    const weight = q / quarters;

    let currentPrice: number;
    if (q <= 4) {
      currentPrice = q === 4 ? price1Y : Math.round(startPrice * Math.pow(1 + q1To4Rate, q));
    } else {
      currentPrice = q === quarters ? price3Y : Math.round(price1Y * Math.pow(1 + q5To12Rate, q - 4));
    }

    const currentJeonse = q === quarters
      ? targetJeonse3Y
      : Math.round(startJeonse * Math.pow(1 + jeonseQRate, q));

    // 브라운 운동 √t 확산 법칙 (1.28σ ≈ 80% 양측 신뢰구간)
    const yearsElapsed = q / 4;
    const diffusionSpan = 1.28 * sigmaAnnual * Math.sqrt(yearsElapsed) * currentPrice;
    const bullPrice = Math.round(currentPrice + diffusionSpan);
    const bearPrice = Math.max(
      Math.round(startPrice * 0.42),
      Math.round(currentPrice - diffusionSpan * downsideSkew)
    );

    result.push({
      quarter: q,
      quarterLabel: q === quarters ? '12Q (3년)' : `${q}Q`,
      basePrice: currentPrice,
      bullPrice,
      bearPrice,
      confidenceBand: [bearPrice, bullPrice],
      jeonsePrice: currentJeonse,
      hsiStress: Math.min(100, Math.max(10, Math.round(forecast.sellPressure * (0.85 + weight * 0.3)))),
      marketLiquidity: Math.min(100, Math.max(10, Math.round(forecast.buyingPower * (1.08 - weight * 0.22))))
    });
  }

  return result;
}
