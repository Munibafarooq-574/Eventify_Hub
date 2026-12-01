import { currencySymbol, currencyOf } from '@/lib/currency';
import { eventDurationLabel, formatEventTime, serviceTimingRows } from '@/lib/booking-time';
import Link from "next/link";
import { refundListParams, refundsUrl, type RefundListParams } from "@/lib/refund-list";
import RescheduleHistory, { type ScheduleChange } from "./RescheduleHistory";
import BookingPolicySnapshot, { type SavedBookingPolicy } from "@/components/BookingPolicySnapshot";
import { notFound, redirect } from "next/navigation";

import AdminSidebar from "@/components/AdminSidebar";
import { getAdminToken } from "@/lib/auth";
import { backendFetch } from "@/lib/backend";

type City = { timeZone?: string; name?: string; stateProvinceName?: string; countryName?: string };
const cityLabel = (city?: City | string | null) => {
  if (!city || typeof city === "string") return "";
  return [city.name, city.stateProvinceName, city.countryName].filter(Boolean).join(", ");
};

type Person = {
  _id?: string;
  name?: string;
  email?: string;
  phone?: string;
  phone_number?: string;
  buisnessCategory?: { name?: string } | string;
  serviceLocationCityIds?: (City | string)[];
  businessCityId?: City | string | null;
  businessAddress?: string;
  contactDetails?: {
    brandName?: string;
    bookingEmail?: string;
    contactNumber?: string;
    city?: string;
    contactNumberSecondary?: string;
    website?: string;
    facebookLink?: string;
    instagramLink?: string;
    officialAddress?: string;
    officialGoogleLink?: string;
  };
};

type VendorOrder = {
  bookingType?: string | null;
  policySnapshot?: SavedBookingPolicy;
  _id?: string;
  vendorId?: Person;
  serviceName?: string;
  price?: number;
  packageId?: string | null;

  status?: string;
  paymentStatus?: string;

  downPaymentAmount?: number;
  remainingAmount?: number;

  eventStartDateTime?: string;
  eventEndDateTime?: string;

  acceptedAt?: string | null;
  cancelledAt?: string | null;
  cancellationReason?: string | null;
  cancelledBy?: string | null;

  createdAt?: string;
  updatedAt?: string;
};

type Order = {
  eventCityId?: City | string | null;
  eventAddress?: string | null;
  _id?: string;
  organizerId?: Person;

  eventName?: string;
  eventType?: string;
  eventDate?: string;
  eventTime?: string;
  eventDuration?: number | string;
  eventDurationMinutes?: number | string;
  eventStartDateTime?: string;
  eventEndDateTime?: string;
  guests?: number;

  createdAt?: string;
  updatedAt?: string;
};

type Payment = {
  _id?: string;
  amount?: number;
  status?: string;
  type?: string;
  paymentType?: string;
  createdAt?: string;
};

type Payout = {
  _id?: string;
  grossAmount?: number;
  payoutAmount?: number;
  status?: string;
  createdAt?: string;
  paidAt?: string | null;
};

type Refund = {
  _id?: string;
  amountPaid?: number;
  refundAmount?: number;
  withheldAmount?: number;
  status?: string;
  createdAt?: string;
  paidAt?: string | null;
  refundedAt?: string | null;
  closedAt?: string | null;
};

type BookingDetailResponse = {
  vendorOrder: VendorOrder;
  order?: Order | null;
  payments?: Payment[];
  payout?: Payout | null;
  refund?: Refund | null;
  rescheduleHistory?: ScheduleChange[];
};

type PageProps = {
  params: Promise<{
    id: string;
  }>;
  searchParams: Promise<{ from?: string | string[]; client?: string | string[]; event?: string | string[]; } & RefundListParams>;
};

const money = (value?: number | null, currency?: unknown) =>
  `${currencySymbol(currency)} ${Number(value || 0).toLocaleString("en-PK")}`;

const text = (value?: string | null) => {
  const cleaned = value?.trim();
  return cleaned || "N/A";
};

const formatDate = (value?: string | null) => {
  if (!value) return "N/A";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "N/A";
  }

  return new Intl.DateTimeFormat("en-PK", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
};

