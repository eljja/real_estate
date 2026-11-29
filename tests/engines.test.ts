import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { seoulDistricts } from '../src/data/seoulDistricts.ts';
import { scenarioPresets } from '../src/data/scenarioPresets.ts';
import { formatManWon, formatManWonCompact } from '../src/utils/formatters.ts';
import {
  calculatePropertyTax,
  calculateComprehensiveTax,
  calculateAcquisitionTax,
  calculateCapitalGainsTax,
  calculateAnnualHoldingTax
} from '../src/engine/taxEngine.ts';
import {
  calculateHSI,
  calculateMortgagePayment,
  calculateCrashRiskScore,
  findCriticalBaseRate
} from '../src/engine/stressEngine.ts';
import { analyzeJeonse } from '../src/engine/jeonseEngine.ts';
import { forecastDistrict, generateTimeSeriesProjection } from '../src/engine/forecastEngine.ts';
import { calculateAllIndicators } from '../src/engine/bubbleIndicators.ts';
import { analyzeAllDistricts, buildForecastParams } from '../src/engine/districtAnalyzer.ts';

describe('1. Data Integrity & Formatters', () => {
  it('formatManWon handles negative numbers, zero, and non-finite values cleanly', () => {
    assert.equal(formatManWon(0), '0원');
    assert.equal(formatManWon(15000), '1억 5,000만원');
    assert.equal(formatManWon(-5000), '-5,000만원');
    assert.equal(formatManWon(-15000), '-1억 5,000만원');
    assert.equal(formatManWon(NaN), '0원');
  });

  it('formatManWonCompact handles negative values in 억 unit', () => {
    assert.equal(formatManWonCompact(-15000), '-1.5억');
    assert.equal(formatManWonCompact(-20000), '-2억');
  });

  it('scenarioPresets uses percentage-point units (-30..+30) for jeonseChange matching UI slider', () => {
    const hardLanding = scenarioPresets.find(p => p.id === 'hard_landing');
    const extreme = scenarioPresets.find(p => p.id === 'extreme_stress');
    const liquidity = scenarioPresets.find(p => p.id === 'liquidity');
    assert.ok(hardLanding && extreme && liquidity);
    assert.equal(hardLanding.params.jeonseChange, -20);
    assert.equal(extreme.params.jeonseChange, -30);
    assert.equal(liquidity.params.jeonseChange, 15);
  });

  it('seoulDistricts has 25 unique districts with populationGrowthRate field', () => {
    assert.equal(seoulDistricts.length, 25);
    for (const d of seoulDistricts) {
      assert.equal(typeof (d as any).populationGrowthRate, 'number', `${d.id} missing populationGrowthRate`);
      assert.ok(d.avgSalePrice > d.avgJeonsePrice, `${d.id} salePrice must exceed jeonsePrice`);
      assert.ok(Math.abs(d.avgJeonsePrice / d.avgSalePrice - d.jeonseRatio) < 0.01);
    }
  });
});

