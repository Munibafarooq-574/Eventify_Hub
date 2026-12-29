import { setProfileCurrency } from '../utils/currency';
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { cancelCartReminder } from "../services/cartReminder";
import { Platform } from "react-native";
import { API_BASE_URL } from "../services/apiConfig";

type ServerDraftKey = 'cartData' | 'eventDetails';
type DraftKey = ServerDraftKey | 'aiPackage';
type DraftSnapshot = {
  revision: number;
  cartData: Record<string, unknown> | null;
  eventDetails: Record<string, unknown> | null;
};

class DraftRequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function requestDraft(token: string, update?: { key: ServerDraftKey | 'legacyDraft'; value: unknown; revision: number }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`${API_BASE_URL}/booking-draft`, {
      method: update ? 'PATCH' : 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(update && { 'Content-Type': 'application/json' }) },
      body: update ? JSON.stringify(update) : undefined,
      signal: controller.signal,
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || !body || !Number.isInteger(body.revision)) {
      throw new DraftRequestError(
        typeof body?.message === 'string' ? body.message : 'Unable to sync your booking draft. Please try again.',
        response.status,
      );
    }
    return body as DraftSnapshot;
  } finally {
    clearTimeout(timeout);
  }
}
const isDraftKey = (key: string): key is DraftKey => key === 'cartData' || key === 'eventDetails' || key === 'aiPackage';

let sessionVersion = 0;
let sessionAvailable = true;
let pending = Promise.resolve();

function serialize<T>(operation: () => Promise<T>): Promise<T> {
  const result = pending.then(operation);
  pending = result.then(() => undefined, () => undefined);
  return result;
}

async function read(key: string) {
  return Platform.OS === 'web' ? localStorage.getItem(key) : SecureStore.getItemAsync(key);
}

async function write(key: string, value: string) {
  if (Platform.OS === 'web') localStorage.setItem(key, value);
  else await SecureStore.setItemAsync(key, value);
}

async function remove(key: string) {
  if (Platform.OS === 'web') localStorage.removeItem(key);
  else await SecureStore.deleteItemAsync(key);
}

export function createBookingDraftStore() {
  const version = sessionVersion;
  const isCurrent = () => sessionAvailable && version === sessionVersion;

  async function getSession() {
    if (!isCurrent()) return null;
    const [user, token] = await Promise.all([getUserData(), read('token')]);
    const userId = user?._id;
    return isCurrent() && token && typeof userId === 'string' && /^[a-f\d]{24}$/i.test(userId)
      ? { userId, token }
      : null;
  }

  const aiKey = (userId: string) => `booking-draft.${userId}.aiPackage`;
  let snapshot: DraftSnapshot | undefined;
  let reading: Promise<DraftSnapshot> | undefined;

  async function load(session: { userId: string; token: string }) {
    if (!reading) {
      reading = (async () => {
        const latest = await requestDraft(session.token);
        if (latest.revision !== 0 || !isCurrent()) return latest;

        // Only import drafts that the previous app already stored under this account.
        const cartKey = `booking-draft.${session.userId}.cartData`;
        const eventKey = `booking-draft.${session.userId}.eventDetails`;
        try {
          const [cart, event] = await Promise.all([read(cartKey), read(eventKey)]);
          if (!cart || !event || !isCurrent()) return latest;
          let cartData, eventDetails;
          try {
            cartData = JSON.parse(cart);
            eventDetails = JSON.parse(event);
          } catch {
            return latest;
          }
          if (!cartData?.vendors?.length || !eventDetails?.eventId) return latest;

          const imported = await requestDraft(session.token, {
            key: 'legacyDraft', value: { cartData, eventDetails }, revision: 0,
          });
          await Promise.allSettled([remove(cartKey), remove(eventKey)]);
          return imported;
        } catch (error) {
          // Another device may have saved first. Keep its version and leave the old copy intact.
          if (!isCurrent()) return latest;
          const current = await requestDraft(session.token);
          if (current.revision > 0 || (error instanceof DraftRequestError && [400, 403, 409].includes(error.status))) return current;
          throw error;
        }
      })().finally(() => { reading = undefined; });
    }
    snapshot = await reading;
    return snapshot;
  }

  function update(key: DraftKey, value: string | null, expectedRevision?: number) {
    return serialize(async () => {
      const session = await getSession();
      if (!session) return;
      if (key === 'aiPackage') {
        if (value === null) await remove(aiKey(session.userId));
        else await write(aiKey(session.userId), value);
        return;
      }
      const previous = snapshot ?? await load(session);
      if (!isCurrent()) return;
      snapshot = await requestDraft(session.token, {
        key, value: value === null ? null : JSON.parse(value), revision: expectedRevision ?? previous.revision,
      });
      const vendors = snapshot.cartData?.vendors;
      if (previous.eventDetails?.eventId !== snapshot.eventDetails?.eventId ||
          (key === 'cartData' && (!Array.isArray(vendors) || !vendors.length))) {
        await cancelCartReminder();
      }
    });
  }

  return {
    isCurrent,
    getSession,
    getRevision: () => snapshot?.revision,
    async get(key: DraftKey) {
      const session = await getSession();
      if (!session) return null;
      const value = key === 'aiPackage' ? await read(aiKey(session.userId)) : (await load(session))[key];
      return !isCurrent() || value == null ? null : typeof value === 'string' ? value : JSON.stringify(value);
    },
    save(key: DraftKey, value: string, expectedRevision?: number) {
      return update(key, value, expectedRevision);
    },
    delete(key: DraftKey) {
      return update(key, null);
    },
  };
}

