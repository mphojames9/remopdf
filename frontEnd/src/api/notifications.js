import { getToken } from './auth';

// Same address auth.js uses: the accounts server on Render (override with VITE_ACCOUNTS_URL for local development).
const API_URL = String(import.meta.env?.VITE_ACCOUNTS_URL || 'https://remopdf-server.onrender.com').replace(/\/+$/, '');

export class NotificationApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'NotificationApiError';
    // 0 = the server could not be reached, 401 = not signed in (or the session ended).
    this.status = status;
  }
}

async function request(method, path, body) {
  const token = getToken();
  if (!token) throw new NotificationApiError('Please sign in to continue.', 401);

  let res;
  try {
    res = await fetch(`${API_URL}/api/notifications${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new NotificationApiError('Cannot reach the server. Check your connection and try again.', 0);
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON response */
  }
  if (!res.ok) throw new NotificationApiError((data && data.message) || 'Something went wrong. Please try again.', res.status);
  return data;
}

/** How many notifications the signed-in person has not read yet: { unread }. Cheap, so the bell asks about once a minute. */
export const getUnreadCount = () => request('GET', '/unread-count');

/** Newest first: { items: [{ id, title, message, tone: 'info' | 'success' | 'warning', link, read, createdAt }], unread, total, page, pages, limit } */
export const getNotifications = ({ page = 1, limit = 20 } = {}) => request('GET', `?page=${page}&limit=${limit}`);

/** Marks one as read. Resolves to { ok, unread }. */
export const markNotificationRead = (id) => request('POST', `/${encodeURIComponent(id)}/read`);

/** Marks everything as read. Resolves to { ok, unread: 0 }. */
export const markAllNotificationsRead = () => request('POST', '/read-all');

/** Deletes one from the person's list. Resolves to { ok, unread }. */
export const dismissNotification = (id) => request('DELETE', `/${encodeURIComponent(id)}`);

/** Deletes every notification in the person's list. Resolves to { ok, removed, unread: 0 }. */
export const clearNotifications = () => request('DELETE', '');