describe('2. Korean Tax Law & Conservation Laws (taxEngine)', () => {
  it('Acquisition local education tax follows Local Tax Act Art. 151 (10% of baseTax for standard, 0.4% of price for surcharge)', () => {
    // 15억 1주택: baseRate=3%, baseTax=4500만, localEducationTax=450만 (0.3% of 15억)
    const acq1 = calculateAcquisitionTax(150000, 1, false, 84);
    assert.equal(Math.round(acq1.baseTax), 4500);
    assert.equal(Math.round(acq1.localEducationTax), 450);

    // 15억 2주택 조정: baseRate=8%, baseTax=12000만, localEducationTax=600만 (0.4% of 15억)
    const acq2 = calculateAcquisitionTax(150000, 2, true, 84);
    assert.equal(Math.round(acq2.baseTax), 12000);
    assert.equal(Math.round(acq2.localEducationTax), 600);
  });

  it('Property tax preserves 1-home special fair value ratio (43~45%) under baseline 0.60 override', () => {
    const base1Home = calculatePropertyTax(50000, 1); // no override -> 44%
    const withDefaultOverride = calculatePropertyTax(50000, 1, { fairValueRatio: 0.60 });
    assert.equal(Math.round(base1Home.taxBase), Math.round(withDefaultOverride.taxBase));
  });

  it('CRT progressive curve is strictly continuous & monotonically non-decreasing across bracket boundaries', () => {
    const boundaries = [30000, 60000, 120000, 250000, 500000, 940000];
    for (const mult of [0.5, 1.0, 2.0]) {
      for (const b of boundaries) {
        const below = calculateComprehensiveTax(90000 + b / 0.6 - 10, 3, 45, 5, {
          fairValueRatio: 0.6,
          cptMultiplier: mult,
          multiHomeSurcharge: true
        });
        const above = calculateComprehensiveTax(90000 + b / 0.6 + 10, 3, 45, 5, {
          fairValueRatio: 0.6,
          cptMultiplier: mult,
          multiHomeSurcharge: true
        });
        assert.ok(above.totalComprehensiveTax >= below.totalComprehensiveTax, `Discontinuity at boundary ${b}, mult=${mult}`);
        assert.ok(above.totalComprehensiveTax - below.totalComprehensiveTax < 100, `Jump too large at boundary ${b}, mult=${mult}`);
      }
    }
  });

  it('Capital gains tax enforces 2-year residence for 1-home exemption in regulated areas and supports multi-home surcharge', () => {
    // 1주택 조정지역 거주 0년 -> 12억 비과세 불가
    const noResReg = calculateCapitalGainsTax(120000, 80000, 1, 5, 0, { isRegulated: true });
    assert.ok(noResReg.totalCapitalGainsTax > 0);

    // 1주택 조정지역 거주 2년 이상 -> 12억 이하 전액 비과세
    const withResReg = calculateCapitalGainsTax(120000, 80000, 1, 5, 2, { isRegulated: true });
    assert.equal(withResReg.totalCapitalGainsTax, 0);

    // 다주택 중과 ON 시 양도세가 일반보다 커야 함
    const multiNormal = calculateCapitalGainsTax(150000, 100000, 3, 5, 0, { isRegulated: true, multiHomeSurcharge: false });
    const multiSurcharge = calculateCapitalGainsTax(150000, 100000, 3, 5, 0, { isRegulated: true, multiHomeSurcharge: true });
    assert.ok(multiSurcharge.totalCapitalGainsTax > multiNormal.totalCapitalGainsTax);
  });
});

describe('3. Stress & Cashflow Conservation (stressEngine)', () => {
  it('calculateHSI preserves exact propertyTax & comprehensiveTax breakdown and positive net cashflow', () => {
    // 1주택자 종부세 0원인 경우
    const res = calculateHSI(300, 2000, 0, 7000, { propertyTax: 300, comprehensiveTax: 0 });
    assert.equal(res.annualPropertyTax, 300);
    assert.equal(res.annualComprehensiveTax, 0);

    // 임대수입이 보유비용 초과 시 잉여 현금흐름에 수익 반영
    const cashflowPositive = calculateHSI(500, 1000, 3000, 7000);
    const cashflowZero = calculateHSI(500, 1000, 1500, 7000);
    assert.ok(cashflowPositive.discretionaryCashflow > cashflowZero.discretionaryCashflow);
    assert.equal(cashflowPositive.hsi, 0);
  });

  it('CRS populationRisk reflects demographic growth rate rather than penalizing small CBD districts', () => {
    const yongsan = seoulDistricts.find(d => d.id === 'yongsan')!;
    const dobong = seoulDistricts.find(d => d.id === 'dobong')!;
    const rYongsan = calculateCrashRiskScore(yongsan, 0.5, 0);
    const rDobong = calculateCrashRiskScore(dobong, 0.5, 0);
    assert.ok(rDobong.populationRisk > rYongsan.populationRisk, 'Dobong (aging/outflow) should have higher population risk than Yongsan (CBD)');
  });
});

describe('4. Jeonse Reverse-Jeonse Physics (jeonseEngine)', () => {
  it('Reverse jeonse auction liquidation risk increases (not decreases!) as market drops', () => {
    const nowon = seoulDistricts.find(d => d.id === 'nowon')!;
    const analysis = analyzeJeonse({
      salePrice: nowon.avgSalePrice, // 81,000
      currentJeonse: nowon.avgJeonsePrice, // 51,000 (63%)
      originalJeonse: nowon.avgJeonsePrice,
      officialPrice: nowon.avgOfficialPrice,
      monthlyRentDeposit: nowon.monthlyRentDeposit,
      monthlyRent: nowon.monthlyRent,
      baseRate: 3.0,
      jeonseChangeRate: -0.2
    });

    const flat = analysis.sensitivityMatrix.find(s => s.dropRate === 0)!;
    const crash30 = analysis.sensitivityMatrix.find(s => s.dropRate === -0.30)!;
    assert.equal(flat.auctionLiquidationRisk, false);
    assert.equal(crash30.auctionLiquidationRisk, true, 'At -30% jeonse & correlated sale price drop, original deposit exceeds auction value');
  });
});

