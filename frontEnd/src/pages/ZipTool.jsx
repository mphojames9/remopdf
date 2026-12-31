import React, { useRef, useState, useCallback, useEffect } from 'react';
import { Link } from 'react-router-dom';
import JSZip from 'jszip';
import navLogo from '../assets/logo.webp';

/* ---------------------------------------------------------------------- *
 * PLATFORM DETECTION
 * The same component runs in a desktop browser and inside the Capacitor
 * WebView. Almost every file API behaves differently between the two, so
 * everything below branches on this instead of on screen size.
 * ---------------------------------------------------------------------- */
const isNative =
  typeof window !== 'undefined' &&
  (window.Capacitor?.isNativePlatform?.() === true ||
    /* older Capacitor builds */ !!window.Capacitor?.isNative);

const nativeFilesystem = () =>
  (typeof window !== 'undefined' && window.Capacitor?.Plugins?.Filesystem) || null;

// Phones must never take the folder routes. Chrome on Android (132+) does
// expose showDirectoryPicker, but it is unreliable there, so checking for the
// API alone is not enough. iPadOS reports itself as a Mac, hence the touch test.
const isMobile =
  typeof navigator !== 'undefined' &&
  (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

const supportsDirectoryPicker =
  !isNative && !isMobile && typeof window !== 'undefined' && 'showDirectoryPicker' in window;
const supportsFolderInput = !isNative;

// A phone cannot hold a 500MB archive in the WebView heap; the renderer
// process gets killed long before that.
const MAX_ZIP_MB = isNative ? 150 : 500;

const formatBytes = (bytes) => {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
};

/* ---------------------------------------------------------------------- *
 * FILE HELPERS
 * ---------------------------------------------------------------------- */

/** Base64 payload of a Blob, without the `data:...;base64,` prefix. */
const blobToBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
    reader.onerror = () => reject(reader.error || new Error('Could not read data'));
    reader.readAsDataURL(blob);
  });

/**
 * Android hands picked files over as content:// backed Blobs whose stream can
 * only be read ONCE. JSZip reads lazily, so passing the File straight to
 * zip.file() fails silently on the second touch. Read the bytes up front.
 */
const readFileOnce = async (file) => {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error(`Could not read ${file.name}`));
    reader.readAsArrayBuffer(file);
  });
};