const formatInTimeZone = (value?: string | null, timeZone?: string) => {
  if (!value) return "N/A";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "N/A";
  }

  try {
    return new Intl.DateTimeFormat("en-PK", {
      day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit", hour12: true, timeZone: timeZone || "UTC",
    }).format(date);
  } catch { return "N/A"; }
};

const statusClass = (status?: string | null) => {
  const value = status?.toLowerCase();

  if (
    value === "completed" ||
    value === "success" ||
    value === "paid"
  ) {
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  }

  if (
    value === "accepted" ||
    value === "processing"
  ) {
    return "border-blue-200 bg-blue-50 text-blue-700";
  }

  if (
    value === "pending" ||
    value === "payment_required"
  ) {
    return "border-amber-200 bg-amber-50 text-amber-700";
  }

  if (
    value === "cancelled" ||
    value === "cancelled_by_vendor" ||
    value === "rejected" ||
    value === "failed" ||
    value === "expired"
  ) {
    return "border-red-200 bg-red-50 text-red-700";
  }

  return "border-slate-200 bg-slate-50 text-slate-700";
};

export default async function BookingDetailsPage({
  params,
  searchParams,
}: PageProps) {
  const { id } = await params;

  const token = await getAdminToken();

  if (!token) {
    redirect("/login");
  }

  const response = await backendFetch(
    `/admin/bookings/${encodeURIComponent(id)}`,
    {
      method: "GET",
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );

  if (response.status === 401 || response.status === 403) {
    redirect("/login");
  }

  if (response.status === 404) {
    notFound();
  }

  if (!response.ok) {
    throw new Error("Unable to load booking details.");
  }

  const data =
    (await response.json()) as BookingDetailResponse | null;

  if (!data?.vendorOrder) {
    notFound();
  }

  const vendorOrder = data.vendorOrder;
  const order = data.order;
  const source = await searchParams;
  const { from, client: sourceClient, event: sourceEvent } = source;
  const clientHistoryHref = from === 'client-history' && typeof sourceClient === 'string' && /^[a-f\d]{24}$/i.test(sourceClient)
    && sourceClient === order?.organizerId?._id && typeof sourceEvent === 'string' && sourceEvent === order?._id
    ? `/clients/${sourceClient}?event=${sourceEvent}#event-${sourceEvent}` : null;
  const refundsHref = from === 'refunds' ? refundsUrl(refundListParams(source)) : null;
  const fromPaymentPackages = from === 'payment-packages' || from === 'payment-packages-from-bookings';
  const backHref = !order?._id ? '/bookings' : fromPaymentPackages
    ? `/payments/${order._id}${from === 'payment-packages-from-bookings' ? '?from=booking-packages' : ''}`
    : `/bookings/orders/${order._id}`;
  const backLabel = !order?._id ? 'Back to bookings' : fromPaymentPackages
    ? 'Back to payment packages' : 'Back to booking packages';
  const eventTimeZone = typeof order?.eventCityId === 'object' ? order.eventCityId?.timeZone || 'UTC' : 'UTC';
  const formatDateTime = (value?: string | null, zone = eventTimeZone) => formatInTimeZone(value, zone);

  const vendor = vendorOrder.vendorId;
  const category = vendor?.buisnessCategory;
  const categoryName = typeof category === "object" ? category?.name : undefined;
  const client = order?.organizerId;

  const vendorPhone =
    vendor?.contactDetails?.contactNumber?.trim() ||
    vendor?.phone_number?.trim() ||
    vendor?.phone?.trim() ||
    "N/A";

  const clientPhone =
    client?.phone_number?.trim() ||
    client?.phone?.trim() ||
    "N/A";

  const payments = Array.isArray(data.payments)
    ? data.payments
    : [];

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <div className="flex min-h-screen flex-col lg:flex-row">
        <div className="lg:flex lg:w-72 lg:shrink-0 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white">
          <AdminSidebar />
        </div>

        <section className="min-w-0 flex-1">
          <header className="border-b border-slate-200 bg-white px-5 py-5 md:px-8">
            <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-4">
              <div>
                <Link
                  href={refundsHref ?? clientHistoryHref ?? backHref}
                  className="text-sm font-semibold text-slate-500 transition hover:text-slate-900"
                >
                  ← {refundsHref ? 'Back to Refunds' : clientHistoryHref ? 'Back to Client Details' : backLabel}
                </Link>

                <h2 className="mt-2 text-2xl font-bold tracking-tight md:text-3xl">
                  Package Details
                </h2>

                <p className="mt-1 text-sm text-slate-500">
                  {text(order?.eventName)} · {id}
                </p>
              </div>

              <StatusBadge status={vendorOrder.status} />
            </div>
          </header>

          <div className="mx-auto max-w-[1500px] space-y-6 px-5 py-6 md:px-8 md:py-8">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard
                label="Booking amount"
                value={money(vendorOrder.price, currencyOf(vendorOrder))}
              />

              <StatCard
                label="Down payment"
                value={money(vendorOrder.downPaymentAmount, currencyOf(vendorOrder))}
              />

              <StatCard
                label="Remaining"
                value={money(
                  vendorOrder.remainingAmount ??
                    vendorOrder.price, currencyOf(vendorOrder)
                )}
              />

              <StatCard
                label="Payment status"
                value={text(vendorOrder.paymentStatus)}
              />
            </div>

            {['cancelled', 'cancelled_by_vendor'].includes(vendorOrder.status || '') && <Card title="Cancellation details">
              <InfoRow label="Cancelled by" value={['organizer', 'client'].includes(vendorOrder.cancelledBy || '') ? `Client — ${text(client?.name)}` : vendorOrder.cancelledBy === 'vendor' || (!vendorOrder.cancelledBy && vendorOrder.status === 'cancelled_by_vendor') ? `Vendor — ${text(vendor?.name)}` : vendorOrder.cancelledBy === 'admin' ? 'Admin' : 'Not recorded'} />
              <InfoRow label="Reason" value={vendorOrder.cancellationReason?.trim() || 'No reason provided'} />
              <InfoRow label="Cancelled at" value={formatDateTime(vendorOrder.cancelledAt)} />
              <Link href="/refunds" className="mt-3 inline-block text-sm font-semibold text-blue-700 underline">Review refund records</Link>
            </Card>}

            <div className="grid gap-6 xl:grid-cols-2">
              <Card title="Event Information">
                <InfoRow
                  label="Event name"
                  value={text(order?.eventName)}
                />

                <InfoRow
                  label="Event type"
                  value={text(order?.eventType)}
                />

                <InfoRow
                  label={`Event date · ${eventTimeZone}`}
                  value={formatDate(order?.eventDate)}
                />

                <InfoRow
                  label="Event time"
                  value={formatEventTime(order?.eventTime)}
                />

                <InfoRow
                  label="Duration"
                  value={eventDurationLabel(order)}
                />

                <InfoRow
                  label="Guests"
                  value={
                    order?.guests !== undefined
                      ? String(order.guests)
                      : "N/A"
                  }
                />

                <InfoRow
                  label="Event city"
                  value={text(cityLabel(order?.eventCityId))}
                />

                <InfoRow
                  label="Event address"
                  value={<span className="whitespace-pre-wrap">{text(order?.eventAddress)}</span>}
                />

                <InfoRow
                  label="Package category"
                  value={text(categoryName)}
                />

                <InfoRow
                  label="Booked package"
                  value={text(vendorOrder.serviceName)}
                />

                <InfoRow
                  label="Package ID"
                  value={text(vendorOrder.packageId)}
                  mono
                />
              </Card>

              <Card title="Booking Timeline">
                <InfoRow
                  label="Booking status"
                  value={text(vendorOrder.status)}
                />

                <InfoRow
                  label="Payment status"
                  value={text(vendorOrder.paymentStatus)}
                />

                {serviceTimingRows(vendorOrder).map(row => (
                  <InfoRow key={row.label} label={row.label} value={formatDateTime(
                    row.value,
                    typeof order?.eventCityId === 'object' ? order.eventCityId?.timeZone : undefined,
                  )} />
                ))}

                <InfoRow
                  label="Accepted at"
                  value={formatDateTime(
                    vendorOrder.acceptedAt,
                  )}
                />

                <InfoRow
                  label="Cancelled at"
                  value={formatDateTime(
                    vendorOrder.cancelledAt,
                  )}
                />

                <InfoRow
                  label="Cancelled by"
                  value={text(vendorOrder.cancelledBy)}
                />

                <InfoRow
                  label="Cancellation reason"
                  value={text(
                    vendorOrder.cancellationReason,
                  )}
                />
              </Card>
            </div>

            <RescheduleHistory changes={data.rescheduleHistory ?? []} />

            <BookingPolicySnapshot snapshot={vendorOrder.policySnapshot} />

            <div className="grid gap-6 xl:grid-cols-2">
              <Card title="Client Information">
                <InfoRow
                  label="Name"
                  value={text(client?.name)}
                />

                <InfoRow
                  label="Email"
                  value={text(client?.email)}
                />

                <InfoRow
                  label="Phone"
                  value={clientPhone}
                />

                <InfoRow
                  label="Client ID"
                  value={text(client?._id)}
                  mono
                />
              </Card>

              <Card title="Vendor Information">
                <p className="mb-4 text-xs text-slate-500">Current vendor profile and contact details.</p>
                <InfoRow label="Vendor name" value={text(vendor?.name)} />
                <InfoRow label="Brand name" value={text(vendor?.contactDetails?.brandName)} />
                <InfoRow label="Category" value={text(categoryName)} />
                <InfoRow label="Service cities" value={(vendor?.serviceLocationCityIds ?? []).map(cityLabel).filter(Boolean).join("; ") || "N/A"} />
                <InfoRow label="Business city" value={cityLabel(vendor?.businessCityId) || text(vendor?.contactDetails?.city)} />
                <InfoRow label="Phone" value={vendorPhone} />
                <InfoRow label="Secondary phone" value={text(vendor?.contactDetails?.contactNumberSecondary)} />
                <InfoRow label="Booking email" value={text(vendor?.contactDetails?.bookingEmail)} />
                <InfoRow label="Account email" value={text(vendor?.email)} />
                <InfoRow label="Website" value={<WebLink value={vendor?.contactDetails?.website} />} />
                <InfoRow label="Facebook" value={<WebLink value={vendor?.contactDetails?.facebookLink} />} />
                <InfoRow label="Instagram" value={<WebLink value={vendor?.contactDetails?.instagramLink} />} />
                <InfoRow label="Official office address" value={vendor?.businessAddress?.trim() || text(vendor?.contactDetails?.officialAddress)} />
                <InfoRow label="Office map" value={<WebLink value={vendor?.contactDetails?.officialGoogleLink} />} />
                <InfoRow label="Vendor ID" value={text(vendor?._id)} mono />
              </Card>
            </div>

            <Card title="Payment History">
              {payments.length === 0 ? (
                <EmptyMessage message="No payment records found for this booking." />
              ) : (
                <div className="overflow-x-auto">
                  <div className="admin-table-region admin-table-compact">
                    <table className="admin-adaptive-table w-full ">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50">
                        <TableHead>Payment ID</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Amount</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Date</TableHead>
                      </tr>
                    </thead>

                    <tbody>
                      {payments.map((payment, index) => (
                        <tr
                          key={
                            payment._id ||
                            `payment-${index}`
                          }
                          className="border-b border-slate-100 last:border-0"
                        >
                          <TableCell label="Payment ID">
                            <span className="font-mono text-xs">
                              {text(payment._id)}
                            </span>
                          </TableCell>

                          <TableCell label="Type">
                            {text(payment.type ?? payment.paymentType)}
                          </TableCell>

                          <TableCell label="Amount">
                            <strong>
                              {money(payment.amount, currencyOf(payment))}
                            </strong>
                          </TableCell>

                          <TableCell label="Status">
                            <StatusBadge
                              status={payment.status}
                            />
                          </TableCell>

                          <TableCell label="Date">
                            {formatDateTime(
                              payment.createdAt,
                            )}
                          </TableCell>
                        </tr>
                      ))}
                    </tbody>
                    </table>
                  </div>
                </div>
              )}
            </Card>

            <div className="grid gap-6 xl:grid-cols-2">
              <Card title="Payout">
                {!data.payout ? (
                  <EmptyMessage message="No payout has been created for this booking." />
                ) : (
                  <>
                    <InfoRow
                      label="Status"
                      value={text(data.payout.status)}
                    />

                    <InfoRow
                      label="Gross amount"
                      value={money(
                        data.payout.grossAmount, currencyOf(vendorOrder)
                      )}
                    />

                    <InfoRow
                      label="Vendor payout"
                      value={money(
                        data.payout.payoutAmount, currencyOf(vendorOrder)
                      )}
                    />

                    <InfoRow
                      label="Platform commission"
                      value={money(
                        Number(
                          data.payout.grossAmount || 0,
                        ) -
                          Number(
                            data.payout.payoutAmount ||
                              0,
                          ), currencyOf(vendorOrder)
                      )}
                    />

                    <InfoRow
                      label="Paid at"
                      value={formatDateTime(
                        data.payout.paidAt,
                      )}
                    />
                  </>
                )}
              </Card>

              <Card title="Refund">
                {!data.refund ? (
                  <div><EmptyMessage message="No refund record was returned for this booking." />
                    <Link href="/refunds" className="mt-3 inline-block text-sm text-blue-700 underline">Check Refund Management for this booking</Link>
                  </div>
                ) : (
                  <>
                    <InfoRow
                      label="Status"
                      value={data.refund.status === "NO_REFUND_DUE" ? "Closed — No refund due" : text(data.refund.status)}
                    />

                    <InfoRow
                      label="Amount paid"
                      value={money(
                        data.refund.amountPaid, currencyOf(vendorOrder)
                      )}
                    />

                    <InfoRow
                      label="Refund amount"
                      value={money(
                        data.refund.refundAmount, currencyOf(vendorOrder)
                      )}
                    />

                    <InfoRow
                      label="Withheld amount"
                      value={money(
                        data.refund.withheldAmount, currencyOf(vendorOrder)
                      )}
                    />

                    <InfoRow
                      label="Refund confirmed at"
                      value={formatDateTime(
                        data.refund.status === "REFUNDED"
                          ? data.refund.refundedAt ?? data.refund.paidAt
                          : null,
                      )}
                    />
                  </>
                )}
              </Card>
            </div>

            <Card title="System Information">
              <InfoRow
                label="Booking ID"
                value={id}
                mono
              />

              <InfoRow
                label="Order ID"
                value={text(order?._id)}
                mono
              />

              <InfoRow
                label="Created"
                value={formatDateTime(
                  vendorOrder.createdAt,
                )}
              />

              <InfoRow
                label="Last updated"
                value={formatDateTime(
                  vendorOrder.updatedAt,
                )}
              />
            </Card>
          </div>
        </section>
      </div>
    </main>
  );
}

