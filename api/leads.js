// api/leads.js - Simpan leads dari form (versi aman)
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
import { supabaseFetch, parseBody, rateLimited, normalizePhone } from "./_lib.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  if (rateLimited(req, 5, 60_000)) return res.status(429).json({ ok: false, error: "Terlalu banyak kiriman, coba lagi nanti." });

  const b = parseBody(req);
  if (b.website) return res.status(200).json({ ok: true }); // honeypot: kolom tersembunyi yang hanya diisi bot

  const nama = String(b.nama || "").trim().slice(0, 80);
  const whatsapp = normalizePhone(b.whatsapp);
  const pesan = String(b.pesan || "").trim().slice(0, 1000);
  if (!nama || whatsapp.length < 10 || whatsapp.length > 15) return res.status(400).json({ ok: false, error: "Nama dan nomor WhatsApp wajib diisi dengan benar." });

  const r = await supabaseFetch("leads", "POST", { nama, whatsapp, pesan });
  if (!r.ok) { console.error("GAGAL INSERT LEAD:", r.text); return res.status(500).json({ ok: false, error: "Gagal menyimpan data." }); }
  return res.status(200).json({ ok: true }); // tidak mengembalikan isi database ke browser
}