export async function saveSecureData(key: string, value: string) {
  if (isDraftKey(key)) throw new Error('Booking draft writes require a session-bound store.');
  await write(key, value);
}

export async function getSecureData(key: string) {
  if (isDraftKey(key)) return createBookingDraftStore().get(key);
  if (key === 'token' && !sessionAvailable) return null;
  return read(key);
}

export async function deleteSecureData(key: string) {
  if (isDraftKey(key)) throw new Error('Booking draft deletion requires a session-bound store.');
  await remove(key);
}

export async function startUserSession(token: string, user: any) {
  const version = ++sessionVersion;
  sessionAvailable = false;
  await serialize(async () => {
    await cancelCartReminder();
    // Device drafts are retired. The server snapshot is the source of truth.
    await Promise.allSettled([
      remove('cartData'), remove('eventDetails'), remove('aiPackage'),
    ]);
    try {
      await remove('token');
      await remove('user');
      await AsyncStorage.setItem('user', JSON.stringify(user));
      await AsyncStorage.setItem('hasSignedIn', 'true');
      await write('token', token);
      if (version === sessionVersion) sessionAvailable = true;
    } catch (error) {
      await Promise.allSettled([AsyncStorage.removeItem('user'), remove('token')]);
      throw error;
    }
  });
}

export async function saveUserData(user: any) {
  const version = sessionVersion;
  await serialize(async () => {
    if (!sessionAvailable || version !== sessionVersion) return;
    const current = await getUserData();
    if (current?._id && String(current._id) === String(user?._id) && version === sessionVersion) {
      await AsyncStorage.setItem("user", JSON.stringify(user));
      setProfileCurrency(user?.marketplaceCountryCode);
    }
  });
}

export async function getUserData() {
  const version = sessionVersion;
  if (!sessionAvailable) return null;
  const user = await AsyncStorage.getItem("user");
  const data = sessionAvailable && version === sessionVersion && user ? JSON.parse(user) : null;
  setProfileCurrency(data?.marketplaceCountryCode);
  return data;
}

