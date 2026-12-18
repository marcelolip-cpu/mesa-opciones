// /api/radar-webhook.js
//
// Este endpoint recibe el JSON que manda TradingView cuando el Pine Script
// dispara alert(). Su trabajo es:
//   1. Validar que el mensaje tenga los datos esperados
//   2. Aplicar reglas de negocio propias (que TradingView no puede saber)
//   3. Mandar un mensaje a Telegram con botones para confirmar o rechazar
//
// NO ejecuta la orden acá. Eso pasa en /api/telegram-callback.js
// cuando vos tocás el botón.

export default async function handler(req, res) {
  // Solo aceptamos POST — TradingView siempre manda POST en los webhooks
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Método no permitido" });
  }

  try {
    const alerta = req.body;

    // ============================================================
    // 1. VALIDACIÓN BÁSICA DE FORMATO
    // ============================================================
    if (!alerta.symbol || !alerta.action || !alerta.tf_1h_state) {
      console.error("Alerta con formato inválido:", alerta);
      return res.status(400).json({ error: "JSON incompleto" });
    }

    // ============================================================
    // 2. REGLAS DE NEGOCIO PROPIAS
    // ============================================================
    if (alerta.tf_1h_state !== "FUERTE") {
      console.log("Alerta rechazada: 1h no está FUERTE", alerta);
      return res.status(200).json({ ok: true, accion: "rechazada_1h" });
    }

    // ============================================================
    // 3. ARMAR EL MENSAJE PARA TELEGRAM
    // ============================================================
    const direccionTexto = alerta.action === "buy" ? "🟢 LONG" : "🔴 SHORT";
    const mensaje =
      `⚡ *Señal de confluencia detectada*\n\n` +
      `*Símbolo:* ${alerta.symbol}\n` +
      `*Dirección:* ${direccionTexto}\n` +
      `*TF entrada:* ${alerta.tf_actual}\n` +
      `*Score TF actual:* ${alerta.score_actual}/100\n` +
      `*Score 1h:* ${alerta.score_1h}/100\n` +
      `*Margen sugerido:* $${alerta.margin_usdt} USDT`;

    const callbackDataConfirmar = JSON.stringify({
      accion: "confirmar",
      symbol: alerta.symbol,
      direction: alerta.action,
      margin: alerta.margin_usdt,
    });

    const tgResponse = await fetch(
      `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: process.env.TELEGRAM_CHAT_ID,
          text: mensaje,
          parse_mode: "Markdown",
          reply_markup: {
            inline_keyboard: [
              [
                { text: "✅ Confirmar y abrir", callback_data: callbackDataConfirmar },
                { text: "❌ Ignorar", callback_data: JSON.stringify({ accion: "ignorar" }) },
              ],
            ],
          },
        }),
      }
    );

    if (!tgResponse.ok) {
      const errorTexto = await tgResponse.text();
      console.error("Error mandando mensaje a Telegram:", errorTexto);
      return res.status(502).json({ error: "Fallo al notificar Telegram" });
    }

    return res.status(200).json({ ok: true, accion: "notificado" });
  } catch (error) {
    console.error("Error inesperado en radar-webhook:", error);
    return res.status(500).json({ error: "Error interno" });
  }
}