// Extracted entries come out of JSZip with no type; without one, phones often
// do not know which app should open the download.
const MIME_BY_EXT = {
  pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', html: 'text/html',
  json: 'application/json', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', mp3: 'audio/mpeg',
  mp4: 'video/mp4', zip: 'application/zip',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const mimeFor = (name) =>
  MIME_BY_EXT[String(name).split('.').pop().toLowerCase()] || 'application/octet-stream';

// Two picked files or entries can share a name; number them so none is lost.
const uniqueName = (name, used) => {
  const dot = name.lastIndexOf('.');
  const [stem, ext] = dot > name.lastIndexOf('/') + 1 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  let out = name;
  for (let n = 2; used.has(out.toLowerCase()); n++) out = `${stem} (${n})${ext}`;
  used.add(out.toLowerCase());
  return out;
};

/** Turn library errors into something a person can act on. */
const friendlyError = (err) => {
  const msg = String(err?.message || err);
  if (/encrypted/i.test(msg)) return 'this ZIP has a password, which is not supported yet.';
  if (/central directory|corrupt|not a zip|invalid signature|unexpected/i.test(msg)) return 'this ZIP is damaged or incomplete. Try downloading it again.';
  if (/NotReadableError|could not be read|NotFoundError/i.test(`${err?.name} ${msg}`)) return 'the file could not be read. Save it to your device, then pick it again.';
  if (/memory|allocation|RangeError/i.test(`${err?.name} ${msg}`)) return 'your device ran out of memory. Try fewer or smaller files.';
  return msg;
};

/** Strip `..`, leading slashes and drive letters out of a zip entry path. */
const safeEntryPath = (name) =>
  String(name)
    .replace(/\\/g, '/')
    .split('/')
    .filter((part) => part && part !== '.' && part !== '..')
    .join('/');

// Directory.Documents is blocked on Android 11+. The first failure flips this
// flag so every later save goes down the DownloadListener route instead.
let filesystemBroken = false;

/** Try the Capacitor Filesystem plugin. Returns false if it is unavailable. */
async function writeWithFilesystem(base64, path) {
  const fs = nativeFilesystem();
  if (!fs || filesystemBroken) return false;
  try {
    await fs.writeFile({ path, data: base64, directory: 'DOCUMENTS', recursive: true });
    return true;
  } catch (err) {
    console.warn('Filesystem write failed, falling back to the download listener:', err);
    filesystemBroken = true;
    return false;
  }
}

/**
 * Emit a data: URL in exactly the shape MainActivity.saveBase64ToDownloads()
 * already parses — `data:<mime>;name=<encoded>;base64,<payload>` — which lands
 * the file in Downloads/RemoPDF through MediaStore on every Android version.
 * A blob: URL is useless here: it never reaches WebView's DownloadListener.
 */
function triggerNativeDownload(base64, filename, mime) {
  const dataUrl = `data:${mime};name=${encodeURIComponent(filename)};base64,${base64}`;
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Save a Blob so the user can actually find it.
 * Returns a short human-readable description of where the file went.
 */
async function saveBlob(blob, filename, mimeOverride) {
  const mime = mimeOverride || blob.type || 'application/octet-stream';

  if (!isNative) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Revoking synchronously can cancel the download in some browsers.
    setTimeout(() => URL.revokeObjectURL(url), 60000); // slow phones need time
    return 'Downloads';
  }

  const base64 = await blobToBase64(blob);

  if (await writeWithFilesystem(base64, `RemoPDF/${safeEntryPath(filename)}`)) {
    return 'Documents/RemoPDF';
  }

  triggerNativeDownload(base64, filename, mime);
  return 'Downloads/RemoPDF';
}

async function writeFileToDirectory(dirHandle, relativePath, data) {
  const parts = safeEntryPath(relativePath).split('/').filter(Boolean);
  const fileName = parts.pop();
  let currentDir = dirHandle;
  for (const folder of parts) {
    currentDir = await currentDir.getDirectoryHandle(folder, { create: true });
  }
  const fileHandle = await currentDir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(data);
  await writable.close();
}

/* ---------------------------------------------------------------------- *
 * DESIGN TOKENS — premium white surface, orange → red accent
 * ---------------------------------------------------------------------- */
const TOKENS = `
  .zs-scope {
    --zs-bg: #FFFFFF;
    --zs-surface: #FFFFFF;
    --zs-surface-2: #f1f5f9;
    --zs-line: rgba(18,21,37,0.08);
    --zs-text: #0f172a;
    --zs-dim: #64748b;
    --zs-grad: #1e3a8a;
    font-family: "Outfit", sans-serif;
  }
  /* A display:none input is not reliably clickable in Android WebView —
     keep it in the layout but invisible. */
  .zs-file-input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .zs-scope button:focus-visible, .zs-scope input:focus-visible { outline: 2px solid #2563eb; outline-offset: 3px; }
  .zs-in { animation: zs-in .35s ease both; }
  @keyframes zs-in { from { opacity: 0; transform: translateY(10px); } }
  .zs-squeeze { animation: zs-squeeze 2.6s ease-in-out infinite; transform-origin: center; }
  @keyframes zs-squeeze { 0%, 60%, 100% { transform: scale(1); } 72% { transform: scale(1.1, .84); } 84% { transform: scale(.96, 1.08); } }
  .zs-btn { transition: transform .2s, box-shadow .2s; }
  .zs-btn:hover { transform: translateY(-2px); }
  .zs-btn:active { transform: scale(.96); }
  .zs-faq { display: grid; grid-template-rows: 0fr; visibility: hidden; transition: grid-template-rows .3s, visibility .3s; }
  .zs-faq.open { grid-template-rows: 1fr; visibility: visible; }
  @media (prefers-reduced-motion: reduce) { .zs-scope * { animation: none !important; transition: none !important; } }
`;

/* Circular progress ring — used instead of a bar for a native-app feel */
const RingProgress = ({ percent = 0, size = 64, stroke = 5, children }) => {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (percent / 100) * c;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(18,21,37,0.08)" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke="#1e3a8a"
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 200ms ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">{children}</div>
    </div>
  );
};

const IconBadge = ({ icon, size = 44, active = true }) => (
  <div
    className="rounded-2xl flex items-center justify-center shrink-0"
    style={{
      width: size,
      height: size,
      background: active ? 'var(--zs-grad)' : 'var(--zs-surface-2)',
      boxShadow: active ? '0 1px 2px rgba(15,23,42,0.16)' : 'none',
    }}
  >
    <i className={`fa-solid ${icon} ${active ? 'text-white' : ''}`} style={{ fontSize: size * 0.4, color: active ? '#fff' : 'var(--zs-dim)' }} />
  </div>
);

