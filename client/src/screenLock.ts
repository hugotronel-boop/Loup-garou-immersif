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

const KEY = "lg-collective-pin";
let memoryPin: string | null = null;

export function getScreenPin(): string | null {
  if (memoryPin) return memoryPin;
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function setScreenPin(pin: string | null): void {
  memoryPin = pin;
  try {
    if (pin) window.localStorage.setItem(KEY, pin);
    else window.localStorage.removeItem(KEY);
  } catch {
    // Private mode: the in-memory copy above still covers this session.
  }
}

const LOCK_KEY = "lg-collective-lock";
let memoryLock: number | null = null;

/** The game this device was left showing as a collective screen, if any. */
export function getCollectiveLockGameId(): number | null {
  if (memoryLock !== null) return memoryLock;
  try {
    const raw = window.localStorage.getItem(LOCK_KEY);
    const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function setCollectiveLockGameId(id: number | null): void {
  memoryLock = id;
  try {
    if (id !== null) window.localStorage.setItem(LOCK_KEY, String(id));
    else window.localStorage.removeItem(LOCK_KEY);
  } catch {
    // Private mode: the in-memory copy above still covers this session.
  }
}

const ATTEMPTS_KEY = "lg-collective-pin-attempts";
let memoryAttempts: { failures: number; lockedUntil: number } = { failures: 0, lockedUntil: 0 };

function readAttempts(): { failures: number; lockedUntil: number } {
  try {
    const raw = window.localStorage.getItem(ATTEMPTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { failures?: number; lockedUntil?: number };
      return {
        failures: typeof parsed.failures === "number" ? parsed.failures : 0,
        lockedUntil: typeof parsed.lockedUntil === "number" ? parsed.lockedUntil : 0,
      };
    }
  } catch {
    // Private mode: the in-memory copy below still covers this session.
  }
  return memoryAttempts;
}

function writeAttempts(value: { failures: number; lockedUntil: number }): void {
  memoryAttempts = value;
  try {
    window.localStorage.setItem(ATTEMPTS_KEY, JSON.stringify(value));
  } catch {
    // Private mode: the in-memory copy above still covers this session.
  }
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
