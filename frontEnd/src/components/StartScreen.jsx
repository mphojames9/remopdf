import { useRef, useState } from "react";

// ---------------------------------------------------------------------------
// The editor's start screen: what you see before a PDF is open.
//
// Desktop: a dark brand panel (headline + a picture of the editor at work) beside a
// light panel with the actions. Phones/tablets: the same, stacked. The whole screen
// accepts dropped files; while one is being dragged over, a full-screen "Drop to open"
// overlay appears, and a file dropped anywhere opens instead of the browser navigating
// away to it.
// ---------------------------------------------------------------------------

/**
 * Sort dropped files into PDFs, Word/Excel/PowerPoint files (anything one of
 * `officeSources` lists by extension) and everything else.
 */
export function classifyDroppedFiles(files, officeSources = []) {
  const pdfs = [];
  const office = [];
  const other = [];
  for (const file of Array.from(files || [])) {
    const name = String(file.name || "").toLowerCase();
    if (file.type === "application/pdf" || name.endsWith(".pdf")) pdfs.push(file);
    else if (officeSources.some((src) => src.exts.some((ext) => name.endsWith(ext)))) office.push(file);
    else other.push(file);
  }
  return { pdfs, office, other };
}

const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes("Files");

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950 focus-visible:ring-offset-2";

