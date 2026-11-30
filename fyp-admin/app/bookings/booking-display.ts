const dateOptions = { day: '2-digit', month: 'short', year: 'numeric' } as const;

export function bookingDate(value?: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'N/A';
  return new Intl.DateTimeFormat('en-PK', { ...dateOptions, timeZone: 'UTC' }).format(new Date(value));
}

export function bookingDateTime(value?: string, timeZone?: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'N/A';
  const options = {
    ...dateOptions, hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short',
  } as const;
  try {
    return new Intl.DateTimeFormat('en-PK', { ...options, timeZone: timeZone || 'UTC' }).format(new Date(value));
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return new Intl.DateTimeFormat('en-PK', { ...options, timeZone: 'UTC' }).format(new Date(value));
  }
}
