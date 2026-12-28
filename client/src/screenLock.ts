// The narrator's 4-digit code for the single-device collective screen.
//
// The code lives only on the narrator's own device (localStorage, with an
// in-memory fallback for private browsing): it is never written into the
// saved game state, so it never travels to a projection screen. Its job is
// simple — keep curious players out of the secret narrator views while the
// phone itself is facing the group.
//
// While the phone is left in collective mode, the id of the game it is
// showing is remembered here too (`lg-collective-lock`): reopening the app
// then lands on a locked home that only offers resuming that collective
// screen or typing the code — the other games, their deletion, the
// narrator script and the code settings all stay behind the code, so
// closing the app, reloading or switching games is no longer a way
// around it. There is deliberately no reset on the code pad while the
// locked game is still running: it stays fully playable on the
// collective screen, and the code can only be redefined once that game
// is finished (its secrets are revealed anyway) or gone.
//
// Failed unlock attempts are counted on the device too, with a growing
// wait (30 s, then doubling, capped at 5 min) that survives a reload:
// four digits must not be brute-forceable by tapping through the pad
// while the phone circulates.
//
// Multi-tab rule (passage 51): localStorage is the source of truth
// whenever it answers. The in-memory copies are ONLY a fallback for
// storage that throws or silently drops writes (private browsing,
// blocked cookies) — they must never shadow a newer code, lock or
// attempt count written by another tab of the same device. A write is
// verified by reading it back; the first failure marks storage as
// broken for this session and memory takes over cleanly. Other tabs
// are heard through the `storage` event (`subscribeScreenLock`), so a
// code created/changed/reset on one screen is seen by the collective
// screen, the locked home and the settings panel without a reload —
// the code itself is still never displayed on a public screen.

const KEY = "lg-collective-pin";
const LOCK_KEY = "lg-collective-lock";
const ATTEMPTS_KEY = "lg-collective-pin-attempts";
const PROBE_KEY = "lg-collective-storage-probe";

let memoryPin: string | null = null;
let memoryLock: number | null = null;
let memoryAttempts: { failures: number; lockedUntil: number } = { failures: 0, lockedUntil: 0 };
let storageBroken = false;

/** Read one key from localStorage. Returns `undefined` when storage is
 *  unusable (throws / already known broken): the caller then falls
 *  back to its in-memory copy. A stored absence is `null`, which is a
 *  real answer — e.g. a code deleted by another tab. */
function readStored(key: string): string | null | undefined {
  if (storageBroken) return undefined;
  try {
    return window.localStorage.getItem(key);
  } catch {
    storageBroken = true;
    return undefined;
  }
}

/** Write (or remove, with `null`) one key and verify by reading back:
 *  some private modes accept `setItem` and silently drop the value.
 *  Any failure marks storage broken; memory covers the session. */
function writeStored(key: string, value: string | null): void {
  if (storageBroken) return;
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
    if (window.localStorage.getItem(key) !== value) storageBroken = true;
  } catch {
    storageBroken = true;
  }
}

/** Can this device remember the code across a reload/close? False in
 *  private browsing where storage is refused: the code then only
 *  covers this session, and the narrator is told so when defining it
 *  (the one case where a message is indispensable — otherwise closing
 *  the app would silently drop the lock). */
export function screenLockStorageAvailable(): boolean {
  if (storageBroken) return false;
  try {
    window.localStorage.setItem(PROBE_KEY, "1");
    const ok = window.localStorage.getItem(PROBE_KEY) === "1";
    window.localStorage.removeItem(PROBE_KEY);
    if (!ok) storageBroken = true;
    return ok;
  } catch {
    storageBroken = true;
    return false;
  }
}

/** Is the current code actually persisted (survives a reload)? */
export function isScreenPinPersisted(): boolean {
  const pin = getScreenPin();
  if (pin === null || storageBroken) return false;
  return readStored(KEY) === pin;
}

/** Hear code / lock / attempt changes made by another tab (or window)
 *  of this device. The callback receives no value — readers re-read
 *  through the getters, so the code never transits an event payload
 *  that a public screen might render. Returns an unsubscribe. */
export function subscribeScreenLock(onChange: () => void): () => void {
  const handler = (e: StorageEvent) => {
    if (e.key === null || e.key === KEY || e.key === LOCK_KEY || e.key === ATTEMPTS_KEY) {
      onChange();
    }
  };
  try {
    window.addEventListener("storage", handler);
  } catch {
    return () => {};
  }
  return () => {
    try {
      window.removeEventListener("storage", handler);
    } catch {
      // Rien à faire.
    }
  };
}

export function getScreenPin(): string | null {
  const stored = readStored(KEY);
  if (stored !== undefined) {
    memoryPin = stored;
    return stored;
  }
  return memoryPin;
}

export function setScreenPin(pin: string | null): void {
  memoryPin = pin;
  writeStored(KEY, pin);
}

/** The game this device was left showing as a collective screen, if any. */
export function getCollectiveLockGameId(): number | null {
  const stored = readStored(LOCK_KEY);
  if (stored !== undefined) {
    const parsed = stored ? Number.parseInt(stored, 10) : Number.NaN;
    memoryLock = Number.isFinite(parsed) ? parsed : null;
    return memoryLock;
  }
  return memoryLock;
}

export function setCollectiveLockGameId(id: number | null): void {
  memoryLock = id;
  writeStored(LOCK_KEY, id === null ? null : String(id));
}

function readAttempts(): { failures: number; lockedUntil: number } {
  const stored = readStored(ATTEMPTS_KEY);
  if (stored !== undefined) {
    if (stored === null) {
      memoryAttempts = { failures: 0, lockedUntil: 0 };
      return memoryAttempts;
    }
    try {
      const parsed = JSON.parse(stored) as { failures?: number; lockedUntil?: number };
      memoryAttempts = {
        failures: typeof parsed.failures === "number" ? parsed.failures : 0,
        lockedUntil: typeof parsed.lockedUntil === "number" ? parsed.lockedUntil : 0,
      };
      return memoryAttempts;
    } catch {
      return memoryAttempts;
    }
  }
  return memoryAttempts;
}

function writeAttempts(value: { failures: number; lockedUntil: number }): void {
  memoryAttempts = value;
  writeStored(ATTEMPTS_KEY, JSON.stringify(value));
}

/** Milliseconds to wait before the code pad accepts another try (0 = free). */
export function pinLockRemainingMs(now: number = Date.now()): number {
  return Math.max(0, readAttempts().lockedUntil - now);
}

/** Records a wrong code: from the third failure, a growing wait applies. */
export function recordPinFailure(now: number = Date.now()): number {
  const failures = readAttempts().failures + 1;
  const waitMs = failures < 3 ? 0 : Math.min(5 * 60_000, 30_000 * 2 ** (failures - 3));
  writeAttempts({ failures, lockedUntil: waitMs > 0 ? now + waitMs : 0 });
  return waitMs;
}

/** A correct code (or a freshly defined one) clears the failure count. */
export function clearPinFailures(): void {
  writeAttempts({ failures: 0, lockedUntil: 0 });
}
