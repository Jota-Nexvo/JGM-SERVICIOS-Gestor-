# Ideas a futuro — tomadas de otras aplicaciones

> **Estado: guardadas, sin decidir.** El dueño todavía no las revisó. No construir
> ninguna sin su aprobación. Investigado el 2026-12-22.
>
> **Pedido del dueño:** mirar aplicaciones **de cualquier rubro**, no solo de pozos.
>
> **Alcance:** sale de resultados de búsqueda, casi todos de los propios vendedores.
> No se abrieron las páginas completas ni se probaron los sistemas.

Esfuerzo: **Chico** (un cambio puntual), **Medio** (una etapa como las de la v0.3.0),
**Grande** (varias etapas).

## Vender

| # | Idea | De dónde sale | Esfuerzo |
|---|---|---|---|
| 1 | **Presupuestos**: PDF con vencimiento y estado (enviado, aprobado, rechazado). Al aprobarse pasa a venta o trabajo sin volver a cargar | Jobber, Alegra | Medio |
| 2 | **Seguimiento de presupuestos** sin respuesta, con mensaje de WhatsApp listo | Jobber | Chico, después del 1 |
| 3 | **Trabajos recomendados**: lo que el cliente dejó para después, con recordatorio | Propia, a partir de 1 y 2 | Chico |
| 4 | **Conjuntos** con precio propio (motor + bomba + tablero) que descuentan cada pieza | Zoho Inventory | Medio |
| 5 | **Catálogo para compartir** con foto y precio público, en PDF | Treinta | Chico |
| 6 | **Precio por cliente**: recordar si compra como público o revendedor | Sistemas de ferretería | Chico |
| 7 | **Motivo del descuento** cuando se baja del mínimo | Propia; Shopify pide aprobación | Chico |

## Cobrar

| # | Idea | De dónde sale | Esfuerzo |
|---|---|---|---|
| 8 | **Recibo de cada pago** en PDF, numerado | Propia | Chico |
| 9 | **Deuda por antigüedad**: al día, 1–30, 31–60, 61–90 y más de 90 días | Sistemas contables y de ferretería | Chico |
| 10 | **Límite de crédito por cliente**: avisa, no bloquea | Vyapar, YoFacturo | Chico |
| 11 | **Plan de cuotas**: cantidad y monto, con las fechas armadas solas | Odoo, 2+A | Medio |
| 12 | **Estado de cuenta en PDF** con todos los movimientos | Khatabook, Siigo | Chico |

## Stock y compras

| # | Idea | De dónde sale | Esfuerzo |
|---|---|---|---|
| 13 | **Qué conviene pedir**: según lo que se vende por mes y lo que tarda en llegar | Cin7 | Medio |
| 14 | **Productos parados**: cuánta plata hay en lo que no se vende hace 30, 60 o 90 días | Cin7 | Chico |
| 15 | **Productos que sostienen el negocio** (análisis ABC) | Shopify, Cin7 | Chico |
| 16 | **Proveedores**: contacto, historial y último costo | Loyverse, Square | Medio |
| 17 | **Llegada parcial** de un pedido | Zoho Inventory, Square | Medio |
| 18 | **Reparto del flete** por peso o cantidad, además de por valor | Odoo | Medio |
| 19 | **Código de barras o QR** con la cámara y etiquetas para imprimir | Loyverse, Square, Sortly | Medio; depende del celular |
| 20 | **Unidades distintas**: comprar por rollo y vender por metro | Sistemas de ferretería | Grande |
| 21 | **Varios depósitos** (local, camioneta) con traslados | Shopify, Alegra | Grande |

## Trabajos y servicio

| # | Idea | De dónde sale | Esfuerzo |
|---|---|---|---|
| 22 | **Ganancia por trabajo**: cobrado menos productos, personal y gastos | Jobber | Medio |
| 23 | **Ficha del equipo instalado**: serie, garantía y todo lo que se le hizo | Talleres de autos | Medio |
| 24 | **Ficha del pozo**: profundidad, encamisado, nivel, caudal y bomba | DrillerDB, RaftLabs | Medio |
| 25 | **Órdenes de reparación** con estados (recibido, en revisión, listo, entregado) | RepairDesk, RepairShopr, Odoo | Medio |
| 26 | **Lista de control** por tipo de trabajo | Jobber | Medio |
| 27 | **Firma del cliente** en la pantalla al entregar | Jobber, RepairDesk | Chico |
| 28 | **Agenda** de trabajos por día | Jobber | Medio |

