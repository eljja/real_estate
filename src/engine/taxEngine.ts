import { propertyTaxConfig, crtConfig, cgtConfig } from '../data/taxBrackets';

export interface PropertyTaxResult {
  taxBase: number;
  baseTax: number;
  urbanAreaTax: number;
  localEducationTax: number;
  totalPropertyTax: number;
}

export interface ComprehensiveTaxResult {
  taxBase: number;
  baseTax: number;
  propertyTaxDeduction: number; // 재산세 중복과세 공제액 (종부세법 제9조 제3항)
  ageDeduction: number;
  holdingDeduction: number;
  totalDeduction: number;
  ruralSpecialTax: number;
  totalComprehensiveTax: number;
}

export interface AcquisitionTaxResult {
  baseRate: number;
  baseTax: number;
  localEducationTax: number;
  ruralSpecialTax: number;
  totalAcquisitionTax: number;
}

export interface CapitalGainsTaxResult {
  gain: number;
  taxableGain: number;
  longTermDeduction: number;
  taxableIncome: number;
  baseTax: number;
  localIncomeTax: number;
  totalCapitalGainsTax: number;
  surchargeApplied: boolean;
}

export interface TaxOverrides {
  fairValueRatio?: number;
  cptMultiplier?: number;
  multiHomeSurcharge?: boolean;
}

export interface CapitalGainsOptions {
  isRegulated?: boolean;
  multiHomeSurcharge?: boolean;
}

export function calculatePropertyTax(
  officialPrice: number,
  numberOfHomes: number,
  overrides?: TaxOverrides
): PropertyTaxResult {
  const safePrice = Math.max(0, Number.isFinite(officialPrice) ? officialPrice : 0);
  const isOneHome = numberOfHomes === 1;

  // 2026 현행 재산세 공정시장가액비율 (1주택 특례: 43/44/45%, 다주택: 60%)
  let baseRatio = propertyTaxConfig.fairMarketValueRatio.standard / 100;
  if (isOneHome) {
    if (safePrice <= 30000) baseRatio = propertyTaxConfig.fairMarketValueRatio.oneHomeUnder300M / 100;
    else if (safePrice <= 60000) baseRatio = propertyTaxConfig.fairMarketValueRatio.oneHome300MTo600M / 100;
    else baseRatio = propertyTaxConfig.fairMarketValueRatio.oneHomeOver600M / 100;
  }

  // 사용자가 정책 공정시장가액비율(기준 60%)을 변경한 경우 비례 스케일링 (1주택 특례 구조 보존)
  let ratio = baseRatio;
  if (overrides?.fairValueRatio !== undefined && Number.isFinite(overrides.fairValueRatio)) {
    const policyScale = overrides.fairValueRatio / 0.60;
    ratio = Math.min(1.0, Math.max(0.2, baseRatio * policyScale));
  }

  const taxBase = safePrice * ratio;
  const isSpecial = isOneHome && safePrice <= 90000;
  const brackets = isSpecial ? propertyTaxConfig.special1HomeBrackets : propertyTaxConfig.standardBrackets;

  let selectedBracket = brackets[brackets.length - 1];
  for (const b of brackets) {
    if (b.maxAmount > 0 && taxBase <= b.maxAmount) {
      selectedBracket = b;
      break;
    }
  }

  const baseTax = Math.max(0, taxBase * (selectedBracket.rate / 100) - selectedBracket.deduction);
  const urbanAreaTax = taxBase * (propertyTaxConfig.urbanAreaTaxRate / 100);
  const localEducationTax = baseTax * (propertyTaxConfig.localEducationTaxRate / 100);
  const totalPropertyTax = baseTax + urbanAreaTax + localEducationTax;

  return { taxBase, baseTax, urbanAreaTax, localEducationTax, totalPropertyTax };
}

