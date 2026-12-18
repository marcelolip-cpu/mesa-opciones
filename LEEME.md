# Mesa · Taller de opciones

App web instalable para estudiar estructuras de opciones: diagramas de resultado,
griegas, checklist de plan de salida y bitácora.

Funciona sin conexión y guarda todo en el dispositivo. No hay servidor ni cuentas.

---

## Levantarla en tu máquina

Necesitás Node 18 o superior.

```bash
npm install
npm run dev
```

Abre en `http://localhost:5173`.

Para generar la versión de producción:

```bash
npm run build      # deja todo en dist/
npm run preview    # la probás como va a quedar en producción
```

---

## Publicarla (15 minutos, gratis)

La opción más simple es Vercel o Netlify. Los dos detectan Vite solo.

**Con Vercel:**

1. Subí la carpeta a un repositorio de GitHub.
2. Entrá a vercel.com, "Add New Project", elegí el repositorio.
3. No toques nada: detecta Vite, usa `npm run build` y publica `dist`.
4. Te queda una dirección `algo.vercel.app` con HTTPS.

**Con Netlify:** igual, pero el comando es `npm run build` y la carpeta a publicar
es `dist`. Si no usás GitHub, podés arrastrar la carpeta `dist` a netlify.com/drop.

El HTTPS es obligatorio para que funcione el modo sin conexión. Las dos plataformas
lo dan incluido.

---

## Que se instale como app

Ya está configurada como PWA. Una vez publicada:

- **Android / Chrome:** aparece solo un cartel de "Instalar app".
- **iPhone / Safari:** botón Compartir → "Agregar a inicio". No hay cartel
  automático; en iOS hay que decirle a la gente que lo haga.
- **Escritorio:** ícono de instalar en la barra de direcciones.

Instalada abre a pantalla completa, sin barra de navegador, con su ícono propio.
Para la mayoría de los usuarios es indistinguible de una app de tienda.

### Los íconos

Los tres PNG en `public/` son provisorios: la curva de payoff sobre fondo navy,
generados por código. Sirven para salir a la calle. Cuando quieras algo mejor,
reemplazalos respetando los tamaños (192, 512 y 512 enmascarable).

---

## Dónde se guardan los datos

En `localStorage`, bajo dos claves:

| Clave | Contenido |
|---|---|
| `mesa:bitacora` | Todas las operaciones registradas |
| `mesa:preferencias` | Nivel elegido y último diagrama abierto |

Consecuencias que conviene tener presentes:

- Los datos son por navegador y por dispositivo. No se sincronizan.
- Si el usuario limpia los datos del navegador, se pierden.
- En Safari, datos de sitios que no se visitan por 7 días pueden borrarse.

Para la etapa de validación esto alcanza y sobra. Si más adelante la gente pide
sincronizar entre teléfono y computadora, ahí sí hace falta backend y cuentas.

---

## Estructura

```
index.html                 punto de entrada, metadatos y theme-color
vite.config.js             configuración de compilación
src/main.jsx               arranque de React y registro del service worker
src/App.jsx                toda la app: pantallas, cálculo y estilos
public/manifest.webmanifest  identidad de la app instalada
public/sw.js               cache para el modo sin conexión
public/icono-*.png         íconos
```

Está todo en un archivo a propósito: mientras el proyecto sea chico, tener el
cálculo, las pantallas y los estilos juntos es más rápido de modificar que
buscarlos en veinte carpetas. Cuando `App.jsx` pase las 1500 líneas, conviene
separar primero el motor de cálculo (Black-Scholes y payoff), que es la parte
que menos cambia.

---

## Motor de cálculo

Black-Scholes europeo, tasa libre de riesgo fija en 4%.

Validado contra valores de referencia: una call ATM a un año con 20% de
volatilidad da 9,925 contra el 9,93 de tabla, y la paridad put-call cierra con
error de 10⁻¹⁵.

Limitaciones conocidas, honestas:

- Modelo europeo. Las opciones sobre acciones en EE.UU. son americanas: el
  riesgo de asignación anticipada no está modelado.
- No contempla dividendos.
- Una sola volatilidad para todas las patas. El skew real hace que cada strike
  tenga su propia IV.
- La tasa está fija. Importa poco en vencimientos cortos.

Para una herramienta de estudio esto es correcto. Si algún día muestra
cotizaciones reales, la IV tiene que venir de la cadena de opciones, no de un
deslizador.

---

## Antes de pensar en las tiendas

El objetivo de esta etapa es aprender si la app le sirve a alguien más que a vos.

1. Publicala y pasale el link a 15 o 20 personas que operen opciones.
2. Pediles que la usen dos semanas de verdad, no que la miren.
3. Anotá qué preguntan, dónde se traban y qué piden que no está.

Ese grupo tiene un segundo uso: Google Play exige, para cuentas personales
nuevas, 12 testers inscriptos durante 14 días corridos antes de habilitar
producción. Los mismos que te validaron el producto cumplen el requisito.

Recién después conviene gastar en Capacitor, cuentas de desarrollador y revisión.