Dato para la 22: hoy un gasto se vincula a un trabajo **solo si es de categoría
Personal**. Habría que habilitarlo para todos.

## Lo que no conviene copiar

Portal para clientes, pago en línea y GPS en vivo: necesitan servidor y cuota
mensual, y la app funciona sin internet y sin servidor a propósito.

## Aviso: factura electrónica (Paraguay)

La DNIT suma contribuyentes por grupos, con fechas hasta septiembre de 2027, según
guías privadas; falta confirmarlo con la DNIT. Hay una opción web gratuita,
e-Kuatia'i. El comprobante de la app **no reemplaza la factura**. El dueño tiene que
preguntarle a su contador si su RUC está obligado.

## Primera recomendación (sin aprobar)

1. Presupuestos (1 y 2)
2. Ganancia por trabajo (22)
3. Recibo de pago y deuda por antigüedad (8 y 9)
4. Productos parados y qué conviene pedir (14 y 13)
5. Ficha del equipo instalado (23); la del pozo (24) sería un caso particular

## Fuentes

- [Jobber: funciones](https://getjobber.com/features/) y [ganancia por trabajo](https://www.getjobber.com/features/job-costing/)
- [DrillerDB](https://slashdot.org/software/p/DrillerDB/) · [RaftLabs](https://www.raftlabs.com/services/water-well-drilling-management)
- [Treinta](https://apps.apple.com/uy/app/treinta/id1644703591) · [Loyverse](https://help.loyverse.com/help/advanced-inventory) · [Sortly y Loyverse](https://toolradar.com/compare/sortly-vs-loyverse)
- [Zoho Inventory](https://www.zoho.com/inventory/kb/general-overview/zom-feature-list.html)
- [Odoo: costos de importación](https://www.odoo.com/documentation/18.0/applications/inventory_and_mrp/inventory/product_management/inventory_valuation/landed_costs.html), [reparaciones](https://odoo.com/documentation/18.0/applications/inventory_and_mrp/repairs/repair_orders.html) y [cuotas](https://www.odoo.com/documentation/saas-18.1/es/applications/finance/accounting/customer_invoices/payment_terms.html)
- [Alegra: cotizaciones](https://siemprealdia.co/costa-rica/contabilidad/control-de-cotizaciones-y-remisiones/) · [Alegra: depósitos](https://apps.apple.com/pa/app/alegra-factura-y-contabilidad/id1084859936)
- [Shopify](https://www.shopify.com/ae/pos/features) y [análisis ABC](https://help.shopify.com/en/manual/products/inventory/abc-analysis)
- [Square: pedidos a proveedores](https://squareup.com/au/en/point-of-sale/retail/features/purchase-orders)
- [Talleres: Tekmetric y Shopmonkey](https://www.capterra.com/resources/tekmetric-vs-shopmonkey/)
- [RepairDesk](https://www.capterra.com/p/146659/RepairDesk/) · [RepairShopr](https://www.repairshopr.com/features)
- [Ferreterías (SPOM)](https://app.spomsolutions.com/blog/sistema-para-ferreterias) y [unidades y listas (Alegra)](https://blog.alegra.com/republica-dominicana/sistema-para-ferreteria/)
- [Vyapar](https://vyaparapp.in/blog/vyapar-app-features/) · [Khatabook](https://www.g2.com/products/khatabook/reviews) · [Siigo cobranza](https://www.siigo.com/gestion-de-cobranza) · [2+A](https://www.g2.com/es/sellers/two-plus-a)
- [Cin7: velocidad de venta](https://help.core.cin7.com/hc/en-us/articles/9034486934031-Inventory-Velocity-Report) y [stock parado](https://www.cin7.com/blog/inventory-reporting-software/)
- [YoFacturo](https://yo-facturo.com/blog/agroveterinaria-gestion-paraguay/) · [Factura electrónica: calendario](https://www.avanzialegal.com/blog/factura-electronica-sifen-2026-nuevos-obligados-calendario-dnit) y [e-Kuatia'i](https://factupro.com.py/guias/factura-electronica-obligatoria-2026-paraguay)
