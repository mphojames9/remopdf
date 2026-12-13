import { useCallback, useEffect, useRef, useState } from 'react';
import { countAudience, deleteNotification, listSentNotifications, listUsers, sendNotification } from '../../api/admin';
import { Alert, Avatar, Badge, ConfirmDialog, EmptyState, Skeleton, ago, authLost, buttonDark, buttonDanger, buttonLight, fieldLabel, fmtDateTime, fullName, inputClass, number } from './ui';

/*
  The Notifications screen: write a notification, choose who gets it (one person, or a group), check the preview, send.
  Below it is everything that was sent, with how many people have read it, and a button to delete a send.

  Sending goes to POST /api/admin/notifications (server/routes/adminNotifications.js). A group is worked out at the
  moment of sending, and suspended accounts are never included. People see the notification in the bell in the navbar and
  in the account menu on the Resume builder. Every notification is deleted automatically 30 days after it was sent.

  `prefill` ({ user, key }) opens the composer already addressed to one person: the Users panel's "Send a notification".
*/

const TITLE_MAX = 80;
const MESSAGE_MAX = 1000;

const GROUPS = [
  ['all', 'Everyone', 'Every active account', 'fa-users'],
  ['premium', 'Premium', 'Premium is running now', 'fa-crown'],
  ['free', 'Free', 'On the free plan', 'fa-user'],
  ['admin', 'Admins', 'People who run the panel', 'fa-user-shield'],
];
const GROUP_NAME = { all: 'Everyone', premium: 'Premium users', free: 'Free users', admin: 'Admins' };

const TONES = [
  ['info', 'Info', 'fa-circle-info'],
  ['success', 'Good news', 'fa-circle-check'],
  ['warning', 'Heads up', 'fa-triangle-exclamation'],
];
const TONE_STYLE = {
  info: 'bg-neutral-100 text-neutral-700 border-neutral-200',
  success: 'bg-emerald-100 text-emerald-700 border-emerald-200',
  warning: 'bg-amber-100 text-amber-700 border-amber-200',
};
const TONE_ICON = { info: 'fa-circle-info', success: 'fa-circle-check', warning: 'fa-triangle-exclamation' };

const people = (n) => `${number(n)} ${n === 1 ? 'person' : 'people'}`;
const Card = ({ className = '', children }) => <div className={`rounded-2xl border border-neutral-200 bg-white ${className}`}>{children}</div>;
const Counter = ({ value, max }) => <span className={`text-[11px] tabular-nums ${value >= max ? 'text-red-600' : 'text-neutral-400'}`}>{value}/{max}</span>;

/* ------------------------------ how it will look ------------------------------ */

