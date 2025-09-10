import React, { useMemo, useState } from "react";

export default function ChatWindow({
  messages,
  me,
  other,
  onSend,
  onPickFile,
  onDelete,
  bottomRef,
  busy = false,
}) {
  const [text, setText] = useState("");

  const rows = useMemo(() => {
    if (!other) return [];
    return messages.map((m, idx) => ({
      key: m._id ? String(m._id) : `local-${idx}`,
      id: m._id ? String(m._id) : null,
      mine: m.from === me,
      time: new Date(m.createdAt || m.timestamp || Date.now()),
      text: m.plaintext || "",
      read: !!m.read,
      file: m.file || null,
      deleted: !!m.deleted,
    }));
  }, [messages, me, other]);

  function handleSend(e) {
    e.preventDefault();
    if (!text.trim()) return;
    onSend(text);
    setText("");
  }

  if (!other) {
    return (
      <div className="flex-1 grid place-items-center p-6 text-slate-400">
        Select a user to start chatting.
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-hidden relative">
      <div className="p-4 border-b border-slate-800 shrink-0">
        <h2 className="font-semibold">Chat with {other}</h2>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {rows.map((m) => {
          const bubbleTone = m.mine
            ? "bg-indigo-600 text-white"
            : "bg-slate-800 text-slate-100";
          const metaTone = m.mine ? "text-indigo-100" : "text-slate-400";

          return (
            <div
              key={m.key}
              className={`flex ${m.mine ? "justify-end" : "justify-start"}`}
            >
              <div className="relative inline-block group">
                {m.mine && !m.deleted && m.id && (
                  <button
                    type="button"
                    title="Delete for everyone"
                    onClick={() => {
                      if (confirm("Delete this message for everyone?"))
                        onDelete?.(m.id);
                    }}
                    className="
                      absolute top-1/2 -translate-y-1/2 -left-10
                      opacity-0 group-hover:opacity-100 transition-opacity duration-150
                      z-10 focus:outline-none focus-visible:opacity-100
                      inline-flex items-center justify-center w-8 h-8 rounded-full
                      bg-slate-900/90 ring-1 ring-slate-700 shadow
                      hover:bg-red-500/10
                    "
                  >
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      className="w-4 h-4 text-slate-300 group-hover:text-red-400 transition-colors"
                    >
                      <path
                        d="M9 4h6M7 7h10l-.7 11a2 2 0 0 1-2 1.9H9.7a2 2 0 0 1-2-1.9L7 7Zm3 3v6m4-6v6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                )}

                <div
                  className={[
                    "w-fit max-w-xs sm:max-w-sm md:max-w-md lg:max-w-lg xl:max-w-xl 2xl:max-w-2xl",
                    "min-w-24 sm:min-w-28",
                    "rounded-2xl px-4 py-2 shadow",
                    "break-words whitespace-pre-wrap",
                    bubbleTone,
                  ].join(" ")}
                >
                  {m.deleted ? (
                    <div className={`text-xs italic ${metaTone}`}>
                      Message deleted
                    </div>
                  ) : m.file ? (
                    <FileBlock file={m.file} mine={m.mine} />
                  ) : (
                    <div className="text-sm">{m.text}</div>
                  )}

                  <div
                    className={[
                      "mt-1 text-[10px] flex items-center gap-1",
                      m.mine
                        ? "justify-end text-right"
                        : "justify-start text-left",
                      metaTone,
                    ].join(" ")}
                  >
                    {m.time.toLocaleString()}
                    {!m.deleted && m.mine && (
                      <span title={m.read ? "Read" : "Sent"}>
                        {m.read ? "✓✓" : "✓"}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={handleSend}
        className="p-3 border-t border-slate-800 flex items-center gap-2 shrink-0"
      >
        <button
          type="button"
          onClick={onPickFile}
          className="px-3 py-2 rounded-full border border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700"
          title="Attach file"
        >
          📎
        </button>
        <input
          className="flex-1 border border-slate-700 rounded-full px-4 py-2 bg-slate-800 text-slate-100 placeholder-slate-400"
          placeholder="Type a message..."
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={busy}
        />
        <button
          className="px-4 py-2 rounded-full bg-indigo-600 text-white hover:bg-indigo-500"
          disabled={busy}
        >
          Send
        </button>
      </form>
      {busy && (
        <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm grid place-items-center z-20">
          <div className="flex items-center gap-3">
            <span className="inline-block w-6 h-6 rounded-full border-2 border-slate-300 border-t-transparent animate-spin" />
            <span className="text-sm text-slate-200">
              Encrypting & sending…
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function looksLikeImage(file) {
  const mime = (file?.mime || "").toLowerCase();
  const name = (file?.name || "").toLowerCase();
  if (mime.startsWith("image/")) return true;
  return [
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".bmp",
    ".avif",
    ".heic",
    ".heif",
  ].some((ext) => name.endsWith(ext));
}

function FileBlock({ file, mine }) {
  const metaTone = mine ? "text-indigo-100" : "text-slate-400";
  const linkTone = mine ? "text-white" : "text-indigo-300";
  const name =
    file?.name ||
    (file?.url ? file.url.split("/").slice(-1)[0] : "Download file");

  return (
    <div className="space-y-1">
      {looksLikeImage(file) && (
        <img
          src={file.url}
          alt={name}
          className="rounded-lg max-h-64 object-contain w-full"
          onError={(e) => (e.currentTarget.style.display = "none")}
        />
      )}
      <a
        href={file.url}
        download={name}
        className={`${linkTone} underline text-sm break-words`}
      >
        {name}
      </a>
      {typeof file.size === "number" && (
        <div className={`text-[10px] ${metaTone}`}>
          {(file.size / 1024).toFixed(1)} KB
        </div>
      )}
    </div>
  );
}
