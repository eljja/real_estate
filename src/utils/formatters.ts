export const formatManWon = (value: number): string => {
  if (!Number.isFinite(value)) return '0원';
  const rounded = Math.round(value);
  if (rounded === 0) return '0원';

  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded);
  const uk = Math.floor(abs / 10000);
  const man = abs % 10000;

  let result = '';
  if (uk > 0) {
    result += `${uk.toLocaleString()}억`;
  }
  if (man > 0) {
    result += `${uk > 0 ? ' ' : ''}${man.toLocaleString()}만원`;
  } else if (uk > 0) {
    result += '원';
  }

  return `${sign}${result}`;
};

export const formatManWonCompact = (value: number): string => {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value);
  if (rounded === 0) return '0';

  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded);
  if (abs >= 10000) {
    const uk = abs / 10000;
    const formatted = Math.abs(uk - Math.round(uk)) < 0.05 ? `${Math.round(uk)}억` : `${uk.toFixed(1)}억`;
    return `${sign}${formatted}`;
  }
  return `${sign}${abs.toLocaleString()}만`;
};

export const formatPercent = (value: number, decimals: number = 1): string => {
  if (!Number.isFinite(value)) return '0.0%';
  return `${(value * 100).toFixed(decimals)}%`;
};

export const formatNumber = (value: number): string => {
  if (!Number.isFinite(value)) return '0';
  return Math.round(value).toLocaleString();
};

export const formatWon = (value: number): string => {
  if (!Number.isFinite(value)) return '0원';
  return `${Math.round(value).toLocaleString()}원`;
};
