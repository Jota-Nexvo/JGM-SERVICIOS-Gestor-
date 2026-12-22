# JGM Gestor — Contexto del proyecto (documento de respaldo)

> Este archivo existe para que el proyecto se pueda **retomar desde cero** —en una
> sesión nueva de Claude Code, con otra persona, o directamente vos leyéndolo—
> sin perder nada de lo decidido hasta ahora. Se actualiza cada vez que se agrega
> algo importante. Si alguna vez perdés el chat, **este archivo es la memoria del
> proyecto.**
>
> **Última actualización:** 2026-12-22 — **v0.3.0 publicada en `main`** por orden
> del dueño: ampliación «Ficha de producto y control de salidas», 7 etapas. Está
> en período de prueba. Ver sección 12: qué hay y todas las decisiones.
>
> **Punto de partida guardado:** la rama `respaldo-v0.2.0` tiene la app exactamente
> como estaba antes de esta ampliación (commit `0929f02`). No borrarla ni
> modificarla. Para volver atrás se publica su contenido en `main`.

## 1. Qué es

App personal de escritorio/celular para **JGM SERVICIOS** (perforación de pozos
artesianos, mantenimiento, motobombas sumergibles y pesca de equipos) en
Paraguay. Gestiona clientes, trabajos y cobros a crédito. Es de **uso personal**
del dueño, pensada para funcionar **principalmente en el celular**, offline,
sin servidor: todos los datos viven encriptados/protegidos dentro del propio
dispositivo.

## 2. Dónde está el código

- **Repositorio:** `Jota-Nexvo/JGM-SERVICIOS-Gestor-` (GitHub)
- **Publicada:** la app se mergeó a `main` (PR #2, "publicación para instalar")
  y el dueño ya la usa instalada en el celular. Funciona de maravilla según él.
- **Rama de trabajo actual:** `claude/awesome-keller-x0dc43` (ver sección 12).
- El paquete de diseño original (prototipo de referencia) está en
  `Gestor de clientes y pagos.zip`, en la raíz del repo.

### Para retomar en una sesión nueva
Decile a Claude Code: *"Lee CONTEXTO-PROYECTO.md y README.md de este repo,
estamos trabajando en la rama `claude/awesome-keller-x0dc43`."* Con eso
alcanza para que entienda todo el historial sin releer los commits uno por uno.

### ⚠ Regla de trabajo con el dueño (NO olvidar)
En los desarrollos por etapas, el dueño quiere **aprobar cada etapa antes de
que se empiece la siguiente**: se construye una etapa, se verifica, se le
muestra el resultado, y **se espera su autorización** para continuar. En la
ampliación 2026-07 esto no se respetó (se construyó todo de corrido) y el
dueño lo marcó — que no vuelva a pasar.

## 3. Stack técnico

**Vanilla JS, sin build, sin dependencias, sin backend.** Se eligió así a
propósito: cero configuración, cero paquetes que se rompan con el tiempo, se
abre directo en cualquier navegador.

```
index.html                  Estructura: layout, pantallas, modales, pantalla de PIN
css/styles.css               Todos los estilos (tokens tomados del prototipo)
js/app.js                    Toda la lógica: datos, render, seguridad, PWA
manifest.webmanifest          Metadatos de instalación (PWA)
sw.js                         Service worker (funcionamiento offline)
assets/                       Logo original + íconos generados (192, 512, maskable, apple-touch)
Gestor de clientes y pagos.zip  Paquete de diseño original de referencia
```

`js/app.js` es un único IIFE con secciones comentadas (buscar los bloques
`// ===== Nombre =====`). No hay framework: el render es "borro y vuelvo a
pintar el HTML" (`innerHTML =`) cada vez que cambia algo, con `esc()` para
evitar inyección de HTML en todo texto que viene del usuario.

## 4. Estado actual — TODO lo implementado hasta hoy

Fases del plan original (todas hechas):

- [x] **Fase 1** — Esqueleto, layout responsive (sidebar en escritorio ≥880px /
      tab bar + FAB en celular), modelo de datos, persistencia en `localStorage`.
- [x] **Fase 2** — Clientes: lista con secciones (mayor deuda, últimos
      trabajos, último movimiento, A–Z), buscador (insensible a tildes/ñ),
      ficha, alta/edición/borrado, botón de WhatsApp.
- [x] **Fase 3** — Trabajos y pagos: alta/edición de trabajos (categoría,
      precio, contado/crédito, seña, fechas de cobro), pagos parciales con
      recálculo de saldo. **Pagos editables y borrables** individualmente
      (con recalculo de saldo y de fechas "cumplidas").
- [x] **Fase 4** — Inicio (total por cobrar, vencidos, hoy, mes
      realizado/cobrado, mayores deudores, últimos trabajos), Cobros (agenda
      agrupada: Vencidos/Hoy/Se acercan/Más adelante/Sin fecha, todas con botón
      de cobrar), posponer/fijar fecha, campanita con contador.
- [x] **Fase 5** — Fotos con IndexedDB (comprimidas a 1280px), visor a
      pantalla completa, borrado en cascada.
- [x] **Fase 6** — Ajustes: categorías editables, aviso anticipado global,
      notificaciones, exportar/importar respaldo.
- [x] **Fase 7** — PWA instalable: manifest + service worker (100% offline),
      notificaciones vía service worker (arreglado para que funcionen en
      Chrome/Android), íconos generados desde el logo.

### Agregado después de la Fase 7 (a pedido del dueño)

- **Seguridad**: pantalla de PIN de acceso (**6 a 10 dígitos**, solo se guarda
  un *hash* PBKDF2-SHA256 con 150.000 iteraciones — el PIN nunca se persiste en
  claro). Bloqueo automático a los 3 min de inactividad y en cada recarga.
  Registro de hasta 4 dispositivos (gestionable desde Ajustes → Seguridad).
  Content-Security-Policy estricta en el `<head>` (sin scripts externos, sin
  `eval`).
- **Bloqueo escalonado por intentos fallidos** (agregado 2026-07-05, opciones
  "A" y "C" pedidas por el dueño): el contador de intentos ahora es
  **persistente** (se guarda en `localStorage`, clave `jgm_lock_att_v1`), así
  que cerrar y reabrir la app **no** reinicia el bloqueo. La espera **crece**
  con cada tanda de fallos: 5 fallos → 30s, 6 → 1min, 7 → 5min, 8 → 15min,
  9 → 30min, 10+ → 1h. En los fallos 3 y 4 avisa "te quedan N intentos". Durante
  la espera hay una **cuenta regresiva viva** en pantalla y el input queda
  deshabilitado. El desbloqueo correcto y "Olvidé mi PIN" limpian el contador.
  Funciones clave en `js/app.js`: `loadAtt/saveAtt/clearAtt`, `lockSecsFor`,
  `fmtWait`, `tickCountdown/stopCountdown`.
- **Arranque en blanco**: la app empieza sin clientes ni trabajos (solo las
  categorías por defecto). Hay un botón opcional "Cargar datos de ejemplo"
  en Ajustes que **solo aparece cuando la app está vacía** — los datos de
  muestra son genéricos, sin teléfonos reales (el repo puede ser público).
- **Respaldo cifrado**: exportar un JSON cifrado con AES-GCM (clave derivada
  del PIN vía PBKDF2). Sin el PIN, el archivo es ilegible.
- **Copia en la nube (recomendada para uso diario)**: botón "Guardar copia
  en la nube" que arma la copia **sin cifrar** y la ofrece por
  `navigator.share` (menú de compartir de Android) para mandarla a Drive,
  Gmail o WhatsApp. Esta copia se abre **sin PIN** — sirve para recuperar
  los datos aunque se olvide el PIN. Hay un cartel recordatorio en Inicio
  si pasaron 7+ días sin guardar copia.
- **Fotos del lugar + ubicación por cliente**: además de las fotos de cada
  trabajo, cada cliente tiene su propia galería de fotos ("Fotos del
  lugar") y un campo de ubicación: "Marcar mi ubicación" (GPS →
  `https://www.google.com/maps?q=lat,lng`), "Pegar link" manual, "Ver en
  el mapa", "Quitar". Se guarda en `client.mapsUrl`.
- **Datos de contacto etiquetados en la ficha** (2026-07-12): debajo del
  nombre del cliente, el documento y el teléfono ya no aparecen pegados con un
  punto ("80104827-3 · 0982754854"), sino en **dos líneas rotuladas**:
  `CI/RUC.: …` y `Tel.: …` (etiqueta en negrita). Si falta un dato se muestra
  "—" en su lugar. En `renderCliente` (`js/app.js`): `docVal`/`telVal` +
  clase CSS `.info-meta-label`.
- **Pagos sin esperar la fecha**: botón "+ Registrar pago" a nivel del
  cliente en su ficha (antes solo se podía expandiendo un trabajo puntual).
  Si el cliente tiene varios trabajos con saldo, el modal muestra un
  selector. También se agregó el botón "Cobrar" en las secciones "Más
  adelante" y "Con deuda sin fecha" de la pantalla Cobros (antes solo
  Vencidos/Hoy/Se acercan lo tenían).
