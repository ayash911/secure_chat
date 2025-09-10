import React from "react";

export default function UserList({
  users,
  me,
  selected,
  onSelect,
  unreadCounts = {},
}) {
  const others = users.filter((u) => u.username !== me);

  return (
    <div className="h-full flex flex-col">
      <div className="p-4 border-b border-slate-800">
        <h2 className="font-semibold">Users</h2>
      </div>

      <ul className="flex-1 overflow-auto divide-y divide-slate-800">
        {others.map((u) => {
          const cnt = unreadCounts[u.username] || 0;
          const isActive = selected === u.username;

          return (
            <li
              key={u.username}
              onClick={() => onSelect(u)}
              className={[
                "p-3 cursor-pointer flex items-center justify-between",
                "hover:bg-slate-800 transition-colors",
                isActive ? "bg-slate-800 ring-1 ring-slate-700" : "",
                "focus:outline-none",
              ].join(" ")}
            >
              <div className="min-w-0">
                <div className="font-medium flex items-center gap-2 text-slate-100">
                  <span className="truncate">{u.username}</span>
                  {cnt > 0 && (
                    <span
                      className="inline-flex items-center justify-center min-w-5 h-5 px-1.5
                                 rounded-full text-xs font-semibold bg-indigo-600 text-white"
                    >
                      {cnt}
                    </span>
                  )}
                </div>

                <div className="text-xs text-slate-400 mt-0.5">
                  {u.online
                    ? "Online"
                    : `Offline • last seen ${new Date(
                        u.lastSeen
                      ).toLocaleString()}`}
                </div>
              </div>

              <span
                className={[
                  "w-2.5 h-2.5 rounded-full shrink-0",
                  u.online ? "bg-emerald-500" : "bg-slate-600",
                ].join(" ")}
              />
            </li>
          );
        })}

        {others.length === 0 && (
          <li className="p-3 text-sm text-slate-400">No other users yet.</li>
        )}
      </ul>
    </div>
  );
}
