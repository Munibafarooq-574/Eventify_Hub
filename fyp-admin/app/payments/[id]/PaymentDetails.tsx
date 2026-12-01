'use client';

import Link from 'next/link';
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

export default function PaymentDetails({ event, fromBookingPackages }: {
  event: BookingPaymentDetails;
  fromBookingPackages: boolean;
}) {
  const packageSource = fromBookingPackages ? 'payment-packages-from-bookings' : 'payment-packages';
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
          <div className="admin-table-region admin-table-wide">
            <table className="admin-adaptive-table w-full text-left text-sm">
            <thead className={`bg-slate-50 dark:bg-slate-800 ${muted}`}>
              <tr>{['Package', 'Vendor', 'Status', 'Total', 'Paid', 'Remaining', 'Booking', 'Payment breakdown'].map((heading, index) => (
                <th key={heading} scope="col" className={`px-4 py-3 ${index >= 3 && index <= 5 ? 'text-right' : ''}`}>{heading}</th>
              ))}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {packages.map(pkg => (
                <tr key={pkg.id} className="hover:bg-slate-50 focus-within:bg-slate-50 dark:hover:bg-slate-800 dark:focus-within:bg-slate-800">
                  <td data-label="Package" className="px-4 py-3">{pkg.name || 'Package'}</td>
                  <td data-label="Vendor" className="px-4 py-3">{pkg.vendorName}</td>
                  <td data-label="Status" className="px-4 py-3"><div className="flex flex-wrap gap-1.5"><Badge status={pkg.status} /><Badge status={pkg.pending > 0 ? 'PENDING' : pkg.paymentStatus} /></div></td>
                  {(['total', 'paid', 'remaining'] as const).map(field => <td data-label={field === "total" ? "Total" : field === "paid" ? "Paid" : "Remaining"} key={field} className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums">{formatMoney(pkg[field], pkg.currency)}</td>)}
                  <td data-label="Booking" className="px-4 py-3">
                    <Link href={`/bookings/${pkg.id}?from=${packageSource}`} aria-label={`View package details for ${pkg.name}`}
                      className={`${control} whitespace-nowrap`}>
                      View details
                    </Link>
                  </td>
                  <td data-label="Payment breakdown" className="px-4 py-3">
                    <button type="button" aria-haspopup="dialog" aria-label={`View payment breakdown for ${pkg.name}`}
                      className={`${control} whitespace-nowrap`}
                      onClick={e => { trigger.current = e.currentTarget; setPackageId(pkg.id); }}>
                      View breakdown
                    </button>
                  </td>
                </tr>
              ))}
              {packages.length === 0 && <tr><td colSpan={8} className={`px-4 py-5 ${muted}`}>No packages recorded.</td></tr>}
            </tbody>
            </table>
          </div>
        </div>
      ) : (
        <TransactionTable event={event} time={time} zone={zone} />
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


function TransactionTable({ event, time, zone }: { event: BookingPaymentDetails; time: (value?: string) => string; zone: string }) {
  const [filter, setFilter] = useState('All');
  const [expanded, setExpanded] = useState<string[]>([]);
  const [copied, setCopied] = useState('');
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(''), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const transactions = [...event.transactions].sort((a, b) => (Date.parse(b.confirmedAt || '') || 0) - (Date.parse(a.confirmedAt || '') || 0));
  type Transaction = (typeof transactions)[number];
  const remaining = (t: Transaction) => t.type === 'REMAINING';
  const combined = (t: Transaction) => t.allocations.length > 1;
  const matches = (t: Transaction, f: string) => f === 'All' || (f === 'Combined' ? combined(t) : f === 'Remaining' ? remaining(t) : !remaining(t));
  const confirmed = transactions.filter(t => t.status === 'SUCCESS');
  const visible = transactions.filter(t => matches(t, filter));
  const filteredConfirmed = visible.filter(t => t.status === 'SUCCESS');
  const total = (rows: Transaction[]) => rows.length ? formatMoneyTotals(rows, t => t.amount ?? 0) : formatMoney(0, event.totals[0]?.currency);
  const toggle = (id: string) => setExpanded(old => old.includes(id) ? old.filter(x => x !== id) : [...old, id]);
  const compactDate = (value?: string) => value ? new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(value)) : '—';
  const grid = '@min-[54rem]:grid @min-[54rem]:grid-cols-[1.15fr_1.65fr_.65fr_1.55fr_.85fr_.9fr_.75fr] @min-[54rem]:items-center @min-[54rem]:gap-2 @min-[54rem]:px-3';
  const pill = 'inline-block whitespace-nowrap rounded-full px-2 py-1 text-xs font-semibold';
  return (
    <section aria-label="Payment transactions" className="min-w-0 space-y-4">
      <header><h2 className="text-xl font-semibold">Payment Transactions</h2><p className={`mt-1 text-sm ${muted}`}>{event.name} · {transactions.length} {transactions.length === 1 ? 'payment' : 'payments'} · latest first</p></header>
      <div className={`${panel} flex flex-wrap items-center gap-3 p-4 @min-[54rem]:gap-5`}>
        {([['Down payments', confirmed.filter(t => !remaining(t))], ['Remaining payments', confirmed.filter(remaining)], ['Total paid', confirmed]] as const).map(([label, rows], i) => (
          <div key={label} className="flex items-center gap-3 @min-[54rem]:gap-5">
            {i > 0 && <span aria-hidden="true" className={muted}>{i === 1 ? '→' : '='}</span>}
            <div><p className={`text-xs ${muted}`}>{label}</p><p className="text-lg font-bold tabular-nums">{total(rows)}</p></div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2" aria-label="Filter payments">
        {['All', 'Down Payment', 'Remaining', 'Combined'].map(f => <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={`rounded-full border px-3 py-2 text-sm ${filter === f ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900' : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800'}`}>{f} {transactions.filter(t => matches(t, f)).length}</button>)}
      </div>
      <div className={`${panel} @container`}>
        <div role="table" aria-label="Payment transactions" className="min-w-0">
          <div role="row" className={`hidden ${grid} bg-slate-50 py-3 text-xs font-semibold dark:bg-slate-800 ${muted}`}>
            {['Confirmed', 'Type', 'Reference', 'Vendors / Packages', 'Amount', 'Status', 'Action'].map((h, i) => <div role="columnheader" key={h} className={i === 4 || i === 6 ? 'text-right' : ''}>{h}</div>)}
          </div>
          {visible.map(t => {
            const open = expanded.includes(t.id);
            const vendors = new Map(t.allocations.map(a => [a.vendorId, a.vendorName]));
            const count = t.allocations.length;
            return <div key={t.id} role="rowgroup" className="border-t border-slate-200 dark:border-slate-700">
              <div role="row" id={`transaction-${t.id}`} tabIndex={0} aria-expanded={open} onClick={() => toggle(t.id)} onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(t.id); } }} className={`${grid} grid cursor-pointer grid-cols-2 gap-2 p-3 text-sm hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500 dark:hover:bg-slate-800 @min-[54rem]:min-h-[52px]`}>
                <div role="cell" className="order-3 @min-[54rem]:order-none"><span aria-hidden="true" className={`mr-2 inline-block text-slate-500 transition-transform ${open ? 'rotate-90' : ''}`}>▸</span>{compactDate(t.confirmedAt)}</div>
                <div role="cell" className="order-1 flex flex-wrap gap-1 @min-[54rem]:order-none "><span className={`${pill} ${remaining(t) ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200' : 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'}`}>{remaining(t) ? 'Remaining' : 'Down Payment'}</span>{combined(t) && <span className={`${pill} bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200`}>Combined</span>}</div>
                <div role="cell" className={`order-5 font-mono text-xs @min-[54rem]:order-none ${muted}`}>{t.reference ? '…' + t.reference.slice(-4) : '—'}</div>
                <div role="cell" className="order-4 break-words @min-[54rem]:order-none" title={Array.from(vendors.values()).join(', ')}>{vendors.size === 1 ? Array.from(vendors.values())[0] : `${vendors.size} vendors`} · {count} {count === 1 ? 'package' : 'packages'}</div>
                <div role="cell" className="order-2 text-right font-bold tabular-nums @min-[54rem]:order-none">{t.amount === null ? '—' : formatMoney(t.amount, t.currency)}</div>
                <div role="cell" className="order-6 @min-[54rem]:order-none"><Badge status={t.status} /></div>
                <div role="cell" className="order-7 col-span-2 text-right @min-[54rem]:order-none @min-[54rem]:col-span-1" onClick={e => e.stopPropagation()}>{t.receiptUrl && <a className={control} href={t.receiptUrl}>Receipt</a>}</div>
              </div>
              {open && <div className="bg-slate-50 text-sm dark:bg-slate-800/60">
                {t.allocations.map(a => <div role="row" key={a.id} className={`${grid} flex justify-between border-t border-slate-200 py-2 dark:border-slate-700`}><div role="cell" className="pl-5 @min-[54rem]:col-span-4">└ {a.vendorName} · {a.name}{t.status === 'MIXED' && ` · ${labels[a.status] ?? a.status}`}</div><div role="cell" className="pr-3 text-right font-medium tabular-nums @min-[54rem]:pr-0">{formatMoney(a.amount, a.currency)}</div></div>)}
                <div className={`flex flex-wrap items-center gap-2 break-all px-5 py-3 text-xs ${muted}`}>
                  {t.submittedAt && <span>Submitted {time(t.submittedAt)}</span>}{t.method && <span className="capitalize">· {readable(t.method)}</span>}{t.reference && <><span>· {t.reference}</span><button type="button" className="font-medium text-indigo-700 dark:text-indigo-300" onClick={async () => { try { await navigator.clipboard.writeText(t.reference!); setCopied('Reference copied'); } catch { setCopied('Could not copy reference'); } }}>Copy reference</button></>}
                  {t.failedAt && <span>Failed {time(t.failedAt)}</span>}{t.failureReason && <span>{t.failureReason}</span>}
                  {t.status === 'PENDING' && <BookingPaymentActions paymentId={t.paymentId} status={t.status} />}
                </div>
              </div>}
            </div>;
          })}
          {!visible.length && <p className={`p-5 text-sm ${muted}`}>No payments match this filter.</p>}
          <div role="row" className={`${grid} flex justify-between gap-3 border-t border-slate-200 bg-slate-50 p-3 text-sm font-bold dark:border-slate-700 dark:bg-slate-800`}><div role="cell" className="@min-[54rem]:col-span-4">Total confirmed ({filteredConfirmed.length} {filteredConfirmed.length === 1 ? 'payment' : 'payments'})</div><div role="cell" className="text-right tabular-nums">{total(filteredConfirmed)}</div></div>
        </div>
      </div>
      {copied && <div role="status" className="fixed bottom-5 right-5 z-50 rounded-lg bg-slate-900 px-4 py-3 text-sm text-white shadow-lg dark:bg-slate-100 dark:text-slate-900">{copied}</div>}
    </section>
  );
}