function Preview({ tone, title, message, link }) {
  return (
    <div className="rounded-2xl border border-neutral-200 bg-neutral-50 p-4">
      <div className="flex gap-3">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border text-sm ${TONE_STYLE[tone]}`}>
          <i className={`fa-solid ${TONE_ICON[tone]}`} aria-hidden="true"></i>
        </span>
        <div className="min-w-0 flex-1">
          <p className={`break-words text-sm font-semibold leading-snug ${title ? 'text-neutral-900' : 'text-neutral-400'}`}>{title || 'Your title'}</p>
          <p className={`mt-1 whitespace-pre-line break-words text-[13px] leading-relaxed ${message ? 'text-neutral-600' : 'text-neutral-400'}`}>{message || 'Your message will show here.'}</p>
          <p className="mt-1.5 flex items-center gap-2 text-[11px] text-neutral-400">
            Just now
            {link && (
              <span className="inline-flex items-center gap-1 text-neutral-500">
                <i className="fa-solid fa-link text-[9px]" aria-hidden="true"></i>Opens {link.startsWith('/') ? `RemoPDF ${link}` : link}
              </span>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ choosing one person ------------------------------ */

function PersonPicker({ person, onPick, onClear, onAuthLost }) {
  const [text, setText] = useState('');
  const [results, setResults] = useState(null);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  const search = text.trim();
  const searching = search.length >= 2; // results are only shown while there is something to search for

  useEffect(() => {
    if (!searching) return undefined;
    const id = ++requestId.current;
    const timer = setTimeout(async () => {
      try {
        const data = await listUsers({ search, limit: 6, sort: 'name' });
        if (id !== requestId.current) return;
        setResults(data.items);
        setError('');
      } catch (err) {
        if (id !== requestId.current) return;
        if (authLost(err)) onAuthLost(err.status);
        else setError(err.message);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [search, searching, onAuthLost]);

  const shownResults = searching ? results : null;
  const shownError = searching ? error : '';

  if (person) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-neutral-300 bg-white p-3">
        <Avatar user={person} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-neutral-900">{fullName(person)}</p>
          <p className="truncate text-xs text-neutral-500">{person.email}</p>
        </div>
        <button type="button" onClick={onClear} className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900">
          Change
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="relative">
        <i className="fa-solid fa-magnifying-glass pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-xs text-neutral-400" aria-hidden="true"></i>
        <input className={`${inputClass} pl-10`} type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by name or email" aria-label="Search for a person" autoComplete="off" />
      </div>
      {shownError && <p className="mt-2 text-xs text-red-600">{shownError}</p>}
      {shownResults && shownResults.length === 0 && <p className="mt-2 text-xs text-neutral-500">Nobody matches “{search}”.</p>}
      {shownResults && shownResults.length > 0 && (
        <ul className="mt-2 divide-y divide-neutral-200 overflow-hidden rounded-xl border border-neutral-200 bg-white">
          {shownResults.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                disabled={u.disabled}
                onClick={() => onPick(u)}
                className="flex w-full items-center gap-3 p-3 text-left transition-colors hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Avatar user={u} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-neutral-900">{fullName(u)}</span>
                  <span className="block truncate text-xs text-neutral-500">{u.email}</span>
                </span>
                {u.disabled && <Badge tone="red">Suspended</Badge>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {!shownResults && !shownError && <p className="mt-2 text-xs text-neutral-500">Type at least two letters.</p>}
    </div>
  );
}

/* ------------------------------ choosing a group ------------------------------ */

function GroupPicker({ group, onChange, onAuthLost }) {
  const [counts, setCounts] = useState({});

  // The size of each group, so the admin knows what “Premium” means before pressing send.
  useEffect(() => {
    let alive = true;
    GROUPS.forEach(([value]) => {
      countAudience(value)
        .then((r) => alive && setCounts((c) => ({ ...c, [value]: r.count })))
        .catch((err) => {
          if (alive && authLost(err)) onAuthLost(err.status);
        });
    });
    return () => {
      alive = false;
    };
  }, [onAuthLost]);

  return (
    <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Group">
      {GROUPS.map(([value, label, hint, icon]) => {
        const active = group === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(value)}
            className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-colors ${active ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-neutral-300 bg-white text-neutral-800 hover:border-neutral-900'}`}
          >
            <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm ${active ? 'bg-white/20 text-white' : 'bg-neutral-100 text-neutral-600'}`}>
              <i className={`fa-solid ${icon}`} aria-hidden="true"></i>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{label}</span>
              <span className={`block truncate text-xs ${active ? 'text-white/70' : 'text-neutral-500'}`}>{hint}</span>
            </span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] tabular-nums ${active ? 'bg-white/20 text-white' : 'bg-neutral-100 text-neutral-600'}`}>{counts[value] === undefined ? '…' : number(counts[value])}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------ the composer ------------------------------ */

