import { formatMoney } from '@/lib/currency';
import { formatEventTime } from '@/lib/booking-time';
import { bookingDate } from '../../bookings/booking-display';
import ClientAvatar from '@/components/ClientAvatar';
import ClientAccessControl from "@/components/ClientAccessControl";
import Link from "next/link";
import {
  notFound,
  redirect,
} from "next/navigation";

import { getAdminToken } from "@/lib/auth";
import { backendFetch } from "@/lib/backend";

type ClientBooking = {
  bookingId: string;
  vendorId: string | null;
  vendorName: string;
  serviceName: string;
  amount: number;
  downPayment: number;
  remaining: number;
  bookingStatus: string;
  paymentStatus: string | null;
  createdAt: string | null;
};

type ClientEvent = {
  orderId: string;
  eventName: string;
  eventType: string;
  guests: number;
  eventDate: string | null;
  eventTime: string;
  eventStartDateTime: string | null;
  eventEndDateTime: string | null;
  eventDurationMinutes: number;
  totalAmount: number;
  discount: number;
  finalAmount: number;
  status: string;
  vendorBookingCount: number;
  currency?: 'PKR' | 'USD';
  bookings: ClientBooking[];
  createdAt: string | null;
  updatedAt: string | null;
};

type ClientDetail = {
  clientId: string;
  name: string;
  email: string;
  phoneNumber: string;
  profileImage?: string | null;
  clientCity?: string | null;
  clientRegion?: string | null;
  country?: string | null;
  marketplaceCountryCode?: string | null;
  isOnline: boolean;
  clientAccessStatus?: 'ACTIVE' | 'BLOCKED';
  clientBlockReason?: string | null;
  clientBlockedAt?: string | null;
  lastSeen: string | null;
  totalEvents: number;
  totalVendorBookings: number;
  totalSpent: number;
  totalSpentUSD?: number;
  pendingEvents: number;
  confirmedEvents: number;
  completedEvents: number;
  cancelledEvents: number;
  events: ClientEvent[];
  createdAt: string | null;
  updatedAt: string | null;
};

type PageProps = {
  params: Promise<{
    id: string;
  }>;
  searchParams: Promise<{ event?: string | string[] }>;
};

function formatDate(
  value?: string | null,
) {
  if (!value) {
    return "Not available";
  }

  const date =
    new Date(value);

  if (
    Number.isNaN(
      date.getTime(),
    )
  ) {
    return "Not available";
  }

  return new Intl.DateTimeFormat(
    "en-PK",
    {
      day: "2-digit",
      month: "short",
      year: "numeric",
    },
  ).format(date);
}

function formatDateTime(
  value?: string | null,
) {
  if (!value) {
    return "Not available";
  }

  const date =
    new Date(value);

  if (
    Number.isNaN(
      date.getTime(),
    )
  ) {
    return "Not available";
  }

  return new Intl.DateTimeFormat(
    "en-PK",
    {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    },
  ).format(date);
}

function statusClass(
  status?: string | null,
) {
  const value =
    status?.toLowerCase() ||
    "";

  if (
    value === "completed" ||
    value === "paid" ||
    value === "success"
  ) {
    return "bg-emerald-100 text-emerald-700";
  }

  if (
    value === "pending" ||
    value ===
      "payment_required"
  ) {
    return "bg-amber-100 text-amber-700";
  }

  if (
    value === "cancelled" ||
    value ===
      "cancelled_by_vendor" ||
    value === "rejected"
  ) {
    return "bg-rose-100 text-rose-700";
  }

  if (
    value === "accepted" ||
    value === "confirmed"
  ) {
    return "bg-blue-100 text-blue-700";
  }

  return "bg-slate-100 text-slate-600";
}

function prettyStatus(
  value?: string | null,
) {
  if (!value) {
    return "Not available";
  }

  return value
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) =>
      letter.toUpperCase(),
    );
}