describe('5. Econometric & Physics Laws in Forecasting (forecastEngine)', () => {
  it('Uses true 30-year annuity DSR (no perpetuity singularity at low rates) & bounded damping', () => {
    const gangnam = seoulDistricts.find(d => d.id === 'gangnam')!;
    const boom = forecastDistrict(gangnam, {
      baseRate: 1.0,
      jeonseChangeRate: 0.30,
      dsrLimit: 0.60,
      ltvLimit: 0.90,
      taxBurdenChange: -0.5,
      supplyChange: 0
    }, 0.25, 25);

    const crash = forecastDistrict(gangnam, {
      baseRate: 6.0,
      jeonseChangeRate: -0.30,
      dsrLimit: 0.20,
      ltvLimit: 0.10,
      taxBurdenChange: 1.5,
      supplyChange: 0.5
    }, 1.2, 85);

    assert.ok(boom.priceChangeRate3Year > 0 && boom.priceChangeRate3Year <= 65, `Boom 3Y rate out of physical bounds: ${boom.priceChangeRate3Year}%`);
    assert.ok(crash.priceChangeRate3Year < 0 && crash.priceChangeRate3Year >= -50, `Crash 3Y rate out of physical bounds: ${crash.priceChangeRate3Year}%`);
    assert.ok(crash.predicted3YearPrice >= gangnam.avgSalePrice * 0.45, 'Price cannot collapse below fundamental replacement floor');
  });

  it('Time-series trajectory matches BOTH 1Y (4Q) and 3Y (12Q) targets and expands uncertainty by sqrt(t)', () => {
    const songpa = seoulDistricts.find(d => d.id === 'songpa')!;
    const fParams = {
      baseRate: 4.5,
      jeonseChangeRate: -0.15,
      dsrLimit: 0.35,
      ltvLimit: 0.50,
      taxBurdenChange: 0.5,
      supplyChange: 0
    };
    const forecast = forecastDistrict(songpa, fParams, 0.75, 55);
    const ts = generateTimeSeriesProjection(songpa, fParams, 12, forecast);

    assert.equal(ts.length, 12);
    assert.equal(ts[11].basePrice, forecast.predicted3YearPrice);
    assert.ok(Math.abs(ts[3].basePrice - forecast.predicted1YearPrice) / forecast.predicted1YearPrice < 0.02, '4Q must match 1Y forecast within 2%');

    // Diffusion cone sqrt(t): band ratio at Q4 vs Q1 should be ~2.0 (sqrt(4)/sqrt(1)), not 4.0
    const span1 = (ts[0].bullPrice - ts[0].basePrice) / ts[0].basePrice;
    const span4 = (ts[3].bullPrice - ts[3].basePrice) / ts[3].basePrice;
    const ratio = span4 / span1;
    assert.ok(ratio > 1.7 && ratio < 2.3, `Expected sqrt(4)=2.0 diffusion ratio, got ${ratio}`);
  });

  it('Forecast returns transparent factor decomposition matching direction', () => {
    const nowon = seoulDistricts.find(d => d.id === 'nowon')!;
    const forecast = forecastDistrict(nowon, {
      baseRate: 5.0,
      jeonseChangeRate: -0.2,
      dsrLimit: 0.35,
      ltvLimit: 0.5,
      taxBurdenChange: 0.5,
      supplyChange: 0
    }, 0.9, 75);

    assert.ok((forecast as any).factors, 'Forecast must include factor breakdown');
    assert.ok(typeof (forecast as any).factors.rateAndDsr === 'number');
    assert.ok(typeof (forecast as any).factors.meanReversion === 'number');
  });
});

describe('6. Macroeconomic Bubble Indicators Reactivity (bubbleIndicators)', () => {
  it("Tobin's Q reacts to market price changes (fixed replacement cost basis) and macro stress indicators react to rate/DSR", () => {
    const lowStress = calculateAllIndicators({
      medianPrice: 100000,
      medianIncome: 7000,
      mortgageRate: 3.5,
      ltvRatio: 0.7,
      dsrLimit: 0.5,
      jeonseRatio: 0.55,
      conversionRate: 4.0,
      baseRate: 2.0
    } as any);

    const highStress = calculateAllIndicators({
      medianPrice: 180000,
      medianIncome: 7000,
      mortgageRate: 7.0,
      ltvRatio: 0.4,
      dsrLimit: 0.3,
      jeonseRatio: 0.55,
      conversionRate: 6.5,
      baseRate: 5.5
    } as any);

    const tobinLow = lowStress.find(i => i.nameEn.includes("Tobin"))!;
    const tobinHigh = highStress.find(i => i.nameEn.includes("Tobin"))!;
    assert.ok(tobinHigh.value > tobinLow.value, `Tobin's Q must rise with price (${tobinLow.value} vs ${tobinHigh.value})`);

    const delinqLow = lowStress.find(i => i.nameEn.includes("Delinquency"))!;
    const delinqHigh = highStress.find(i => i.nameEn.includes("Delinquency"))!;
    assert.ok(delinqHigh.value > delinqLow.value, 'Delinquency spike must increase with higher baseRate');

    const mosLow = lowStress.find(i => i.nameEn.includes("Months"))!;
    const mosHigh = highStress.find(i => i.nameEn.includes("Months"))!;
    assert.ok(mosHigh.value > mosLow.value, 'Months of supply must increase under tighter DSR/higher rate');
  });
});