const PrimaryButton = ({ onClick, disabled, busy, icon, label, busyLabel }) => (
  <button
    onClick={onClick}
    disabled={disabled}
    className="w-full h-16 rounded-[1.5rem] text-white text-[15px] font-bold flex items-center justify-center gap-3 transition-all duration-200 active:scale-[0.97] disabled:opacity-40 disabled:active:scale-100"
    style={{
      background: 'var(--zs-grad)',
      boxShadow: disabled ? 'none' : '0 1px 2px rgba(15,23,42,0.16)',
    }}
  >
    {busy ? (
      <>
        <i className="fa-solid fa-circle-notch animate-spin" />
        <span>{busyLabel}</span>
      </>
    ) : (
      <>
        <i className={`fa-solid ${icon}`} />
        <span>{label}</span>
      </>
    )}
  </button>
);

/* Empty state for both tabs: icon, short explanation, pick buttons, drop zone */
const DropCard = ({ icon, title, text, actions, onFiles }) => {
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onFiles(Array.from(e.dataTransfer.files)); }}
      className="flex flex-col items-center text-center rounded-3xl px-5 py-8 transition-all duration-200"
      style={{ border: `1.5px dashed ${over ? '#1e3a8a' : '#cbd5e1'}`, background: over ? '#f1f5f9' : '#fff' }}
    >
      <div className="w-24 h-24 rounded-3xl flex items-center justify-center mb-5" style={{ background: 'var(--zs-grad)' }}>
        <i className={`fa-solid ${icon} zs-squeeze text-4xl`} style={{ color: '#fff' }} />
      </div>
      <h2 className="text-2xl font-bold" style={{ color: 'var(--zs-text)' }}>{title}</h2>
      <p className="mt-2 mb-6 text-[14px] leading-relaxed" style={{ color: 'var(--zs-dim)' }}>{text}</p>
      <div className="flex flex-col items-center gap-3">
        {actions.map((a) => (
          <button key={a.label} onClick={a.onClick} className="zs-btn h-12 px-7 rounded-2xl text-white text-[15px] font-bold flex items-center gap-2.5"
            style={{ background: 'var(--zs-grad)', boxShadow: '0 1px 2px rgba(15,23,42,0.16)' }}>
            <i className={`fa-solid ${a.icon}`} style={{ color: '#fff' }} />
            {a.label}
          </button>
        ))}
      </div>
    </div>
  );
};

/* Inline status line — on device there is no console, so failures have to be
   visible in the UI or the app just looks broken. */
const StatusLine = ({ error, notice }) => {
  if (!error && !notice) return null;
  if (error && notice) return (<><StatusLine notice={notice} /><StatusLine error={error} /></>);
  return (
    <p
      className="mt-3 text-[12px] font-semibold leading-relaxed text-center"
      style={{ color: error ? '#b4432a' : 'var(--zs-dim)' }}
    >
      <i className={`fa-solid ${error ? 'fa-circle-exclamation' : 'fa-circle-check'} mr-1.5`} />
      {error || notice}
    </p>
  );
};