function Composer({ prefillUser, onSent, onAuthLost, notify }) {
  const [mode, setMode] = useState(prefillUser ? 'user' : 'group'); // 'user' | 'group'
  const [person, setPerson] = useState(prefillUser || null);
  const [group, setGroup] = useState('all');
  const [groupCount, setGroupCount] = useState(null);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [tone, setTone] = useState('info');
  const [link, setLink] = useState('');
  const [confirming, setConfirming] = useState(false);

  // How many people are in the chosen group right now, asked again when the confirmation opens.
  const loadCount = useCallback(async () => {
    try {
      const r = await countAudience(group);
      setGroupCount(r.count);
      return r.count;
    } catch (err) {
      if (authLost(err)) onAuthLost(err.status);
      return null;
    }
  }, [group, onAuthLost]);

  const cleanTitle = title.trim();
  const cleanMessage = message.trim();
  const cleanLinkText = link.trim();
  const linkOk = cleanLinkText === '' || /^\/(?!\/)\S*$/.test(cleanLinkText) || /^https:\/\/\S+\.\S+$/.test(cleanLinkText);
  const hasAudience = mode === 'user' ? Boolean(person) : true;
  const ready = Boolean(cleanTitle && cleanMessage && linkOk && hasAudience);

  const openConfirm = async () => {
    if (mode === 'group') setGroupCount(await loadCount());
    setConfirming(true);
  };

  const send = async () => {
    try {
      const audience = mode === 'user' ? { type: 'user', userId: person.id } : { type: 'group', group };
      const { notification } = await sendNotification({ audience, title: cleanTitle, message: cleanMessage, tone, link: cleanLinkText });
      setConfirming(false);
      setTitle('');
      setMessage('');
      setLink('');
      setTone('info');
      if (mode === 'user') setPerson(null);
      notify(`Sent to ${people(notification.recipients)}.`);
      onSent();
    } catch (err) {
      if (authLost(err)) {
        setConfirming(false);
        onAuthLost(err.status);
        return;
      }
      throw err; // ConfirmDialog shows the message and stays open
    }
  };

  const whoText = mode === 'user' ? (person ? fullName(person) : '') : GROUP_NAME[group];

  return (
    <Card className="p-5 sm:p-6">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
        <div className="space-y-6">
          {/* Who */}
          <section>
            <h2 className="mb-3 text-sm font-medium text-neutral-900">Send to</h2>
            <div className="mb-3 inline-flex rounded-xl border border-neutral-300 p-1" role="tablist" aria-label="Who to send to">
              {[
                ['group', 'A group', 'fa-users'],
                ['user', 'One person', 'fa-user'],
              ].map(([value, label, icon]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={mode === value}
                  onClick={() => setMode(value)}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm transition-colors ${mode === value ? 'bg-neutral-900 text-white' : 'text-neutral-600 hover:text-neutral-900'}`}
                >
                  <i className={`fa-solid ${icon} text-xs`} aria-hidden="true"></i>
                  {label}
                </button>
              ))}
            </div>
            {mode === 'user' ? (
              <PersonPicker person={person} onPick={setPerson} onClear={() => setPerson(null)} onAuthLost={onAuthLost} />
            ) : (
              <GroupPicker group={group} onChange={setGroup} onAuthLost={onAuthLost} />
            )}
          </section>

          {/* What */}
          <section className="space-y-4">
            <h2 className="text-sm font-medium text-neutral-900">Message</h2>
            <label className="block">
              <span className={`${fieldLabel} flex items-center justify-between`}>Title <Counter value={title.length} max={TITLE_MAX} /></span>
              <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={TITLE_MAX} placeholder="A short headline" />
            </label>
            <label className="block">
              <span className={`${fieldLabel} flex items-center justify-between`}>Message <Counter value={message.length} max={MESSAGE_MAX} /></span>
              <textarea className={`${inputClass} min-h-28 resize-y leading-relaxed`} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={MESSAGE_MAX} placeholder="What do you want them to know?" />
            </label>

            <div>
              <span className={fieldLabel}>Style</span>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Style">
                {TONES.map(([value, label, icon]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={tone === value}
                    onClick={() => setTone(value)}
                    className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm transition-colors ${tone === value ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-neutral-300 bg-white text-neutral-700 hover:border-neutral-900'}`}
                  >
                    <i className={`fa-solid ${icon} text-xs`} aria-hidden="true"></i>
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <label className="block">
              <span className={fieldLabel}>Link <span className="font-normal text-neutral-400">(optional)</span></span>
              <input className={`${inputClass} ${linkOk ? '' : 'border-red-400'}`} value={link} onChange={(e) => setLink(e.target.value)} maxLength={300} placeholder="/ResumeBuilder  or  https://…" inputMode="url" autoCapitalize="none" spellCheck={false} />
              <span className={`mt-1.5 block text-xs ${linkOk ? 'text-neutral-500' : 'text-red-600'}`}>
                {linkOk ? 'Where it takes people when they tap it. A page on RemoPDF starts with /, anywhere else must start with https://.' : 'Start with / for a page on RemoPDF, or https:// for another site.'}
              </span>
            </label>
          </section>
        </div>

        {/* Preview and send */}
        <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <h2 className="text-sm font-medium text-neutral-900">Preview</h2>
          <Preview tone={tone} title={cleanTitle} message={cleanMessage} link={linkOk ? cleanLinkText : ''} />
          <p className="text-xs leading-relaxed text-neutral-500">
            Shows in the bell at the top of RemoPDF and under Account on the Resume builder, for people who are signed in. Suspended accounts never get it. It is deleted automatically after 30 days, and you or the person can delete it sooner.
          </p>
          <button type="button" className={`${buttonDark} w-full py-3`} disabled={!ready} onClick={openConfirm}>
            <i className="fa-solid fa-paper-plane text-xs" aria-hidden="true"></i>
            {whoText ? `Send to ${whoText}` : 'Send notification'}
          </button>
        </aside>
      </div>

      {confirming && (
        <ConfirmDialog
          title={mode === 'user' ? 'Send this notification?' : `Send to ${GROUP_NAME[group].toLowerCase()}?`}
          icon="fa-paper-plane"
          confirmLabel={mode === 'group' && groupCount !== null ? `Send to ${people(groupCount)}` : 'Send'}
          busyLabel="Sending…"
          disabled={mode === 'group' && groupCount === 0}
          onConfirm={send}
          onCancel={() => setConfirming(false)}
        >
          <p>
            {mode === 'user' ? (
              <>This goes to <span className="font-medium text-neutral-900">{fullName(person)}</span> ({person.email}).</>
            ) : groupCount === null ? (
              <>This goes to <span className="font-medium text-neutral-900">{GROUP_NAME[group].toLowerCase()}</span>.</>
            ) : groupCount === 0 ? (
              <>Nobody is in this group right now, so there is nobody to send it to.</>
            ) : (
              <>This goes to <span className="font-medium text-neutral-900">{people(groupCount)}</span> ({GROUP_NAME[group].toLowerCase()}) as they are right now. People who join later will not get it.</>
            )}
          </p>
          <Preview tone={tone} title={cleanTitle} message={cleanMessage} link={cleanLinkText} />
          {mode === 'group' && <p className="text-xs text-neutral-500">You can delete it afterwards from the list below, but anyone who already read it has read it.</p>}
        </ConfirmDialog>
      )}
    </Card>
  );
}

/* ------------------------------ what was sent ------------------------------ */

function audienceLabel(audience) {
  if (audience.type === 'group') return GROUP_NAME[audience.group] || audience.group;
  return audience.user ? audience.user.name : 'Deleted account';
}

function SentRow({ item, onDelete }) {
  return (
    <li className="flex gap-3 p-4">
      <span className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full border text-sm ${TONE_STYLE[item.tone] || TONE_STYLE.info}`}>
        <i className={`fa-solid ${TONE_ICON[item.tone] || TONE_ICON.info}`} aria-hidden="true"></i>
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="min-w-0 break-words text-sm font-medium text-neutral-900">{item.title}</p>
          <Badge tone={item.audience.type === 'group' ? 'orange' : 'gray'}>
            <i className={`fa-solid ${item.audience.type === 'group' ? 'fa-users' : 'fa-user'} text-[9px]`} aria-hidden="true"></i>
            {audienceLabel(item.audience)}
          </Badge>
        </div>
        <p className="mt-1 line-clamp-2 whitespace-pre-line break-words text-[13px] leading-relaxed text-neutral-600">{item.message}</p>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-neutral-500">
          <span title={fmtDateTime(item.sentAt)}>{ago(item.sentAt)} · by {item.sentBy}</span>
          <span className="tabular-nums">{number(item.read)} of {number(item.recipients)} read</span>
          {item.link && (
            <span className="inline-flex items-center gap-1"><i className="fa-solid fa-link text-[9px]" aria-hidden="true"></i><span className="max-w-[12rem] truncate">{item.link}</span></span>
          )}
        </p>
      </div>
      <button type="button" onClick={() => onDelete(item)} className="h-fit shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium text-neutral-500 transition-colors hover:bg-red-50 hover:text-red-600" title="Delete it from everyone’s list" aria-label={`Delete "${item.title}"`}>
        <i className="fa-solid fa-trash-can mr-1.5 text-[11px]" aria-hidden="true"></i>Delete
      </button>
    </li>
  );
}

function SentList({ reloadKey, onAuthLost, notify }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(null);
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const result = await listSentNotifications({ page, limit: 8 });
      if (id === requestId.current) setData(result);
    } catch (err) {
      if (id !== requestId.current) return;
      if (authLost(err)) onAuthLost(err.status);
      else setError(err.message);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [page, onAuthLost]);

  // A new send goes to the top, so go back to the first page when one is made.
  const [seenKey, setSeenKey] = useState(reloadKey);
  if (seenKey !== reloadKey) {
    setSeenKey(reloadKey);
    setPage(1);
  }

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  const remove = async () => {
    try {
      const r = await deleteNotification(deleting.id);
      setDeleting(null);
      notify(`Deleted. Removed from ${people(r.removed)}.`);
      load();
    } catch (err) {
      if (authLost(err)) {
        setDeleting(null);
        onAuthLost(err.status);
        return;
      }
      throw err;
    }
  };

  const items = data?.items || [];

  return (
    <section className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium text-neutral-900">Sent{data ? ` (${number(data.total)})` : ''}</h2>
          <p className="text-xs text-neutral-500">Sent messages are deleted automatically after 30 days.</p>
        </div>
        <button type="button" onClick={load} aria-label="Refresh" className="grid h-9 w-9 place-items-center rounded-xl border border-neutral-300 bg-white text-neutral-700 transition-colors hover:border-neutral-900">
          <i className={`fa-solid fa-rotate-right text-sm ${loading ? 'animate-spin' : ''}`} aria-hidden="true"></i>
        </button>
      </div>

      {error && <Alert>{error}</Alert>}

      <Card className={`overflow-hidden transition-opacity ${loading && data ? 'opacity-60' : ''}`}>
        {!data && loading && (
          <div className="divide-y divide-neutral-200">
            {[0, 1, 2].map((n) => (
              <div key={n} className="flex gap-3 p-4">
                <Skeleton className="h-9 w-9 rounded-full" />
                <div className="flex-1 space-y-2"><Skeleton className="h-4 w-1/3" /><Skeleton className="h-3 w-4/5" /></div>
              </div>
            ))}
          </div>
        )}
        {data && items.length === 0 && <EmptyState icon="fa-bell" title="Nothing sent yet">Notifications you send will be listed here.</EmptyState>}
        {items.length > 0 && (
          <ul className="divide-y divide-neutral-200">
            {items.map((item) => (
              <SentRow key={item.id} item={item} onDelete={setDeleting} />
            ))}
          </ul>
        )}
      </Card>

      {data && data.pages > 1 && (
        <div className="flex items-center justify-between gap-3 text-sm text-neutral-600">
          <span>Page {data.page} of {data.pages}</span>
          <div className="flex gap-2">
            <button type="button" className={buttonLight} disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>Previous</button>
            <button type="button" className={buttonLight} disabled={page >= data.pages || loading} onClick={() => setPage((p) => p + 1)}>Next</button>
          </div>
        </div>
      )}

      {deleting && (
        <ConfirmDialog title="Delete this notification?" icon="fa-trash-can" iconTone="red" confirmLabel="Delete" busyLabel="Deleting…" confirmClass={buttonDanger} onConfirm={remove} onCancel={() => setDeleting(null)}>
          <p>
            “<span className="font-medium text-neutral-900">{deleting.title}</span>” will disappear from the list of everyone it was sent to ({audienceLabel(deleting.audience)}), whether they have read it or not.
          </p>
        </ConfirmDialog>
      )}
    </section>
  );
}

/* ------------------------------ the screen ------------------------------ */

export default function NotificationsView({ prefill, onAuthLost, notify }) {
  const [sentKey, setSentKey] = useState(0);

  return (
    <div className="space-y-6">
      <div className="adm-rise">
        <h1 className="text-3xl font-light tracking-tight text-neutral-900 sm:text-4xl">Notifications</h1>
        <p className="mt-1 text-sm text-neutral-500">Send a message to one person, or to a whole group. It shows in the bell at the top of RemoPDF and under Account on the Resume builder.</p>
      </div>

      <div className="adm-rise" style={{ animationDelay: '60ms' }}>
        {/* keyed, so opening it for a different person starts a fresh form */}
        <Composer key={prefill?.key || 0} prefillUser={prefill?.user || null} onSent={() => setSentKey((k) => k + 1)} onAuthLost={onAuthLost} notify={notify} />
      </div>

      <div className="adm-rise" style={{ animationDelay: '120ms' }}>
        <SentList reloadKey={sentKey} onAuthLost={onAuthLost} notify={notify} />
      </div>
    </div>
  );
}
