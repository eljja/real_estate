import React, { useMemo, useState, useEffect } from 'react';
import { useSimStore, type RegionFilter } from '../../store/useSimStore';
import { analyzeAllDistricts } from '../../engine/districtAnalyzer';
import { analyzeJeonse } from '../../engine/jeonseEngine';
import { getCrashRiskColor } from '../../utils/colorScale';
import { formatManWon, formatPercent } from '../../utils/formatters';
import { MapPin, Flame, Building, ShieldAlert, Waves, X } from 'lucide-react';

// 서울시 25개 자치구 실제 지형 반영 그리드 (한강 이북 14구 / 한강 이남 11구)
const NORTH_OF_HANGANG: (string | null)[][] = [
  [null, 'gangbuk', 'dobong', 'nowon', null, null],
  ['eunpyeong', 'seodaemun', 'jongno', 'seongbuk', 'dongdaemun', 'jungnang'],
  [null, 'mapo', 'jung', 'yongsan', 'seongdong', 'gwangjin']
];

const SOUTH_OF_HANGANG: (string | null)[][] = [
  ['gangseo', 'yeongdeungpo', 'dongjak', 'seocho', 'gangnam', 'gangdong'],
  ['yangcheon', 'guro', 'gwanak', null, 'songpa', null],
  [null, 'geumcheon', null, null, null, null]
];