describe('7. Full 25-District × 6-Preset Physical Invariance & Critical Rate Solver', () => {
  const baseSimParams = {
    baseRate: 3.0,
    fairValueRatio: 0.6,
    cptMultiplier: 1.0,
    multiHomeSurcharge: false,
    ltvLimit: 0.7,
    dsrLimit: 0.4,
    jeonseChange: 0,
    conversionRate: 4.8,
    propertyPrice: 150000,
    numberOfHomes: 1,
    annualIncome: 7000,
    holdingYears: 5,
    residenceYears: 5,
    ownerAge: 45,
    mortgagePrincipal: 50000,
    mortgageYears: 30,
    crsWeights: {
      jeonse: 0.25,
      gap: 0.20,
      hsi: 0.20,
      supply: 0.15,
      liquidity: 0.10,
      population: 0.10
    }
  };

  it('All 150 (25 districts × 6 presets) states produce finite, bounded values with strict macro monotonicity', () => {
    const avgCrsByPreset: Record<string, number> = {};
    const avg3YChangeByPreset: Record<string, number> = {};

    for (const preset of scenarioPresets) {
      const merged = { ...baseSimParams, ...preset.params };
      const analyzed = analyzeAllDistricts(merged);
      const fParams = buildForecastParams(merged);
      assert.equal(analyzed.length, 25);

      let crsSum = 0;
      let changeSum = 0;
      for (const d of analyzed) {
        assert.ok(Number.isFinite(d.risk.totalCrs) && d.risk.totalCrs >= 0 && d.risk.totalCrs <= 100);
        assert.ok(Number.isFinite(d.forecast.predicted3YearPrice) && d.forecast.predicted3YearPrice > 0);
        const ts = generateTimeSeriesProjection(d, fParams, 12, d.forecast);
        assert.equal(ts[3].basePrice, d.forecast.predicted1YearPrice);
        assert.equal(ts[11].basePrice, d.forecast.predicted3YearPrice);
        assert.ok(ts.every(pt => pt.bearPrice <= pt.basePrice && pt.basePrice <= pt.bullPrice));
        crsSum += d.risk.totalCrs;
        changeSum += d.forecast.priceChangeRate3Year;
      }
      avgCrsByPreset[preset.id] = crsSum / 25;
      avg3YChangeByPreset[preset.id] = changeSum / 25;
    }

    assert.ok(
      avgCrsByPreset['extreme_stress'] > avgCrsByPreset['hard_landing'] &&
      avgCrsByPreset['hard_landing'] > avgCrsByPreset['current'] &&
      avgCrsByPreset['current'] > avgCrsByPreset['liquidity'],
      `Expected monotonic CRS ordering, got ${JSON.stringify(avgCrsByPreset)}`
    );

    assert.ok(
      avg3YChangeByPreset['liquidity'] > avg3YChangeByPreset['current'] &&
      avg3YChangeByPreset['current'] > avg3YChangeByPreset['hard_landing'] &&
      avg3YChangeByPreset['hard_landing'] > avg3YChangeByPreset['extreme_stress'],
      `Expected monotonic 3Y forecast ordering, got ${JSON.stringify(avg3YChangeByPreset)}`
    );
  });

  it('findCriticalBaseRate binary solver accurately finds the 70% HSI danger threshold rate', () => {
    const crit = findCriticalBaseRate(400, 60000, 30, 0, 7000, 0.70);
    assert.ok(crit !== null && crit > 0 && crit < 12, `Expected valid critical rate, got ${crit}`);
    const mortAtCrit = calculateMortgagePayment(60000, crit + 1.5, 30);
    const hsiAtCrit = calculateHSI(400, mortAtCrit, 0, 7000).hsi;
    assert.ok(Math.abs(hsiAtCrit - 0.70) < 0.01, `HSI at critical rate ${crit}% was ${hsiAtCrit}, expected ~0.70`);
  });
});

