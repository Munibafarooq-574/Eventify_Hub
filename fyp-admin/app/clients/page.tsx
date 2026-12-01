import { formatMoney } from '@/lib/currency';
import Link from "next/link";
import { redirect } from "next/navigation";

import ClientAvatar from "@/components/ClientAvatar";
import AdminSidebar from "@/components/AdminSidebar";
import ClientsAutoRefresh from "@/components/ClientsAutoRefresh";
import { getAdminToken } from "@/lib/auth";
import { backendFetch } from "@/lib/backend";

const PAGE_SIZE = 20;
const FETCH_LIMIT = PAGE_SIZE + 1;

type ClientRow = {
  clientId: string;
  name: string;
  email: string;
  phoneNumber: string;
  profileImage?: string | null;
  isOnline: boolean;
  clientAccessStatus?: 'ACTIVE' | 'BLOCKED';
  lastSeen: string | null;
  totalEvents: number;
  totalVendorBookings: number;
  totalSpent: number;
  totalSpentUSD?: number;
  pendingEvents: number;
  confirmedEvents: number;
  completedEvents: number;
  cancelledEvents: number;
  lastEventAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

type PageProps = {
  searchParams: Promise<{
    search?: string;
    page?: string;
  }>;
};

function normalizePage(value?: string) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed) || parsed < 1) {
    return 1;
  }

  return Math.floor(parsed);
}

