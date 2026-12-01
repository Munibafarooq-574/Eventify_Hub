import Link from 'next/link';
import AdminSidebar from '@/components/AdminSidebar';
import { notFound, redirect } from 'next/navigation';
import { getAdminToken } from '@/lib/auth';
import { backendFetch } from '@/lib/backend';
import { formatDurationMinutes } from '@/lib/booking-time';
import { bookingDateTime } from '../../booking-display';

type PackageRow = {
  bookingId: string;
  packageName?: string;
  vendorName?: string;
  timeZone?: string;
  bookingType?: string;
  serviceStart?: string;
  serviceEnd?: string;
  proposedStart?: string;
  proposedEnd?: string;
  bookingStatus?: string;
  paymentStatus?: string;
  payoutStatus?: string;
};

type OrderDetails = {
  orderId: string;
  eventName?: string;
  organizerName?: string;
  packages: PackageRow[];
};

const columns = ['Package', 'Vendor', 'Service date & time', 'Duration', 'Booking status', 'Payment', 'Payout', 'Action'];

function statusLabel(status?: string) {
  return status?.toLowerCase().replaceAll('_', ' ') ?? 'N/A';
}

function slotDuration(start?: string, end?: string) {
  if (!start || !end) return 'N/A';
  return formatDurationMinutes((Date.parse(end) - Date.parse(start)) / 60000);
}

export default async function BookingOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-f\d]{24}$/i.test(id)) notFound();
  const token = await getAdminToken();
  if (!token) redirect('/login');

  const response = await backendFetch(`/admin/booking-orders/${id}`, {
    cache: 'no-store',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.status === 401 || response.status === 403) redirect('/login');
  if (response.status === 404) notFound();
  if (!response.ok) throw new Error('Unable to load booking order.');

  const order: OrderDetails = await response.json();
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <div className="flex min-h-screen flex-col lg:flex-row">
        <div className="lg:flex lg:w-72 lg:shrink-0 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white">
          <AdminSidebar />
        </div>
        <div className="min-w-0 flex-1">
          <header className="border-b border-slate-200 bg-white">
            <div className="mx-auto max-w-[1600px] px-5 py-5 md:px-8">
              <Link href="/bookings" className="text-sm font-medium text-slate-600 hover:underline">← Back to bookings</Link>
              <h1 className="mt-2 text-2xl font-bold">{order.eventName || 'Booking order'}</h1>
              <p className="mt-1 text-sm text-slate-600">{order.organizerName || 'N/A'} · {order.packages.length} packages</p>
            </div>
          </header>
          <div className="mx-auto max-w-[1600px] px-5 py-6 md:px-8">
            <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
              {order.packages.length > 0 ? (
                <div className="admin-table-region admin-table-wide">
                  <table className="admin-adaptive-table w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50">
                    <tr>
                      {columns.map((column) => (
                        <th key={column} scope="col" className="px-4 py-4 text-xs font-bold uppercase tracking-wide text-slate-500">{column}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 [&_td]:px-4 [&_td]:py-4 [&_td]:align-top">
                    {order.packages.map((item) => (
                      <tr key={item.bookingId}>
                        <td data-label="Package" className="font-semibold">{item.packageName || 'N/A'}</td>
                        <td data-label="Vendor">{item.vendorName || 'N/A'}</td>
                        <td data-label="Service date & time">
                          {item.bookingType === 'DELIVERY_BASED' && <span>Delivery · </span>}
                          {bookingDateTime(item.serviceStart, item.timeZone)}
                          {item.serviceEnd && <div>Ends {bookingDateTime(item.serviceEnd, item.timeZone)}</div>}
                          {item.proposedStart && (
                            <div className="mt-2 text-xs text-amber-800">
                              <div>Proposed · Awaiting confirmation</div>
                              <div>{bookingDateTime(item.proposedStart, item.timeZone)}</div>
                              {item.proposedEnd && <div>Ends {bookingDateTime(item.proposedEnd, item.timeZone)}</div>}
                            </div>
                          )}
                        </td>
                        <td data-label="Duration">{slotDuration(item.serviceStart, item.serviceEnd)}</td>
                        <td data-label="Booking status" className="capitalize">{statusLabel(item.bookingStatus)}</td>
                        <td data-label="Payment">
                          <div className="capitalize">{statusLabel(item.paymentStatus)}</div>
                          <Link href={`/payments/${order.orderId}?from=booking-packages`} className="mt-1 inline-block font-medium text-indigo-800 hover:underline">
                            View booking payment
                          </Link>
                        </td>
                        <td data-label="Payout" className="capitalize">{item.payoutStatus ? statusLabel(item.payoutStatus) : 'Not created'}</td>
                        <td data-label="Action">
                          <Link
                            href={`/bookings/${item.bookingId}`}
                            className="inline-flex whitespace-nowrap rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            View details
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  </table>
                </div>
              ) : <p className="p-6 text-sm text-slate-600">No packages found for this order.</p>}
            </section>
          </div>
        </div>
      </div>
    </main>
  );
}
