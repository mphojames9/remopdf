// Talks to the accounts server (server/ folder), hosted on Render. To point at a local server while developing, set
// VITE_ACCOUNTS_URL=http://localhost:5000 in your front-end .env. VITE_API_URL is NOT used here: it belongs to the AI backend.
const API_URL = String(import.meta.env?.VITE_ACCOUNTS_URL || 'https://remopdf-server.onrender.com').replace(/\/+$/, '');

const TOKEN_KEY = 'remopdf:authToken';
const USER_KEY = 'remopdf:authUser';

// A sign-in is kept in localStorage (it lasts until the person signs out). sessionStorage is still cleared too, in case
// an older version of the app left a sign-in there.
const stores = () => [window.localStorage, window.sessionStorage];

const saveSession = ({ token, user }, remember = true) => {
  try {
    wipeSession();
    const store = remember ? window.localStorage : window.sessionStorage;
    store.setItem(TOKEN_KEY, token);
    store.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    /* Storage can be blocked (private mode). The account still exists; the person just has to sign in again later. */
  }
  announce();
};

// Tells the rest of the page that someone signed in or out (the notification bell listens, see components/NotificationBell.jsx).
export const AUTH_EVENT = 'remopdf:auth';
const announce = () => {
  try {
    window.dispatchEvent(new Event(AUTH_EVENT));
  } catch {
    /* no window (tests, server rendering) */
  }
};

const wipeSession = () => {
  stores().forEach((store) => {
    try {
      store.removeItem(TOKEN_KEY);
      store.removeItem(USER_KEY);
    } catch {
      /* ignore */
    }
  });
};

const clearSession = () => {
  wipeSession();
  announce();
};

async function post(path, body) {
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Cannot reach the server. Check your connection and try again.');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON response */
  }
  if (!res.ok) throw new Error((data && data.message) || 'Something went wrong. Please try again.');
  return data;
}

/**
 * Render's free plan puts the accounts server to sleep after a while. The first request afterwards either fails
 * (the browser sees "Cannot reach the server") or takes up to a minute. This calls the health check until the
 * server answers, so sign-up is only sent once it is awake. Resolves true when awake, false after timeoutMs.
 * onSlow (optional) is called once if the server has not answered within 3 seconds. Never throws.
 */
export async function wakeServer({ timeoutMs = 75000, retryMs = 3000, onSlow } = {}) {
  const started = Date.now();
  const slowTimer = onSlow ? setTimeout(onSlow, 3000) : null;
  try {
    while (Date.now() - started < timeoutMs) {
      const controller = new AbortController();
      const abortTimer = setTimeout(() => controller.abort(), 15000);
      try {
        const res = await fetch(`${API_URL}/api/health`, { signal: controller.signal, cache: 'no-store' });
        if (res.ok) return true;
      } catch {
        /* still asleep: try again */
      } finally {
        clearTimeout(abortTimer);
      }
      await new Promise((resolve) => setTimeout(resolve, retryMs));
    }
    return false;
  } finally {
    if (slowTimer) clearTimeout(slowTimer);
  }
}

/**
 * Signs in with Google. idToken is the Firebase ID token from api/googleAuth.js (getGoogleIdToken); the server checks it,
 * takes the Gmail address from it, creates the account the first time and signs the person in. Throws an Error with a
 * readable message (for example when the address is not a Gmail address).
 * The sign-in is kept in localStorage, so it lasts until the person signs out or it expires after 30 days.
 */
export async function loginWithGoogle(idToken) {
  const data = await post('/api/auth/google', { idToken });
  saveSession(data, true);
  return data.user;
}

export const getToken = () => {
  try {
    return window.localStorage.getItem(TOKEN_KEY) || window.sessionStorage.getItem(TOKEN_KEY) || null;
  } catch {
    return null;
  }
};

export const getCurrentUser = () => {
  try {
    const raw = window.localStorage.getItem(USER_KEY) || window.sessionStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

/**
 * Asks the server who the saved token belongs to, so the name shown is current and an expired
 * sign-in is cleared. Offline or a server hiccup keeps the saved name instead of signing the person out.
 */
export async function refreshUser() {
  const token = getToken();
  if (!token) return null;
  let res;
  try {
    res = await fetch(`${API_URL}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
  } catch {
    return getCurrentUser();
  }
  if (res.status === 401) {
    clearSession();
    return null;
  }
  if (!res.ok) return getCurrentUser();
  try {
    const { user } = await res.json();
    // Update the saved copy in whichever store holds the sign-in.
    const store = window.localStorage.getItem(TOKEN_KEY) ? window.localStorage : window.sessionStorage;
    store.setItem(USER_KEY, JSON.stringify(user));
    return user;
  } catch {
    return getCurrentUser();
  }
}

export const signOut = clearSession;
