// Which "real e-mails are on" notices this browser has dismissed. No imports on
// purpose: the test setup loads it before every test file, so it must not pull
// in modules those files mock.

/** Where the notice shows: the signed-in app, the registration form, the participant's code screen. */
export type RealEmailNoticePlace = 'app' | 'register' | 'assess';

const PLACES: readonly RealEmailNoticePlace[] = ['app', 'register', 'assess'];

/** Bump to show the notice again to everyone who dismissed it. */
const VERSION = 'v1';

export const realEmailNoticeKey = (place: RealEmailNoticePlace) => `csq.realEmailNotice.${place}.${VERSION}`;

/** Remembered for this page's lifetime when storage is blocked or missing. */
const memory = new Set<string>();

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function hasSeenRealEmailNotice(place: RealEmailNoticePlace): boolean {
  const key = realEmailNoticeKey(place);
  if (memory.has(key)) return true;
  try {
    return storage()?.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function rememberRealEmailNotice(place: RealEmailNoticePlace): void {
  const key = realEmailNoticeKey(place);
  memory.add(key);
  try {
    storage()?.setItem(key, '1');
  } catch {
    // Storage blocked (private mode): remembered until the page reloads.
  }
}

/** Marks every notice as seen; the test setup calls it so other tests never meet the popup. */
export function dismissRealEmailNotices(): void {
  for (const place of PLACES) rememberRealEmailNotice(place);
}

/** Forgets every dismissal (the notice's own tests). */
export function resetRealEmailNotices(): void {
  for (const place of PLACES) {
    const key = realEmailNoticeKey(place);
    memory.delete(key);
    try {
      storage()?.removeItem(key);
    } catch {
      // Nothing stored.
    }
  }
}
