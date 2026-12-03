// api/orderhero.js - Webhook OrderHero -> Supabase + Fonnte
// Env di Vercel yang wajib ada:
// SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, FONNTE_TOKEN

function generateLicenseCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const rand = (n) => Array.from({ length: n }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  return `WARUNGADS-${rand(6)}-${rand(4)}`;
}

async function supabaseFetch(path, method, body) {
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (_) {}
  return { ok: res.ok, status: res.status, data, text };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const raw = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const d = raw.data || raw.order || raw;

    const orderId = d.order_id || d.id || d.orderId || "";
    const buyerName = d.customer_name || d.buyer_name || d.name || "Member VIP";
    const buyerEmail = d.customer_email || d.email || "";
    const buyerPhone = d.customer_phone || d.buyer_phone || d.phone || d.whatsapp || "";
    const statusRaw = String(d.status || d.payment_status || d.paymentStatus || "").toLowerCase();
    const amount = d.amount || d.total || 99000;
    const productName = d.product_name || d.product || "WARUNGADS STUDIO PRO";

    // Hanya proses kalau sudah lunas
    const isPaid = ["paid", "success", "lunas", "completed", "settlement"].includes(statusRaw);
    if (!isPaid) return res.status(200).json({ ok: true, skipped: "belum lunas: " + statusRaw });

    // 1. Cek, apakah order ini sudah pernah diproses? Biar tidak kirim WA 2x
    const checkOrder = await supabaseFetch(`orders?order_id=eq.${encodeURIComponent(orderId)}&select=order_id`, "GET");
    if (checkOrder.ok && Array.isArray(checkOrder.data) && checkOrder.data.length > 0) {
      // Sudah pernah diproses, ambil lisensi lamanya
      const checkLic = await supabaseFetch(`warungads_licenses?buyer_phone=eq.${encodeURIComponent(buyerPhone)}&select=order_id&order=created_at.desc&limit=1`, "GET");
      return res.status(200).json({ ok: true, duplicate: true, license: checkLic.data?.[0]?.order_id || null });
    }

    // 2. Generate kode lisensi SEKALI, dipakai untuk DB dan WA
    const licenseCode = generateLicenseCode();

    // 3. Simpan ke tabel orders
    await supabaseFetch("orders", "POST", [{
      order_id: orderId,
      customer_name: buyerName,
      customer_email: buyerEmail,
      customer_phone: buyerPhone,
      status: "paid",
      product_name: productName,
      amount: Number(amount) || 99000,
      payment_method: d.payment_method || "OrderHero",
      raw: d,
    }]);

    // 4. Simpan ke tabel licenses - INI YANG KEMARIN HILANG
    const licRes = await supabaseFetch("warungads_licenses", "POST", [{
      order_id: licenseCode,
      buyer_name: buyerName,
      buyer_phone: buyerPhone,
      payment_status: "paid",
      is_active: true,
    }]);

    if (!licRes.ok) {
      console.error("GAGAL INSERT LICENSE:", licRes.text);
      // Jangan kirim WA kalau DB gagal, biar tidak ada kode nyasar lagi
      return res.status(500).json({ ok: false, error: "gagal simpan lisensi", detail: licRes.text });
    }

    // 5. Baru kirim WA kalau DB sudah berhasil
    const waMessage = `✅ Pembayaran Berhasil! Terima kasih ${buyerName} 🙏

🎉 Selamat! Akses WARUNGADS STUDIO PRO kamu sudah AKTIF.

🔑 KODE AKSES KAMU:
${licenseCode}

📲 Cara Aktivasi:
1. Buka https://warungadsstudio.vercel.app/app
2. Masukkan Kode Akses di atas
3. Klik AKTIFKAN LISENSI

Simpan kode ini baik-baik ya!`;

    await fetch("https://api.fonnte.com/send", {
      method: "POST",
      headers: {
        Authorization: process.env.FONNTE_TOKEN,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ target: buyerPhone, message: waMessage }),
    });

    return res.status(200).json({ ok: true, license: licenseCode, order_id: orderId });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, error: e.message });
  }
}