export function calculateComprehensiveTax(
  totalOfficialPrices: number,
  numberOfHomes: number,
  ownerAge: number,
  holdingYears: number,
  overrides?: TaxOverrides,
  paidPropertyBaseTax?: number
): ComprehensiveTaxResult {
  const safeTotal = Math.max(0, Number.isFinite(totalOfficialPrices) ? totalOfficialPrices : 0);
  const deduction = numberOfHomes === 1 ? crtConfig.basicDeduction.oneHome : crtConfig.basicDeduction.multiHome;
  const fairRatio = overrides?.fairValueRatio ?? (crtConfig.fairMarketValueRatio / 100);
  const taxBase = Math.max(0, safeTotal - deduction) * fairRatio;

  if (taxBase <= 0) {
    return {
      taxBase: 0,
      baseTax: 0,
      propertyTaxDeduction: 0,
      ageDeduction: 0,
      holdingDeduction: 0,
      totalDeduction: 0,
      ruralSpecialTax: 0,
      totalComprehensiveTax: 0
    };
  }

  const isMultiSurcharge = numberOfHomes >= 3 && overrides?.multiHomeSurcharge === true;
  const brackets = isMultiSurcharge ? crtConfig.multiHomeBrackets : crtConfig.standardBrackets;

  let selectedBracket = brackets[brackets.length - 1];
  for (const b of brackets) {
    if (b.maxAmount > 0 && taxBase <= b.maxAmount) {
      selectedBracket = b;
      break;
    }
  }

  const multiplier = overrides?.cptMultiplier ?? 1.0;
  // 누진공제액 비례 스케일링: 구간 경계에서 세액 연속성·단조성 보장
  const scaledDeduction = selectedBracket.deduction * multiplier;
  const rawTax = (taxBase * (selectedBracket.rate / 100) * multiplier) - scaledDeduction;
  let baseTax = Math.max(0, rawTax);

  // 재산세 중복과세액 공제 (종부세법 제9조 제3항):
  // 종부세 과세표준에 재산세 최고구간 한계세율(0.4%) × 공정시장가액비율 비율 적용, 기납부 재산세 본세 초과 불가(보존법칙)
  const propFairRatio = numberOfHomes === 1
    ? Math.min(1.0, 0.45 * (fairRatio / 0.60))
    : fairRatio;
  const overlapFactor = fairRatio > 0 ? Math.min(1.0, propFairRatio / fairRatio) : 1.0;
  const rawOverlapDeduction = Math.round(taxBase * 0.004 * overlapFactor);
  const propertyTaxDeduction = paidPropertyBaseTax !== undefined
    ? Math.min(Math.round(paidPropertyBaseTax), rawOverlapDeduction)
    : rawOverlapDeduction;

  baseTax = Math.max(0, baseTax - propertyTaxDeduction);

  let ageDeductionRate = 0;
  let holdingDeductionRate = 0;

  if (numberOfHomes === 1) {
    if (ownerAge >= 70) ageDeductionRate = crtConfig.taxCredit1Home.age70plus / 100;
    else if (ownerAge >= 65) ageDeductionRate = crtConfig.taxCredit1Home.age65to70 / 100;
    else if (ownerAge >= 60) ageDeductionRate = crtConfig.taxCredit1Home.age60to65 / 100;

    if (holdingYears >= 15) holdingDeductionRate = crtConfig.taxCredit1Home.hold15yrPlus / 100;
    else if (holdingYears >= 10) holdingDeductionRate = crtConfig.taxCredit1Home.hold10to15yr / 100;
    else if (holdingYears >= 5) holdingDeductionRate = crtConfig.taxCredit1Home.hold5to10yr / 100;
  }

  const maxTotalDeductionRate = crtConfig.taxCredit1Home.maxTotalCredit / 100;
  const totalDeductionRate = Math.min(ageDeductionRate + holdingDeductionRate, maxTotalDeductionRate);

  const ageDeduction = baseTax * ageDeductionRate;
  const holdingDeduction = baseTax * holdingDeductionRate;
  const totalDeduction = baseTax * totalDeductionRate;

  baseTax = Math.max(0, baseTax - totalDeduction);
  const ruralSpecialTax = baseTax * (crtConfig.specialRuralTaxRate / 100);
  const totalComprehensiveTax = baseTax + ruralSpecialTax;

  return {
    taxBase,
    baseTax,
    propertyTaxDeduction,
    ageDeduction,
    holdingDeduction,
    totalDeduction,
    ruralSpecialTax,
    totalComprehensiveTax
  };
}

export function calculateAcquisitionTax(
  salePrice: number,
  numberOfHomes: number,
  isRegulated: boolean,
  area: number = 84
): AcquisitionTaxResult {
  const safePrice = Math.max(0, Number.isFinite(salePrice) ? salePrice : 0);
  let baseRate = 0.01;
  if (numberOfHomes === 1) {
    if (safePrice <= 60000) baseRate = 0.01;
    else if (safePrice <= 90000) baseRate = ((safePrice * 2 / 30000) - 3) / 100;
    else baseRate = 0.03;
  } else if (numberOfHomes === 2) {
    if (isRegulated) {
      baseRate = 0.08;
    } else {
      if (safePrice <= 60000) baseRate = 0.01;
      else if (safePrice <= 90000) baseRate = ((safePrice * 2 / 30000) - 3) / 100;
      else baseRate = 0.03;
    }
  } else if (numberOfHomes === 3) {
    baseRate = isRegulated ? 0.12 : 0.08;
  } else {
    baseRate = 0.12;
  }

  const baseTax = safePrice * baseRate;

  // 지방세법 제151조:
  // - 표준세율(1~3%): 취득세 본세의 10% (취득가액의 0.1% ~ 0.3%)
  // - 중과세율(8%, 12%): 취득가액의 0.4%
  const localEducationTax = baseRate >= 0.08 ? safePrice * 0.004 : baseTax * 0.10;

  // 농어촌특별세: 85㎡ 초과 0.2%, 8% 중과 시 0.6%, 12% 중과 시 1.0%
  const ruralSpecialTax =
    baseRate >= 0.12
      ? safePrice * 0.01
      : baseRate >= 0.08
      ? safePrice * 0.006
      : area > 85
      ? safePrice * 0.002
      : 0;

  const totalAcquisitionTax = baseTax + localEducationTax + ruralSpecialTax;

  return { baseRate, baseTax, localEducationTax, ruralSpecialTax, totalAcquisitionTax };
}

