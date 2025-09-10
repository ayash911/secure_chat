import React, { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { api, setBase } from "./utils/api";
import {
  generateKeyPair,
  hasLocalPrivateKey,
  getLocalPublicKey,
  loadDecryptedPrivateKey,
  makeAesKey,
  encryptWithAesKey,
  decryptAndExtractAes,
} from "./utils/pgp";

import UserList from "./components/UserList";
import ChatWindow from "./components/ChatWindow";
import { Receipt } from "lucide-react";

const defaultServer =
  localStorage.getItem("sc:sessionServer") ||
  import.meta.env.VITE_API_URL ||
  "http://localhost:3001";

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}
function base64ToBlob(b64, mime = "application/octet-stream") {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export default function App() {
  const [serverUrl, setServerUrl] = useState(defaultServer);
  const [username, setUsername] = useState(
    localStorage.getItem("sc:sessionUser") || ""
  );
  const [password, setPassword] = useState("");
  const [loggedIn, setLoggedIn] = useState(false);
  const [users, setUsers] = useState([]);
  const [selected, setSelected] = useState(null);
  const [messages, setMessages] = useState([]);
  const [myPublicKey, setMyPublicKey] = useState(null);
  const [myPrivateKey, setMyPrivateKey] = useState(null);
  const [busy, setBusy] = useState(false);
  const socketRef = useRef(null);
  const chatBottomRef = useRef(null);
  const [unreadCounts, setUnreadCounts] = useState({});
  const selectedRef = useRef(null);
  const [sendingFile, setSendingFile] = useState(false);

  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  useEffect(() => {
    setBase(serverUrl);
  }, [serverUrl]);

  useEffect(() => {
    if (chatBottomRef.current) {
      chatBottomRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages]);

  useEffect(() => {
    if (!loggedIn) return;
    const socket = io(serverUrl, { transports: ["websocket"] });
    socketRef.current = socket;

    socket.on("connect", () => {
      socket.emit("auth", { username });
    });

    socket.on("users", (u) => setUsers(u));

    socket.on("message:status", ({ type, ids }) => {
      if (type === "read" && Array.isArray(ids) && ids.length) {
        setMessages((m) =>
          m.map((mm) =>
            mm._id && ids.includes(String(mm._id)) ? { ...mm, read: true } : mm
          )
        );
      }
    });

    socket.on("message:deleted", ({ id }) => {
      setMessages((m) =>
        m.map((mm) =>
          String(mm._id) === String(id)
            ? { ...mm, deleted: true, plaintext: "" }
            : mm
        )
      );
    });

    socket.on("message", async (msg) => {
      const currSelected = selectedRef.current;
      const isBetweenUs =
        currSelected &&
        ((msg.from === currSelected && msg.to === username) ||
          (msg.from === username && msg.to === currSelected));

      try {
        const { plaintext: plain } = await decryptAndExtractAes(
          msg.ciphertext,
          myPrivateKey
        );

        let parsed,
          attach = null;
        try {
          parsed = JSON.parse(plain);
        } catch {}
        if (parsed && parsed.type === "file" && parsed.b64) {
          const blob = base64ToBlob(
            parsed.b64,
            parsed.mime || "application/octet-stream"
          );
          const url = URL.createObjectURL(blob);
          attach = {
            url,
            name: parsed.name,
            mime: parsed.mime,
            size: parsed.size,
          };
        }

        if (
          msg.to === username &&
          (!currSelected || msg.from !== currSelected)
        ) {
          setUnreadCounts((prev) => ({
            ...prev,
            [msg.from]: (prev[msg.from] || 0) + 1,
          }));
        }

        if (isBetweenUs) {
          setMessages((m) => [
            ...m,
            { ...msg, plaintext: plain, file: attach },
          ]);

          if (msg.from === currSelected && msg.to === username) {
            await api.post("/api/message/read", {
              me: username,
              other: currSelected,
            });
            setUnreadCounts((prev) => ({ ...prev, [currSelected]: 0 }));
          }
        }
      } catch {}
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [loggedIn, serverUrl, username, myPrivateKey]);

  async function handleLogin(e) {
    e.preventDefault();
    if (!username.trim() || !password) {
      alert("Enter username and password");
      return;
    }
    setBusy(true);
    try {
      localStorage.setItem("sc:sessionServer", serverUrl);

      const hasKey = hasLocalPrivateKey(username);

      if (!hasKey) {
        const avail = await api.get("/api/username-available", { username });
        if (!avail.ok) throw new Error(avail.error || "CHECK_FAILED");

        if (avail.available) {
          const { publicKey } = await generateKeyPair(username, password);
          setMyPublicKey(publicKey);
          const reg = await api.post("/api/login", { username, publicKey });
          if (!reg.ok) throw new Error(reg.error || "Registration failed");
        } else {
          alert("User exists on server but this device has no private key.");
          setBusy(false);
          return;
        }
      } else {
        const pub = getLocalPublicKey(username);
        const resp = await api.post("/api/login", { username, publicKey: pub });
        if (!resp.ok) throw new Error(resp.error || "Login failed");
        setMyPublicKey(pub || resp.user?.publicKey || null);
      }

      const decPriv = await loadDecryptedPrivateKey(username, password);
      setMyPrivateKey(decPriv);
      setLoggedIn(true);
      localStorage.setItem("sc:sessionUser", username);

      const ul = await api.get("/api/users");
      if (ul.ok) setUsers(ul.users);
      const uc = await api.get("/api/unread", { me: username });
      if (uc.ok) {
        const map = {};
        for (const row of uc.unread) map[row.from] = row.count;
        setUnreadCounts(map);
      }
    } catch (e) {
      console.error(e);
      alert("Login error: " + (e.message || e));
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    await api.post("/api/logout", { username });
    setLoggedIn(false);
    setUsers([]);
    setSelected(null);
    setMessages([]);
    setPassword("");
    setMyPrivateKey(null);
    localStorage.removeItem("sc:sessionUser");
  }

  async function sendFile(file) {
    if (!selected) return alert("Select a user to chat");
    const recipient = users.find((u) => u.username === selected);
    if (!recipient) return alert("Recipient not found");

    setSendingFile(true);
    try {
      const b64 = await fileToBase64(file);
      const payloadObj = {
        type: "file",
        name: file.name,
        mime: file.type || "application/octet-stream",
        size: file.size,
        b64,
      };
      const recipients = [recipient.publicKey, myPublicKey].filter(Boolean);
      const aes = await makeAesKey("aes256");
      const ciphertext = await encryptWithAesKey(
        JSON.stringify(payloadObj),
        recipients,
        aes,
        "aes256"
      );

      const saved = await api.post("/api/message", {
        from: username,
        to: recipient.username,
        ciphertext,
        kind: "file",
      });
      if (!saved.ok) return alert(saved.error || "Send failed");

      const blob = base64ToBlob(b64, payloadObj.mime);
      const url = URL.createObjectURL(blob);

      setMessages((m) => [
        ...m,
        {
          _id: saved.message?._id,
          from: username,
          to: recipient.username,
          createdAt: saved.message.createdAt,
          read: !!saved.message.read,
          kind: "file",
          plaintext: JSON.stringify(payloadObj),
          file: {
            url,
            name: payloadObj.name,
            mime: payloadObj.mime,
            size: payloadObj.size,
          },
        },
      ]);
    } finally {
      setSendingFile(false);
    }
  }

  async function deleteMessageForEveryone(id) {
    const resp = await api.post("/api/message/delete", { id, by: username });
    if (!resp.ok) return alert(resp.error || "Delete failed");

    setMessages((m) =>
      m.map((mm) =>
        String(mm._id) === String(id)
          ? { ...mm, deleted: true, plaintext: "" }
          : mm
      )
    );
  }

  function pickAndSendFile() {
    const input = document.createElement("input");
    input.type = "file";
    input.onchange = () => {
      const f = input.files?.[0];
      if (f) sendFile(f);
    };
    input.click();
  }

  async function openChat(user) {
    setSelected(user.username);
    const resp = await api.get("/api/messages", {
      userA: username,
      userB: user.username,
      limit: 200,
    });
    if (!resp.ok) {
      alert(resp.error || "Failed to load messages");
      return;
    }
    const out = [];
    for (const msg of resp.messages) {
      try {
        const { plaintext: plain } = await decryptAndExtractAes(
          msg.ciphertext,
          myPrivateKey
        );

        let parsed,
          attach = null;
        try {
          parsed = JSON.parse(plain);
        } catch {}
        if (parsed && parsed.type === "file" && parsed.b64) {
          const blob = base64ToBlob(
            parsed.b64,
            parsed.mime || "application/octet-stream"
          );
          const url = URL.createObjectURL(blob);
          attach = {
            url,
            name: parsed.name,
            mime: parsed.mime,
            size: parsed.size,
          };
        }

        out.push({ ...msg, plaintext: plain, file: attach });
      } catch {}
    }
    setMessages(out);

    await api.post("/api/message/read", { me: username, other: user.username });
    setUnreadCounts((prev) => ({ ...prev, [user.username]: 0 }));
  }

  async function sendMessage(text) {
    if (!text.trim()) return alert("Cannot send empty message");
    if (!selected) return alert("Select a user to chat");

    const recipient = users.find((u) => u.username === selected);
    if (!recipient) return alert("Recipient not found");

    const recipients = [recipient.publicKey, myPublicKey].filter(Boolean);
    const aes = await makeAesKey("aes256");
    const ciphertext = await encryptWithAesKey(text, recipients, aes, "aes256");
    const payload = { from: username, to: recipient.username, ciphertext };

    const saved = await api.post("/api/message", payload);
    if (!saved.ok) return alert(saved.error || "Send failed");

    const msg = {
      _id: saved.message?._id,
      ...payload,
      createdAt: saved.message.createdAt,
      read: !!saved.message.read,
      plaintext: text,
    };
    setMessages((m) => [...m, msg]);
  }

  return (
    <div className="min-h-screen h-screen flex flex-col overflow-hidden bg-slate-950 text-slate-100">
      <header className="p-4 shadow flex items-center shrink-0 bg-slate-900 border-b border-slate-800 justify-between">
        <h1 className="text-xl font-bold">🔐 Secure Chat</h1>
        <div className="flex items-center gap-3">
          {loggedIn ? (
            <>
              <span className="text-sm">
                Logged in as <b>{username}</b>
              </span>
              <button
                onClick={handleLogout}
                className="px-3 py-1 rounded bg-gray-800 text-white hover:bg-gray-700"
              >
                Logout
              </button>
            </>
          ) : null}
        </div>
      </header>

      {!loggedIn ? (
        <div className="flex-1 grid place-items-center p-6 overflow-hidden">
          <form
            onSubmit={handleLogin}
            className="w-full max-w-md bg-slate-900 border border-slate-800 p-6 rounded-2xl shadow space-y-4"
          >
            <div>
              <label className="block text-sm mb-1">Username</label>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full rounded px-3 py-2 border border-slate-700 bg-slate-800 text-slate-100 placeholder-slate-400"
              />
            </div>
            <div>
              <label className="block text-sm mb-1">
                Password (protects your private key locally)
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded px-3 py-2 border border-slate-700 bg-slate-800 text-slate-100 placeholder-slate-400"
              />
            </div>
            <button
              disabled={busy}
              className="w-full py-2 rounded bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-60"
            >
              {busy ? "Please wait..." : "Enter"}
            </button>
            <p className="text-xs text-slate-400 mt-1">
              First time with a new username? We’ll generate a local RSA keypair
              (private key encrypted with your password) and register your
              public key.
            </p>
          </form>
        </div>
      ) : (
        <div className="flex-1 p-4 overflow-hidden">
          <div className="grid grid-cols-12 gap-4 h-full">
            <aside className="col-span-12 md:col-span-4 lg:col-span-3 bg-slate-900 border border-slate-800 rounded-2xl shadow flex flex-col overflow-hidden">
              <UserList
                users={users}
                me={username}
                selected={selected}
                onSelect={openChat}
                unreadCounts={unreadCounts}
              />
            </aside>
            <main className="col-span-12 md:col-span-8 lg:col-span-9 bg-slate-900 border border-slate-800 rounded-2xl shadow flex flex-col overflow-hidden">
              <ChatWindow
                messages={messages}
                me={username}
                other={selected}
                onSend={sendMessage}
                onPickFile={pickAndSendFile}
                onDelete={deleteMessageForEveryone}
                bottomRef={chatBottomRef}
                busy={sendingFile}
              />
            </main>
          </div>
        </div>
      )}
    </div>
  );
}
