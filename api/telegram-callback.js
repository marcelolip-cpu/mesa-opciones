// /api/telegram-callback.js
//
// Telegram le pega a ESTE endpoint cuando tocás cualquier botón inline
// del mensaje que mandó /api/radar-webhook.js. Acá es donde de verdad
// se abre la posición en BingX — recién ahora, después de tu confirmación.

import crypto from "crypto";

function firmarParametros(params, secretKey) {
  const queryString = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");

  const firma = crypto
    .createHmac("sha256", secretKey)
    .update(queryString)
    .digest("hex");

  return { queryString, firma };
}

async function abrirPosicionBingX({ symbol, direction, marginUsdt }) {
  const apiKey = process.env.BINGX_API_KEY;
  const secretKey = process.env.BINGX_SECRET_KEY;
  const baseUrl = "https://open-api.bingx.com";

  const symbolFormateado = symbol.includes("-")
    ? symbol
    : symbol.replace("USDT", "-USDT");

  const side = direction === "buy" ? "BUY" : "SELL";
  const positionSide = direction === "buy" ? "LONG" : "SHORT";

  const params = {
    symbol: symbolFormateado,
    side: side,
    positionSide: positionSide,
    type: "MARKET",
    quoteOrderQty: marginUsdt,
    timestamp: Date.now(),
  };

  const { queryString, firma } = firmarParametros(params, secretKey);
  const url = `${baseUrl}/openApi/swap/v2/trade/order?${queryString}&signature=${firma}`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "X-BX-APIKEY": apiKey,
    },
  });

  const data = await response.json();
  return data;
}

async function responderCallback(callbackQueryId, texto) {
  await fetch(
    `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/answerCallbackQuery`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        callback_query_id: callbackQueryId,
        text: texto,
        show_alert: true,
      }),
    }
  );
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Método no permitido" });
  }

  try {
    const update = req.body;

    if (!update.callback_query) {
      return res.status(200).json({ ok: true });
    }

    const callbackQuery = update.callback_query;
    const datos = JSON.parse(callbackQuery.data);

    if (datos.accion === "ignorar") {
      await responderCallback(callbackQuery.id, "Señal ignorada.");
      return res.status(200).json({ ok: true });
    }

    if (datos.accion === "confirmar") {
      const resultado = await abrirPosicionBingX({
        symbol: datos.symbol,
        direction: datos.direction,
        marginUsdt: datos.margin,
      });

      if (resultado.code === 0) {
        await responderCallback(
          callbackQuery.id,
          `✅ Orden abierta en ${datos.symbol}`
        );
      } else {
        console.error("Error de BingX al abrir orden:", resultado);
        await responderCallback(
          callbackQuery.id,
          `❌ Error: ${resultado.msg || "fallo desconocido"}`
        );
      }

      return res.status(200).json({ ok: true, resultado });
    }

    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("Error en telegram-callback:", error);
    return res.status(500).json({ error: "Error interno" });
  }
}