import express from "express";
import http from "http";
import { Server } from "socket.io";
import mongoose from "mongoose";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";
import rateLimit from "express-rate-limit";

const UserSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      unique: true,
      index: true,
      required: true,
      trim: true,
    },
    publicKey: { type: String, required: true },
    socketId: { type: String, default: null },
    online: { type: Boolean, default: false },
    lastSeen: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

const MessageSchema = new mongoose.Schema(
  {
    from: { type: String, required: true, index: true },
    to: { type: String, required: true, index: true },
    read: { type: Boolean, default: false, index: true },
    ciphertext: { type: String, required: true },
    kind: {
      type: String,
      enum: ["text", "file"],
      default: "text",
      index: true,
    },
    deleted: { type: Boolean, default: false, index: true },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: String, default: null },
    createdAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);
MessageSchema.index({ from: 1, to: 1, createdAt: 1 });

const User = mongoose.models.User || mongoose.model("User", UserSchema);
const Message =
  mongoose.models.Message || mongoose.model("Message", MessageSchema);

dotenv.config();

const app = express();
const server = http.createServer(app);
const allowedOrigins = ["http://localhost:5173", "http://172.20.10.2:5173", "https://secure-chat-1-6p74.onrender.com"];

if (process.env.CORS_ORIGIN) {
  allowedOrigins.push(
    ...process.env.CORS_ORIGIN.split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
}
const corsOptions = {
  origin(origin, cb) {
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
    return cb(new Error(`Not allowed by CORS: ${origin}`));
  },
  credentials: true,
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
};

app.use((req, res, next) => {
  res.header("Access-Control-Allow-Credentials", "true");
  next();
});

app.use(cors(corsOptions));

app.options("*", cors(corsOptions));
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    credentials: true,
    methods: ["GET", "POST"],
  },
});

app.use(
  helmet({
    contentSecurityPolicy: false,
  })
);
app.use(express.json({ limit: "100mb" }));
app.use(cors({ origin: allowedOrigins }));

const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
});
app.use("/api/", authLimiter);

const MONGODB_URI =
  process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/secure_chat";
mongoose.connect(MONGODB_URI, {
    serverSelectionTimeoutMS: 5000, // 5s timeout
  })

function publicUser(u) {
  return {
    username: u.username,
    publicKey: u.publicKey,
    online: u.online,
    lastSeen: u.lastSeen,
  };
}

async function broadcastUsers() {
  const users = await User.find({}).sort({ username: 1 }).lean();
  io.emit("users", users.map(publicUser));
}

app.get("/api/username-available", async (req, res) => {
  const { username } = req.query;
  if (!username || !username.trim()) {
    return res.status(400).json({ ok: false, error: "USERNAME_REQUIRED" });
  }
  const existing = await User.findOne({ username: username.trim() });
  res.json({ ok: true, available: !existing });
});

app.post("/api/login", async (req, res) => {
  try {
    const { username, publicKey } = req.body;
    if (!username || !username.trim()) {
      return res.status(400).json({ ok: false, error: "USERNAME_REQUIRED" });
    }
    const name = username.trim();

    let user = await User.findOne({ username: name });
    if (user) {
      if (publicKey && publicKey !== user.publicKey) {
        return res.status(409).json({ ok: false, error: "USERNAME_TAKEN" });
      }
      user.online = true;
      user.lastSeen = new Date();
      await user.save();
      await broadcastUsers();
      return res.json({ ok: true, user: publicUser(user) });
    }

    if (!publicKey) {
      return res
        .status(400)
        .json({ ok: false, error: "NO_PUBLIC_KEY_FOR_REGISTRATION" });
    }
    user = await User.create({
      username: name,
      publicKey,
      online: true,
      lastSeen: new Date(),
    });
    await broadcastUsers();
    return res.json({ ok: true, user: publicUser(user), registered: true });
  } catch (e) {
    console.error("Login error", e);
    res.status(500).json({ ok: false, error: "SERVER_ERROR" });
  }
});

app.post("/api/logout", async (req, res) => {
  try {
    const { username } = req.body;
    if (!username || !username.trim()) {
      return res.status(400).json({ ok: false, error: "USERNAME_REQUIRED" });
    }
    const user = await User.findOne({ username: username.trim() });
    if (user) {
      user.online = false;
      user.socketId = null;
      user.lastSeen = new Date();
      await user.save();
      await broadcastUsers();
    }
    res.json({ ok: true });
  } catch (e) {
    console.error("Logout error", e);
    res.status(500).json({ ok: false, error: "SERVER_ERROR" });
  }
});

app.get("/api/users", async (req, res) => {
  const users = await User.find({}).sort({ username: 1 }).lean();
  res.json({ ok: true, users: users.map(publicUser) });
});

app.get("/api/messages", async (req, res) => {
  try {
    const { userA, userB, limit = 100, before } = req.query;
    if (!userA || !userB) {
      return res.status(400).json({ ok: false, error: "MISSING_USERS" });
    }
    const query = {
      $or: [
        { from: userA, to: userB },
        { from: userB, to: userA },
      ],
    };
    if (before) {
      query.createdAt = { $lt: new Date(before) };
    }
    const msgs = await Message.find(query)
      .sort({ createdAt: -1 })
      .limit(Number(limit))
      .lean();
    res.json({ ok: true, messages: msgs.reverse() });
  } catch (e) {
    console.error("Get messages error", e);
    res.status(500).json({ ok: false, error: "SERVER_ERROR" });
  }
});