- **Botón "atrás" de Android integrado**: se agregó manejo de
  `history.pushState`/`popstate` para que el gesto/botón de atrás del
  celular cierre modales y el visor de fotos, y retroceda entre pantallas
  (ficha → Clientes → Inicio) en vez de cerrar la app de golpe.
- **Registro mensual de ingresos** (agregado 2026-07-05): pantalla propia
  `screen-registro` (vista `registro`, se entra desde un botón en Inicio,
  debajo de la tarjeta del mes; se vuelve con "Volver" o el botón atrás).
  Muestra, mes por mes (agrupado por año con subtotal anual y un total
  general arriba): **Facturado** (precio de los trabajos con fecha de ese
  mes, contado o crédito) y **Cobrado** (contado → precio en el mes del
  trabajo; crédito → cada pago en el mes de la fecha del pago = flujo de
  caja real). **No usa datos nuevos**: todo se calcula al vuelo desde
  `jobs`/`payments`. Funciones: `monthlyStats()`, `monthName()`,
  `renderRegistro()` (en `js/app.js`, junto a `renderInicio`). La fila del
  mes actual coincide con la tarjeta "Realizado/Cobrado" de Inicio (misma
  lógica). Es, de hecho, la **mitad de ingresos** de la futura Fase 8.
  - **Detalle por mes** (`screen-regmes`, vista `regmes`, profundidad 2 como
    `cliente`): se entra tocando una fila de mes en el registro; vuelve a la
    lista con "Volver" o el botón atrás (regmes → registro → inicio, ya
    contemplado en el handler de `popstate`). Muestra dos listas: **Facturado**
    (trabajos con fecha de ese mes: cliente, descripción, fecha, monto, chip
    Contado/Crédito) y **Cobrado** (movimientos que entraron ese mes: seña,
    cuota o contado, con cliente, concepto, descripción y fecha). Funciones:
    `monthDetail(ym)`, `renderRegMonth()`; navegación `goRegMonth(ym)`; estado
    `state.regMonth`. **Tocar una fila abre la ficha del cliente**
    (`goClient`, vía `data-open-client`); las filas de clientes eliminados no
    son tocables. Como cualquier ficha, el botón atrás desde ahí vuelve a
    Clientes (comportamiento consistente y balanceado en el historial).

### Etapa A de la ampliación (2026-07-10) — Cobranza más fácil

- **Recordatorio de cobro por WhatsApp**: `waLink(phone, text)` ahora acepta un
  texto opcional (`?text=`). Botón "Recordar por WhatsApp" en la ficha del
  cliente (junto a Registrar pago, solo si hay saldo y teléfono) y botón
  compacto verde en las tarjetas de Cobros. Mensaje: "Hola [nombre], te
  recuerdo el saldo pendiente de ₲ X por [concepto]. ¡Gracias! — JGM
  SERVICIOS" (con un solo trabajo con deuda usa su descripción; con varios,
  "los trabajos realizados"). Funciones: `waRemindMsg`, `openWaRemind`.
- **Estado de cuenta compartible**: botón "📄 Estado de cuenta" en la ficha —
  arma texto plano (cliente, cada trabajo con precio/pagado/saldo, total
  adeudado, fecha) y lo ofrece por `navigator.share`; sin soporte, lo copia al
  portapapeles. Funciones: `accountStatement`, `shareStatement`.
- **Vibración nativa**: helper `vib(pattern)`; vibra en la ejecución de toda
  confirmación de doble toque (`confirm2`, pulso doble), al guardar un pago y
  al desbloquear con el PIN.
- Cache del service worker: `jgm-gestor-v2` → `jgm-gestor-v3`.

### Etapa B de la ampliación (2026-07-10) — Mantenimiento periódico

- **Modelo**: campo opcional `client.maint = { months, next }` (sin el campo =
  sin recordatorio; compatible hacia atrás, viaja en los respaldos dentro de
  `clients` sin cambios de estructura).
- **Ficha del cliente**: bloque "Mantenimiento" (entre Ubicación y Fotos del
  lugar). Sin recordatorio → botones "Cada 3/6/12 meses" y "Otro…" (prompt de
  meses, 1–60). Activo → estado "Cada X meses · próximo dd/mm/aaaa (en N
  días / es para hoy / venció hace N días)" + acciones **✓ Hecho** (recalcula
  `next = hoy + months`), **Posponer** (reutiliza el modal de posponer, ahora
  generalizado con `ppForm.maintCid`) y **Quitar** (doble toque).
