// src/lib/paymentReturn.js
const KEY = "jobnix:payReturn";

// Runs as soon as this file is imported, before any redirect can drop the query string.
try {
  const params = new URLSearchParams(window.location.search);
  if (params.get("ai_pay") || params.get("payment")) {
    sessionStorage.setItem(KEY, JSON.stringify({ search: window.location.search, at: Date.now() }));
  }
} catch {}

export function getPaymentReturn() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || "null");
    if (!saved || Date.now() - saved.at > 5 * 60 * 1000) return null;
    return new URLSearchParams(saved.search);
  } catch {
    return null;
  }
}

export function clearPaymentReturn() {
  try { sessionStorage.removeItem(KEY); } catch {}
}