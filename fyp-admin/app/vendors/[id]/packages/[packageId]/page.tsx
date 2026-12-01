import Image from 'next/image';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getAdminToken } from '@/lib/auth';
import { backendFetch } from '@/lib/backend';
import { currencyOf, formatMoney, type Currency } from '@/lib/currency';

const objectId = /^[a-f\d]{24}$/i;
const moneyFields = new Set(['price', 'customDurationRate', 'deliveryFee', 'deliveryExtraFeePerKg']);

type PackageValue = string | number | boolean | null | PackageValue[] | { [key: string]: PackageValue };
type PackageRecord = Record<string, PackageValue>;

function fieldLabel(key: string) {
  if (key === '_id') return 'Package ID';
  return key.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ')
    .replace(/^./, first => first.toUpperCase());
}

function FieldValue({ value, field, currency }: { value: PackageValue; field: string; currency: Currency }) {
  if (value == null || value === '') return <span className="text-slate-500">—</span>;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return moneyFields.has(field) ? formatMoney(value, currency) : value;
  if (typeof value === 'string') return <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{value}</span>;
  if (Array.isArray(value)) return value.length ? (
    <ul className="space-y-2">{value.map((item, index) => (
      <li key={index} className="rounded-md bg-slate-50 px-2 py-1"><FieldValue value={item} field={field} currency={currency} /></li>
    ))}</ul>
  ) : <span className="text-slate-500">—</span>;
  const entries = Object.entries(value);
  return entries.length ? (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">{entries.map(([key, entry]) => (
      <div key={key} className="contents">
        <dt className="font-medium text-slate-600">{fieldLabel(key)}</dt>
        <dd className="min-w-0"><FieldValue value={entry} field={key} currency={currency} /></dd>
      </div>
    ))}</dl>
  ) : <span className="text-slate-500">—</span>;
}

function safeImageUrl(value: PackageValue) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

export default async function VendorPackagePage({ params, searchParams }: {
  params: Promise<{ id: string; packageId: string }>;
  searchParams: Promise<{ from?: string; client?: string; event?: string }>;
}) {
  const { id, packageId } = await params;
  if (!objectId.test(id) || !objectId.test(packageId)) notFound();
  const token = await getAdminToken();
  if (!token) redirect('/login');

  const response = await backendFetch(`/admin/vendors/${id}/packages/${packageId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.status === 401 || response.status === 403) redirect('/login');
  if (response.status === 404) notFound();
  if (!response.ok) throw new Error('Unable to load vendor package details.');

  const { vendorName, package: pkg }: { vendorName?: string; package: PackageRecord } = await response.json();
  const { from, client, event } = await searchParams;
  const source = from === 'client-history' && client && event && objectId.test(client) && objectId.test(event)
    ? `?${new URLSearchParams({ from, client, event })}` : '';
  const currency = currencyOf(pkg);
  const images = Array.isArray(pkg.images) ? pkg.images.map(safeImageUrl) : [];
  const fields = Object.entries(pkg).filter(([key]) => key !== 'images' || !Array.isArray(pkg.images));

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-950 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <Link href={from === "dashboard" ? "/dashboard" : `/vendors/${id}${source}#vendor-packages`} className="text-sm font-semibold text-indigo-800 hover:underline">{from === 'dashboard' ? '← Back to Dashboard' : '← Back to vendor packages'}</Link>

        <header className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <p className="text-sm text-slate-600">{vendorName}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">
            {typeof pkg.packageName === 'string' && pkg.packageName.trim() ? pkg.packageName : 'Package details'}
          </h1>
        </header>

        <section aria-labelledby="package-details" className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 id="package-details" className="text-base font-bold">Package information</h2>
          <dl className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {fields.map(([key, value]) => (
              <div key={key} className={`min-w-0 border-b border-slate-100 pb-3 ${key === 'description' || key === 'services' ? 'sm:col-span-2' : ''}`}>
                <dt className="text-sm font-semibold text-slate-600">{fieldLabel(key)}</dt>
                <dd className="mt-1 text-sm"><FieldValue value={value} field={key} currency={currency} /></dd>
              </div>
            ))}
          </dl>
        </section>

        <section aria-labelledby="package-images" className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 id="package-images" className="text-base font-bold">Package images</h2>
          {images.length ? (
            <ul className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
              {images.map((url, index) => (
                <li key={index} className="overflow-hidden rounded-lg border border-slate-200">
                  {url ? (
                    <a href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
                      className="relative block aspect-[4/3] bg-slate-50">
                      <Image src={url} alt={`Package photo ${index + 1}`} fill unoptimized referrerPolicy="no-referrer"
                        sizes="(min-width: 1280px) 25vw, (min-width: 768px) 33vw, 50vw" className="object-contain" />
                    </a>
                  ) : <p className="p-3 text-sm text-slate-500">Image {index + 1} unavailable</p>}
                </li>
              ))}
            </ul>
          ) : <p className="mt-3 text-sm text-slate-500">No package images saved.</p>}
        </section>
      </div>
    </main>
  );
}
