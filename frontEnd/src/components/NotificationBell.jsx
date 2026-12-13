import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { AUTH_EVENT, getToken } from '../api/auth';
import useNotifications from '../hooks/useNotifications';
import NotificationList, { Icon, NotificationScroll } from './NotificationList';

/*
  The notification bell in the navbar. Only people who are signed in see it.

  - The badge number, the messages and every change to them (read, delete, clear all) come from
    hooks/useNotifications.js. The Resume builder shows the same messages inside its account menu.
  - Opening the bell reads the latest 20 notifications. Each is a drop-down row: tapping it opens the full message and
    marks it read, and a message with a link has an "Open" button inside. The × on each message deletes it; "Clear all"
    deletes every one.
  - Notifications are sent from the admin panel (/admin) to one person or a group (server/routes/adminNotifications.js).
    The server deletes each one 30 days after it was sent.

  The panel is drawn in a portal on <body>: the navbar uses backdrop-filter, which would otherwise trap a fixed panel
  inside the navbar's own box.
*/

export default function NotificationBell() {
  const navigate = useNavigate();
  const [signedIn, setSignedIn] = useState(() => Boolean(getToken()));
  const [open, setOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [place, setPlace] = useState({ top: 0, right: 12 });
  const buttonRef = useRef(null);
  const panelRef = useRef(null);
  const { unread, items, loading, error, load, markRead, dismiss, readAll, clearAll } = useNotifications(signedIn);

  // Follows sign-in and sign-out (api/auth.js announces them), including in another tab.
  useEffect(() => {
    const sync = () => {
      const now = Boolean(getToken());
      setSignedIn(now);
      if (!now) {
        setOpen(false);
        setConfirmClear(false);
      }
    };
    window.addEventListener(AUTH_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(AUTH_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  // The list is read each time the panel opens, so it is always current.
  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const close = useCallback(() => {
    setOpen(false);
    setConfirmClear(false);
  }, []);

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
    const onKey = (e) => {
      if (e.key === 'Escape') {
        close();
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
  }, [open, close]);

  const openItem = (item) => {
    markRead(item);
    if (!item.link) return;
    close();
    if (item.link.startsWith('/')) navigate(item.link);
    else window.open(item.link, '_blank', 'noopener,noreferrer');
  };

  if (!signedIn) return null;

  const label = unread > 0 ? `Notifications, ${unread} unread` : 'Notifications';
  const hasItems = Boolean(items && items.length > 0);
  const actionClass =
    'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-[#0e1726]/70 transition-colors hover:bg-[#0e1726]/[0.06] hover:text-[#0e1726] disabled:pointer-events-none disabled:opacity-40';

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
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
            <div className="flex items-center justify-between gap-2 border-b border-[#0e1726]/10 px-5 py-3.5">
              <h2 className="text-[0.95rem] font-semibold">Notifications</h2>
              <div className="flex items-center gap-1">
                <button type="button" onClick={readAll} disabled={unread === 0} className={actionClass}>
                  <Icon name="check" className="h-3.5 w-3.5" />
                  Mark all read
                </button>
                {confirmClear ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        clearAll();
                        setConfirmClear(false);
                      }}
                      className="rounded-full bg-[#0e1726] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#1f2e49]"
                    >
                      Delete all
                    </button>
                    <button type="button" onClick={() => setConfirmClear(false)} className={actionClass}>
                      Cancel
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => setConfirmClear(true)} disabled={!hasItems} className={actionClass}>
                    <Icon name="trash" className="h-3.5 w-3.5" />
                    Clear all
                  </button>
                )}
              </div>
            </div>

            <NotificationScroll className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <NotificationList items={items} loading={loading} error={error} onRetry={load} onRead={markRead} onOpen={openItem} onDismiss={dismiss} />
            </NotificationScroll>

            {hasItems && <p className="border-t border-[#0e1726]/10 px-5 py-2.5 text-[11px] text-[#0e1726]/50">Messages are deleted automatically after 30 days.</p>}
          </div>,
          document.body
        )}
    </>
  );
}