app.post("/api/message", async (req, res) => {
  try {
    const { from, to, ciphertext } = req.body;
    if (!from || !to || !ciphertext) {
      return res.status(400).json({ ok: false, error: "INVALID_BODY" });
    }

    const msg = await Message.create({
      from,
      to,
      ciphertext,
      read: false,
      createdAt: new Date(),
    });

    const recipient = await User.findOne({ username: to });
    if (recipient?.socketId) {
      io.to(recipient.socketId).emit("message", {
        _id: msg._id.toString(),
        from,
        to,
        ciphertext,
        read: msg.read,
        createdAt: msg.createdAt,
      });
    }
    res.json({ ok: true, message: msg });
  } catch (e) {
    console.error("Message error", e);
    res.status(500).json({ ok: false, error: "SERVER_ERROR" });
  }
});

app.get("/api/unread", async (req, res) => {
  try {
    const me = (req.query.me || "").trim();
    if (!me) return res.status(400).json({ ok: false, error: "ME_REQUIRED" });

    const rows = await Message.aggregate([
      { $match: { to: me, read: false } },
      {
        $group: {
          _id: "$from",
          count: { $sum: 1 },
          lastAt: { $max: "$createdAt" },
        },
      },
      { $project: { _id: 0, from: "$_id", count: 1, lastAt: 1 } },
      { $sort: { lastAt: -1 } },
    ]);

    res.json({ ok: true, unread: rows });
  } catch (e) {
    console.error("Unread counts error", e);
    res.status(500).json({ ok: false, error: "SERVER_ERROR" });
  }
});

app.post("/api/message/read", async (req, res) => {
  try {
    const { me, other } = req.body;
    if (!me || !other) {
      return res.status(400).json({ ok: false, error: "MISSING_USERS" });
    }

    const unread = await Message.find({ from: other, to: me, read: false })
      .select("_id")
      .lean();
    const ids = unread.map((d) => d._id);

    if (ids.length) {
      await Message.updateMany({ _id: { $in: ids } }, { $set: { read: true } });

      const sender = await User.findOne({ username: other });
      if (sender?.socketId) {
        io.to(sender.socketId).emit("message:status", {
          type: "read",
          ids: ids.map(String),
          by: me,
        });
      }
    }

    res.json({ ok: true, modified: ids.length, ids: ids.map(String) });
  } catch (e) {
    console.error("Mark read error", e);
    res.status(500).json({ ok: false, error: "SERVER_ERROR" });
  }
});

app.post("/api/message/delete", async (req, res) => {
  try {
    const { id, by } = req.body || {};
    if (!id || !by)
      return res.status(400).json({ ok: false, error: "BAD_REQUEST" });

    const msg = await Message.findById(id);
    if (!msg) return res.status(404).json({ ok: false, error: "NOT_FOUND" });

    if (msg.from !== by) {
      return res.status(403).json({ ok: false, error: "NOT_ALLOWED" });
    }

    await Message.updateOne(
      { _id: id },
      {
        $set: {
          ciphertext: null,
          deleted: true,
          deletedAt: new Date(),
          deletedBy: by,
        },
      }
    );

    const a = await User.findOne({ username: msg.from });
    const b = await User.findOne({ username: msg.to });
    if (a?.socketId)
      io.to(a.socketId).emit("message:deleted", { id: String(id) });
    if (b?.socketId)
      io.to(b.socketId).emit("message:deleted", { id: String(id) });

    res.json({ ok: true, id: String(id) });
  } catch (e) {
    console.error("Delete message error", e);
    res.status(500).json({ ok: false, error: "SERVER_ERROR" });
  }
});

const disconnectTimers = new Map();

io.on("connection", (socket) => {
  socket.on("auth", async ({ username }) => {
    if (!username) return;
    const user = await User.findOne({ username });
    if (!user) return;
    if (disconnectTimers.has(username)) {
      clearTimeout(disconnectTimers.get(username));
      disconnectTimers.delete(username);
    }
    user.socketId = socket.id;
    user.online = true;
    user.lastSeen = new Date();
    await user.save();
    await broadcastUsers();
  });

  socket.on("disconnect", async () => {
    try {
      const user = await User.findOne({ socketId: socket.id });
      if (user) {
        const timer = setTimeout(async () => {
          const still = await User.findOne({ username: user.username });
          if (still && !still.socketId) {
            still.online = false;
            still.lastSeen = new Date();
            await still.save();
            await broadcastUsers();
          }
          disconnectTimers.delete(user.username);
        }, 3000);
        disconnectTimers.set(user.username, timer);
        user.socketId = null;
        await user.save();
      }
    } catch {}
  });
});


const PORT = process.env.PORT || 3001;
const HOST = "0.0.0.0";
server.listen(PORT, HOST, () => {
  console.log(`Server running on http://${HOST}:${PORT}`);
});
