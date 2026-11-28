import type { Currency } from './currency';

export type PaymentTotals = {
  currency: Currency;
  total: number;
  paid: number;
  remaining: number;
  pending: number;
  available: number;
};

export type BookingPaymentEvent = {
  id: string;
  name: string;
  clientName: string;
  clientEmail?: string;
  date?: string;
  localTime?: string;
  start?: string;
  end?: string;
  zone: string;
  requestedAt?: string;
  totals: PaymentTotals[];
};

type PaymentRecord = {
  id: string;
  amount: number | null;
  currency: Currency;
  type: string;
  status: string;
  method?: string;
  reference?: string;
  submittedAt?: string;
  confirmedAt?: string;
  failedAt?: string;
  failureReason?: string;
};

export type BookingPaymentDetails = BookingPaymentEvent & {
  packages: (PaymentTotals & {
    id: string;
    name: string;
    vendorId: string;
    vendorName: string;
    status: string;
    paymentStatus: string;
    isActive: boolean;
    requestedAt?: string;
    acceptedAt?: string;
    securedAt?: string;
    completedAt?: string;
    cancelledAt?: string;
    cancellationReason?: string;
    start?: string;
    end?: string;
    downPaymentDeadline?: string;
    remainingPaymentDeadline?: string;
    payments: (PaymentRecord & { transactionId: string; milestone?: string })[];
  })[];
  transactions: (PaymentRecord & {
    paymentId: string;
    combined: boolean;
    receiptUrl?: string;
    allocations: { id: string; name: string; vendorId: string; vendorName: string; amount: number; currency: Currency; status: string }[];
  })[];
};

export function paymentTimeZone(zone: string) {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone });
    return zone;
  } catch {
    return 'UTC';
  }
}

export function paymentDate(value: string | undefined, timeZone: string, calendarDate = false) {
  const date = value ? new Date(value) : null;
  if (!date || !Number.isFinite(date.getTime())) return 'Not recorded';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: calendarDate ? 'UTC' : timeZone,
    day: 'numeric', month: 'short', year: 'numeric',
    ...(calendarDate ? {} : { hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short' }),
  }).format(date);
}
