import { bookingDateTime } from '../booking-display';
import { formatDurationMinutes } from '@/lib/booking-time';

export type ScheduleChange = {
  id: string;
  requestedBy: string;
  reason?: string | null;
  status?: string;
  requestedAt?: string;
  respondedAt?: string | null;
  respondedBy?: string;
  responseMessage?: string | null;
  resolution?: string;
  appliedAt?: string | null;
  timeZone?: string;
  schedule: 'Event' | 'Package';
  oldStart?: string | null;
  oldEnd?: string | null;
  newStart?: string | null;
  newEnd?: string | null;
};

const labels: Record<string, string> = {
  CHANGE_REQUESTED: 'Awaiting response',
  PENDING: 'Awaiting response',
  ACCEPTED: 'Accepted',
  REJECTED: 'Declined',
  DECLINED: 'Declined',
  EXPIRED: 'Expired',
  CANCELLED_BY_VENDOR: 'Cancelled by vendor',
  RESCHEDULE_REQUESTED: 'Reschedule requested',
  KEEP_ORIGINAL: 'Original schedule kept',
  REPLACEMENT_REQUIRED: 'Replacement required',
  REPLACED: 'Vendor replaced',
  CONTINUE_WITHOUT: 'Continued without this package',
};

function Schedule({ title, start, end, zone }: {
  title: string;
  start?: string | null;
  end?: string | null;
  zone?: string;
}) {
  const minutes = start && end ? (Date.parse(end) - Date.parse(start)) / 60000 : null;
  return (
    <div className="rounded-lg bg-slate-50 p-3">
      <h4 className="font-semibold text-slate-900">{title}</h4>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm text-slate-600">
        <dt>Starts</dt><dd>{bookingDateTime(start ?? undefined, zone)}</dd>
        <dt>Ends</dt><dd>{bookingDateTime(end ?? undefined, zone)}</dd>
        <dt>Duration</dt><dd>{formatDurationMinutes(minutes)}</dd>
      </dl>
    </div>
  );
}

export default function RescheduleHistory({ changes }: { changes: ScheduleChange[] }) {
  if (!changes.length) return null;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" aria-labelledby="reschedule-history">
      <h3 id="reschedule-history" className="text-base font-bold text-slate-900">Reschedule history</h3>
      <ul className="mt-4 divide-y divide-slate-200">
        {changes.map((change) => {
          const format = (value?: string | null) => bookingDateTime(value ?? undefined, change.timeZone);
          const status = change.status ? labels[change.status] ?? change.status : 'N/A';
          const resolution = change.resolution ? labels[change.resolution] : undefined;
          return (
            <li key={change.id} className="py-4 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <p className="font-semibold">{change.requestedBy} · {change.schedule.toLowerCase()} schedule</p>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">{status}</span>
                {resolution && change.resolution !== 'PENDING' && <span className="text-sm text-slate-600">{resolution}</span>}
              </div>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm text-slate-600">
                <dt>Requested at</dt><dd>{format(change.requestedAt)}</dd>
                <dt>Reason</dt><dd className="whitespace-pre-wrap break-words">{change.reason?.trim() || 'N/A'}</dd>
                {change.respondedAt && <>
                  <dt>{change.status === 'ACCEPTED' ? 'Accepted' : 'Responded'}</dt>
                  <dd>{change.respondedBy ? `${change.respondedBy} · ` : ''}{format(change.respondedAt)}</dd>
                </>}
                {change.responseMessage && <><dt>Response</dt><dd className="break-words">{change.responseMessage}</dd></>}
                {change.appliedAt && change.appliedAt !== change.respondedAt && <><dt>Applied at</dt><dd>{format(change.appliedAt)}</dd></>}
              </dl>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <Schedule title="Previous schedule" start={change.oldStart} end={change.oldEnd} zone={change.timeZone} />
                <Schedule title="Requested schedule" start={change.newStart} end={change.newEnd} zone={change.timeZone} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