/* ---------------------------------------------------------------------- */
/* ZIP TAB                                                                 */
/* ---------------------------------------------------------------------- */
const ZipPanel = () => {
  const inputRef = useRef(null);
  const folderRef = useRef(null);
  const [files, setFiles] = useState([]);
  const [folderName, setFolderName] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState(null); // the finished ZIP, kept for re-download

  const addFiles = (picked) => {
    try {
      if (!picked.length) return;

      const total = picked.reduce((sum, f) => sum + (f.size || 0), 0);
      if (total > MAX_ZIP_MB * 1024 * 1024) {
        setError(`That selection is ${formatBytes(total)}. Keep it under ${MAX_ZIP_MB}MB.`);
        return;
      }

      // webkitRelativePath is undefined/'' in the Android chooser — never
      // call .split() on it blindly.
      const root = picked[0].webkitRelativePath
        ? picked[0].webkitRelativePath.split('/')[0]
        : '';
      const base =
        root ||
        (picked.length === 1 ? picked[0].name.replace(/\.[^.]+$/, '') : 'archive');

      setResult(null);
      setFiles(picked);
      setFolderName(base || 'archive');
      setError('');
      setNotice('');
    } catch (err) {
      setError(`Could not read that selection: ${err?.message || err}`);
    }
  };

  const handlePick = (e) => {
    addFiles(Array.from(e.target.files || []));
    e.target.value = ''; // lets the same files be picked again
  };

  // Ctrl+V / Cmd+V adds files from the clipboard
  useEffect(() => {
    const onPaste = (e) => {
      const pasted = Array.from(e.clipboardData?.files || []);
      if (pasted.length && !busy) addFiles(pasted);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [busy]);

  const reset = () => {
    setResult(null);
    setFiles([]);
    setFolderName('');
    setProgress(0);
    setError('');
    setNotice('');
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleZip = useCallback(async () => {
    if (!files.length) return;
    setBusy(true);
    setProgress(0);
    setError('');
    setNotice('');
    try {
      const zip = new JSZip();
      const used = new Set();

      // Phase 1 (0-40%): pull the bytes out of every picked file exactly once.
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const buffer = await readFileOnce(file);
        zip.file(uniqueName(file.webkitRelativePath || file.name || `file_${i + 1}`, used), buffer);
        setProgress(Math.round(((i + 1) / files.length) * 40));
      }

      // Phase 2 (40-100%): compress.
      const blob = await zip.generateAsync(
        { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } },
        (meta) => setProgress(40 + Math.round(meta.percent * 0.6))
      );

      const name = `${folderName.trim().replace(/(\.zip)+$/i, '') || 'archive'}.zip`;
      setResult({ blob, name });
      setNotice(`${name} is ready (${formatBytes(blob.size)}). Tap Download ZIP.`);
    } catch (err) {
      console.error('Zip failed:', err);
      setError(`Zip failed: ${friendlyError(err)}`);
    } finally {
      setBusy(false);
    }
  }, [files, folderName]);

  // Runs straight from a tap, so mobile browsers do not block it.
  const download = async () => {
    setError('');
    try {
      const where = await saveBlob(result.blob, result.name, 'application/zip');
      setNotice(isNative ? `Saved to ${where}` : 'Download started. Check your Downloads.');
    } catch (err) {
      setError(`Download failed: ${friendlyError(err)}`);
    }
  };

  const totalSize = files.reduce((sum, f) => sum + f.size, 0);

  return (
    <div>
      <input ref={inputRef} type="file" multiple onChange={handlePick} className="zs-file-input" />
      <input ref={folderRef} type="file" webkitdirectory="" directory="" multiple onChange={handlePick} className="zs-file-input" />

      {!files.length ? (
        <DropCard
          icon="fa-file-zipper"
          title="Create a ZIP file"
          text="Choose or drop your files and get one ZIP to download."
          onFiles={addFiles}
          actions={[
            { label: 'Choose files', icon: 'fa-upload', onClick: () => inputRef.current?.click() },
            ...(supportsFolderInput ? [{ label: 'Choose folder', icon: 'fa-folder-open', onClick: () => folderRef.current?.click() }] : []),
          ]}
        />
      ) : (
        <div className="rounded-2xl p-4 flex items-center gap-3" style={{ background: 'var(--zs-surface-2)' }}>
          {busy ? (
            <RingProgress percent={progress} size={48}>
              <span className="text-[11px] font-bold" style={{ color: 'var(--zs-text)' }}>{progress}%</span>
            </RingProgress>
          ) : (
            <IconBadge icon={supportsFolderInput ? 'fa-folder' : 'fa-copy'} size={48} />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-bold truncate" style={{ color: 'var(--zs-text)' }}>{folderName}</p>
            <p className="text-[12px] font-medium" style={{ color: 'var(--zs-dim)' }}>
              {files.length} files · {formatBytes(totalSize)}
            </p>
          </div>
          {!busy && (
            <button onClick={reset} className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: 'rgba(18,21,37,0.05)' }}>
              <i className="fa-solid fa-xmark text-sm" style={{ color: 'var(--zs-dim)' }} />
            </button>
          )}
        </div>
      )}

      {files.length > 0 && (
        <div className="mt-5 zs-in">
          <label className="block mb-4 text-[13px] font-semibold" style={{ color: 'var(--zs-dim)' }}>
            ZIP file name
            <input value={folderName} onChange={(e) => { setResult(null); setNotice(''); setFolderName(e.target.value.replace(/[\\/:*?"<>|]/g, '')); }} disabled={busy}
              className="mt-1.5 w-full h-12 rounded-xl border border-slate-200 px-4 text-[16px] text-slate-900" />
          </label>
          <PrimaryButton
            onClick={result ? download : handleZip}
            disabled={busy}
            busy={busy}
            icon={result ? 'fa-download' : 'fa-file-zipper'}
            label={result ? 'Download ZIP' : 'Zip it'}
            busyLabel="Zipping…"
          />
        </div>
      )}

      <StatusLine error={error} notice={notice} />
    </div>
  );
};

/* ---------------------------------------------------------------------- */
/* UNZIP TAB                                                               */
/* ---------------------------------------------------------------------- */
const UnzipPanel = () => {
  const inputRef = useRef(null);
  const [zipFile, setZipFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [extracted, setExtracted] = useState([]);

  const addZip = (file) => {
    try {
      if (!file) return;

      // Android providers report zips as application/zip,
      // application/x-zip-compressed, octet-stream or nothing at all — trust
      // the extension, not the MIME type.
      const looksZip =
        /\.zip$/i.test(file.name || '') ||
        ['application/zip', 'application/x-zip-compressed', 'multipart/x-zip'].includes(file.type);

      if (!looksZip) {
        setError(`That is not a .zip (name: ${file.name || 'unknown'}, type: ${file.type || 'none'}).`);
        return;
      }
      if (file.size > MAX_ZIP_MB * 1024 * 1024) {
        setError(`That archive is ${formatBytes(file.size)}. Keep it under ${MAX_ZIP_MB}MB.`);
        return;
      }

      setZipFile(file);
      setExtracted([]);
      setError('');
      setNotice('');
    } catch (err) {
      setError(`Could not read that file: ${err?.message || err}`);
    }
  };

  const handlePick = (e) => {
    addZip(e.target.files?.[0]);
    e.target.value = '';
  };

  const reset = () => {
    setZipFile(null);
    setExtracted([]);
    setProgress(0);
    setError('');
    setNotice('');
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleUnzip = useCallback(async () => {
    if (!zipFile) return;
    setBusy(true);
    setProgress(0);
    setError('');
    setNotice('');
    setExtracted([]);
    try {
      // Desktop only. The picker must open straight from the tap: browsers
      // refuse it once reading a big archive has used up the user gesture.
      let dirHandle = null;
      if (supportsDirectoryPicker) {
        try {
          dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
        } catch (err) {
          if (err?.name === 'AbortError') return; // the person cancelled
          console.warn('Folder picker unavailable, listing files instead:', err);
        }
      }

      // Single read of the content:// stream, then work from memory.
      const buffer = await readFileOnce(zipFile);
      const zip = await JSZip.loadAsync(buffer);
      // Skip the hidden helper files that Macs add to ZIPs
      const entries = Object.values(zip.files).filter(
        (entry) => !entry.dir && !/(^|\/)(__MACOSX\/|\.DS_Store$)/.test(entry.name)
      );
      // A small ZIP can expand hugely and crash the tab, so check first
      const expanded = entries.reduce((sum, e) => sum + (e._data?.uncompressedSize || 0), 0);
      if (expanded > MAX_ZIP_MB * 1024 * 1024) {
        setError(`The files inside add up to ${formatBytes(expanded)}. The limit is ${MAX_ZIP_MB}MB.`);
        return;
      }

      if (!entries.length) {
        setError('That archive is empty.');
        setBusy(false);
        return;
      }

      const outRoot = (zipFile.name || 'archive').replace(/\.zip$/i, '') || 'archive';

      /* --- Native: write straight to disk with the Filesystem plugin ------
         Keeps folder structure and avoids one download prompt per file. If
         the plugin is missing or the OS blocks the folder, we drop through
         to the per-file path below.                                        */
      if (isNative && nativeFilesystem() && !filesystemBroken) {
        let wroteAll = true;
        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          const relative = safeEntryPath(entry.name);
          if (!relative) continue;
          const base64 = await blobToBase64(await entry.async('blob'));
          if (!(await writeWithFilesystem(base64, `RemoPDF/${outRoot}/${relative}`))) {
            wroteAll = false;
            break;
          }
          setProgress(Math.round(((i + 1) / entries.length) * 100));
        }
        if (wroteAll) {
          setNotice(`Extracted ${entries.length} files to Documents/RemoPDF/${outRoot}`);
          return;
        }
        setProgress(0);
      }

      /* --- Desktop with a chosen folder --------------------------------- */
      if (dirHandle) {
        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          await writeFileToDirectory(dirHandle, entry.name, await entry.async('blob'));
          setProgress(Math.round(((i + 1) / entries.length) * 100));
        }
        setNotice(`Extracted ${entries.length} files.`);
        return;
      }

      /* --- Everywhere else: list the files with download buttons ----------
         Mobile browsers block downloads that the person did not tap for, so
         prepare the files now and let each tap start its own download.     */
      const ready = [];
      const used = new Set();
      for (let i = 0; i < entries.length; i++) {
        const path = safeEntryPath(entries[i].name) || `file_${i + 1}`;
        const data = await entries[i].async('blob');
        ready.push({
          path,
          name: uniqueName(path.replace(/\//g, '__'), used),
          blob: new Blob([data], { type: mimeFor(path) }),
          saved: false,
        });
        setProgress(Math.round(((i + 1) / entries.length) * 100));
      }
      setExtracted(ready);
      setNotice(`${ready.length} ${ready.length === 1 ? 'file' : 'files'} ready. Tap a file to download it.`);
    } catch (err) {
      console.error('Unzip failed:', err);
      setError(`Unzip failed: ${friendlyError(err)}`);
    } finally {
      setBusy(false);
    }
  }, [zipFile]);

  // Plain downloads cannot create folders, so this writes into a folder the
  // person picks. The picker opens straight from the tap, which browsers require.
  const saveWithFolders = async () => {
    setError('');
    let dir;
    try {
      dir = await window.showDirectoryPicker({ mode: 'readwrite' });
    } catch (err) {
      if (err?.name !== 'AbortError') setError(`Could not open that folder: ${friendlyError(err)}`);
      return;
    }
    setBusy(true);
    setProgress(0);
    // Keep everything together: add a top folder if the ZIP does not have one
    const top = extracted[0].path.split('/')[0];
    const shared = extracted.every((f) => f.path.startsWith(`${top}/`));
    const wrap = shared ? '' : `${zipFile.name.replace(/\.zip$/i, '') || 'archive'}/`;
    const failed = [];
    let reason = '';
    for (let i = 0; i < extracted.length; i++) {
      try {
        await writeFileToDirectory(dir, wrap + extracted[i].path, extracted[i].blob);
      } catch (err) {
        failed.push(extracted[i].path);
        reason = friendlyError(err);
      }
      setProgress(Math.round(((i + 1) / extracted.length) * 100));
    }
    const saved = extracted.length - failed.length;
    setNotice(`Saved ${saved} of ${extracted.length} files, with their folders, in "${dir.name}".`);
    if (failed.length) setError(`${failed.length} could not be saved (first: ${failed[0]}). ${reason}`);
    setBusy(false);
  };

  const downloadOne = async (index) => {
    const item = extracted[index];
    try {
      await saveBlob(item.blob, item.name, item.blob.type);
      setExtracted((list) => list.map((f, i) => (i === index ? { ...f, saved: true } : f)));
    } catch (err) {
      setError(`Download failed: ${friendlyError(err)}`);
    }
  };

  return (
    <div>
      {/* accept must list every MIME type Android might report for a zip, or
          the picker greys the file out. */}
      <input
        ref={inputRef}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed,multipart/x-zip,application/octet-stream"
        onChange={handlePick}
        className="zs-file-input"
      />

      {!zipFile ? (
        <DropCard
          icon="fa-box-open"
          title="Extract a ZIP file"
          text="Choose or drop a .zip and get the files inside it."
          onFiles={(list) => !busy && addZip(list[0])}
          actions={[{ label: 'Choose ZIP file', icon: 'fa-upload', onClick: () => inputRef.current?.click() }]}
        />
      ) : (
        <div className="rounded-2xl p-4 flex items-center gap-3" style={{ background: 'var(--zs-surface-2)' }}>
          {busy ? (
            <RingProgress percent={progress} size={48}>
              <span className="text-[11px] font-bold" style={{ color: 'var(--zs-text)' }}>{progress}%</span>
            </RingProgress>
          ) : (
            <IconBadge icon="fa-file-zipper" size={48} />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-bold truncate" style={{ color: 'var(--zs-text)' }}>{zipFile.name}</p>
            <p className="text-[12px] font-medium" style={{ color: 'var(--zs-dim)' }}>{formatBytes(zipFile.size)}</p>
          </div>
          {!busy && (
            <button onClick={reset} className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: 'rgba(18,21,37,0.05)' }}>
              <i className="fa-solid fa-xmark text-sm" style={{ color: 'var(--zs-dim)' }} />
            </button>
          )}
        </div>
      )}

      {zipFile && !extracted.length && (
        <div className="mt-5">
          <PrimaryButton
            onClick={handleUnzip}
            disabled={busy}
            busy={busy}
            icon="fa-box-open"
            label={supportsDirectoryPicker || (isNative && nativeFilesystem()) ? 'Unzip to folder' : 'Unzip it'}
            busyLabel="Extracting…"
          />
        </div>
      )}

      {extracted.length > 0 && !isNative && typeof window !== 'undefined' && 'showDirectoryPicker' in window && (
        <div className="mt-4 zs-in">
          <PrimaryButton onClick={saveWithFolders} disabled={busy} busy={busy} icon="fa-folder-open"
            label="Save with folders" busyLabel={`Saving… ${progress}%`} />
          <p className="mt-2 text-[12px] text-center leading-relaxed" style={{ color: 'var(--zs-dim)' }}>
            Pick or create an empty folder, then allow access. Files with the same names are replaced.
          </p>
        </div>
      )}

      <StatusLine error={error} notice={notice} />

      {extracted.length > 0 && (
        <ul className="mt-4 space-y-2">
          {extracted.map((f, i) => (
            <li key={`${f.path}-${i}`} className="zs-in" style={{ animationDelay: `${Math.min(i, 8) * 50}ms` }}>
              <button
                onClick={() => downloadOne(i)}
                className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-left active:scale-[0.98] transition-transform"
                style={{ background: 'var(--zs-surface-2)' }}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-bold break-all" style={{ color: 'var(--zs-text)' }}>{f.path}</span>
                  <span className="block text-[11px] font-medium" style={{ color: 'var(--zs-dim)' }}>{formatBytes(f.blob.size)}</span>
                </span>
                <i className={`fa-solid ${f.saved ? 'fa-circle-check' : 'fa-download'} shrink-0`} style={{ color: '#1e3a8a' }} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/* ---------------------------------------------------------------------- */
/* SEGMENTED TAB SWITCH                                                    */
/* ---------------------------------------------------------------------- */
const TabSwitch = ({ tab, setTab }) => (
  <div className="relative grid grid-cols-2 p-1.5 rounded-full bg-slate-100">
    <span aria-hidden="true" className="absolute top-1.5 bottom-1.5 left-1.5 w-[calc(50%-0.375rem)] rounded-full transition-transform duration-300"
      style={{ background: 'var(--zs-grad)', transform: tab === 'unzip' ? 'translateX(100%)' : 'none' }} />
    {[{ id: 'zip', label: 'Create ZIP' }, { id: 'unzip', label: 'Extract ZIP' }].map((t) => (
      <button key={t.id} onClick={() => setTab(t.id)} aria-pressed={tab === t.id}
        className="relative h-11 rounded-full text-[14px] font-bold transition-colors duration-300"
        style={{ color: tab === t.id ? '#fff' : 'var(--zs-dim)' }}>
        {t.label}
      </button>
    ))}
  </div>
);

const FAQS = [
  ['Are my files uploaded to a server?', 'No. Your files are zipped and unzipped on your own device.'],
  ['Is there a size limit?', `Yes, ${MAX_ZIP_MB}MB. Older phones may struggle with less than that.`],
  ['Can I open password-protected ZIPs?', 'Not yet. Only ZIP files without a password can be extracted.'],
];

const Faq = () => {
  const [open, setOpen] = useState(-1);
  return (
    <section className="mt-10">
      <h2 className="text-2xl font-bold text-center mb-5" style={{ color: 'var(--zs-text)' }}>Common questions</h2>
      <div className="rounded-3xl bg-white border border-slate-200 px-5 divide-y divide-slate-100">
        {FAQS.map(([q, a], i) => (
          <div key={q}>
            <button onClick={() => setOpen(open === i ? -1 : i)} aria-expanded={open === i}
              className="w-full flex items-center justify-between gap-4 py-4 text-left text-[15px] font-semibold text-slate-900">
              {q}
              <i className={`fa-solid fa-chevron-down text-xs text-[#1e3a8a] transition-transform duration-300 ${open === i ? 'rotate-180' : ''}`} />
            </button>
            <div className={`zs-faq ${open === i ? 'open' : ''}`}>
              <div className="overflow-hidden"><p className="pb-4 text-[14px] leading-relaxed text-slate-500">{a}</p></div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};

/* ---------------------------------------------------------------------- */
/* FULL-WIDTH BRAND HEADER                                                 */
/* ---------------------------------------------------------------------- */
// Same top bar as the Invoice Builder: dark bar, logo that goes home, divider,
// page title, and a fine amber hairline along the bottom edge.
const BrandHeader = () => (
  <header className="sticky top-0 z-[70] bg-[#0f172a]/95 backdrop-blur-xl border-b border-white/10">
    <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
      <div className="flex items-center gap-4 min-w-0">
        <Link
          to="/"
          aria-label="RemoPDF home"
          className="group shrink-0 flex items-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-slate-300"
        >
          <img
            src={navLogo}
            alt="RemoPDF"
            draggable={false}
            className="h-8 w-auto block transition-transform duration-300 ease-out group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100"
          />
        </Link>
        <span aria-hidden="true" className="hidden sm:block h-6 w-px bg-white/15" />
        <h1 className="sr-only sm:not-sr-only truncate text-sm font-semibold tracking-tight text-white/90">Zip &amp; Unzip</h1>
      </div>
    </div>
  </header>
);

/* ---------------------------------------------------------------------- */
/* SITE FOOTER                                                             */
/* ---------------------------------------------------------------------- */
// Dark bar that bookends the page with the header: same slate, same amber
// hairline. The two cards carry the original note, split into its two ideas.
const FOOTER_POINTS = [
  {
    icon: 'fa-shield-halved',
    title: 'Private by design',
    text: 'Files are processed entirely on your device.',
  },
  {
    icon: 'fa-gauge-high',
    title: 'Smooth performance',
    text: `Keep archives under ${MAX_ZIP_MB}MB for the best results.`,
  },
];

const SiteFooter = () => (
  <footer className="relative mt-auto w-full bg-[#0f172a] text-white">

    <div
      className="max-w-5xl mx-auto px-4 sm:px-6 pt-8"
      style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom, 0px))' }}
    >
      <ul className="grid gap-3 sm:grid-cols-2">
        {FOOTER_POINTS.map((point) => (
          <li
            key={point.title}
            className="flex items-start gap-3.5 rounded-2xl border border-white/10 bg-white/[0.04] p-4"
          >
            <span className="w-10 h-10 shrink-0 rounded-xl flex items-center justify-center bg-white/[0.06] border border-white/10">
              <i className={`fa-solid ${point.icon} text-sm text-slate-200`} />
            </span>
            <div className="min-w-0">
              <p className="text-[13px] font-bold tracking-tight text-white/95">{point.title}</p>
              <p className="mt-0.5 text-[12px] font-medium leading-relaxed text-white/55">{point.text}</p>
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-6 pt-5 border-t border-white/10 flex items-center justify-between gap-3">
        <Link
          to="/"
          aria-label="RemoPDF home"
          className="shrink-0 flex items-center rounded-lg opacity-80 hover:opacity-100 transition-opacity duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-slate-300"
        >
          <img src={navLogo} alt="RemoPDF" draggable={false} className="h-6 w-auto block" />
        </Link>
        <p className="text-[11px] font-medium text-white/40">© {new Date().getFullYear()} RemoPDF</p>
      </div>
    </div>
  </footer>
);

/* ---------------------------------------------------------------------- */
/* PAGE                                                                    */
/* ---------------------------------------------------------------------- */
export default function ZipTool() {
  const [tab, setTab] = useState('zip');

  return (
    <div className="zs-scope flex flex-col" style={{ minHeight: '100vh', background: 'var(--zs-bg)' }}>
      <style>{TOKENS}</style>

      <BrandHeader />

      <div className="relative w-full flex-1 max-w-md mx-auto px-5 pt-8 pb-10 flex flex-col">

        <TabSwitch tab={tab} setTab={setTab} />

        {/* card */}
        <div
          className="mt-5 rounded-[1.75rem] p-5"
          style={{ background: 'var(--zs-surface)', border: '1px solid var(--zs-line)', boxShadow: '0 20px 45px -25px rgba(18,21,37,0.15)' }}
        >
          <div key={tab} className="zs-in">{tab === 'zip' ? <ZipPanel /> : <UnzipPanel />}</div>
        </div>

        <Faq />
      </div>

      <SiteFooter />
    </div>
  );
}
