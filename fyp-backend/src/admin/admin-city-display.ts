/** Read vendor business city from the canonical City reference, with legacy-text fallback. */
export function adminVendorCity(vendor: {
  businessCityId?: { name?: string | null } | string | null;
  contactDetails?: { city?: string | null } | null;
}): string {
  const city = vendor.businessCityId;
  const populatedName = city && typeof city === 'object' && typeof city.name === 'string'
    ? city.name.trim() : '';
  const legacyName = typeof vendor.contactDetails?.city === 'string'
    ? vendor.contactDetails.city.trim() : '';
  return populatedName || legacyName || 'N/A';
}

/** A legacy city name can identify a country only when all matching records agree. */
export function adminVendorCountriesByCity(
  cities: { name: string; countryName?: string | null }[],
): Map<string, string | null> {
  const countries = new Map<string, string | null>();
  for (const city of cities) {
    const name = city.name.trim().toLowerCase();
    const country = city.countryName?.trim() || null;
    const previous = countries.get(name);
    countries.set(name, previous === undefined || previous === country ? country : null);
  }
  return countries;
}