export function calculateCapitalGainsTax(
  salePrice: number,
  acquisitionPrice: number,
  numberOfHomes: number,
  holdingYears: number,
  residenceYears: number,
  options?: CapitalGainsOptions
): CapitalGainsTaxResult {
  const safeSale = Math.max(0, Number.isFinite(salePrice) ? salePrice : 0);
  const safeAcq = Math.max(0, Number.isFinite(acquisitionPrice) ? acquisitionPrice : 0);
  const isRegulated = options?.isRegulated ?? false;
  const surchargeApplied = Boolean(options?.multiHomeSurcharge && isRegulated && numberOfHomes >= 2);

  // 필요경비(취득세·중개보수 등 약 2% 추정) 차감
  const gain = Math.max(0, safeSale - safeAcq - safeAcq * 0.02);
  let taxableGain = gain;

  // 1세대 1주택 12억 비과세 요건: 보유 2년 이상 (+ 조정대상지역은 실거주 2년 이상 필수)
  const meetsOneHomeExemption =
    numberOfHomes === 1 && holdingYears >= 2 && (!isRegulated || residenceYears >= 2);

  if (meetsOneHomeExemption && safeSale > 0) {
    if (safeSale <= cgtConfig.oneHomeExemptionLimit) {
      taxableGain = 0;
    } else {
      taxableGain = gain * ((safeSale - cgtConfig.oneHomeExemptionLimit) / safeSale);
    }
  }

  let longTermDeductionRate = 0;
  if (!surchargeApplied) {
    if (numberOfHomes === 1 && holdingYears >= 3 && residenceYears >= 2) {
      // 1주택 고가주택 장특공: 보유 연 4%(최대 40%) + 거주 연 4%(최대 40%) = 최대 80%
      const holdingRate = Math.min(
        holdingYears * (cgtConfig.longTermHoldingDeduction.oneHome.perYearHolding / 100),
        cgtConfig.longTermHoldingDeduction.oneHome.maxHolding / 100
      );
      const residenceRate = Math.min(
        residenceYears * (cgtConfig.longTermHoldingDeduction.oneHome.perYearResidence / 100),
        cgtConfig.longTermHoldingDeduction.oneHome.maxResidence / 100
      );
      longTermDeductionRate = Math.min(
        holdingRate + residenceRate,
        cgtConfig.longTermHoldingDeduction.oneHome.maxTotal / 100
      );
    } else if (holdingYears >= 3) {
      // 일반 장특공: 연 2%, 최대 30% (3년 6% ~ 15년 30%)
      longTermDeductionRate = Math.min(
        holdingYears * (cgtConfig.longTermHoldingDeduction.standard.perYearHolding / 100),
        cgtConfig.longTermHoldingDeduction.standard.maxHolding / 100
      );
    }
  }

  const longTermDeduction = taxableGain * longTermDeductionRate;
  const taxableIncome = Math.max(0, taxableGain - longTermDeduction - cgtConfig.basicDeduction);

  let baseTax = 0;
  if (taxableIncome > 0) {
    const brackets = cgtConfig.standardBrackets;
    let selectedBracket = brackets[brackets.length - 1];
    for (const b of brackets) {
      if (b.maxAmount > 0 && taxableIncome <= b.maxAmount) {
        selectedBracket = b;
        break;
      }
    }
    const surchargeRatePct = surchargeApplied ? (numberOfHomes >= 3 ? 30 : 20) : 0;
    // 중과 시 모든 구간에 균일 가산되므로 누진공제액은 그대로 유지됨 (수학적 항등식)
    const effectiveRate = (selectedBracket.rate + surchargeRatePct) / 100;
    baseTax = Math.max(0, taxableIncome * effectiveRate - selectedBracket.deduction);
  }

  const localIncomeTax = baseTax * 0.10;
  const totalCapitalGainsTax = baseTax + localIncomeTax;

  return {
    gain,
    taxableGain,
    longTermDeduction,
    taxableIncome,
    baseTax,
    localIncomeTax,
    totalCapitalGainsTax,
    surchargeApplied
  };
}

export function calculateAnnualHoldingTax(
  officialPrice: number,
  totalOfficialPrices: number,
  numberOfHomes: number,
  ownerAge: number,
  holdingYears: number,
  overrides?: TaxOverrides
): { propertyTax: PropertyTaxResult; comprehensiveTax: ComprehensiveTaxResult; totalAnnual: number } {
  const propertyTax = calculatePropertyTax(officialPrice, numberOfHomes, overrides);
  const homes = Math.max(1, numberOfHomes);
  const totalProp = propertyTax.totalPropertyTax * homes;
  const totalPropBaseTax = propertyTax.baseTax * homes;

  const comprehensiveTax = calculateComprehensiveTax(
    totalOfficialPrices,
    homes,
    ownerAge,
    holdingYears,
    overrides,
    totalPropBaseTax
  );
  const totalAnnual = totalProp + comprehensiveTax.totalComprehensiveTax;
  return { propertyTax, comprehensiveTax, totalAnnual };
}
