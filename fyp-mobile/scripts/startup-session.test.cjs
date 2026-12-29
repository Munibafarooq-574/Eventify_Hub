const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const source = ts.transpileModule(fs.readFileSync('store/index.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const user = { _id: '507f191e810c19729de860ea', role: 'client' };
const ok = (profile = { id: user._id, role: user.role }) => ({
  status: 200, ok: true, json: async () => profile,
});
const failure = status => ({ status, ok: false });
function device(outcomes = [], { platform = 'android', saved = user, token = 'saved-token', signedIn = true, online = true, storageError = false } = {}) {
  const secure = new Map(token ? [['token', token]] : []);
  const users = new Map(saved ? [['user', JSON.stringify(saved)]] : []);
  if (signedIn) users.set('hasSignedIn', 'true');
  const calls = [], delays = [], writes = [];
  const exports = {};
  const imports = {
    'react-native': { Platform: { OS: platform } },
    'expo-secure-store': {
      getItemAsync: async key => secure.get(key) ?? null,
      setItemAsync: async (key, value) => secure.set(key, value),
      deleteItemAsync: async key => secure.delete(key),
    },
    '@react-native-async-storage/async-storage': { __esModule: true, default: {
      getItem: async key => { if (storageError) throw new Error('Storage unavailable'); return users.get(key) ?? null; },
      setItem: async (key, value) => { writes.push(key); users.set(key, value); },
      removeItem: async key => users.delete(key),
    } },
    '../services/cartReminder': { cancelCartReminder: async () => {} },
    '../services/apiConfig': { API_BASE_URL: 'https://example.invalid' },
    '../utils/currency': { setProfileCurrency: () => {} },
  };
  vm.runInNewContext(source, {
    exports, require: name => imports[name], AbortController, navigator: { onLine: online },
    localStorage: {
      getItem: key => secure.get(key) ?? null,
      setItem: (key, value) => secure.set(key, value),
      removeItem: key => secure.delete(key),
    },
    setTimeout: (fn, ms) => { delays.push(ms); return setTimeout(fn, ms === 18000 ? 20 : 1); },
    clearTimeout,
    fetch: async (url, options) => {
      assert.equal(url, 'https://example.invalid/auth/session');
      assert.equal(options.headers.Authorization, 'Bearer ' + token);
      calls.push(options.signal);
      const next = outcomes.shift();
      if (next instanceof Error) throw next;
      if (typeof next === 'function') return next(options.signal);
      assert.ok(next, 'unexpected extra verification');
      return next;
    },
  });
  return { store: exports, calls, delays, secure, users, writes,
    restore: signal => exports.restoreStartupSession(signal ?? new AbortController().signal) };
}

test('valid saved session immediately opens the right dashboard on Android, iOS and web', async () => {
  for (const platform of ['android', 'ios', 'web']) {
    for (const role of ['client', 'organizer', 'vendor']) {
      const d = device([ok({ id: user._id, role })], { platform, saved: { ...user, role } });
      assert.equal(await d.restore(), role === 'vendor' ? 'vendor' : 'organizer');
      assert.equal(d.calls.length, 1);
      assert.deepEqual(d.writes, []);
      assert.equal(d.secure.get('token'), 'saved-token');
    }
  }
});
test('new user and signed-out user do not require a backend request', async () => {
  for (const signedIn of [false, true]) {
    const d = device([], { saved: null, token: null, signedIn });
    assert.equal(await d.restore(), signedIn ? 'login' : 'onboarding');
    assert.equal(d.calls.length, 0);
  }
});
test('network error and temporary server response recover automatically', async () => {
  const d = device([new Error('Network failure'), failure(503), ok()]);
  assert.equal(await d.restore(), 'organizer');
  assert.equal(d.calls.length, 3);
  assert.deepEqual(d.delays.filter(ms => ms !== 18000), [600, 1200]);
});
test('timeout aborts a stalled fetch and a late response cannot override a successful retry', async () => {
  let late;
  const d = device([() => new Promise(resolve => { late = resolve; }), ok()]);
  assert.equal(await d.restore(), 'organizer');
  assert.equal(d.calls.length, 2);
  assert.equal(d.calls[0].aborted, true);
  late(failure(401));
  await Promise.resolve();
  assert.equal(d.secure.get('token'), 'saved-token');
});
test('a stalled response body is also retried', async () => {
  const d = device([{ status: 200, ok: true, json: () => new Promise(() => {}) }, ok()]);
  assert.equal(await d.restore(), 'organizer');
  assert.equal(d.calls[0].aborted, true);
});
test('retry limit keeps the saved session when network remains unavailable', async () => {
  const d = device([failure(502), failure(429), new Error('offline')]);
  assert.equal(await d.restore(), 'unreachable');
  assert.equal(d.calls.length, 3);
  assert.equal(d.secure.get('token'), 'saved-token');
  assert.equal(JSON.parse(d.users.get('user'))._id, user._id);
});
test('401 and 403 terminate immediately and clear invalid session', async () => {
  for (const status of [401, 403]) {
    const d = device([failure(status)]);
    assert.equal(await d.restore(), 'login');
    assert.equal(d.calls.length, 1);
    assert.equal(d.secure.has('token'), false);
    assert.equal(d.users.has('user'), false);
  }
});
test('non-transient failure is not repeatedly requested and does not erase session', async () => {
  const d = device([failure(404)]);
  assert.equal(await d.restore(), 'service');
  assert.equal(d.calls.length, 1);
  assert.equal(d.secure.get('token'), 'saved-token');
});
test('mismatched server identity or role cannot open a dashboard', async () => {
  for (const profile of [{ id: 'different', role: 'client' }, { id: user._id, role: 'vendor' }]) {
    const d = device([ok(profile)]);
    assert.equal(await d.restore(), 'login');
    assert.equal(d.calls.length, 1);
    assert.equal(d.secure.has('token'), false);
  }
});
test('malformed successful verification can recover, but is never trusted', async () => {
  const d = device([ok({}), ok()]);
  assert.equal(await d.restore(), 'organizer');
  assert.equal(d.calls.length, 2);
});
test('cancelling the parent signal stops ongoing fetch and all further retries', async () => {
  const controller = new AbortController();
  const d = device([() => { controller.abort(); return new Promise(() => {}); }]);
  assert.equal(await d.restore(controller.signal), 'cancelled');
  assert.equal(d.calls.length, 1);
  assert.equal(d.calls[0].aborted, true);
  assert.equal(d.secure.get('token'), 'saved-token');
});
test('account change during verification cannot clear the replacement account', async () => {
  let resolveRequest, started;
  const requested = new Promise(resolve => { started = resolve; });
  const d = device([() => new Promise(resolve => { resolveRequest = resolve; started(); })]);
  const old = d.restore();
  await requested;
  await d.store.startUserSession('new-token', { ...user, _id: 'new-user' });
  resolveRequest(failure(401));
  assert.equal(await old, 'cancelled');
  assert.equal(d.secure.get('token'), 'new-token');
});

test('HTTP service errors are distinguished from network failures and never log out', async () => {
  for (const [result, expected] of [[failure(503), 'server'], [failure(429), 'server'], [failure(408), 'timeout']]) {
    const d = device([result, result, result]);
    assert.equal(await d.restore(), expected);
    assert.equal(d.secure.get('token'), 'saved-token');
  }
});
test('known web offline is not misreported as server failure; native transport remains neutral', async () => {
  const web = device([], { platform: 'web', online: false });
  assert.equal(await web.restore(), 'offline');
  assert.equal(web.calls.length, 0);
  assert.equal(web.secure.get('token'), 'saved-token');
  const android = device([new Error('Network request failed'), new Error('Network request failed'), new Error('Network request failed')], { online: false });
  assert.equal(await android.restore(), 'unreachable');
  assert.equal(android.calls.length, 3);
});
test('storage failure has its own error and preserves saved credentials', async () => {
  const d = device([], { storageError: true });
  assert.equal(await d.restore(), 'storage');
  assert.equal(d.secure.get('token'), 'saved-token');
  assert.equal(d.calls.length, 0);
});
test('invalid JSON from a proxy gets a service response, not an offline label', async () => {
  const html = { status: 200, ok: true, json: async () => { throw new Error('Unexpected HTML'); } };
  const d = device([html, html, html]);
  assert.equal(await d.restore(), 'service');
  assert.equal(d.secure.get('token'), 'saved-token');
});
test('stalled server returns timeout and keeps saved session', async () => {
  const stall = () => new Promise(() => {});
  const d = device([stall, stall, stall]);
  assert.equal(await d.restore(), 'timeout');
  assert.ok(d.calls.every(signal => signal.aborted));
  assert.equal(d.secure.get('token'), 'saved-token');
  assert.equal(d.store.STARTUP_SESSION_DEADLINE_MS, 35000);
});

// Exercise the actual splash component with a deterministic clock and mocked
// rendering surface, no network or physical device required.
const React = require('react');
const { create, act } = require('react-test-renderer');
global.IS_REACT_ACT_ENVIRONMENT = true;
const splashSource = ts.transpileModule(fs.readFileSync('components/splashscreen/SplashScreenIndex.tsx', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function splashHarness() {
  const calls = [], routes = [], timers = new Map();
  let id = 0, elapsed = 0;
  const router = { replace: path => routes.push(path) };
  const component = {};
  const native = {
    ActivityIndicator: 'Spinner', Platform: { OS: 'android' }, Pressable: 'Pressable',
    StyleSheet: { create: styles => styles }, Text: 'Text', View: 'View',
    Easing: { inOut: () => undefined, ease: undefined },
    Animated: { View: 'AnimatedView', Value: class {}, timing: () => ({ start: cb => cb({ finished: true }), stop: () => {} }) },
  };
  const imports = {
    'react': React, 'react/jsx-runtime': require('react/jsx-runtime'), 'react-native': native,
    'expo-router': { useRouter: () => router }, 'react-native-webview': { WebView: 'WebView' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
    './weventSplashDocument': { weventSplashDocument: 'unchanged artwork' },
    '@/store': {
      STARTUP_SESSION_DEADLINE_MS: 35000, STARTUP_SLOW_HINT_MS: 10000,
      restoreStartupSession: signal => new Promise(resolve => calls.push({ resolve, signal })),
    },
  };
  vm.runInNewContext(splashSource, {
    exports: component, require: name => imports[name], AbortController,
    setTimeout: (fn, ms) => { const key = ++id; timers.set(key, { fn, at: elapsed + ms }); return key; },
    clearTimeout: key => timers.delete(key),
  });
  let tree;
  return {
    calls, routes,
    async mount() { await act(async () => { tree = create(React.createElement(component.default)); }); },
    async finishAnimation() { await act(async () => { tree.root.findByType('WebView').props.onMessage({ nativeEvent: { data: 'wevent-splash-finished' } }); }); },
    async advance(ms) {
      const end = elapsed + ms;
      while (true) {
        const next = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        const [key, timer] = next;
        elapsed = timer.at; timers.delete(key);
        await act(async () => { timer.fn(); });
      }
      elapsed = end;
    },
    text: () => tree.root.findAllByType('Text').map(t => t.props.children).join(' '),
    async resolve(index, result) { await act(async () => { calls[index].resolve(result); }); },
    async retry() { await act(async () => { tree.root.findByType('Pressable').props.onPress(); }); },
    async close() { await act(async () => { tree.unmount(); }); },
  };
}

test('splash starts verification immediately and a ready session navigates as soon as animation finishes', async () => {
  const h = splashHarness();
  await h.mount();
  assert.equal(h.calls.length, 1);
  assert.equal(h.text(), '');
  await h.resolve(0, 'organizer');
  assert.deepEqual(h.routes, []);
  await h.finishAnimation();
  assert.deepEqual(h.routes, ['/dashboard']);
  assert.equal(h.text(), '');
  await h.close();
});
test('slow verification shows feedback only after animation, then opens immediately when verified', async () => {
  const h = splashHarness();
  await h.mount();
  await h.finishAnimation();
  assert.match(h.text(), /Connecting to WEncia/);
  await h.advance(10000);
  assert.match(h.text(), /Still connecting/);
  await h.resolve(0, 'vendor');
  assert.deepEqual(h.routes, ['/vendordashboard']);
  assert.equal(h.text(), '');
  await h.close();
});
test('deadline aborts verification, shows timeout and manual retry starts without replaying artwork', async () => {
  const h = splashHarness();
  await h.mount();
  await h.finishAnimation();
  await h.advance(35000);
  assert.equal(h.calls[0].signal.aborted, true);
  assert.match(h.text(), /server is taking too long/);
  await h.retry();
  assert.equal(h.calls.length, 2);
  assert.match(h.text(), /Connecting to WEncia/);
  await h.resolve(0, 'organizer');
  assert.deepEqual(h.routes, []);
  await h.resolve(1, 'vendor');
  assert.deepEqual(h.routes, ['/vendordashboard']);
  await h.close();
});
test('server and storage failures have distinct splash messages, not a false internet error', async () => {
  for (const [result, message] of [['server', /server is temporarily unavailable/], ['storage', /saved session/], ['offline', /No internet connection/], ['unreachable', /Can’t reach WEncia/]]) {
    const h = splashHarness();
    await h.mount();
    await h.resolve(0, result);
    assert.equal(h.text(), '');
    await h.finishAnimation();
    assert.match(h.text(), message);
    assert.match(h.text(), /Try again/);
    assert.deepEqual(h.routes, []);
    await h.close();
  }
});
