//fyp-admin/app/vendors/page.tsx
import ClientAvatar from "@/components/ClientAvatar";
import Link from "next/link";
import { redirect } from "next/navigation";
import LogoutButton from "@/components/LogoutButton";
import AdminSidebar from "@/components/AdminSidebar";
import { getAdminToken } from "@/lib/auth";
import { backendFetch } from "@/lib/backend";

const PAGE_SIZE = 20;
const FETCH_LIMIT = PAGE_SIZE + 1;

type VendorRow = {
  vendorId: string;
  name: string;
  brandName: string;
  email: string;
  accountEmail: string;
  phoneNumber: string;
  city: string;
  country?: string | null;
  brandLogo: string | null;
  coverImage: string | null;
  categoryId: string | null;
  packageCount: number;
  imageCount: number;
  isOnline: boolean;
  profileImage?: string | null;
  accountAccessStatus?: 'ACTIVE' | 'BLOCKED';
  lastSeen: string | null;
  availabilityConfigured: boolean;
  profileComplete: boolean;
  approvalStatus:
    | "INCOMPLETE"
    | "PENDING_REVIEW"
    | "APPROVED"
    | "REJECTED";
  approvalSubmittedAt: string | null;
  approvalReviewedAt: string | null;
  approvalRejectionReason: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

type Category = {
  _id: string;
  name: string;
  isActive?: boolean;
};

type PageProps = {
  searchParams: Promise<{
    search?: string;
    city?: string;
    categoryId?: string;
    approvalStatus?: string;
    page?: string;
  }>;
};

function formatDate(value?: string | null) {
  if (!value) {
    return "N/A";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "N/A";
  }

  return new Intl.DateTimeFormat("en-PK", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function vendorUrl({
  search,
  city,
  categoryId,
  approvalStatus,
  page,
}: {
  search?: string;
  city?: string;
  categoryId?: string;
  approvalStatus?: string;
  page?: number;
}) {
  const params = new URLSearchParams();

  if (search?.trim()) {
    params.set(
      "search",
      search.trim(),
    );
  }

  if (city?.trim()) {
    params.set(
      "city",
      city.trim(),
    );
  }

  if (categoryId?.trim()) {
    params.set(
      "categoryId",
      categoryId.trim(),
    );
  }

  if (approvalStatus?.trim()) {
    params.set(
      "approvalStatus",
      approvalStatus.trim(),
    );
  }

  if (page && page > 1) {
    params.set(
      "page",
      String(page),
    );
  }

  const query =
    params.toString();

  return `/vendors${
    query ? `?${query}` : ""
  }`;
}

function getInitials(
  brandName?: string,
  name?: string,
) {
  const source =
    brandName?.trim() ||
    name?.trim() ||
    "V";

  return source
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase();
}

export default async function VendorsPage({
  searchParams,
}: PageProps) {
  const token = await getAdminToken();

  if (!token) {
    redirect("/login");
  }

  const params = await searchParams;

  const search =
    typeof params.search === "string"
      ? params.search.trim()
      : "";

  const city =
    typeof params.city === "string"
      ? params.city.trim()
      : "";

  const categoryId =
    typeof params.categoryId === "string"
      ? params.categoryId.trim()
      : "";

  const approvalStatus =
    typeof params.approvalStatus === "string"
      ? params.approvalStatus.trim()
      : "";

  const parsedPage = Number(params.page);

  const currentPage =
    Number.isInteger(parsedPage) &&
    parsedPage > 0
      ? parsedPage
      : 1;

  const skip =
    (currentPage - 1) *
    PAGE_SIZE;

  const vendorQuery =
    new URLSearchParams();

  vendorQuery.set(
    "limit",
    String(FETCH_LIMIT),
  );

  vendorQuery.set(
    "skip",
    String(skip),
  );

  if (search) {
    vendorQuery.set(
      "search",
      search,
    );
  }

  if (city) {
    vendorQuery.set(
      "city",
      city,
    );
  }

  if (categoryId) {
    vendorQuery.set(
      "categoryId",
      categoryId,
    );
  }

  if (approvalStatus) {
    vendorQuery.set(
      "approvalStatus",
      approvalStatus,
    );
  }

  const [
    vendorResponse,
    categoryResponse,
  ] = await Promise.all([
    backendFetch(
      `/admin/vendors?${vendorQuery.toString()}`,
      {
        method: "GET",
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    ),

    backendFetch(
      "/category",
      {
        method: "GET",
        cache: "no-store",
      },
    ),
  ]);

  if (
    vendorResponse.status === 401 ||
    vendorResponse.status === 403
  ) {
    redirect("/login");
  }

  if (!vendorResponse.ok) {
    throw new Error(
      "Unable to load vendors.",
    );
  }

  const rawVendors =
    (await vendorResponse.json()) as VendorRow[];

  const categories: Category[] =
    categoryResponse.ok
      ? ((await categoryResponse.json()) as Category[])
      : [];

  if (
    rawVendors.length === 0 &&
    currentPage > 1
  ) {
    redirect(
      vendorUrl({
        search,
        city,
        categoryId,
        approvalStatus,
        page: 1,
      }),
    );
  }

  const hasNext =
    rawVendors.length >
    PAGE_SIZE;

  const vendors =
    rawVendors.slice(
      0,
      PAGE_SIZE,
    );

  const startNumber =
    vendors.length === 0
      ? 0
      : skip + 1;

  const endNumber =
    skip + vendors.length;

  const completeProfiles =
    vendors.filter(
      (vendor) =>
        vendor.profileComplete,
    ).length;

  const incompleteProfiles =
    vendors.length -
    completeProfiles;

  const onlineVendors =
    vendors.filter(
      (vendor) =>
        vendor.isOnline,
    ).length;

  const categoryMap =
    new Map(
      categories.map(
        (category) => [
          category._id,
          category.name,
        ],
      ),
    );

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
        <div className="flex min-h-screen flex-col lg:flex-row">
           <div className="lg:flex lg:w-72 lg:shrink-0 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white">
          <AdminSidebar />
        </div>

        <section className="min-w-0 flex-1">
          <header className="border-b border-slate-200 bg-white px-5 py-5 sm:px-8">
            <div className="mx-auto flex max-w-[1800px] items-center justify-between">
              <div>
                <p className="text-sm font-medium text-slate-500">
                  Management
                </p>

                <h2 className="mt-1 text-2xl font-bold tracking-tight">
                  Vendors
                </h2>
              </div>

              <div className="lg:hidden">
                <LogoutButton />
              </div>
            </div>
          </header>

          <div className="mx-auto max-w-[1800px] space-y-6 p-5 sm:p-8">
            <div>
              <h3 className="text-3xl font-bold tracking-tight">
                Vendor Management
              </h3>

              <p className="mt-2 text-sm text-slate-500">
                Inspect vendor accounts,
                profile completion,
                business information and
                packages.
              </p>
            </div>

            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <SummaryCard
                label="Showing"
                value={
                  vendors.length === 0
                    ? "0"
                    : `${startNumber}-${endNumber}`
                }
              />

              <SummaryCard
                label="Complete Profiles"
                value={String(
                  completeProfiles,
                )}
              />

              <SummaryCard
                label="Incomplete Profiles"
                value={String(
                  incompleteProfiles,
                )}
              />

              <SummaryCard
                label="Online Now"
                value={String(
                  onlineVendors,
                )}
              />
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <form
                method="GET"
                action="/vendors"
                className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_auto]"
              >
                <div>
                  <label
                    htmlFor="search"
                    className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500"
                  >
                    Search
                  </label>

                  <input
                    id="search"
                    name="search"
                    defaultValue={
                      search
                    }
                    placeholder="Name, brand, email or phone"
                    className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-slate-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="city"
                    className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500"
                  >
                    City
                  </label>

                  <input
                    id="city"
                    name="city"
                    defaultValue={city}
                    placeholder="Islamabad"
                    className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-slate-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="categoryId"
                    className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500"
                  >
                    Category
                  </label>

                  <select
                    id="categoryId"
                    name="categoryId"
                    defaultValue={
                      categoryId
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-slate-500"
                  >
                    <option value="">
                      All Categories
                    </option>

                    {categories.map(
                      (category) => (
                        <option
                          key={
                            category._id
                          }
                          value={
                            category._id
                          }
                        >
                          {
                            category.name
                          }
                        </option>
                      ),
                    )}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="approvalStatus"
                    className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500"
                  >
                    Approval Status
                  </label>

                  <select
                    id="approvalStatus"
                    name="approvalStatus"
                    defaultValue={approvalStatus}
                    className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-slate-500"
                  >
                    <option value="">
                      All Statuses
                    </option>

                    <option value="PENDING_REVIEW">
                      Pending Review
                    </option>

                    <option value="APPROVED">
                      Approved
                    </option>

                    <option value="REJECTED">
                      Rejected
                    </option>

                    <option value="INCOMPLETE">
                      Incomplete
                    </option>
                  </select>
                </div>
                <div className="flex items-end gap-2">
                  <button
                    type="submit"
                    className="rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-700"
                  >
                    Apply
                  </button>

                  <Link
                    href="/vendors"
                    className="rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    Reset
                  </Link>
                </div>
              </form>
            </section>

            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-200 px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-bold">
                      Vendor Accounts
                    </h3>

                    <p className="mt-1 text-xs text-slate-500">
                      Page {currentPage}
                    </p>
                  </div>

                  <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                    {vendors.length} shown
                  </span>
                </div>
              </div>

              {vendors.length === 0 ? (
                <div className="px-6 py-16 text-center">
                  <p className="text-lg font-semibold">
                    No vendors found
                  </p>

                  <p className="mt-2 text-sm text-slate-500">
                    Try changing the
                    current search or
                    filters.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  <div aria-hidden="true" className="hidden gap-3 bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-600 2xl:grid 2xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,.9fr)_minmax(0,.95fr)_minmax(0,.95fr)_minmax(0,1.05fr)_minmax(0,.9fr)_minmax(0,.7fr)_minmax(0,.9fr)_5rem_6.5rem]">
                    {['Vendor name', 'Brand name', 'Phone number', 'City', 'Country', 'Category', 'Profile & approval', 'Availability', 'Packages', 'Joined', 'Account status', 'Action'].map(label => <span key={label}>{label}</span>)}
                  </div>
                  {vendors.map(vendor => {
                    const blocked = vendor.accountAccessStatus === 'BLOCKED';
                    const approvalLabels = { APPROVED: 'Approved', REJECTED: 'Rejected', PENDING_REVIEW: 'Pending review', INCOMPLETE: 'Incomplete' };
                    return (
                      <article key={vendor.vendorId} aria-label={vendor.brandName}
                        className="grid min-w-0 grid-cols-1 items-start gap-x-3 gap-y-3 px-4 py-4 text-sm hover:bg-slate-50/70 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,.9fr)_minmax(0,.95fr)_minmax(0,.95fr)_minmax(0,1.05fr)_minmax(0,.9fr)_minmax(0,.7fr)_minmax(0,.9fr)_5rem_6.5rem] 2xl:items-center">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <ClientAvatar key={vendor.profileImage || vendor.brandLogo || vendor.vendorId}
                            url={vendor.profileImage || vendor.brandLogo} initials={getInitials(vendor.brandName, vendor.name)} />
                          <div className="min-w-0 break-words">
                            <p className="font-semibold text-slate-900">{vendor.name}</p>
                            <p className="text-xs text-slate-600 [overflow-wrap:anywhere]">{vendor.email}</p>
                          </div>
                        </div>
                        {[
                          ['Brand name', vendor.brandName],
                          ['Phone number', vendor.phoneNumber],
                          ['City', vendor.city],
                          ['Country', vendor.country ?? '—'],
                          ['Category', vendor.categoryId ? categoryMap.get(vendor.categoryId) ?? '—' : '—'],
                        ].map(([label, value]) => (
                          <div key={label} className="min-w-0 [overflow-wrap:anywhere]">
                            <p className="text-xs text-slate-500 2xl:hidden">{label}</p>
                            <p>{value}</p>
                          </div>
                        ))}
                        <div className="min-w-0 space-y-1">
                          <p className="text-xs text-slate-500 2xl:hidden">Profile & approval</p>
                          <p className="text-xs font-semibold">{vendor.profileComplete ? 'Complete profile' : 'Incomplete profile'}</p>
                          <p className={`text-xs font-medium ${vendor.approvalStatus === 'APPROVED' ? 'text-emerald-700' : vendor.approvalStatus === 'REJECTED' ? 'text-rose-700' : 'text-slate-600'}`}>
                            {approvalLabels[vendor.approvalStatus] ?? '—'}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs text-slate-500 2xl:hidden">Availability</p>
                          <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${vendor.isOnline ? 'text-emerald-700' : 'text-slate-600'}`}>
                            <span aria-hidden="true" className={`size-1.5 rounded-full ${vendor.isOnline ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                            {vendor.isOnline ? 'Online' : 'Offline'}
                          </span>
                          <p className="text-xs text-slate-600">{vendor.availabilityConfigured ? 'Configured' : 'Not configured'}</p>
                        </div>
                        <div className="min-w-0 text-xs text-slate-600">
                          <p className="font-semibold text-slate-900">{vendor.packageCount} packages</p>
                          <p>{vendor.imageCount} images</p>
                        </div>
                        <div className="min-w-0 text-xs text-slate-600">
                          <p className="text-slate-500 2xl:hidden">Joined</p>
                          <p>{formatDate(vendor.createdAt)}</p>
                        </div>
                        <div>
                          <p className="mb-1 text-xs text-slate-500 2xl:hidden">Account status</p>
                          <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${blocked ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'}`}>
                            {blocked ? 'Blocked' : 'Active'}
                          </span>
                        </div>
                        <div>
                          <Link href={`/vendors/${encodeURIComponent(vendor.vendorId)}`} aria-label={`View details for ${vendor.brandName}`}
                            className="inline-flex whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                            View details
                          </Link>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-4">
                {currentPage > 1 ? (
                  <Link
                    href={vendorUrl({
                      search,
                      city,
                      categoryId,
                      approvalStatus,
                      page:
                        currentPage -
                        1,
                    })}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-50"
                  >
                    Previous
                  </Link>
                ) : (
                  <span className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-300">
                    Previous
                  </span>
                )}

                <span className="text-sm font-medium text-slate-600">
                  Page {currentPage}
                </span>

                {hasNext ? (
                  <Link
                    href={vendorUrl({
                      search,
                      city,
                      categoryId,
                      approvalStatus,
                      page:
                        currentPage +
                        1,
                    })}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-50"
                  >
                    Next
                  </Link>
                ) : (
                  <span className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-300">
                    Next
                  </span>
                )}
              </div>
            </section>
          </div>
        </section>
      </div>
    </main>
  );
}

function SummaryCard({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </p>

      <p className="mt-3 text-2xl font-bold">
        {value}
      </p>
    </div>
  );
}