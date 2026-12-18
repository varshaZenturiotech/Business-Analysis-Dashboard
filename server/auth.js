import crypto from "node:crypto";
import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

const COOKIE = "bi_session", MAX_AGE = 8 * 3600;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const httpErr = (status, message) => Object.assign(new Error(message), { status });

// Users live in their OWN writable database (AUTH_MONGO_URI), never in the read-only analytics clusters.
async function openStore({ demo, env }) {
  if (demo || env.NODE_ENV === "test") {
    const m = new Map();
    const demoPw = await bcrypt.hash("Demo@1234", 10);
    m.set("demo@example.com", { name: "Demo User", email: "demo@example.com", pw: demoPw });
    if (env.NODE_ENV !== "test") console.log("Auth (demo): in-memory users. Sign in with demo@example.com / Demo@1234");
    return { find: async (e) => m.get(e) || null, insert: async (u) => { if (m.has(u.email)) throw httpErr(409, "An account with this email already exists."); m.set(u.email, u); } };
  }
  if (!env.AUTH_MONGO_URI) { console.error("Set AUTH_MONGO_URI (a writable connection) in server/.env for login."); process.exit(1); }
  const { MongoClient } = await import("mongodb");
  const client = new MongoClient(env.AUTH_MONGO_URI);
  await client.connect();
  const col = client.db(env.AUTH_DB_NAME || "bi_auth").collection("users");
  await col.createIndex({ email: 1 }, { unique: true });
  return {
    find: (email) => col.findOne({ email }),
    insert: async (u) => { try { await col.insertOne(u); } catch (e) { throw e.code === 11000 ? httpErr(409, "An account with this email already exists.") : e; } },
  };
}

export async function createAuth({ demo, env }) {
  const secret = env.JWT_SECRET || (demo ? crypto.randomBytes(32).toString("hex") : "");
  if (secret.length < 32) { console.error("Set JWT_SECRET (32+ random characters) in server/.env"); process.exit(1); }
  const store = await openStore({ demo, env });
  const domains = (env.ALLOWED_EMAIL_DOMAINS || "").split(",").map((d) => d.trim().toLowerCase()).filter(Boolean);
  const dummyHash = await bcrypt.hash("not-a-real-password", 12); // keeps login timing equal for unknown emails

  // Basic brute-force guard: 5 failed logins per email+IP per 15 minutes
  const fails = new Map();
  const key = (req, email) => `${req.ip}|${email}`;
  const blocked = (k) => { const f = fails.get(k); return f && f.n >= 5 && Date.now() - f.t < 15 * 60e3; };
  const fail = (k) => { const f = fails.get(k); fails.set(k, { n: f && Date.now() - f.t < 15 * 60e3 ? f.n + 1 : 1, t: Date.now() }); };

  const readToken = (req) => /(?:^|;\s*)bi_session=([^;]+)/.exec(req.headers.cookie || "")?.[1];
  const userFrom = (req) => { try { const p = jwt.verify(readToken(req), secret); return { name: p.name, email: p.sub }; } catch { return null; } };
  const startSession = (res, u) => {
    const token = jwt.sign({ name: u.name }, secret, { subject: u.email, expiresIn: MAX_AGE });
    res.setHeader("Set-Cookie", `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${MAX_AGE}${env.NODE_ENV === "production" ? "; Secure" : ""}`);
    return { name: u.name, email: u.email };
  };
  const wrap = (fn) => (req, res) => fn(req, res).catch((e) => e.status ? res.status(e.status).json({ error: e.message }) : (console.error(e), res.status(500).json({ error: "Server error" })));

  const router = express.Router();
  router.use(express.json({ limit: "10kb" }));

  router.post("/signup", wrap(async (req, res) => {
    const name = String(req.body?.name || "").trim(), email = String(req.body?.email || "").trim().toLowerCase(), password = String(req.body?.password || "");
    if (name.length < 2 || name.length > 80) throw httpErr(400, "Enter your full name.");
    if (!EMAIL.test(email)) throw httpErr(400, "Enter a valid email address.");
    if (password.length < 8 || password.length > 128) throw httpErr(400, "Use 8 to 128 characters for the password.");
    if (domains.length && !domains.includes(email.split("@")[1])) throw httpErr(403, `Sign-up is limited to: ${domains.map((d) => "@" + d).join(", ")}.`);
    const user = { name, email, pw: await bcrypt.hash(password, 12), createdAt: new Date() };
    await store.insert(user);
    res.status(201).json({ user: startSession(res, user) });
  }));

  router.post("/login", wrap(async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase(), password = String(req.body?.password || "");
    const k = key(req, email);
    if (blocked(k)) throw httpErr(429, "Too many attempts. Try again in 15 minutes.");
    const u = await store.find(email);
    const ok = await bcrypt.compare(password, u?.pw || dummyHash);
    if (!u || !ok) { fail(k); throw httpErr(401, "Email or password is incorrect."); }
    fails.delete(k);
    res.json({ user: startSession(res, u) });
  }));

  router.get("/me", (req, res) => { const u = userFrom(req); u ? res.json({ user: u }) : res.status(401).json({ error: "Not signed in" }); });
  router.post("/logout", (_req, res) => { res.setHeader("Set-Cookie", `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`); res.json({ ok: true }); });

  const requireAuth = (req, res, next) => { const u = userFrom(req); if (!u) return res.status(401).json({ error: "Sign in required" }); req.user = u; next(); };
  return { router, requireAuth };
}
