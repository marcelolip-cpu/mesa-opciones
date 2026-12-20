/*
 * Indicadores técnicos de un ticker: RSI, medias de 50 y 200, variación semanal.
 *
 * Usa Twelve Data porque Finnhub movió el histórico a sus planes pagos.
 * Corre en el servidor: la clave nunca llega al navegador.
 *
 * El plan gratuito permite 8 consultas por minuto y 800 por día,
 * así que una sola llamada trae la serie diaria y calculamos todo acá.
 * Pedir RSI y medias por separado gastaría cuatro créditos en vez de uno.
 */

// Media simple de los últimos n cierres
function media(cierres, n) {
  if (cierres.length < n) return null;
  const t = cierres.slice(0, n).reduce((a, b) => a + b, 0);
  return t / n;
}

// RSI de Wilder, el estándar de 14 períodos.
// Los cierres vienen del más reciente al más viejo.
function rsi(cierres, n = 14) {
  if (cierres.length < n + 1) return null;

  const serie = [...cierres].reverse(); // del más viejo al más nuevo
  let ganancias = 0, perdidas = 0;

  // Primer promedio: media simple de los primeros n movimientos
  for (let i = 1; i <= n; i++) {
    const d = serie[i] - serie[i - 1];
    if (d >= 0) ganancias += d; else perdidas -= d;
  }
  let mediaG = ganancias / n;
  let mediaP = perdidas / n;

  // Suavizado de Wilder para el resto
  for (let i = n + 1; i < serie.length; i++) {
    const d = serie[i] - serie[i - 1];
    const g = d > 0 ? d : 0;
    const p = d < 0 ? -d : 0;
    mediaG = (mediaG * (n - 1) + g) / n;
    mediaP = (mediaP * (n - 1) + p) / n;
  }

  if (mediaP === 0) return 100;
  const rs = mediaG / mediaP;
  return 100 - 100 / (1 + rs);
}

// EMA clásica. Los cierres vienen del más reciente al más viejo.
// Devuelve la serie de EMA del más viejo al más nuevo.
function emaSerie(cierres, n) {
  const serie = [...cierres].reverse();
  if (serie.length < n) return [];
  const k = 2 / (n + 1);
  let e = serie.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const out = [e];
  for (let i = n; i < serie.length; i++) { e = serie[i] * k + e * (1 - k); out.push(e); }
  return out;
}

// Volatilidad histórica anualizada de los últimos n días (log-retornos).
function volHistorica(cierres, n = 30) {
  if (cierres.length < n + 1) return null;
  const r = [];
  for (let i = 0; i < n; i++) r.push(Math.log(cierres[i] / cierres[i + 1]));
  const m = r.reduce((a, b) => a + b, 0) / n;
  const v = r.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1);
  return Math.sqrt(v * 252);
}

export default async function handler(req, res) {
  const bruto = (req.query.ticker || "").toString().toUpperCase().trim();

  if (!bruto || !/^[A-Z.\-]{1,10}$/.test(bruto)) {
    return res.status(400).json({ error: "Ticker inválido" });
  }

  const clave = process.env.TWELVEDATA_KEY;
  if (!clave) {
    return res.status(500).json({ error: "Falta configurar la clave de indicadores" });
  }

  try {
    // 400 días: la EMA de 200 necesita historia previa para estabilizarse
    const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(bruto)}`
      + `&interval=1day&outputsize=400&apikey=${clave}`;
    const r = await fetch(url);
    const d = await r.json();

    if (d.status === "error" || !Array.isArray(d.values)) {
      const msg = (d.message || "").includes("limit")
        ? "Límite de consultas alcanzado, probá en un minuto"
        : d.message || `No hay datos de ${bruto}`;
      return res.status(d.code === 429 ? 429 : 404).json({ error: msg });
    }

    // Twelve Data devuelve del más reciente al más viejo
    const cierres = d.values.map((v) => parseFloat(v.close)).filter((n) => !isNaN(n));
    if (cierres.length < 15) {
      return res.status(404).json({ error: `Historial insuficiente para ${bruto}` });
    }

    const actual = cierres[0];
    const m50 = media(cierres, 50);
    const m200 = media(cierres, 200);
    // Una semana bursátil son 5 ruedas
    const ema = emaSerie(cierres, 200);
    const ema200 = ema.length ? ema[ema.length - 1] : null;
    // Pendiente: comparamos con la EMA de hace 20 ruedas (un mes bursátil)
    const ema200Antes = ema.length > 20 ? ema[ema.length - 21] : null;
    const haceUnaSemana = cierres[5] ?? cierres[cierres.length - 1];

    // Cache de 10 minutos: los indicadores diarios no cambian tan rápido
    // y esto protege el límite de 800 consultas por día.
    res.setHeader("Cache-Control", "s-maxage=600, stale-while-revalidate=1800");

    return res.status(200).json({
      ticker: bruto,
      cierre: actual,
      rsi: rsi(cierres),
      media50: m50,
      media200: m200,
      distancia50: m50 ? ((actual - m50) / m50) * 100 : null,
      distancia200: m200 ? ((actual - m200) / m200) * 100 : null,
      variacionSemana: ((actual - haceUnaSemana) / haceUnaSemana) * 100,
      ema200,
      ema200Sube: ema200 && ema200Antes ? ema200 > ema200Antes : null,
      distanciaEma200: ema200 ? ((actual - ema200) / ema200) * 100 : null,
      volHistorica30: volHistorica(cierres, 30),
      ruedas: cierres.length,
    });
  } catch {
    return res.status(502).json({ error: "No se pudieron calcular los indicadores" });
  }
}
