/*
  The notification messages themselves: an error with "Try again", a loading skeleton, the empty state, or the list.
  Each message can be opened (it is marked read and goes to its link, if it has one) and deleted with the × button.

  Used by the bell in the navbar (NotificationBell.jsx) and by the account menu on the Resume builder (ResumeBuilder.jsx).
  The state comes from hooks/useNotifications.js. `dense` is the tighter version for the account menu.
*/

const PATHS = {
  bell: ['M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9Z', 'M10 19a2 2 0 0 0 4 0'],
  info: ['M12 8h.01', 'M11 12h1v5h1', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z'],
  success: ['m8.5 12.5 2.5 2.5 4.5-5', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z'],
  warning: ['M12 9v4', 'M12 17h.01', 'M10.3 4.3 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0Z'],
  close: ['M6 6l12 12M18 6 6 18'],
  check: ['m5 12.5 4.5 4.5L19 7.5'],
  trash: ['M4 7h16', 'M10 11v6', 'M14 11v6', 'M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12', 'M9 7V4h6v3'],
  chevron: ['m6 9 6 6 6-6'],
};

export function Icon({ name, className = 'h-5 w-5' }) {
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

export default function NotificationList({ items, loading, error, onRetry, onOpen, onDismiss, dense = false }) {
  const pad = dense ? 'px-3 py-3 pr-10' : 'px-5 py-4 pr-11';
  const iconBox = dense ? 'h-8 w-8' : 'h-9 w-9';

  if (error) {
    return (
      <div className="px-5 py-8 text-center">
        <p className="text-sm text-[#0e1726]/70">{error}</p>
        <button type="button" onClick={onRetry} className="mt-3 rounded-full bg-[#0e1726] px-4 py-2 text-xs font-medium text-white hover:bg-[#1f2e49]">
          Try again
        </button>
      </div>
    );
  }

  if (items === null && loading) {
    return (
      <ul aria-hidden="true" className="divide-y divide-[#0e1726]/[0.07]">
        {[0, 1, 2].map((n) => (
          <li key={n} className={`flex gap-3 ${dense ? 'px-3 py-3' : 'px-5 py-4'}`}>
            <div className={`${iconBox} shrink-0 animate-pulse rounded-full bg-[#0e1726]/[0.07]`} />
            <div className="flex-1 space-y-2 pt-1">
              <div className="h-3 w-2/5 animate-pulse rounded bg-[#0e1726]/[0.07]" />
              <div className="h-3 w-4/5 animate-pulse rounded bg-[#0e1726]/[0.05]" />
            </div>
          </li>
        ))}
      </ul>
    );
  }

  if (items && items.length === 0) {
    return (
      <div className={`flex flex-col items-center px-6 text-center ${dense ? 'py-8' : 'py-12'}`}>
        <span className="mb-3 grid h-12 w-12 place-items-center rounded-full bg-[#0e1726]/[0.06] text-[#0e1726]/60">
          <Icon name="bell" className="h-6 w-6" />
        </span>
        <p className="text-sm font-medium text-[#0e1726]">You are all caught up</p>
        <p className="mt-1 text-xs text-[#0e1726]/60">News and updates from RemoPDF will show up here.</p>
      </div>
    );
  }

  if (!items) return null;

  return (
    <ul className="divide-y divide-[#0e1726]/[0.07]">
      {items.map((item) => (
        <li key={item.id} className={`group relative ${item.read ? '' : 'bg-[#d9856b]/[0.07]'}`}>
          <button type="button" onClick={() => onOpen(item)} className={`flex w-full gap-3 text-left transition-colors hover:bg-[#0e1726]/[0.04] focus-visible:bg-[#0e1726]/[0.04] focus-visible:outline-none ${pad}`}>
            <span className={`mt-0.5 grid ${iconBox} shrink-0 place-items-center rounded-full ${TONE_STYLE[item.tone] || TONE_STYLE.info}`}>
              <Icon name={PATHS[item.tone] ? item.tone : 'info'} className="h-[1.15rem] w-[1.15rem]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-start gap-2">
                <span className={`min-w-0 flex-1 break-words text-sm leading-snug text-[#0e1726] ${item.read ? 'font-medium' : 'font-semibold'}`}>{item.title}</span>
                {!item.read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#d9856b]" aria-label="Unread" />}
              </span>
              <span className="mt-1 block whitespace-pre-line break-words text-[0.8125rem] leading-relaxed text-[#0e1726]/70">{item.message}</span>
              <span className="mt-1.5 block text-[11px] text-[#0e1726]/45">{timeAgo(item.createdAt)}</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => onDismiss(item)}
            aria-label={`Delete "${item.title}"`}
            title="Delete"
            className="absolute right-2 top-2.5 grid h-7 w-7 place-items-center rounded-full text-[#0e1726]/40 transition-colors hover:bg-[#0e1726]/[0.08] hover:text-[#0e1726] focus-visible:text-[#0e1726]"
          >
            <Icon name="close" className="h-3.5 w-3.5" />
          </button>
        </li>
      ))}
    </ul>
  );
}
