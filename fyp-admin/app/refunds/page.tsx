import { formatMoneyTotals, currencySymbol, currencyOf } from '@/lib/currency';
import Link from "next/link";
import { refundFilters, refundListParams, refundListQuery, refundsUrl, type RefundListParams } from "@/lib/refund-list";
import { redirect } from "next/navigation";

import AdminSidebar from "@/components/AdminSidebar";
import RefundStatusActions from "@/components/RefundStatusActions";

import { getAdminToken } from "@/lib/auth";
import { backendFetch } from "@/lib/backend";

type Person = {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
};

type RefundBooking = {
  serviceName?: string | null;
  totalAmount?: number;
  status?: string | null;
  cancelledBy?: string | null;
  cancelledAt?: string | null;
  cancellationReason?: string | null;
};

type RefundStatus =
  | "PENDING"
  | "PROCESSING"
  | "REFUNDED"
  | "REJECTED"
  | "NO_REFUND_DUE";

type AdminRefundRow = {
  refundId: string;
  vendorOrderId: string;
  orderId: string;

  client?: Person | null;
  vendor?: Person | null;

  booking?: RefundBooking | null;

  amountPaid: number;
  refundAmount: number;
  withheldAmount: number;

  initiatedBy:
    | "ORGANIZER_CANCELLED"
    | "VENDOR_CANCELLED";

  daysBeforeEvent: number;

  cancellationPolicyApplied?: string | null;

  status: RefundStatus;

  closedAt?: string | null;
  processedAt?: string | null;
  refundedAt?: string | null;
  rejectedAt?: string | null;

  notes?: string | null;

  createdAt?: string | null;
  updatedAt?: string | null;
};

type SearchParams = Promise<RefundListParams>;

const money = (
  value?: number | null, currency?: unknown
) =>
  `${currencySymbol(currency)} ${Number(
    value || 0,
  ).toLocaleString("en-PK")}`;

const readable = (
  value?: string | null,
) => {
  if (!value) {
    return "—";
  }

  return value
    .toLowerCase()
    .split("_")
    .map(
      (part) =>
        part.charAt(0).toUpperCase() +
        part.slice(1),
    )
    .join(" ");
};

