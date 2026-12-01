// fyp-admin/app/subscriptions/page.tsx

import Link from "next/link";
import { redirect } from "next/navigation";

import LogoutButton from "@/components/LogoutButton";
import AdminSidebar from "@/components/AdminSidebar";
import SubscriptionPaymentActions from "@/components/SubscriptionPaymentActions";

import { getAdminToken } from "@/lib/auth";
import { backendFetch } from "@/lib/backend";

type SubscriptionVendor = {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  categoryName?: string | null;
  brandName?: string | null;
};

type VerifiedBy = {
  id: string;
  name?: string | null;
  email?: string | null;
};

type SubscriptionPaymentRow = {
  subscriptionId: string;

  vendor: SubscriptionVendor | null;

    plan: string;

  activationType?: string | null;
  planChangeType?: string | null;
  scheduledActivationDate?: string | null;

  subscriptionStatus: string;

  paymentStatus: string;

  paymentProvider: string;

  paymentReference?: string | null;

  amountDue: number;
  currency?: 'PKR' | 'USD';

  amountPaid: number;

  paymentSubmittedAt?: string | null;

  startDate?: string | null;

  endDate?: string | null;

  verifiedAt?: string | null;

  verifiedBy?: VerifiedBy | null;

  rejectionReason?: string | null;

  isCurrent: boolean;

  createdAt?: string | null;

  updatedAt?: string | null;
};

type SubscriptionPaymentsResponse = {
  total: number;
  limit: number;
  skip: number;
  items: SubscriptionPaymentRow[];
};

type SearchParams = {
  status?: string;
  plan?: string;
  search?: string;
  page?: string;
  pageSize?: string;
};

type PageProps = {
  searchParams?: Promise<SearchParams>;
};

const money = (value?: number | null, currency: 'PKR' | 'USD' = 'PKR') => {
  const symbol = currency === 'USD' ? '$' : 'Rs.';
  const formatted = Number(value || 0).toLocaleString(
    currency === 'USD' ? 'en-US' : 'en-PK',
    { minimumFractionDigits: currency === 'USD' ? 2 : 0, maximumFractionDigits: 2 },
  );
  return symbol + ' ' + formatted;
};

const formatDateTime = (
  value?: string | null,
) => {
  if (!value) {
    return "N/A";
  }

  const date = new Date(value);

  if (
    Number.isNaN(
      date.getTime(),
    )
  ) {
    return "N/A";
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

const formatDate = (
  value?: string | null,
) => {
  if (!value) {
    return "N/A";
  }

  const date = new Date(value);

  if (
    Number.isNaN(
      date.getTime(),
    )
  ) {
    return "N/A";
  }

  return new Intl.DateTimeFormat(
    "en-PK",
    {
      day: "2-digit",
      month: "short",
      year: "numeric",
    },
  ).format(date);
};

const prettyText = (
  value?: string | null,
) => {
  if (!value) {
    return "N/A";
  }

  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) =>
      letter.toUpperCase(),
    );
};

const paymentStatusClass = (
  status?: string,
) => {
  switch (
    String(status || "").toUpperCase()
  ) {
    case "PAID":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";

    case "PENDING":
      return "border-amber-200 bg-amber-50 text-amber-700";

    case "FAILED":
      return "border-red-200 bg-red-50 text-red-700";

    default:
      return "border-slate-200 bg-slate-50 text-slate-700";
  }
};

const planClass = (
  plan?: string,
) => {
  switch (
    String(plan || "").toLowerCase()
  ) {
    case "premium":
      return "border-violet-200 bg-violet-50 text-violet-700";

    case "growth":
      return "border-blue-200 bg-blue-50 text-blue-700";

    case "basic":
      return "border-slate-200 bg-slate-100 text-slate-700";

    default:
      return "border-slate-200 bg-slate-50 text-slate-600";
  }
};

