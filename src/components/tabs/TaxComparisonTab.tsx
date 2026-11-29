import React, { useMemo, useState, useEffect } from 'react';
import { useSimStore } from '../../store/useSimStore';
import { seoulDistricts } from '../../data/seoulDistricts';
import { calculateAnnualHoldingTax, calculateAcquisitionTax, calculateCapitalGainsTax } from '../../engine/taxEngine';
import { calculateHSI, calculateMortgagePayment, findCriticalBaseRate } from '../../engine/stressEngine';
import { formatManWon, formatManWonCompact, formatPercent } from '../../utils/formatters';
import { getHsiColor, getHsiLabel } from '../../utils/colorScale';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer
} from 'recharts';
import {
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  Landmark,
  Wallet,
  ArrowUpRight,
  ArrowDownRight,
  Gauge
} from 'lucide-react';

export default function TaxComparisonTab() {
  const { params, selectedDistrict } = useSimStore();

  // Y축 최대값 제어 (수동 조절 옵션)
  const [taxYMax, setTaxYMax] = useState<number>(0);
  const [costYMax, setCostYMax] = useState<number>(0);

  // 거래세(취득세 & 양도소득세) 시뮬레이션 상태
  const [showTransactionTax, setShowTransactionTax] = useState(false);
  const [acqPriceManual, setAcqPriceManual] = useState(false);
  const [acquisitionPriceInput, setAcquisitionPriceInput] = useState<number>(Math.round(params.propertyPrice * 0.65));

  const activeDistrict = useMemo(
    () => seoulDistricts.find((d) => d.id === selectedDistrict) || seoulDistricts[0],
    [selectedDistrict]
  );

  // 매매가 변경 시 수동 입력 전이라면 취득가액(65%) 자동 연동
  useEffect(() => {
    if (!acqPriceManual) {
      setAcquisitionPriceInput(Math.round(params.propertyPrice * 0.65));
    }
  }, [params.propertyPrice, acqPriceManual]);

  // 2026 현행 기준 상수 파라미터
  const BASELINE_2026 = useMemo(() => ({
    fairValueRatio: 0.60,
    cptMultiplier: 1.0,
    multiHomeSurcharge: false,
    baseRate: 3.0,
    conversionRate: 4.8
  }), []);

  const comparisonData = useMemo(() => {
    const scenarios = [
      { id: '1home', label: '1주택자 (실거주 기준)', shortLabel: '1주택자', homes: 1, desc: '1세대 1주택 단독명의 / 실거주 목적' },
      { id: '2home', label: '2주택자 (일시적/다주택)', shortLabel: '2주택자', homes: 2, desc: '2주택 보유 / 일반 세율 적용' },
      { id: '3home', label: '3주택 이상 (갭투자/임대)', shortLabel: '3주택 이상', homes: 3, desc: '다주택 레버리지 보유 / 중과세율 대상' }
    ];

    return scenarios.map(sc => {
      const officialPrice = params.propertyPrice * 0.69;
      const totalOfficialPrices = officialPrice * sc.homes;

      // 1. 현재 사용자 파라미터 기준 계산
      const holdingTax = calculateAnnualHoldingTax(
        officialPrice,
        totalOfficialPrices,
        sc.homes,
        params.ownerAge,
        params.holdingYears,
        {
          fairValueRatio: params.fairValueRatio,
          cptMultiplier: params.cptMultiplier,
          multiHomeSurcharge: params.multiHomeSurcharge
        }
      );

      const annualMortgage = calculateMortgagePayment(params.mortgagePrincipal, params.baseRate + 1.5, params.mortgageYears);
      const rentalIncomePerExtraHome = params.propertyPrice * 0.5 * (params.conversionRate / 100);
      const rentalIncome = sc.homes > 1 ? Math.round(rentalIncomePerExtraHome * (sc.homes - 1)) : 0;
      const hsiResult = calculateHSI(holdingTax.totalAnnual, annualMortgage, rentalIncome, params.annualIncome, {
        propertyTax: holdingTax.propertyTax.totalPropertyTax * sc.homes,
        comprehensiveTax: holdingTax.comprehensiveTax.totalComprehensiveTax
      });

      // 임계 기준금리 (HSI 70% 위험선 돌파 BOK 기준금리 역산)
      const criticalRate70 = findCriticalBaseRate(
        holdingTax.totalAnnual,
        params.mortgagePrincipal,
        params.mortgageYears,
        rentalIncome,
        params.annualIncome,
        0.70
      );

      // 2. 2026 현행 기준 계산
      const baseHoldingTax = calculateAnnualHoldingTax(
        officialPrice,
        totalOfficialPrices,
        sc.homes,
        params.ownerAge,
        params.holdingYears,
        {
          fairValueRatio: BASELINE_2026.fairValueRatio,
          cptMultiplier: BASELINE_2026.cptMultiplier,
          multiHomeSurcharge: BASELINE_2026.multiHomeSurcharge
        }
      );
      const baseAnnualMortgage = calculateMortgagePayment(params.mortgagePrincipal, BASELINE_2026.baseRate + 1.5, params.mortgageYears);
      const baseRentalIncomePerExtra = params.propertyPrice * 0.5 * (BASELINE_2026.conversionRate / 100);
      const baseRentalIncome = sc.homes > 1 ? Math.round(baseRentalIncomePerExtra * (sc.homes - 1)) : 0;
      const baseHsiResult = calculateHSI(baseHoldingTax.totalAnnual, baseAnnualMortgage, baseRentalIncome, params.annualIncome, {
        propertyTax: baseHoldingTax.propertyTax.totalPropertyTax * sc.homes,
        comprehensiveTax: baseHoldingTax.comprehensiveTax.totalComprehensiveTax
      });

      return {
        ...sc,
        officialPrice,
        totalOfficialPrices,
        holdingTax,
        annualMortgage,
        rentalIncome,
        hsiResult,
        criticalRate70,
        baseHoldingTax,
        baseAnnualMortgage,
        baseRentalIncome,
        baseHsiResult
      };
    });
  }, [params, BASELINE_2026]);

  // 차트 A 데이터: 보유세 (재산세 + 종부세)
  const taxChartData = comparisonData.map(d => ({
    name: d.shortLabel,
    '현재 재산세': Math.round(d.holdingTax.propertyTax.totalPropertyTax * d.homes),
    '현재 종부세': Math.round(d.holdingTax.comprehensiveTax.totalComprehensiveTax),
    '현행 재산세': Math.round(d.baseHoldingTax.propertyTax.totalPropertyTax * d.homes),
    '현행 종부세': Math.round(d.baseHoldingTax.comprehensiveTax.totalComprehensiveTax),
    currentTotal: Math.round(d.holdingTax.totalAnnual),
    baseTotal: Math.round(d.baseHoldingTax.totalAnnual),
    diff: Math.round(d.holdingTax.totalAnnual - d.baseHoldingTax.totalAnnual)
  }));

  // 차트 B 데이터: 연간 총 현금흐름 & 순보유비용
  const costChartData = comparisonData.map(d => {
    const currentNet = d.hsiResult.netAnnualCost;
    const baseNet = d.baseHsiResult.netAnnualCost;
    return {
      name: d.shortLabel,
      '현재 순보유비용': Math.round(currentNet),
      '현행 순보유비용': Math.round(baseNet),
      '현재 원리금': Math.round(d.annualMortgage),
      '현행 원리금': Math.round(d.baseAnnualMortgage),
      currentNet: Math.round(currentNet),
      baseNet: Math.round(baseNet),
      diff: Math.round(currentNet - baseNet)
    };
  });

  const stressPoints = useMemo(() => {
    return [100000, 150000, 250000, 350000, 500000].map(price => {
      const offPrice = price * 0.69;
      const t1 = calculateAnnualHoldingTax(offPrice, offPrice, 1, params.ownerAge, params.holdingYears, params);
      const t3 = calculateAnnualHoldingTax(offPrice, offPrice * 3, 3, params.ownerAge, params.holdingYears, params);
      const mort = calculateMortgagePayment(params.mortgagePrincipal, params.baseRate + 1.5, params.mortgageYears);
      const rent3 = Math.round(price * 0.5 * (params.conversionRate / 100) * 2);
      const hsi1 = calculateHSI(t1.totalAnnual, mort, 0, params.annualIncome).hsi;
      const hsi3 = calculateHSI(t3.totalAnnual, mort, rent3, params.annualIncome).hsi;
      return {
        price,
        hsi1,
        hsi3,
        tax1: t1.totalAnnual,
        tax3: t3.totalAnnual
      };
    });
  }, [params]);

  const transactionTax = useMemo(() => {
    const acq1 = calculateAcquisitionTax(params.propertyPrice, 1, false, 84);
    const acq2NonReg = calculateAcquisitionTax(params.propertyPrice, 2, false, 84);
    const acq2Reg = calculateAcquisitionTax(params.propertyPrice, 2, true, 84);
    const acq3Reg = calculateAcquisitionTax(params.propertyPrice, 3, true, 84);

    const cgtOptions = {
      isRegulated: activeDistrict.isRegulated,
      multiHomeSurcharge: params.multiHomeSurcharge
    };
    const cgt1 = calculateCapitalGainsTax(params.propertyPrice, acquisitionPriceInput, 1, params.holdingYears, params.residenceYears, cgtOptions);
    const cgt3 = calculateCapitalGainsTax(params.propertyPrice, acquisitionPriceInput, 3, params.holdingYears, 0, cgtOptions);

    return { acq1, acq2NonReg, acq2Reg, acq3Reg, cgt1, cgt3 };
  }, [params.propertyPrice, params.holdingYears, params.residenceYears, params.multiHomeSurcharge, acquisitionPriceInput, activeDistrict.isRegulated]);

  return (
    <div className="p-6 space-y-8 text-gray-200 max-w-7xl mx-auto">
      {/* 타이틀 및 헤더 */}
      <div>
        <h2 className="text-2xl font-bold text-gray-100 flex items-center gap-2">
          <TrendingUp className="text-blue-400" />
          1주택 vs 다주택 보유세 &amp; 현금흐름 스트레스 분석
        </h2>
        <p className="text-sm text-gray-400 mt-1">
          2026년 1주택 재산세 특례(43~45%), 종부세 중복과세 공제(종부세법 제9조 제3항) 및 대출 원리금을 반영하여 가구 소득 대비 보유 한계선(HSI)과 임계 금리를 진단합니다.
        </p>
      </div>

      {/* 3개 주택유형별 핵심 요약 카드 */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {comparisonData.map(d => {
          const color = getHsiColor(d.hsiResult.hsi);
          const isDanger = d.hsiResult.hsi >= 0.7;
          const isMyHomeType = (d.homes === 3 ? params.numberOfHomes >= 3 : params.numberOfHomes === d.homes);
          const taxDiff = d.holdingTax.totalAnnual - d.baseHoldingTax.totalAnnual;
          const netCost = d.hsiResult.netAnnualCost;
          const baseNetCost = d.baseHsiResult.netAnnualCost;
          const netDiff = netCost - baseNetCost;
          const monthlyDiscretionary = Math.round(d.hsiResult.discretionaryCashflow / 12);

          return (
            <div
              key={d.id}
              className={`bg-gray-900 rounded-xl p-6 border transition-all relative ${
                isMyHomeType
                  ? 'border-blue-500 ring-1 ring-blue-500/40 shadow-[0_0_20px_rgba(59,130,246,0.12)]'
                  : isDanger
                  ? 'border-red-500/50 shadow-[0_0_15px_rgba(239,68,68,0.12)]'
                  : 'border-gray-800'
              }`}
            >
              {isMyHomeType && (
                <span className="absolute -top-2.5 left-4 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-600 text-white shadow">
                  내 보유 유형
                </span>
              )}
              <div className="flex justify-between items-start mb-3">
                <div>
                  <h3 className="text-lg font-bold text-gray-100">{d.label}</h3>
                  <p className="text-xs text-gray-400 mt-0.5">{d.desc}</p>
                </div>
                <span
                  className="px-2.5 py-1 rounded-full text-xs font-bold shrink-0"
                  style={{ backgroundColor: `${color}25`, color }}
                >
                  HSI: {formatPercent(d.hsiResult.hsi)}
                </span>
              </div>

              <div className="space-y-2.5 my-4 text-sm">
                <div className="flex justify-between border-b border-gray-800 pb-1.5">
                  <span className="text-gray-400">총 공시가격</span>
                  <span className="font-semibold text-gray-300">{formatManWon(d.totalOfficialPrices)}</span>
                </div>
                <div className="flex justify-between border-b border-gray-800 pb-1.5">
                  <span className="text-gray-400">연간 재산세</span>
                  <span className="font-semibold text-blue-400">{formatManWon(d.hsiResult.annualPropertyTax)}</span>
                </div>
                <div className="flex justify-between border-b border-gray-800 pb-1.5">
                  <span className="text-gray-400">연간 종합부동산세</span>
                  <span className="font-semibold text-orange-400">{formatManWon(d.hsiResult.annualComprehensiveTax)}</span>
                </div>
                <div className="flex justify-between border-b border-gray-800 pb-1.5 bg-gray-800/40 px-2 py-1 rounded">
                  <span className="text-gray-300 font-bold">총 보유세 합계</span>
                  <div className="text-right">
                    <span className="font-bold text-gray-100">{formatManWon(d.holdingTax.totalAnnual)}</span>
                    {Math.round(taxDiff) !== 0 && (
                      <div className={`text-[11px] font-bold flex items-center justify-end gap-0.5 ${taxDiff > 0 ? 'text-red-400' : 'text-emerald-400'}`}>
                        {taxDiff > 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
                        현행대비 {taxDiff > 0 ? `+${formatManWon(taxDiff)}` : formatManWon(taxDiff)}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex justify-between border-b border-gray-800 pb-1.5">
                  <span className="text-gray-400">연간 대출 원리금</span>
                  <span className="font-semibold text-purple-400">{formatManWon(d.annualMortgage)}</span>
                </div>
                {d.homes > 1 && (
                  <div className="flex justify-between border-b border-gray-800 pb-1.5">
                    <span className="text-gray-400">임대 수익 (월세 {d.homes - 1}채)</span>
                    <span className="font-semibold text-emerald-400">+{formatManWon(d.rentalIncome)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-2">
                  <span className="text-gray-200 font-bold">순 연간 지출 (Net Cost)</span>
                  <div className="text-right">
                    <span className="font-bold text-base text-red-400">{formatManWon(netCost)}</span>
                    {Math.round(netDiff) !== 0 && (
                      <div className={`text-[11px] font-bold flex items-center justify-end gap-0.5 ${netDiff > 0 ? 'text-red-400' : 'text-emerald-400'}`}>
                        {netDiff > 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
                        현행대비 {netDiff > 0 ? `+${formatManWon(netDiff)}` : formatManWon(netDiff)}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* 월 가처분 잉여 현금흐름 & 임계 기준금리 */}
              <div className="bg-gray-800/50 rounded-lg p-2.5 text-[11px] space-y-1.5 border border-gray-800 mb-3">
                <div className="flex justify-between">
                  <span className="text-gray-400">생계비 제외 월 잉여현금</span>
                  <span className={`font-bold ${monthlyDiscretionary < 0 ? 'text-red-400' : 'text-emerald-400'}`}>
                    {monthlyDiscretionary >= 0 ? `+${formatManWon(monthlyDiscretionary)}/월` : `${formatManWon(monthlyDiscretionary)}/월 (적자)`}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-gray-400 flex items-center gap-1">
                    <Gauge size={11} className="text-amber-400" /> 위험선(HSI 70%) 임계금리
                  </span>
                  <span className="font-bold text-amber-300">
                    {d.criticalRate70 === null
                      ? '15%↑ 안전'
                      : d.criticalRate70 === 0
                      ? '이미 초과'
                      : `기준금리 ${d.criticalRate70.toFixed(2)}%`}
                  </span>
                </div>
              </div>

              <div
                className="p-3 rounded-lg flex items-center justify-between text-xs font-semibold"
                style={{ backgroundColor: `${color}15`, color }}
              >
                <span>보유 스트레스 진단</span>
                <span>{getHsiLabel(d.hsiResult.hsi)}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* 2개 분리형 차트 듀얼 뷰: 차트 A (보유세) & 차트 B (순현금흐름) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* ===================== [차트 A] 연간 보유세 비교 ===================== */}
        <div className="bg-gray-900 p-6 rounded-xl border border-gray-800 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex justify-between items-start gap-2">
              <div>
                <h3 className="text-base font-bold text-gray-100 flex items-center gap-2">
                  <Landmark size={18} className="text-orange-400" />
                  차트 A. 연간 보유세 비교 (재산세 · 종부세)
                </h3>
                <p className="text-xs text-gray-400 mt-1">
                  각 주택별 <strong className="text-gray-200">[현재 시나리오]</strong> vs <strong className="text-gray-400">[2026 현행]</strong> 누적 막대 비교
                </p>
              </div>
              <button
                onClick={() => setTaxYMax(taxYMax === 0 ? 5000 : 0)}
                className={`px-2.5 py-1 rounded border text-xs transition-colors shrink-0 ${
                  taxYMax > 0 ? 'bg-blue-600/30 border-blue-500 text-blue-300' : 'bg-gray-800 border-gray-700 text-gray-400'
                }`}
              >
                {taxYMax > 0 ? `Y축 고정: ${formatManWonCompact(taxYMax)}` : 'Y축: 자동'}
              </button>
            </div>

            {taxYMax > 0 && (
              <div className="mt-3 p-2.5 bg-gray-800/60 rounded-lg border border-gray-700/60 text-xs space-y-1">
                <div className="flex justify-between text-gray-300 font-semibold">
                  <span>보유세 Y축 최대값 조절</span>
                  <span className="text-orange-400">{formatManWon(taxYMax)}</span>
                </div>
                <input
                  type="range"
                  min={1000}
                  max={20000}
                  step={500}
                  value={taxYMax}
                  onChange={(e) => setTaxYMax(Number(e.target.value))}
                  className="w-full h-1.5 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-orange-500"
                />
              </div>
            )}
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={taxChartData} margin={{ top: 15, right: 20, left: 10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                <XAxis dataKey="name" stroke="#9ca3af" tick={{ fill: '#d1d5db', fontSize: 12 }} />
                <YAxis
                  stroke="#9ca3af"
                  domain={taxYMax > 0 ? [0, taxYMax] : [0, 'auto']}
                  tickFormatter={(v) => formatManWonCompact(v)}
                  tick={{ fill: '#9ca3af', fontSize: 11 }}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (active && payload && payload.length) {
                      const data = payload[0].payload;
                      return (
                        <div className="bg-gray-900 border border-gray-700 p-3 rounded-lg shadow-xl text-xs space-y-2">
                          <div className="font-bold text-gray-100 border-b border-gray-800 pb-1">{label} 보유세 상세</div>
                          <div className="space-y-1">
                            <div className="flex justify-between gap-4 text-blue-400">
                              <span>• 현재 재산세</span>
                              <span className="font-semibold">{formatManWon(data['현재 재산세'])}</span>
                            </div>
                            <div className="flex justify-between gap-4 text-orange-400">
                              <span>• 현재 종부세</span>
                              <span className="font-semibold">{formatManWon(data['현재 종부세'])}</span>
                            </div>
                            <div className="flex justify-between gap-4 font-bold text-gray-100 pt-1 border-t border-gray-800">
                              <span>= 현재 총보유세</span>
                              <span>{formatManWon(data.currentTotal)}</span>
                            </div>
                          </div>
                          <div className="pt-1.5 border-t border-gray-800 text-gray-400">
                            <div className="flex justify-between gap-4">
                              <span>• 2026 현행 총보유세</span>
                              <span className="text-gray-300 font-semibold">{formatManWon(data.baseTotal)}</span>
                            </div>
                            <div className="flex justify-between gap-4 pt-1 font-bold">
                              <span>변동 격차</span>
                              <span className={data.diff > 0 ? 'text-red-400' : data.diff < 0 ? 'text-emerald-400' : 'text-gray-300'}>
                                {data.diff > 0 ? `+${formatManWon(data.diff)} 증가` : data.diff < 0 ? `${formatManWon(data.diff)} 감소` : '동일'}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Legend wrapperStyle={{ color: '#d1d5db', fontSize: '11px' }} />
                <Bar dataKey="현재 재산세" stackId="current" fill="#3b82f6" name="현재 재산세" />
                <Bar dataKey="현재 종부세" stackId="current" fill="#f97316" name="현재 종부세" radius={[4, 4, 0, 0]} />
                <Bar dataKey="현행 재산세" stackId="baseline" fill="#64748b" name="2026 현행 재산세" opacity={0.6} />
                <Bar dataKey="현행 종부세" stackId="baseline" fill="#c2410c" name="2026 현행 종부세" radius={[4, 4, 0, 0]} opacity={0.5} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="p-2.5 bg-gray-800/40 rounded-lg text-[11px] text-gray-400 flex items-center justify-between border border-gray-800">
            <span>💡 <strong>진한 막대</strong>: 현재 시나리오 | <strong>연한 막대</strong>: 2026 현행 기준</span>
            <span className="text-orange-400 font-semibold">높이 차이 = 세금 변동분</span>
          </div>
        </div>

        {/* ===================== [차트 B] 연간 금융비용 & 순보유비용 ===================== */}
        <div className="bg-gray-900 p-6 rounded-xl border border-gray-800 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex justify-between items-start gap-2">
              <div>
                <h3 className="text-base font-bold text-gray-100 flex items-center gap-2">
                  <Wallet size={18} className="text-red-400" />
                  차트 B. 연간 순보유비용 &amp; 대출원리금 비교
                </h3>
                <p className="text-xs text-gray-400 mt-1">
                  세금 + 대출원리금 - 임대수입이 반영된 실제 가계 순부담액(Net Cost) 비교
                </p>
              </div>
              <button
                onClick={() => setCostYMax(costYMax === 0 ? 10000 : 0)}
                className={`px-2.5 py-1 rounded border text-xs transition-colors shrink-0 ${
                  costYMax > 0 ? 'bg-purple-600/30 border-purple-500 text-purple-300' : 'bg-gray-800 border-gray-700 text-gray-400'
                }`}
              >
                {costYMax > 0 ? `Y축 고정: ${formatManWonCompact(costYMax)}` : 'Y축: 자동'}
              </button>
            </div>

            {costYMax > 0 && (
              <div className="mt-3 p-2.5 bg-gray-800/60 rounded-lg border border-gray-700/60 text-xs space-y-1">
                <div className="flex justify-between text-gray-300 font-semibold">
                  <span>순지출 Y축 최대값 조절</span>
                  <span className="text-purple-400">{formatManWon(costYMax)}</span>
                </div>
                <input
                  type="range"
                  min={2000}
                  max={30000}
                  step={1000}
                  value={costYMax}
                  onChange={(e) => setCostYMax(Number(e.target.value))}
                  className="w-full h-1.5 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-purple-500"
                />
              </div>
            )}
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={costChartData} margin={{ top: 15, right: 20, left: 10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                <XAxis dataKey="name" stroke="#9ca3af" tick={{ fill: '#d1d5db', fontSize: 12 }} />
                <YAxis
                  stroke="#9ca3af"
                  domain={costYMax > 0 ? [0, costYMax] : [0, 'auto']}
                  tickFormatter={(v) => formatManWonCompact(v)}
                  tick={{ fill: '#9ca3af', fontSize: 11 }}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (active && payload && payload.length) {
                      const data = payload[0].payload;
                      return (
                        <div className="bg-gray-900 border border-gray-700 p-3 rounded-lg shadow-xl text-xs space-y-2">
                          <div className="font-bold text-gray-100 border-b border-gray-800 pb-1">{label} 지출 상세</div>
                          <div className="space-y-1">
                            <div className="flex justify-between gap-4 text-red-400 font-bold">
                              <span>• 현재 순보유비용</span>
                              <span>{formatManWon(data['현재 순보유비용'])}</span>
                            </div>
                            <div className="flex justify-between gap-4 text-gray-400">
                              <span>• 2026 현행 순비용</span>
                              <span className="text-gray-300 font-semibold">{formatManWon(data['현행 순보유비용'])}</span>
                            </div>
                            <div className="flex justify-between gap-4 text-purple-400">
                              <span>• 현재 대출 원리금</span>
                              <span className="font-semibold">{formatManWon(data['현재 원리금'])}</span>
                            </div>
                          </div>
                          <div className="pt-1.5 border-t border-gray-800 flex justify-between gap-4 font-bold">
                            <span>순부담 변동</span>
                            <span className={data.diff > 0 ? 'text-red-400' : data.diff < 0 ? 'text-emerald-400' : 'text-gray-300'}>
                              {data.diff > 0 ? `+${formatManWon(data.diff)} 가중` : data.diff < 0 ? `${formatManWon(data.diff)} 완화` : '동일'}
                            </span>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Legend wrapperStyle={{ color: '#d1d5db', fontSize: '11px' }} />
                <Bar dataKey="현재 순보유비용" fill="#ef4444" name="현재 순보유비용" radius={[4, 4, 0, 0]} />
                <Bar dataKey="현행 순보유비용" fill="#991b1b" opacity={0.5} name="2026 현행 순비용" radius={[4, 4, 0, 0]} />
                <Bar dataKey="현재 원리금" fill="#8b5cf6" name="현재 원리금" radius={[4, 4, 0, 0]} />
                <Bar dataKey="현행 원리금" fill="#5b21b6" opacity={0.5} name="2026 현행 원리금" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="p-2.5 bg-gray-800/40 rounded-lg text-[11px] text-gray-400 flex items-center justify-between border border-gray-800">
            <span>💡 <strong>순보유비용</strong> = 보유세 + 대출원리금 - 월세수입</span>
            <span className="text-red-400 font-semibold">빨간 막대 = 최종 순지출액</span>
          </div>
        </div>
      </div>

      {/* 거래세(취득세 & 양도소득세) 모의 진단 카드 */}
      <div className="bg-gray-900 p-6 rounded-xl border border-gray-800 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-800 pb-3">
          <div>
            <h3 className="text-lg font-bold text-gray-100 flex items-center gap-2">
              <Landmark size={18} className="text-blue-400" />
              거래세 모의 계산 (취득세 &amp; 양도소득세 정밀 진단)
            </h3>
            <p className="text-xs text-gray-400 mt-0.5">
              현재 매매가({formatManWon(params.propertyPrice)}) · {activeDistrict.name}({activeDistrict.isRegulated ? '조정대상지역' : '비조정지역'}) 기준 지방세법 제151조 취득세 및 양도소득세를 계산합니다.
            </p>
          </div>
          <button
            onClick={() => setShowTransactionTax(!showTransactionTax)}
            className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-xs text-blue-400 font-bold transition-colors self-start sm:self-auto border border-gray-700"
          >
            {showTransactionTax ? '▲ 접기' : '▼ 거래세 계산기 펼치기'}
          </button>
        </div>

        {showTransactionTax && (
          <div className="space-y-5">
            {/* 1. 취득세 비교 카드 */}
            <div>
              <h4 className="text-xs font-bold text-gray-300 uppercase tracking-wider mb-2">
                1. 신규 매수 시 취득세 비교 (전용 84㎡, 지방교육세·농특세 정확 반영)
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 bg-gray-800/60 rounded-lg border border-gray-700">
                  <div className="flex justify-between text-gray-400">
                    <span>1주택 취득 (표준)</span>
                    <span className="text-emerald-400 font-bold">{(transactionTax.acq1.baseRate * 100).toFixed(1)}%</span>
                  </div>
                  <div className="text-base font-extrabold text-gray-100 mt-1">
                    {formatManWon(transactionTax.acq1.totalAcquisitionTax)}
                  </div>
                  <div className="text-[10px] text-gray-400 mt-1">
                    본세 {formatManWon(transactionTax.acq1.baseTax)} + 지방교육세 {formatManWon(transactionTax.acq1.localEducationTax)}
                  </div>
                </div>

                <div className="p-3 bg-gray-800/60 rounded-lg border border-gray-700">
                  <div className="flex justify-between text-gray-400">
                    <span>2주택 취득 (조정지역)</span>
                    <span className="text-orange-400 font-bold">8.0% 중과</span>
                  </div>
                  <div className="text-base font-extrabold text-orange-400 mt-1">
                    {formatManWon(transactionTax.acq2Reg.totalAcquisitionTax)}
                  </div>
                  <div className="text-[10px] text-gray-400 mt-1">
                    비조정지역 시: {formatManWon(transactionTax.acq2NonReg.totalAcquisitionTax)} (지방교육세 0.4%·농특세 0.6%)
                  </div>
                </div>

                <div className="p-3 bg-gray-800/60 rounded-lg border border-gray-700">
                  <div className="flex justify-between text-gray-400">
                    <span>3주택 이상 취득 (조정)</span>
                    <span className="text-red-400 font-bold">12.0% 중과</span>
                  </div>
                  <div className="text-base font-extrabold text-red-400 mt-1">
                    {formatManWon(transactionTax.acq3Reg.totalAcquisitionTax)}
                  </div>
                  <div className="text-[10px] text-gray-400 mt-1">
                    본세 {formatManWon(transactionTax.acq3Reg.baseTax)} + 교육세/농특세 {formatManWon(transactionTax.acq3Reg.localEducationTax + transactionTax.acq3Reg.ruralSpecialTax)}
                  </div>
                </div>
              </div>
            </div>

            {/* 2. 양도소득세 비교 카드 */}
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                <h4 className="text-xs font-bold text-gray-300 uppercase tracking-wider">
                  2. 현재 매각 시 양도소득세 비교 ({activeDistrict.isRegulated ? '조정지역 실거주 2년 요건 적용' : '비조정지역 기준'})
                </h4>
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-gray-400">과거 취득가액:</span>
                  <input
                    type="number"
                    min="0"
                    value={acquisitionPriceInput}
                    onChange={(e) => {
                      setAcqPriceManual(true);
                      setAcquisitionPriceInput(Math.max(0, Number(e.target.value) || 0));
                    }}
                    step={5000}
                    className="bg-gray-800 border border-gray-700 rounded px-2 py-0.5 text-right text-gray-100 w-28 text-xs font-bold"
                  />
                  <span className="text-gray-400">만원</span>
                  {acqPriceManual && (
                    <button
                      onClick={() => {
                        setAcqPriceManual(false);
                        setAcquisitionPriceInput(Math.round(params.propertyPrice * 0.65));
                      }}
                      className="text-[10px] px-2 py-0.5 bg-gray-800 hover:bg-gray-700 text-blue-400 rounded border border-gray-700"
                    >
                      65% 자동
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                {/* 1주택자 */}
                <div className="p-4 bg-gray-800/60 rounded-lg border border-gray-700 space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-emerald-400">1세대 1주택자 (실거주 비과세/장특공)</span>
                    <span className="text-[10px] bg-emerald-950/80 text-emerald-400 px-2 py-0.5 rounded border border-emerald-800/40 font-semibold">
                      {(!activeDistrict.isRegulated || params.residenceYears >= 2) && params.holdingYears >= 2
                        ? '12억 비과세 충족'
                        : '비과세 요건 미충족'}
                    </span>
                  </div>
                  <div className="space-y-1 text-gray-300">
                    <div className="flex justify-between">
                      <span className="text-gray-400">총 양도차익 (필요경비 2% 차감):</span>
                      <span>{formatManWon(transactionTax.cgt1.gain)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-400">과세대상 차익:</span>
                      <span>{formatManWon(transactionTax.cgt1.taxableGain)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-400">장기보유특별공제(보유{params.holdingYears}년/거주{params.residenceYears}년):</span>
                      <span className="text-emerald-400 font-semibold">-{formatManWon(transactionTax.cgt1.longTermDeduction)}</span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-gray-700/60 font-bold">
                      <span className="text-gray-200">최종 납부 양도세(지방세 포함):</span>
                      <span className="text-base text-emerald-400 font-black">{formatManWon(transactionTax.cgt1.totalCapitalGainsTax)}</span>
                    </div>
                  </div>
                </div>

                {/* 다주택자 */}
                <div className="p-4 bg-gray-800/60 rounded-lg border border-gray-700 space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-red-400">3주택 이상 다주택자</span>
                    <span className="text-[10px] bg-red-950/80 text-red-400 px-2 py-0.5 rounded border border-red-800/40 font-semibold">
                      {transactionTax.cgt3.surchargeApplied ? '+30%p 중과 (장특공 배제)' : '일반과세 (중과 유예)'}
                    </span>
                  </div>
                  <div className="space-y-1 text-gray-300">
                    <div className="flex justify-between">
                      <span className="text-gray-400">총 양도차익 (필요경비 2% 차감):</span>
                      <span>{formatManWon(transactionTax.cgt3.gain)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-400">과세표준:</span>
                      <span>{formatManWon(transactionTax.cgt3.taxableIncome)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-400">일반 장특공(보유{params.holdingYears}년):</span>
                      <span className="text-gray-400">-{formatManWon(transactionTax.cgt3.longTermDeduction)}</span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-gray-700/60 font-bold">
                      <span className="text-gray-200">최종 납부 양도세(지방세 포함):</span>
                      <span className="text-base text-red-400 font-black">{formatManWon(transactionTax.cgt3.totalCapitalGainsTax)}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 주택 가격대별 HSI 스트레스 테이블 */}
      <div className="bg-gray-900 p-6 rounded-xl border border-gray-800">
        <h3 className="text-lg font-bold mb-1 text-gray-100">주택 매매가별 보유 한계선(HSI) 비교</h3>
        <p className="text-xs text-gray-400 mb-4">
          가구 연소득({formatManWon(params.annualIncome)}) 기준, 주택 가격 상승 시 1주택자와 3주택자의 HSI 위험도 전이
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left text-gray-300">
            <thead className="text-xs text-gray-400 uppercase bg-gray-800/60 border-b border-gray-700">
              <tr>
                <th className="px-6 py-3">주택 매매가 (1채 기준)</th>
                <th className="px-6 py-3">1주택 연간세금</th>
                <th className="px-6 py-3">1주택 HSI</th>
                <th className="px-6 py-3">3주택 연간세금</th>
                <th className="px-6 py-3">3주택 HSI</th>
                <th className="px-6 py-3">다주택 매도 압력</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800">
              {stressPoints.map((row, idx) => {
                const color1 = getHsiColor(row.hsi1);
                const color3 = getHsiColor(row.hsi3);
                const isClosest = Math.abs(row.price - params.propertyPrice) <= 30000;

                return (
                  <tr
                    key={idx}
                    className={`transition-colors ${isClosest ? 'bg-blue-950/30' : 'hover:bg-gray-800/40'}`}
                  >
                    <td className="px-6 py-4 font-bold text-gray-100 flex items-center gap-2">
                      {formatManWon(row.price)}
                      {isClosest && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-600/30 text-blue-300 border border-blue-500/40">
                          근접
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4">{formatManWon(row.tax1)}</td>
                    <td className="px-6 py-4">
                      <span className="px-2 py-0.5 rounded font-bold text-xs" style={{ backgroundColor: `${color1}20`, color: color1 }}>
                        {formatPercent(row.hsi1)}
                      </span>
                    </td>
                    <td className="px-6 py-4 font-semibold text-orange-400">{formatManWon(row.tax3)}</td>
                    <td className="px-6 py-4">
                      <span className="px-2 py-0.5 rounded font-bold text-xs" style={{ backgroundColor: `${color3}20`, color: color3 }}>
                        {formatPercent(row.hsi3)} ({getHsiLabel(row.hsi3).split(' ')[0]})
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      {row.hsi3 >= 1.0 ? (
                        <span className="text-red-500 font-bold flex items-center gap-1">
                          <AlertTriangle size={14} /> 패닉셀/급매 출회
                        </span>
                      ) : row.hsi3 >= 0.7 ? (
                        <span className="text-orange-400 font-medium">적극적 매도 검토</span>
                      ) : (
                        <span className="text-emerald-400 font-medium flex items-center gap-1">
                          <CheckCircle2 size={14} /> 보유 여력 충분
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
