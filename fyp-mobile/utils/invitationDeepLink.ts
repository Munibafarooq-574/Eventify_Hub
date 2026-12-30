export const invitationOrigin = 'https://eventify-hub.onrender.com';
export const validInvitationKey = (value: unknown): value is string =>
    typeof value === 'string' && /^[A-Za-z0-9_-]{32}$/.test(value);

// Other system links must continue to use the existing Expo Router behavior.
export function rewriteInvitationLink(path: string): string {
    try {
        const url = new URL(path);
        if (url.origin !== invitationOrigin || url.pathname !== '/p/i' || url.username || url.password) return path;
        const key = url.hash.slice(1);
        return validInvitationKey(key) ? '/invitation-link?invitationKey=' + key : '/invitation-link';
    } catch { return path; }
}

// Deliberately not an associated path: prevents bouncing back into the app.
export function guestInvitationUrl(key: string): string {
    if (!validInvitationKey(key)) throw new Error('Invalid invitation');
    return invitationOrigin + '/public/planner-ui/index.html#invite=' + key;
}

export async function resolveInvitationOwner(key: string, token: string, fetcher: typeof fetch = fetch) {
    if (!validInvitationKey(key)) throw new Error('Invalid invitation');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
        const response = await fetcher(invitationOrigin + '/event-planner/invitation', {
            headers: { Authorization: 'Bearer ' + token, 'X-Planner-Link': key },
            cache: 'no-store', signal: controller.signal,
        });
        if (!response.ok) throw new Error(response.status === 401 ? 'Your WEncia session has expired.' : 'Could not verify the invitation.');
        const result = await response.json();
        if (result.organizer !== true) return null;
        if (typeof result.plannerId !== 'string' || !/^[a-f0-9]{24}$/i.test(result.plannerId) ||
            typeof result.guestId !== 'string' || !result.guestId) throw new Error('Could not verify the invitation.');
        return { plannerId: result.plannerId, guestId: result.guestId, key };
    } catch (error) {
        if (controller.signal.aborted) throw new Error('WEncia is taking longer to respond. Please try again.');
        throw error;
    } finally { clearTimeout(timer); }
}