export default function SeoulMapTab() {
  const { params, selectedDistrict, setSelectedDistrict, regionFilter, setRegionFilter } = useSimStore();
  const [viewMode, setViewMode] = useState<'map' | 'table'>('map');
  const [sortBy, setSortBy] = useState<'crs' | 'jeonseRatio' | 'price' | 'fireSale'>('crs');
  const [showJeonseModal, setShowJeonseModal] = useState(false);

  // ESC 키로 역전세 모달 닫기
  useEffect(() => {
    if (!showJeonseModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowJeonseModal(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showJeonseModal]);

  // 단일 진실 공급원(SSOT): 구별 실제 소득·매매가·전세가 기반 CRS 2.0
  const districtAnalysis = useMemo(() => analyzeAllDistricts(params), [params]);

  const filteredDistricts = useMemo(() => {
    if (regionFilter === 'all') return districtAnalysis;
    return districtAnalysis.filter(d => d.region.includes(regionFilter));
  }, [districtAnalysis, regionFilter]);

  const activeDistrict = useMemo(() => {
    const id = selectedDistrict || 'gangnam';
    return districtAnalysis.find(d => d.id === id) || districtAnalysis[0];
  }, [selectedDistrict, districtAnalysis]);

  // 전세 & 갭투자 정밀 분석 엔진 결합
  const jeonseAnalysis = useMemo(() => {
    return analyzeJeonse({
      salePrice: activeDistrict.avgSalePrice,
      currentJeonse: activeDistrict.avgJeonsePrice,
      originalJeonse: activeDistrict.avgJeonsePrice,
      officialPrice: activeDistrict.avgOfficialPrice,
      monthlyRentDeposit: activeDistrict.monthlyRentDeposit,
      monthlyRent: activeDistrict.monthlyRent,
      baseRate: params.baseRate,
      jeonseChangeRate: params.jeonseChange / 100
    });
  }, [activeDistrict, params.baseRate, params.jeonseChange]);

  const sortedDistricts = useMemo(() => {
    const list = [...filteredDistricts];
    if (sortBy === 'crs') return list.sort((a, b) => b.risk.totalCrs - a.risk.totalCrs);
    if (sortBy === 'jeonseRatio') return list.sort((a, b) => b.jeonseRatio - a.jeonseRatio);
    if (sortBy === 'price') return list.sort((a, b) => b.avgSalePrice - a.avgSalePrice);
    if (sortBy === 'fireSale') return list.sort((a, b) => b.risk.fireSaleProbability - a.risk.fireSaleProbability);
    return list;
  }, [filteredDistricts, sortBy]);

  const renderDistrictRows = (rows: (string | null)[][]) =>
    rows.map((row, rIdx) =>
      row.map((districtId, cIdx) => {
        if (!districtId) {
          return <div key={`${rIdx}-${cIdx}`} className="aspect-[1.1] rounded-lg bg-transparent" />;
        }
        const d = districtAnalysis.find(x => x.id === districtId);
        if (!d) return null;

        const isSelected = activeDistrict.id === d.id;
        const isMatched = regionFilter === 'all' || d.region.includes(regionFilter);
        const crsColor = getCrashRiskColor(d.risk.totalCrs);

        return (
          <button
            type="button"
            key={d.id}
            onClick={() => setSelectedDistrict(d.id)}
            className={`aspect-[1.1] p-2 rounded-xl flex flex-col justify-between text-left cursor-pointer transition-all border ${
              isSelected
                ? 'ring-2 ring-blue-400 border-white scale-105 shadow-xl z-10'
                : 'hover:scale-[1.03] border-gray-800 hover:border-gray-600'
            } ${!isMatched ? 'opacity-25 saturate-50' : 'opacity-100'}`}
            style={{
              backgroundColor: `${crsColor}18`,
              borderColor: isSelected ? '#60a5fa' : `${crsColor}45`
            }}
          >
            <div className="flex justify-between items-start w-full">
              <span className="text-[11px] font-bold text-gray-100 leading-tight">{d.name}</span>
              <span className="w-2 h-2 rounded-full shrink-0 mt-0.5" style={{ backgroundColor: crsColor }} />
            </div>
            <div>
              <div className="text-[9px] text-gray-400">CRS 위험도</div>
              <div className="text-sm font-black leading-tight" style={{ color: crsColor }}>
                {d.risk.totalCrs.toFixed(1)}점
              </div>
            </div>
            <div className="flex justify-between w-full text-[9px] text-gray-400 border-t border-gray-800/60 pt-0.5">
              <span>전세 {Math.round(d.jeonseRatio * 100)}%</span>
              <span className="text-red-400 font-bold">급매 {d.risk.fireSaleProbability}%</span>
            </div>
          </button>
        );
      })
    );

  const subRiskBars = [
    { label: '역전세 · 전세가율 위험', weight: '25%', value: activeDistrict.risk.jeonseRisk, color: 'bg-cyan-500' },
    { label: '갭투자 · 다주택 집중도', weight: '20%', value: activeDistrict.risk.gapInvestmentRisk, color: 'bg-orange-500' },
    { label: '다주택 HSI 부채상환 압력', weight: '20%', value: activeDistrict.risk.multiHomeHsiRisk, color: 'bg-red-500' },
    { label: '향후 3년 입주물량 · 미분양', weight: '15%', value: activeDistrict.risk.supplyInventoryRisk, color: 'bg-yellow-500' },
    { label: '거래 유동성 위축 (금리/DSR)', weight: '10%', value: activeDistrict.risk.liquidityContractionRisk, color: 'bg-purple-500' },
    { label: `인구 구조 (${activeDistrict.populationGrowthRate >= 0 ? '+' : ''}${activeDistrict.populationGrowthRate}%/년)`, weight: '10%', value: activeDistrict.risk.populationRisk, color: 'bg-pink-500' }
  ];

  return (
    <div className="p-6 space-y-6 text-gray-200 max-w-7xl mx-auto">
      {/* 탭 헤더 */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-2xl font-bold text-gray-100 flex items-center gap-2">
              <MapPin className="text-blue-400" />
              서울 25개 자치구 시장 붕괴 위험도 (CRS 2.0)
            </h2>
            <span className="bg-red-950/80 text-red-400 border border-red-800/40 text-[11px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
              <Flame size={12} /> 구별 실소득·유동성 실시간 반영
            </span>
          </div>
          <p className="text-xs text-gray-400 mt-1">
            전세가율(25%) &middot; 갭투자(20%) &middot; 자치구별 다주택 HSI(20%) &middot; 입주물량(15%) &middot; 유동성 경색(10%) &middot; 인구 증감률(10%) 종합 평가
          </p>
        </div>

        {/* 권역 필터 및 뷰 모드 전환 버튼 */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap bg-gray-900 p-1 rounded-lg border border-gray-800 text-xs">
            {(['all', '동남권', '도심', '서남권', '동북권', '서북권'] as RegionFilter[]).map((r) => (
              <button
                key={r}
                onClick={() => setRegionFilter(r)}
                className={`px-2.5 py-1 rounded transition-colors font-medium ${
                  regionFilter === r ? 'bg-blue-600 text-white font-bold' : 'text-gray-400 hover:text-gray-200'
                }`}
              >
                {r === 'all' ? '전체 구' : r}
              </button>
            ))}
          </div>

          <div className="flex bg-gray-900 p-1 rounded-lg border border-gray-800 text-xs">
            <button
              onClick={() => setViewMode('map')}
              className={`px-3 py-1 rounded font-semibold transition-colors ${
                viewMode === 'map' ? 'bg-gray-800 text-blue-400' : 'text-gray-400'
              }`}
            >
              지리 모식도
            </button>
            <button
              onClick={() => setViewMode('table')}
              className={`px-3 py-1 rounded font-semibold transition-colors ${
                viewMode === 'table' ? 'bg-gray-800 text-blue-400' : 'text-gray-400'
              }`}
            >
              상세 순위표
            </button>
          </div>
        </div>
      </div>

      {/* 메인 뷰 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* 좌측 2열: 모식도 / 테이블 */}
        <div className="lg:col-span-2 bg-gray-900 rounded-xl p-6 border border-gray-800 flex flex-col justify-between">
          {viewMode === 'map' ? (
            <>
              <div>
                <div className="flex flex-wrap justify-between items-center gap-2 mb-4">
                  <span className="text-xs font-semibold text-gray-300 flex items-center gap-1.5">
                    <Building size={14} className="text-blue-400" />
                    서울시 25개 자치구 지형 모식도 (클릭 시 우측 상세 분석)
                  </span>
                  <div className="flex items-center gap-2.5 text-[11px] text-gray-400">
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500"></span>안전(&lt;45)</span>
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-yellow-500"></span>주의(&lt;65)</span>
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-orange-500"></span>위험(&lt;80)</span>
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500"></span>붕괴위기(80+)</span>
                  </div>
                </div>

                {/* 모바일 가로 스크롤 안전 래퍼 */}
                <div className="overflow-x-auto pb-2">
                  <div className="min-w-[540px] space-y-2.5">
                    {/* 한강 이북 14개 구 */}
                    <div className="grid grid-cols-6 gap-2.5">
                      {renderDistrictRows(NORTH_OF_HANGANG)}
                    </div>

                    {/* 한강 수계 시각적 구분 배너 */}
                    <div className="flex items-center gap-2 py-1 px-3 rounded-lg bg-gradient-to-r from-sky-950/70 via-blue-900/50 to-sky-950/70 border border-sky-700/40 text-[11px] text-sky-300 font-semibold">
                      <Waves size={14} className="text-sky-400 shrink-0" />
                      <span>한강 수계 (Hangang River)</span>
                      <span className="ml-auto text-[10px] text-sky-400/80">▲ 강북 14구 &nbsp;|&nbsp; ▼ 강남 11구</span>
                    </div>

                    {/* 한강 이남 11개 구 */}
                    <div className="grid grid-cols-6 gap-2.5">
                      {renderDistrictRows(SOUTH_OF_HANGANG)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-gray-800 flex flex-wrap items-center justify-between text-[11px] text-gray-400 gap-2">
                <span>💡 <strong>권역 필터 &amp; 실시간 연동</strong>: 상단 권역 버튼으로 해당 지역만 하이라이트할 수 있습니다.</span>
                <span>선택 구: <strong className="text-gray-200">{activeDistrict.name}</strong> ({activeDistrict.region})</span>
              </div>
            </>
          ) : (
            <div className="overflow-x-auto">
              <div className="flex justify-between items-center mb-3">
                <span className="text-xs text-gray-400">자치구 정밀 통계 순위표 ({sortedDistricts.length}개 구)</span>
                <div className="flex items-center gap-1.5 text-xs text-gray-400">
                  <span>정렬:</span>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as 'crs' | 'jeonseRatio' | 'price' | 'fireSale')}
                    className="bg-gray-800 border border-gray-700 text-gray-200 text-xs rounded px-2 py-1"
                  >
                    <option value="crs">CRS 위험 점수순</option>
                    <option value="fireSale">급매 출회 확률순</option>
                    <option value="jeonseRatio">전세가율 높은순</option>
                    <option value="price">평균 매매가순</option>
                  </select>
                </div>
              </div>

              <table className="w-full text-xs text-left text-gray-300">
                <thead className="bg-gray-800/80 text-gray-400 uppercase">
                  <tr>
                    <th className="px-3.5 py-2.5">구 이름</th>
                    <th className="px-3.5 py-2.5">권역</th>
                    <th className="px-3.5 py-2.5">위험 점수(CRS)</th>
                    <th className="px-3.5 py-2.5">급매 출회 확률</th>
                    <th className="px-3.5 py-2.5">전세가율</th>
                    <th className="px-3.5 py-2.5">평균 매매가</th>
                    <th className="px-3.5 py-2.5">취약 유형</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800">
                  {sortedDistricts.map(d => {
                    const color = getCrashRiskColor(d.risk.totalCrs);
                    const isSelected = activeDistrict.id === d.id;

                    return (
                      <tr
                        key={d.id}
                        onClick={() => setSelectedDistrict(d.id)}
                        className={`cursor-pointer transition-colors ${isSelected ? 'bg-blue-950/50' : 'hover:bg-gray-800/50'}`}
                      >
                        <td className="px-3.5 py-2.5 font-bold text-gray-100 flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: color }}></span>
                          {d.name}
                        </td>
                        <td className="px-3.5 py-2.5 text-gray-400">{d.region.split(' ')[0]}</td>
                        <td className="px-3.5 py-2.5 font-extrabold" style={{ color }}>
                          {d.risk.totalCrs.toFixed(1)}점 ({d.risk.crsLevel})
                        </td>
                        <td className="px-3.5 py-2.5 font-bold text-red-400">{d.risk.fireSaleProbability}%</td>
                        <td className="px-3.5 py-2.5 font-semibold">{formatPercent(d.jeonseRatio)}</td>
                        <td className="px-3.5 py-2.5 font-medium text-gray-200">{formatManWon(d.avgSalePrice)}</td>
                        <td className="px-3.5 py-2.5">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-gray-800 text-gray-300">
                            {d.risk.vulnerabilityType}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* 우측 1열: 자치구 정밀 진단 카드 */}
        <div className="bg-gray-900 rounded-xl p-6 border border-gray-800 space-y-5">
          <div className="flex justify-between items-start gap-2 border-b border-gray-800 pb-4">
            <div>
              <span className="text-xs text-blue-400 font-bold">{activeDistrict.region}</span>
              <h3 className="text-2xl font-black text-gray-100 mt-0.5">{activeDistrict.name}</h3>
              <p className="text-xs text-gray-400 mt-1">{activeDistrict.characteristics}</p>
            </div>
            <div
              className="px-3 py-2 rounded-xl text-center shadow-lg shrink-0"
              style={{
                backgroundColor: `${getCrashRiskColor(activeDistrict.risk.totalCrs)}25`,
                color: getCrashRiskColor(activeDistrict.risk.totalCrs),
                border: `1px solid ${getCrashRiskColor(activeDistrict.risk.totalCrs)}50`
              }}
            >
              <div className="text-[10px] uppercase font-bold">CRS 2.0 종합</div>
              <div className="text-xl font-black">{activeDistrict.risk.totalCrs.toFixed(1)}점</div>
              <div className="text-[10px] font-bold mt-0.5">{activeDistrict.risk.crsLevel}</div>
            </div>
          </div>

          {/* 6대 하위 리스크 게이지 바 (6개 전체 투명 노출) */}
          <div className="space-y-2 text-xs bg-gray-800/40 p-3.5 rounded-lg border border-gray-800">
            <div className="font-bold text-gray-200 mb-1.5 flex items-center justify-between">
              <span>6대 리스크 구성 분석</span>
              <span className="text-[10px] text-red-400 font-semibold flex items-center gap-1">
                <Flame size={12} /> 급매 확률 {activeDistrict.risk.fireSaleProbability}%
              </span>
            </div>

            {subRiskBars.map((bar, idx) => (
              <div key={idx}>
                <div className="flex justify-between text-gray-400 mb-0.5 text-[11px]">
                  <span>
                    {bar.label} <span className="text-[10px] text-gray-500">({bar.weight})</span>
                  </span>
                  <span className="font-bold text-gray-200">{bar.value}점</span>
                </div>
                <div className="w-full bg-gray-700 h-1.5 rounded-full overflow-hidden">
                  <div className={`${bar.color} h-full rounded-full transition-all`} style={{ width: `${bar.value}%` }} />
                </div>
              </div>
            ))}
          </div>

          {/* 역전세 스트레스 & HUG 126% 보증 진단 */}
          <div className="bg-blue-950/30 border border-blue-900/50 rounded-lg p-3.5 space-y-2.5 text-xs">
            <div className="flex justify-between items-center">
              <span className="font-bold text-blue-300 flex items-center gap-1">
                <ShieldAlert size={14} className="text-blue-400" />
                HUG 안심전세 126% 보증 진단
              </span>
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                jeonseAnalysis.canGetHugGuarantee ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'
              }`}>
                {jeonseAnalysis.canGetHugGuarantee ? '보증 가입 가능' : '보증 한도 초과'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px] text-gray-300 pt-1">
              <div>
                <span className="text-gray-400">HUG 보증 한도:</span> {formatManWon(jeonseAnalysis.hugGuaranteeLimit)}
              </div>
              <div>
                <span className="text-gray-400">갭투자 레버리지:</span> {jeonseAnalysis.leverage}배
              </div>
              <div>
                <span className="text-gray-400">집값 +10% ROE:</span>{' '}
                <span className="text-blue-400 font-semibold">+{jeonseAnalysis.roeOn10PercentGain}%</span>
              </div>
              <div>
                <span className="text-gray-400">집값 -10% ROE:</span>{' '}
                <span className="text-red-400 font-semibold">{jeonseAnalysis.roeOn10PercentLoss}%</span>
              </div>
            </div>

            <button
              onClick={() => setShowJeonseModal(true)}
              className="w-full mt-2 py-1.5 bg-blue-600/80 hover:bg-blue-600 text-white rounded font-bold text-[11px] transition-colors"
            >
              역전세 하락률별 보증금 결손 매트릭스 보기 &rarr;
            </button>
          </div>

          {/* 주요 수치 요약 */}
          <div className="space-y-2 text-xs">
            <div className="flex justify-between border-b border-gray-800 pb-1.5">
              <span className="text-gray-400">평균 매매가 / 구 평균 연소득</span>
              <span className="font-bold text-gray-100">
                {formatManWon(activeDistrict.avgSalePrice)} / {formatManWon(activeDistrict.avgHouseholdIncome)}
              </span>
            </div>
            <div className="flex justify-between border-b border-gray-800 pb-1.5">
              <span className="text-gray-400">평균 전세가 (전세가율)</span>
              <span className="font-semibold text-gray-200">
                {formatManWon(activeDistrict.avgJeonsePrice)} ({formatPercent(activeDistrict.jeonseRatio)})
              </span>
            </div>
            <div className="flex justify-between border-b border-gray-800 pb-1.5">
              <span className="text-gray-400">향후 3년 입주 예정 물량</span>
              <span className="font-semibold text-blue-400">{activeDistrict.supplyNext3Years.toLocaleString()} 세대</span>
            </div>
            <div className="flex justify-between border-b border-gray-800 pb-1.5">
              <span className="text-gray-400">다주택자 보유 비중</span>
              <span className="font-semibold text-orange-400">{activeDistrict.multiHomeHoldingRatio}%</span>
            </div>
            {activeDistrict.jeonseDropAmount > 0 && (
              <div className="flex justify-between border-b border-gray-800 pb-1.5 bg-red-950/40 p-2 rounded text-red-300">
                <span>현재 시나리오 호당 반환 결손액</span>
                <span className="font-bold text-red-400">-{formatManWon(activeDistrict.jeonseDropAmount)}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 역전세 민감도 모달 */}
      {showJeonseModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setShowJeonseModal(false)}
        >
          <div
            className="bg-gray-900 border border-gray-700 rounded-2xl max-w-2xl w-full p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-start border-b border-gray-800 pb-3">
              <div>
                <span className="text-xs text-blue-400 font-bold">{activeDistrict.name} 역전세 스트레스 진단</span>
                <h3 className="text-lg font-black text-gray-100 mt-0.5">전세가 하락 시나리오별 임대인 결손금 &amp; 경매 깡통 매트릭스</h3>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  기존 계약 보증금({formatManWon(activeDistrict.avgJeonsePrice)}) 반환 기준, 전세 하락 시 매매가 동반 조정(베타 0.65) 및 경매 낙찰가율 78% 반영
                </p>
              </div>
              <button
                onClick={() => setShowJeonseModal(false)}
                aria-label="모달 닫기"
                className="p-1 rounded-lg bg-gray-800 text-gray-400 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            <div className="overflow-x-auto text-xs">
              <table className="w-full text-left text-gray-300">
                <thead className="bg-gray-800 text-gray-400 uppercase text-[10px]">
                  <tr>
                    <th className="px-3 py-2">전세가 변동</th>
                    <th className="px-3 py-2">예상 전세가</th>
                    <th className="px-3 py-2">연동 예상 매매가</th>
                    <th className="px-3 py-2">호당 반환 결손금</th>
                    <th className="px-3 py-2">경매 깡통 위험</th>
                    <th className="px-3 py-2">위험 등급</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800">
                  {jeonseAnalysis.sensitivityMatrix.map((sc, i) => (
                    <tr key={i} className="hover:bg-gray-800/50">
                      <td className="px-3 py-2.5 font-bold text-gray-100">{sc.dropRatePercent}</td>
                      <td className="px-3 py-2.5">{formatManWon(sc.projectedJeonse)}</td>
                      <td className="px-3 py-2.5 text-gray-400">{formatManWon(sc.projectedSalePrice)}</td>
                      <td className="px-3 py-2.5 font-bold text-red-400">
                        {sc.shortfallAmount > 0 ? `-${formatManWon(sc.shortfallAmount)}` : '없음 (정상)'}
                      </td>
                      <td className="px-3 py-2.5">
                        {sc.auctionLiquidationRisk ? (
                          <span className="text-red-400 font-bold">경매 손실권 진입</span>
                        ) : (
                          <span className="text-emerald-400">원금 보전</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          sc.distressLevel === '깡통전세' ? 'bg-red-500/30 text-red-300' :
                          sc.distressLevel === '위험' ? 'bg-orange-500/30 text-orange-300' :
                          sc.distressLevel === '경고' ? 'bg-yellow-500/30 text-yellow-300' :
                          sc.distressLevel === '주의' ? 'bg-blue-500/20 text-blue-300' :
                          'bg-emerald-500/20 text-emerald-300'
                        }`}>
                          {sc.distressLevel}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => setShowJeonseModal(false)}
                className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