export default function StartScreen({
  logo,
  officeSources,
  isOpening = false,
  isUnlocking = false,
  officeConverting = null,
  onChoosePdf,
  onUnlock,
  onOffice,
  onDropFiles,
}) {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0); // dragenter/dragleave fire for every child; count them to avoid flicker
  const busy = isOpening || isUnlocking || !!officeConverting;

  const onDragEnter = (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth.current += 1;
    setDragging(true);
  };
  const onDragOver = (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); // required, or the browser will not allow a drop
    e.dataTransfer.dropEffect = busy ? "none" : "copy";
  };
  const onDragLeave = (e) => {
    if (!hasFiles(e)) return;
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) setDragging(false);
  };
  const onDrop = (e) => {
    e.preventDefault(); // otherwise the browser opens the file in this tab and leaves the editor
    depth.current = 0;
    setDragging(false);
    if (busy) return;
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length) onDropFiles?.(files);
  };

  return (
    <div
      className="relative flex-1 overflow-y-auto bg-white"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className="grid min-h-full lg:grid-cols-[1.15fr_1fr]">
        {/* ====================================================== brand panel */}
        <section className="relative flex flex-col overflow-hidden bg-slate-950 px-6 pb-0 pt-8 text-white sm:px-10 lg:px-14 lg:pt-10">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 [background-image:linear-gradient(to_right,rgba(255,255,255,0.045)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.045)_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(ellipse_80%_70%_at_30%_30%,black,transparent)]"
          />

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-3/5 bg-[radial-gradient(ellipse_60%_60%_at_55%_85%,rgba(239,68,68,0.15),transparent)]"
          />

          <div className="relative flex h-11 w-11 items-center justify-center overflow-hidden rounded-xl bg-white shadow-lg shadow-black/30">
            <img src={logo} alt="RemoPDF" className="h-full w-full object-contain p-1.5" draggable={false} />
          </div>

          <h1 className="relative mt-8 text-5xl font-semibold leading-[1.02] tracking-tight sm:text-6xl lg:mt-11 xl:text-[64px] 2xl:text-[80px]">
            <span className="text-white/45">Welcome to</span>
            <br />
            Remo<span className="text-red-500">PDF</span>
          </h1>
          <p className="relative mt-4 max-w-md text-base leading-relaxed text-slate-400 lg:text-lg 2xl:max-w-lg 2xl:text-xl">
            Edit text, sign, add images, and manage every page — all in one place.
          </p>

          <div className="relative mt-5 hidden min-h-[270px] flex-1 sm:block">
            <EditorShowcase />
          </div>
          <div className="h-8 sm:hidden" />
        </section>

        {/* ===================================================== actions panel */}
        <section className="flex flex-col justify-center px-6 py-10 sm:px-10 lg:px-14">
          <div className="mx-auto w-full max-w-md 2xl:max-w-xl">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-neutral-400">Get started</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-neutral-950 2xl:text-3xl">Open a document</h2>

            <button
              type="button"
              onClick={onChoosePdf}
              disabled={busy}
              className={`group mt-6 flex h-16 w-full items-center gap-4 rounded-2xl bg-neutral-950 2xl:h-[72px] pl-5 pr-3 text-left text-white shadow-[0_10px_30px_-10px_rgba(0,0,0,0.55)] transition hover:bg-neutral-800 active:scale-[0.99] disabled:cursor-wait ${isOpening ? "disabled:bg-neutral-700" : "disabled:opacity-50"} ${focusRing}`}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10">
                {isOpening ? <Spinner /> : <FilePlusIcon />}
              </span>
              <span className="flex-1 text-base font-semibold tracking-wide">
                {isOpening ? "Opening…" : "Choose a PDF"}
              </span>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-neutral-950 transition group-hover:translate-x-0.5">
                <ArrowIcon />
              </span>
            </button>
            <p className="mt-3 text-sm leading-snug text-neutral-500">
              Select more than one to combine them into a single document.
            </p>
            <p className="mt-1.5 flex items-center gap-1.5 text-sm text-neutral-400">
              <DropIcon /> Or drop files anywhere on this page.
            </p>

            <div className="mt-9 overflow-hidden rounded-2xl border border-neutral-200">
              <button
                type="button"
                onClick={onUnlock}
                disabled={busy}
                className={`group flex w-full items-center gap-4 px-4 py-4 text-left transition hover:bg-neutral-50 disabled:cursor-wait ${isUnlocking ? "bg-neutral-50" : "disabled:opacity-50"} ${focusRing} focus-visible:ring-inset focus-visible:ring-offset-0`}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-neutral-800">
                  {isUnlocking ? <Spinner /> : <LockIcon />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-neutral-950">
                    {isUnlocking ? "Unlocking…" : "Unlock a PDF"}
                  </span>
                  <span className="mt-0.5 block text-sm leading-snug text-neutral-500">
                    Remove a PDF's password and save a copy that opens without one.
                  </span>
                </span>
                <ChevronIcon />
              </button>

              <div className="border-t border-neutral-200 px-4 py-4">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-sm font-semibold text-neutral-950">Convert to PDF</p>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {officeSources.map((src) => {
                    const converting = officeConverting === src.id;
                    return (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => onOffice?.(src.id)}
                        disabled={busy}
                        className={`flex flex-col items-center gap-2 rounded-xl border bg-white px-2 py-3.5 text-center transition hover:border-neutral-950 disabled:cursor-wait disabled:hover:border-neutral-200 ${
                          converting ? "border-neutral-950" : "border-neutral-200 disabled:opacity-50"
                        } ${focusRing}`}
                      >
                        <img src={src.logo} alt="" width={34} height={34} draggable={false} className="h-[34px] w-[34px] shrink-0 select-none" />
                        <span className="min-w-0">
                          <span className="block text-[13px] font-semibold leading-tight text-neutral-950">{src.label}</span>
                          <span className="mt-0.5 flex h-4 items-center justify-center text-[11px] text-neutral-400">
                            {converting ? (
                              <>
                                <Spinner small /> <span className="ml-1">Converting…</span>
                              </>
                            ) : (
                              src.exts[src.exts.length - 1]
                            )}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-3 text-xs leading-snug text-neutral-400">
                  Pick a Word, Excel or PowerPoint file. It's converted to PDF and opened here.
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* shown only while a file is being dragged over the window */}
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-neutral-950/90 p-5 backdrop-blur-sm sm:p-8">
          <div className="flex h-full max-h-[600px] w-full max-w-4xl flex-col items-center justify-center rounded-[2rem] border-2 border-dashed border-white/35 px-6 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white text-neutral-950">
              <UploadIcon />
            </span>
            <p className="mt-6 text-3xl font-semibold tracking-tight text-white sm:text-4xl">Drop to open</p>
            <p className="mt-2 text-base text-neutral-400">PDF, Word, Excel or PowerPoint</p>
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------ the editor, drawn
// A purely decorative picture of a page being edited: selected text with its toolbar,
// a highlight, an image and a signature, with each tool called out beside the row it
// belongs to. It starts just under the headline and runs off the bottom of the panel.
function EditorShowcase() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 select-none">
      <div className="absolute inset-x-0 top-0 flex justify-center">
        <div className="relative mt-2 w-[420px] max-w-[88%] origin-top 2xl:w-[520px] [@media(max-height:780px)]:scale-[0.94]">
          {/* the next page, peeking out behind */}
          <div className="absolute -top-3 left-10 h-[680px] w-full rotate-[5deg] rounded-xl bg-slate-300 shadow-2xl shadow-black/50" />

          {/* the page */}
          <div className="relative -rotate-[3deg] rounded-xl bg-white p-6 pb-48 shadow-2xl shadow-black/60 ring-1 ring-black/5">
            <div className="flex items-start justify-between">
              <div>
                <div className="h-3.5 w-40 rounded-sm bg-neutral-900" />
                <div className="mt-2 h-2 w-28 rounded-sm bg-neutral-300" />
              </div>
              <div className="h-9 w-9 rounded-lg bg-red-500" />
            </div>

            {/* selected text + its toolbar */}
            <div className="relative mt-12">
              <Callout className="-left-14 top-1/2 -translate-y-1/2" icon={<TypeIcon />} label="Edit text" />
              <div className="absolute -top-9 left-3 flex items-center gap-2 rounded-lg bg-neutral-900 px-2.5 py-1.5 text-[10px] font-medium text-white shadow-lg">
                <span>Arial</span>
                <span className="h-3 w-px bg-white/25" />
                <span>12</span>
                <span className="h-3 w-px bg-white/25" />
                <span className="font-bold">B</span>
                <span className="italic">I</span>
                <span className="h-3 w-3 rounded-full bg-red-500 ring-2 ring-white/30" />
              </div>
              <div className="relative rounded-[3px] bg-sky-500/10 px-1.5 py-1.5 ring-1 ring-sky-500">
                <div className="h-1.5 w-full rounded-sm bg-neutral-400" />
                <div className="mt-2 h-1.5 w-[72%] rounded-sm bg-neutral-400" />
                <span className="absolute -left-[3px] -top-[3px] h-1.5 w-1.5 rounded-[1px] border border-sky-500 bg-white" />
                <span className="absolute -right-[3px] -top-[3px] h-1.5 w-1.5 rounded-[1px] border border-sky-500 bg-white" />
                <span className="absolute -bottom-[3px] -left-[3px] h-1.5 w-1.5 rounded-[1px] border border-sky-500 bg-white" />
                <span className="absolute -bottom-[3px] -right-[3px] h-1.5 w-1.5 rounded-[1px] border border-sky-500 bg-white" />
              </div>
            </div>

            {/* highlighted text */}
            <div className="relative mt-5 space-y-2">
              <Callout className="-left-8 top-0" icon={<PenIcon />} label="Highlight" accent="text-yellow-300" />
              <div className="relative">
                <div className="h-1.5 w-full rounded-sm bg-neutral-200" />
                <div className="absolute -inset-y-1 left-0 w-[64%] rounded-[3px] bg-yellow-300/70 mix-blend-multiply" />
              </div>
              <div className="h-1.5 w-[90%] rounded-sm bg-neutral-200" />
            </div>

            {/* an image placed next to text */}
            <div className="relative mt-5 flex gap-4">
              <Callout className="-right-5 -top-3" icon={<ImageIcon />} label="Add image" />
              <div className="relative h-[72px] w-28 shrink-0 overflow-hidden rounded-lg bg-gradient-to-br from-neutral-200 to-neutral-300">
                <svg viewBox="0 0 112 72" className="absolute inset-0 h-full w-full" fill="none">
                  <circle cx="82" cy="22" r="8" fill="#fff" fillOpacity=".9" />
                  <path d="M0 72V52l28-22 22 16 20-12 42 26v12z" fill="#a3a3a3" fillOpacity=".75" />
                </svg>
              </div>
              <div className="flex-1 space-y-2 pt-1">
                <div className="h-1.5 w-full rounded-sm bg-neutral-200" />
                <div className="h-1.5 w-[88%] rounded-sm bg-neutral-200" />
                <div className="h-1.5 w-[95%] rounded-sm bg-neutral-200" />
                <div className="h-1.5 w-[60%] rounded-sm bg-neutral-200" />
              </div>
            </div>

            {/* a signature */}
            <div className="relative mt-6 flex items-end gap-3">
              <Callout className="-left-12 top-0 [@media(max-height:740px)]:hidden" icon={<SignIcon />} label="Sign" accent="text-sky-300" />
              <svg viewBox="0 0 150 44" className="ml-12 h-11 w-36" fill="none">
                <path
                  d="M4 32c8-22 14-26 17-22 4 6-12 28-6 26 9-3 17-23 24-22 6 1-4 17 2 17 8 0 12-12 18-11 5 1 0 11 6 11 8 0 14-8 22-10 7-2 8 4 14 3 9-1 12-7 22-8"
                  stroke="#1d4ed8"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <div className="mb-2 h-px flex-1 bg-neutral-300" />
            </div>

            <div className="mt-6 space-y-2">
              <div className="h-1.5 w-full rounded-sm bg-neutral-200" />
              <div className="h-1.5 w-[92%] rounded-sm bg-neutral-200" />
              <div className="h-1.5 w-[97%] rounded-sm bg-neutral-200" />
              <div className="h-1.5 w-[70%] rounded-sm bg-neutral-200" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Callout({ className = "", icon, label, accent = "text-white" }) {
  return (
    <div
      className={`absolute z-10 flex items-center gap-2 rounded-full border border-white/15 bg-neutral-900/80 py-1.5 pl-2.5 pr-3.5 text-xs font-medium text-white shadow-xl shadow-black/40 backdrop-blur ${className}`}
    >
      <span className={accent}>{icon}</span>
      {label}
    </div>
  );
}

// ------------------------------------------------------------------ icons
function Svg({ children, size = 18 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

function FilePlusIcon() {
  return (
    <Svg size={20}>
      <path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
      <path d="M14 3v5h5" />
      <path d="M12 12v5M9.5 14.5h5" />
    </Svg>
  );
}

function ArrowIcon() {
  return (
    <Svg size={18}>
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </Svg>
  );
}

function UploadIcon() {
  return (
    <Svg size={26}>
      <path d="M12 16V4" />
      <path d="m7 9 5-5 5 5" />
      <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
    </Svg>
  );
}

function DropIcon() {
  return (
    <Svg size={15}>
      <path d="M12 4v10" />
      <path d="m8 10 4 4 4-4" />
      <path d="M5 19h14" />
    </Svg>
  );
}

function LockIcon() {
  return (
    <Svg size={18}>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </Svg>
  );
}

function ChevronIcon() {
  return (
    <svg
      className="shrink-0 text-neutral-300 transition group-hover:translate-x-0.5 group-hover:text-neutral-500"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

function TypeIcon() {
  return (
    <Svg size={15}>
      <path d="M5 7V5h14v2" />
      <path d="M12 5v14" />
      <path d="M9 19h6" />
    </Svg>
  );
}

function PenIcon() {
  return (
    <Svg size={15}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
    </Svg>
  );
}

function SignIcon() {
  return (
    <Svg size={15}>
      <path d="M3 16c2.4-4.2 3.8-8 5.6-8 2 0 .4 8 2.9 8 2 0 2.1-5 4-5 1.7 0 1.3 3 5.5 3" />
      <path d="M3 21h18" />
    </Svg>
  );
}

function ImageIcon() {
  return (
    <Svg size={15}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="m21 16-5-5-8 8" />
    </Svg>
  );
}

function Spinner({ small = false }) {
  const size = small ? 12 : 18;
  return (
    <svg className="animate-spin" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" opacity="0.25" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
