(() => {
  'use strict';
  const ticket = location.hash.slice(1);
  // Remove the private one-time credential from the address bar and history.
  history.replaceState(null, '', location.pathname);
  const form = document.querySelector('#connect-form');
  const field = document.querySelector('#connection-code');
  const button = document.querySelector('#connect-button');
  const status = document.querySelector('#connection-status');
  if (!/^[A-Za-z0-9_-]{43}$/.test(ticket)) {
    button.disabled = true;
    status.textContent = 'Open Connect browser from your WEncia Organizer Preview to get a new code.';
    return;
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled || !/^\d{6}$/.test(field.value)) return;
    button.disabled = true;
    status.textContent = 'Connecting…';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    let connected = false;
    try {
      const response = await fetch('/event-planner/invitation/browser-session/redeem', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ticket, pin: field.value}),
      });
      const result = await response.json();
      if (!response.ok || !/^[A-Za-z0-9_-]{32}$/.test(result.invitationKey || '')) {
        status.textContent = 'Connection failed. Check the code or get a new one in WEncia.';
        return;
      }
      // Keep this navigation in the browser, even when native links are enabled.
      connected = true;
      location.replace('/public/planner-ui/index.html#invite=' + result.invitationKey);
    } catch {
      status.textContent = 'Could not connect. Check your connection and try again.';
    } finally { clearTimeout(timeout); field.value = ''; button.disabled = connected; }
  });
})();
