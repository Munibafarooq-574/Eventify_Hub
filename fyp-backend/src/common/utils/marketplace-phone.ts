export function normalizeMarketplacePhone(phone: string, country: 'PK' | 'US'): string | undefined {
  const compact = phone.replace(/[\s().-]/g, '');
  if (country === 'US') {
    return /^(?:\+?1)?[2-9]\d{2}[2-9]\d{6}$/.test(compact) ? '+1' + compact.slice(-10) : undefined;
  }
  return /^(?:0|\+?92)3\d{9}$/.test(compact) ? '0' + compact.slice(-10) : undefined;
}
