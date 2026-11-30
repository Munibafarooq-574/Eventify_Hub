import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import PaymentDetails from './PaymentDetails';
import { getAdminToken } from '@/lib/auth';
import { backendFetch } from '@/lib/backend';
import type { BookingPaymentDetails } from '@/lib/booking-payments';

export default async function BookingPaymentDetailsPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const { id } = await params;
  if (!/^[a-f\d]{24}$/i.test(id)) notFound();
  const token = await getAdminToken();
  if (!token) redirect('/login');
  const response = await backendFetch(`/admin/finance/booking-payment-events/${id}`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  if (response?.status === 401) redirect('/login');
  if (response?.status === 404) notFound();
  const fromBookingPackages = (await searchParams).from === 'booking-packages';
  const back = (
    <Link href={fromBookingPackages ? `/bookings/orders/${id}` : '/payments'}
      className="text-sm font-medium text-indigo-800 hover:underline">
      {fromBookingPackages ? '← Back to booking packages' : '← Booking Payments'}
    </Link>
  );
  if (!response?.ok) return <>{back}<p role="alert" className="mt-4 text-red-800">Unable to load payment details. Refresh to try again.</p></>;

  const event: BookingPaymentDetails = await response.json();
  return <div className="space-y-5">{back}<PaymentDetails event={event} fromBookingPackages={fromBookingPackages} /></div>;
}
