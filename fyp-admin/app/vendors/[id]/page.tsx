import { currencySymbol, currencyOf } from '@/lib/currency';
// fyp-admin/app/vendors/[id]/page.tsx

import ClientAccessControl from "@/components/ClientAccessControl";
import ClientAvatar from "@/components/ClientAvatar";
import Link from "next/link";
import {
  notFound,
  redirect,
} from "next/navigation";

import LogoutButton from "@/components/LogoutButton";
import VendorApprovalActions from "@/components/VendorApprovalActions";
import { getAdminToken } from "@/lib/auth";
import { backendFetch } from "@/lib/backend";

type VendorApprovalStatus =
  | "INCOMPLETE"
  | "PENDING_REVIEW"
  | "APPROVED"
  | "REJECTED";

type VendorPackage = {
  _id?: string;
  packageName?: string;
  price?: number;
  services?: string;
  currency?: 'PKR' | 'USD';
  pricingMethod?: string;
  groupSize?: number;
  capacityUnit?: string;
  maxPeoplePerBooking?: number;
  maxUnitsPerBooking?: number;
  availableParallelUnits?: number;
  bookingType?: string;
  baseIncludedDurationMinutes?: number;
  allowCustomDuration?: boolean;
  customDurationRate?: number;
  customDurationUnit?: string;
  durations?: {value: number; unit: string; price: number}[];
};

type Category = {
  _id: string;
  name: string;
};

type VendorDetail = {
  vendorId: string;
  name: string;
  brandName: string;
  accountEmail: string;
  accountPhoneNumber: string;
accountProfileImage: string | null;
  bookingEmail: string;
  phoneNumber: string;
  city: string;
  country?: string | null;
  serviceCities?: string[];
  officialAddress: string;
  website: string | null;
  instagramLink: string | null;
  facebookLink: string | null;
  officialGoogleLink: string | null;
  brandLogo: string | null;
  coverImage: string | null;
  categoryId: string | null;
  packages: VendorPackage[];
  images: string[];
  packageCount: number;
  imageCount: number;
  businessDetails: Record<
    string,
    unknown
  > | null;
  availabilitySettings: Record<
    string,
    unknown
  > | null;
  availabilityConfigured: boolean;
  isOnline: boolean;
  accountAccessStatus?: 'ACTIVE' | 'BLOCKED';
  accountBlockReason?: string | null;
  accountBlockedAt?: string | null;
  lastSeen: string | null;
  profileComplete: boolean;
  approvalStatus?: VendorApprovalStatus;
  approvalSubmittedAt?: string | null;
  approvalReviewedAt?: string | null;
  approvalReviewedBy?: string | null;
  approvalRejectionReason?: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

type PageProps = {
  params: Promise<{
    id: string;
  }>;
  searchParams: Promise<{ from?: string | string[]; client?: string | string[]; event?: string | string[] }>;
};

function formatDateTime(
  value?: string | null,
) {
  if (!value) {
    return "N/A";
  }

  const date =
    new Date(value);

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
}

function money(
  value?: number,
  currency?: unknown,
) {
  return `${currencySymbol(currency)} ${Number(
    value || 0,
  ).toLocaleString(
    "en-PK",
  )}`;
}

function displayValue(
  value: unknown,
): string {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return "N/A";
  }

  if (
    typeof value ===
    "boolean"
  ) {
    return value
      ? "Yes"
      : "No";
  }

  if (
    Array.isArray(value)
  ) {
    return value.length
      ? value.join(", ")
      : "N/A";
  }

  if (
    typeof value ===
    "object"
  ) {
    return JSON.stringify(
      value,
    );
  }

  return String(value);
}

/** Accept both an object and a JSON-encoded string from older API records. */
function readCustomFields(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      return readCustomFields(JSON.parse(value) as unknown);
    } catch {
      return {};
    }
  }

  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  return {};
}

function humanizeKey(
  key: string,
) {
  return key
    .replace(
      /([a-z])([A-Z])/g,
      "$1 $2",
    )
    .replace(
      /_/g,
      " ",
    )
    .replace(
      /\b\w/g,
      (character) =>
        character.toUpperCase(),
    );
}

function approvalClass(
  status: VendorApprovalStatus,
) {
  switch (status) {
    case "APPROVED":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";

    case "REJECTED":
      return "border-rose-200 bg-rose-50 text-rose-700";

    case "PENDING_REVIEW":
      return "border-amber-200 bg-amber-50 text-amber-700";

    default:
      return "border-slate-200 bg-slate-50 text-slate-600";
  }
}