function Card({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-200 px-5 py-4">
        <h3 className="text-lg font-bold">
          {title}
        </h3>
      </div>

      <div className="p-5">
        {children}
      </div>
    </section>
  );
}

function StatCard({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-sm font-medium text-slate-500">
        {label}
      </p>

      <p className="mt-2 break-words text-2xl font-bold text-slate-950">
        {value}
      </p>
    </div>
  );
}

function InfoRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 border-b border-slate-100 py-3 first:pt-0 last:border-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
      <span className="text-sm font-medium text-slate-500">
        {label}
      </span>

      <span
        className={`break-all text-sm font-semibold text-slate-900 sm:text-right ${
          mono ? "font-mono text-xs" : ""
        }`}
      >
        {value}
      </span>
    </div>
  );
}

function StatusBadge({
  status,
}: {
  status?: string | null;
}) {
  return (
    <span
      className={`inline-flex w-fit rounded-full border px-3 py-1 text-xs font-semibold capitalize ${statusClass(
        status,
      )}`}
    >
      {(status || "Unknown").replaceAll(
        "_",
        " ",
      )}
    </span>
  );
}

function EmptyMessage({
  message,
}: {
  message: string;
}) {
  return (
    <div className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
      {message}
    </div>
  );
}

function TableHead({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <th className="whitespace-nowrap px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
      {children}
    </th>
  );
}

function TableCell({
  children,
  label,
}: {
  children: React.ReactNode;
  label: string;
}) {
  return (
    <td data-label={label} className="px-4 py-4 text-sm text-slate-700">
      {children}
    </td>
  );
}

function WebLink({ value }: { value?: string }) {
  const label = value?.trim();
  if (!label) return <>N/A</>;
  let href: string | null = null;
  try {
    const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(label);
    const url = new URL(label.startsWith("//") ? `https:${label}` : hasScheme ? label : `https://${label}`);
    if (["http:", "https:"].includes(url.protocol)) href = url.href;
  } catch {
    href = null;
  }
  return href ? <a href={href} target="_blank" rel="noopener noreferrer" className="break-all text-blue-700 underline">{label}</a> : <>{label}</>;
}
