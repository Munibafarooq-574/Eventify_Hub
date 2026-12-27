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
    // Compare the exact generated paths, avoiding platform-specific URL/URLSearchParams
    // implementations in Expo Go and React Native. No arbitrary host or query is accepted.
    return ['/p/i#', '/public/planner-ui/index.html#invite='].some(path => {
        const prefix = origin + path;
        return value.startsWith(prefix) && /^[A-Za-z0-9_-]{32}(?![\s\S])/.test(value.slice(prefix.length));
    });
}

export function isPlannerInvitationShareText(value: unknown, origin: string): value is string {
    return typeof value === 'string' && value.length < 3000 &&
        isPlannerInvitationLink(value.slice(value.lastIndexOf('\n') + 1), origin);
}

// Accept the same canonical international phone format as the guest dialer.
// Missing legacy contacts use WhatsApp's recipient picker, never another guest.
export function plannerWhatsAppUrls(text: string, phone?: unknown): [string, string] {
    if (phone !== undefined && (typeof phone !== 'string' ||
        !/^(?:\+923\d{9}|\+1[2-9]\d{2}[2-9]\d{6})(?![\s\S])/.test(phone))) {
        throw new Error('Invalid guest contact.');
    }
    const number = typeof phone === 'string' ? phone.slice(1) : '';
    const encoded = encodeURIComponent(text);
    return [
        'whatsapp://send?' + (number ? 'phone=' + number + '&' : '') + 'text=' + encoded,
        'https://wa.me/' + number + '?text=' + encoded,
    ];
}

// Try the installed WhatsApp app, then a standard click-to-chat link. The OS
// decides which installed WhatsApp client / browser handles that link.
export async function openPlannerWhatsApp(text: string, open: (url: string) => Promise<unknown>, phone?: unknown) {
    const [native, web] = plannerWhatsAppUrls(text, phone);
    try { await open(native); }
    catch { await open(web); }
}

// Newer Android WebView's WebMessageListener reports sourceOrigin, not the
// document URL. Only accept that origin after the exact Planner page loaded.
export function isPlannerMessageSource(source: unknown, page: string, origin: string, android: boolean, ready: boolean): boolean {
    return source === page || (android && ready && (source === origin || source === origin + '/'));
}