- **Cobros**: sección "Mantenimientos · N" (tarjetas `maint-card` verdosas con
  chip 🔧, borde rojo si venció) con ✓ Hecho y Posponer. Aparecen los vencidos,
  de hoy y dentro del aviso anticipado global (`remindDays`).
- **Inicio**: banner turquesa si hay mantenimientos vencidos o de hoy (1 → con
  nombre; varios → contador), botón "Ver" → Cobros.
- **Notificación diaria**: ahora suma "N mantenimiento(s) pendiente(s)" al
  texto (función `maybeNotify`).
- Funciones clave en `js/app.js`: `addMonthsIso`, `maintAlerts`,
  `maintDiffLabel`, `setMaint`, `askMaintMonths`, `maintDone`, `clearMaint`,
  `openPostMaint`.

### Etapa C1 de la ampliación (2026-07-10) — Gastos y Personal

- **Modelo**: `expenses: [{ id, date, category, subtype, amount, note, staffId,
  jobId, photos }]` y `staff: [{ id, name, phone, ci, notes }]`;
  `settings.expenseCategories` (por defecto: Movilidad, Combustible, Viáticos,
  Personal, Productos/Materiales, Otro). Migración suave en `normalizeData()`
  (usada por `loadData` e importación de respaldos viejos → arrays vacíos).
- **Pantalla Gastos** (`screen-gastos`, vista `gastos`, profundidad 2, se entra
  desde el botón "Gastos del negocio" del Registro mensual): lista agrupada por
  mes con total mensual, botón "+ Registrar gasto", editar (✎), borrar (✕ con
  doble toque, borra fotos en cascada) y 📷 para foto del comprobante (pipeline
  IndexedDB existente, `photoOwner` ahora acepta kind `'exp'`).
- **Modal de gasto** (`#modal-expense`): categoría (chips), subtipo si Viáticos
  (Desayuno/Almuerzo/Cena/Hospedaje), personal obligatorio + trabajo opcional
  si categoría Personal, fecha, monto, nota.
- **Pantalla Personales** (`screen-personal`, profundidad 3, se entra desde
  Gastos): alta/edición/borrado (modal `#modal-staff`: nombre, teléfono, CI,
  notas) y **total pagado** a cada uno (suma de gastos con su `staffId`).
  Borrar un personal conserva sus pagos registrados.
- **Registro mensual**: `monthlyStats()` ahora suma `gastos` por mes y calcula
  `resultado = cobrado − gastos`; la pantalla muestra 4 números por mes
  (grilla 2×2 en móvil), subtotales anuales Cob./Gas./Res. y el total general
  con la fila "Resultado". **Detalle del mes**: totales con Gastos y Resultado
  + panel "Gastos" con los movimientos del mes.
- **Ajustes**: nueva tarjeta "Categorías de gastos" (mismo patrón que las de
  servicio). **Respaldos**: incluyen gastos/personal/fotos de comprobantes;
  mensaje de importación con conteos nuevos.
- Funciones clave: `normalizeData`, `openExpenseModal/submitExpense/delExpense`,
  `openStaffModal/submitStaff/delStaff`, `staffById`, `renderGastos`,
  `renderPersonal`. Navegación: atrás = personal → gastos → registro → inicio.

### Etapa C2 de la ampliación (2026-07-10) — Stock y compras

- **Modelo**: `products: [{ id, name, category, notes, photos, cost /*promedio
  ponderado vigente*/, price /*venta sugerido*/, stock, minStock,
  adjusts: [{id,date,qty,reason}] /*mermas*/ }]` y `purchases: [{ id,
  type:'import'|'local', status:'paid'|'received', paidDate, receivedDate,
  note, paidAmount, totalFinal, items:[{ productId, qty, unitBase,
  unitCost /*se fija al recibir*/ }] }]`; `settings.productCategories`
  (Motor, Bomba, Relé, Repuesto, Otro). El stock y el costo NUNCA se editan a
  mano: entran con compras y bajan con mermas (y ventas, en C3).
- **Pantalla Stock** (vista `stock`, profundidad 1, acceso desde Inicio):
  banner de stock bajo, acceso a Compras (con contador "en viaje"), "+ Nuevo
  producto", línea "plata en stock (al costo)" y lista de productos (foto,
  categoría, precio venta, stock en grande, rojo si `stock ≤ minStock`).
- **Ficha de producto** (vista `producto`, prof. 2): stats (stock, costo c/u,
  venta c/u, valorizado), fotos (kind `'prod'`), editar/eliminar, **"Ajustar
  stock (rotura/pérdida)"** (modal `#modal-adjust`: cantidad ≤ stock + motivo
  obligatorio → `adjusts[]`), historial de compras del producto y de mermas.
- **Compras** (vista `compras`, prof. 2): "+ Nueva compra" (modal
  `#modal-purchase`): tipo **Importación** (2 pasos) o **Local** (1 paso).
  Items por fila (producto, cantidad, ₲ c/u) y filas de **Conjunto
  motor+bomba** (elige ambos productos, cantidad de conjuntos, precio del
  conjunto y "parte del motor" — la de la bomba se calcula sola; al guardar se
  aplana en dos items). Import → queda **"En viaje"** con `paidAmount` (default
  = suma base, editable). Botón **"Llegó la mercadería"** (modal
  `#modal-receive`): fecha + costo total final → **prorrateo proporcional al
  valor** (`unitCost = unitBase × totalFinal/sumaBase`, preview en vivo) →
  entra stock con **promedio ponderado** (`applyPurchaseToStock`). Local:
  entra directo con `unitCost = unitBase`. Pedidos en viaje se pueden borrar
  siempre (no tocaron stock todavía). Pedidos **recibidos** también se pueden
  borrar (2026-07-12): `delPurchase` detecta `status==='received'` y **revierte**
  el efecto exacto de ese pedido en cada producto (resta `qty` del stock y
  recalcula el promedio ponderado quitando `qty × unitCost` del valor total:
  `nuevoCosto = (stock×costo − qty×unitCost) / (stock−qty)`), clampeando a 0
  si ya no queda esa cantidad en stock (por ventas/mermas posteriores de ese
  lote) — en ese caso el costo puede quedar aproximado, no exacto.
- **Inicio**: tarjeta de acceso "Stock y productos" (con pedidos en viaje) y
  banner ⚠ de stock bajo.
- **FIX de historial (bug preexistente)**: guardar un cliente/producto nuevo
  cerraba el modal (`history.go(-1)` asíncrono) y navegaba a la ficha
  (`pushState`) a la vez → el historial quedaba desfasado y "atrás" podía
  salir de la app. Ahora la entrada de historial del modal **pasa a ser** la
  de la ficha (`goClient(id, true)` / `goProduct(id, true)` con `reuseHist`).
