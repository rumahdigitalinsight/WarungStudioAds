// api/orderhero.js - Webhook OrderHero -> Supabase + Fonnte (versi aman)
// Env di Vercel yang wajib ada:
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, FONNTE_TOKEN
//   ORDERHERO_WEBHOOK_SECRET  -> kata sandi bebas buatan Anda (min. 24 karakter acak)
// Di OrderHero (Webhook "Lisensi WarungAds Pro") tambahkan Header kustom:
//   x-webhook-secret: <isi yang sama dengan ORDERHERO_WEBHOOK_SECRET>
// (alternatif: tambahkan ?secret=<ORDERHERO_WEBHOOK_SECRET> di akhir URL webhook)
import { supabaseFetch, parseBody, safeEqual, normalizePhone } from "./_lib.js";

function generateLicenseCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const rand = (n) => { const b = new Uint8Array(n); globalThis.crypto.getRandomValues(b); return Array.from(b, (x) => chars[x % chars.length]).join(""); };
  return `WARUNGADS-${rand(6)}-${rand(4)}`;
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  // 0. Hanya OrderHero (yang tahu secret) boleh memanggil webhook ini
  const secret = process.env.ORDERHERO_WEBHOOK_SECRET;
  const given = req.query?.secret || req.headers["x-webhook-secret"] || "";
  if (!secret || !safeEqual(given, secret)) return res.status(401).json({ ok: false, error: "unauthorized" });

  try {
    const raw = parseBody(req);
    const d = raw.data || raw.order || raw;

    const orderId = String(d.order_id || d.id || d.orderId || "").trim();
    const buyerName = String(d.customer_name || d.buyer_name || d.name || "Member VIP").slice(0, 80);
    const buyerEmail = String(d.customer_email || d.email || "").slice(0, 120);
    const buyerPhone = normalizePhone(d.customer_phone || d.buyer_phone || d.phone || d.whatsapp || "");
    const statusRaw = String(d.status || d.payment_status || d.paymentStatus || "").toLowerCase();
    const amount = Number(d.amount || d.total || 99000) || 99000;
    const productName = String(d.product_name || d.product || "WARUNGADS STUDIO PRO").slice(0, 120);

    if (!orderId) return res.status(400).json({ ok: false, error: "order_id kosong" });

    // Hanya proses kalau sudah lunas
    const isPaid = ["paid", "success", "lunas", "completed", "settlement"].includes(statusRaw);
    if (!isPaid) return res.status(200).json({ ok: true, skipped: "belum lunas: " + statusRaw });

    // 1. Sudah pernah diproses? (OrderHero bisa mengirim webhook lebih dari sekali)
    const checkOrder = await supabaseFetch(`orders?order_id=eq.${encodeURIComponent(orderId)}&select=order_id`, "GET");
    if (checkOrder.ok && Array.isArray(checkOrder.data) && checkOrder.data.length > 0) {
      return res.status(200).json({ ok: true, duplicate: true });
    }

    // 2. Generate kode lisensi SEKALI, dipakai untuk DB dan WA
    const licenseCode = generateLicenseCode();

    // 3. Simpan order. Kolom order_id harus UNIQUE (lihat SQL) -> webhook ganda yang datang bersamaan ditolak di sini
    const ordRes = await supabaseFetch("orders", "POST", [{
      order_id: orderId,
      customer_name: buyerName,
      customer_email: buyerEmail,
      customer_phone: buyerPhone,
      status: "paid",
      product_name: productName,
      amount,
      payment_method: d.payment_method || "OrderHero",
      raw: d,
    }]);
    if (!ordRes.ok) {
      if (ordRes.status === 409) return res.status(200).json({ ok: true, duplicate: true });
      console.error("GAGAL INSERT ORDER:", ordRes.text);
      return res.status(500).json({ ok: false, error: "gagal simpan order" });
    }

    // 4. Simpan lisensi
    const licRes = await supabaseFetch("warungads_licenses", "POST", [{
      order_id: licenseCode,
      buyer_name: buyerName,
      buyer_phone: buyerPhone,
      payment_status: "paid",
      is_active: true,
    }]);
    if (!licRes.ok) {
      console.error("GAGAL INSERT LICENSE:", licRes.text);
      return res.status(500).json({ ok: false, error: "gagal simpan lisensi" });
    }

    // 5. Kirim WA setelah DB berhasil
    if (buyerPhone) {
      const waMessage = `✅ Pembayaran Berhasil! Terima kasih ${buyerName} 🙏

🎉 Selamat! Akses WARUNGADS STUDIO PRO kamu sudah AKTIF.

🔑 KODE AKSES KAMU:
${licenseCode}

📲 Cara Aktivasi:
1. Buka https://warungadsstudio.vercel.app/app
2. Ketuk Upgrade VIP, masukkan Kode Akses di atas
3. Ketuk AKTIFKAN LISENSI SEKARANG

💡 Pasang di HP: ketuk tombol "Pasang Aplikasi" agar WarungAds muncul seperti aplikasi.

Simpan kode ini baik-baik ya!`;
      const wa = await fetch("https://api.fonnte.com/send", {
        method: "POST",
        headers: { Authorization: process.env.FONNTE_TOKEN, "Content-Type": "application/json" },
        body: JSON.stringify({ target: buyerPhone, message: waMessage }),
      }).then((r) => r.text()).catch((e) => "ERR " + e.message);
      if (!/"status"\s*:\s*true/.test(wa)) console.error("FONNTE GAGAL:", wa);
    } else {
      console.error("NOMOR WA KOSONG untuk order", orderId);
    }

    // Kode lisensi TIDAK dikembalikan di respons (hanya dikirim via WA)
    return res.status(200).json({ ok: true, order_id: orderId });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, error: "server error" });
  }
}
