import React, { useMemo, useState } from 'react';
import { useSimStore, type RegionFilter } from '../../store/useSimStore';
import { seoulDistricts } from '../../data/seoulDistricts';
import { analyzeAllDistricts, buildForecastParams } from '../../engine/districtAnalyzer';
import { generateTimeSeriesProjection } from '../../engine/forecastEngine';
import { formatManWon, formatManWonCompact } from '../../utils/formatters';
import {
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
  ResponsiveContainer
} from 'recharts';
import {
  TrendingDown,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  AlertTriangle,
  Flame,
  Search,
  Layers
} from 'lucide-react';

export default function SimulationTab() {
  const { params, selectedDistrict, setSelectedDistrict, regionFilter, setRegionFilter } = useSimStore();
  const [searchQuery, setSearchQuery] = useState('');

  // 단일 진실 공급원(SSOT): 25개 자치구 실제 HSI·CRS 피드백이 결합된 예측
  const analyzedDistricts = useMemo(() => analyzeAllDistricts(params), [params]);
  const forecastParams = useMemo(() => buildForecastParams(params), [params]);

  const activeAnalyzed = useMemo(() => {
    const id = selectedDistrict || 'gangnam';
    return analyzedDistricts.find(d => d.id === id) || analyzedDistricts[0];
  }, [selectedDistrict, analyzedDistricts]);

  const currentForecast = activeAnalyzed.forecast;

  const timeSeries = useMemo(() => {
    return generateTimeSeriesProjection(activeAnalyzed, forecastParams, 12, currentForecast);
  }, [activeAnalyzed, forecastParams, currentForecast]);

  const filteredForecasts = useMemo(() => {
    return analyzedDistricts.filter(d => {
      const matchRegion = regionFilter === 'all' || d.region.includes(regionFilter);
      const matchSearch = d.name.includes(searchQuery) || d.region.includes(searchQuery);
      return matchRegion && matchSearch;
    });
  }, [analyzedDistricts, regionFilter, searchQuery]);

  const factorItems = [
    { key: 'rateAndDsr', label: '금리 · 스트레스DSR 여력', val: currentForecast.factors.rateAndDsr },
    { key: 'jeonseMomentum', label: '전세가 · 갭 레버리지 전이', val: currentForecast.factors.jeonseMomentum },
    { key: 'supplyShock', label: '향후 3년 입주물량 수급', val: currentForecast.factors.supplyShock },
    { key: 'taxAndPolicy', label: '보유세 · 규제 · 재건축', val: currentForecast.factors.taxAndPolicy },
    { key: 'meanReversion', label: '이론 균형가 복원력', val: currentForecast.factors.meanReversion }
  ];

  const getBadgeStyle = (dir: string) => {
    switch (dir) {
      case 'crash':
        return 'bg-red-500/20 text-red-400 border border-red-500/40';
      case 'down':
        return 'bg-orange-500/20 text-orange-400 border border-orange-500/40';
      case 'surge':
        return 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
      case 'up':
        return 'bg-blue-500/20 text-blue-400 border border-blue-500/40';
      default:
        return 'bg-gray-700 text-gray-200 border border-gray-600';
    }
  };

  return (
    <div className="p-6 space-y-8 text-gray-200 max-w-7xl mx-auto">
      {/* 탭 헤더 */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-2xl font-bold text-gray-100 flex items-center gap-2">
              <TrendingDown className="text-blue-400" />
              시나리오 기반 3개년(12분기) 주택가격 궤적 시뮬레이션
            </h2>
            <span className="bg-blue-950/80 text-blue-400 border border-blue-800/40 text-[11px] font-bold px-2 py-0.5 rounded-full">
              GBM √t 확산 · 균형 복원력 모델
            </span>
          </div>
          <p className="text-xs text-gray-400 mt-1">
            30년 스트레스 DSR(+1.2%p) &middot; 포터바 사용자비용 이론 균형가 &middot; 비선형 감쇠 응답과 브라운 운동(σ√t) 신뢰구간을 결합하여 예측합니다.
          </p>
        </div>

        {/* 자치구 선택 셀렉터 */}
        <div className="flex items-center gap-2 self-start md:self-auto bg-gray-900 p-1 rounded-lg border border-gray-800">
          <span className="text-xs text-gray-400 ml-2">분석 대상:</span>
          <select
            aria-label="분석 대상 자치구 선택"
            value={activeAnalyzed.id}
            onChange={(e) => setSelectedDistrict(e.target.value)}
            className="bg-gray-800 border border-gray-700 text-gray-100 text-xs font-bold rounded-md px-3 py-1.5 focus:border-blue-500 focus:outline-none cursor-pointer"
          >
            {seoulDistricts.map(d => (
              <option key={d.id} value={d.id}>
                {d.name} ({formatManWon(d.avgSalePrice)})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 상단: 12분기 시계열 밴드 차트 & 핵심 요약 지표 */}
      <div className="bg-gray-900 p-6 rounded-xl border border-gray-800 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-gray-800 pb-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-xl font-extrabold text-gray-100">{activeAnalyzed.name} 향후 3개년 시계열 궤적</h3>
              <span className={`px-2.5 py-0.5 rounded text-xs font-bold ${getBadgeStyle(currentForecast.riskDirection)}`}>
                {currentForecast.riskLabel}
              </span>
              <span className="text-[11px] px-2 py-0.5 rounded bg-gray-800 text-gray-300 border border-gray-700">
                연 변동성 σ: {currentForecast.volatilityAnnual}%
              </span>
            </div>
            <p className="text-xs text-gray-400 mt-1">{currentForecast.riskSummary}</p>
          </div>

          {/* 4개 핵심 예측 수치 칩 */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="bg-gray-800/80 p-2.5 rounded-lg border border-gray-700 text-center">
              <div className="text-[10px] text-gray-400">현재 시세</div>
              <div className="text-sm font-bold text-gray-100">{formatManWon(activeAnalyzed.avgSalePrice)}</div>
            </div>
            <div className="bg-gray-800/80 p-2.5 rounded-lg border border-gray-700 text-center">
              <div className="text-[10px] text-amber-400">이론 균형가(P*)</div>
              <div className="text-sm font-bold text-amber-300">{formatManWon(currentForecast.fundamentalPrice)}</div>
            </div>
            <div className="bg-gray-800/80 p-2.5 rounded-lg border border-gray-700 text-center">
              <div className="text-[10px] text-gray-400">1년 후 (4Q)</div>
              <div className={`text-sm font-extrabold ${currentForecast.priceChangeRate1Year < 0 ? 'text-red-400' : 'text-blue-400'}`}>
                {formatManWon(currentForecast.predicted1YearPrice)}
                <span className="text-[10px] ml-1">({currentForecast.priceChangeRate1Year > 0 ? '+' : ''}{currentForecast.priceChangeRate1Year}%)</span>
              </div>
            </div>
            <div className="bg-gray-800/80 p-2.5 rounded-lg border border-gray-700 text-center">
              <div className="text-[10px] text-gray-400">3년 후 (12Q)</div>
              <div className={`text-sm font-black ${currentForecast.priceChangeRate3Year < 0 ? 'text-red-400' : 'text-blue-400'}`}>
                {formatManWon(currentForecast.predicted3YearPrice)}
                <span className="text-[10px] ml-1">({currentForecast.priceChangeRate3Year > 0 ? '+' : ''}{currentForecast.priceChangeRate3Year}%)</span>
              </div>
            </div>
          </div>
        </div>

        {/* Recharts ComposedChart: True Range Area [bearPrice, bullPrice] + Reference Lines */}
        <div className="h-[350px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={timeSeries} margin={{ top: 15, right: 30, left: 15, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
              <XAxis dataKey="quarterLabel" stroke="#9ca3af" tick={{ fill: '#d1d5db', fontSize: 12 }} />
              <YAxis
                stroke="#9ca3af"
                domain={['auto', 'auto']}
                tickFormatter={(v) => formatManWonCompact(v)}
                tick={{ fill: '#9ca3af', fontSize: 11 }}
              />
              <Tooltip
                content={({ active, payload, label }) => {
                  if (active && payload && payload.length) {
                    const data = payload[0].payload;
                    const diffPct = (((data.basePrice - activeAnalyzed.avgSalePrice) / activeAnalyzed.avgSalePrice) * 100).toFixed(1);
                    return (
                      <div className="bg-gray-900 border border-gray-700 p-3 rounded-lg shadow-xl text-xs space-y-1.5">
                        <div className="font-bold text-gray-100 border-b border-gray-800 pb-1">
                          경과 시점: {label}
                        </div>
                        <div className="flex justify-between gap-4 text-blue-400 font-bold">
                          <span>• 기준 예측 매매가</span>
                          <span>{formatManWon(data.basePrice)} ({Number(diffPct) > 0 ? '+' : ''}{diffPct}%)</span>
                        </div>
                        <div className="flex justify-between gap-4 text-emerald-400">
                          <span>• 예상 전세가</span>
                          <span>{formatManWon(data.jeonsePrice)}</span>
                        </div>
                        <div className="flex justify-between gap-4 text-gray-400 text-[11px] pt-1 border-t border-gray-800">
                          <span>80% 확산 신뢰구간 (σ√t)</span>
                          <span>{formatManWon(data.bearPrice)} ~ {formatManWon(data.bullPrice)}</span>
                        </div>
                      </div>
                    );
                  }
                  return null;
                }}
              />
              <Legend wrapperStyle={{ color: '#d1d5db', fontSize: '11px', paddingTop: '10px' }} />

              {/* 현재 시세 & 이론 균형가 기준 점선 */}
              <ReferenceLine
                y={activeAnalyzed.avgSalePrice}
                stroke="#9ca3af"
                strokeDasharray="3 3"
                label={{ value: '현재가', position: 'insideTopRight', fill: '#9ca3af', fontSize: 10 }}
              />
              <ReferenceLine
                y={currentForecast.fundamentalPrice}
                stroke="#f59e0b"
                strokeDasharray="5 5"
                label={{ value: '균형가 P*', position: 'insideBottomRight', fill: '#f59e0b', fontSize: 10 }}
              />

              {/* 순수 Bear~Bull 신뢰구간 Range Band */}
              <Area
                type="monotone"
                dataKey="confidenceBand"
                stroke="none"
                fill="#3b82f6"
                fillOpacity={0.18}
                name="80% 신뢰구간 (Bear~Bull)"
              />
              <Line type="monotone" dataKey="bullPrice" stroke="#60a5fa" strokeWidth={1.2} strokeDasharray="4 4" dot={false} name="낙관 상한 (Bull)" />
              <Line type="monotone" dataKey="bearPrice" stroke="#f87171" strokeWidth={1.2} strokeDasharray="4 4" dot={false} name="비관 하한 (Bear)" />

              {/* 기준 매매가 및 전세가 실선 */}
              <Line type="monotone" dataKey="basePrice" stroke="#3b82f6" strokeWidth={3} dot={{ r: 4, fill: '#1d4ed8' }} name="기준 예측 매매가" />
              <Line type="monotone" dataKey="jeonsePrice" stroke="#10b981" strokeWidth={2} dot={{ r: 3, fill: '#047857' }} name="예상 전세가" />
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        {/* 화이트박스 요인별 기여도 분해 패널 */}
        <div className="bg-gray-800/40 rounded-xl p-4 border border-gray-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-gray-200 flex items-center gap-1.5">
              <Layers size={14} className="text-blue-400" />
              {activeAnalyzed.name} 예측 요인별 연간 변동 기여도 분해 (White-box Physics)
            </span>
            <div className="flex items-center gap-3 text-[11px] text-gray-400">
              <span>매도 압력: <strong className="text-orange-400">{currentForecast.sellPressure}점</strong></span>
              <span>실수요 매수여력: <strong className="text-emerald-400">{currentForecast.buyingPower}점</strong></span>
              <span>CRS 위험도: <strong className="text-red-400">{activeAnalyzed.risk.totalCrs.toFixed(1)}점</strong></span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs">
            {factorItems.map(item => {
              const isPos = item.val > 0;
              const isNeg = item.val < 0;
              const barPct = Math.min(100, Math.abs(item.val) * 10);
              return (
                <div key={item.key} className="bg-gray-900/80 p-2.5 rounded-lg border border-gray-800 space-y-1.5">
                  <div className="text-[10px] text-gray-400 truncate">{item.label}</div>
                  <div className={`text-sm font-black ${isPos ? 'text-blue-400' : isNeg ? 'text-red-400' : 'text-gray-400'}`}>
                    {isPos ? `+${item.val}%p` : `${item.val}%p`}
                  </div>
                  <div className="w-full h-1.5 bg-gray-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${isPos ? 'bg-blue-500' : isNeg ? 'bg-red-500' : 'bg-gray-600'}`}
                      style={{ width: `${Math.max(6, barPct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 하단: 25개 구 전체 예측 매트릭스 그리드 */}
      <div className="bg-gray-900 p-6 rounded-xl border border-gray-800 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-gray-100">서울 25개 자치구별 3개년 시나리오 예측 매트릭스</h3>
            <p className="text-xs text-gray-400 mt-0.5">구를 클릭하면 상단 시계열 궤적 차트와 요인 분해가 즉시 전환됩니다.</p>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-2.5 text-gray-400" />
              <input
                type="text"
                placeholder="구 이름 검색..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bg-gray-800 border border-gray-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-gray-200 focus:outline-none focus:border-blue-500 w-36"
              />
            </div>
            <select
              aria-label="권역 필터"
              value={regionFilter}
              onChange={(e) => setRegionFilter(e.target.value as RegionFilter)}
              className="bg-gray-800 border border-gray-700 text-gray-200 text-xs rounded-lg p-1.5 cursor-pointer"
            >
              <option value="all">전체 권역</option>
              <option value="동남권">동남권</option>
              <option value="도심">도심/한강</option>
              <option value="서남권">서남권</option>
              <option value="동북권">동북권</option>
              <option value="서북권">서북권</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {filteredForecasts.map(d => {
            const isSelected = activeAnalyzed.id === d.id;
            const change3Y = d.forecast.priceChangeRate3Year;
            const dir = d.forecast.riskDirection;

            return (
              <div
                key={d.id}
                onClick={() => setSelectedDistrict(d.id)}
                className={`p-4 rounded-xl border transition-all cursor-pointer ${
                  isSelected
                    ? 'border-blue-500 ring-2 ring-blue-500/40 bg-blue-950/20'
                    : 'bg-gray-800/70 border-gray-700/70 hover:border-gray-600 hover:bg-gray-800'
                }`}
              >
                <div className="flex justify-between items-start">
                  <div>
                    <span className="text-[10px] text-gray-400 font-medium">{d.region.split(' ')[0]}</span>
                    <h4 className="font-extrabold text-gray-100 text-base">{d.name}</h4>
                  </div>
                  <span className={`px-2 py-0.5 rounded text-[11px] font-bold flex items-center gap-0.5 ${getBadgeStyle(dir)}`}>
                    {dir === 'crash' ? <AlertTriangle size={12} /> :
                     dir === 'down' ? <ArrowDownRight size={12} /> :
                     dir === 'surge' ? <Flame size={12} /> :
                     dir === 'up' ? <ArrowUpRight size={12} /> : <Minus size={12} />}
                    {d.forecast.riskLabel}
                  </span>
                </div>

                <div className="mt-3 space-y-1.5 text-xs">
                  <div className="flex justify-between text-gray-400">
                    <span>현재가 &rarr; 3년 후</span>
                    <span className="text-gray-200 font-semibold">{formatManWon(d.forecast.predicted3YearPrice)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-400">3년 누적 변동률</span>
                    <span className={`font-black ${change3Y < 0 ? 'text-red-400' : change3Y > 0 ? 'text-blue-400' : 'text-gray-300'}`}>
                      {change3Y > 0 ? '+' : ''}{change3Y.toFixed(1)}%
                    </span>
                  </div>
                  <div className="flex justify-between text-gray-400 pt-1 border-t border-gray-700/60">
                    <span>매도 압력 / 매수 여력</span>
                    <span className="text-gray-300 font-medium">
                      <span className="text-orange-400">{d.forecast.sellPressure}</span> / <span className="text-emerald-400">{d.forecast.buyingPower}</span>
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
