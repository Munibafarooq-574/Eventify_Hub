'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

export default function ClientAccessControl({ clientId, blocked, reason, blockedAt, account = 'client' }: {
  clientId: string;
  account?: 'client' | 'vendor';
  blocked: boolean;
  reason?: string | null;
  blockedAt?: string | null;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const response = await fetch(`/api/admin/${account}s/${clientId}/access`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: blocked ? 'ACTIVE' : 'BLOCKED', reason: note.trim() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.message === 'string' ? data.message : 'Unable to update account access.');
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to update account access.');
      setSaving(false);
    }
  }

  return (
    <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">Account access</h2>
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${blocked ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-800'}`}>
              {blocked ? 'Blocked' : 'Active'}
            </span>
          </div>
          {blockedAt && blocked && <p className="mt-2 text-sm text-slate-500">Blocked on {blockedAt}</p>}
          {reason && blocked && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">{reason}</p>}
        </div>
        {!editing && <button type="button" onClick={() => setEditing(true)}
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-50">
          {blocked ? `Unblock ${account}` : `Block ${account}`}
        </button>}
      </div>
      {editing && <form onSubmit={submit} className="mt-4 space-y-3 border-t border-slate-100 pt-4">
        {blocked ? <p className="text-sm text-slate-600">Restore sign-in access for this {account}?</p> : (
          <label className="block max-w-xl text-sm font-medium">
            Reason shown to the {account}
            <textarea required rows={3} maxLength={500} value={note} disabled={saving}
              onChange={event => setNote(event.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
          </label>
        )}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="flex gap-2">
          <button type="submit" disabled={saving || (!blocked && !note.trim())}
            className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 ${blocked ? 'bg-slate-900' : 'bg-red-700'}`}>
            {saving ? 'Saving…' : blocked ? 'Confirm unblock' : 'Confirm block'}
          </button>
          <button type="button" disabled={saving} onClick={() => { setEditing(false); setNote(''); setError(''); }}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">Cancel</button>
        </div>
      </form>}
    </section>
  );
}
