// Only canonical Pakistan mobile and US numbers can be sent to the OS dialer.
// Reject arbitrary URLs and dialer control characters from WebView messages.
export async function openPlannerGuestDialer(
    phone: unknown,
    openURL: (url: string) => Promise<unknown>,
): Promise<boolean> {
    if (typeof phone !== 'string' || !/^(?:\+923\d{9}|\+1[2-9]\d{2}[2-9]\d{6})(?![\s\S])/.test(phone)) return false;
    await openURL('tel:' + phone);
    return true;
}