export default async function SubscriptionsPage({
  searchParams,
}: PageProps) {
  const token =
    await getAdminToken();

  if (!token) {
    redirect("/login");
  }

  const params =
    searchParams
      ? await searchParams
      : {};

  const statusFilters = ["ALL", "PENDING", "PAID", "FAILED"];
  const requestedStatus = typeof params.status === "string" ? params.status.toUpperCase() : "";
  const status = statusFilters.includes(requestedStatus) ? requestedStatus : "ALL";
  const plan = typeof params.plan === "string" && /^[a-z][a-z0-9-]{0,63}$/i.test(params.plan)
    ? params.plan.toUpperCase() : "ALL";
  const search = typeof params.search === "string" ? params.search.trim().slice(0, 254) : "";
  const pageSize = params.pageSize === "10" ? 10 : 20;
  const requestedPage = Number(params.page);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 &&
    Number.isSafeInteger((requestedPage - 1) * pageSize) ? requestedPage : 1;
  const offset = (page - 1) * pageSize;

  const filterHref = (nextStatus: string, nextPlan: string, nextPage = 1, nextSearch = search) => {
    const filterQuery = new URLSearchParams();
    if (nextStatus !== "ALL") filterQuery.set("status", nextStatus);
    if (nextPlan !== "ALL") filterQuery.set("plan", nextPlan);
    if (nextSearch) filterQuery.set("search", nextSearch);
    if (pageSize !== 20) filterQuery.set("pageSize", String(pageSize));
    if (nextPage > 1) filterQuery.set("page", String(nextPage));
    const query = filterQuery.toString();
    return query ? `/subscriptions?${query}` : "/subscriptions";
  };

  const query = new URLSearchParams({ limit: String(pageSize), skip: String(offset) });
  if (status !== "ALL") query.set("status", status);
  if (plan !== "ALL") query.set("plan", plan);
  if (search) query.set("search", search);

  const response =
    await backendFetch(
      `/admin/finance/subscription-payments?${query.toString()}`,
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

  if (!response.ok) {
    throw new Error(
      "Unable to load subscription payments.",
    );
  }

  const result =
    (await response.json()) as SubscriptionPaymentsResponse;

  const items =
    Array.isArray(result.items)
      ? result.items
      : [];

  const totalPages = Math.max(1, Math.ceil(result.total / pageSize));
  if (page > totalPages) redirect(filterHref(status, plan, totalPages));

  const pendingCount =
    items.filter(
      (item) =>
        String(
          item.paymentStatus,
        ).toUpperCase() ===
        "PENDING",
    ).length;

  const paidCount =
    items.filter(
      (item) =>
        String(
          item.paymentStatus,
        ).toUpperCase() ===
        "PAID",
    ).length;

  const failedCount =
    items.filter(
      (item) =>
        String(
          item.paymentStatus,
        ).toUpperCase() ===
        "FAILED",
    ).length;

  const loadedRevenue = items
    .filter(item => String(item.paymentStatus).toUpperCase() === 'PAID')
    .reduce((sum, item) => {
      const currency = item.currency === 'USD' ? 'USD' : 'PKR';
      sum[currency] += Number(item.amountPaid || 0);
      return sum;
    }, { PKR: 0, USD: 0 });

  const catalogResponse = await backendFetch("/admin/subscription-catalog", {
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => null);
  const catalog = catalogResponse?.ok ? await catalogResponse.json() : null;
  const planNames = new Map<string, string>(
    (catalog?.plans ?? []).map((plan: { key: string; name: string }) => [plan.key.toUpperCase(), plan.name]),
  );
  const planFilters = ["ALL", ...(planNames.size ? planNames.keys() : ["BASIC", "GROWTH", "PREMIUM"])];


  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
        <div className="flex min-h-screen flex-col lg:flex-row">
           <div className="lg:flex lg:w-72 lg:shrink-0 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white">
          <AdminSidebar />
        </div>


        {/* ================= CONTENT ================= */}

        <section className="min-w-0 flex-1">
          <header className="border-b border-slate-200 bg-white px-5 py-5 sm:px-8 lg:px-10">
            <div className="mx-auto flex max-w-[1800px] flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-slate-500">
                  Finance
                </p>

                <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
                  Subscription Payments
                </h2>
              </div>

              <div className="lg:hidden">
                <LogoutButton />
              </div>
            </div>
          </header>

          <div className="mx-auto max-w-[1800px] space-y-6 px-5 py-7 sm:px-8 lg:px-10">

            {/* ================= INTRO ================= */}

            <div>
              <h3 className="text-xl font-bold text-slate-900">
                Vendor Subscription Finance
              </h3>

              <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-500">
                Review vendor subscription payment
                references and confirm actual
                Eventify Hub subscription revenue.
                Booking payments are tracked
                separately.
              </p>
            </div>

            {/* ================= KPIs ================= */}

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-sm font-medium text-slate-500">
                  Requests on this page
                </p>

                <p className="mt-2 text-3xl font-bold text-slate-900">
                  {items.length}
                </p>

                <p className="mt-2 text-xs text-slate-400">
                  Matching records:{" "}
                  {Number(
                    result.total ||
                      0,
                  )}
                </p>
              </div>

              <div className="rounded-2xl border border-amber-200 bg-white p-5 shadow-sm">
                <p className="text-sm font-medium text-slate-500">
                  Pending on this page
                </p>

                <p className="mt-2 text-3xl font-bold text-amber-700">
                  {pendingCount}
                </p>

                <p className="mt-2 text-xs text-slate-400">
                  Admin action required
                </p>
              </div>

              <div className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm">
                <p className="text-sm font-medium text-slate-500">
                  Paid on this page
                </p>

                <p className="mt-2 text-3xl font-bold text-emerald-700">
                  {paidCount}
                </p>

                <p className="mt-2 text-xs text-slate-400">
                  {money(loadedRevenue.PKR, 'PKR')} · {money(loadedRevenue.USD, 'USD')}{" "}
                  loaded revenue (separate currencies)
                </p>
              </div>

              <div className="rounded-2xl border border-red-200 bg-white p-5 shadow-sm">
                <p className="text-sm font-medium text-slate-500">
                  Failed on this page
                </p>

                <p className="mt-2 text-3xl font-bold text-red-700">
                  {failedCount}
                </p>

                <p className="mt-2 text-xs text-slate-400">
                  Payment could not be verified
                </p>
              </div>
            </div>

            {/* ================= FILTERS ================= */}

            <form key={`${status}:${plan}:${search}:${pageSize}`} action="/subscriptions"
              className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-end">
              {status !== "ALL" && <input type="hidden" name="status" value={status} />}
              {plan !== "ALL" && <input type="hidden" name="plan" value={plan} />}
              <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-medium">
                Vendor email or phone
                <input type="search" name="search" defaultValue={search} maxLength={254}
                  placeholder="Search by email or phone" className="rounded-lg border border-slate-300 px-3 py-2" />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Rows per page
                <select name="pageSize" defaultValue={pageSize} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                  <option value={10}>10</option><option value={20}>20</option>
                </select>
              </label>
              <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Apply</button>
              {search && <Link href={filterHref(status, plan, 1, "")} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">Clear search</Link>}
            </form>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="space-y-5">
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Payment Status
                  </p>

                  <div className="flex flex-wrap gap-2">
                    {statusFilters.map(
                      (
                        filter,
                      ) => (
                        <Link
                          key={
                            filter
                          }
                          href={filterHref(
                            filter,
                            plan,
                          )}
                          className={`rounded-full border px-4 py-2 text-xs font-semibold transition ${
                            status ===
                            filter
                              ? "border-slate-900 bg-slate-900 text-white"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          {
                            filter
                          }
                        </Link>
                      ),
                    )}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Subscription Plan
                    <Link href="/subscriptions/plans?from=subscription-payments" className="ml-3 text-violet-700 underline">
                      Manage plans
                    </Link>
                  </p>

                  <div className="flex flex-wrap gap-2">
                    {planFilters.map(
                      (
                        filter,
                      ) => (
                        <Link
                          key={
                            filter
                          }
                          href={filterHref(
                            status,
                            filter,
                          )}
                          className={`rounded-full border px-4 py-2 text-xs font-semibold transition ${
                            plan ===
                            filter
                              ? "border-slate-900 bg-slate-900 text-white"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          {planNames.get(filter) || filter}
                        </Link>
                      ),
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* ================= TABLE ================= */}

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-200 px-5 py-4">
                <h3 className="font-bold text-slate-900">
                  Subscription Payment Records
                </h3>

                <p className="mt-1 text-xs text-slate-500">
                  Showing{" "}
                  {
                    items.length
                  }{" "}
                  record(s)
                </p>
              </div>

              {items.length === 0 ? (
                <div className="px-6 py-16 text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-xl">
                    ₨
                  </div>

                  <h4 className="mt-4 font-semibold text-slate-900">
                    No subscription payments found
                  </h4>

                  <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">
                    Vendor subscription payment
                    requests matching the selected
                    filters will appear here.
                  </p>
                </div>
              ) : (
                <table role="table" aria-label="Subscription payment records" className="block w-full text-left text-sm xl:table xl:table-fixed">
                  <thead role="rowgroup" className="hidden bg-slate-50 xl:table-header-group">
                    <tr role="row" className="border-b border-slate-200 text-xs font-semibold text-slate-600">
                      {["Vendor", "Plan & activation", "Payment", "Status", "Subscription dates", "Actions"].map(label => (
                        <th key={label} role="columnheader" scope="col" className="px-3 py-3">{label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody role="rowgroup" className="block divide-y divide-slate-200 xl:table-row-group">
                    {items.map(item => {
                      const upgrade = item.planChangeType?.toUpperCase() === "UPGRADE";
                      return (
                        <tr key={item.subscriptionId} role="row" className="grid min-w-0 grid-cols-1 gap-2 p-2 sm:grid-cols-2 xl:table-row xl:align-top">
                          <SubscriptionCell label="Vendor">
                            <p className="font-semibold">{item.vendor?.brandName || item.vendor?.name || "Unknown Vendor"}</p>
                            {item.vendor?.brandName && item.vendor.name && <p className="text-xs text-slate-600">{item.vendor.name}</p>}
                            <p className="mt-1 text-xs text-slate-600">{item.vendor?.email || "No email"}</p>
                            <p className="text-xs text-slate-600">Phone · {item.vendor?.phone?.trim() || "—"}</p>
                            {item.vendor?.categoryName && <p className="text-xs text-slate-500">{item.vendor.categoryName}</p>}
                          </SubscriptionCell>
                          <SubscriptionCell label="Plan & activation">
                            <span className={`inline-flex rounded-full border px-2 py-1 text-xs font-semibold ${planClass(item.plan)}`}>
                              {planNames.get(item.plan.toUpperCase()) || prettyText(item.plan)}
                            </span>
                            <p className="mt-1 text-xs text-slate-600">
                              {upgrade ? item.activationType ? `Upgrade · ${prettyText(item.activationType)}` : "Upgrade · Choice not recorded"
                                : prettyText(item.planChangeType)}
                            </p>
                            {upgrade && item.scheduledActivationDate && <p className="text-xs text-blue-700">Starts {formatDate(item.scheduledActivationDate)}</p>}
                          </SubscriptionCell>
                          <SubscriptionCell label="Payment">
                            <p className="font-semibold tabular-nums">{money(item.amountDue, item.currency)}</p>
                            {item.paymentStatus.toUpperCase() === "PAID" && <p className="text-xs text-emerald-700">Paid · {money(item.amountPaid, item.currency)}</p>}
                            <p className="mt-1 text-xs text-slate-600">{prettyText(item.paymentProvider)}</p>
                            <code className="break-all text-xs text-slate-600">{item.paymentReference || "—"}</code>
                          </SubscriptionCell>
                          <SubscriptionCell label="Status">
                            <span className={`inline-flex rounded-full border px-2 py-1 text-xs font-semibold ${paymentStatusClass(item.paymentStatus)}`}>
                              {prettyText(item.paymentStatus)}
                            </span>
                            <p className="mt-1 text-xs text-slate-600">Subscription · {prettyText(item.subscriptionStatus)}</p>
                            {item.isCurrent && <p className="text-xs font-medium text-emerald-700">Current</p>}
                            {item.rejectionReason && <p className="mt-1 text-xs text-red-700">{item.rejectionReason}</p>}
                          </SubscriptionCell>
                          <SubscriptionCell label="Subscription dates">
                            <dl className="space-y-1 text-xs text-slate-600">
                              <div><dt className="inline font-medium">Submitted </dt><dd className="inline">{formatDateTime(item.paymentSubmittedAt || item.createdAt)}</dd></div>
                              <div><dt className="inline font-medium">Start </dt><dd className="inline">{formatDate(item.startDate)}</dd></div>
                              <div><dt className="inline font-medium">End </dt><dd className="inline">{formatDate(item.endDate)}</dd></div>
                              <div><dt className="inline font-medium">Verification </dt><dd className="inline">{item.verifiedAt ? formatDateTime(item.verifiedAt) : "Not reviewed"}</dd></div>
                              {item.verifiedAt && item.verifiedBy && <div><dt className="inline font-medium">By </dt><dd className="inline">{item.verifiedBy.name || item.verifiedBy.email || "Admin"}</dd></div>}
                            </dl>
                          </SubscriptionCell>
                          <SubscriptionCell label="Actions">
                            <SubscriptionPaymentActions subscriptionId={item.subscriptionId} paymentStatus={item.paymentStatus} />
                          </SubscriptionCell>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
              {items.length > 0 && <nav aria-label="Subscription payment pagination" className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-sm">
                <span className="text-slate-600">Showing {offset + 1}–{offset + items.length} of {result.total} · Page {page} of {totalPages}</span>
                <div className="flex gap-2">
                  {page > 1 && <Link className="rounded-lg border border-slate-300 px-3 py-2" href={filterHref(status, plan, page - 1)}>Previous</Link>}
                  {page < totalPages && <Link className="rounded-lg border border-slate-300 px-3 py-2" href={filterHref(status, plan, page + 1)}>Next</Link>}
                </div>
              </nav>}
            </div>

            <div className="rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-xs leading-5 text-blue-800">
              Subscription revenue is recorded only
              after Admin verifies a vendor payment
              as PAID. Booking payments remain a
              separate Client-to-Vendor financial
              workflow.
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

function SubscriptionCell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <td role="cell" className="block min-w-0 px-3 py-2 [overflow-wrap:anywhere] xl:table-cell xl:py-4">
      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500 xl:hidden">{label}</p>
      {children}
    </td>
  );
}
