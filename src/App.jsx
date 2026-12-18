/* ================================================================== */
/*  MEDICIÓN                                                           */
/*                                                                     */
/*  Contadores anónimos y agregados. No guardan quién hizo qué,        */
/*  no usan cookies y no identifican a nadie. Solo sirven para saber   */
/*  si la herramienta se usa o se abandona.                            */
/* ================================================================== */

function medir(evento, datos) {
  try {
    if (typeof window !== "undefined" && typeof window.va === "function") {
      window.va("event", { name: evento, ...(datos || {}) });
    }
  } catch {
    // Si la medición falla, la app sigue funcionando igual.
  }
}

import React, { useState, useMemo, useRef, useEffect } from "react";

/* ================================================================== */
/*  DATOS COMPARTIDOS                                                  */
/* ================================================================== */

const mkLeg = (kind, dir, strike, prima, qty = 1) => ({
  id: Math.random().toString(36).slice(2, 9), kind, dir, strike, prima, qty,
});
const redondear = (x) => Math.round(x * 2) / 2;

const ESTRATEGIAS = {
  csp: {
    nombre: "Put vendida (CSP)", sesgo: "alcista", vol: "alta", riesgo: "definido",
    corto: "Cobrás prima y te comprometés a comprar en el strike.",
    explico: "Vendés el derecho a que alguien te venda las acciones a un precio fijo. Te pagan por esperar. Si el precio no baja de ese strike, te quedás la prima entera.",
    cuando: "Querés el papel, pero más barato. La prima te paga por poner el límite.",
    legs: (s) => [mkLeg("put", -1, redondear(s * 0.94), 1.2)],
  },
  cc: {
    nombre: "Call cubierta", sesgo: "lateral", vol: "alta", riesgo: "definido",
    corto: "Acciones en cartera + call vendida. Prima a cambio de un techo.",
    explico: "Ya tenés las acciones. Vendés el derecho a que te las compren más caras. Cobrás prima; a cambio, si sube mucho, te las llevan.",
    cuando: "Tenés el papel y no esperás una suba explosiva en el corto plazo.",
    legs: (s) => [mkLeg("stock", 1, s, 0), mkLeg("call", -1, redondear(s * 1.06), 1.1)],
  },
  longCall: {
    nombre: "Call comprada", sesgo: "alcista", vol: "baja", riesgo: "definido",
    corto: "Apuesta alcista. Lo máximo que perdés es la prima.",
    explico: "Pagás por el derecho a comprar barato más adelante. Si sube fuerte, ganás mucho con poco capital.",
    cuando: "Esperás un movimiento fuerte y la volatilidad está barata.",
    legs: (s) => [mkLeg("call", 1, redondear(s * 1.02), 1.85)],
  },
  longPut: {
    nombre: "Put comprada", sesgo: "bajista", vol: "baja", riesgo: "definido",
    corto: "Seguro contra caídas, o apuesta bajista.",
    explico: "Pagás por el derecho a vender caro más adelante. Funciona como un seguro.",
    cuando: "Querés proteger una cartera o apostar a una caída con riesgo acotado.",
    legs: (s) => [mkLeg("put", 1, redondear(s * 0.98), 1.75)],
  },
  collar: {
    nombre: "Collar", sesgo: "lateral", vol: "baja", riesgo: "definido",
    corto: "Acciones + put comprada + call vendida. Piso y techo.",
    explico: "La prima de la call vendida paga la put que te protege. Encajonás el resultado.",
    cuando: "Tenés una posición con ganancia y querés protegerla sin venderla.",
    legs: (s) => [mkLeg("stock", 1, s, 0), mkLeg("put", 1, redondear(s * 0.92), 1.0), mkLeg("call", -1, redondear(s * 1.08), 0.95)],
  },
  bullPut: {
    nombre: "Bull put spread", sesgo: "alcista", vol: "alta", riesgo: "definido",
    corto: "Put vendida arriba + put comprada abajo. Riesgo acotado.",
    explico: "Igual que un CSP pero con la pérdida tapada por la put que comprás.",
    cuando: "Sos alcista pero no querés inmovilizar el capital de un CSP entero.",
    legs: (s) => [mkLeg("put", -1, redondear(s * 0.96), 1.35), mkLeg("put", 1, redondear(s * 0.9), 0.55)],
  },
  bearCall: {
    nombre: "Bear call spread", sesgo: "bajista", vol: "alta", riesgo: "definido",
    corto: "Call vendida abajo + call comprada arriba. Crédito bajista.",
    explico: "El espejo del bull put. Cobrás prima apostando a que el precio no supera cierto nivel.",
    cuando: "Esperás que el precio no rompa una resistencia clara.",
    legs: (s) => [mkLeg("call", -1, redondear(s * 1.04), 1.3), mkLeg("call", 1, redondear(s * 1.1), 0.5)],
  },
  ironCondor: {
    nombre: "Iron condor", sesgo: "lateral", vol: "alta", riesgo: "definido",
    corto: "Dos spreads de crédito. Gana si el precio se queda quieto.",
    explico: "Vendés un rango. Mientras el precio termine adentro de las alas, cobrás.",
    cuando: "Volatilidad alta que esperás que se desinfle, sin dirección clara.",
    legs: (s) => [mkLeg("put", 1, redondear(s * 0.86), 0.4), mkLeg("put", -1, redondear(s * 0.93), 0.95), mkLeg("call", -1, redondear(s * 1.07), 0.9), mkLeg("call", 1, redondear(s * 1.14), 0.35)],
  },
  straddle: {
    nombre: "Straddle comprado", sesgo: "lateral", vol: "baja", riesgo: "definido",
    corto: "Call + put al mismo strike. Gana con movimiento fuerte.",
    explico: "No te importa el lado, te importa la magnitud. Pagás dos primas.",
    cuando: "Viene un evento binario y la volatilidad todavía está barata.",
    legs: (s) => [mkLeg("call", 1, redondear(s), 1.7), mkLeg("put", 1, redondear(s), 1.6)],
  },
  strangle: {
    nombre: "Strangle vendido", sesgo: "lateral", vol: "alta", riesgo: "abierto",
    corto: "Put y call vendidas fuera del dinero. Riesgo abierto.",
    explico: "Cobrás dos primas apostando a un rango amplio. Sin alas compradas, la pérdida no tiene techo.",
    cuando: "Volatilidad muy alta y tolerancia real al riesgo abierto.",
    legs: (s) => [mkLeg("put", -1, redondear(s * 0.9), 0.85), mkLeg("call", -1, redondear(s * 1.1), 0.8)],
  },
};

const NIVELES = {
  principiante: {
    etq: "Principiante", lema: "Cuatro estructuras base, explicadas sin jerga.",
    estrategias: ["csp", "cc", "longCall", "longPut"],
    metricas: ["prima", "breakeven", "maxGanancia", "maxPerdida"],
    perdidaHasta: 0.7, editarContratos: false, editarPatas: false,
    escenarios: true, gestion: false, glosario: true,
    curvaHoy: false, griegas: "no",
    secciones: ["aprender", "diagrama", "estrategias"],
  },
  medio: {
    etq: "Intermedio", lema: "Estructuras de crédito con riesgo definido y métricas de retorno.",
    estrategias: ["csp", "cc", "collar", "bullPut", "bearCall", "longCall", "longPut"],
    metricas: ["prima", "breakeven", "maxGanancia", "maxPerdida", "capital", "retorno"],
    perdidaHasta: 0, editarContratos: true, editarPatas: false,
    escenarios: true, gestion: true, glosario: false,
    curvaHoy: true, griegas: "basicas",
    secciones: ["aprender", "diagrama", "estrategias", "checklist", "cartera", "bitacora", "seguimiento"],
  },
  avanzado: {
    etq: "Avanzado", lema: "Armado libre de patas. Todo visible, nada redondeado.",
    estrategias: Object.keys(ESTRATEGIAS),
    metricas: ["prima", "breakeven", "maxGanancia", "maxPerdida", "capital", "retorno"],
    perdidaHasta: 0, editarContratos: true, editarPatas: true,
    escenarios: false, gestion: true, glosario: false,
    curvaHoy: true, griegas: "todas",
    secciones: ["aprender", "diagrama", "estrategias", "checklist", "cartera", "bitacora", "seguimiento"],
  },
};

const SECCIONES = {
  aprender: { etq: "Aprender", num: "01", desc: "Conceptos, ordenados por lo que necesitás ahora" },
  diagrama: { etq: "Diagrama", num: "02", desc: "Armá una estructura y mirá el resultado" },
  estrategias: { etq: "Estrategias", num: "03", desc: "Qué usar según lo que esperás del mercado" },
  checklist: { etq: "Antes de entrar", num: "04", desc: "El plan de salida, escrito antes de la orden" },
  cartera: { etq: "Cartera", num: "05", desc: "Tus posiciones abiertas y qué tan cerca están del strike" },
  bitacora: { etq: "Bitácora", num: "06", desc: "Lo que operaste y cómo salió" },
  seguimiento: { etq: "Seguimiento", num: "07", desc: "Las acciones que mirás antes de elegir una" },
};

const LECCIONES = {
  principiante: [
    ["Un contrato son 100 acciones", "Toda prima que veas en la pantalla se multiplica por 100. Una prima de 1,20 significa 120 dólares. Es el error de cálculo más común al empezar."],
    ["Comprar da derechos, vender da obligaciones", "El que compra elige si ejerce. El que vende tiene que cumplir si lo ejercen. Por eso el vendedor cobra: le pagan por asumir la obligación."],
    ["El strike es el precio pactado", "Es el precio al que se compra o se vende si el contrato se ejerce. No cambia nunca durante la vida del contrato."],
    ["El tiempo juega a favor del vendedor", "Una opción vale menos cada día que pasa. Si la vendiste, esa pérdida de valor es tu ganancia."],
    ["Asignación no es un desastre", "Que te asignen un CSP significa que comprás las acciones al strike, que era el precio que querías. El problema no es la asignación, es haberla vendido sobre algo que no querías tener."],
  ],
  medio: [
    ["Volatilidad implícita y su percentil", "La IV te dice cuánta prima hay en la calle. El percentil (IVR) te dice si esa IV está cara o barata contra su propio año. Vendé prima con IVR alto, comprá con IVR bajo."],
    ["Delta como probabilidad aproximada", "Un delta de 0,30 equivale, en grandes números, a un 30% de chances de terminar dentro del dinero. Sirve para elegir strike sin adivinar."],
    ["Cerrar al 50% no es dejar plata", "Recomprar a la mitad de la prima libera capital y elimina el riesgo de cola. En términos de retorno por día de exposición, casi siempre gana."],
    ["Riesgo definido versus riesgo abierto", "Comprar el ala convierte una pérdida infinita en una pérdida conocida. Cobrás menos prima; a cambio, sabés dormir."],
    ["Rolar es una decisión, no un reflejo", "Rolar solo tiene sentido si cobrás crédito neto y la tesis sigue en pie. Rolar por no aceptar una pérdida es transformar un problema chico en uno grande."],
  ],
  avanzado: [
    ["Las griegas como sistema, no como números sueltos", "Delta es dirección, gamma es aceleración, theta es tiempo, vega es volatilidad. Una cartera se gestiona por la suma de las cuatro, no contrato por contrato."],
    ["Riesgo de asignación anticipada", "Casi siempre aparece por dividendo en calls in-the-money la víspera del ex-dividendo, o en puts muy adentro cuando el valor extrínseco se agota."],
    ["Skew y su lectura", "Las puts suelen valer más que las calls equidistantes. Ese sesgo te dice dónde está el miedo y cuál lado de la estructura conviene vender."],
    ["Exposición agregada por subyacente", "Cinco estructuras sobre el mismo sector no son cinco posiciones: son una sola, apalancada. El límite se pone sobre la correlación, no sobre el ticker."],
    ["Retorno sobre capital y sobre tiempo", "Una estructura al 3% en 30 días le gana a una al 5% en 90. Comparar siempre en la misma unidad: retorno por día de capital comprometido."],
  ],
};

/* ================================================================== */
/*  CÁLCULO                                                            */
/* ================================================================== */

function payoffLeg(l, S) {
  let v;
  if (l.kind === "stock") v = l.dir * (S - l.strike);
  else if (l.kind === "call") v = l.dir * (Math.max(S - l.strike, 0) - l.prima);
  else v = l.dir * (Math.max(l.strike - S, 0) - l.prima);
  return v * l.qty * 100;
}
const payoffTotal = (legs, S) => legs.reduce((a, l) => a + payoffLeg(l, S), 0);
const primaNeta = (legs) => legs.filter((l) => l.kind !== "stock").reduce((a, l) => a - l.dir * l.prima * l.qty * 100, 0);
const pendienteDerecha = (legs) => legs.reduce((a, l) => (l.kind === "put" ? a : a + l.dir * l.qty), 0);

/* ------- Black-Scholes: valor antes del vencimiento y griegas ------- */

const TASA = 0.04; // tasa libre de riesgo anual

const npdf = (x) => Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);

// Aproximación de Abramowitz-Stegun para la normal acumulada
function ncdf(x) {
  const a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741,
        a4 = -1.453152027, a5 = 1.061405429, p = 0.3275911;
  const signo = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.sqrt(2);
  const t = 1 / (1 + p * z);
  const y = 1 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-z * z);
  return 0.5 * (1 + signo * y);
}

// T en años, sigma en decimal (0,45 = 45%)
function bs(tipo, S, K, T, sigma) {
  if (T <= 0 || sigma <= 0 || S <= 0) {
    const intr = tipo === "call" ? Math.max(S - K, 0) : Math.max(K - S, 0);
    return { precio: intr, delta: tipo === "call" ? (S > K ? 1 : 0) : (S < K ? -1 : 0), gamma: 0, theta: 0, vega: 0 };
  }
  const d1 = (Math.log(S / K) + (TASA + (sigma * sigma) / 2) * T) / (sigma * Math.sqrt(T));
  const d2 = d1 - sigma * Math.sqrt(T);
  const desc = Math.exp(-TASA * T);
  const gamma = npdf(d1) / (S * sigma * Math.sqrt(T));
  const vega = (S * Math.sqrt(T) * npdf(d1)) / 100; // por punto de volatilidad
  if (tipo === "call") {
    const thetaAnual = -(S * npdf(d1) * sigma) / (2 * Math.sqrt(T)) - TASA * K * desc * ncdf(d2);
    return { precio: S * ncdf(d1) - K * desc * ncdf(d2), delta: ncdf(d1), gamma, vega, theta: thetaAnual / 365 };
  }
  const thetaAnual = -(S * npdf(d1) * sigma) / (2 * Math.sqrt(T)) + TASA * K * desc * ncdf(-d2);
  return { precio: K * desc * ncdf(-d2) - S * ncdf(-d1), delta: ncdf(d1) - 1, gamma, vega, theta: thetaAnual / 365 };
}

// Resultado de la posición HOY (o a X días del vencimiento), no al vencimiento
function valorActual(legs, S, dias, iv) {
  const T = Math.max(dias, 0) / 365;
  const sigma = iv / 100;
  return legs.reduce((acc, l) => {
    if (l.kind === "stock") return acc + l.dir * (S - l.strike) * l.qty * 100;
    const { precio } = bs(l.kind, S, l.strike, T, sigma);
    return acc + l.dir * (precio - l.prima) * l.qty * 100;
  }, 0);
}

function griegasTotales(legs, S, dias, iv) {
  const T = Math.max(dias, 0) / 365;
  const sigma = iv / 100;
  return legs.reduce((acc, l) => {
    const m = l.dir * l.qty * 100;
    if (l.kind === "stock") return { ...acc, delta: acc.delta + m };
    const g = bs(l.kind, S, l.strike, T, sigma);
    return {
      delta: acc.delta + m * g.delta,
      gamma: acc.gamma + m * g.gamma,
      theta: acc.theta + m * g.theta,
      vega: acc.vega + m * g.vega,
    };
  }, { delta: 0, gamma: 0, theta: 0, vega: 0 });
}

