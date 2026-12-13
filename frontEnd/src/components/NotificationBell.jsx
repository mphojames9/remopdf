import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { AUTH_EVENT, getToken } from '../api/auth';
import {
  dismissNotification,
  getNotifications,
  getUnreadCount,
  markAllNotificationsRead,
  markNotificationRead,
} from '../api/notifications';

/*
  The notification bell in the navbar. Only people who are signed in see it.

  - The badge number comes from GET /api/notifications/unread-count, asked about once a minute while the tab is
    showing, and again whenever the person comes back to the tab.
  - Opening the bell reads the latest 20 notifications. Clicking one marks it read and, if it has a link, goes there.
  - Notifications are sent from the admin panel (/admin) to one person or a group (server/routes/adminNotifications.js).

  The panel is drawn in a portal on <body>: the navbar uses backdrop-filter, which would otherwise trap a fixed panel
  inside the navbar's own box.
*/

const POLL_MS = 60 * 1000;

const PATHS = {
  bell: ['M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9Z', 'M10 19a2 2 0 0 0 4 0'],
  info: ['M12 8h.01', 'M11 12h1v5h1', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z'],
  success: ['m8.5 12.5 2.5 2.5 4.5-5', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z'],
  warning: ['M12 9v4', 'M12 17h.01', 'M10.3 4.3 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0Z'],
  close: ['M6 6l12 12M18 6 6 18'],
  check: ['m5 12.5 4.5 4.5L19 7.5'],
};

function Icon({ name, className = 'h-5 w-5' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

const TONE_STYLE = {
  info: 'bg-[#0e1726]/[0.06] text-[#0e1726]',
  success: 'bg-emerald-100 text-emerald-700',
  warning: 'bg-amber-100 text-amber-700',
};

function timeAgo(value) {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return 'Just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  return new Date(value).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function NotificationBell() {
  const navigate = useNavigate();
  const [signedIn, setSignedIn] = useState(() => Boolean(getToken()));
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState(null); // null = not loaded yet
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [place, setPlace] = useState({ top: 0, right: 12 });
  const buttonRef = useRef(null);
  const panelRef = useRef(null);
  const requestId = useRef(0);

  // Follows sign-in and sign-out (api/auth.js announces them), including in another tab.
  useEffect(() => {
    const sync = () => {
      const now = Boolean(getToken());
      setSignedIn(now);
      if (!now) {
        setUnread(0);
        setItems(null);
        setOpen(false);
      }
    };
    window.addEventListener(AUTH_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(AUTH_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  // The badge. A failed check (offline, the server is waking up) is ignored; the next one tries again.
  const refreshCount = useCallback(async () => {
    if (!getToken()) return;
    try {
      const { unread: count } = await getUnreadCount();
      setUnread(Number(count) || 0);
    } catch {
      /* try again next time */
    }
  }, []);

  useEffect(() => {
    if (!signedIn) return undefined;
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
  }, [signedIn, refreshCount]);

  // The list. Only the newest request may fill it.
  const loadList = useCallback(async () => {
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

  useEffect(() => {
    if (open) loadList();
  }, [open, loadList]);

  // Where the panel sits: under the bell, on a phone the full width of the screen.
  const measure = useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    // On a phone (below Tailwind's sm breakpoint) the panel spans the screen; on larger screens it hangs under the bell.
    const narrow = window.innerWidth < 640;
    setPlace({ top: Math.round(rect.bottom + 10), right: narrow ? 12 : Math.max(12, Math.round(window.innerWidth - rect.right)) });
  }, []);

  useLayoutEffect(() => {
    if (!open) return undefined;
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open, measure]);

  // Closes on Escape, on a click elsewhere, and when the page behind scrolls (the navbar slides away with it).
  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpen(false);
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onPointer = (e) => {
      if (panelRef.current?.contains(e.target) || buttonRef.current?.contains(e.target)) return;
      close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    window.addEventListener('scroll', close, { passive: true });
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('scroll', close);
    };
  }, [open]);

  const patch = (id, change) => setItems((current) => (current ? current.map((n) => (n.id === id ? { ...n, ...change } : n)) : current));

  const openItem = async (item) => {
    if (!item.read) {
      patch(item.id, { read: true });
      setUnread((n) => Math.max(0, n - 1));
      markNotificationRead(item.id)
        .then((r) => setUnread(r.unread))
        .catch(() => {
          patch(item.id, { read: false });
          refreshCount();
        });
    }
    if (!item.link) return;
    setOpen(false);
    if (item.link.startsWith('/')) navigate(item.link);
    else window.open(item.link, '_blank', 'noopener,noreferrer');
  };

  const dismiss = (item) => {
    const before = items;
    setItems((current) => current.filter((n) => n.id !== item.id));
    if (!item.read) setUnread((n) => Math.max(0, n - 1));
    dismissNotification(item.id)
      .then((r) => setUnread(r.unread))
      .catch(() => {
        setItems(before);
        refreshCount();
      });
  };

  const readAll = () => {
    const before = items;
    setItems((current) => current.map((n) => ({ ...n, read: true })));
    setUnread(0);
    markAllNotificationsRead().catch(() => {
      setItems(before);
      refreshCount();
    });
  };

  if (!signedIn) return null;

  const label = unread > 0 ? `Notifications, ${unread} unread` : 'Notifications';

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="relative inline-flex h-10 w-10 items-center justify-center rounded-full text-[#0e1726] transition-colors hover:bg-[#0e1726]/[0.07] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e1726]"
      >
        <Icon name="bell" />
        {unread > 0 && (
          <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-full bg-[#d9856b] px-1 text-[10px] font-semibold leading-none text-[#0e1726] ring-2 ring-white">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Notifications"
            style={{ top: place.top, right: place.right }}
            className="fixed left-3 z-[70] flex max-h-[min(34rem,calc(100dvh-6rem))] flex-col overflow-hidden rounded-3xl bg-white text-[#0e1726] shadow-[0_24px_60px_-18px_rgba(14,23,38,0.45)] ring-1 ring-[#0e1726]/10 sm:left-auto sm:w-[23rem]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#0e1726]/10 px-5 py-3.5">
              <h2 className="text-[0.95rem] font-semibold">Notifications</h2>
              <button
                type="button"
                onClick={readAll}
                disabled={unread === 0}
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-[#0e1726]/70 transition-colors hover:bg-[#0e1726]/[0.06] hover:text-[#0e1726] disabled:pointer-events-none disabled:opacity-40"
              >
                <Icon name="check" className="h-3.5 w-3.5" />
                Mark all read
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {error && (
                <div className="px-5 py-8 text-center">
                  <p className="text-sm text-[#0e1726]/70">{error}</p>
                  <button type="button" onClick={loadList} className="mt-3 rounded-full bg-[#0e1726] px-4 py-2 text-xs font-medium text-white hover:bg-[#1f2e49]">
                    Try again
                  </button>
                </div>
              )}

              {!error && items === null && loading && (
                <ul aria-hidden="true" className="divide-y divide-[#0e1726]/[0.07]">
                  {[0, 1, 2].map((n) => (
                    <li key={n} className="flex gap-3 px-5 py-4">
                      <div className="h-9 w-9 shrink-0 animate-pulse rounded-full bg-[#0e1726]/[0.07]" />
                      <div className="flex-1 space-y-2 pt-1">
                        <div className="h-3 w-2/5 animate-pulse rounded bg-[#0e1726]/[0.07]" />
                        <div className="h-3 w-4/5 animate-pulse rounded bg-[#0e1726]/[0.05]" />
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {!error && items && items.length === 0 && (
                <div className="flex flex-col items-center px-6 py-12 text-center">
                  <span className="mb-3 grid h-12 w-12 place-items-center rounded-full bg-[#0e1726]/[0.06] text-[#0e1726]/60">
                    <Icon name="bell" className="h-6 w-6" />
                  </span>
                  <p className="text-sm font-medium">You are all caught up</p>
                  <p className="mt-1 text-xs text-[#0e1726]/60">News and updates from RemoPDF will show up here.</p>
                </div>
              )}

              {!error && items && items.length > 0 && (
                <ul className="divide-y divide-[#0e1726]/[0.07]">
                  {items.map((item) => (
                    <li key={item.id} className={`group relative ${item.read ? '' : 'bg-[#d9856b]/[0.07]'}`}>
                      <button type="button" onClick={() => openItem(item)} className="flex w-full gap-3 px-5 py-4 pr-11 text-left transition-colors hover:bg-[#0e1726]/[0.04] focus-visible:bg-[#0e1726]/[0.04] focus-visible:outline-none">
                        <span className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full ${TONE_STYLE[item.tone] || TONE_STYLE.info}`}>
                          <Icon name={PATHS[item.tone] ? item.tone : 'info'} className="h-[1.15rem] w-[1.15rem]" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start gap-2">
                            <span className={`min-w-0 flex-1 break-words text-sm leading-snug ${item.read ? 'font-medium' : 'font-semibold'}`}>{item.title}</span>
                            {!item.read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#d9856b]" aria-label="Unread" />}
                          </span>
                          <span className="mt-1 block whitespace-pre-line break-words text-[0.8125rem] leading-relaxed text-[#0e1726]/70">{item.message}</span>
                          <span className="mt-1.5 block text-[11px] text-[#0e1726]/45">{timeAgo(item.createdAt)}</span>
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => dismiss(item)}
                        aria-label={`Dismiss "${item.title}"`}
                        title="Dismiss"
                        className="absolute right-2.5 top-3 grid h-7 w-7 place-items-center rounded-full text-[#0e1726]/40 transition-colors hover:bg-[#0e1726]/[0.08] hover:text-[#0e1726] focus-visible:text-[#0e1726]"
                      >
                        <Icon name="close" className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
