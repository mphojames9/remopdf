import { useCallback, useEffect, useRef, useState } from 'react';
import { getToken } from '../api/auth';
import {
  clearNotifications,
  dismissNotification,
  getNotifications,
  getUnreadCount,
  markAllNotificationsRead,
  markNotificationRead,
} from '../api/notifications';

/*
  Everything a notification list needs, shared by the bell in the navbar (components/NotificationBell.jsx) and the
  account menu on the Resume builder (pages/ResumeBuilder.jsx), so they behave the same.

  useNotifications(enabled)   `enabled` is true while someone is signed in.

  - `unread` is kept fresh by asking GET /api/notifications/unread-count about once a minute while the tab is showing,
    and again when the person comes back to the tab. A failed check (offline, the server is waking up) is ignored.
  - `items` stays null until `load()` is called. Call it when the list is opened; it reads the newest 20.
  - markRead, dismiss, readAll and clearAll change the screen first and the server second. If the server says no, the
    screen goes back to how it was and the badge is asked for again.
  - Notifications are deleted by the server 30 days after they were sent, so nothing here has to do that.
*/

const POLL_MS = 60 * 1000;
const newestFirst = (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();

export default function useNotifications(enabled) {
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState(null); // null = not loaded yet
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  // Signing out empties everything, so the next person never sees the last person's notifications.
  const [wasEnabled, setWasEnabled] = useState(enabled);
  if (wasEnabled !== enabled) {
    setWasEnabled(enabled);
    if (!enabled) {
      setUnread(0);
      setItems(null);
      setError('');
      setLoading(false);
    }
  }

  const refreshCount = useCallback(() => {
    if (!getToken()) return Promise.resolve();
    return getUnreadCount()
      .then(({ unread: count }) => setUnread(Number(count) || 0))
      .catch(() => {
        /* try again next time */
      });
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    refreshCount();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') refreshCount();
    }, POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && refreshCount();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', refreshCount);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', refreshCount);
    };
  }, [enabled, refreshCount]);

  // The list. Only the newest request may fill it.
  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const data = await getNotifications({ limit: 20 });
      if (id !== requestId.current) return;
      setItems(data.items);
      setUnread(data.unread);
    } catch (err) {
      if (id === requestId.current) setError(err.message);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);

  const patch = (id, change) => setItems((current) => (current ? current.map((n) => (n.id === id ? { ...n, ...change } : n)) : current));

  const markRead = (item) => {
    if (item.read) return;
    patch(item.id, { read: true });
    setUnread((n) => Math.max(0, n - 1));
    markNotificationRead(item.id)
      .then((r) => setUnread(r.unread))
      .catch(() => {
        patch(item.id, { read: false });
        refreshCount();
      });
  };

  // Delete one. It goes from the screen at once; if the server cannot do it, it comes back in its place.
  const dismiss = (item) => {
    setItems((current) => (current ? current.filter((n) => n.id !== item.id) : current));
    if (!item.read) setUnread((n) => Math.max(0, n - 1));
    dismissNotification(item.id)
      .then((r) => setUnread(r.unread))
      .catch(() => {
        setItems((current) => (current && !current.some((n) => n.id === item.id) ? [...current, item].sort(newestFirst) : current));
        refreshCount();
      });
  };

  const readAll = () => {
    const before = items;
    setItems((current) => (current ? current.map((n) => ({ ...n, read: true })) : current));
    setUnread(0);
    markAllNotificationsRead().catch(() => {
      setItems(before);
      refreshCount();
    });
  };

  // Delete all of them. On failure the list is put back and the badge is asked for again.
  const clearAll = () => {
    const before = items;
    setItems([]);
    setUnread(0);
    clearNotifications().catch(() => {
      setItems(before);
      refreshCount();
    });
  };

  return { unread, items, loading, error, load, refreshCount, markRead, dismiss, readAll, clearAll };
}
