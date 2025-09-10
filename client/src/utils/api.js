let BASE = import.meta.env.VITE_API_URL || "http://localhost:3001";

export function setBase(url) {
  if (url) BASE = url.replace(/\/+$/, "");
}

async function get(path, params = {}) {
  const url = new URL(BASE + path);
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null) url.searchParams.set(k, v);
  });
  const res = await fetch(url.toString(), { credentials: "include" });
  return res.json();
}

async function post(path, body = {}) {
  const res = await fetch(BASE + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    credentials: "include",
  });
  return res.json();
}

export const api = {
  get,
  post,
  get BASE() {
    return BASE;
  },
};
