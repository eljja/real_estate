import { seoulDistricts, type DistrictData } from '../data/seoulDistricts';
import type { SimParams } from '../store/useSimStore';
import { calculateAnnualHoldingTax } from './taxEngine';
import { calculateCrashRiskScore, calculateHSI, calculateMortgagePayment, type CrashRiskResult, type HsiResult } from './stressEngine';
import { forecastDistrict, type DistrictForecast, type ForecastParams } from './forecastEngine';

export interface AnalyzedDistrict extends DistrictData {
  hsi: number;
  hsiDetail: HsiResult;
  risk: CrashRiskResult;
  forecast: DistrictForecast;
  annualTax3Home: number;
  annualMortgage: number;
  jeonseDropAmount: number;
}

/**
 * 단일 진실 공급원(SSOT): 서울 25개 자치구의 보유세·HSI·CRS 2.0·3개년 예측을 일관된 물리·경제 법칙으로 통합 산출
 * - SeoulMapTab, SimulationTab, ReportTab 간 100% 수치 일치 보장
 * - 각 자치구의 실제 평균 매매가, 전세가, 구 평균 가구소득, 정책 LTV 연동 대출을 대칭적으로 적용
 */
export function buildForecastParams(params: SimParams): ForecastParams {
  return {
    baseRate: params.baseRate,
    jeonseChangeRate: params.jeonseChange / 100,
    dsrLimit: params.dsrLimit,
    ltvLimit: params.ltvLimit,
    taxBurdenChange:
      (params.cptMultiplier - 1.0) +
      (params.fairValueRatio - 0.6) * 1.2 +
      (params.multiHomeSurcharge ? 0.4 : 0),
    supplyChange: 0
  };
}

export function analyzeDistrict(d: DistrictData, params: SimParams): AnalyzedDistrict {
  const officialPrice = d.avgOfficialPrice;
  const tax = calculateAnnualHoldingTax(
    officialPrice,
    officialPrice * 3,
    3,
    params.ownerAge,
    params.holdingYears,
    {
      fairValueRatio: params.fairValueRatio,
      cptMultiplier: params.cptMultiplier,
      multiHomeSurcharge: params.multiHomeSurcharge
    }
  );

  // 자치구 대표 다주택자(3주택: 실거주 1채 + 임대 2채)의 기보유 대출 잔액(Stock 변수)
  // 규제 LTV 축소는 신규 매수 유동성(Flow)을 위축시키며, 기존 보유자의 대출 잔액은 소급 축소되지 않음
  const districtRepresentativeLoan = Math.round(d.avgSalePrice * 0.42 * 1.5);
  const annualMortgage = calculateMortgagePayment(
    districtRepresentativeLoan,
    params.baseRate + 1.5,
    params.mortgageYears
  );

  // 임대 2채분 연간 순임대수입 (전월세전환율 변동 연동)
  const convRatioScale = params.conversionRate / 4.8;
  const annualRentalIncome = Math.round(d.monthlyRent * 12 * 2 * convRatioScale);

  // 구별 실제 평균 가구 연소득(d.avgHouseholdIncome) 기준 HSI 산출 (다주택자 소득 가중 1.4배)
  const representativeIncome = Math.round(d.avgHouseholdIncome * 1.4);
  const hsiDetail = calculateHSI(
    tax.totalAnnual,
    annualMortgage,
    annualRentalIncome,
    representativeIncome,
    {
      propertyTax: tax.propertyTax.totalPropertyTax * 3,
      comprehensiveTax: tax.comprehensiveTax.totalComprehensiveTax
    }
  );

  const risk = calculateCrashRiskScore(
    d,
    hsiDetail.hsi,
    params.jeonseChange / 100,
    params.crsWeights,
    {
      baseRate: params.baseRate,
      dsrLimit: params.dsrLimit,
      ltvLimit: params.ltvLimit
    }
  );

  const forecastParams = buildForecastParams(params);
  // 실제 계산된 자치구 HSI와 CRS 2.0을 예측 엔진에 직접 피드백! (하드코딩 0.65, 60 제거)
  const forecast = forecastDistrict(d, forecastParams, hsiDetail.hsi, risk.totalCrs);

  const jeonseDropAmount = Math.round(d.avgJeonsePrice * Math.max(0, -params.jeonseChange / 100));

  return {
    ...d,
    hsi: hsiDetail.hsi,
    hsiDetail,
    risk,
    forecast,
    annualTax3Home: tax.totalAnnual,
    annualMortgage,
    jeonseDropAmount
  };
}

export function analyzeAllDistricts(params: SimParams): AnalyzedDistrict[] {
  return seoulDistricts.map((d) => analyzeDistrict(d, params));
}
