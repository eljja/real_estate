import React, { useState, useEffect, useRef } from 'react';
import { useSimStore, type TabId, type SimParams } from './store/useSimStore';
import { seoulDistricts } from './data/seoulDistricts';
import Header from './components/layout/Header';
import TabNavigation from './components/layout/TabNavigation';
import Footer from './components/layout/Footer';
import MacroSliderPanel from './components/controls/MacroSliderPanel';
import PropertyInputPanel from './components/controls/PropertyInputPanel';

import SeoulMapTab from './components/tabs/SeoulMapTab';
import TaxComparisonTab from './components/tabs/TaxComparisonTab';
import BubbleIndexTab from './components/tabs/BubbleIndexTab';
import SimulationTab from './components/tabs/SimulationTab';
import ReportTab from './components/tabs/ReportTab';
import { SlidersHorizontal, X } from 'lucide-react';

const VALID_TABS = new Set<TabId>(['tax', 'map', 'simulation', 'bubble', 'report']);
const VALID_DISTRICTS = new Set(seoulDistricts.map((d) => d.id));

const parseFiniteParam = (sp: URLSearchParams, key: string): number | undefined => {
  if (!sp.has(key)) return undefined;
  const val = Number(sp.get(key));
  return Number.isFinite(val) ? val : undefined;
};

