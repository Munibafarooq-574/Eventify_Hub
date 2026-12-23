// Accept only a same-origin Planner guest-list URL with a valid access-key fragment.
export function isPlannerGuestShareLink(value: unknown, origin: string, role: unknown): value is string {
    if (typeof value !== 'string' || value.length >= 3000 || (role !== 'viewer' && role !== 'editor')) return false;
    try {
        const parsed = new URL(value);
        if (parsed.origin !== origin || parsed.username || parsed.password || parsed.search) return false;
        const fragment = parsed.hash.slice(1);
        const path = role === 'viewer' ? '/p/v' : '/p/e';
        if (parsed.pathname === path) return /^[a-f0-9]{24}\.[A-Za-z0-9_-]{32}$/i.test(fragment);
        if (parsed.pathname !== '/public/planner-ui/index.html') return false;
        const params = new URLSearchParams(fragment);
        return Array.from(params.keys()).length === 2 && /^[a-f0-9]{24}$/i.test(params.get('list') || '') &&
            /^[A-Za-z0-9_-]{32}$/.test(params.get('key') || '');
    } catch { return false; }
}

// The organizer's invitation bridge accepts only our own private RSVP link.
export function isPlannerInvitationLink(value: unknown, origin: string): value is string {
    if (typeof value !== 'string' || value.length >= 3000) return false;
    try {
        const parsed = new URL(value);
        if (parsed.origin !== origin || parsed.username || parsed.password || parsed.search) return false;
        if (parsed.pathname === '/p/i') return /^[A-Za-z0-9_-]{32}$/.test(parsed.hash.slice(1));
        if (parsed.pathname !== '/public/planner-ui/index.html') return false;
        const params = new URLSearchParams(parsed.hash.slice(1));
        return Array.from(params.keys()).length === 1 && /^[A-Za-z0-9_-]{32}$/.test(params.get('invite') || '');
    } catch { return false; }
}

export function isPlannerInvitationShareText(value: unknown, origin: string): value is string {
    return typeof value === 'string' && value.length < 3000 &&
        isPlannerInvitationLink(value.slice(value.lastIndexOf('\n') + 1), origin);
}

// Resolve the app directly when installed, with a browser-based fallback.
export async function openPlannerWhatsApp(text: string, open: (url: string) => Promise<unknown>) {
    const encoded = encodeURIComponent(text);
    try { await open('whatsapp://send?text=' + encoded); }
    catch { await open('https://wa.me/?text=' + encoded); }
}