- Funciones clave: `productById`, `lowStockProducts`, `inventoryValue`,
  `pendingPurchases`, `applyPurchaseToStock`, `flattenPurchaseItems`,
  `openPurchaseModal/submitPurchase`, `openReceiveModal/submitReceive`,
  `openAdjustModal/submitAdjust`, `renderStock/renderProducto/renderCompras`.

### Etapa C3 de la ampliación (2026-07-11) — Ventas, garantías y productos en trabajos

- **Modelo**: `sales: [{ id, clientId /*obligatorio*/, date, credit,
  items:[{ productId, qty, unitPrice, unitCost /*snapshot al vender*/,
  warrantyMonths }], payments, dueDates }]` y `jobs[].items` con la misma
  forma. El costo se congela al vender (la historia no cambia si después
  cambia el costo del producto).
- **Modal de venta** (`#modal-sale`, botones: "🛒 Vender" en Stock, "Vender
  este producto" en la ficha del producto y "Vender producto del stock" en la
  ficha del cliente): cliente **obligatorio** (por la garantía), filas de
  productos (precio sugerido del catálogo al elegir, editable; garantía en
  meses por item; botón "+ Motor y bomba (ambas)" que agrega los dos),
  contado/crédito (crédito: seña + fecha de cobro), valida stock disponible.
  Al guardar: descuenta stock, congela costo y **abre la ficha del cliente**.
- **Trabajos con productos**: el campo precio pasó a ser **"Mano de obra"**;
  sección "Productos vendidos en este trabajo" (mismas filas); **total del
  trabajo = mano de obra + productos (suma automática)** y se guarda en
  `j.price` (todo el código de saldos/pagos sigue igual). Al editar se
  devuelven los items viejos y se aplican los nuevos; al borrar el trabajo o
  una venta las unidades **vuelven al stock** (borrar un cliente NO devuelve
  stock: se borra historial, lo vendido salió de verdad).
- **Cobros unificados**: `buildAlerts`/`jobsSinFecha` ahora incluyen ventas a
  crédito (etiqueta "Venta: …"); modal de pago y de posponer generalizados
  (`payDebtor(kind,id)`, `openPayKind`, `openPostKind`; el selector del pago
  por cliente mezcla trabajos y ventas). `clientBalances`, `totalPending`,
  `urgentCounts`, el registro mensual, el detalle del mes, la tarjeta del mes
  de Inicio, el estado de cuenta y el recordatorio de WhatsApp incluyen
  ventas.
- **Garantías**: `warrantyInfo(fecha, meses)`; chips 🛡 vigente/vencida en las
  tarjetas de venta y de trabajo; la ficha del producto muestra "Garantías
  vigentes" (cliente + vencimiento) y el historial "Ventas de este producto"
  (directas y dentro de trabajos).
- **Las fichas de cliente NO muestran costos ni ganancia** — solo precios de
  venta. (Cambiado en 2026-12: en **Stock** sí se ven siempre; ver sección 12.)
- `absorbOverlay(modal)`: generalización del fix de historial de C2, aplicado
  también a guardar trabajo nuevo y venta (modal → ficha sin carrera).

### Etapa C4 de la ampliación (2026-07-11) — Estado de resultados

- **`monthlyStats()` ampliado** con, por mes: `compras` (plata que salió por
  mercadería: `paidAmount` en el mes del pago + `totalFinal − paidAmount` en
  el mes de la llegada), `cogs` (costo congelado de lo vendido, por fecha de
  venta/trabajo), `mermas` (valorizadas al costo — las nuevas guardan
  `adjusts[].cost` como snapshot; las viejas usan el costo vigente),
  `salio = gastos + compras`, `caja = cobrado − salio`,
  `bruto = facturado − cogs − mermas`, `neto = bruto − gastos`.
- **Pantalla Registro/Finanzas** con las dos miradas acordadas:
  1. **💰 Caja — plata real** (tarjeta oscura, vista principal): Entró
     (cobrado) − Salió en gastos − Salió en compras = **Flujo neto de caja**.
  2. **📊 Resultado económico**: Ingresos facturados − Costo de productos
     vendidos − Mermas = **Margen bruto (%)** − Gastos = **Resultado neto
     (%)**. La compra de stock NO es gasto (es inventario); el costo entra
     recién al vender.
  3. Tarjetas de estado: **Por cobrar / En stock (al costo) / Pedidos en
     viaje**.
  - Filas mensuales: Facturado · Cobrado · **Salió** · **Caja** (subtotales
    anuales Entró/Salió/Caja).
- **Detalle del mes**: totales de caja + bloque "Resultado económico del
  mes" + panel **"Compras de mercadería"** (pagos de pedidos y flete/aduana
  del mes, con nota de que no son gasto).
- **`fmtGS()`**: formateador con signo — los valores que pueden ser negativos
  (caja, margen, neto) ahora muestran el "−" (antes `dots()` usaba valor
  absoluto y una caja negativa se veía positiva).

### Etapa C5 de la ampliación (2026-07-11) — Integraciones finales

- **Navegación nueva**: barra inferior de 5 pestañas **Inicio · Clientes ·
  Cobros · Stock · Finanzas** (+ FAB central). **Ajustes salió de la barra**:
  se abre con el **engranaje del header móvil** (siempre visible, junto a la
  campanita); en escritorio la sidebar tiene Inicio/Clientes/Cobros/Stock/
  Finanzas/Ajustes. Cada subpantalla resalta su pestaña madre (regmes/gastos/
  personal → Finanzas; producto/compras → Stock). La pantalla `registro` se
  renombró a **"Finanzas"** en títulos y accesos.
- **Versión**: pie de Ajustes → v0.2.0; cache del service worker →
  `jgm-gestor-v4`.
- **Verificación end-to-end final** (Playwright, Poco X7 Pro y Galaxy A25,
  las 7 suites en verde): exportar copia → incluye clients/jobs/expenses/
  staff/products/purchases/sales + fotos → borrar todo → importar restaura
  TODO; un respaldo con el formato viejo (solo clients/jobs/settings) importa
  y se normaliza sin romper; foto de comprobante por el pipeline `exp`.
- Los scripts de verificación de cada etapa (verify-etapa-a…c5.js) simulan
  los dos celulares del dueño, revisan consola limpia y sin desborde
  horizontal, y validan la matemática financiera contra cálculos a mano.

### Etapa D de la ampliación (2026-07-13) — Gráficos en Finanzas

