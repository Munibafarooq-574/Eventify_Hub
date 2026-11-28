import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import BookingPaymentActions from '@/components/BookingPaymentActions';
import { getAdminToken } from '@/lib/auth';
import { backendFetch } from '@/lib/backend';
import { formatMoney, formatMoneyTotals } from '@/lib/currency';
import { paymentDate, paymentTimeZone, type BookingPaymentDetails } from '@/lib/booking-payments';

const readable = (value?: string) => value ? value.toLowerCase().replaceAll('_', ' ') : 'Not recorded';
const statusText = (value: string) => ({ PENDING: 'Awaiting confirmation', SUCCESS: 'Confirmed', FAILED: 'Failed', MIXED: 'Review required' })[value] ?? readable(value);

export default async function BookingPaymentDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-f\d]{24}$/i.test(id)) notFound();
  const token = await getAdminToken();
  if (!token) redirect('/login');
  const response = await backendFetch(`/admin/finance/booking-payment-events/${id}`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  if (response?.status === 401) redirect('/login');
  if (response?.status === 404) notFound();
  const back = <Link href="/payments" className="text-sm font-medium text-indigo-800 hover:underline">← Booking Payments</Link>;
  if (!response?.ok) return <>{back}<p role="alert" className="mt-4 text-red-800">Unable to load payment details. Refresh to try again.</p></>;

  const event: BookingPaymentDetails = await response.json();
  const zone = paymentTimeZone(event.zone);
  const time = (value?: string) => paymentDate(value, zone);
  const vendors = new Map<string, BookingPaymentDetails['packages']>();
  for (const line of event.packages) {
    const key = line.vendorId || line.id;
    const lines = vendors.get(key) ?? [];
    lines.push(line);
    vendors.set(key, lines);
  }
  const transactions = new Map(event.transactions.map(transaction => [transaction.id, transaction]));

  return (
    <div className="space-y-7">
      {back}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h1 className="text-2xl font-semibold">{event.name}</h1>
        <p className="mt-1 text-sm text-slate-600">{event.clientName}{event.clientEmail && ` · ${event.clientEmail}`} · {event.id}</p>
        <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {[
            ['Booking requested', time(event.requestedAt)],
            ['Event date', paymentDate(event.date, zone, true)],
            ['Scheduled start', event.start ? time(event.start) : event.localTime || 'Not recorded'],
            ['Scheduled end', time(event.end)],
            ['Timezone', zone],
          ].map(([label, value]) => <div key={label}><dt className="text-slate-500">{label}</dt><dd className="mt-1 font-medium">{value}</dd></div>)}
        </dl>
        <dl className="mt-5 grid gap-3 border-t border-slate-200 pt-5 sm:grid-cols-2 lg:grid-cols-5">
          {([['total', 'Booking total'], ['paid', 'Confirmed paid'], ['remaining', 'Remaining'], ['pending', 'Awaiting confirmation'], ['available', 'Available to pay']] as const)
            .map(([key, label]) => <div key={key} className="rounded-lg bg-slate-50 p-3"><dt className="text-xs text-slate-600">{label}</dt><dd className="mt-1 font-semibold tabular-nums">{formatMoneyTotals(event.totals, row => row[key])}</dd></div>)}
        </dl>
      </section>
      <section aria-labelledby="vendor-packages" className="space-y-4">
        <h2 id="vendor-packages" className="text-lg font-semibold">Packages by vendor</h2>
        {vendors.size === 0 && <p className="text-sm text-slate-600">No packages recorded.</p>}
        {Array.from(vendors, ([id, lines]) => (
          <section key={id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <h3 className="border-b border-slate-200 bg-slate-50 px-4 py-3 font-semibold">{lines[0].vendorName}</h3>
            {lines.map(line => (
              <details key={line.id} className="border-b border-slate-100 px-4 py-3 last:border-b-0">
                <summary className="cursor-pointer">
                  <span className="font-medium">{line.name || 'Package'}</span>
                  <span className="ml-2 text-sm capitalize text-slate-600">· {readable(line.status)} · {line.pending > 0 ? 'Awaiting confirmation' : line.paymentStatus === 'PAID' ? 'Fully paid' : readable(line.paymentStatus)}</span>
                  <span className="mt-1 block text-sm text-slate-600">Total {formatMoney(line.total, line.currency)} · Paid {formatMoney(line.paid, line.currency)} · Remaining {formatMoney(line.remaining, line.currency)}</span>
                </summary>
                <dl className="my-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                  {[
                    ['Package requested', time(line.requestedAt)], ['Vendor accepted', time(line.acceptedAt)],
                    ['Booking secured', time(line.securedAt)], ['Service starts', time(line.start)],
                    ['Service ends', time(line.end)], ['Marked completed', time(line.completedAt)],
                    ['Down payment deadline', time(line.downPaymentDeadline)], ['Remaining payment deadline', time(line.remainingPaymentDeadline)],
                    ...(line.cancelledAt ? [['Cancelled', time(line.cancelledAt)], ['Cancellation reason', line.cancellationReason || 'Not recorded']] : []),
                  ].map(([label, value]) => <div key={label}><dt className="text-slate-500">{label}</dt><dd>{value}</dd></div>)}
                </dl>
                <h4 className="mb-2 text-sm font-semibold">Payment timeline</h4>
                {line.payments.length === 0 && <p className="text-sm text-slate-600">No payment attempts recorded.</p>}
                <ol className="space-y-2">
                  {line.payments.map(payment => {
                    const transaction = transactions.get(payment.transactionId);
                    return (
                      <li key={payment.id} className="rounded-lg bg-slate-50 px-3 py-2 text-sm">
                        <div className="font-medium capitalize">{readable(payment.type)} · {formatMoney(payment.amount ?? 0, payment.currency)} · {statusText(payment.status)}</div>
                        <div className="text-slate-600">Submitted {time(payment.submittedAt)} · {readable(payment.method)}</div>
                        {payment.status === 'SUCCESS' && <div>Confirmed {time(payment.confirmedAt)}{payment.milestone && ` · ${payment.milestone}`}</div>}
                        {payment.status === 'FAILED' && <div>Failed {time(payment.failedAt)} · {payment.failureReason || 'No reason recorded'}</div>}
                        {payment.reference && <div className="break-all">Reference {payment.reference}</div>}
                        <div className="mt-1 flex flex-wrap gap-3">
                          <a className="text-indigo-800 underline" href={`#transaction-${payment.transactionId}`}>{transaction?.combined ? 'View combined transaction' : 'View transaction'}</a>
                          {transaction?.receiptUrl && <a className="text-indigo-800 underline" href={transaction.receiptUrl}>View receipt</a>}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </details>
            ))}
          </section>
        ))}
      </section>
      <section aria-labelledby="payment-transactions" className="space-y-3">
        <h2 id="payment-transactions" className="text-lg font-semibold">Payment Transactions</h2>
        {event.transactions.length === 0 && <p className="text-sm text-slate-600">No transactions recorded.</p>}
        {event.transactions.map(transaction => (
          <details key={transaction.id} id={`transaction-${transaction.id}`} className="scroll-mt-6 rounded-xl border border-slate-200 bg-white p-4 target:border-indigo-500">
            <summary className="cursor-pointer text-sm font-semibold">
              <span className="capitalize">{transaction.combined && 'Combined '}{readable(transaction.type)}</span>
              {transaction.amount !== null && ` · ${formatMoney(transaction.amount, transaction.currency)}`}
              {transaction.combined && ` · ${new Set(transaction.allocations.map(row => row.vendorId)).size} vendors · ${transaction.allocations.length} packages`}
              {' · '}{statusText(transaction.status)}
            </summary>
            <div className="mt-3 space-y-2 text-sm text-slate-700">
              <div>Submitted {time(transaction.submittedAt)} · {readable(transaction.method)}</div>
              {transaction.status === 'SUCCESS' && <div>Confirmed {time(transaction.confirmedAt)}</div>}
              {transaction.status === 'FAILED' && <div>Failed {time(transaction.failedAt)} · {transaction.failureReason || 'No reason recorded'}</div>}
              {transaction.reference && <div className="break-all">Reference {transaction.reference}</div>}
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {transaction.allocations.map(row => <li key={row.id} className="flex flex-wrap justify-between gap-2 px-3 py-2"><span>{row.vendorName} · {row.name}{transaction.status === 'MIXED' && ` · ${statusText(row.status)}`}</span><span className="font-medium tabular-nums">{formatMoney(row.amount, row.currency)}</span></li>)}
              </ul>
              {transaction.receiptUrl && <a className="text-indigo-800 underline" href={transaction.receiptUrl}>View receipt</a>}
              {transaction.status === 'PENDING' && <BookingPaymentActions paymentId={transaction.paymentId} status={transaction.status} />}
            </div>
          </details>
        ))}
      </section>
    </div>
  );
}