function analizar(legs, spot, dte, nivel) {
  const cfg = NIVELES[nivel];
  const strikes = legs.map((l) => l.strike);
  const lo = Math.min(spot, ...strikes), hi = Math.max(spot, ...strikes);
  const span = Math.max(hi - lo, spot * 0.25);
  const pMin = Math.max(0, lo - span * 0.9), pMax = hi + span * 0.9;

  const N = 1200, puntos = [];
  for (let i = 0; i <= N; i++) {
    const S = pMin + ((pMax - pMin) * i) / N;
    puntos.push({ S, v: payoffTotal(legs, S) });
  }
  const bes = [];
  for (let i = 1; i < puntos.length; i++) {
    const a = puntos[i - 1], b = puntos[i];
    if (a.v === 0) bes.push(a.S);
    else if (a.v * b.v < 0) bes.push(a.S + (b.S - a.S) * (Math.abs(a.v) / (Math.abs(a.v) + Math.abs(b.v))));
  }
  const vals = puntos.map((p) => p.v);
  const perdidaTotal = Math.min(payoffTotal(legs, 0), ...vals);
  const pisoRef = spot * cfg.perdidaHasta;
  const perdidaMostrada = cfg.perdidaHasta > 0
    ? Math.min(...puntos.filter((p) => p.S >= pisoRef).map((p) => p.v), payoffTotal(legs, pisoRef))
    : perdidaTotal;
  const gananciaIlimitada = pendienteDerecha(legs) > 0.0001;
  const maxGanancia = gananciaIlimitada ? Infinity : Math.max(...vals);
  const credito = primaNeta(legs);
  const capital = Math.abs(perdidaTotal) + Math.max(credito, 0);
  const retorno = gananciaIlimitada || capital <= 0 ? null : maxGanancia / capital;
  const anualizado = retorno == null || !dte ? null : retorno * (365 / dte);
  return { puntos, pMin, pMax, bes, maxGanancia, perdidaTotal, perdidaMostrada, pisoRef, credito, capital, retorno, anualizado, gananciaIlimitada };
}

const usd = (n) => (n < 0 ? "\u2212" : "") + "$" + Math.abs(n).toLocaleString("es-AR", { maximumFractionDigits: 0 });
const usd2 = (n) => (n < 0 ? "\u2212" : "") + "$" + Math.abs(n).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (n) => (n * 100).toFixed(1).replace(".", ",") + "%";

/* ================================================================== */
/*  ALMACENAMIENTO                                                     */
/* ================================================================== */

const CLAVE_BITACORA = "mesa:bitacora";
const CLAVE_PREFS = "mesa:preferencias";
const CLAVE_CARTERA = "mesa:cartera";
const CLAVE_SEGUIMIENTO = "mesa:seguimiento";

// Las operaciones se guardan juntas en una sola clave: se leen y se escriben
// siempre completas, así evitamos una llamada por operación.
async function leer(clave) {
  try { const b = localStorage.getItem(clave); return b ? JSON.parse(b) : null; } catch { return null; }
}

async function escribir(clave, valor) {
  try { localStorage.setItem(clave, JSON.stringify(valor)); return true; }
  catch (e) { throw new Error("no se pudo guardar: " + e.message); }
}

/* ================================================================== */
/*  COTIZACIONES                                                       */
/* ================================================================== */

async function traerCotizacion(ticker) {
  const r = await fetch(`/api/precio?ticker=${encodeURIComponent(ticker)}`);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "No se pudo consultar");
  return d;
}

// Hook: busca la cotización cuando cambia el ticker, con una pausa
// para no consultar en cada tecla.
function useCotizacion(ticker, onPrecio, activo = true) {
  const [estado, setEstado] = useState("quieto"); // quieto | buscando | ok | error
  const [datos, setDatos] = useState(null);
  const [mensaje, setMensaje] = useState("");
  const ultimo = useRef("");

  useEffect(() => {
    const t = (ticker || "").trim().toUpperCase();
    if (!activo || t.length < 1 || t === ultimo.current) return;

    let vivo = true;
    setEstado("buscando");
    const timer = setTimeout(async () => {
      try {
        const d = await traerCotizacion(t);
        if (!vivo) return;
        ultimo.current = t;
        setDatos(d);
        setEstado("ok");
        onPrecio(d);
      } catch (e) {
        if (!vivo) return;
        setEstado("error");
        setMensaje(e.message);
      }
    }, 700);

    return () => { vivo = false; clearTimeout(timer); };
  }, [ticker, activo]);

  return { estado, datos, mensaje };
}

// Línea de estado reutilizable
function EstadoCotizacion({ estado, datos, mensaje }) {
  if (estado === "quieto") return null;
  if (estado === "buscando") return <div className="cotiz cotizBuscando">Buscando cotización…</div>;
  if (estado === "error") return <div className="cotiz cotizError">{mensaje} · cargalo a mano</div>;
  const sube = (datos?.variacion ?? 0) >= 0;
  return (
    <div className="cotiz cotizOk">
      <strong>{usd2(datos.precio)}</strong>
      <span className={sube ? "cotizSube" : "cotizBaja"}>
        {sube ? "+" : "\u2212"}{Math.abs(datos.variacion).toFixed(2).replace(".", ",")}%
      </span>
      <span className="cotizCierre">cierre previo {usd2(datos.cierrePrevio)}</span>
    </div>
  );
}


async function traerIndicadores(ticker) {
  const r = await fetch(`/api/indicadores?ticker=${encodeURIComponent(ticker)}`);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "No se pudieron calcular");
  return d;
}

// El proveedor de indicadores permite 8 consultas por minuto.
// Vamos de a 6 y esperamos, así no nos rechaza la mitad de la lista.
async function traerIndicadoresEnTandas(tickers, alAvanzar) {
  const salida = {};
  const TANDA = 6, ESPERA = 62000;
  for (let i = 0; i < tickers.length; i += TANDA) {
    const grupo = tickers.slice(i, i + TANDA);
    const res = await Promise.all(grupo.map(async (t) => {
      try { return [t, await traerIndicadores(t)]; } catch { return [t, null]; }
    }));
    for (const [t, d] of res) salida[t] = d;
    alAvanzar?.({ ...salida }, Math.min(i + TANDA, tickers.length), tickers.length);
    if (i + TANDA < tickers.length) await new Promise((r) => setTimeout(r, ESPERA));
  }
  return salida;
}


/* ================================================================== */
/*  SISTEMA PARA APALANCADOS                                           */
/*                                                                     */
/*  Las condiciones que definiste, escritas una sola vez y aplicadas   */
/*  igual en todos lados. Si algún día cambian, se cambian acá.        */
/* ================================================================== */

const SISTEMA = {
  rsiMaximo: 40,
  capitalSobre200: 7,   // % de la cuenta si está sobre la media de 200
  capitalBajo200: 5,    // % si está por debajo o no hay dato
};

// Evalúa un candidato contra las condiciones. Devuelve cada una por
// separado para poder mostrar cuál falla, no solo un sí o un no.
function evaluarCandidato(ind) {
  if (!ind) return null;

  const rsiOk = ind.rsi != null && ind.rsi < SISTEMA.rsiMaximo;
  const bajoM20 = ind.distancia20 != null && ind.distancia20 < 0;
  const sobreM200 = ind.distancia200 != null && ind.distancia200 > 0;

  const condiciones = [
    { etq: `RSI bajo ${SISTEMA.rsiMaximo}`, cumple: rsiOk,
      detalle: ind.rsi != null ? ind.rsi.toFixed(0) : "sin dato" },
    { etq: "Debajo de la media de 20", cumple: bajoM20,
      detalle: ind.distancia20 != null
        ? `${ind.distancia20 >= 0 ? "+" : "\u2212"}${Math.abs(ind.distancia20).toFixed(1).replace(".", ",")}%`
        : "sin dato" },
  ];

  const habilitado = rsiOk && bajoM20;
  const capital = sobreM200 ? SISTEMA.capitalSobre200 : SISTEMA.capitalBajo200;
  const razonCapital = ind.distancia200 == null
    ? "sin historial de 200 ruedas"
    : sobreM200 ? "sobre la media de 200" : "debajo de la media de 200";

  return { condiciones, habilitado, capital, razonCapital, sobreM200 };
}

/* ================================================================== */
/*  PANTALLA: DIAGRAMA                                                 */
/* ================================================================== */

