/*
 * Consulta la cotización de un ticker.
 *
 * Esta función corre en el servidor de Vercel, no en el navegador.
 * Es la única forma de usar la clave del proveedor sin exponerla:
 * si estuviera en el código del navegador, cualquiera podría verla
 * y gastar la cuota.
 */

export default async function handler(req, res) {
  const bruto = (req.query.ticker || "").toString().toUpperCase().trim();

  // Solo letras, punto y guion. Evita que nos manden cualquier cosa.
  if (!bruto || !/^[A-Z.\-]{1,10}$/.test(bruto)) {
    return res.status(400).json({ error: "Ticker inválido" });
  }

  const clave = process.env.FINNHUB_KEY;
  if (!clave) {
    return res.status(500).json({ error: "Falta configurar la clave del proveedor" });
  }

  try {
    const url = `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(bruto)}&token=${clave}`;
    const r = await fetch(url);

    if (r.status === 429) {
      return res.status(429).json({ error: "Demasiadas consultas, esperá un momento" });
    }
    if (!r.ok) {
      return res.status(502).json({ error: "El proveedor no respondió" });
    }

    const d = await r.json();

    // Finnhub devuelve precio 0 cuando el ticker no existe.
    if (!d || typeof d.c !== "number" || d.c === 0) {
      return res.status(404).json({ error: `No encontramos ${bruto}` });
    }

    // Cache de 30 segundos del lado del servidor: si diez personas piden
    // el mismo ticker, se consulta una sola vez. Protege la cuota gratuita.
    res.setHeader("Cache-Control", "s-maxage=30, stale-while-revalidate=120");

    return res.status(200).json({
      ticker: bruto,
      precio: d.c,
      cierrePrevio: d.pc,
      variacion: d.dp,
      apertura: d.o,
      maximo: d.h,
      minimo: d.l,
      hora: d.t ? d.t * 1000 : Date.now(),
    });
  } catch {
    return res.status(502).json({ error: "No se pudo consultar la cotización" });
  }
}