function approvalLabel(
  status: VendorApprovalStatus,
) {
  switch (status) {
    case "APPROVED":
      return "Approved";

    case "REJECTED":
      return "Rejected";

    case "PENDING_REVIEW":
      return "Pending Review";

    default:
      return "Incomplete";
  }
}

export default async function VendorDetailPage({
  params,
  searchParams,
}: PageProps) {
  const { from, client, event } = await searchParams;
  const clientHistoryHref = from === 'client-history' && typeof client === 'string' && /^[a-f\d]{24}$/i.test(client)
    && typeof event === 'string' && /^[a-f\d]{24}$/i.test(event)
    ? `/clients/${client}?event=${event}#event-${event}` : null;

  const token =
    await getAdminToken();

  if (!token) {
    redirect("/login");
  }

  const { id } =
    await params;

  const [
    vendorResponse,
    categoryResponse,
  ] = await Promise.all([
    backendFetch(
      `/admin/vendors/${encodeURIComponent(
        id,
      )}`,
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
    vendorResponse.status ===
      401 ||
    vendorResponse.status ===
      403
  ) {
    redirect("/login");
  }

  if (
    vendorResponse.status ===
    404
  ) {
    notFound();
  }

  if (
    !vendorResponse.ok
  ) {
    throw new Error(
      "Unable to load vendor details.",
    );
  }

  const vendor =
    (await vendorResponse.json()) as
      | VendorDetail
      | null;

  if (!vendor) {
    notFound();
  }

  const categories: Category[] =
    categoryResponse.ok
      ? ((await categoryResponse.json()) as Category[])
      : [];

  const category =
    categories.find(
      (item) =>
        item._id ===
        vendor.categoryId,
    );

  const approvalStatus: VendorApprovalStatus =
    vendor.approvalStatus ??
    "INCOMPLETE";

  const businessDetails = vendor.businessDetails;
  const rawCustomFields = businessDetails?.customFields;
  const customFields = readCustomFields(rawCustomFields);

  const businessEntries: [string, unknown][] = businessDetails
    ? [
        ...Object.entries(businessDetails).filter(
          ([key]) => key !== "_id" && key !== "customFields",
        ),
        ...Object.entries(customFields),
        // Do not silently hide an unparseable legacy value.
        ...(typeof rawCustomFields === "string" &&
        Object.keys(customFields).length === 0 &&
        rawCustomFields.trim()
          ? [["customFields", rawCustomFields] as [string, unknown]]
          : []),
      ]
    : [];

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <div className="flex min-h-screen">
        <aside className="hidden w-72 shrink-0 border-r border-slate-200 bg-white lg:flex lg:flex-col">
          <div className="border-b border-slate-200 px-6 py-6">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-400">
              Eventify Hub
            </p>

            <h1 className="mt-2 text-xl font-bold">
              Admin Console
            </h1>
          </div>

          <nav className="flex-1 space-y-2 px-4 py-6">
            <Link
              href="/dashboard"
              className="block rounded-xl px-4 py-3 text-sm font-medium text-slate-600 hover:bg-slate-100"
            >
              Dashboard
            </Link>

            <Link
              href="/bookings"
              className="block rounded-xl px-4 py-3 text-sm font-medium text-slate-600 hover:bg-slate-100"
            >
              Bookings
            </Link>

            <Link
              href="/vendors"
              className="block rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white"
            >
              Vendors
            </Link>

            <div className="rounded-xl px-4 py-3 text-sm text-slate-400">
              Clients
            </div>

            <div className="rounded-xl px-4 py-3 text-sm text-slate-400">
              Categories
            </div>
          </nav>

          <div className="border-t border-slate-200 p-4">
            <LogoutButton />
          </div>
        </aside>

        <section className="min-w-0 flex-1">
          <header className="border-b border-slate-200 bg-white px-5 py-5 sm:px-8">
            <div className="mx-auto flex max-w-[1400px] items-center justify-between">
              <div>
                <Link
                  href={clientHistoryHref ?? "/vendors"}
                  className="text-sm font-semibold text-slate-500 transition hover:text-slate-900"
                >
                  {clientHistoryHref ? '← Back to Client Details' : '← Back to Vendors'}
                </Link>

                <h2 className="mt-2 text-2xl font-bold">
                  Vendor Details
                </h2>
              </div>

              <div className="lg:hidden">
                <LogoutButton />
              </div>
            </div>
          </header>

          <div className="mx-auto max-w-[1400px] space-y-6 p-5 sm:p-8">
            <ClientAccessControl key={vendor.accountAccessStatus ?? 'ACTIVE'} account="vendor"
              clientId={vendor.vendorId} blocked={vendor.accountAccessStatus === 'BLOCKED'}
              reason={vendor.accountBlockReason} blockedAt={vendor.accountBlockedAt ? formatDateTime(vendor.accountBlockedAt) : null} />
            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-col justify-between gap-5 md:flex-row md:items-start">
                <div>
                  <div className="flex flex-wrap items-center gap-3">
                    <ClientAvatar key={vendor.accountProfileImage || vendor.brandLogo || vendor.vendorId}
                      url={vendor.accountProfileImage || vendor.brandLogo}
                      initials={vendor.brandName.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()} />
                    <h1 className="text-3xl font-bold tracking-tight">
                      {
                        vendor.brandName
                      }
                    </h1>

                    <span
                      className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                        vendor.profileComplete
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-amber-200 bg-amber-50 text-amber-700"
                      }`}
                    >
                      {vendor.profileComplete
                        ? "Profile Complete"
                        : "Profile Incomplete"}
                    </span>

                    <span
                      className={`rounded-full border px-3 py-1 text-xs font-semibold ${approvalClass(
                        approvalStatus,
                      )}`}
                    >
                      {approvalLabel(
                        approvalStatus,
                      )}
                    </span>

                    <span
                      className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                        vendor.isOnline
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-slate-200 bg-slate-50 text-slate-600"
                      }`}
                    >
                      {vendor.isOnline
                        ? "Online"
                        : "Offline"}
                    </span>
                  </div>

                  <p className="mt-2 text-base text-slate-500">
                    {
                      vendor.name
                    }
                  </p>

                  <p className="mt-3 text-sm text-slate-500">
                    Vendor ID:{" "}
                    <span className="font-mono text-slate-700">
                      {
                        vendor.vendorId
                      }
                    </span>
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <MiniStat
                    label="Packages"
                    value={String(
                      vendor.packageCount,
                    )}
                  />

                  <MiniStat
                    label="Images"
                    value={String(
                      vendor.imageCount,
                    )}
                  />
                </div>
              </div>
            </section>

            <div className="grid gap-6 xl:grid-cols-[1.2fr_1fr]">
              <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                      Vendor Approval
                    </p>

                    <h2 className="mt-2 text-lg font-bold">
                      Admin Review
                    </h2>

                    <p className="mt-2 text-sm text-slate-500">
                      Review the vendor profile before approving or rejecting it.
                    </p>
                  </div>

                  <span
                    className={`rounded-full border px-3 py-1 text-xs font-semibold ${approvalClass(
                      approvalStatus,
                    )}`}
                  >
                    {approvalLabel(
                      approvalStatus,
                    )}
                  </span>
                </div>

                <div className="mt-5 space-y-3">
                  <InfoRow
                    label="Submitted At"
                    value={formatDateTime(
                      vendor.approvalSubmittedAt,
                    )}
                  />

                  <InfoRow
                    label="Reviewed At"
                    value={formatDateTime(
                      vendor.approvalReviewedAt,
                    )}
                  />

                  <InfoRow
                    label="Reviewed By"
                    value={
                      vendor.approvalReviewedBy ||
                      "N/A"
                    }
                  />

                  {vendor.approvalRejectionReason ? (
                    <InfoRow
                      label="Rejection Reason"
                      value={
                        vendor.approvalRejectionReason
                      }
                    />
                  ) : null}
                </div>
              </section>

              <VendorApprovalActions
                vendorId={vendor.vendorId}
                currentStatus={approvalStatus}
                currentRejectionReason={
                  vendor.approvalRejectionReason ??
                  null
                }
              />
            </div>

            <div className="grid gap-6 xl:grid-cols-2">
              <InfoSection title="Account Information">
                <InfoRow
                  label="Account Name"
                  value={
                    vendor.name
                  }
                />
                {vendor.accountProfileImage && (
                <img
                  src={vendor.accountProfileImage}
                  alt="Vendor account profile"
                  className="mb-5 h-20 w-20 rounded-full border border-slate-200 object-cover"
                />
              )}
                <InfoRow
                  label="Account Email"
                  value={
                    vendor.accountEmail
                  }
                />
                 <InfoRow
                  label="Account Phone"
                  value={vendor.accountPhoneNumber}
                />
                <InfoRow
                  label="Registered"
                  value={formatDateTime(
                    vendor.createdAt,
                  )}
                />

                <InfoRow
                  label="Last Updated"
                  value={formatDateTime(
                    vendor.updatedAt,
                  )}
                />

                <InfoRow
                  label="Last Seen"
                  value={formatDateTime(
                    vendor.lastSeen,
                  )}
                />
              </InfoSection>

              <InfoSection title="Business Contact">
                <InfoRow
                  label="Brand"
                  value={
                    vendor.brandName
                  }
                />
                  {vendor.brandLogo && (
                    <img
                      src={vendor.brandLogo}
                      alt={`${vendor.brandName} logo`}
                      className="mb-5 h-20 w-20 rounded-full border border-slate-200 object-cover"
                    />
                  )}
                <InfoRow
                  label="Booking Email"
                  value={
                    vendor.bookingEmail
                  }
                />

                <InfoRow
                  label="Phone"
                  value={
                    vendor.phoneNumber
                  }
                />

                <InfoRow
                  label="City"
                  value={
                    vendor.city
                  }
                />

                <InfoRow label="Country" value={vendor.country || "—"} />

                <InfoRow
                  label="Service Coverage Cities"
                  value={Array.isArray(vendor.serviceCities) && vendor.serviceCities.length
                    ? vendor.serviceCities.join(" • ")
                    : "Not configured"}
                />

                <InfoRow
                  label="Address"
                  value={
                    vendor.officialAddress
                  }
                />
              </InfoSection>
            </div>

            <div className="grid gap-6 xl:grid-cols-2">
              <InfoSection title="Business Classification">
                <InfoRow
                  label="Category"
                  value={
                    category?.name ||
                    vendor.categoryId ||
                    "N/A"
                  }
                />

                <InfoRow
                  label="Profile"
                  value={
                    vendor.profileComplete
                      ? "Complete"
                      : "Incomplete"
                  }
                />

                <InfoRow
                  label="Availability"
                  value={
                    vendor.availabilityConfigured
                      ? "Configured"
                      : "Not configured"
                  }
                />
              </InfoSection>

              <InfoSection title="Business Links">
                <LinkRow
                  label="Website"
                  value={
                    vendor.website
                  }
                />

                <LinkRow
                  label="Instagram"
                  value={
                    vendor.instagramLink
                  }
                />

                <LinkRow
                  label="Facebook"
                  value={
                    vendor.facebookLink
                  }
                />

                <LinkRow
                  label="Google Maps"
                  value={
                    vendor.officialGoogleLink
                  }
                />
              </InfoSection>
            </div>

            <section aria-labelledby="vendor-packages" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
                <h2 id="vendor-packages" className="text-lg font-bold">Packages</h2>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">{vendor.packages.length}</span>
              </header>
              {vendor.packages.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[620px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                      <tr>{['Package', 'Price', 'Pricing method', 'Booking type', 'Details'].map(label =>
                        <th key={label} scope="col" className={`px-4 py-3 ${label === 'Price' ? 'text-right' : ''}`}>{label}</th>
                      )}</tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {vendor.packages.map((pkg, index) => (
                        <tr key={pkg._id || index} className="align-top hover:bg-slate-50/60">
                          <td className="px-4 py-3 font-semibold">{pkg.packageName || 'Unnamed package'}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">
                            {pkg.price == null ? '—' : money(pkg.price, currencyOf(pkg))}
                          </td>
                          <td className="px-4 py-3 capitalize">{pkg.pricingMethod?.toLowerCase().replaceAll('_', ' ') || 'Legacy fixed'}</td>
                          <td className="px-4 py-3 capitalize">{pkg.bookingType?.toLowerCase().replaceAll('_', ' ') || '—'}</td>
                          <td className="max-w-sm px-4 py-3">
                            <details>
                              <summary className="cursor-pointer font-medium text-indigo-700">Package information</summary>
                              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-slate-600">
                                {([
                                  ['Service unit', pkg.capacityUnit?.toLowerCase().replaceAll('_', ' ')],
                                  ['People per group', pkg.groupSize],
                                  ['Maximum people', pkg.maxPeoplePerBooking],
                                  ['Maximum units', pkg.maxUnitsPerBooking],
                                  ['Parallel resources', pkg.availableParallelUnits],
                                  ['Included duration', pkg.baseIncludedDurationMinutes == null ? null : `${pkg.baseIncludedDurationMinutes} minutes`],
                                  ['Custom duration', pkg.allowCustomDuration && pkg.customDurationRate != null
                                    ? `${money(pkg.customDurationRate, currencyOf(pkg))} / ${pkg.customDurationUnit?.toLowerCase() || 'unit'}` : null],
                                  ['Duration options', pkg.durations?.map(d => `${d.value} ${d.unit.toLowerCase()} · ${money(d.price, currencyOf(pkg))}`).join(' · ')],
                                ] as const).filter(([, value]) => value != null && value !== '').map(([label, value]) => (
                                  <div key={label} className="contents"><dt>{label}</dt><dd>{value}</dd></div>
                                ))}
                              </dl>
                              {pkg.services && <p className="mt-2 whitespace-pre-line break-words text-xs leading-relaxed text-slate-600">{pkg.services}</p>}
                            </details>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="p-8 text-center text-sm text-slate-500">No packages yet.</p>}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-200 px-6 py-5">
                <h2 className="text-lg font-bold">
                  Business Details
                </h2>
              </div>

              {businessEntries.length ===
              0 ? (
                <div className="px-6 py-12 text-center">
                  <p className="font-semibold">
                    Business details
                    not completed
                  </p>

                  <p className="mt-2 text-sm text-slate-500">
                    This vendor has
                    not completed
                    the business
                    profile yet.
                  </p>
                </div>
              ) : (
                <div className="grid gap-x-8 gap-y-5 p-6 md:grid-cols-2">
                  {businessEntries.map(
                    ([
                      key,
                      value,
                    ]) => (
                      <div
                        key={key}
                        className="border-b border-slate-100 pb-4"
                      >
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                          {key === "teamGenders"
                            ? "Team Genders"
                            : key === "yearsExperience"
                              ? "Years of Experience"
                              : humanizeKey(key)}
                        </p>

                        <p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-700">
                          {displayValue(
                            value,
                          )}
                        </p>
                      </div>
                    ),
                  )}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-bold">
                Availability
              </h2>

              <div className="mt-5 grid gap-4 sm:grid-cols-3">
                <MiniStat
                  label="Configured"
                  value={
                    vendor.availabilityConfigured
                      ? "Yes"
                      : "No"
                  }
                />

                <MiniStat
                  label="Current Status"
                  value={
                    vendor.isOnline
                      ? "Online"
                      : "Offline"
                  }
                />

                <MiniStat
                  label="Last Seen"
                  value={formatDateTime(
                    vendor.lastSeen,
                  )}
                />
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-bold">
                System Information
              </h2>

              <div className="mt-5 space-y-3">
                <InfoRow
                  label="Vendor ID"
                  value={
                    vendor.vendorId
                  }
                />

                <InfoRow
                  label="Category ID"
                  value={
                    vendor.categoryId ||
                    "N/A"
                  }
                />

                <InfoRow
                  label="Created"
                  value={formatDateTime(
                    vendor.createdAt,
                  )}
                />

                <InfoRow
                  label="Updated"
                  value={formatDateTime(
                    vendor.updatedAt,
                  )}
                />
              </div>
            </section>
          </div>
        </section>
      </div>
    </main>
  );
}

function InfoSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-bold">
        {title}
      </h2>

      <div className="mt-5 space-y-4">
        {children}
      </div>
    </section>
  );
}

function InfoRow({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="flex flex-col gap-1 border-b border-slate-100 pb-3 last:border-0 last:pb-0 sm:flex-row sm:justify-between sm:gap-6">
      <span className="text-sm text-slate-500">
        {label}
      </span>

      <span className="break-all text-sm font-semibold text-slate-800 sm:text-right">
        {value || "N/A"}
      </span>
    </div>
  );
}

function LinkRow({
  label,
  value,
}: {
  label: string;
  value: string | null;
}) {
  return (
    <div className="flex flex-col gap-1 border-b border-slate-100 pb-3 last:border-0 last:pb-0 sm:flex-row sm:justify-between sm:gap-6">
      <span className="text-sm text-slate-500">
        {label}
      </span>

      {value ? (
        <a
          href={value}
          target="_blank"
          rel="noreferrer"
          className="break-all text-sm font-semibold text-blue-600 hover:underline sm:text-right"
        >
          Open
        </a>
      ) : (
        <span className="text-sm font-semibold text-slate-400">
          N/A
        </span>
      )}
    </div>
  );
}

function MiniStat({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl bg-slate-50 px-4 py-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
        {label}
      </p>

      <p className="mt-2 font-bold text-slate-900">
        {value}
      </p>
    </div>
  );
}