export default async function ClientDetailPage({
  params,
  searchParams,
}: PageProps) {
  const { id } =
    await params;

  const token =
    await getAdminToken();

  if (!token) {
    redirect("/login");
  }

  const response =
    await backendFetch(
      `/admin/clients/${encodeURIComponent(
        id,
      )}`,
      {
        method: "GET",
        cache: "no-store",
        headers: {
          Authorization:
            `Bearer ${token}`,
        },
      },
    );

  if (
    response.status === 401 ||
    response.status === 403
  ) {
    redirect("/login");
  }

  if (
    response.status === 404
  ) {
    notFound();
  }

  if (!response.ok) {
    throw new Error(
      "Unable to load client details.",
    );
  }

  const client =
    (await response.json()) as ClientDetail | null;

  if (!client) {
    notFound();
  }

  const { event: openEvent } = await searchParams;
  const blocked = client.clientAccessStatus === 'BLOCKED';
  const country = client.country || (client.marketplaceCountryCode === 'PK' ? 'Pakistan'
    : client.marketplaceCountryCode === 'US' ? 'United States' : null);
  const initials = client.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  const profile = [
    ['Name', client.name],
    ['Email', client.email],
    ['Phone', client.phoneNumber],
    ['Country', country],
    ...(client.clientCity?.trim() ? [['City', [client.clientCity.trim(), client.clientRegion?.trim()].filter(Boolean).join(', ')]] : []),
    ['Joined', formatDate(client.createdAt)],
  ];
  const activity = [
    ['Pending events', client.pendingEvents],
    ['Confirmed events', client.confirmedEvents],
    ['Cancelled events', client.cancelledEvents],
    ['Last seen', formatDateTime(client.lastSeen)],
    ['Profile updated', formatDateTime(client.updatedAt)],
  ];

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-950 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1400px] space-y-6">
        <Link href="/clients" className="inline-flex text-sm font-semibold text-indigo-800 hover:underline">← Back to Clients</Link>

        <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex min-w-0 items-center gap-4">
            <ClientAvatar key={client.profileImage || client.clientId} url={client.profileImage} initials={initials} />
            <div className="min-w-0">
              <h1 className="break-words text-2xl font-bold tracking-tight">{client.name}</h1>
              <p className="break-all text-sm text-slate-600">{client.email}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${client.isOnline ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
              {client.isOnline ? 'Online' : 'Offline'}
            </span>
            <span className="break-all font-mono text-xs text-slate-500" aria-label="Client ID">{client.clientId}</span>
          </div>
        </header>

        <ClientAccessControl key={client.clientAccessStatus ?? 'ACTIVE'} clientId={client.clientId} blocked={blocked}
          reason={client.clientBlockReason} blockedAt={client.clientBlockedAt ? formatDate(client.clientBlockedAt) : null} />

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Client booking summary">
          <Metric label="Total events">{client.totalEvents}</Metric>
          <Metric label="Completed events">{client.completedEvents}</Metric>
          <Metric label="Vendor bookings">{client.totalVendorBookings}</Metric>
          <Metric label="Booking value">
            {(client.totalSpent !== 0 || !client.totalSpentUSD) && <div>{formatMoney(client.totalSpent, 'PKR')}</div>}
            {Boolean(client.totalSpentUSD) && <div>{formatMoney(client.totalSpentUSD ?? 0, 'USD')}</div>}
          </Metric>
        </section>

        <div className="grid gap-4 lg:grid-cols-2">
          <InfoPanel title="Account Information" rows={profile} />
          <InfoPanel title="Activity" rows={activity} />
        </div>

        <section aria-labelledby="event-history">
          <h2 id="event-history" className="mb-3 text-xl font-bold">Event History</h2>
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="admin-table-region admin-table-medium">
              <table className="admin-adaptive-table w-full text-left text-sm">
              <thead className="bg-slate-100/75 text-xs font-semibold text-slate-600">
                <tr>{['Event', 'Date & time', 'Guests', 'Status', 'Packages', 'Booking value'].map((label, index) => (
                  <th key={label} scope="col" className={`whitespace-nowrap px-4 py-3 ${index === 2 || index >= 4 ? 'text-right' : ''}`}>{label}</th>
                ))}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {client.events.map(event => (
                  <EventRows key={event.orderId} event={event} clientId={client.clientId} initiallyOpen={event.orderId === openEvent} />
                ))}
                {client.events.length === 0 && <tr><td colSpan={6} className="p-8 text-center text-slate-500">No events yet.</td></tr>}
              </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

function Metric({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <p className="text-sm text-slate-600">{label}</p>
    <div className="mt-1 text-xl font-bold tabular-nums">{children}</div>
  </div>;
}

function InfoPanel({ title, rows }: { title: string; rows: (string | number | null)[][] }) {
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <h2 className="text-base font-bold">{title}</h2>
    <dl className="mt-3 grid grid-cols-2 gap-x-5 gap-y-3 text-sm">
      {rows.map(([label, value]) => <div key={label} className="min-w-0">
        <dt className="text-slate-500">{label}</dt>
        <dd className="mt-0.5 break-words font-medium">{value === null || value === '' ? '—' : value}</dd>
      </div>)}
    </dl>
  </section>;
}

function StatusBadge({ status }: { status?: string | null }) {
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-1 text-xs font-semibold ${statusClass(status)}`}>{prettyStatus(status)}</span>;
}

function EventRows({ event, clientId, initiallyOpen }: { event: ClientEvent; clientId: string; initiallyOpen: boolean }) {
  const eventDate = event.eventDate ? bookingDate(event.eventDate) : '—';
  const source = new URLSearchParams({ from: 'client-history', client: clientId, event: event.orderId }).toString();
  return (
    <>
      <tr id={`event-${event.orderId}`} className="scroll-mt-6">
        <td data-label="Event" className="px-4 py-3">
          <div className="font-semibold">{event.eventName}</div>
          <div className="mt-0.5 text-xs text-slate-500">{event.eventType}</div>
        </td>
        <td data-label="Date & time" className="whitespace-nowrap px-4 py-3">{eventDate}{event.eventTime && <div className="text-xs text-slate-500">{formatEventTime(event.eventTime)}</div>}</td>
        <td data-label="Guests" className="px-4 py-3 text-right tabular-nums">{event.guests}</td>
        <td data-label="Status" className="px-4 py-3"><StatusBadge status={event.status} /></td>
        <td data-label="Packages" className="px-4 py-3 text-right tabular-nums">{event.vendorBookingCount}</td>
        <td data-label="Booking value" className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">{formatMoney(event.finalAmount, event.currency)}</td>
      </tr>
      {event.bookings.length > 0 && <tr className="bg-slate-50/70">
        <td colSpan={6} className="px-4 py-2">
          <details open={initiallyOpen || undefined}>
            <summary className="cursor-pointer text-sm font-semibold text-indigo-800">Vendor bookings <span className="text-slate-500">({event.bookings.length})</span></summary>
            <div className="admin-table-region admin-table-medium">
              <table className="admin-adaptive-table my-3 w-full rounded-lg bg-white text-left text-sm">
              <thead className="text-xs text-slate-600"><tr>{['Package', 'Vendor', 'Booking status', 'Payment', 'Amount', 'Remaining'].map((label, index) => (
                <th key={label} scope="col" className={`whitespace-nowrap px-3 py-2 ${index >= 4 ? 'text-right' : ''}`}>{label}</th>
              ))}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {event.bookings.map(booking => <tr key={booking.bookingId}>
                  <td data-label="Package" className="px-3 py-2">
                    <Link href={`/bookings/${encodeURIComponent(booking.bookingId)}?${source}`} className="font-semibold text-indigo-800 hover:underline">{booking.serviceName}</Link>
                  </td>
                  <td data-label="Vendor" className="px-3 py-2">
                    {booking.vendorId ? <Link href={`/vendors/${encodeURIComponent(booking.vendorId)}?${source}`}
                      className="font-medium text-indigo-800 hover:underline">{booking.vendorName}</Link> : booking.vendorName}
                  </td>
                  <td data-label="Booking status" className="px-3 py-2"><StatusBadge status={booking.bookingStatus} /></td>
                  <td data-label="Payment" className="px-3 py-2"><StatusBadge status={booking.paymentStatus} /></td>
                  <td data-label="Amount" className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(booking.amount, event.currency)}</td>
                  <td data-label="Remaining" className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(booking.remaining, event.currency)}</td>
                </tr>)}
              </tbody>
              </table>
            </div>
          </details>
        </td>
      </tr>}
    </>
  );
}
