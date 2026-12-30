// The app obtains a one-time ticket from the authenticated API, never from a guest link.
export async function createPlannerBrowserConnection(origin: string, token: string, key: unknown, fetcher: typeof fetch = fetch) {
    if (origin !== 'https://eventify-hub.onrender.com' || !token || typeof key !== 'string' ||
        !/^[A-Za-z0-9_-]{32}$/.test(key)) throw new Error('Select an invitation you own.');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
        const response = await fetcher(origin + '/event-planner/invitation/browser-session', {
            method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
            body: JSON.stringify({ key }), cache: 'no-store', signal: controller.signal,
        });
        if (!response.ok) throw new Error('Could not connect browser. Please try again.');
        const result = await response.json();
        if (typeof result.ticket !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(result.ticket) ||
            typeof result.pin !== 'string' || !/^\d{6}$/.test(result.pin)) throw new Error('Invalid browser connection.');
        // Neither the account token nor the PIN is carried in the URL.
        return { url: origin + '/p/connect#' + result.ticket, pin: result.pin };
    } finally { clearTimeout(timeout); }
}
