// api/verify-license.js - Cek Order ID / Kode Akses VIP dari aplikasi (server-side)
// Aplikasi tidak lagi membaca tabel lisensi langsung, jadi daftar kode pelanggan tidak bisa diintip.
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
import { supabaseFetch, parseBody, rateLimited } from "./_lib.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ valid: false, message: "Method not allowed" });
  if (rateLimited(req, 15, 60_000)) return res.status(429).json({ valid: false, message: "Terlalu banyak percobaan. Coba lagi 1 menit lagi." });

  const body = parseBody(req);
  const code = String(body.code || "").replace(/^Order ID:\s*/i, "").replace(/^#+/, "").trim().toUpperCase();
  if (!code || code.length > 64 || !/^[A-Z0-9_-]+$/.test(code)) return res.status(200).json({ valid: false, message: "Format Order ID / kode tidak valid." });

  try {
    const r = await supabaseFetch(`warungads_licenses?order_id=eq.${encodeURIComponent(code)}&select=order_id,buyer_name,is_active&limit=1`, "GET");
    if (!r.ok) return res.status(502).json({ valid: false, message: "Server lisensi sedang gangguan. Coba lagi sebentar." });
    const row = Array.isArray(r.data) ? r.data[0] : null;
    if (row && row.is_active) return res.status(200).json({ valid: true, buyerName: row.buyer_name || "Member VIP", code: row.order_id });
    return res.status(200).json({ valid: false, message: "Order ID belum terdaftar atau pembayaran belum lunas." });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ valid: false, message: "Server error." });
  }
}