const formatDateTime = (
  value?: string | null,
) => {
  if (!value) {
    return "—";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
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
};

const refundStatusClass = (
  status?: string,
) => {
  switch (status) {
    case "REFUNDED":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";

    case "PROCESSING":
      return "border-blue-200 bg-blue-50 text-blue-700";

    case "PENDING":
      return "border-amber-200 bg-amber-50 text-amber-700";

    case "REJECTED":
      return "border-red-200 bg-red-50 text-red-700";

    default:
      return "border-slate-200 bg-slate-50 text-slate-700";
  }
};

export default async function RefundsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const token = await getAdminToken();

  if (!token) {
    redirect("/login");
  }

  const list = refundListParams(await searchParams);
  const { status: selectedStatus, search, page, pageSize } = list;
  const offset = (page - 1) * pageSize;
  const query = new URLSearchParams({ limit: String(pageSize + 1), skip: String(offset) });
  if (selectedStatus !== "ALL") query.set("status", selectedStatus);
  if (search) query.set("search", search);

  const response = await backendFetch(
    `/admin/finance/refunds?${query.toString()}`,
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
    throw new Error(
      "Unable to load refunds.",
    );
  }

  const loadedRefunds = (await response.json()) as AdminRefundRow[];
  const hasNext = loadedRefunds.length > pageSize;
  const refunds = loadedRefunds.slice(0, pageSize);
  if (page > 1 && !refunds.length) redirect(refundsUrl({ ...list, page: 1 }));

  const bookingQuery = refundListQuery(list);
  bookingQuery.set("from", "refunds");

  const processingCount =
    refunds.filter(
      (refund) =>
        refund.status ===
        "PROCESSING",
    ).length;

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
        <div className="flex min-h-screen flex-col lg:flex-row">
           <div className="lg:flex lg:w-72 lg:shrink-0 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white">
          <AdminSidebar />
        </div>


        <section className="min-w-0 flex-1">
          <header className="border-b border-slate-200 bg-white">
            <div className="mx-auto max-w-[1800px] px-5 py-6 sm:px-8">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div>
                  <p className="text-sm font-semibold text-slate-500">
                    Finance
                  </p>

                  <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
                    Refund Management
                  </h2>

                  <p className="mt-2 max-w-3xl text-sm text-slate-500">
                    Review and track
                    client-vendor refund
                    settlements. Eventify Hub
                    records settlement status
                    but does not treat booking
                    funds as platform revenue.
                  </p>
                </div>

                <Link
                  href="/dashboard"
                  className="inline-flex rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  Back to Dashboard
                </Link>
              </div>
            </div>
          </header>

          <div className="mx-auto max-w-[1800px] space-y-6 px-5 py-6 sm:px-8">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-sm font-medium text-slate-500">
                  Refunds on this page
                </p>

                <p className="mt-3 text-3xl font-bold text-slate-950">
                  {refunds.length}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-sm font-medium text-slate-500">
                  Refund Amount on this page
                </p>

                <p className="mt-3 text-3xl font-bold text-amber-700">
                  {formatMoneyTotals(refunds, refund => Number(refund.refundAmount || 0))}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-sm font-medium text-slate-500">
                  Processing Cases on this page
                </p>

                <p className="mt-3 text-3xl font-bold text-blue-700">
                  {processingCount}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-sm font-medium text-slate-500">
                  Confirmed Refunded on this page
                </p>

                <p className="mt-3 text-3xl font-bold text-emerald-700">
                  {formatMoneyTotals(refunds.filter(refund => refund.status === "REFUNDED"), refund => Number(refund.refundAmount || 0))}
                </p>
              </div>
            </div>

            <form key={`${search}:${pageSize}:${selectedStatus}`} action="/refunds"
              className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-end">
              {selectedStatus !== "ALL" && <input type="hidden" name="status" value={selectedStatus} />}
              <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-medium">
                Client or vendor email or phone
                <input type="search" name="search" defaultValue={search} maxLength={254}
                  className="rounded-lg border border-slate-300 px-3 py-2" placeholder="Search by email or phone" />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Rows per page
                <select name="pageSize" defaultValue={pageSize} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                </select>
              </label>
              <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Apply</button>
              {search && <Link href={refundsUrl({ ...list, search: "", page: 1 })} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">Clear search</Link>}
            </form>

            <div className="flex flex-wrap gap-2">
              {refundFilters.map(
                (filter) => {
                  const active =
                    selectedStatus ===
                    filter.value;

                  return (
                    <Link
                      key={filter.value}
                      href={refundsUrl({ ...list, status: filter.value, page: 1 })}
                      className={
                        active
                          ? "rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
                          : "rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-100"
                      }
                    >
                      {filter.label}
                    </Link>
                  );
                },
              )}
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              {refunds.length === 0 ? (
                <div className="px-6 py-16 text-center">
                  <h3 className="text-lg font-bold text-slate-900">
                    No refunds found
                  </h3>

                  <p className="mt-2 text-sm text-slate-500">
                    No refund records match
                    this filter yet.
                  </p>
                </div>
              ) : (
                <table role="table" aria-label="Refund records" className="block w-full text-left text-sm xl:table xl:table-fixed">
                  <thead role="rowgroup" className="hidden bg-slate-50 xl:table-header-group">
                    <tr role="row" className="border-b border-slate-200">
                      <th role="columnheader" scope="col" className="w-[14%] px-3 py-3">Client</th>
                      <th role="columnheader" scope="col" className="w-[14%] px-3 py-3">Vendor</th>
                      <th role="columnheader" scope="col" className="w-[13%] px-3 py-3">Booking</th>
                      <th role="columnheader" scope="col" className="w-[16%] px-3 py-3">Cancellation</th>
                      <th role="columnheader" scope="col" className="w-[16%] px-3 py-3">Amounts</th>
                      <th role="columnheader" scope="col" className="w-[13%] px-3 py-3">Status</th>
                      <th role="columnheader" scope="col" className="w-[14%] px-3 py-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup" className="block divide-y divide-slate-200 xl:table-row-group">
                    {refunds.map((refund) => {
                      const currency = currencyOf(refund);
                      const cancelledBy = refund.initiatedBy === "ORGANIZER_CANCELLED" ? "Client" : "Vendor";
                      const cancelledByName = cancelledBy === "Client" ? refund.client?.name : refund.vendor?.name;
                      return (
                        <tr key={refund.refundId} role="row"
                          className="grid min-w-0 grid-cols-1 gap-x-2 gap-y-2 p-2 hover:bg-slate-50/70 sm:grid-cols-2 xl:table-row xl:align-top">
                          <RefundCell label="Client"><RefundContact person={refund.client} fallback="Unknown Client" /></RefundCell>
                          <RefundCell label="Vendor"><RefundContact person={refund.vendor} fallback="Unknown Vendor" /></RefundCell>
                          <RefundCell label="Booking">
                            {refund.vendorOrderId && <Link href={`/bookings/${encodeURIComponent(refund.vendorOrderId)}?${bookingQuery}`}
                              className="font-semibold text-blue-700 underline">Open booking</Link>}
                            {refund.vendorOrderId && <p className="mt-1 break-all text-xs text-slate-500">{refund.vendorOrderId}</p>}
                            <p className="mt-1 font-semibold">{refund.booking?.serviceName ?? "—"}</p>
                            <p className="text-xs text-slate-500">{readable(refund.booking?.status)}</p>
                          </RefundCell>
                          <RefundCell label="Cancellation">
                            <p className="font-semibold">Cancelled by {cancelledBy}{cancelledByName ? ` — ${cancelledByName}` : ""}</p>
                            <p className="mt-1">{refund.booking?.cancellationReason ?? "No reason provided"}</p>
                            <p className="mt-1 text-xs text-slate-500">{formatDateTime(refund.booking?.cancelledAt)}</p>
                            <p className="mt-2 text-xs font-semibold">Policy · {readable(refund.cancellationPolicyApplied)}</p>
                            <p className="text-xs text-slate-500">{refund.daysBeforeEvent} day(s) before event</p>
                          </RefundCell>
                          <RefundCell label="Amounts">
                            <dl className="space-y-1 text-xs tabular-nums">
                              {([
                                ["Booking total", refund.booking?.totalAmount, "text-slate-700"],
                                ["Paid", refund.amountPaid, "text-slate-700"],
                                ["Refund", refund.refundAmount, "text-emerald-700"],
                                ["Withheld", refund.withheldAmount, "text-red-700"],
                              ] as const).map(([label, amount, color]) => (
                                <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-2">
                                  <dt className="text-slate-500">{label}</dt>
                                  <dd className={`font-semibold ${color}`}>{money(amount, currency)}</dd>
                                </div>
                              ))}
                            </dl>
                          </RefundCell>
                          <RefundCell label="Status">
                            <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-bold ${refundStatusClass(refund.status)}`}>
                              {readable(refund.status)}
                            </span>
                            {refund.status === "REFUNDED" && <p className="mt-1 text-xs text-slate-500">{formatDateTime(refund.refundedAt)}</p>}
                            {refund.status === "REJECTED" && <p className="mt-1 text-xs text-slate-500">{formatDateTime(refund.rejectedAt)}</p>}
                            {refund.status === "NO_REFUND_DUE" && <p className="mt-1 text-xs text-slate-500">Closed {formatDateTime(refund.closedAt)} · No money returned</p>}
                            <p className="mt-2 text-xs text-slate-500">Created {formatDateTime(refund.createdAt)}</p>
                          </RefundCell>
                          <RefundCell label="Actions">
                            <RefundStatusActions refundId={refund.refundId} currentStatus={refund.status} refundAmount={refund.refundAmount} />
                          </RefundCell>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
              {refunds.length > 0 && (
                <nav aria-label="Refund pagination" className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-sm">
                  <span className="text-slate-600">Showing {offset + 1}–{offset + refunds.length} · Page {page}</span>
                  <div className="flex gap-2">
                    {page > 1 && <Link className="rounded-lg border border-slate-300 px-3 py-2" href={refundsUrl({ ...list, page: page - 1 })}>Previous</Link>}
                    {hasNext && <Link className="rounded-lg border border-slate-300 px-3 py-2" href={refundsUrl({ ...list, page: page + 1 })}>Next</Link>}
                  </div>
                </nav>
              )}
            </div>

            <p className="text-xs text-slate-400">
              Refund records represent
              client-vendor settlement tracking.
              Mark Refunded only after the refund
              has actually been confirmed.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}

function RefundCell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <td role="cell" className="block min-w-0 px-3 py-2 [overflow-wrap:anywhere] xl:table-cell xl:py-4">
      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500 xl:hidden">{label}</p>
      {children}
    </td>
  );
}

function RefundContact({ person, fallback }: { person?: Person | null; fallback: string }) {
  return (
    <>
      <p className="font-semibold text-slate-900">{person?.name ?? fallback}</p>
      {person?.email && <p className="mt-1 text-xs text-slate-600">{person.email}</p>}
      <p className="mt-1 text-xs text-slate-600">Phone · {person?.phone?.trim() || "—"}</p>
    </>
  );
}
