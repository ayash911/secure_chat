# Secure Chat
End‑to‑end encrypted chat built with React (Vite) + Node/Express + Socket.IO + MongoDB, using OpenPGP.js for the crypto. 
We wrote this to keep the server blind to message content while still getting a simple, responsive UI.

---

## Why this exists
We wanted a small, understandable codebase that shows **real E2E** without complicated key servers.
Keys are generated in the browser, public keys go to the server once, and every message uses a fresh AES session key that’s wrapped (with RSA) for both sender and recipient. 
The server only sees ciphertext and routing metadata.

---

## What you get
- End‑to‑end encryption (hybrid PGP: AES session key + RSA‑3072 wrapping)
- Client‑side keypair generation and passphrase‑protected private keys (stored locally)
- Real‑time delivery and presence using Socket.IO
- Text and file messages (files go as base64 inside the encrypted payload)
- Simple API with rate‑limit, CORS and basic security headers
- MongoDB persistence with minimal, indexed schemas

---

## Project files (important files)
```
server.js      # Express API + Socket.IO + Mongoose models
index.html     # Vite entry
main.jsx       # React root
App.jsx        # App shell: login, sockets, encryption hooks
UserList.jsx   # Sidebar (presence, unread)
ChatWindow.jsx # Chat UI (send, read, delete-for-all)
pgp.js         # Crypto helpers (OpenPGP.js)
api.js         # Tiny fetch wrapper
index.css      # Tailwind Styles
```

---

## Crypto flow
This is a classic **hybrid PGP** design.

1) **Keys (client‑side)**
- On first use, the browser generates an **RSA‑3072** keypair.
- The **private key** is encrypted with your passphrase and saved in `localStorage` as `sc:<username>:priv`.
- The **public key** is sent to the server once and stored alongside your username.

2) **Sending**
- Build a payload (text or file metadata + base64).
- Create a random **AES session key** (default AES‑256).
- Encrypt the payload with the AES key.
- Wrap the AES key for **both** the recipient’s **and** your own public key (so you can read your own sent messages).
- Send the armored ciphertext to the server. No plaintext leaves the client.

3) **Receiving**
- Fetch ciphertext, unlock your private key with your passphrase, unwrap the AES key, then decrypt the payload.
- For files, reconstruct a `Blob` from base64 to preview/download.

**On the server / database:** we store `from`, `to`, timestamps, boolean flags, and the **ciphertext**. That’s it — the server can’t decrypt it.

---

## What we store vs what we never store
**Stored (plaintext):**
- `User`: `username`, `publicKey`, presence info (`socketId`, `online`, `lastSeen`)
- `Message`: `from`, `to`, `read`, `deleted*` flags, timestamps, and `ciphertext` (armored PGP)

**Never stored or sent to server:**
- Your decrypted private key
- Your message plaintext or files in the clear

---

## Data model (MongoDB)
### User
```js
{
  username:  String (unique, index, required),
  publicKey: String (required),
  socketId:  String | null,
  online:    Boolean,
  lastSeen:  Date,
  createdAt: Date,
  updatedAt: Date
}
```
### Message
```js
{
  from:       String (index, required),
  to:         String (index, required),
  read:       Boolean (default: false, index),
  ciphertext: String (required),   
  kind:       "text" | "file",
  deleted:    Boolean (default: false, index),
  deletedAt:  Date | null,
  deletedBy:  String | null,
  createdAt:  Date,
  updatedAt:  Date
}
```

---

## API
Base URL defaults to `http://localhost:3001` (configurable with `VITE_API_URL` on the client).

### GET /api/username-available?username=<name>
Check if a name is free.
```json
{ "ok": true, "available": true }
```

### POST /api/login
Register or log in.
```json
{ "username": "alice", "publicKey": "-----BEGIN PGP PUBLIC KEY BLOCK-----..." }
```
- If user exists and `publicKey` matches or is omitted, it’s a login.
- If user doesn’t exist, `publicKey` is required (registration).
- Response:
```json
{ "ok": true, "user": { "username": "alice", "publicKey": "...", "online": true, "lastSeen": "..." }, "registered": false }
```

### POST /api/logout
Body: `{ "username": "alice" }` → marks offline.

### GET /api/users
List users (includes `online`, `lastSeen`, `publicKey`).

### GET /api/messages?userA=<alice>&userB=<bob>&limit=100&before=<ISO>
Two‑party conversation. Returns newest first (client usually reverses).

### POST /api/message
Send a message (ciphertext only).
```json
{ "from": "alice", "to": "bob", "ciphertext": "-----BEGIN PGP MESSAGE-----..." }
```

### GET /api/unread?me=<alice>
Unread counts grouped by sender.

### POST /api/message/read
Mark all incoming messages from `other` as read.
```json
{ "me": "alice", "other": "bob" }
```

### POST /api/message/delete
Sender‑side delete for everyone.
```json
{ "id": "<messageId>", "by": "alice" }
```

**Possible error codes:**  
`USERNAME_REQUIRED`, `USERNAME_TAKEN`, `NO_PUBLIC_KEY_FOR_REGISTRATION`, `INVALID_BODY`, `MISSING_USERS`, `ME_REQUIRED`, `BAD_REQUEST`, `NOT_FOUND`, `NOT_ALLOWED`, `SERVER_ERROR`

---

## Socket events
- **client → server**
  - `auth` → `{ username }`

- **server → client**
  - `users` → presence list `[{ username, publicKey, online, lastSeen }]`
  - `message` → a newly saved message for the recipient
  - `message:status` → read receipts `{ type:"read", ids:[...], by: "alice" }`
  - `message:deleted` → `{ id }`

Presence lifecycle: on `auth`, mark online and broadcast `users`; on disconnect, mark offline and broadcast again.

## Local setup
**Backend env**
```
MONGODB_URI=mongodb://127.0.0.1:27017/secure_chat   # or Atlas URI
CORS_ORIGIN=http://localhost:5173                   # comma‑separate for more
PORT=3001
```

**Run server**
```bash
npm i
node server.js
```

**Frontend env**
```
VITE_API_URL=http://localhost:3001
```

**Run client (Vite)**
```bash
npm i
npm run dev
```
##  Live Demo

This project is **deployed and live**:

- **Web App:** https://secure-chat-1-6p74.onrender.com/
- **API / WebSocket:** https://secure-chat-zbb9.onrender.com
