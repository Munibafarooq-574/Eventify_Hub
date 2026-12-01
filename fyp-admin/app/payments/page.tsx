import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getAdminToken } from '@/lib/auth';
import { backendFetch } from '@/lib/backend';
import { formatMoneyTotals } from '@/lib/currency';
import { paymentDate, type BookingPaymentEvent } from '@/lib/booking-payments';

const filters = [
  ['ALL', 'All'], ['PENDING', 'Awaiting confirmation'], ['SUCCESS', 'Confirmed'], ['FAILED', 'Failed'],
] as const;

export default async function PaymentsPage({ searchParams }: {
  searchParams: Promise<{ status?: string; page?: string }>;
}) {
  const token = await getAdminToken();
  if (!token) redirect('/login');
  const params = await searchParams;
  const status = filters.find(([value]) => value === params.status)?.[0] ?? 'ALL';
  const page = Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1);
  const response = await backendFetch(`/admin/finance/booking-payment-events?status=${status}&page=${page}`, {
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => null);
  if (response?.status === 401) redirect('/login');
  const result: { events: BookingPaymentEvent[]; totalPages: number } | null = response?.ok ? await response.json() : null;

  return (
    <>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Booking Payments</h1>
        <p className="mt-1 text-sm text-slate-600">Open an event to review payments and vendor package balances.</p>
      </header>
      <nav aria-label="Payment status" className="mb-4 flex flex-wrap gap-2">
        {filters.map(([value, label]) => (
          <Link key={value} href={`/payments?status=${value}`} aria-current={value === status ? 'page' : undefined}
            className={`rounded-md border px-3 py-2 text-sm font-medium ${value === status ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white'}`}>
            {label}
          </Link>
        ))}
      </nav>
      {!result ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-white p-5 text-red-800">Unable to load booking payments. Refresh to try again.</p>
      ) : result.events.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">No events match this payment filter.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <div className="admin-table-region admin-table-wide">
            <table className="admin-adaptive-table w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
              <tr>{['Client name', 'Event name', 'Event date', 'Booking total', 'Confirmed paid', 'Remaining', 'Awaiting confirmation', 'Action'].map((title, index) => (
                <th key={title} scope="col" className={`px-4 py-3 ${index >= 3 && index <= 6 ? 'text-right' : ''}`}>{title}</th>
              ))}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {result.events.map(event => (
                <tr key={event.id} className="hover:bg-slate-50 focus-within:bg-slate-50">
                  <td data-label="Client name" className="px-4 py-4">
                    <div className="font-medium">{event.clientName}</div>
                    {event.clientEmail && <div className="mt-1 break-all text-xs text-slate-500">{event.clientEmail}</div>}
                  </td>
                  <td data-label="Event name" className="px-4 py-4 font-semibold">{event.name}</td>
                  <td data-label="Event date" className="whitespace-nowrap px-4 py-4">{paymentDate(event.date, event.zone, true)}</td>
                  {(['total', 'paid', 'remaining', 'pending'] as const).map(field => (
                    <td data-label={{ total: "Booking total", paid: "Confirmed paid", remaining: "Remaining", pending: "Awaiting confirmation" }[field]} key={field} className="whitespace-nowrap px-4 py-4 text-right tabular-nums">{formatMoneyTotals(event.totals, row => row[field])}</td>
                  ))}
                  <td data-label="Action" className="px-4 py-4">
                    <Link href={`/payments/${event.id}`} aria-label={`View payment details for ${event.name}`}
                      className="inline-flex whitespace-nowrap rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-100">
                      View details
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
            </table>
          </div>
        </div>
      )}
      {result && (page > 1 || page < result.totalPages) && (
        <nav aria-label="Event pages" className="mt-4 flex justify-between text-sm">
          {page > 1 && <Link href={`/payments?status=${status}&page=${page - 1}`}>Previous page</Link>}
          {page < result.totalPages && <Link href={`/payments?status=${status}&page=${page + 1}`} className="ml-auto">Next page</Link>}
        </nav>
      )}
    </>
  );
}
