// CRS 2.0 임계 기준과 100% 통일 (<25 매우 안전, <45 안전, <65 주의, <80 위험, >=80 붕괴 위기)
export const getCrashRiskColor = (score: number): string => {
  if (!Number.isFinite(score)) return '#eab308';
  if (score < 25) return '#22c55e'; // emerald/green
  if (score < 45) return '#84cc16'; // lime
  if (score < 65) return '#eab308'; // yellow
  if (score < 80) return '#f97316'; // orange
  return '#ef4444'; // red
};

export const getHsiColor = (hsi: number): string => {
  if (!Number.isFinite(hsi)) return '#22c55e';
  if (hsi < 0.3) return '#22c55e'; // green
  if (hsi < 0.5) return '#eab308'; // yellow
  if (hsi < 0.7) return '#f97316'; // orange
  if (hsi < 1.0) return '#ef4444'; // red
  return '#dc2626'; // crimson
};

export const getCrashRiskLabel = (score: number): string => {
  if (!Number.isFinite(score)) return '주의';
  if (score < 25) return '매우 안전';
  if (score < 45) return '안전';
  if (score < 65) return '주의';
  if (score < 80) return '위험';
  return '붕괴 위기';
};

export const getHsiLabel = (hsi: number): string => {
  if (!Number.isFinite(hsi)) return '안정적 (여유)';
  if (hsi < 0.3) return '안정적 (여유)';
  if (hsi < 0.5) return '경계 (주의 요망)';
  if (hsi < 0.7) return '위험 (현금흐름 악화)';
  if (hsi < 1.0) return '고위험 (한계 가구)';
  return '한계 초과 (파산 위기)';
};