export async function deleteUserData() {
  setProfileCurrency(null);
  sessionVersion++;
  sessionAvailable = false;
  await serialize(async () => {
    await cancelCartReminder();
    const results = await Promise.allSettled([
      AsyncStorage.removeItem("user"), remove('token'), remove('user'), remove('cartData'), remove('eventDetails'), remove('aiPackage'),
    ]);
    const failure = results.find(result => result.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
  });
}


export type StartupFailure = 'offline' | 'unreachable' | 'timeout' | 'server' | 'service' | 'storage';
export type StartupSession = 'onboarding' | 'login' | 'organizer' | 'vendor' | 'cancelled' | StartupFailure;

// Verification starts with the splash, not after the artwork. Bound the
// entire startup (including native storage and stalled response bodies).
export const STARTUP_SESSION_DEADLINE_MS = 35_000;
export const STARTUP_SLOW_HINT_MS = 10_000;
const STARTUP_REQUEST_TIMEOUT_MS = 18_000;
const STARTUP_RETRY_DELAYS_MS = [600, 1200];

type Verification =
  | { kind: 'verified'; id: string; role: string }
  | { kind: 'invalid' }
  | { kind: 'failure'; reason: StartupFailure; retryable: boolean }
  | { kind: 'cancelled' };

const failure = (reason: StartupFailure, retryable = true): Verification =>
  ({ kind: 'failure', reason, retryable });

// Browser connectivity can definitively report offline; native fetch alone
// cannot distinguish a broken Internet connection from DNS/TLS/server issues.
function knownOffline() {
  return Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.onLine === false;
}

async function requestStartupVerification(token: string, signal: AbortSignal): Promise<Verification> {
  if (signal.aborted) return { kind: 'cancelled' };
  if (knownOffline()) return failure('offline', false);
  const controller = new AbortController();
  let finish: (value: Verification) => void = () => {};
  const interrupted = new Promise<Verification>(resolve => { finish = resolve; });
  const stop = (value: Verification) => { finish(value); controller.abort(); };
  const cancel = () => stop({ kind: 'cancelled' });
  signal.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(() => stop(failure('timeout')), STARTUP_REQUEST_TIMEOUT_MS);
  try {
    const request = (async (): Promise<Verification> => {
      try {
        const response = await fetch(`${API_BASE_URL}/auth/session`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (response.status === 401 || response.status === 403) return { kind: 'invalid' };
        if (!response.ok) {
          if (response.status === 408) return failure('timeout');
          if (response.status === 429 || response.status >= 500) return failure('server');
          return failure('service', false);
        }
        // A proxy can return a successful HTTP status with an HTML error page.
        // Never interpret that response as a verified account.
        const verified = await response.json().catch(() => null);
        if (typeof verified?.id !== 'string' || typeof verified.role !== 'string') {
          return failure('service');
        }
        return { kind: 'verified', id: verified.id, role: verified.role };
      } catch {
        return signal.aborted ? { kind: 'cancelled' } :
          knownOffline() ? failure('offline', false) : failure('unreachable');
      }
    })();
    return await Promise.race([request, interrupted]);
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', cancel);
  }
}

function waitForStartupRetry(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise(resolve => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

async function verifyStartupWithRetry(token: string, signal: AbortSignal, isCurrent: () => boolean): Promise<Verification> {
  for (let attempt = 0; ; attempt++) {
    if (!isCurrent()) return { kind: 'cancelled' };
    const result = await requestStartupVerification(token, signal);
    if (!isCurrent()) return { kind: 'cancelled' };
    if (result.kind !== 'failure' || !result.retryable || attempt >= STARTUP_RETRY_DELAYS_MS.length) return result;
    await waitForStartupRetry(STARTUP_RETRY_DELAYS_MS[attempt], signal);
  }
}

export async function restoreStartupSession(signal: AbortSignal): Promise<StartupSession> {
  const version = sessionVersion;
  const isCurrent = () => sessionAvailable && version === sessionVersion && !signal.aborted;
  try {
    const [token, rawUser, hasSignedIn] = await Promise.all([
      read('token'), AsyncStorage.getItem('user'), AsyncStorage.getItem('hasSignedIn'),
    ]);
    if (!isCurrent()) return 'cancelled';
    if (!token && !rawUser) return hasSignedIn ? 'login' : 'onboarding';

    let user: { _id?: unknown; role?: unknown } | null = null;
    try {
      user = rawUser ? JSON.parse(rawUser) : null;
    } catch {
      // A damaged local profile cannot be associated with a session.
    }
    if (!token || typeof user?._id !== 'string' || typeof user.role !== 'string') {
      await deleteUserData().catch(() => {});
      return sessionVersion === version + 1 && !signal.aborted ? 'login' : 'cancelled';
    }

    const response = await verifyStartupWithRetry(token, signal, isCurrent);
    if (!isCurrent() || response.kind === 'cancelled') return 'cancelled';
    if (response.kind === 'failure') return response.reason;
    if (response.kind === 'invalid') {
      await deleteUserData().catch(() => {});
      return sessionVersion === version + 1 && !signal.aborted ? 'login' : 'cancelled';
    }

    const role = response.role.trim().toLowerCase();
    if (response.id !== user._id || role !== user.role.trim().toLowerCase() ||
        !['vendor', 'organizer', 'client'].includes(role)) {
      await deleteUserData().catch(() => {});
      return sessionVersion === version + 1 && !signal.aborted ? 'login' : 'cancelled';
    }
    // Normal restarts already have this marker; avoid an extra disk write
    // on the critical path when there is nothing to change.
    if (hasSignedIn !== 'true') await AsyncStorage.setItem('hasSignedIn', 'true').catch(() => {});
    if (!isCurrent()) return 'cancelled';
    return role === 'vendor' ? 'vendor' : 'organizer';
  } catch {
    return !isCurrent() ? 'cancelled' : 'storage';
  }
}
