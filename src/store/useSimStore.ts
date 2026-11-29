import { create } from 'zustand';

export interface SimParams {
  // 거시 경제
  baseRate: number; // 기준금리 (%) default 3.0
  // 보유세 정책
  fairValueRatio: number; // 공정시장가액비율 (0.4 ~ 1.0) default 0.6
  cptMultiplier: number; // 종부세 세율 배율 default 1.0
  multiHomeSurcharge: boolean; // 다주택 중과 default false
  // 대출 규제
  ltvLimit: number; // LTV 상한 (0.1 ~ 0.9) default 0.7
  dsrLimit: number; // DSR 상한 (0.2 ~ 0.6) default 0.4
  // 전세 시장
  jeonseChange: number; // 전세가 증감률 (%p, -30 ~ +30) default 0
  conversionRate: number; // 전월세전환율 (%) default 4.8
  // 주택 정보
  propertyPrice: number; // 매매가 (만원) default 150000 (15억)
  numberOfHomes: number; // 보유 주택수 default 1
  annualIncome: number; // 가구 연소득 (만원) default 7000
  holdingYears: number; // 보유 기간 (년) default 5
  residenceYears: number; // 거주 기간 (년) default 5
  ownerAge: number; // 소유자 나이 default 45
  mortgagePrincipal: number; // 대출 원금 (만원) default 50000
  mortgageYears: number; // 대출 기간 (년) default 30
  // CRS 가중치
  crsWeights: {
    jeonse: number;
    gap: number;
    hsi: number;
    supply: number;
    liquidity: number;
    population: number;
  };
}

export type TabId = 'tax' | 'map' | 'simulation' | 'bubble' | 'report';
export type RegionFilter = 'all' | '동남권' | '도심' | '서남권' | '동북권' | '서북권';

const clamp = (val: number, min: number, max: number, fallback: number): number => {
  if (!Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
};

export function sanitizeSimParams(current: SimParams, partial: Partial<SimParams>): SimParams {
  const merged = { ...current, ...partial };
  const holdingYears = Math.round(clamp(merged.holdingYears, 0, 50, current.holdingYears));
  const residenceYears = Math.round(clamp(merged.residenceYears, 0, holdingYears, Math.min(current.residenceYears, holdingYears)));

  return {
    ...merged,
    baseRate: Math.round(clamp(merged.baseRate, 0.5, 10.0, current.baseRate) * 100) / 100,
    fairValueRatio: Math.round(clamp(merged.fairValueRatio, 0.3, 1.0, current.fairValueRatio) * 100) / 100,
    cptMultiplier: Math.round(clamp(merged.cptMultiplier, 0.3, 3.0, current.cptMultiplier) * 10) / 10,
    multiHomeSurcharge: Boolean(merged.multiHomeSurcharge),
    ltvLimit: Math.round(clamp(merged.ltvLimit, 0.1, 0.9, current.ltvLimit) * 100) / 100,
    dsrLimit: Math.round(clamp(merged.dsrLimit, 0.15, 0.7, current.dsrLimit) * 100) / 100,
    jeonseChange: Math.round(clamp(merged.jeonseChange, -30, 30, current.jeonseChange)),
    conversionRate: Math.round(clamp(merged.conversionRate, 1.5, 12.0, current.conversionRate) * 10) / 10,
    propertyPrice: Math.round(clamp(merged.propertyPrice, 10000, 2000000, current.propertyPrice)),
    numberOfHomes: Math.round(clamp(merged.numberOfHomes, 1, 10, current.numberOfHomes)),
    annualIncome: Math.round(clamp(merged.annualIncome, 1000, 500000, current.annualIncome)),
    holdingYears,
    residenceYears,
    ownerAge: Math.round(clamp(merged.ownerAge, 19, 100, current.ownerAge)),
    mortgagePrincipal: Math.round(clamp(merged.mortgagePrincipal, 0, 1500000, current.mortgagePrincipal)),
    mortgageYears: Math.round(clamp(merged.mortgageYears, 5, 40, current.mortgageYears)),
    crsWeights: merged.crsWeights ?? current.crsWeights
  };
}

interface SimStore {
  params: SimParams;
  activeTab: TabId;
  selectedScenario: string;
  selectedDistrict: string | null;
  regionFilter: RegionFilter;
  setParams: (partial: Partial<SimParams>, keepScenario?: boolean) => void;
  setActiveTab: (tab: TabId) => void;
  setSelectedScenario: (id: string) => void;
  setSelectedDistrict: (id: string | null) => void;
  setRegionFilter: (region: RegionFilter) => void;
  applyScenario: (scenarioId: string, params: Partial<SimParams>) => void;
  resetParams: () => void;
}

export const defaultParams: SimParams = {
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

const MACRO_KEYS = new Set([
  'baseRate',
  'fairValueRatio',
  'cptMultiplier',
  'multiHomeSurcharge',
  'ltvLimit',
  'dsrLimit',
  'jeonseChange',
  'conversionRate'
]);

export const useSimStore = create<SimStore>((set) => ({
  params: defaultParams,
  activeTab: 'tax',
  selectedScenario: 'current',
  selectedDistrict: 'gangnam',
  regionFilter: 'all',
  setParams: (partial, keepScenario = false) =>
    set((state) => {
      const nextParams = sanitizeSimParams(state.params, partial);
      const touchesMacro = Object.keys(partial).some((k) => MACRO_KEYS.has(k));
      return {
        params: nextParams,
        selectedScenario: !keepScenario && touchesMacro ? 'custom' : state.selectedScenario
      };
    }),
  setActiveTab: (tab) => set({ activeTab: tab }),
  setSelectedScenario: (id) => set({ selectedScenario: id }),
  setSelectedDistrict: (id) => set({ selectedDistrict: id }),
  setRegionFilter: (region) => set({ regionFilter: region }),
  applyScenario: (scenarioId, params) =>
    set((state) => ({
      params: sanitizeSimParams(state.params, params),
      selectedScenario: scenarioId
    })),
  resetParams: () => set({ params: defaultParams, selectedScenario: 'current' })
}));