function formatDate(value?: string | null) {
  if (!value) {
    return "Not available";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Not available";
  }

  return new Intl.DateTimeFormat("en-PK", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function formatDateTime(value?: string | null) {
  if (!value) {
    return "Not available";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Not available";
  }

  return new Intl.DateTimeFormat("en-PK", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function clientsUrl(search: string, page: number) {
  const params = new URLSearchParams();

  if (search.trim()) {
    params.set("search", search.trim());
  }

  if (page > 1) {
    params.set("page", String(page));
  }

  const query = params.toString();

  return query ? `/clients?${query}` : "/clients";
}

function initials(name: string) {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2);

  if (!parts.length) {
    return "CL";
  }

  return parts
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

export default async function ClientsPage({
  searchParams,
}: PageProps) {
  const params = await searchParams;

  const search =
    typeof params.search === "string"
      ? params.search.trim()
      : "";

  const page = normalizePage(params.page);

  const token = await getAdminToken();

  if (!token) {
    redirect("/login");
  }

  const skip = (page - 1) * PAGE_SIZE;

  const backendParams = new URLSearchParams({
    limit: String(FETCH_LIMIT),
    skip: String(skip),
  });

  if (search) {
    backendParams.set("search", search);
  }

  const response = await backendFetch(
    `/admin/clients?${backendParams.toString()}`,
    {
      method: "GET",
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );

  if (
    response.status === 401 ||
    response.status === 403
  ) {
    redirect("/login");
  }

  if (!response.ok) {
    throw new Error("Unable to load clients.");
  }

  const rawClients =
    (await response.json()) as ClientRow[];

  if (
    rawClients.length === 0 &&
    page > 1
  ) {
    redirect(clientsUrl(search, 1));
  }

  const hasNext =
    rawClients.length > PAGE_SIZE;

  const clients =
    rawClients.slice(0, PAGE_SIZE);

  const visibleTotalEvents =
    clients.reduce(
      (sum, client) =>
        sum + Number(client.totalEvents || 0),
      0,
    );

  const visibleVendorBookings =
    clients.reduce(
      (sum, client) =>
        sum +
        Number(
          client.totalVendorBookings || 0,
        ),
      0,
    );

  const visibleBookingValue = clients.reduce(
    (totals, client) => ({
      pkr: totals.pkr + client.totalSpent,
      usd: totals.usd + (client.totalSpentUSD ?? 0),
    }),
    { pkr: 0, usd: 0 },
  );

  const onlineCount =
    clients.filter(
      (client) => client.isOnline,
    ).length;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-950">
      {/* Automatically refresh server data every 10 seconds. */}
      <ClientsAutoRefresh />

      <div className="flex min-h-screen flex-col lg:flex-row">       
          <div className="lg:flex lg:w-72 lg:shrink-0 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white">
          <AdminSidebar />
        </div>

        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-[1600px]">

            {/* HEADER */}
            <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="mt-1 text-3xl font-bold tracking-tight">
                  Clients
                </h2>

                <p className="mt-2 max-w-2xl text-sm text-slate-500">
                  Review client accounts, bookings and access.
                </p>
              </div>

            </div>

            {/* SUMMARY */}
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-sm text-slate-500">
                  Clients on this page
                </p>

                <p className="mt-2 text-3xl font-bold">
                  {clients.length}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-sm text-slate-500">
                  Events
                </p>

                <p className="mt-2 text-3xl font-bold">
                  {visibleTotalEvents}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-sm text-slate-500">
                  Vendor Bookings
                </p>

                <p className="mt-2 text-3xl font-bold">
                  {visibleVendorBookings}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-sm text-slate-500">
                  Online Now
                </p>

                <p className="mt-2 text-3xl font-bold">
                  {onlineCount}
                </p>
              </div>
            </section>

            {/* SEARCH */}
            <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <form
                action="/clients"
                method="GET"
                className="flex flex-col gap-3 sm:flex-row"
              >
                <input
                  type="search"
                  name="search"
                  aria-label="Search clients"
                  defaultValue={search}
                  placeholder="Search by name, email or phone"
                  className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-slate-500"
                />

                <button
                  type="submit"
                  className="rounded-xl bg-slate-950 px-6 py-3 text-sm font-semibold text-white transition hover:bg-slate-800"
                >
                  Search
                </button>

                {search ? (
                  <Link
                    href="/clients"
                    className="rounded-xl border border-slate-300 px-6 py-3 text-center text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    Reset
                  </Link>
                ) : null}
              </form>
            </section>

            {/* CLIENT TABLE */}
            <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="overflow-x-auto">
                <div className="admin-table-region admin-table-wide">
                  <table className="admin-adaptive-table w-full divide-y divide-slate-200 text-left">
                  <thead className="bg-slate-50">
                    <tr>
                      <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Client
                      </th>

                      <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Phone
                      </th>

                      <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 text-right whitespace-nowrap">
                        Events
                      </th>

                      <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 text-right whitespace-nowrap">
                        Completed
                      </th>

                      <th scope="col" className="whitespace-nowrap px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Vendor Bookings
                      </th>

                      <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 text-right whitespace-nowrap">
                        Booking Value
                      </th>

                      <th scope="col" className="whitespace-nowrap px-3 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Presence
                      </th>

                      <th scope="col" className="whitespace-nowrap px-3 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Last seen
                      </th>

                      <th scope="col" className="whitespace-nowrap px-3 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Last event
                      </th>

                      <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Joined
                      </th>

                      <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Account status
                      </th>

                      <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Action
                      </th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-100">
                    {clients.map((client) => (
                      <tr
                        key={client.clientId}
                        className="transition hover:bg-slate-50"
                      >
                        <td data-label="Client" className="px-4 py-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <ClientAvatar key={client.profileImage || client.clientId}
                              url={client.profileImage} initials={initials(client.name)} />

                            <div className="min-w-0">
                              <p className="truncate font-semibold">
                                {client.name}
                              </p>

                              <p className="truncate text-sm text-slate-500">
                                {client.email}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td data-label="Phone" className="px-4 py-3 text-sm text-slate-600">
                          {client.phoneNumber}
                        </td>

                        <td data-label="Events" className="px-4 py-3 text-right text-sm font-semibold tabular-nums">
                          {client.totalEvents}
                        </td>
                        <td data-label="Completed" className="px-4 py-3 text-right text-sm font-semibold tabular-nums">
                          {client.completedEvents}
                        </td>
                        <td data-label="Vendor bookings" className="px-4 py-3 text-right text-sm font-semibold tabular-nums">
                          {client.totalVendorBookings}
                        </td>
                        <td data-label="Booking value" className="whitespace-nowrap px-4 py-3 text-right text-sm font-semibold tabular-nums">
                          <BookingValue pkr={client.totalSpent} usd={client.totalSpentUSD ?? 0} />
                        </td>

                        <td data-label="Presence" className="px-3 py-3">
                          <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${client.isOnline ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                            <span aria-hidden="true" className={`size-1.5 rounded-full ${client.isOnline ? "bg-emerald-500" : "bg-slate-400"}`} />
                            {client.isOnline ? "Online" : "Offline"}
                          </span>
                        </td>
                        <td data-label="Last seen" className="whitespace-nowrap px-3 py-3 text-xs text-slate-600 tabular-nums">
                          {client.lastSeen ? formatDateTime(client.lastSeen) : <span aria-label="Last seen unavailable">—</span>}
                        </td>
                        <td data-label="Last event" className="whitespace-nowrap px-3 py-3 text-xs text-slate-600 tabular-nums">
                          {client.lastEventAt ? formatDate(client.lastEventAt) : <span aria-label="Last event unavailable">—</span>}
                        </td>

                        <td data-label="Joined" className="whitespace-nowrap px-4 py-3 text-sm text-slate-600">
                          {formatDate(client.createdAt)}
                        </td>

                        <td data-label="Account status" className="px-4 py-3">
                          <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${client.clientAccessStatus === "BLOCKED" ? "bg-red-100 text-red-800" : "bg-emerald-100 text-emerald-800"}`}>
                            {client.clientAccessStatus === "BLOCKED" ? "Blocked" : "Active"}
                          </span>
                        </td>
                        <td data-label="Action" className="px-4 py-3">
                          <Link
                            href={`/clients/${encodeURIComponent(
                              client.clientId,
                            )}`}
                            className="inline-flex whitespace-nowrap rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
                          >
                            View details
                          </Link>
                        </td>
                      </tr>
                    ))}

                    {clients.length === 0 ? (
                      <tr>
                        <td
                          colSpan={12}
                          className="px-5 py-16 text-center"
                        >
                          <p className="font-semibold text-slate-700">
                            No clients found
                          </p>

                          <p className="mt-1 text-sm text-slate-500">
                            Try another search term.
                          </p>
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                  </table>
                </div>
              </div>

              {/* PAGINATION */}
              <div className="flex flex-col gap-3 border-t border-slate-200 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm text-slate-600">
                    Page{" "}
                    <span className="font-semibold">
                      {page}
                    </span>
                  </p>

                  <div className="mt-1 flex flex-wrap items-baseline gap-x-2 text-xs text-slate-500">
                    <span>Booking value on this page</span>
                    <BookingValue {...visibleBookingValue} />
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {page > 1 ? (
                    <Link
                      href={clientsUrl(
                        search,
                        page - 1,
                      )}
                      className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Previous
                    </Link>
                  ) : (
                    <span className="cursor-not-allowed rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-300">
                      Previous
                    </span>
                  )}

                  {hasNext ? (
                    <Link
                      href={clientsUrl(
                        search,
                        page + 1,
                      )}
                      className="rounded-lg bg-slate-950 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                    >
                      Next
                    </Link>
                  ) : (
                    <span className="cursor-not-allowed rounded-lg bg-slate-200 px-4 py-2 text-sm font-semibold text-slate-400">
                      Next
                    </span>
                  )}
                </div>
              </div>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
function BookingValue({ pkr, usd }: { pkr: number; usd: number }) {
  if (pkr === 0 && usd === 0) return <span aria-label="No booking value">—</span>;
  return (
    <div className="space-y-0.5 whitespace-nowrap tabular-nums">
      {pkr !== 0 && <div>{formatMoney(pkr, 'PKR')}</div>}
      {usd !== 0 && <div>{formatMoney(usd, 'USD')}</div>}
    </div>
  );
}