export default function App() {
  const { activeTab, setActiveTab, params, setParams, selectedDistrict, setSelectedDistrict } = useSimStore();
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const urlInitializedRef = useRef(false);

  // 1. URL Query 파라미터 초기 로딩 (NaN·비정상 값 방어 + 레이스 컨디션 차단)
  useEffect(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const updates: Partial<SimParams> = {};

      const rate = parseFiniteParam(sp, 'rate');
      if (rate !== undefined) updates.baseRate = rate;
      const fair = parseFiniteParam(sp, 'fair');
      if (fair !== undefined) updates.fairValueRatio = fair;
      const cpt = parseFiniteParam(sp, 'cpt');
      if (cpt !== undefined) updates.cptMultiplier = cpt;
      if (sp.has('surcharge')) updates.multiHomeSurcharge = sp.get('surcharge') === '1';
      const dsr = parseFiniteParam(sp, 'dsr');
      if (dsr !== undefined) updates.dsrLimit = dsr;
      const ltv = parseFiniteParam(sp, 'ltv');
      if (ltv !== undefined) updates.ltvLimit = ltv;
      const jeonse = parseFiniteParam(sp, 'jeonse');
      if (jeonse !== undefined) updates.jeonseChange = jeonse;
      const conv = parseFiniteParam(sp, 'conv');
      if (conv !== undefined) updates.conversionRate = conv;
      const price = parseFiniteParam(sp, 'price');
      if (price !== undefined) updates.propertyPrice = price;
      const homes = parseFiniteParam(sp, 'homes');
      if (homes !== undefined) updates.numberOfHomes = homes;
      const income = parseFiniteParam(sp, 'income');
      if (income !== undefined) updates.annualIncome = income;
      const loan = parseFiniteParam(sp, 'loan');
      if (loan !== undefined) updates.mortgagePrincipal = loan;

      if (Object.keys(updates).length > 0) {
        setParams(updates);
      }

      const dist = sp.get('district');
      if (dist && VALID_DISTRICTS.has(dist)) {
        setSelectedDistrict(dist);
      }

      const tab = sp.get('tab') as TabId | null;
      if (tab && VALID_TABS.has(tab)) {
        setActiveTab(tab);
      }
    } catch (e) {
      console.warn('URL Query 파라미터 파싱 오류:', e);
    } finally {
      urlInitializedRef.current = true;
    }
  }, [setParams, setSelectedDistrict, setActiveTab]);

  // 2. 파라미터·탭 변경 시 URL Query 자동 동기화 (초기 로드 완료 후에만 동작)
  useEffect(() => {
    if (!urlInitializedRef.current) return;
    try {
      const sp = new URLSearchParams();
      sp.set('tab', activeTab);
      sp.set('rate', params.baseRate.toString());
      sp.set('fair', params.fairValueRatio.toString());
      sp.set('cpt', params.cptMultiplier.toString());
      sp.set('surcharge', params.multiHomeSurcharge ? '1' : '0');
      sp.set('dsr', params.dsrLimit.toString());
      sp.set('ltv', params.ltvLimit.toString());
      sp.set('jeonse', params.jeonseChange.toString());
      sp.set('conv', params.conversionRate.toString());
      sp.set('price', params.propertyPrice.toString());
      sp.set('homes', params.numberOfHomes.toString());
      sp.set('income', params.annualIncome.toString());
      sp.set('loan', params.mortgagePrincipal.toString());
      if (selectedDistrict) sp.set('district', selectedDistrict);

      const newUrl = `${window.location.pathname}?${sp.toString()}`;
      window.history.replaceState(null, '', newUrl);
    } catch {
      // ignore history errors in sandboxed iframes
    }
  }, [params, selectedDistrict, activeTab]);

  // 3. 모바일 서랍 ESC 키 닫기 지원
  useEffect(() => {
    if (!isMobileDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMobileDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobileDrawerOpen]);

  return (
    <div className="min-h-screen bg-gray-950 flex flex-col text-gray-200 antialiased selection:bg-blue-600 selection:text-white">
      <Header />
      <TabNavigation />

      <div className="flex-1 flex flex-col md:flex-row relative">
        {/* 데스크탑 좌측 고정 스크롤 사이드바 (md 이상) */}
        <aside className="hidden md:flex md:sticky md:top-[61px] md:h-[calc(100vh-61px)] w-80 bg-gray-900 border-r border-gray-800 overflow-y-auto shrink-0 flex-col print:hidden">
          <MacroSliderPanel />
          <PropertyInputPanel />
        </aside>

        {/* 메인 콘텐츠 뷰 */}
        <main className="flex-1 min-w-0 bg-gray-950 pb-20 md:pb-8 print:pb-0 print:bg-white">
          {activeTab === 'tax' && <TaxComparisonTab />}
          {activeTab === 'map' && <SeoulMapTab />}
          {activeTab === 'simulation' && <SimulationTab />}
          {activeTab === 'bubble' && <BubbleIndexTab />}
          {activeTab === 'report' && <ReportTab />}
        </main>
      </div>

      {/* 모바일 전용 플로팅 조절 버튼 (< md) */}
      <div className="md:hidden fixed bottom-6 right-5 z-40 print:hidden">
        <button
          onClick={() => setIsMobileDrawerOpen(true)}
          aria-label="시뮬레이션 파라미터 조절 열기"
          className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-4 py-3 rounded-full shadow-2xl font-bold text-xs shadow-blue-600/50 border border-blue-400/40 active:scale-95 transition-all"
        >
          <SlidersHorizontal size={16} />
          <span>파라미터 조절</span>
        </button>
      </div>

      {/* 모바일 전용 슬라이드오버 서랍 (Drawer) */}
      {isMobileDrawerOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex flex-col justify-end"
          onClick={() => setIsMobileDrawerOpen(false)}
        >
          <div
            className="bg-gray-900 border-t border-gray-700 rounded-t-2xl max-h-[85vh] flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-800 bg-gray-950/80 rounded-t-2xl">
              <div className="flex items-center gap-2">
                <SlidersHorizontal size={16} className="text-blue-400" />
                <span className="font-extrabold text-sm text-gray-100">시뮬레이션 파라미터 설정</span>
              </div>
              <button
                onClick={() => setIsMobileDrawerOpen(false)}
                aria-label="파라미터 서랍 닫기"
                className="p-1.5 rounded-lg bg-gray-800 text-gray-400 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            <div className="overflow-y-auto p-3 space-y-2">
              <MacroSliderPanel />
              <PropertyInputPanel />
            </div>

            <div className="p-4 border-t border-gray-800 bg-gray-950/80">
              <button
                onClick={() => setIsMobileDrawerOpen(false)}
                className="w-full py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-bold text-xs transition-colors"
              >
                설정 적용 및 닫기
              </button>
            </div>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}