- **Resumen visual arriba de las tablas** en la pantalla Finanzas (`registro`),
  sin datos nuevos: todo se calcula al vuelo con los mismos trabajos, ventas,
  cobros y gastos. Cuatro gráficos, cada uno con "tocar → detalle real":
  1. **Entró vs. Salió** (barras verde/rojo, 6 meses) — de `cashSeries(6)` sobre
     `monthlyStats()` (cobrado y salió). Tocar un mes → `goRegMonth`.
  2. **Crecimiento del negocio** (línea doble, 8 meses) — `growthSeries(8)` sobre
     `monthlyStats()`: dos líneas mes a mes, **Facturación** (azul) y **Ganancia
     neta** (verde = `neto` = facturado − cogs − mermas − gastos, puede ser
     negativa → el eje baja de cero). Etiqueta directa del último mes por línea.
     Tocar un mes → `goRegMonth` (ahí se ve en qué se fue la plata / la pérdida).
  3. **En qué se fue la plata** (torta) — `expenseByCat(ym)` del mes actual por
     categoría. Tocar → `goRegMonth` del mes (panel de gastos).
  4. **Clientes con más deuda** (ranking top 5) — `topDebtors(5)` sobre
     `clientBalances()`, con chip vencido/al-día (peor atraso en días). Tocar →
     `goClient` (ficha real; filas de clientes eliminados no son tocables).
- **Dibujado a mano en SVG** (sin librerías, 100% offline), colores validados
  para daltónicos. Empty states por gráfico si falta el dato correspondiente.
  Funciones en `js/app.js`: `cashSeries`, `growthSeries`, `expenseByCat`,
  `topDebtors`, `barsChartHtml`, `growthChartHtml`, `donutChartHtml`,
  `rankingHtml`, `financeChartsHtml`, `wireFinanceCharts` + helpers `ymAdd`,
  `lastMonths`, `niceMax`, `mesCorto`. CSS: bloque "Gráficos de Finanzas".
- Cache del service worker → `jgm-gestor-v8`.

## 5. Modelo de datos

Clave de `localStorage`: **`jgm_gestor_v1`**. Estructura:

```js
{
  clients: [{
    id, name, phone, address, ci, notes,
    mapsUrl,                 // opcional: link de Google Maps
    maint,                   // opcional: { months, next } — mantenimiento periódico
    photos: [{ id, date }]   // "fotos del lugar"; binarios en IndexedDB
  }],
  jobs: [{
    id, clientId, desc, category, date, price, credit: true|false,
    payments: [{ id, amount, date, note }],
    dueDates: [{ id, date, done }],
    remind: null|number,     // override del aviso global
    photos: [{ id, date }]   // fotos del trabajo; binarios en IndexedDB
  }],
  expenses: [{               // gastos del negocio (Etapa C1)
    id, date, category, subtype,   // subtype solo Viáticos
    amount, note,
    staffId, jobId,          // solo categoría Personal (jobId opcional)
    photos: [{ id, date }]   // foto del comprobante; binarios en IndexedDB
  }],
  staff: [{ id, name, phone, ci, notes }],   // personales (Etapa C1)
  products: [{                               // catálogo para la venta (Etapa C2)
    id, name, category, notes, photos,
    cost,       // costo promedio ponderado vigente (entra con compras)
    price,      // precio de venta sugerido
    stock, minStock,
    adjusts: [{ id, date, qty, reason }]     // mermas / roturas
  }],
  purchases: [{                              // compras / lotes (Etapa C2)
    id, type: 'import'|'local', status: 'paid'|'received',
    paidDate, receivedDate, note,
    paidAmount,   // lo pagado al hacer el pedido (sale de caja)
    totalFinal,   // costo final con flete/aduana (se carga al recibir)
    items: [{ productId, qty, unitBase, unitCost }]  // unitCost = prorrateado
  }],
  sales: [{                                  // ventas de productos (Etapa C3)
    id, clientId,          // SIEMPRE con cliente (por la garantía)
    date, credit,
    items: [{ productId, qty, unitPrice, unitCost /*snapshot*/, warrantyMonths }],
    payments: [{ id, amount, date, note }],  // misma mecánica que trabajos
    dueDates: [{ id, date, done }]
  }],
  // jobs[].items: misma forma que sales[].items (productos vendidos en el
  // trabajo; j.price = mano de obra + productos, suma automática)
  settings: {
    categories: [...], expenseCategories: [...], remindDays, notifEnabled,
    devices: [{ id, name, added }]   // dispositivos autorizados (máx. 4)
  },
  demo: bool
}
```

Fotos (de trabajos y de clientes) en **IndexedDB** `jgm_fotos_v1`, store
`fotos`: clave = id de foto, valor = dataURL JPEG (máx. 1280px, calidad
0.72).

PIN: clave `jgm_lock_v1` en `localStorage` — solo `{ salt, iter, hash }`,
nunca el PIN. Intentos fallidos: `jgm_lock_att_v1` = `{ fails, until }`
(contador persistente del bloqueo escalonado). Fecha del último respaldo:
`jgm_lastBackup`. Id del dispositivo: `jgm_device_id`.

Saldo de un trabajo = `price − Σ payments` (se recalcula siempre, nunca se
guarda un campo "saldo" aparte). `dueDates[].done` se recalcula solo según
si el trabajo está saldado o no.

## 6. Decisiones de diseño importantes (para no repetir discusiones)

- **Sin gastos ni recibos** — explícitamente pospuesto en el diseño
  original. Ver punto 7 (pendiente: Fase 8 de contabilidad).
- **Sin backend, sin servidor** — todo vive en el dispositivo a propósito
  (privacidad + simplicidad + costo cero). Cualquier función nueva debe
  respetar esto.
- **Control de acceso real = el PIN**, no un límite técnico de
  dispositivos. El contador de "4 dispositivos" es informativo/gestionable
  por el dueño, no una barrera criptográfica.
- **Dos tipos de respaldo a propósito**: cifrado (seguro pero sin
  recuperación si se olvida el PIN) vs. copia en la nube sin cifrar
  (recuperable siempre, pero hay que cuidar dónde se guarda el archivo).
  Ambas conviven; no unificar en una sola.
- **Números de WhatsApp**: se cargan como número normal
  (ej. `0975 829 708`); la función `waLink()` arma sola el
  `wa.me/595975829708` quitando el 0 y agregando el 595.

## 7. Pendiente / ideas evaluadas

**2026-07-10:** el dueño aprobó el plan de ampliación completo (ver sección
11). De la lista original: los puntos 1, 2 y 3 (WhatsApp con mensaje,
estado de cuenta, vibración) **ya están implementados** (Etapa A, sección 4);
el punto 4 (mantenimiento periódico) es la **Etapa B** y el punto 5 (Fase 8 —
gastos y contabilidad) creció y se convirtió en la **Etapa C** (stock +
ventas + gastos + estado de resultados). Lo pendiente ahora es lo que falte
de las etapas B y C según la sección 11.

## 8. Cómo instalar (cuando el dueño lo autorice)

