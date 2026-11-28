'use client';

import { useEffect, useRef, useState } from 'react';
import BookingPaymentActions from '@/components/BookingPaymentActions';
import { formatMoney, formatMoneyTotals } from '@/lib/currency';
import { paymentDate, paymentTimeZone, type BookingPaymentDetails } from '@/lib/booking-payments';

const panel = 'rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900';
const muted = 'text-slate-600 dark:text-slate-300';
const control = 'inline-flex items-center gap-2 rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800';
const readable = (value?: string) => value?.toLowerCase().replaceAll('_', ' ') ?? '';
const labels: Record<string, string> = {
  PENDING: 'Awaiting confirmation', SUCCESS: 'Confirmed', FAILED: 'Failed',
  MIXED: 'Review required', PAID: 'Fully paid', PARTIALLY_PAID: 'Partially paid', COMPLETED: 'Completed',
};

function Badge({ status }: { status: string }) {
  const key = status?.toUpperCase() || '';
  const color = ['SUCCESS', 'PAID', 'COMPLETED'].includes(key)
    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
    : key.includes('FAILED') ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200'
    : ['PENDING', 'PARTIALLY_PAID', 'MIXED', 'PAYMENT_REQUIRED'].includes(key)
      ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'
      : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200';
  return <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${color}`}>{labels[key] || readable(status) || 'Unknown'}</span>;
}

export default function PaymentDetails({ event }: { event: BookingPaymentDetails }) {
  const [tab, setTab] = useState<'packages' | 'transactions'>('packages');
  const [packageId, setPackageId] = useState<string>();
  const drawer = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const transactionTarget = useRef<string | null>(null);
  const line = event.packages.find(pkg => pkg.id === packageId);
  const dueDate = line?.status === 'completed' ? line.remainingPaymentDeadline : line?.downPaymentDeadline;
  const zone = paymentTimeZone(event.zone);
  const time = (value?: string) => paymentDate(value, zone);
  const packages = [...event.packages].sort((a, b) => a.vendorName.localeCompare(b.vendorName) || a.name.localeCompare(b.name));
  const paid = event.totals.some(row => row.total > 0) && event.totals.every(row => row.remaining === 0 && row.pending === 0);

  useEffect(() => {
    if (line && !drawer.current?.open) drawer.current?.showModal();
  }, [line]);

  useEffect(() => {
    if (tab !== 'transactions' || !transactionTarget.current) return;
    const target = document.getElementById(transactionTarget.current);
    transactionTarget.current = null;
    target?.focus();
    target?.scrollIntoView({ block: 'nearest' });
  }, [tab]);

  return (
    <div className="space-y-6 rounded-xl text-slate-900 dark:bg-slate-950 dark:p-4 dark:text-slate-100">
      <section className={`${panel} p-5 sm:p-6`}>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{event.name}</h1>
          {paid && <Badge status="PAID" />}
        </div>
        <p className={`mt-1 text-sm ${muted}`}>{event.clientName}{event.clientEmail && ` · ${event.clientEmail}`}</p>
        <p className={`mt-2 break-words text-xs ${muted}`}>
          {event.id} · {zone}
          {event.requestedAt && ` · Requested ${time(event.requestedAt)}`}
          {event.start ? ` · Scheduled ${time(event.start)}${event.end ? ` – ${time(event.end)}` : ''}`
            : event.date ? ` · Scheduled ${paymentDate(event.date, zone, true)}${event.localTime ? ` at ${event.localTime}` : ''}` : ''}
        </p>
        <div className="mt-5 space-y-3">
          {event.totals.filter(row => row.total > 0).map(row => {
            const percent = Math.min(100, Math.max(0, Math.floor(row.paid / row.total * 100)));
            return <div key={row.currency}>
              <div className="mb-2 flex flex-wrap justify-between gap-2 text-sm font-medium tabular-nums">
                <span>{formatMoney(row.paid, row.currency)} of {formatMoney(row.total, row.currency)}</span><span>{percent}% paid</span>
              </div>
              <div role="progressbar" aria-label={`Confirmed paid in ${row.currency}`} aria-valuenow={percent} className="h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div className="h-full rounded-full bg-emerald-600 dark:bg-emerald-500" style={{ width: `${percent}%` }} />
              </div>
            </div>;
          })}
        </div>
        <dl className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {([['total', 'Total'], ['paid', 'Paid'], ['remaining', 'Remaining']] as const).map(([field, label]) => (
            <div key={field} className="rounded-lg bg-slate-50 p-4 dark:bg-slate-800">
              <dt className={`text-sm ${muted}`}>{label}</dt>
              <dd className={`mt-1 text-xl font-semibold tabular-nums ${field === 'paid' ? 'text-emerald-700 dark:text-emerald-300' : ''}`}>{formatMoneyTotals(event.totals, row => row[field])}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap gap-x-5 text-sm">
          {([['pending', 'Awaiting confirmation'], ['available', 'Available to pay']] as const).map(([field, label]) => {
            const positive = event.totals.filter(row => row[field] > 0);
            return positive.length > 0 && <p key={field} className={`mt-3 ${muted}`}>{label} <strong className="tabular-nums">{formatMoneyTotals(positive, row => row[field])}</strong></p>;
          })}
        </div>
      </section>

      <nav aria-label="Payment details" className="flex gap-1 border-b border-slate-200 dark:border-slate-700">
        {(['packages', 'transactions'] as const).map(key => (
          <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}
            className={`border-b-2 px-4 py-2 text-sm font-semibold capitalize ${tab === key ? 'border-indigo-600 text-indigo-700 dark:border-indigo-400 dark:text-indigo-300' : `border-transparent ${muted}`}`}>{key}</button>
        ))}
      </nav>

      {tab === 'packages' ? (
        <div className={`${panel} overflow-x-auto`}>
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className={`bg-slate-50 dark:bg-slate-800 ${muted}`}>
              <tr>{['Vendor', 'Package', 'Status', 'Total', 'Paid', 'Remaining'].map((heading, index) => (
                <th key={heading} scope="col" className={`px-4 py-3 ${index >= 3 ? 'text-right' : ''}`}>{heading}</th>
              ))}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {packages.map(pkg => (
                <tr key={pkg.id} className="relative hover:bg-slate-50 focus-within:bg-slate-50 dark:hover:bg-slate-800 dark:focus-within:bg-slate-800">
                  <td className="px-4 py-3 font-medium">{pkg.vendorName}</td>
                  <td className="px-4 py-3"><button type="button" aria-haspopup="dialog" className="text-left font-medium text-indigo-700 after:absolute after:inset-0 dark:text-indigo-300"
                    onClick={e => { trigger.current = e.currentTarget; setPackageId(pkg.id); }}>{pkg.name || 'Package'}</button></td>
                  <td className="px-4 py-3"><div className="flex flex-wrap gap-1.5"><Badge status={pkg.status} /><Badge status={pkg.pending > 0 ? 'PENDING' : pkg.paymentStatus} /></div></td>
                  {(['total', 'paid', 'remaining'] as const).map(field => <td key={field} className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums">{formatMoney(pkg[field], pkg.currency)}</td>)}
                </tr>
              ))}
              {packages.length === 0 && <tr><td colSpan={6} className={`px-4 py-5 ${muted}`}>No packages recorded.</td></tr>}
            </tbody>
          </table>
        </div>
      ) : (
        <section aria-label="Payment transactions" className="space-y-4">
          {event.transactions.length === 0 && <p className={muted}>No transactions recorded.</p>}
          {event.transactions.map(transaction => (
            <article key={transaction.id} id={`transaction-${transaction.id}`} tabIndex={-1} className={`${panel} scroll-mt-6 p-4 sm:p-5`}>
              <header className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="flex flex-wrap items-baseline gap-x-3 font-semibold">
                    <span className="capitalize">{transaction.combined && 'Combined '}{readable(transaction.type)}{transaction.type === 'REMAINING' && ' payment'}</span>
                    {transaction.amount !== null && <span className="text-lg tabular-nums">{formatMoney(transaction.amount, transaction.currency)}</span>}
                  </h2>
                  {transaction.combined && <p className={`mt-1 text-sm ${muted}`}>{new Set(transaction.allocations.map(row => row.vendorId)).size} vendors · {transaction.allocations.length} packages</p>}
                </div>
                <Badge status={transaction.status} />
              </header>
              <div className={`mt-3 space-y-1 text-sm ${muted}`}>
                {transaction.submittedAt && <p>Submitted {time(transaction.submittedAt)}{transaction.method && ` · ${readable(transaction.method)}`}</p>}
                {transaction.confirmedAt && <p>Confirmed {time(transaction.confirmedAt)}</p>}
                {transaction.failedAt && <p>Failed {time(transaction.failedAt)}</p>}
                {transaction.failureReason && <p>{transaction.failureReason}</p>}
                {transaction.reference && <p className="break-all">Reference {transaction.reference}</p>}
              </div>
              <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                {transaction.allocations.map(row => <li key={row.id} className="flex justify-between gap-3 px-3 py-2 text-sm"><span>{row.vendorName} · {row.name}{transaction.status === 'MIXED' && ` · ${labels[row.status] ?? row.status}`}</span><span className="shrink-0 font-medium tabular-nums">{formatMoney(row.amount, row.currency)}</span></li>)}
              </ul>
              {(transaction.receiptUrl || transaction.status === 'PENDING') && <div className="mt-3">
                {transaction.receiptUrl && <a className={control} href={transaction.receiptUrl}><span aria-hidden="true">▤</span> Receipt</a>}
                {transaction.status === 'PENDING' && <BookingPaymentActions paymentId={transaction.paymentId} status={transaction.status} />}
              </div>}
            </article>
          ))}
        </section>
      )}

      <dialog ref={drawer} aria-labelledby="package-title" onClose={() => {
        setPackageId(undefined);
        trigger.current?.focus();
      }} onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
        className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-xl border-l border-slate-200 bg-white text-slate-900 shadow-xl backdrop:bg-slate-950/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
        {line && (
          <div className="min-h-full space-y-5 p-5 sm:p-6">
            <header className="flex items-start justify-between gap-3">
              <div><p className={`text-sm ${muted}`}>{line.vendorName}</p><h2 id="package-title" className="text-xl font-semibold">{line.name || 'Package'}</h2></div>
              <button type="button" autoFocus onClick={() => drawer.current?.close()} className={control} aria-label="Close package details">×</button>
            </header>
            <div className="flex flex-wrap gap-2"><Badge status={line.status} /><Badge status={line.pending > 0 ? 'PENDING' : line.paymentStatus} /></div>
            <dl className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800">
              {([['total', 'Total'], ['paid', 'Paid'], ['remaining', 'Remaining']] as const).map(([field, label]) => <div key={field}><dt className={muted}>{label}</dt><dd className="font-semibold tabular-nums">{formatMoney(line[field], line.currency)}</dd></div>)}
            </dl>
            <section>
              <h3 className="font-semibold">Booking dates</h3>
              <ol className={`mt-2 flex flex-wrap gap-x-3 gap-y-2 text-sm ${muted}`}>
                {([['Requested', line.requestedAt], ['Accepted', line.acceptedAt], ['Secured', line.securedAt],
                  ['Service', line.start], ['Completed', line.completedAt], ['Cancelled', line.cancelledAt]] as const)
                  .filter(([, value]) => value).map(([label, value], index) => (
                    <li key={label}>{index > 0 && <span className="mr-3" aria-hidden="true">→</span>}<strong>{label}</strong> {time(value)}{label === 'Service' && line.end && ` – ${time(line.end)}`}</li>
                  ))}
              </ol>
              {line.cancellationReason && <p className={`mt-2 text-sm ${muted}`}>{line.cancellationReason}</p>}
              {line.pending === 0 && line.available > 0 && dueDate && (
                <p className={`mt-2 text-sm ${muted}`}>Payment due {time(dueDate)}</p>
              )}
            </section>
            <section>
              <h3 className="font-semibold">Payment timeline</h3>
              {line.payments.length === 0 && <p className={`mt-2 text-sm ${muted}`}>No payment attempts recorded.</p>}
              <ol className="mt-3">
                {line.payments.map((payment, index) => (
                  <li key={payment.id} className={`relative ml-1.5 space-y-1.5 border-l-2 pl-5 ${index + 1 === line.payments.length ? 'border-transparent' : 'border-slate-200 pb-5 dark:border-slate-700'}`}>
                    <span aria-hidden="true" className="absolute -left-[7px] top-2 h-3 w-3 rounded-full bg-indigo-500" />
                    <div className="flex flex-wrap items-center gap-2 text-sm"><strong className="capitalize">{readable(payment.type)}</strong><span className="font-semibold tabular-nums">{formatMoney(payment.amount ?? 0, payment.currency)}</span><Badge status={payment.status} /></div>
                    <div className={`space-y-1 text-sm ${muted}`}>
                      {payment.submittedAt && <p>Submitted {time(payment.submittedAt)}{payment.method && ` · ${readable(payment.method)}`}</p>}
                      {payment.confirmedAt && <p>Confirmed {time(payment.confirmedAt)}{payment.milestone && ` · ${payment.milestone}`}</p>}
                      {payment.failedAt && <p>Failed {time(payment.failedAt)}</p>}
                      {payment.failureReason && <p>{payment.failureReason}</p>}
                    </div>
                    <button type="button" className={control} onClick={() => {
                      transactionTarget.current = `transaction-${payment.transactionId}`;
                      drawer.current?.close();
                      setTab('transactions');
                    }}><span aria-hidden="true">↗</span> Transaction</button>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        )}
      </dialog>
    </div>
  );
}