function Diagrama({ nivel, estado, setEstado, onGuardar }) {
  const cfg = NIVELES[nivel];
  const { ticker, spot, dte, estrategia, legs } = estado;
  const iv = estado.iv ?? 55;
  const [hover, setHover] = useState(null);
  const [restantes, setRestantes] = useState(dte);
  const svgRef = useRef(null);

  useEffect(() => { setRestantes(dte); }, [dte]);
  const dias = Math.min(restantes, dte);

  // Al escribir el ticker se trae el precio y se rearma la estructura sobre él.
  const [indDiag, setIndDiag] = useState(null);
  const cot = useCotizacion(ticker, (d) => {
    medir("usa_cotizacion", { donde: "diagrama" });
    setEstado((e) => ({ ...e, spot: d.precio, legs: ESTRATEGIAS[e.estrategia].legs(d.precio) }));
    traerIndicadores(d.ticker).then(setIndDiag).catch(() => setIndDiag(null));
  });
  const ev = evaluarCandidato(indDiag);

  const up = (p) => setEstado({ ...estado, ...p });
  const cambiarEstrategia = (k) => {
    medir("mira_estrategia", { estrategia: k });
    up({ estrategia: k, legs: ESTRATEGIAS[k].legs(spot) });
  };
  const cambiarSpot = (v) => { const s = Math.max(0.5, v || 0.5); up({ spot: s, legs: ESTRATEGIAS[estrategia].legs(s) }); };
  const editarLeg = (id, c, v) => up({ legs: legs.map((l) => (l.id === id ? { ...l, [c]: v } : l)) });
  const invertirLeg = (id) => up({ legs: legs.map((l) => (l.id === id ? { ...l, dir: -l.dir } : l)) });
  const borrarLeg = (id) => legs.length > 1 && up({ legs: legs.filter((l) => l.id !== id) });
  const agregarLeg = (k) => up({ legs: [...legs, mkLeg(k, k === "stock" ? 1 : -1, redondear(spot), k === "stock" ? 0 : 1)] });

  const a = useMemo(() => analizar(legs, spot, dte, nivel), [legs, spot, dte, nivel]);

  const W = 780, H = 420, padL = 62, padR = 26, padT = 26, padB = 48;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const vals = a.puntos.map((p) => p.v);
  let vMax = Math.max(...vals, 0), vMin = Math.min(...vals, 0);
  const vPad = Math.max((vMax - vMin) * 0.16, 40);
  vMax += vPad; vMin -= vPad;
  const sx = (p) => padL + ((p - a.pMin) / (a.pMax - a.pMin)) * plotW;
  const sy = (v) => padT + ((vMax - v) / (vMax - vMin)) * plotH;
  const yCero = sy(0);
  const curva = a.puntos.map((p) => `${sx(p.S).toFixed(1)},${sy(p.v).toFixed(1)}`).join(" ");

  // Curva de valor actual (antes del vencimiento) y griegas de la posición
  const curvaHoy = cfg.curvaHoy
    ? a.puntos.map((p) => `${sx(p.S).toFixed(1)},${sy(valorActual(legs, p.S, dias, iv)).toFixed(1)}`).join(" ")
    : null;
  const g = useMemo(() => griegasTotales(legs, spot, dias, iv), [legs, spot, dias, iv]);
  const valorHoyEnSpot = valorActual(legs, spot, dias, iv);
  const areaPath = `M ${sx(a.pMin).toFixed(1)},${yCero.toFixed(1)} ` +
    a.puntos.map((p) => `L ${sx(p.S).toFixed(1)},${sy(p.v).toFixed(1)}`).join(" ") +
    ` L ${sx(a.pMax).toFixed(1)},${yCero.toFixed(1)} Z`;
  const ticksX = Array.from({ length: 7 }, (_, i) => a.pMin + ((a.pMax - a.pMin) * i) / 6);
  const ticksY = (() => {
    const raw = (vMax - vMin) / 5;
    const mag = Math.pow(10, Math.floor(Math.log10(Math.abs(raw) || 1)));
    const step = Math.ceil(raw / mag) * mag || 1;
    const out = [];
    for (let v = Math.ceil(vMin / step) * step; v <= vMax; v += step) out.push(v);
    return out;
  })();
  const mover = (cx) => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r) return;
    const x = ((cx - r.left) / r.width) * W;
    if (x < padL || x > W - padR) return setHover(null);
    const S = a.pMin + ((x - padL) / plotW) * (a.pMax - a.pMin);
    setHover({ S, v: payoffTotal(legs, S) });
  };
  const etiquetaLeg = (l) => l.kind === "stock"
    ? (l.dir > 0 ? "Acciones compradas" : "Acciones vendidas")
    : `${l.kind === "call" ? "Call" : "Put"} ${l.dir > 0 ? "comprada" : "vendida"}`;
  const escenarios = [
    { etq: `Si ${ticker} baja 20%`, S: spot * 0.8 },
    { etq: `Si ${ticker} queda igual`, S: spot },
    { etq: `Si ${ticker} sube 20%`, S: spot * 1.2 },
  ].map((e) => ({ ...e, v: payoffTotal(legs, e.S) }));
  const esCredito = a.credito > 0;
  const vis = (k) => cfg.metricas.includes(k);

  return (
    <div className="grilla">
      <div>
        <section className="bloque">
          <div className="bloqueTit">Datos de la operación</div>
          <div className="bloqueCuerpo">
            <label className="campo">
              <span className="etq">Estrategia</span>
              <select value={estrategia} onChange={(e) => cambiarEstrategia(e.target.value)}>
                {cfg.estrategias.map((k) => <option key={k} value={k}>{ESTRATEGIAS[k].nombre}</option>)}
              </select>
            </label>
            <div className="fila3">
              <label className="campo"><span className="etq">Subyacente</span>
                <input value={ticker} onChange={(e) => up({ ticker: e.target.value.toUpperCase() })} /></label>
              <label className="campo"><span className="etq">Precio</span>
                <input type="number" step="0.5" value={spot} onChange={(e) => cambiarSpot(parseFloat(e.target.value))} /></label>
              <label className="campo"><span className="etq">Días</span>
                <input type="number" step="1" min="1" value={dte} onChange={(e) => up({ dte: Math.max(1, parseInt(e.target.value) || 1) })} /></label>
            </div>
            {cfg.curvaHoy && (
              <label className="campo">
                <span className="etq">Volatilidad implícita — {iv}%</span>
                <input type="range" min="10" max="150" step="1" value={iv}
                  onChange={(e) => up({ iv: parseInt(e.target.value) })} />
              </label>
            )}
            <EstadoCotizacion {...cot} />
            <p className="nota">{nivel === "principiante" ? ESTRATEGIAS[estrategia].explico : ESTRATEGIAS[estrategia].corto}</p>
          </div>
        </section>

        <section className="bloque">
          <div className="bloqueTit"><span>Patas de la estructura</span>{cfg.editarPatas && <span style={{ opacity: .6 }}>{legs.length}</span>}</div>
          <div className="bloqueCuerpo">
            {legs.map((l) => (
              <div className="leg" key={l.id}>
                <div className="legTit">
                  <span>{etiquetaLeg(l)}</span>
                  <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    {cfg.editarPatas
                      ? <button className="legTag" onClick={() => invertirLeg(l.id)} style={{ background: l.dir > 0 ? "var(--tinta)" : "var(--perdida)" }}>{l.dir > 0 ? "LARGA" : "CORTA"}</button>
                      : <span className="legTag" style={{ background: l.dir > 0 ? "var(--tinta)" : "var(--perdida)" }}>{l.dir > 0 ? "LARGA" : "CORTA"}</span>}
                    {cfg.editarPatas && legs.length > 1 && <button className="quitar" onClick={() => borrarLeg(l.id)} aria-label="Quitar pata">×</button>}
                  </span>
                </div>
                {l.kind === "stock" ? (
                  <div className={cfg.editarContratos ? "fila2" : ""}>
                    <label className="campo"><span className="etq">Precio de compra</span>
                      <input type="number" step="0.5" value={l.strike} onChange={(e) => editarLeg(l.id, "strike", parseFloat(e.target.value) || 0)} /></label>
                    {cfg.editarContratos && <label className="campo"><span className="etq">Lotes de 100</span>
                      <input type="number" step="1" min="1" value={l.qty} onChange={(e) => editarLeg(l.id, "qty", Math.max(1, parseInt(e.target.value) || 1))} /></label>}
                  </div>
                ) : (
                  <div className={cfg.editarContratos ? "fila3" : "fila2"}>
                    <label className="campo"><span className="etq">Strike</span>
                      <input type="number" step="0.5" value={l.strike} onChange={(e) => editarLeg(l.id, "strike", parseFloat(e.target.value) || 0)} /></label>
                    <label className="campo"><span className="etq">Prima</span>
                      <input type="number" step="0.05" min="0" value={l.prima} onChange={(e) => editarLeg(l.id, "prima", Math.max(0, parseFloat(e.target.value) || 0))} /></label>
                    {cfg.editarContratos && <label className="campo"><span className="etq">Contratos</span>
                      <input type="number" step="1" min="1" value={l.qty} onChange={(e) => editarLeg(l.id, "qty", Math.max(1, parseInt(e.target.value) || 1))} /></label>}
                  </div>
                )}
              </div>
            ))}
            {cfg.editarPatas && (
              <div className="agregar">
                <button className="agregarBtn" onClick={() => agregarLeg("call")}>+ Call</button>
                <button className="agregarBtn" onClick={() => agregarLeg("put")}>+ Put</button>
                <button className="agregarBtn" onClick={() => agregarLeg("stock")}>+ Acciones</button>
              </div>
            )}
          </div>
        </section>
      </div>

      <div>
        <div className="lienzo">
          <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`}
            onMouseMove={(e) => mover(e.clientX)} onMouseLeave={() => setHover(null)}
            onTouchMove={(e) => mover(e.touches[0].clientX)} onTouchEnd={() => setHover(null)}
            role="img" aria-label={`Resultado de ${ESTRATEGIAS[estrategia].nombre} sobre ${ticker}`}>
            <defs>
              <pattern id="hatch" width="7" height="7" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">
                <line x1="0" y1="0" x2="0" y2="7" stroke="var(--perdida)" strokeWidth="1.6" opacity=".55" />
              </pattern>
              <clipPath id="arriba"><rect x={padL} y={padT} width={plotW} height={Math.max(yCero - padT, 0)} /></clipPath>
              <clipPath id="abajo"><rect x={padL} y={yCero} width={plotW} height={Math.max(padT + plotH - yCero, 0)} /></clipPath>
            </defs>
            {ticksY.map((v, i) => (
              <g key={i}>
                <line x1={padL} y1={sy(v)} x2={W - padR} y2={sy(v)} stroke="var(--linea)" />
                <text className="ejeTxt" x={padL - 9} y={sy(v) + 3.5} textAnchor="end">{v === 0 ? "0" : usd(v)}</text>
              </g>
            ))}
            {ticksX.map((p, i) => <line key={i} x1={sx(p)} y1={padT} x2={sx(p)} y2={padT + plotH} stroke="var(--linea)" />)}
            <path d={areaPath} fill="var(--ganancia)" opacity=".16" clipPath="url(#arriba)" />
            <path d={areaPath} fill="url(#hatch)" clipPath="url(#abajo)" />
            <line x1={padL} y1={yCero} x2={W - padR} y2={yCero} stroke="var(--tinta)" strokeWidth="1.5" />
            <line x1={sx(spot)} y1={padT} x2={sx(spot)} y2={padT + plotH} stroke="var(--tinta)" strokeWidth="1.2" strokeDasharray="1 4" />
            <text className="marcaTxt" x={sx(spot)} y={padT - 9} textAnchor="middle" fill="var(--tinta)">HOY {spot}</text>
            {a.bes.map((b, i) => (
              <g key={i}>
                <line x1={sx(b)} y1={padT} x2={sx(b)} y2={padT + plotH} stroke="var(--marca)" strokeWidth="1.4" strokeDasharray="7 4" />
                <rect x={sx(b) - 26} y={padT + plotH + 6} width="52" height="15" fill="var(--marca)" />
                <text className="marcaTxt" x={sx(b)} y={padT + plotH + 17} textAnchor="middle" fill="var(--papel2)">{b.toFixed(2)}</text>
              </g>
            ))}
            {legs.filter((l) => l.kind !== "stock").map((l) => (
              <g key={l.id}>
                <line x1={sx(l.strike)} y1={padT + plotH} x2={sx(l.strike)} y2={padT + plotH + 5} stroke="var(--tinta)" strokeWidth="2" />
                <text className="marcaTxt" x={sx(l.strike)} y={padT + plotH + 34} textAnchor="middle" fill="var(--tinta60)">
                  {l.kind === "call" ? "C" : "P"}{l.strike}
                </text>
              </g>
            ))}
            <polyline points={curva} fill="none" stroke="var(--tinta)" strokeWidth="2.6" strokeLinejoin="round" />
            {curvaHoy && (
              <polyline points={curvaHoy} fill="none" stroke="var(--marca)" strokeWidth="2.2"
                strokeDasharray="6 4" strokeLinejoin="round" />
            )}
            {hover && (
              <g>
                <line x1={sx(hover.S)} y1={padT} x2={sx(hover.S)} y2={padT + plotH} stroke="var(--tinta)" />
                <circle cx={sx(hover.S)} cy={sy(hover.v)} r="4.5" fill="var(--papel2)" stroke="var(--tinta)" strokeWidth="2.2" />
                <g transform={`translate(${Math.min(Math.max(sx(hover.S) - 62, padL), W - padR - 124)}, ${padT + 6})`}>
                  <rect width="124" height="40" fill="var(--tinta)" />
                  <text className="marcaTxt" x="9" y="16" fill="var(--papel2)">{ticker} {hover.S.toFixed(2)}</text>
                  <text className="marcaTxt" x="9" y="31" fill={hover.v >= 0 ? "#6FD4C0" : "#F0A08C"}>{usd2(hover.v)}</text>
                </g>
              </g>
            )}
          </svg>
          <div className="leyenda">
            <span><i className="swatch" style={{ background: "var(--ganancia)", opacity: .35 }} />Zona de ganancia</span>
            <span><i className="swatch" style={{ background: "var(--perdida)", opacity: .5 }} />Zona de pérdida</span>
            <span><i className="swatch" style={{ background: "var(--marca)" }} />Punto de equilibrio</span>
            {cfg.curvaHoy && <span><i className="swatchLinea" />Valor a {dias} días</span>}
          </div>
          {cfg.curvaHoy && (
            <div className="tiempo">
              <label className="tiempoEtq" htmlFor="rest">Días hasta el vencimiento</label>
              <input id="rest" type="range" min="0" max={dte} step="1" value={dias}
                onChange={(e) => setRestantes(parseInt(e.target.value))} />
              <output className="tiempoVal">{dias === 0 ? "Vencido" : `${dias} d`}</output>
            </div>
          )}
        </div>

        {cfg.escenarios && (
          <section className="bloque" style={{ marginTop: 18 }}>
            <div className="bloqueTit">Qué pasa si…</div>
            <div className="esc">
              {escenarios.map((e) => (
                <div className="escCol" key={e.etq}>
                  <div className="escEtq">{e.etq}<br /><span className="escSub">${e.S.toFixed(2)}</span></div>
                  <div className="escVal" style={{ color: e.v >= 0 ? "var(--ganancia)" : "var(--perdida)" }}>{usd(e.v)}</div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="bloque" style={{ marginTop: 18 }}>
          <div className="bloqueTit">Números de la estructura</div>
          <div className="metricas">
            {vis("prima") && <Met etq={esCredito ? "Prima cobrada" : "Prima pagada"} val={usd2(Math.abs(a.credito))}
              color={esCredito ? "var(--ganancia)" : "var(--perdida)"} pie={esCredito ? "entra a tu cuenta hoy" : "sale de tu cuenta hoy"} />}
            {vis("breakeven") && <Met etq="Punto de equilibrio" val={a.bes.length ? a.bes.map((b) => b.toFixed(2)).join(" / ") : "—"} pie={`precio de ${ticker} al vencimiento`} />}
            {vis("maxGanancia") && <Met etq="Ganancia máxima" val={a.gananciaIlimitada ? "Sin techo" : usd(a.maxGanancia)}
              color="var(--ganancia)" pie={a.gananciaIlimitada ? "crece si sigue subiendo" : "en el mejor escenario"} />}
            {vis("maxPerdida") && <Met etq="Pérdida máxima" val={usd(a.perdidaMostrada)} color="var(--perdida)"
              pie={cfg.perdidaHasta > 0 ? `si ${ticker} cae a $${a.pisoRef.toFixed(2)}` : `si ${ticker} va a cero`} />}
            {vis("capital") && <Met etq="Capital comprometido" val={usd(a.capital)} pie="colateral o costo de la posición" />}
            {vis("retorno") && <Met etq="Retorno máximo" val={a.retorno == null ? "—" : pct(a.retorno)}
              pie={a.anualizado == null ? "no acotado" : `${pct(a.anualizado)} anualizado a ${dte} días`} />}
          </div>
        </section>

        {ev && esCredito && (
          <section className="bloque" style={{ marginTop: 18 }}>
            <div className="bloqueTit">
              <span>Tu sistema para apalancados</span>
              <span style={{ opacity: .6 }}>{ticker}</span>
            </div>
            <div className="sist">
              {ev.condiciones.map((c) => (
                <div className={`sistCond ${c.cumple ? "sistSi" : "sistNo"}`} key={c.etq}>
                  <span className="sistMarca">{c.cumple ? "\u2713" : "\u2715"}</span>
                  <span className="sistEtq">{c.etq}</span>
                  <span className="sistDet">{c.detalle}</span>
                </div>
              ))}
              <div className="sistCapital">
                <div className="metEtq">Capital sugerido</div>
                <div className="sistCapVal">{ev.capital}%</div>
                <div className="metPie">{ev.razonCapital}</div>
              </div>
            </div>
            <div className={`sistVeredicto ${ev.habilitado ? "sistOk" : "sistEspera"}`}>
              {ev.habilitado
                ? "Cumple las dos condiciones de entrada"
                : "No cumple tu sistema — según tus reglas, esperás"}
            </div>
          </section>
        )}

        {cfg.griegas !== "no" && (
          <section className="bloque" style={{ marginTop: 18 }}>
            <div className="bloqueTit">
              <span>Cómo se mueve la posición</span>
              <span style={{ opacity: .6 }}>a {dias} días · IV {iv}%</span>
            </div>
            <div className="griegas">
              <div className="gri">
                <div className="metEtq">Resultado hoy</div>
                <div className="metVal" style={{ color: valorHoyEnSpot >= 0 ? "var(--ganancia)" : "var(--perdida)" }}>
                  {usd2(valorHoyEnSpot)}
                </div>
                <div className="metPie">si cerrás ahora a {spot}</div>
              </div>
              <div className="gri">
                <div className="metEtq">Delta</div>
                <div className="metVal">{g.delta >= 0 ? "+" : "\u2212"}{Math.abs(g.delta).toFixed(0)}</div>
                <div className="metPie">gana {usd2(Math.abs(g.delta))} por cada dólar que {g.delta >= 0 ? "sube" : "baja"}</div>
              </div>
              <div className="gri">
                <div className="metEtq">Theta</div>
                <div className="metVal" style={{ color: g.theta >= 0 ? "var(--ganancia)" : "var(--perdida)" }}>
                  {g.theta >= 0 ? "+" : "\u2212"}{usd2(Math.abs(g.theta)).replace("$", "$")}
                </div>
                <div className="metPie">{g.theta >= 0 ? "el tiempo te suma" : "el tiempo te resta"} por día</div>
              </div>
              {cfg.griegas === "todas" && (
                <>
                  <div className="gri">
                    <div className="metEtq">Vega</div>
                    <div className="metVal" style={{ color: g.vega >= 0 ? "var(--ganancia)" : "var(--perdida)" }}>
                      {g.vega >= 0 ? "+" : "\u2212"}{usd2(Math.abs(g.vega))}
                    </div>
                    <div className="metPie">por cada punto de volatilidad</div>
                  </div>
                  <div className="gri">
                    <div className="metEtq">Gamma</div>
                    <div className="metVal">{g.gamma >= 0 ? "+" : "\u2212"}{Math.abs(g.gamma).toFixed(1)}</div>
                    <div className="metPie">cuánto cambia el delta por dólar</div>
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        {cfg.gestion && esCredito && (
          <section className="bloque" style={{ marginTop: 18 }}>
            <div className="bloqueTit">Plan de salida</div>
            <div className="gest">
              <div className="gestCol"><div className="metEtq">Tomar ganancia</div>
                <div className="metVal" style={{ color: "var(--ganancia)" }}>{usd2(a.credito * .5)}</div>
                <div className="metPie">recomprar al 50% de la prima</div></div>
              <div className="gestCol"><div className="metEtq">Cortar pérdida</div>
                <div className="metVal" style={{ color: "var(--perdida)" }}>{usd2(-a.credito * 2)}</div>
                <div className="metPie">salir al 200% de la prima</div></div>
              <div className="gestCol"><div className="metEtq">Llevar al checklist</div>
                <button className="accion" onClick={onGuardar}>Preparar la orden</button>
                <div className="metPie">completás el plan y queda en bitácora</div></div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

const Met = ({ etq, val, pie, color }) => (
  <div className="met">
    <div className="metEtq">{etq}</div>
    <div className="metVal" style={color ? { color } : undefined}>{val}</div>
    <div className="metPie">{pie}</div>
  </div>
);

/* ================================================================== */
/*  PANTALLA: APRENDER                                                 */
/* ================================================================== */

function Aprender({ nivel }) {
  const [abierto, setAbierto] = useState(0);
  const lecciones = LECCIONES[nivel];
  return (
    <div className="columnaAncha">
      {lecciones.map(([t, d], i) => (
        <article key={t} className="leccion">
          <button className="leccionTit" onClick={() => setAbierto(abierto === i ? -1 : i)} aria-expanded={abierto === i}>
            <span className="leccionNum">{String(i + 1).padStart(2, "0")}</span>
            <span>{t}</span>
            <span className="leccionMas">{abierto === i ? "−" : "+"}</span>
          </button>
          {abierto === i && <p className="leccionCuerpo">{d}</p>}
        </article>
      ))}
    </div>
  );
}

/* ================================================================== */
/*  PANTALLA: ESTRATEGIAS                                              */
/* ================================================================== */

function Estrategias({ nivel, onElegir }) {
  const cfg = NIVELES[nivel];
  const filas = [
    ["alcista", "Espero que suba"],
    ["lateral", "Espero que se quede"],
    ["bajista", "Espero que baje"],
  ];
  const cols = [["alta", "Volatilidad alta"], ["baja", "Volatilidad baja"]];
  return (
    <div className="columnaAncha">
      <p className="intro">
        Elegí por lo que esperás del mercado, no por el nombre de la estructura.
        La columna importa tanto como la fila: la misma expectativa se opera distinto según cuánta prima haya en la calle.
      </p>
      <div className="matriz">
        <div className="mHead" />
        {cols.map(([k, e]) => <div className="mHead" key={k}>{e}</div>)}
        {filas.map(([fk, fe]) => (
          <React.Fragment key={fk}>
            <div className="mFila">{fe}</div>
            {cols.map(([ck]) => {
              const items = cfg.estrategias.filter((k) => ESTRATEGIAS[k].sesgo === fk && ESTRATEGIAS[k].vol === ck);
              return (
                <div className="mCelda" key={ck}>
                  {items.length === 0 && <span className="mVacia">—</span>}
                  {items.map((k) => (
                    <button key={k} className="mChip" onClick={() => onElegir(k)}>
                      {ESTRATEGIAS[k].nombre}
                      {ESTRATEGIAS[k].riesgo === "abierto" && <i className="alerta" title="Riesgo abierto" />}
                    </button>
                  ))}
                </div>
              );
            })}
          </React.Fragment>
        ))}
      </div>
      <div className="fichas">
        {cfg.estrategias.map((k) => (
          <article className="ficha" key={k}>
            <h3>{ESTRATEGIAS[k].nombre}</h3>
            <p className="fichaCuando">{ESTRATEGIAS[k].cuando}</p>
            <button className="accion" onClick={() => onElegir(k)}>Ver el diagrama</button>
          </article>
        ))}
      </div>
    </div>
  );
}

/* ================================================================== */
/*  PANTALLA: CHECKLIST                                                */
/* ================================================================== */

const VACIO = { ticker: "", estructura: "", tesis: "", catalizador: "", siBaja: "", siSube: "", capital: "" };

function Checklist({ estado, onGuardar }) {
  const [f, setF] = useState({ ...VACIO, ticker: estado.ticker, estructura: ESTRATEGIAS[estado.estrategia].nombre });
  const campos = [
    ["ticker", "Subyacente", "SNDU", false],
    ["estructura", "Estructura", "Put vendida 47", false],
    ["tesis", "Por qué entrás", "Soporte en 45 y quiero el papel a ese precio", true],
    ["catalizador", "Catalizador verificado", "Contrato con Microsoft confirmado el 12/07", true],
    ["siBaja", "Qué hacés si va en contra", "Acepto asignación y vendo calls sobre el papel", true],
    ["siSube", "Qué hacés si va a favor", "Recompro al 50% y roteo a la semana siguiente", true],
    ["capital", "Capital comprometido", "4.800", false],
  ];
  const completo = Object.values(f).every((v) => v.trim().length > 0);
  return (
    <div className="columnaMedia">
      <p className="intro">
        Ninguna orden entra sin plan de salida escrito. Si no podés completar los dos escenarios,
        todavía no entendés la operación lo suficiente como para ponerle plata.
      </p>
      <section className="bloque">
        <div className="bloqueTit">Plan de la operación</div>
        <div className="bloqueCuerpo">
          {campos.map(([k, etq, ph, largo]) => (
            <label className="campo" key={k}>
              <span className="etq">{etq}</span>
              {largo
                ? <textarea rows="2" placeholder={ph} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
                : <input placeholder={ph} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />}
            </label>
          ))}
        </div>
      </section>
      <div className="pie">
        <span className="pieEstado">{completo ? "Plan completo. Ya podés operar." : "Faltan campos. Completá todo antes de entrar."}</span>
        <button className="accion grande" disabled={!completo} onClick={() => { medir("guarda_plan"); onGuardar(f); setF({ ...VACIO }); }}>
          Guardar en bitácora
        </button>
      </div>
    </div>
  );
}

/* ================================================================== */
/*  PANTALLA: BITÁCORA                                                 */
/* ================================================================== */

function Bitacora({ ops, setOps, cargado, onBorrarTodo }) {
  const [confirmando, setConfirmando] = useState(false);
  const cerrar = (id, resultado) => setOps(ops.map((o) => (o.id === id ? { ...o, resultado } : o)));
  const abiertas = ops.filter((o) => !o.resultado).length;
  const ganadas = ops.filter((o) => o.resultado === "ganada").length;
  const cerradas = ops.filter((o) => o.resultado).length;

  if (!cargado) return (
    <div className="columnaMedia">
      <div className="vacio"><p>Buscando tus operaciones…</p></div>
    </div>
  );

  if (ops.length === 0) return (
    <div className="columnaMedia">
      <div className="vacio">
        <p>Todavía no hay operaciones registradas.</p>
        <p className="vacioSub">Completá un plan en <strong>Antes de entrar</strong> y va a aparecer acá.</p>
      </div>
    </div>
  );

  return (
    <div className="columnaAncha">
      <div className="resumen">
        <div><span className="metEtq">Abiertas</span><div className="metVal">{abiertas}</div></div>
        <div><span className="metEtq">Cerradas</span><div className="metVal">{cerradas}</div></div>
        <div><span className="metEtq">Aciertos</span><div className="metVal">{cerradas ? Math.round((ganadas / cerradas) * 100) + "%" : "—"}</div></div>
      </div>
      {ops.map((o) => (
        <article className="op" key={o.id}>
          <div className="opCab">
            <div><strong>{o.ticker}</strong> <span className="opEstr">{o.estructura}</span></div>
            <div className="opAcc">
              {o.resultado
                ? <span className="opTag" style={{ background: o.resultado === "ganada" ? "var(--ganancia)" : "var(--perdida)" }}>{o.resultado.toUpperCase()}</span>
                : <>
                  <button className="accion chico" onClick={() => cerrar(o.id, "ganada")}>Cerró bien</button>
                  <button className="accion chico" onClick={() => cerrar(o.id, "perdida")}>Cerró mal</button>
                </>}
            </div>
          </div>
          <dl className="opDatos">
            <div><dt>Tesis</dt><dd>{o.tesis}</dd></div>
            <div><dt>Catalizador</dt><dd>{o.catalizador}</dd></div>
            <div><dt>Si va en contra</dt><dd>{o.siBaja}</dd></div>
            <div><dt>Si va a favor</dt><dd>{o.siSube}</dd></div>
          </dl>
        </article>
      ))}

      <div className="borrarZona">
        {confirmando ? (
          <>
            <span className="pieEstado">Se borran las {ops.length} operaciones. No se puede deshacer.</span>
            <span>
              <button className="accion chico" onClick={() => setConfirmando(false)}>Mejor no</button>
              <button className="accion chico peligro" onClick={() => { onBorrarTodo(); setConfirmando(false); }}>Sí, borrar</button>
            </span>
          </>
        ) : (
          <button className="accion chico fantasma" onClick={() => setConfirmando(true)}>Borrar la bitácora</button>
        )}
      </div>
    </div>
  );
}


/* ================================================================== */
/*  PANTALLA: CARTERA                                                  */
/* ================================================================== */

const TIPOS = {
  putVendida:  { etq: "Put vendida",  kind: "put",  dir: -1, seguroArriba: true  },
  callVendida: { etq: "Call vendida", kind: "call", dir: -1, seguroArriba: false },
  putComprada: { etq: "Put comprada", kind: "put",  dir: 1,  seguroArriba: false },
  callComprada:{ etq: "Call comprada",kind: "call", dir: 1,  seguroArriba: true  },
};

const est2 = (n) => n.toFixed(2);

const hoyISO = () => new Date().toISOString().slice(0, 10);

function diasHasta(fecha) {
  const ms = new Date(fecha + "T21:00:00Z") - new Date();
  return Math.max(0, Math.ceil(ms / 86400000));
}

// El colchón es la distancia en la dirección que te conviene.
// Negativo = el precio ya pasó el strike.
function analizarPosicion(p) {
  const t = TIPOS[p.tipo];
  const dias = diasHasta(p.vencimiento);
  const bruto = t.seguroArriba ? (p.spot - p.strike) : (p.strike - p.spot);
  const colchon = p.strike > 0 ? bruto / p.strike : 0;

  const est = bs(t.kind, p.spot, p.strike, Math.max(dias, 0) / 365, p.iv / 100).precio;
  // Si cargaste el precio real del bróker, manda ese. Si no, la estimación del modelo.
  const hayReal = p.primaHoy != null && p.primaHoy !== "" && !isNaN(parseFloat(p.primaHoy));
  const precio = hayReal ? parseFloat(p.primaHoy) : est;
  const primaCobrada = p.prima * p.contratos * 100 * (t.dir < 0 ? 1 : -1);
  const valorHoy = precio * p.contratos * 100;
  // Para una posición vendida, ganás lo que bajó el valor de recompra
  const resultado = t.dir < 0 ? primaCobrada - valorHoy : valorHoy - Math.abs(primaCobrada);
  const capturado = primaCobrada !== 0 ? resultado / Math.abs(primaCobrada) : 0;

  let estado = "tranquila", aviso = null;
  if (colchon < 0) { estado = "riesgo"; aviso = "El precio pasó el strike"; }
  else if (colchon < 0.05) { estado = "vigilar"; aviso = "A menos de 5% del strike"; }
  else if (colchon < 0.10) { estado = "vigilar"; }

  if (t.dir < 0 && capturado >= 0.5) aviso = "Llegó al 50%: momento de cerrar";
  if (t.dir < 0 && capturado <= -2) aviso = "Perdiendo 200% de la prima";

  /* --- Si te asignan --- */
  // En una put vendida comprás al strike, y la prima cobrada te abarata el costo.
  // En una call vendida entregás al strike, y la prima se suma a lo que recibís.
  const primaPorAccion = p.prima * (t.dir < 0 ? 1 : -1);
  const enElDinero = t.seguroArriba ? p.spot < p.strike : p.spot > p.strike;
  let asignacion = null;
  if (t.dir < 0) {
    const efectivo = t.kind === "put" ? p.strike - primaPorAccion : p.strike + primaPorAccion;
    const desembolso = t.kind === "put" ? efectivo * p.contratos * 100 : null;
    // Diferencia entre el precio efectivo y el precio de mercado de hoy
    const contra = t.kind === "put" ? (p.spot - efectivo) / efectivo : (efectivo - p.spot) / p.spot;
    asignacion = {
      efectivo,
      desembolso,
      contra,
      accion: t.kind === "put" ? "Comprás" : "Entregás",
      enElDinero,
    };
  }

  /* --- Rolar al mes siguiente (estimación) --- */
  let rolado = null;
  if (t.dir < 0 && dias <= 45) {
    const diasNuevo = dias + 30;
    const { precio: precioNuevo } = bs(t.kind, p.spot, p.strike, diasNuevo / 365, p.iv / 100);
    const credito = (precioNuevo - precio) * p.contratos * 100;
    rolado = { diasNuevo, credito, precioNuevo };
  }

  const recomprar = precio * p.contratos * 100;
  const porcentajePrima = Math.abs(primaCobrada) > 0 ? recomprar / Math.abs(primaCobrada) : 0;

  return { dias, colchon, resultado, capturado, estado, aviso, valorHoy, primaCobrada,
           asignacion, rolado, enElDinero, recomprar, porcentajePrima, precioUnitario: precio,
           hayReal, estimado: est };
}

const VACIA = {
  ticker: "", tipo: "putVendida", strike: "", prima: "", contratos: "1",
  vencimiento: "", spot: "", iv: "55",
};

function Cartera({ posiciones, setPosiciones, cargado }) {
  const [form, setForm] = useState(VACIA);
  const [abierto, setAbierto] = useState(false);
  const [refrescando, setRefrescando] = useState(false);
  const [refrescoMsg, setRefrescoMsg] = useState("");

  // Cotización automática mientras cargás una posición nueva
  const cot = useCotizacion(form.ticker, (d) => {
    medir("usa_cotizacion", { donde: "cartera" });
    setForm((f) => ({ ...f, spot: String(d.precio) }));
  }, abierto);

  // Actualiza el precio de todas las posiciones abiertas
  const refrescarTodo = async () => {
    setRefrescando(true);
    setRefrescoMsg("");
    const tickers = [...new Set(posiciones.map((p) => p.ticker))];
    const precios = {};
    let fallaron = 0;
    for (const t of tickers) {
      try { precios[t] = (await traerCotizacion(t)).precio; }
      catch { fallaron++; }
    }
    if (Object.keys(precios).length) {
      setPosiciones((ps) => ps.map((p) => (precios[p.ticker] ? { ...p, spot: precios[p.ticker] } : p)));
      medir("refresca_cartera");
    }
    setRefrescando(false);
    setRefrescoMsg(
      fallaron === 0 ? `Actualizadas a las ${new Date().toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}`
                     : `${fallaron} sin actualizar — cargalas a mano`
    );
  };

  const filas = useMemo(() => posiciones
    .map((p) => ({ p, a: analizarPosicion(p) }))
    .sort((x, y) => x.a.colchon - y.a.colchon), [posiciones]);

  const completo = ["ticker", "strike", "prima", "vencimiento", "spot"].every((k) => String(form[k]).trim());

  const agregar = () => {
    medir("carga_posicion", { tipo: form.tipo });
    setPosiciones([...posiciones, {
      id: Date.now(),
      ticker: form.ticker.toUpperCase(),
      tipo: form.tipo,
      strike: parseFloat(form.strike),
      prima: parseFloat(form.prima),
      contratos: Math.max(1, parseInt(form.contratos) || 1),
      vencimiento: form.vencimiento,
      spot: parseFloat(form.spot),
      iv: Math.max(1, parseFloat(form.iv) || 55),
    }]);
    setForm(VACIA);
    setAbierto(false);
  };

  const actualizarPrima = (id, v) => {
    if (v && !posiciones.find((p) => p.id === id)?.primaHoy) medir("usa_precio_real");
    setPosiciones(posiciones.map((p) => (p.id === id ? { ...p, primaHoy: v } : p)));
  };
  const actualizarSpot = (id, v) =>
    setPosiciones(posiciones.map((p) => (p.id === id ? { ...p, spot: Math.max(0.01, v || 0.01) } : p)));
  const cerrar = (id) => setPosiciones(posiciones.filter((p) => p.id !== id));

  const enRiesgo = filas.filter((f) => f.a.estado !== "tranquila").length;
  const resultadoTotal = filas.reduce((a, f) => a + f.a.resultado, 0);
  const primaTotal = filas.reduce((a, f) => a + Math.abs(f.a.primaCobrada), 0);

  if (!cargado) return <div className="columnaMedia"><div className="vacio"><p>Buscando tus posiciones…</p></div></div>;

  return (
    <div className="columnaAncha">
      {posiciones.length > 0 && (
        <div className="resumen">
          <div><span className="metEtq">Posiciones</span><div className="metVal">{posiciones.length}</div></div>
          <div><span className="metEtq">Para vigilar</span>
            <div className="metVal" style={{ color: enRiesgo ? "var(--perdida)" : "var(--ganancia)" }}>{enRiesgo}</div></div>
          <div><span className="metEtq">Prima en juego</span><div className="metVal">{usd(primaTotal)}</div></div>
          <div><span className="metEtq">Resultado si cerrás</span>
            <div className="metVal" style={{ color: resultadoTotal >= 0 ? "var(--ganancia)" : "var(--perdida)" }}>
              {usd(resultadoTotal)}</div></div>
        </div>
      )}

      {posiciones.length > 0 && (
        <div className="refresco">
          <button className="accion chico" onClick={refrescarTodo} disabled={refrescando}>
            {refrescando ? "Actualizando…" : "Actualizar precios"}
          </button>
          {refrescoMsg && <span className="refrescoMsg">{refrescoMsg}</span>}
        </div>
      )}

      {filas.length === 0 && !abierto && (
        <div className="vacio">
          <p>Todavía no cargaste posiciones.</p>
          <p className="vacioSub">Agregá las que tenés abiertas y vas a ver qué tan cerca están del strike.</p>
        </div>
      )}

      {filas.map(({ p, a }) => (
        <article className={`pos pos-${a.estado}`} key={p.id}>
          <div className="posCab">
            <div className="posId">
              <strong>{p.ticker}</strong>
              <span className="posTipo">{TIPOS[p.tipo].etq} {p.strike}</span>
              {p.contratos > 1 && <span className="posQty">×{p.contratos}</span>}
            </div>
            <div className="posColchon">
              <span className="metEtq">Colchón al strike</span>
              <div className="posColchonVal">
                {a.colchon >= 0 ? "" : "\u2212"}{Math.abs(a.colchon * 100).toFixed(1).replace(".", ",")}%
              </div>
            </div>
          </div>

          <div className="posBarra" role="img"
            aria-label={`Colchón de ${(a.colchon * 100).toFixed(0)} por ciento`}>
            <div className="posBarraFill"
              style={{ width: `${Math.min(100, Math.max(3, (a.colchon + 0.1) * 400))}%` }} />
            <div className="posBarraStrike" />
          </div>

          {a.aviso && <div className="posAviso">{a.aviso}</div>}

          <div className="recompra">
            <div className="recompraPpal">
              <div className="metEtq">Recomprar hoy</div>
              <div className="recompraVal">{usd2(a.recomprar)}</div>
              <div className="metPie">
                {a.hayReal ? "precio de tu bróker" : `estimado · ${usd2(a.precioUnitario)} por acción`}
              </div>
            </div>
            <div className="recompraPct">
              <div className="metEtq">De la prima cobrada</div>
              <div className="recompraPctVal"
                style={{ color: a.porcentajePrima <= 0.5 ? "var(--ganancia)" : a.porcentajePrima >= 2 ? "var(--perdida)" : "var(--tinta)" }}>
                {(a.porcentajePrima * 100).toFixed(0)}%
              </div>
              <div className="metPie">
                {a.porcentajePrima <= 0.5 ? "zona de cerrar" : a.porcentajePrima >= 2 ? "zona de cortar" : "entre 50% y 200%"}
              </div>
            </div>
            <div className="recompraReal">
              <label className="etq" htmlFor={`pr-${p.id}`}>Precio real del bróker</label>
              <input id={`pr-${p.id}`} type="number" step="0.01" placeholder={est2(a.estimado)}
                value={p.primaHoy ?? ""}
                onChange={(e) => actualizarPrima(p.id, e.target.value)} />
              <div className="metPie">{a.hayReal ? "usando el tuyo" : "vacío = estimación"}</div>
            </div>
          </div>

          <div className="posDatos">
            <div>
              <dt>Precio actual</dt>
              <dd>
                <input type="number" step="0.01" value={p.spot} className="posSpot"
                  onChange={(e) => actualizarSpot(p.id, parseFloat(e.target.value))}
                  aria-label={`Precio actual de ${p.ticker}`} />
              </dd>
            </div>
            <div><dt>Días</dt><dd>{a.dias}</dd></div>
            <div><dt>Prima cobrada</dt><dd>{usd2(Math.abs(a.primaCobrada))}</dd></div>
            <div>
              <dt>Resultado hoy</dt>
              <dd style={{ color: a.resultado >= 0 ? "var(--ganancia)" : "var(--perdida)" }}>
                {usd2(a.resultado)} <span className="posPct">({(a.capturado * 100).toFixed(0)}%)</span>
              </dd>
            </div>
          </div>

          {a.asignacion && (
            <div className={`asig ${a.asignacion.enElDinero ? "asigActiva" : ""}`}>
              <div className="asigFila">
                <div>
                  <div className="metEtq">Si te asignan</div>
                  <div className="asigVal">
                    {a.asignacion.accion} a {usd2(a.asignacion.efectivo)}
                  </div>
                  <div className="metPie">
                    strike {p.strike} {TIPOS[p.tipo].kind === "put" ? "menos" : "más"} la prima de {p.prima}
                  </div>
                </div>
                {a.asignacion.desembolso != null && (
                  <div>
                    <div className="metEtq">Desembolso</div>
                    <div className="asigVal">{usd(a.asignacion.desembolso)}</div>
                    <div className="metPie">{p.contratos * 100} acciones</div>
                  </div>
                )}
                <div>
                  <div className="metEtq">Contra el precio de hoy</div>
                  <div className="asigVal" style={{ color: a.asignacion.contra >= 0 ? "var(--ganancia)" : "var(--perdida)" }}>
                    {a.asignacion.contra >= 0 ? "+" : "\u2212"}{Math.abs(a.asignacion.contra * 100).toFixed(1).replace(".", ",")}%
                  </div>
                  <div className="metPie">
                    {TIPOS[p.tipo].kind === "put"
                      ? (a.asignacion.contra >= 0 ? "comprás por debajo del mercado" : "comprás por encima del mercado")
                      : (a.asignacion.contra >= 0 ? "vendés por encima del mercado" : "vendés por debajo del mercado")}
                  </div>
                </div>
              </div>

              {a.rolado && (
                <div className="rol">
                  <span className="metEtq">Rolar 30 días más</span>
                  <span className={`rolVal ${a.rolado.credito > 0 ? "rolBien" : "rolMal"}`}>
                    {a.rolado.credito > 0 ? "Crédito de " : "Débito de "}{usd2(Math.abs(a.rolado.credito))}
                  </span>
                  <span className="rolNota">
                    {a.rolado.credito > 0
                      ? "estimado — rolar tiene sentido si la tesis sigue en pie"
                      : "estimado — pagarías por rolar, revisá si conviene"}
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="posPie">
            <button className="accion chico fantasma" onClick={() => cerrar(p.id)}>Cerrar posición</button>
          </div>
        </article>
      ))}

      {abierto ? (
        <section className="bloque" style={{ marginTop: 18 }}>
          <div className="bloqueTit">Nueva posición</div>
          <div className="bloqueCuerpo">
            <div className="fila3">
              <label className="campo"><span className="etq">Ticker</span>
                <input value={form.ticker} placeholder="SNDU"
                  onChange={(e) => setForm({ ...form, ticker: e.target.value.toUpperCase() })} /></label>
              <label className="campo"><span className="etq">Tipo</span>
                <select value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value })}>
                  {Object.entries(TIPOS).map(([k, v]) => <option key={k} value={k}>{v.etq}</option>)}
                </select></label>
              <label className="campo"><span className="etq">Contratos</span>
                <input type="number" min="1" value={form.contratos}
                  onChange={(e) => setForm({ ...form, contratos: e.target.value })} /></label>
            </div>
            <div className="fila3">
              <label className="campo"><span className="etq">Strike</span>
                <input type="number" step="0.5" value={form.strike} placeholder="48"
                  onChange={(e) => setForm({ ...form, strike: e.target.value })} /></label>
              <label className="campo"><span className="etq">Prima cobrada</span>
                <input type="number" step="0.05" value={form.prima} placeholder="1.20"
                  onChange={(e) => setForm({ ...form, prima: e.target.value })} /></label>
              <label className="campo"><span className="etq">Volatilidad %</span>
                <input type="number" step="1" value={form.iv}
                  onChange={(e) => setForm({ ...form, iv: e.target.value })} /></label>
            </div>
            <div className="fila2">
              <label className="campo"><span className="etq">Vencimiento</span>
                <input type="date" value={form.vencimiento} min={hoyISO()}
                  onChange={(e) => setForm({ ...form, vencimiento: e.target.value })} /></label>
              <label className="campo"><span className="etq">Precio actual</span>
                <input type="number" step="0.01" value={form.spot} placeholder="51.20"
                  onChange={(e) => setForm({ ...form, spot: e.target.value })} /></label>
            </div>
            <EstadoCotizacion {...cot} />
            <div className="pie">
              <button className="accion chico fantasma" onClick={() => { setAbierto(false); setForm(VACIA); }}>Cancelar</button>
              <button className="accion" disabled={!completo} onClick={agregar}>Agregar a la cartera</button>
            </div>
          </div>
        </section>
      ) : (
        <button className="accion grande" style={{ marginTop: 18 }} onClick={() => setAbierto(true)}>
          + Agregar posición
        </button>
      )}
    </div>
  );
}

/* ================================================================== */
/*  PANTALLA: SEGUIMIENTO                                              */
/* ================================================================== */

// Celda de indicador con semáforo. Verde donde conviene entrar,
// rojo donde conviene esperar. Para quien vende puts, sobrevendido es oportunidad.
// Resume el sistema en una sola marca: verde si cumple las dos
// condiciones, gris si no. El capital sugerido va debajo.
function Senal({ ev }) {
  if (!ev) return <span className="segNd">—</span>;
  return (
    <span className={`senal ${ev.habilitado ? "senalSi" : "senalNo"}`}
      title={ev.condiciones.map((c) => `${c.etq}: ${c.detalle}`).join(" · ")}>
      {ev.habilitado ? `${ev.capital}%` : "—"}
    </span>
  );
}

function Ind({ valor, tipo }) {
  if (valor == null || isNaN(valor)) return <span className="segNd">—</span>;
  let color = "var(--tinta)";
  if (tipo === "rsi") {
    if (valor <= 30) color = "var(--ganancia)";
    else if (valor >= 70) color = "var(--perdida)";
    return <span className="indVal" style={{ color }}>{valor.toFixed(0)}</span>;
  }
  color = valor >= 0 ? "var(--ganancia)" : "var(--perdida)";
  return (
    <span className="indVal" style={{ color }}>
      {valor >= 0 ? "+" : "\u2212"}{Math.abs(valor).toFixed(1).replace(".", ",")}%
    </span>
  );
}

function Seguimiento({ lista, setLista, onElegir, cargado }) {
  const [nuevo, setNuevo] = useState("");
  const [datos, setDatos] = useState({});
  const [cargando, setCargando] = useState(false);
  const [actualizado, setActualizado] = useState("");
  const [error, setError] = useState("");
  const [ind, setInd] = useState({});
  const [indCargando, setIndCargando] = useState(false);
  const [indProgreso, setIndProgreso] = useState("");

  const refrescar = async (tickers) => {
    const lote = tickers ?? lista;
    if (!lote.length) return;
    setCargando(true);
    const acc = {};
    for (const t of lote) {
      try { acc[t] = await traerCotizacion(t); } catch { acc[t] = null; }
    }
    setDatos((d) => ({ ...d, ...acc }));
    setCargando(false);
    setActualizado(new Date().toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" }));
  };

  const traerInd = async () => {
    if (!lista.length) return;
    setIndCargando(true);
    setIndProgreso(lista.length > 6 ? `0 de ${lista.length}` : "");
    await traerIndicadoresEnTandas(lista, (parcial, hechos, total) => {
      setInd((x) => ({ ...x, ...parcial }));
      setIndProgreso(total > 6 ? `${hechos} de ${total}` : "");
    });
    setIndCargando(false);
    setIndProgreso("");
    medir("carga_indicadores");
  };

  useEffect(() => { if (cargado && lista.length) refrescar(lista); }, [cargado]);

  const agregar = async () => {
    const t = nuevo.trim().toUpperCase();
    setError("");
    if (!t) return;
    if (lista.includes(t)) { setError(`${t} ya está en la lista`); return; }
    if (lista.length >= 30) { setError("Máximo 30 acciones"); return; }
    setCargando(true);
    try {
      const d = await traerCotizacion(t);
      setDatos((x) => ({ ...x, [t]: d }));
      setLista([...lista, t]);
      setNuevo("");
      medir("agrega_seguimiento");
    } catch (e) {
      setError(e.message);
    }
    setCargando(false);
  };

  const quitar = (t) => setLista(lista.filter((x) => x !== t));

  // Posición dentro del rango del día: 0 = en el mínimo, 100 = en el máximo
  const posRango = (d) => {
    if (!d || d.maximo === d.minimo) return 50;
    return Math.max(0, Math.min(100, ((d.precio - d.minimo) / (d.maximo - d.minimo)) * 100));
  };

  return (
    <div className="columnaAncha">
      <p className="intro">
        Las acciones que mirás antes de decidir. Cada fila muestra dónde está el precio
        dentro del rango del día: cerca del mínimo suele ser mejor momento para vender puts.
      </p>

      <div className="segAlta">
        <input
          value={nuevo}
          placeholder="Agregar ticker"
          onChange={(e) => setNuevo(e.target.value.toUpperCase())}
          onKeyDown={(e) => e.key === "Enter" && agregar()}
          aria-label="Ticker a agregar"
        />
        <button className="accion" onClick={agregar} disabled={cargando || !nuevo.trim()}>
          {cargando ? "Buscando…" : "Agregar"}
        </button>
        {lista.length > 0 && (
          <button className="accion fantasma" onClick={() => refrescar()} disabled={cargando}>
            Actualizar
          </button>
        )}
        {lista.length > 0 && (
          <button className="accion fantasma" onClick={traerInd} disabled={indCargando}>
            {indCargando ? (indProgreso || "Calculando…") : "Indicadores"}
          </button>
        )}
        {actualizado && <span className="segHora">Actualizado {actualizado}</span>}
      </div>
      {error && <div className="segError">{error}</div>}

      {lista.length === 0 ? (
        <div className="vacio">
          <p>Todavía no seguís ninguna acción.</p>
          <p className="vacioSub">Agregá los tickers que mirás habitualmente y vas a verlos todos juntos.</p>
        </div>
      ) : (
        <div className="segTabla">
          <div className="segCab">
            <span>Ticker</span><span>Precio</span><span>Día</span>
            <span>Rango del día</span><span>RSI</span>
            <span>vs 20</span><span>vs 200</span><span>Sistema</span><span />
          </div>
          {lista.map((t) => {
            const d = datos[t];
            if (!d) return (
              <div className="segFila segFilaVacia" key={t}>
                <span className="segTicker">{t}</span>
                <span className="segNd" style={{ gridColumn: "2 / 9" }}>
                  {cargando ? "Buscando…" : "Sin datos"}
                </span>
                <button className="segX" onClick={() => quitar(t)} aria-label={`Quitar ${t}`}>×</button>
              </div>
            );
            const sube = d.variacion >= 0;
            const pos = posRango(d);
            const i = ind[t];
            return (
              <div className="segFila" key={t}>
                <button className="segTicker segTickerBtn" onClick={() => onElegir(t, d.precio)}
                  title="Abrir en el diagrama">{t}</button>
                <span className="segPrecio">{usd2(d.precio)}</span>
                <span className={sube ? "segSube" : "segBaja"}>
                  {sube ? "+" : "\u2212"}{Math.abs(d.variacion).toFixed(2).replace(".", ",")}%
                </span>
                <span className="segRango">
                  <span className="segRangoBarra">
                    <span className="segRangoPunto" style={{ left: `${pos}%` }} />
                  </span>
                  <span className="segRangoNums">{usd2(d.minimo)} – {usd2(d.maximo)}</span>
                </span>
                <Ind valor={i?.rsi} tipo="rsi" />
                <Ind valor={i?.distancia20} tipo="pct" />
                <Ind valor={i?.distancia200} tipo="pct" />
                <Senal ev={evaluarCandidato(i)} />
                <button className="segX" onClick={() => quitar(t)} aria-label={`Quitar ${t}`}>×</button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ================================================================== */
/*  PANTALLA: PORTADA                                                  */
/* ================================================================== */

function Portada({ onEntrar }) {
  const beneficios = [
    ["Ves la pérdida antes de sufrirla",
     "No un número suelto: la curva completa, la zona de pérdida rayada y cuánto perdés exactamente si el papel cae 30%. Antes de mandar la orden, no después."],
    ["Entendés por qué cerrar al 50%",
     "Arrastrás el deslizador de días y mirás cómo se derrite la prima. Lo que normalmente se explica con palabras acá se ve: la curva se aplana mucho antes del vencimiento."],
    ["No entrás sin plan de salida",
     "El checklist no te deja guardar la operación hasta que escribas qué hacés si va en contra y qué hacés si va a favor. Si no lo podés escribir, todavía no entendés la operación."],
  ];
  const niveles = [
    ["Principiante", "Cuatro estructuras, explicadas sin jerga. Sin griegas, sin formularios, con glosario."],
    ["Intermedio", "Spreads, capital comprometido, retorno anualizado y el plan de salida calculado."],
    ["Avanzado", "Armado libre de patas. Delta, gamma, theta y vega. Todo visible, nada redondeado."],
  ];

  // curva decorativa: una put vendida
  const pts = [];
  for (let i = 0; i <= 60; i++) {
    const x = i / 60;
    const S = 30 + x * 40;
    const v = Math.min(120, (Math.max(0, 48 - S) * -1 + 1.2) * 10);
    pts.push(`${(x * 620).toFixed(1)},${(90 - v * 0.62).toFixed(1)}`);
  }

  return (
    <div className="portada">
      <header className="pHero">
        <div className="pHeroTxt">
          <div className="pSello">Taller de opciones · en castellano</div>
          <h1 className="pTitulo">Antes de mandar la orden,<br />mirá qué te puede pasar.</h1>
          <p className="pBajada">
            Armás la estructura, ves el resultado dibujado y escribís tu plan de salida
            antes de entrar. Gratis, sin registro y funciona sin conexión.
          </p>
          <button className="pCta" onClick={onEntrar}>Abrir la herramienta</button>
          <div className="pNota">No pide datos. No hay cuentas. Todo queda en tu dispositivo.</div>
        </div>
        <svg className="pCurva" viewBox="0 0 620 200" aria-hidden="true">
          <defs>
            <pattern id="pHatch" width="7" height="7" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0" x2="0" y2="7" stroke="#B0402C" strokeWidth="1.6" opacity=".6" />
            </pattern>
          </defs>
          <line x1="0" y1="90" x2="620" y2="90" stroke="#F2F5F759" strokeWidth="1.5" />
          <polyline points={pts.join(" ")} fill="none" stroke="#F2F5F7" strokeWidth="3" strokeLinejoin="round" />
          <line x1="196" y1="20" x2="196" y2="180" stroke="#C08416" strokeWidth="1.6" strokeDasharray="7 4" />
          <text x="204" y="176" fill="#C08416" fontFamily="monospace" fontSize="12">equilibrio</text>
        </svg>
      </header>

      <section className="pBloque">
        <h2 className="pH2">Para qué sirve</h2>
        <div className="pGrid">
          {beneficios.map(([t, d], i) => (
            <article className="pCard" key={t}>
              <span className="pNum">{String(i + 1).padStart(2, "0")}</span>
              <h3>{t}</h3>
              <p>{d}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="pBloque pOscuro">
        <h2 className="pH2">Se adapta a lo que sabés</h2>
        <p className="pIntro">
          La misma app cambia según tu nivel. No es un filtro de estrategias: cambia qué
          secciones existen, cuánto control tenés y qué números se muestran.
        </p>
        <div className="pGrid">
          {niveles.map(([t, d]) => (
            <article className="pCard pCardOscuro" key={t}>
              <h3>{t}</h3>
              <p>{d}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="pBloque">
        <h2 className="pH2">Qué vas a encontrar adentro</h2>
        <ul className="pLista">
          <li><strong>Diagrama de resultado</strong> — diez estructuras, de la put vendida al iron condor</li>
          <li><strong>Curva antes del vencimiento</strong> — con volatilidad y días ajustables</li>
          <li><strong>Las griegas traducidas</strong> — delta no dice 0,42, dice cuánto ganás por dólar</li>
          <li><strong>Matriz de estrategias</strong> — qué usar según lo que esperás del mercado</li>
          <li><strong>Checklist antes de entrar</strong> — el plan de salida, escrito</li>
          <li><strong>Bitácora</strong> — lo que operaste y cómo salió</li>
        </ul>
        <button className="pCta pCtaFinal" onClick={onEntrar}>Empezar</button>
      </section>

      <footer className="pPie">
        Herramienta de estudio. Los diagramas muestran el resultado al vencimiento, sin valor
        temporal previo, comisiones, dividendos ni asignación anticipada. No es una recomendación
        de inversión ni asesoramiento financiero.
      </footer>
    </div>
  );
}

/* ================================================================== */
/*  SHELL                                                              */
/* ================================================================== */

export default function App() {
  const [nivel, setNivel] = useState("medio");
  const [seccion, setSeccion] = useState("diagrama");
  const [ops, setOps] = useState([]);
  const [posiciones, setPosiciones] = useState([]);
  const [lista, setLista] = useState([]);
  const [estado, setEstado] = useState({
    ticker: "SNDU", spot: 50, dte: 30, iv: 55, estrategia: "csp", legs: ESTRATEGIAS.csp.legs(50),
  });
  const [cargado, setCargado] = useState(false);
  const [portada, setPortada] = useState(false);
  const [guardado, setGuardado] = useState("listo"); // listo | guardando | error

  /* --- carga inicial --- */
  useEffect(() => {
    let vivo = true;
    (async () => {
      const [bit, prefs, cart, seg] = await Promise.all([
        leer(CLAVE_BITACORA), leer(CLAVE_PREFS), leer(CLAVE_CARTERA), leer(CLAVE_SEGUIMIENTO),
      ]);
      if (!vivo) return;
      if (Array.isArray(bit)) setOps(bit);
      if (Array.isArray(cart)) setPosiciones(cart);
      if (Array.isArray(seg)) setLista(seg);
      if (prefs?.nivel && NIVELES[prefs.nivel]) setNivel(prefs.nivel);
      if (prefs?.estado?.legs?.length && ESTRATEGIAS[prefs.estado.estrategia]) setEstado(prefs.estado);
      if (!prefs) setPortada(true); // primera visita
      setCargado(true);
    })();
    return () => { vivo = false; };
  }, []);

  /* --- guardado de la bitácora --- */
  useEffect(() => {
    if (!cargado) return;
    setGuardado("guardando");
    const t = setTimeout(async () => {
      try { await escribir(CLAVE_BITACORA, ops); setGuardado("listo"); }
      catch { setGuardado("error"); }
    }, 400);
    return () => clearTimeout(t);
  }, [ops, cargado]);

  /* --- guardado de la cartera --- */
  useEffect(() => {
    if (!cargado) return;
    setGuardado("guardando");
    const t = setTimeout(async () => {
      try { await escribir(CLAVE_CARTERA, posiciones); setGuardado("listo"); }
      catch { setGuardado("error"); }
    }, 400);
    return () => clearTimeout(t);
  }, [posiciones, cargado]);

  /* --- guardado de la lista de seguimiento --- */
  useEffect(() => {
    if (!cargado) return;
    const t = setTimeout(() => {
      escribir(CLAVE_SEGUIMIENTO, lista).catch(() => setGuardado("error"));
    }, 400);
    return () => clearTimeout(t);
  }, [lista, cargado]);

  /* --- guardado de preferencias y último diagrama --- */
  useEffect(() => {
    if (!cargado) return;
    const t = setTimeout(() => {
      escribir(CLAVE_PREFS, { nivel, estado }).catch(() => setGuardado("error"));
    }, 600);
    return () => clearTimeout(t);
  }, [nivel, estado, cargado]);

  const borrarBitacora = async () => {
    setOps([]);
    try { await escribir(CLAVE_BITACORA, []); } catch { setGuardado("error"); }
  };

  const cfg = NIVELES[nivel];
  const visibles = cfg.secciones;

  const cambiarNivel = (n) => {
    medir("elige_nivel", { nivel: n });
    setNivel(n);
    if (!NIVELES[n].secciones.includes(seccion)) setSeccion("diagrama");
    if (!NIVELES[n].estrategias.includes(estado.estrategia)) {
      const p = NIVELES[n].estrategias[0];
      setEstado((e) => ({ ...e, estrategia: p, legs: ESTRATEGIAS[p].legs(e.spot) }));
    }
  };

  const elegirTicker = (t, precio) => {
    setEstado((e) => ({ ...e, ticker: t, spot: precio, legs: ESTRATEGIAS[e.estrategia].legs(precio) }));
    setSeccion("diagrama");
    medir("salta_a_diagrama");
  };

  const elegirEstrategia = (k) => {
    setEstado((e) => ({ ...e, estrategia: k, legs: ESTRATEGIAS[k].legs(e.spot) }));
    setSeccion("diagrama");
  };

  const guardarOp = (f) => { setOps((o) => [{ ...f, id: Date.now(), resultado: null }, ...o]); setSeccion("bitacora"); };

  if (portada) return (
    <div className="app appPortada">
      <style>{CSS}</style>
      <Portada onEntrar={() => { medir("entra_desde_portada"); setPortada(false); }} />
    </div>
  );

  return (
    <div className="app">
      <style>{CSS}</style>

      <nav className="nav">
        <div className="marca">
          <div className="marcaNom">Mesa</div>
          <div className="marcaSub">Opciones · taller</div>
        </div>
        <ul className="navLista">
          {visibles.map((k) => (
            <li key={k}>
              <button className="navBtn" aria-current={seccion === k} onClick={() => setSeccion(k)}>
                <span className="navNum">{SECCIONES[k].num}</span>
                <span className="navEtq">{SECCIONES[k].etq}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="navPie">
          <span className="etq">Tu nivel</span>
          <div className="niveles">
            {Object.entries(NIVELES).map(([k, v]) => (
              <button key={k} className="nivelBtn" aria-pressed={nivel === k} onClick={() => cambiarNivel(k)}>{v.etq}</button>
            ))}
          </div>
          <p className="navLema">{cfg.lema}</p>
          <button className="navPortada" onClick={() => setPortada(true)}>Ver presentación</button>
          <div className={`sync sync-${guardado}`}>
            <i className="syncPunto" />
            {!cargado ? "Cargando" : guardado === "guardando" ? "Guardando" : guardado === "error" ? "No se guardó" : "Todo guardado"}
          </div>
        </div>
      </nav>

      <main className="main">
        <header className="cabecera">
          <div>
            <h1 className="titulo">{SECCIONES[seccion].etq}</h1>
            <div className="subtitulo">{SECCIONES[seccion].desc}</div>
          </div>
          <div className="sello">{SECCIONES[seccion].num} / {String(visibles.length).padStart(2, "0")}</div>
        </header>

        {seccion === "aprender" && <Aprender nivel={nivel} />}
        {seccion === "diagrama" && <Diagrama nivel={nivel} estado={estado} setEstado={setEstado} onGuardar={() => setSeccion("checklist")} />}
        {seccion === "estrategias" && <Estrategias nivel={nivel} onElegir={elegirEstrategia} />}
        {seccion === "checklist" && <Checklist estado={estado} onGuardar={guardarOp} />}
        {seccion === "cartera" && <Cartera posiciones={posiciones} setPosiciones={setPosiciones} cargado={cargado} />}
        {seccion === "seguimiento" && <Seguimiento lista={lista} setLista={setLista} onElegir={elegirTicker} cargado={cargado} />}
        {seccion === "bitacora" && <Bitacora ops={ops} setOps={setOps} cargado={cargado} onBorrarTodo={borrarBitacora} />}

        <p className="aviso">
          Herramienta de estudio. Los diagramas muestran el resultado al vencimiento, sin valor temporal previo,
          comisiones, dividendos ni asignación anticipada. No es una recomendación de inversión.
        </p>
      </main>

      <nav className="tabs">
        {visibles.map((k) => (
          <button key={k} className="tabBtn" aria-current={seccion === k} onClick={() => setSeccion(k)}>
            <span className="tabNum">{SECCIONES[k].num}</span>{SECCIONES[k].etq}
          </button>
        ))}
      </nav>
    </div>
  );
}

/* ================================================================== */
/*  ESTILOS                                                            */
/* ================================================================== */

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans+Condensed:wght@500;600;700&family=IBM+Plex+Sans:wght@400;500&display=swap');

.app{
  --papel:#E4E8EC; --papel2:#F2F5F7; --tinta:#16202B;
  --tinta60:#16202B99; --tinta35:#16202B59; --linea:#16202B26;
  --ganancia:#0E7C6B; --perdida:#B0402C; --marca:#C08416;
  background:var(--papel); color:var(--tinta);
  font-family:'IBM Plex Sans',system-ui,sans-serif;
  display:grid; grid-template-columns:212px minmax(0,1fr);
  min-height:100vh; box-sizing:border-box;
}
.app *{box-sizing:border-box;}

/* ---- navegación lateral ---- */
.nav{
  background:var(--tinta); color:var(--papel2);
  display:flex; flex-direction:column; padding:22px 0 18px;
  position:sticky; top:0; height:100vh;
}
.marca{padding:0 18px 20px; border-bottom:1px solid #F2F5F71F;}
.marcaNom{font-family:'IBM Plex Sans Condensed',sans-serif; font-weight:700;
  font-size:23px; letter-spacing:.16em; text-transform:uppercase;}
.marcaSub{font-family:'IBM Plex Mono',monospace; font-size:9px;
  letter-spacing:.18em; text-transform:uppercase; opacity:.55; margin-top:5px;}
.navLista{list-style:none; margin:14px 0 0; padding:0; flex:1;}
.navBtn{
  width:100%; display:flex; align-items:baseline; gap:10px;
  background:none; border:none; border-left:3px solid transparent;
  padding:11px 18px; color:#F2F5F7A6; cursor:pointer; text-align:left;
  font-family:'IBM Plex Sans Condensed',sans-serif; font-weight:600;
  font-size:14px; letter-spacing:.06em; text-transform:uppercase;
}
.navBtn:hover{color:var(--papel2); background:#F2F5F70D;}
.navBtn[aria-current="true"]{color:var(--papel2); border-left-color:var(--marca); background:#F2F5F714;}
.navBtn:focus-visible{outline:2px solid var(--marca); outline-offset:-2px;}
.navNum{font-family:'IBM Plex Mono',monospace; font-size:9.5px; opacity:.5;}
.navPie{padding:16px 18px 0; border-top:1px solid #F2F5F71F;}
.navPie .etq{color:#F2F5F78C;}
.niveles{display:flex; flex-direction:column; gap:1px; margin-top:8px; background:#F2F5F726;}
.nivelBtn{
  font-family:'IBM Plex Mono',monospace; font-size:9.5px; letter-spacing:.14em;
  text-transform:uppercase; padding:8px 10px; text-align:left;
  background:var(--tinta); border:none; color:#F2F5F78C; cursor:pointer;
}
.nivelBtn:hover{color:var(--papel2);}
.nivelBtn[aria-pressed="true"]{background:var(--marca); color:var(--tinta); font-weight:600;}
.nivelBtn:focus-visible{outline:2px solid var(--marca); outline-offset:-2px;}
.navLema{font-size:11px; line-height:1.5; color:#F2F5F773; margin:12px 0 0;}

/* ---- barra inferior (móvil) ---- */
.tabs{display:none;}

/* ---- contenido ---- */
.main{padding:26px 26px 34px; min-width:0;}
.cabecera{display:flex; align-items:flex-end; justify-content:space-between;
  gap:18px; border-bottom:1.5px solid var(--tinta); padding-bottom:13px; margin-bottom:22px;}
.titulo{font-family:'IBM Plex Sans Condensed',sans-serif; font-weight:700; font-size:29px;
  line-height:1; letter-spacing:.055em; text-transform:uppercase; margin:0;}
.subtitulo{font-family:'IBM Plex Mono',monospace; font-size:10.5px;
  letter-spacing:.12em; text-transform:uppercase; color:var(--tinta60); margin-top:7px;}
.sello{font-family:'IBM Plex Mono',monospace; font-size:10px; letter-spacing:.14em; color:var(--tinta35);}

.grilla{display:grid; grid-template-columns:290px minmax(0,1fr); gap:22px; align-items:start;}
.columnaAncha{max-width:900px;}
.columnaMedia{max-width:600px;}
.intro{font-size:14px; line-height:1.6; color:var(--tinta60); max-width:62ch; margin:0 0 22px;
  border-left:2px solid var(--marca); padding-left:12px;}

/* ---- bloques ---- */
.bloque{background:var(--papel2); border:1.5px solid var(--tinta);}
.bloque + .bloque{margin-top:18px;}
.bloqueTit{font-family:'IBM Plex Mono',monospace; font-size:10px; letter-spacing:.16em;
  text-transform:uppercase; padding:8px 12px; background:var(--tinta); color:var(--papel2);
  display:flex; justify-content:space-between; align-items:center;}
.bloqueCuerpo{padding:13px 12px;}

.campo{display:block; margin-bottom:12px;}
.campo:last-child{margin-bottom:0;}
.etq{display:block; font-family:'IBM Plex Mono',monospace; font-size:9.5px;
  letter-spacing:.13em; text-transform:uppercase; color:var(--tinta60); margin-bottom:5px;}
input,select,textarea{width:100%; background:transparent; border:none;
  border-bottom:1.5px solid var(--tinta35); font-family:'IBM Plex Mono',monospace;
  font-size:14px; color:var(--tinta); padding:4px 2px; border-radius:0;
  -webkit-appearance:none; appearance:none; resize:vertical;}
textarea{font-family:'IBM Plex Sans',sans-serif; font-size:13.5px; line-height:1.5;}
input::placeholder,textarea::placeholder{color:var(--tinta35);}
input:focus,select:focus,textarea:focus{outline:none; border-bottom-color:var(--marca);}
input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid var(--marca); outline-offset:3px;}
.fila2{display:grid; grid-template-columns:1fr 1fr; gap:12px;}
.fila3{display:grid; grid-template-columns:1fr 1fr 1fr; gap:9px;}
.nota{font-size:12.5px; line-height:1.55; color:var(--tinta60);
  border-left:2px solid var(--marca); padding-left:9px; margin-top:13px;}

.leg{border-top:1px dashed var(--tinta35); padding-top:11px; margin-top:11px;}
.leg:first-child{border-top:none; padding-top:0; margin-top:0;}
.legTit{display:flex; justify-content:space-between; align-items:center; gap:8px;
  font-family:'IBM Plex Sans Condensed',sans-serif; font-weight:600; font-size:13px;
  letter-spacing:.04em; text-transform:uppercase; margin-bottom:8px;}
.legTag{font-family:'IBM Plex Mono',monospace; font-size:9px; letter-spacing:.1em;
  padding:3px 6px; color:var(--papel2); border:none;}
button.legTag{cursor:pointer;}
.quitar{background:none; border:none; color:var(--tinta35); cursor:pointer; font-size:15px; padding:0 2px;}
.quitar:hover{color:var(--perdida);}
.agregar{display:flex; gap:7px; margin-top:14px; padding-top:12px; border-top:1px solid var(--linea);}
.agregarBtn{flex:1; font-family:'IBM Plex Mono',monospace; font-size:9.5px; letter-spacing:.1em;
  text-transform:uppercase; padding:7px 4px; background:transparent;
  border:1px solid var(--tinta35); color:var(--tinta60); cursor:pointer;}
.agregarBtn:hover{border-color:var(--tinta); color:var(--tinta);}

/* ---- gráfico ---- */
.lienzo{border:1.5px solid var(--tinta); background:var(--papel2);}
svg{display:block; width:100%; height:auto; touch-action:none;}
.ejeTxt{font-family:'IBM Plex Mono',monospace; font-size:10px; fill:var(--tinta60);}
.marcaTxt{font-family:'IBM Plex Mono',monospace; font-size:9.5px; letter-spacing:.06em;}
.leyenda{display:flex; gap:20px; flex-wrap:wrap; padding:10px 14px; border-top:1px solid var(--linea);
  font-family:'IBM Plex Mono',monospace; font-size:10px; letter-spacing:.08em;
  text-transform:uppercase; color:var(--tinta60);}
.swatch{display:inline-block; width:11px; height:11px; margin-right:6px; vertical-align:-1px;}

/* ---- métricas ---- */
.metricas{display:grid; grid-template-columns:1fr 1fr;}
.met{padding:11px 12px; border-top:1px solid var(--linea); border-right:1px solid var(--linea);}
.met:nth-child(2n){border-right:none;}
.met:nth-child(1),.met:nth-child(2){border-top:none;}
.metEtq{font-family:'IBM Plex Mono',monospace; font-size:9px; letter-spacing:.11em;
  text-transform:uppercase; color:var(--tinta60);}
.metVal{font-family:'IBM Plex Mono',monospace; font-weight:500; font-size:19px; margin-top:4px;}
.metPie{font-family:'IBM Plex Mono',monospace; font-size:9.5px; color:var(--tinta35); margin-top:2px;}
.esc{display:grid; grid-template-columns:1fr 1fr 1fr;}
.escCol{padding:12px; border-right:1px solid var(--linea); text-align:center;}
.escCol:last-child{border-right:none;}
.escEtq{font-size:11px; color:var(--tinta60); line-height:1.4; min-height:31px;}
.escSub{font-family:'IBM Plex Mono',monospace; font-size:10px; color:var(--tinta35);}
.escVal{font-family:'IBM Plex Mono',monospace; font-size:18px; font-weight:500; margin-top:6px;}
.gest{display:flex;}
.gestCol{flex:1; padding:12px; border-right:1px solid var(--linea);}
.gestCol:last-child{border-right:none;}

/* ---- botones ---- */
.accion{font-family:'IBM Plex Mono',monospace; font-size:10px; letter-spacing:.12em;
  text-transform:uppercase; padding:8px 12px; margin-top:6px;
  background:var(--tinta); border:none; color:var(--papel2); cursor:pointer;}
.accion:hover{background:var(--marca); color:var(--tinta);}
.accion:disabled{background:var(--tinta35); cursor:not-allowed;}
.accion:focus-visible{outline:2px solid var(--marca); outline-offset:2px;}
.accion.grande{padding:12px 22px; font-size:11px;}
.accion.chico{padding:5px 9px; font-size:9px; margin:0 0 0 6px;}

/* ---- aprender ---- */
.leccion{background:var(--papel2); border:1.5px solid var(--tinta); margin-bottom:-1.5px;}
.leccionTit{width:100%; display:flex; align-items:center; gap:14px; background:none;
  border:none; padding:15px 16px; cursor:pointer; text-align:left; color:var(--tinta);
  font-family:'IBM Plex Sans Condensed',sans-serif; font-weight:600; font-size:16px;
  letter-spacing:.03em;}
.leccionTit:hover{background:#16202B0A;}
.leccionTit:focus-visible{outline:2px solid var(--marca); outline-offset:-2px;}
.leccionNum{font-family:'IBM Plex Mono',monospace; font-size:11px; color:var(--marca); font-weight:600;}
.leccionMas{margin-left:auto; font-family:'IBM Plex Mono',monospace; font-size:18px; color:var(--tinta35);}
.leccionCuerpo{margin:0; padding:0 16px 18px 46px; font-size:14px; line-height:1.65;
  color:var(--tinta60); max-width:70ch;}

/* ---- estrategias ---- */
.matriz{display:grid; grid-template-columns:150px 1fr 1fr; border:1.5px solid var(--tinta);
  background:var(--tinta); gap:1px; margin-bottom:26px;}
.mHead{background:var(--tinta); color:var(--papel2); padding:9px 12px;
  font-family:'IBM Plex Mono',monospace; font-size:9.5px; letter-spacing:.13em; text-transform:uppercase;}
.mFila{background:var(--papel2); padding:14px 12px; font-family:'IBM Plex Sans Condensed',sans-serif;
  font-weight:600; font-size:13.5px; letter-spacing:.04em; text-transform:uppercase;}
.mCelda{background:var(--papel2); padding:11px 12px; display:flex; flex-wrap:wrap; gap:6px; align-items:flex-start;}
.mChip{font-family:'IBM Plex Mono',monospace; font-size:10px; letter-spacing:.05em;
  padding:6px 9px; background:transparent; border:1px solid var(--tinta35);
  color:var(--tinta); cursor:pointer; display:inline-flex; align-items:center; gap:6px;}
.mChip:hover{background:var(--tinta); color:var(--papel2);}
.mChip:focus-visible{outline:2px solid var(--marca); outline-offset:2px;}
.alerta{width:6px; height:6px; background:var(--perdida); display:inline-block;}
.mVacia{color:var(--tinta35); font-family:'IBM Plex Mono',monospace; font-size:12px;}
.fichas{display:grid; grid-template-columns:repeat(auto-fill,minmax(240px,1fr)); gap:14px;}
.ficha{background:var(--papel2); border:1.5px solid var(--tinta); padding:14px;}
.ficha h3{font-family:'IBM Plex Sans Condensed',sans-serif; font-weight:600; font-size:15px;
  letter-spacing:.04em; text-transform:uppercase; margin:0 0 7px;}
.fichaCuando{font-size:13px; line-height:1.55; color:var(--tinta60); margin:0 0 6px;}

/* ---- checklist / bitácora ---- */
.pie{display:flex; align-items:center; justify-content:space-between; gap:16px;
  margin-top:18px; flex-wrap:wrap;}
.pieEstado{font-family:'IBM Plex Mono',monospace; font-size:10.5px; letter-spacing:.08em;
  text-transform:uppercase; color:var(--tinta60);}
.vacio{background:var(--papel2); border:1.5px dashed var(--tinta35); padding:38px 22px; text-align:center;}
.vacio p{margin:0; font-family:'IBM Plex Sans Condensed',sans-serif; font-weight:600;
  font-size:16px; letter-spacing:.04em;}
.vacioSub{margin-top:8px !important; font-family:'IBM Plex Sans',sans-serif !important;
  font-weight:400 !important; font-size:13.5px !important; color:var(--tinta60);}
.resumen{display:flex; gap:1px; background:var(--tinta); border:1.5px solid var(--tinta); margin-bottom:18px;}
.resumen > div{flex:1; background:var(--papel2); padding:12px 14px;}
.op{background:var(--papel2); border:1.5px solid var(--tinta); margin-bottom:14px;}
.opCab{display:flex; justify-content:space-between; align-items:center; gap:12px;
  padding:11px 14px; border-bottom:1px solid var(--linea); flex-wrap:wrap;}
.opCab strong{font-family:'IBM Plex Mono',monospace; font-size:15px; letter-spacing:.06em;}
.opEstr{font-size:12.5px; color:var(--tinta60); margin-left:6px;}
.opTag{font-family:'IBM Plex Mono',monospace; font-size:9px; letter-spacing:.1em;
  padding:4px 8px; color:var(--papel2);}
.opDatos{display:grid; grid-template-columns:1fr 1fr; gap:0; margin:0;}
.opDatos > div{padding:10px 14px; border-right:1px solid var(--linea); border-top:1px solid var(--linea);}
.opDatos > div:nth-child(2n){border-right:none;}
.opDatos > div:nth-child(1),.opDatos > div:nth-child(2){border-top:none;}
.opDatos dt{font-family:'IBM Plex Mono',monospace; font-size:9px; letter-spacing:.11em;
  text-transform:uppercase; color:var(--tinta60);}
.opDatos dd{margin:4px 0 0; font-size:13px; line-height:1.5;}

.sync{display:flex; align-items:center; gap:7px; margin-top:14px;
  font-family:'IBM Plex Mono',monospace; font-size:9px; letter-spacing:.12em;
  text-transform:uppercase; color:#F2F5F773;}
.syncPunto{width:6px; height:6px; border-radius:50%; background:#F2F5F759; flex:none;}
.sync-listo .syncPunto{background:var(--ganancia);}
.sync-guardando .syncPunto{background:var(--marca);}
.sync-error{color:#F0A08C;}
.sync-error .syncPunto{background:var(--perdida);}

input[type=range]{-webkit-appearance:none; appearance:none; background:transparent;
  border:none; padding:0; height:20px; cursor:pointer;}
input[type=range]::-webkit-slider-runnable-track{height:2px; background:var(--tinta35);}
input[type=range]::-moz-range-track{height:2px; background:var(--tinta35);}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none; width:14px; height:14px;
  background:var(--marca); margin-top:-6px; border:1.5px solid var(--tinta);}
input[type=range]::-moz-range-thumb{width:14px; height:14px; background:var(--marca);
  border:1.5px solid var(--tinta); border-radius:0;}
input[type=range]:focus-visible{outline:2px solid var(--marca); outline-offset:4px;}

.swatchLinea{display:inline-block; width:14px; height:0; margin-right:6px; vertical-align:3px;
  border-top:2px dashed var(--marca);}
.tiempo{display:flex; align-items:center; gap:14px; padding:10px 14px; border-top:1px solid var(--linea);}
.tiempoEtq{font-family:'IBM Plex Mono',monospace; font-size:9.5px; letter-spacing:.11em;
  text-transform:uppercase; color:var(--tinta60); white-space:nowrap;}
.tiempo input{flex:1;}
.tiempoVal{font-family:'IBM Plex Mono',monospace; font-size:13px; font-weight:500;
  min-width:62px; text-align:right;}

.griegas{display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr));}
.gri{padding:11px 12px; border-right:1px solid var(--linea); border-top:1px solid var(--linea);}
.gri:first-child{border-top:none;}
.gri:last-child{border-right:none;}

/* ---- portada ---- */
.appPortada{grid-template-columns:1fr; display:block; padding-bottom:0;}
.portada{background:var(--papel); min-height:100vh;}
.pHero{background:var(--tinta); color:var(--papel2); padding:64px 40px 56px;
  display:grid; grid-template-columns:minmax(0,1fr) minmax(0,620px); gap:44px; align-items:center;}
.pSello{font-family:'IBM Plex Mono',monospace; font-size:10px; letter-spacing:.2em;
  text-transform:uppercase; color:var(--marca); margin-bottom:20px;}
.pTitulo{font-family:'IBM Plex Sans Condensed',sans-serif; font-weight:700;
  font-size:clamp(30px,4.4vw,52px); line-height:1.06; letter-spacing:.01em; margin:0 0 20px;}
.pBajada{font-size:16.5px; line-height:1.65; color:#F2F5F7BF; max-width:52ch; margin:0 0 28px;}
.pCta{font-family:'IBM Plex Mono',monospace; font-size:12px; letter-spacing:.16em;
  text-transform:uppercase; padding:16px 32px; background:var(--marca); border:none;
  color:var(--tinta); font-weight:600; cursor:pointer;}
.pCta:hover{background:var(--papel2);}
.pCta:focus-visible{outline:2px solid var(--papel2); outline-offset:3px;}
.pNota{font-family:'IBM Plex Mono',monospace; font-size:10px; letter-spacing:.08em;
  color:#F2F5F773; margin-top:16px;}
.pCurva{width:100%; height:auto;}

.pBloque{padding:56px 40px; max-width:1100px; margin:0 auto;}
.pOscuro{background:var(--tinta); color:var(--papel2); max-width:none;}
.pH2{font-family:'IBM Plex Sans Condensed',sans-serif; font-weight:700; font-size:13px;
  letter-spacing:.2em; text-transform:uppercase; margin:0 0 8px; color:var(--marca);}
.pIntro{font-size:15px; line-height:1.6; color:#F2F5F7A6; max-width:60ch; margin:0 0 30px;}
.pGrid{display:grid; grid-template-columns:repeat(auto-fit,minmax(250px,1fr)); gap:20px; margin-top:26px;}
.pCard{background:var(--papel2); border:1.5px solid var(--tinta); padding:22px;}
.pCardOscuro{background:transparent; border-color:#F2F5F73D;}
.pNum{font-family:'IBM Plex Mono',monospace; font-size:11px; color:var(--marca); font-weight:600;}
.pCard h3{font-family:'IBM Plex Sans Condensed',sans-serif; font-weight:600; font-size:18px;
  letter-spacing:.02em; margin:8px 0 10px; line-height:1.25;}
.pCard p{font-size:14px; line-height:1.6; color:var(--tinta60); margin:0;}
.pCardOscuro p{color:#F2F5F7A6;}
.pCardOscuro h3{color:var(--papel2);}
.pLista{list-style:none; padding:0; margin:26px 0 34px; max-width:70ch;}
.pLista li{padding:13px 0; border-top:1px solid var(--linea); font-size:14.5px; line-height:1.5;
  color:var(--tinta60);}
.pLista li:last-child{border-bottom:1px solid var(--linea);}
.pLista strong{font-family:'IBM Plex Sans Condensed',sans-serif; font-weight:600;
  letter-spacing:.03em; color:var(--tinta); font-size:15px;}
.pCtaFinal{background:var(--tinta); color:var(--papel2);}
.pCtaFinal:hover{background:var(--marca); color:var(--tinta);}
.pPie{padding:26px 40px 44px; font-family:'IBM Plex Mono',monospace; font-size:10px;
  line-height:1.8; letter-spacing:.05em; color:var(--tinta35); border-top:1px solid var(--linea);
  max-width:80ch;}
.navPortada{background:none; border:none; padding:0; margin-top:10px; cursor:pointer;
  font-family:'IBM Plex Mono',monospace; font-size:9px; letter-spacing:.12em;
  text-transform:uppercase; color:#F2F5F773; text-decoration:underline; text-underline-offset:3px;}
.navPortada:hover{color:var(--papel2);}
@media (max-width:820px){
  .pHero{grid-template-columns:1fr; padding:40px 20px 36px; gap:28px;}
  .pBloque{padding:40px 20px;}
  .pPie{padding:22px 20px 36px;}
  .pCta{width:100%;}
}

/* ---- cartera ---- */
.pos{background:var(--papel2); border:1.5px solid var(--tinta); margin-bottom:14px;
  border-left-width:5px;}
.pos-tranquila{border-left-color:var(--ganancia);}
.pos-vigilar{border-left-color:var(--marca);}
.pos-riesgo{border-left-color:var(--perdida);}
.posCab{display:flex; justify-content:space-between; align-items:flex-start; gap:16px;
  padding:14px 16px 10px; flex-wrap:wrap;}
.posId strong{font-family:'IBM Plex Mono',monospace; font-size:19px; letter-spacing:.06em;}
.posTipo{font-family:'IBM Plex Sans Condensed',sans-serif; font-weight:600; font-size:13px;
  letter-spacing:.04em; text-transform:uppercase; color:var(--tinta60); margin-left:9px;}
.posQty{font-family:'IBM Plex Mono',monospace; font-size:11px; color:var(--tinta35); margin-left:7px;}
.posColchon{text-align:right;}
.posColchonVal{font-family:'IBM Plex Mono',monospace; font-size:26px; font-weight:500;
  line-height:1.1; margin-top:2px;}
.pos-tranquila .posColchonVal{color:var(--ganancia);}
.pos-vigilar .posColchonVal{color:var(--marca);}
.pos-riesgo .posColchonVal{color:var(--perdida);}

.posBarra{position:relative; height:6px; background:#16202B1A; margin:0 16px 12px;}
.posBarraFill{height:100%; background:currentColor; opacity:.5;}
.pos-tranquila .posBarraFill{background:var(--ganancia);}
.pos-vigilar .posBarraFill{background:var(--marca);}
.pos-riesgo .posBarraFill{background:var(--perdida);}
.posBarraStrike{position:absolute; left:40%; top:-3px; bottom:-3px; width:2px; background:var(--tinta);}

.posAviso{margin:0 16px 12px; padding:8px 11px; background:var(--tinta); color:var(--papel2);
  font-family:'IBM Plex Mono',monospace; font-size:10.5px; letter-spacing:.07em;
  text-transform:uppercase;}
.pos-riesgo .posAviso{background:var(--perdida);}

.posDatos{display:grid; grid-template-columns:repeat(4,1fr); margin:0; border-top:1px solid var(--linea);}
.posDatos > div{padding:10px 14px; border-right:1px solid var(--linea);}
.posDatos > div:last-child{border-right:none;}
.posDatos dt{font-family:'IBM Plex Mono',monospace; font-size:9px; letter-spacing:.11em;
  text-transform:uppercase; color:var(--tinta60);}
.posDatos dd{margin:4px 0 0; font-family:'IBM Plex Mono',monospace; font-size:15px;}
.posSpot{font-size:15px !important; padding:0 !important; border-bottom-width:1px !important;
  max-width:90px;}
.posPct{font-size:11px; color:var(--tinta35);}
.posPie{padding:10px 14px; border-top:1px solid var(--linea); text-align:right;}

@media (max-width:640px){
  .posDatos{grid-template-columns:1fr 1fr;}
  .posDatos > div:nth-child(2n){border-right:none;}
  .posDatos > div:nth-child(n+3){border-top:1px solid var(--linea);}
}

.asig{border-top:1px solid var(--linea); background:#16202B08;}
.asigActiva{background:#C0841614; border-left:3px solid var(--marca);}
.asigFila{display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr));}
.asigFila > div{padding:11px 14px; border-right:1px solid var(--linea);}
.asigFila > div:last-child{border-right:none;}
.asigVal{font-family:'IBM Plex Mono',monospace; font-size:17px; font-weight:500; margin-top:4px;}
.rol{display:flex; align-items:baseline; gap:12px; flex-wrap:wrap;
  padding:10px 14px; border-top:1px dashed var(--tinta35);}
.rolVal{font-family:'IBM Plex Mono',monospace; font-size:14px; font-weight:500;}
.rolBien{color:var(--ganancia);}
.rolMal{color:var(--perdida);}
.rolNota{font-family:'IBM Plex Mono',monospace; font-size:9.5px; color:var(--tinta35);}
@media (max-width:640px){ .asigFila > div{border-right:none; border-bottom:1px solid var(--linea);} }

.recompra{display:grid; grid-template-columns:1.2fr 1fr 1fr; border-top:1px solid var(--linea);
  background:var(--tinta); color:var(--papel2);}
.recompra > div{padding:12px 14px; border-right:1px solid #F2F5F726;}
.recompra > div:last-child{border-right:none;}
.recompra .metEtq{color:#F2F5F78C;}
.recompra .metPie{color:#F2F5F759;}
.recompraVal{font-family:'IBM Plex Mono',monospace; font-size:23px; font-weight:500; margin-top:4px;}
.recompraPctVal{font-family:'IBM Plex Mono',monospace; font-size:23px; font-weight:500; margin-top:4px;}
.recompra .recompraPctVal{filter:brightness(1.6);}
.recompraReal input{color:var(--papel2); border-bottom-color:#F2F5F759; margin-top:2px;}
.recompraReal input::placeholder{color:#F2F5F759;}
.recompraReal input:focus{border-bottom-color:var(--marca);}
.recompraReal .etq{color:#F2F5F78C;}
@media (max-width:640px){ .recompra{grid-template-columns:1fr;}
  .recompra > div{border-right:none; border-bottom:1px solid #F2F5F726;} }

/* ---- cotizaciones ---- */
.cotiz{display:flex; align-items:baseline; gap:9px; flex-wrap:wrap; margin-top:11px;
  padding:8px 10px; font-family:'IBM Plex Mono',monospace; font-size:11px; letter-spacing:.04em;}
.cotizBuscando{color:var(--tinta35); background:#16202B0A;}
.cotizError{color:var(--perdida); background:#B0402C14;}
.cotizOk{background:var(--tinta); color:var(--papel2);}
.cotizOk strong{font-size:15px; font-weight:500;}
.cotizSube{color:#6FD4C0;}
.cotizBaja{color:#F0A08C;}
.cotizCierre{color:#F2F5F773; font-size:10px;}
.refresco{display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:16px;}
.refrescoMsg{font-family:'IBM Plex Mono',monospace; font-size:10px; letter-spacing:.07em;
  text-transform:uppercase; color:var(--tinta60);}

/* ---- seguimiento ---- */
.segAlta{display:flex; gap:9px; align-items:center; flex-wrap:wrap; margin-bottom:16px;}
.segAlta input{max-width:190px; font-size:15px;}
.segHora{font-family:'IBM Plex Mono',monospace; font-size:10px; letter-spacing:.08em;
  text-transform:uppercase; color:var(--tinta35);}
.segError{font-family:'IBM Plex Mono',monospace; font-size:11px; color:var(--perdida);
  margin-bottom:14px;}

.segTabla{border:1.5px solid var(--tinta); background:var(--papel2);}
.segCab, .segFila{display:grid;
  grid-template-columns:74px 84px 66px minmax(90px,1fr) 66px 46px 62px 62px 30px;
  align-items:center; gap:10px; padding:9px 14px;}
.segCab{background:var(--tinta); color:var(--papel2);
  font-family:'IBM Plex Mono',monospace; font-size:9px; letter-spacing:.13em; text-transform:uppercase;}
.segFila{border-top:1px solid var(--linea);}
.segFila:hover{background:#16202B08;}
.segTicker{font-family:'IBM Plex Mono',monospace; font-size:15px; font-weight:600; letter-spacing:.05em;}
.segTickerBtn{background:none; border:none; padding:0; text-align:left; cursor:pointer;
  color:var(--tinta); text-decoration:underline; text-underline-offset:3px;
  text-decoration-color:var(--tinta35);}
.segTickerBtn:hover{color:var(--marca);}
.segTickerBtn:focus-visible{outline:2px solid var(--marca); outline-offset:2px;}
.segPrecio{font-family:'IBM Plex Mono',monospace; font-size:15px;}
.segSube{font-family:'IBM Plex Mono',monospace; font-size:13px; color:var(--ganancia);}
.segBaja{font-family:'IBM Plex Mono',monospace; font-size:13px; color:var(--perdida);}
.segApertura{font-family:'IBM Plex Mono',monospace; font-size:12px; color:var(--tinta60);}
.segNd{font-family:'IBM Plex Mono',monospace; font-size:11px; color:var(--tinta35);}
.segRango{display:flex; flex-direction:column; gap:4px;}
.segRangoBarra{position:relative; height:4px; background:#16202B1F;}
.segRangoPunto{position:absolute; top:-3px; width:3px; height:10px; background:var(--marca);
  transform:translateX(-50%);}
.segRangoNums{font-family:'IBM Plex Mono',monospace; font-size:9.5px; color:var(--tinta35);}
.segX{background:none; border:none; color:var(--tinta35); font-size:16px; cursor:pointer; padding:0;}
.segX:hover{color:var(--perdida);}
.segX:focus-visible{outline:2px solid var(--marca); outline-offset:2px;}

@media (max-width:860px){
  .segCab{display:none;}
  .segFila{grid-template-columns:1fr 1fr 1fr 30px; gap:8px 10px; padding:12px 14px;}
  .segRango{grid-column:1 / 4;}
}

.indVal{font-family:'IBM Plex Mono',monospace; font-size:12.5px;}

/* ---- sistema ---- */
.senal{font-family:'IBM Plex Mono',monospace; font-size:12px; font-weight:600;
  padding:3px 7px; text-align:center; display:inline-block; min-width:38px;}
.senalSi{background:var(--ganancia); color:var(--papel2);}
.senalNo{color:var(--tinta35);}

.sist{display:grid; grid-template-columns:1fr 1fr 150px;}
.sistCond{display:flex; align-items:center; gap:9px; padding:13px 14px;
  border-right:1px solid var(--linea);}
.sistMarca{font-size:16px; font-weight:700; line-height:1;}
.sistSi .sistMarca{color:var(--ganancia);}
.sistNo .sistMarca{color:var(--perdida);}
.sistEtq{font-family:'IBM Plex Sans Condensed',sans-serif; font-weight:600; font-size:13px;
  letter-spacing:.03em; text-transform:uppercase;}
.sistDet{margin-left:auto; font-family:'IBM Plex Mono',monospace; font-size:13px;
  color:var(--tinta60);}
.sistCapital{padding:11px 14px;}
.sistCapVal{font-family:'IBM Plex Mono',monospace; font-size:21px; font-weight:500; margin-top:3px;}
.sistVeredicto{padding:10px 14px; font-family:'IBM Plex Mono',monospace; font-size:11px;
  letter-spacing:.09em; text-transform:uppercase; border-top:1px solid var(--linea);}
.sistOk{background:var(--ganancia); color:var(--papel2);}
.sistEspera{background:#16202B0F; color:var(--tinta60);}
@media (max-width:640px){ .sist{grid-template-columns:1fr;}
  .sistCond{border-right:none; border-bottom:1px solid var(--linea);} }

.borrarZona{display:flex; align-items:center; justify-content:space-between; gap:14px;
  flex-wrap:wrap; margin-top:22px; padding-top:16px; border-top:1px solid var(--linea);}
.accion.fantasma{background:transparent; border:1px solid var(--tinta35); color:var(--tinta60);}
.accion.fantasma:hover{border-color:var(--perdida); background:transparent; color:var(--perdida);}
.accion.peligro{background:var(--perdida);}
.accion.peligro:hover{background:var(--perdida); color:var(--papel2); opacity:.85;}

.aviso{margin-top:26px; font-family:'IBM Plex Mono',monospace; font-size:10px;
  line-height:1.7; letter-spacing:.05em; color:var(--tinta35);
  border-top:1px solid var(--linea); padding-top:12px; max-width:80ch;}

/* ---- responsive ---- */
@media (max-width:1000px){
  .grilla{grid-template-columns:1fr;}
}
@media (max-width:820px){
  .app{grid-template-columns:1fr; padding-bottom:60px;}
  .nav{position:static; height:auto; flex-direction:row; align-items:center;
    justify-content:space-between; padding:14px 16px; gap:14px; flex-wrap:wrap;}
  .marca{padding:0; border:none;}
  .navLista{display:none;}
  .navPie{padding:0; border:none; display:flex; align-items:center; gap:10px;}
  .navPie .etq{display:none;}
  .navLema{display:none;}
  .niveles{flex-direction:row; margin:0;}
  .tabs{display:flex; position:fixed; bottom:0; left:0; right:0; z-index:20;
    background:var(--tinta); border-top:1px solid #F2F5F726;}
  .tabBtn{flex:1; background:none; border:none; border-top:3px solid transparent;
    padding:9px 2px 10px; color:#F2F5F78C; cursor:pointer;
    font-family:'IBM Plex Mono',monospace; font-size:8.5px; letter-spacing:.06em;
    text-transform:uppercase; display:flex; flex-direction:column; align-items:center; gap:3px;}
  .tabBtn[aria-current="true"]{color:var(--papel2); border-top-color:var(--marca);}
  .tabNum{font-size:9px; opacity:.5;}
  .main{padding:20px 16px 30px;}
  .titulo{font-size:23px;}
  .matriz{grid-template-columns:1fr; }
  .mHead:first-child{display:none;}
  .opDatos{grid-template-columns:1fr;}
  .opDatos > div{border-right:none; border-top:1px solid var(--linea);}
  .opDatos > div:nth-child(2){border-top:1px solid var(--linea);}
}
@media (prefers-reduced-motion:reduce){*{transition:none !important; animation:none !important;}}
`;