1. **Mergear** la rama `claude/jgm-gestor-phase-1-mwyfhk` a `main` (crear un
   PR nuevo — el PR #1 anterior quedó cerrado sin mergear).
2. Activar **GitHub Pages**: Settings → Pages → Source: "Deploy from a
   branch" → Branch `main` / `/ (root)` → Save. Da una URL tipo
   `https://jota-nexvo.github.io/JGM-SERVICIOS-Gestor-/`.
3. En cada celular: abrir esa URL en **Chrome** → crear el PIN → menú ⋮ →
   "Instalar aplicación" / "Agregar a pantalla de inicio".

**Actualizaciones futuras**: se suben cambios a `main` → el celular los baja
solo la próxima vez que abre la app con internet (hay que cerrarla y
reabrirla una vez). Los datos del usuario nunca se tocan con una
actualización — viven aparte, en `localStorage`/IndexedDB del dispositivo.

## 9. Cómo verificar cambios (para quien retome el desarrollo)

No hay tests automatizados con un framework — se usó **Playwright vía
script suelto** en cada tanda de cambios, simulando los dispositivos
objetivo (Poco X7 Pro ≈ 448×997 CSS @2.72x, Galaxy A25 ≈ 412×892 CSS
@2.625x) con:

```bash
python3 -m http.server 8811 --directory /ruta/al/repo
node script_de_verificacion.js   # Playwright: abre, interactúa, screenshots
```

Revisar siempre: sin errores de consola, sin desborde horizontal
(`document.documentElement.scrollWidth > clientWidth`), y capturas de
pantalla para inspección visual.

## 10. Charla de seguridad / dominio / tokens (dudas resueltas del dueño)

Preguntas importantes que hizo el dueño y las respuestas acordadas (para no
volver a discutirlas):

- **"¿Pueden gastarme créditos/tokens si acceden al link?"** → **No.** La app
  es HTML/CSS/JS estático: **no usa ningún token, crédito, IA ni API**. No hay
  nada que gastar. `js/app.js` no hace ningún `fetch`/XHR a internet; el único
  `fetch` está en `sw.js` (cachear la propia app). Los tokens/créditos solo se
  consumen en **el chat de desarrollo con Claude Code** (cuenta de Claude del
  dueño, protegida por su login) — quien abre la app instalada nunca toca ese
  chat. Auditoría hecha: sin claves/tokens/secretos en el código; únicas URLs
  externas = Google Fonts (gratis), `wa.me/` y `google.com/maps` (deep links).
  CSP con `connect-src 'self'`.
- **"¿Se exponen los teléfonos de mis clientes si el repo es público?"** →
  **No.** En GitHub solo está **el programa vacío**. Los datos reales (nombres,
  teléfonos, montos, deudas) **nunca se suben**: viven solo en el `localStorage`
  / IndexedDB del teléfono. Quien abre el link ve la app **vacía**. El riesgo
  real solo existe si alguien tiene **físicamente el teléfono** y además pasa el
  PIN.
- **"¿Puedo restringir el acceso solo a mi dominio?"** → Un sitio estático
  gratis (GitHub Pages) **no** puede filtrar por dominio/IP sin un backend
  pago. **No hace falta**: el **PIN es el candado real**, los datos no están en
  la web, y que alguien abra el link **no cuesta nada** (hosting gratis, cero
  tokens).
- **Repo privado → descartado.** GitHub Pages gratis **solo** sirve repos
  **públicos**; ponerlo privado **rompe la instalación gratis**. Como el código
  no tiene datos ni secretos, dejarlo público no expone nada. **Decisión: el
  repo queda público** para poder instalar. (Alternativa mencionada pero no
  elegida: Netlify/Cloudflare Pages sirven desde repo privado gratis, pero es
  más complejo y no da seguridad extra.)
- **Refuerzos elegidos e implementados:** "A" (bloqueo escalonado persistente)
  y "C" (PIN de 6 dígitos). Ver sección 4. **No** se implementó "B" (borrar
  datos tras N fallos) ni "D" (repo privado).
- **Red de seguridad fuera de la app** (recordarle al dueño): bloqueo de
  pantalla del teléfono, "Encontrar mi dispositivo" de Google (borrado remoto
  si lo roban) y el respaldo cifrado para restaurar en un teléfono nuevo.

> **Regla de oro de seguridad (NO romper):** el PIN lo crea el dueño **en su
> teléfono** y de él solo se guarda un hash. **Nunca** pedirle ni recibir su PIN
> ni ninguna contraseña — compartirlo rompería el modelo de seguridad.

## 11. Plan de ampliación aprobado (2026-07-10) — Etapas A/B/C

**Contexto de negocio:** JGM va a **importar productos de China** para vender
(motobombas sumergibles —el conjunto **motor + bomba**— y componentes como el
relé falta de fase). La app pasa de solo servicios a **servicios + comercio
con stock**. Todas las decisiones de abajo fueron consultadas y respondidas
por el dueño — no re-preguntar.

- **Etapa A — Cobranza más fácil: HECHA** (ver sección 4).
- **Etapa B — Mantenimiento periódico: HECHA** (ver sección 4).
- **Etapa C — Stock, Ventas, Gastos y Finanzas** (pendiente), decisiones:
  - **Motor y bomba = productos separados** en el catálogo (cada uno con
    stock, costo y precio). Al vender se elige **motor / bomba / ambas**
    ("ambas" sugiere la suma; precio del catálogo es sugerido, se puede
    escribir el precio real de esa venta).
  - **Ventas SIEMPRE con cliente** (por las garantías; sin venta anónima).
    Venta a crédito = igual que trabajo a crédito (seña, fechas, en Cobros).
  - **Garantía por venta**: plazo elegible (6m/1año/sin); vigente/vencida
    visible en ficha de cliente y de producto. También aplica a productos
    instalados dentro de un trabajo.
  - **Trabajo con venta incluida**: en el modal de trabajo se agregan
    productos vendidos; **total = mano de obra + productos (suma automática
    y detallada)**; descuenta stock y congela costo (snapshot).
  - **Las fichas del día a día NO muestran costos ni ganancia** — solo
    precios de venta y pagos. La ganancia real vive SOLO en el Estado de
    resultados.
  - **Compras de importación en DOS pasos**: "Pagué el pedido" (sale de
    caja, pedido en viaje) → "Llegó" (costo total final con flete/aduana →
    **prorrateo proporcional al valor** → costo real por unidad; re-compra =
    **promedio ponderado**). Soporta **precio de conjunto** (motobomba
    completa) que se divide entre motor y bomba con montos editables.
    También **compra local** en un paso (costo directo). La fila de conjunto
    tiene además el botón **"÷ Dividir según mis precios de venta"** (2026-07-11):
    reparte el precio del conjunto entre motor y bomba proporcionalmente a sus
    precios de venta del catálogo, editable después.
  - **Contabilidad de inventario**: comprar stock NO es gasto del mes (es
    activo); el costo entra al resultado al vender (COGS). **Mermas** con
    botón "ajustar stock" + motivo, visibles en el estado de resultados.
  - **Personal**: ficha nombre/teléfono/CI/notas; pagos al personal como
    gasto categoría Personal con **vínculo opcional a un trabajo** (son
    por trabajo, no fijos).
  - **Gastos**: categorías Movilidad, Combustible, Viáticos (con subtipo
    opcional desayuno/almuerzo/cena/hospedaje), Personal,
    Productos/Materiales, Otro; nota y foto de comprobante opcionales.
  - **Finanzas**: vista principal = **caja real** (entró − salió); vista
    secundaria = resultado económico (Ingresos − COGS − Mermas = Margen
    bruto; − Gastos = Resultado neto, con %). Tarjetas: inventario
    valorizado, pedidos en viaje, desglose de gastos por categoría.
  - **Navegación**: barra inferior Inicio · Clientes · Cobros · **Stock** ·
    **Finanzas**; Ajustes accesible desde Inicio.
  - **Solo guaraníes.** Los precios reales de China los va a cargar el
    dueño solo cuando los tenga (la app queda lista; nada pre-cargado).
  - Sub-fases de construcción: **C1 Gastos+Personal: HECHA** (ver sección 4) →
    **C2 Stock+Compras: HECHA** → **C3 Ventas+Garantías+Trabajos: HECHA** →
    **C4 Finanzas: HECHA** → **C5 integraciones: HECHA**.
    **LA AMPLIACIÓN COMPLETA (A+B+C) ESTÁ TERMINADA Y VERIFICADA** — falta
    solo que el dueño la pruebe y se mergee a main para publicarla.

## 12. Ficha de producto y control de salidas (2026-12, v0.3.0)

**Pedido del dueño:** entrar a un producto (ej. un motor) y ver cuánto entró,
cuánto salió, cuánto queda, a qué cliente se vendió, cuándo, a qué precio, con
qué costo y qué ganancia dejó.

**Se trabaja etapa por etapa: mostrar cada una con capturas y esperar su
aprobación antes de seguir.**

- [x] **1. Corrección de errores** (v0.2.1)
- [x] **2. Ficha del producto** (v0.2.2): pestañas Resumen / Salidas / Movimientos
      (kardex con saldo) y ficha técnica. `productMovements(id)` es la única
      fuente. Lo que no cuadre se muestra como «Diferencia sin registro».
- [x] **3. Ventas y precios** (v0.2.3): precio revendedor, «con instalación», editar
      venta, descuento sobre lista (`listPrice`), serie opcional, garantía por
      producto.
- [x] **4. Stock y compras** (v0.2.4): buscador y filtros, stock inicial, conteo físico,
      detalle y edición de compra.
- [x] **5. Garantías y devoluciones** (v0.2.5): cambio, devolución, Fallados, «Productos
      comprados» en la ficha del cliente.
- [x] **6. Informe de salidas** (v0.2.6) y comprobante de venta en PDF.
- [x] **7. Ayudante** (v0.3.0): copia en su celular y unión por archivo.

### Decisiones del dueño (no volver a preguntar)

- **Costos y ganancia siempre visibles en Stock**; en las fichas de cliente
  siguen sin mostrarse.
- «Dónde se vendió» = a qué cliente y si se instaló. La ubicación vive en la
  ficha del cliente.
- Un producto por modelo y marca. Datos técnicos: marca, modelo, potencia,
  voltaje, medidas y rendimiento. Nada más.
- Control por cantidad siempre; número de serie opcional.
- Dos precios (público y revendedor), se elige en cada venta. Un solo mínimo:
  avisa y marca, no bloquea.
- Aviso solo por stock mínimo.
- Motores previos: stock inicial con costo real o estimado; con estimado, la
  ganancia lleva la marca «estimada».
- Garantía: meses fijos por producto. Hay cambio por garantía y devolución; el
  fallado va a «Fallados».
- Clientes y productos con historial se **archivan**, no se borran.
- Informe en PDF y texto por WhatsApp. Comprobante en PDF con logo, teléfono,
  RUC y razón social, condiciones de garantía, saldo y vencimiento, y la leyenda
  «No es factura».
- El ayudante usa su propio celular: ve y carga todo, no borra, corrige solo lo
  suyo que no envió. Se une por archivo, sin servidor y con deshacer. No se
  registra quién cargó. El celular del dueño es el principal.

### Etapa 1 — qué cambió en `js/app.js`

- `persist()` devuelve si pudo guardar. `mutate()` avisa y lanza
  `StorageFullError` con la memoria llena: el formulario queda abierto y no
  aparece un «guardado» falso. `applyImport()` guarda antes de tocar las fotos.
- Cambiar el producto de una fila al editar un trabajo descarta el costo
  congelado del anterior (`it.orig` lo conserva si se vuelve al original).
- `applySoldItems()` mueve unidades a su costo congelado, con promedio ponderado.
  `replaceSoldItems()` aplica solo la diferencia al editar.
- Campo opcional `archived: true` en `clients[]` y `products[]`. Un producto se
  archiva solo con stock 0 y sin pedido en viaje, y vuelve solo a la lista si
  recupera unidades. La deuda de un cliente archivado sigue en Cobros.
- Las mermas de la ficha usan `adjusts[].cost`, igual que Finanzas.
- El `toast` queda por encima de los modales (antes los tapaba).
- Cache del service worker → `jgm-gestor-v9`.

### Etapa 2 — ficha del producto

- `productMovements(id)`: única fuente de entradas y salidas (compras recibidas,
  ventas, productos en trabajos y mermas). Devuelve los movimientos con saldo y
  los totales. El saldo va desde el stock actual hacia atrás; `diff` es lo que no
  tiene registro. **Las etapas siguientes tienen que sumar ahí sus movimientos.**
- `renderProducto()` arma la cabecera y las pestañas (`state.prodTab`):
  `prodResumenHtml`, `prodSalidasHtml` y `prodMovsHtml`.
- La ganancia es de lo vendido, sin mano de obra, gastos ni mermas. Las unidades
  con costo 0 se avisan. Un producto dentro de un trabajo cuenta como instalado,
  y la deuda que se muestra es la del trabajo (o la venta) entero.
- Ficha técnica opcional en `products[].spec`: `brand, model, hp, volt, phase,
  diam, flow, head` (texto; la unidad se agrega sola si es un número).
- `goClient(id, { productId })` recuerda de qué producto se vino
  (`state.clientFrom`): «Volver» y «atrás» regresan a la misma pestaña.
- Corregido en `histConsume()`: `go(-n)` dispara un solo `popstate`. Antes, tras
  saltar dos pantallas, el siguiente «atrás» no hacía nada.
- Cache del service worker → `jgm-gestor-v10`.

### Etapa 3 — ventas y precios

- `products[]`: `resale` (precio revendedor) y `warranty` (meses). Se valida
  mínimo ≤ revendedor ≤ público.
- `sales[]` y `jobs[]`: `priceType: 'resale'` (sin el campo = público).
  `sales[].installed: true` = venta con instalación.
- `items[]` suma campos opcionales congelados al vender: `listPrice`,
  `minPrice` y `serials: []`. Las ventas anteriores no los tienen: en la ficha
  se ve «—» y no se marcan.
- `renderSoldItemRows(boxId, form, onChange)` recibe el formulario entero (venta
  o trabajo). Cambiar Público/Revendedor no pisa un precio escrito a mano.
  Mínimo y serie repetida avisan sin bloquear; más series que unidades sí bloquea.
- **Editar venta**: `openSaleModal({ sale })`. Conserva pagos, costo y precios
  congelados, mueve solo la diferencia de stock y permite cambiar el cliente. Si
  el total queda por debajo de lo pagado, hay que tocar Guardar dos veces.
- Cache del service worker → `jgm-gestor-v11`.

### Etapa 4 — stock y compras

- `moveStock(p, delta, costo, estimado)` es el único lugar que mueve unidades con
  promedio ponderado. **El stock puede quedar negativo** («falta N», en rojo): ya
  no se recorta a 0, así los movimientos siempre cuadran.
- `products[].adjusts[]` suma `type`: sin tipo = rotura o pérdida; `'initial'` =
  stock inicial (`est: true` si el costo es estimado; no toca caja ni resultado);
  `'count'` = conteo (`up: true` si sobraba, y ahí compensa la merma). Usar
  siempre `adjustDelta(a)`. Un ajuste se puede borrar desde Movimientos.
- `products[].costEst` = el costo promedio incluye uno estimado. Se congela en
  `items[].costEst` al vender y se limpia cuando entra mercadería con stock 0.
- **Editar o borrar una compra recibida**: `replacePurchase()` corrige el stock
  por la diferencia y `recalcCost()` rehace el promedio desde el historial. Lo
  vendido conserva su costo. Si faltarían unidades, avisa.
- Lista de Stock: `state.stockQ` (también busca por número de serie) y
  `state.stockFilter`.
- Cache del service worker → `jgm-gestor-v12`.

### Etapa 5 — cambios, devoluciones y fallados

- Todo vive dentro de la venta o el trabajo, en `returns[]` (una unidad por
  registro): `{ id, type: 'exchange'|'return', date, item, productId, reason,
  serial, serialNew, cost, est }` y, en devoluciones, `amount, credit, refund,
  unitCost, to: 'stock'|'failed'`. `fix: { status: 'repaired'|'discarded', date }`
  cuando se resuelve el fallado.
- **Cambio**: sale otra unidad; su costo es «Pérdida por garantía»; la garantía no
  se renueva. **Devolución**: `credit` baja la deuda y `refund` sale de caja; en
  Finanzas resta de lo facturado y del costo **en la fecha de la devolución**.
- **Fallados** (`fallados`, desde Stock): Reparado vuelve al stock y revierte la
  pérdida; Descartar lo cierra; los dos se pueden deshacer.
- Los saldos restan `docCredits(x)`. `monthlyStats()` suma `fallas` y `devol`
  (`salio` incluye `devol`).
- Con devoluciones cargadas no se pueden cambiar productos, precios ni forma de
  pago (`itemsLocked`); primero se borra el registro. Borrar la venta deshace todo
  (`undoDocStock`).
- «Productos comprados» en la ficha del cliente (`boughtHtml`), sin costos.
- Navegación: `state.clientFrom` y `state.prodFrom` = `{ view }` de donde se vino.
- Cache del service worker → `jgm-gestor-v13`.

### Etapa 6 — informe de salidas y PDF

- Pantalla `salidas` (desde Stock). `salesReport(período, categoría)` junta
  `productMovements()` de todos los productos; las devoluciones cuentan en su
  fecha, así el costo coincide con Finanzas y con las fichas.
- **PDF con generador propio** (`newPdf`, `pdfTable`, `pdfHead`): A4, Helvetica
  estándar. Esas fuentes no traen «₲»: `pdfClean()` lo cambia por «Gs.».
- **Comprobante de venta** (`receiptPdf`) desde cada venta, y desde cada trabajo
  con productos. Nunca muestra costos ni ganancia y dice «No es factura». Los
  datos del negocio se cargan en Ajustes (`settings.business`: `phone, owner, ruc,
  terms`).
- `shareFile()` y `shareText()` son las únicas funciones para compartir.
- Cache del service worker → `jgm-gestor-v14`.

### Etapa 7 — celular del ayudante y unión por archivo

- **Principal**: `data.sync = { id, seen: [] }`. `seen` guarda los ids ya unidos:
  repetir un archivo no duplica y lo borrado no reaparece.
- **Ayudante**: marca `jgm_helper` en `localStorage` y, en IndexedDB, `__helper` =
  `{ mainId, copyAt, base, lock, sentAt }`. `base` = la última copia recibida
  (contra eso se calcula lo pendiente); `lock` = lo recibido o ya enviado, que no se
  puede cambiar. El control está en `mutate()` → `helperAllows()`: solo se agrega,
  se corrige lo propio sin enviar y no se borra nada.
- `syncDiff(base, actual)` saca lo nuevo y `syncApply(datos, cambios, seen)` lo
  aplica. La misma función sirve para unir en el principal y para rearmar lo
  pendiente del ayudante sobre una copia nueva. **Un campo o lista nueva que el
  ayudante pueda cargar hay que sumarla en `SYNC_COLS` y en estas tres funciones.**
- Si los dos tocaron lo mismo vale lo del principal. Si se vendió la misma última
  unidad, el stock queda negativo («falta 1»). Avisa posibles pagos repetidos y
  clientes con el mismo nombre.
- **Deshacer**: `__undo` en IndexedDB guarda los datos anteriores. Avisa si después
  se cargó algo que también se perdería.
- Archivos cifrados (AES-GCM) con la clave compartida, guardada solo en cada
  celular (`jgm_share_key`); nunca viaja en respaldos.
- Riesgo aceptado: el celular del ayudante tiene todos los datos y no se puede
  borrar a distancia. El modo ayudante evita errores, no es seguridad.
- Cache del service worker → `jgm-gestor-v15`.

## 13. Ideas a futuro (sin decidir)

En `IDEAS-A-FUTURO.md` hay 28 ideas tomadas de otras aplicaciones de cualquier
rubro, con esfuerzo y fuentes. **El dueño todavía no las revisó: no construir
ninguna sin su aprobación.** Primero está probando la v0.3.0.
