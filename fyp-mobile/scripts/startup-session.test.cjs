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
function device(outcomes = [], { platform = 'android', saved = user, token = 'saved-token', signedIn = true } = {}) {
  const secure = new Map(token ? [['token', token]] : []);
  const users = new Map(saved ? [['user', JSON.stringify(saved)]] : []);
  if (signedIn) users.set('hasSignedIn', 'true');
  const calls = [], delays = [];
  const exports = {};
  const imports = {
    'react-native': { Platform: { OS: platform } },
    'expo-secure-store': {
      getItemAsync: async key => secure.get(key) ?? null,
      setItemAsync: async (key, value) => secure.set(key, value),
      deleteItemAsync: async key => secure.delete(key),
    },
    '@react-native-async-storage/async-storage': { __esModule: true, default: {
      getItem: async key => users.get(key) ?? null,
      setItem: async (key, value) => users.set(key, value),
      removeItem: async key => users.delete(key),
    } },
    '../services/cartReminder': { cancelCartReminder: async () => {} },
    '../services/apiConfig': { API_BASE_URL: 'https://example.invalid' },
    '../utils/currency': { setProfileCurrency: () => {} },
  };
  vm.runInNewContext(source, {
    exports, require: name => imports[name], AbortController,
    localStorage: {
      getItem: key => secure.get(key) ?? null,
      setItem: (key, value) => secure.set(key, value),
      removeItem: key => secure.delete(key),
    },
    setTimeout: (fn, ms) => { delays.push(ms); return setTimeout(fn, ms === 25000 ? 20 : 1); },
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
  return { store: exports, calls, delays, secure, users,
    restore: signal => exports.restoreStartupSession(signal ?? new AbortController().signal) };
}

test('valid saved session immediately opens the right dashboard on Android, iOS and web', async () => {
  for (const platform of ['android', 'ios', 'web']) {
    for (const role of ['client', 'organizer', 'vendor']) {
      const d = device([ok({ id: user._id, role })], { platform, saved: { ...user, role } });
      assert.equal(await d.restore(), role === 'vendor' ? 'vendor' : 'organizer');
      assert.equal(d.calls.length, 1);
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
  assert.deepEqual(d.delays.filter(ms => ms !== 25000), [1000, 2000]);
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
  assert.equal(await d.restore(), 'retry');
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
  assert.equal(await d.restore(), 'retry');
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
  assert.equal(await d.restore(controller.signal), 'retry');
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
