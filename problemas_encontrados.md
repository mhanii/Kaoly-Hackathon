Versión en español de bottlenecks_found.md (v4)

# Cuellos de botella encontrados en Brévane

**Versión 4, 19 dic 2026, 11:00.** Contrastada con cuatro análisis independientes: dinero, clientes, operaciones y causa raíz.
Ideas de qué construir: [`ideas_de_solucion.md`](ideas_de_solucion.md).

Fuente: el data room de Brévane, del 1 dic 2024 al 30 nov 2026. «El último año» significa de diciembre de 2025 a noviembre de 2026.
El objetivo fijado para el plan de recuperación es **cerca de 1 M€ al año de mejora del resultado neto**: sin contratar, sin despidos, nada por encima de 10 k€ sin aprobación.

## Panorama general

Cada departamento cree que su propio paso funciona. Las pérdidas están **entre** los pasos, en tres lugares.

### A. El trabajo se pierde entre personas
Ninguna herramienta sigue una avería desde la primera llamada hasta el cobro. Lo que se registra como un campo vinculado se hace. Lo que queda en una nota de texto no se hace.

- Cuando un técnico marca «presupuesto necesario», sigue un presupuesto vinculado **484 veces de 484**. Cuando solo escribe «armario antiguo, prever sustitución (¿presupuesto?)» en un informe de mantenimiento, sigue un presupuesto vinculado **0 veces de 340**.
- **48 de las 95 visitas de repetición previstas del 1 al 5 de diciembre parecen ya hechas**: se montó la misma pieza y se cerró la avería a finales de noviembre. El informe del técnico lo sabe; la planificación no.
- Esa misma planificación pone a un técnico en dos o tres sitios a la vez **20 veces**, de modo que 22 trabajos no pueden hacerse tal como están escritos.
- Una pieza que ya está en el almacén tarda lo mismo que una pedida a un proveedor: unos 5,3 días hasta la visita de repetición. Ningún mensaje registra que una pieza haya llegado.

### B. El calendario está al revés
La demanda alcanza su máximo en verano. La presencia del personal y el trabajo planificado hacen lo contrario.

| París | Invierno (dic-feb) | Agosto |
|---|---|---|
| Técnicos trabajando | 81-96 % | **57 %** |
| Horas de campo registradas por técnico y día | 3,5 a 4,0 | **8,6** |
| Espera típica en una avería urgente (P1) | 5 a 17 horas | **7 a 9 días** |
| Visitas preventivas | **ninguna** | unas 120 al mes |

En el invierno 2025-26 hubo aproximadamente 5.000 horas de campo libres en París, contando una jornada de campo de 6 horas. Las horas registradas excluyen el tiempo administrativo y de almacén, así que conviene comprobarlo con el director de operaciones.

### C. Las promesas no están conectadas con el trabajo
- Los clientes premium pagan por una respuesta en 4 horas a las averías urgentes. **La obtiene el 36 %. Los clientes sin contrato la obtienen en un 34 %.** El nivel de contrato no tiene ningún efecto visible sobre a quién se atiende primero.
- Lyon no ve los contratos que se gestionan en París, así que cobra por error a clientes con contrato.
- Los contratos firmados desde 2023 terminan si el cliente no vuelve a firmar, y a menudo nadie les escribe.

```mermaid
flowchart TD
  ROOT["Sin vista compartida en vivo de trabajos, contratos y capacidad"]
  ROOT --> A["A. Trabajo perdido entre personas"]
  ROOT --> B["B. Calendario al revés"]
  ROOT --> C["C. Promesas no conectadas con el trabajo"]
  A --> A1["Se llega sin la pieza:<br/>31 % no se arregla a la primera"]
  A1 --> A2["3 a 4 veces más llamadas<br/>tras una visita sin resolver"]
  A2 --> A3["32 % de llamadas perdidas<br/>lunes 8-10 h"]
  A3 -->|"67 % vuelve a llamar en 2 h"| A2
  A --> A4["Notas de sustitución<br/>nunca presupuestadas"]
  B --> B1["Agosto: los trabajos urgentes<br/>esperan de 7 a 9 días"]
  B --> B2["Invierno: horas ociosas,<br/>sin visitas preventivas"]
  C --> C1["Premium atendido<br/>como cualquier otro"]
  C --> C2["Contratos que caducan<br/>sin avisar"]
  C --> C3["Lyon factura<br/>a clientes con contrato"]
```

## Cada cuello de botella, con su coste

**No los sumes.** Mezclan facturación, margen, tesorería y tiempo, y algunos se solapan.

| # | Cuello de botella | Coste | Tipo | Confianza |
|---|---|---|---|---|
| 1 | Facturas tardías y sin recordatorios | **1,9 M€ vencidos** IVA incluido; 668 k€ sin ningún recordatorio | Tesorería, puntual | Alta |
| 2 | Presupuestos enviados tarde | techo de unos 2 M€ al año en presupuestos; de 0,4 M€ a 0,6 M€ de margen al 20-30 % | Potencial | Media |
| 3 | Colapso de las reparaciones urgentes en agosto | 679 trabajos urgentes en dos agostos; euros desconocidos | Servicio, riesgo de baja de clientes | Alta en la espera |
| 4 | Visitas repetidas | unas 7.300 horas al año en París, más Lyon | Tiempo | Alta |
| 5 | Contratos que caducan en silencio | unos 150 k€ de cuotas anuales perdidos cada año; 306 k€ perdidos hasta ahora | Ingresos | Alta |
| 6 | Notas de sustitución nunca presupuestadas | 173 el último año, hasta 190 k€ de margen (35 % supuesto) | Potencial | Media, extremo alto |
| 7 | Controles legales de fugas nunca ofrecidos | hasta 528 k€ al año a precio de tarifa | Potencial | Media, extremo alto |
| 8 | Trabajo nunca facturado | **69 k€ el último año**, sobre todo Lyon | Resultado | Media, prudente |
| 9 | Clientes que llaman para pedir noticias | 11.600 llamadas el último año | Tiempo | Alta |
| 10 | Lyon cobra a clientes con contrato | unos 25 k€ al año por reembolsar; 421 disputas en dos años | Resultado, confianza | Alta |
| 11 | Garantías de fabricante perdidas | unos 16 k€ al año | Resultado | Media |
| 12 | Iniciales de técnicos compartidas en Lyon | desconocido | Calidad de datos | Alta |
| 13 | Las instalaciones empiezan antes de pagar la entrada | **223 k€** de entradas y saldos aún abiertos (ya contados en el n.º 1) | Tesorería, ya incluido en el n.º 1 | Media, un solo análisis |

### 1. Facturas tardías y sin recordatorios
**Cómo:** los clientes deben 1,9 M€ pasada la fecha de vencimiento. Medido sobre los libros, el cobro tarda unos 68 días de ventas, no los 50 que cita el director financiero. Colegios, hospitales y comedores de empresa pagan al cabo de unos 74 días.
**Por qué:** una persona reclama dos sedes, factura a factura, empezando por la mayor.

### 2. Presupuestos enviados tarde
**Cómo:** se aceptan el 42 % de los enviados en menos de 2 días y el 28 % pasadas dos semanas. Esto vale para presupuestos pequeños y grandes. Solo el 17 % sale en menos de 2 días. 34 presupuestos recientes (528 k€) no se han enviado en absoluto.
**Por qué:** tres asistentes redactan cada presupuesto a mano; los retrasos suben a 11 días en julio y agosto. Puede que la rapidez no sea la única causa, por eso esto es un techo.

### 3. Colapso de las reparaciones urgentes en agosto
**Cómo:** véase la tabla B. El cuatro por ciento o menos de los trabajos urgentes de agosto se atendió en 24 horas, frente a cerca del 80 % en un mes normal.
**Por qué:** la ausencia de técnicos alcanza su máximo en el mismo mes que las averías.

### 4. Visitas repetidas
**Cómo:** el 69 % de las averías se arregla a la primera en París, el 68 % en Lyon. Solo el 6 % de las piezas que faltan citadas en los informes pertenece al kit estándar de la furgoneta.
**Por qué:** el kit data de 2019; las piezas que faltan hoy son placas de control, válvulas, bombas y compresores. En el 98 % de los casos vuelve un técnico distinto.
**El stock también está vacío:** el 76 % de las referencias de piezas está a cero en el almacén de París y el 97 % en Lyon.
**Ganancia rápida:** unos 9 k€ de piezas bien elegidas, sobre todo válvulas de agua, podrían evitar hasta 450 visitas de repetición al año, cerca del 11 % de las causadas por una pieza que falta. Cabe dentro del límite de 10 k€.
**Competencias:** los técnicos júnior dejan sin resolver el 9,6 % de las averías, frente al 2,3 % de los sénior.

### 5. Contratos que caducan en silencio
**Cómo:** el 44 % de los contratos que necesitaban firma no se renovó. El 61 % de los que caducaron no tiene correo de renovación. Muchos de estos clientes siguen llamándonos y ahora pagan por visita, lo que compensa parte de la pérdida.
**Por qué:** una persona tiene que acordarse de cada fecha.

### 6. Notas de sustitución nunca presupuestadas
**Cómo y por qué:** véase A. La nota está en texto libre que nadie tiene asignado leer.

### 7. Controles legales de fugas nunca ofrecidos
**Cómo:** unas 3.300 máquinas de clientes activos sin contrato deben pasar un control por ley, y ninguna lo tiene en vigor. En Lyon, el 37 % de las máquinas afectadas no tiene cantidad de gas registrada.
**Por qué:** nadie es responsable de la lista. Las ventas reales serían una fracción del techo. En invierno hay horas para hacerlos.

### 8. Trabajo nunca facturado
**Cómo:** París 22 k€ y Lyon 47 k€ el último año. Es la historia que todos cuentan, incluido el CEO, y **no es el problema principal**.
**Por qué:** Lyon trabaja en papel. En París, la aplicación de junio de 2025 redujo el plazo de facturación de 17 días a 2, y la pérdida bajó con él.
**Trampas:** 326 visitas de París están duplicadas y a 1.721 facturas de Lyon les falta el número de trabajo. Ignorar cualquiera de las dos infla esta cifra varias veces.

### 9. Clientes que llaman para pedir noticias
**Cómo:** una cuarta parte de las llamadas pregunta por una visita en curso. El 15 % de todas las llamadas se pierde.
**Por qué:** el agente no tiene la hora de llegada, y el despachador tampoco.

### 10 y 11. Cobros erróneos y garantías perdidas
**Cómo:** 328 de las 612 facturas de Lyon revisadas sobre máquinas con contrato cobran más de lo que permite el contrato. 142 reclamaciones de garantía no se presentaron a tiempo.
**Por qué:** el contrato y la fecha de instalación no están delante de quien los necesita.

### 12. Dos parejas de técnicos de Lyon comparten las mismas iniciales
**Cómo:** el 22 % de las visitas de Lyon está firmado como DDE o LMA, y cada código cubre a dos personas. Un LMA repara refrigeración, el otro cocinas.
**Por qué importa:** nadie puede decir quién hizo el trabajo, de qué furgoneta salió la pieza ni a quién volver a enviar. Coste desconocido; usar el número de empleado no cuesta nada.

### 13. Las instalaciones empiezan antes de pagar la entrada
**Cómo:** de 87 instalaciones terminadas en las que la entrada ya estaba vencida pero sin pagar el día de la visita, en 81 el saldo final se pagó tarde o sigue vencido. Cuando la entrada se había pagado, fueron 39 de 122. 223 k€ (222.708 € IVA incluido) de esas entradas y saldos seguían abiertos el 30 de noviembre.
**Por qué:** nuestra inferencia, no demostrada, es que nadie muestra al equipo de instalación el estado del pago.
**Salvedades:** este dinero ya está contado dentro del cuello de botella 1. Un solo análisis, no contrastado por un segundo. No hay pruebas de que pagar primero fuera una norma, y el ahorro de una alerta es desconocido.

## Lo que dice la gente y lo que muestran los datos

| Afirmación | Datos |
|---|---|
| «80 %» o «9 de cada 10» arreglados a la primera | 69 % |
| Lyon tiene «la mitad de visitas de repetición» | Igual: 34 por cada 100 averías en ambas |
| «Nuestros presupuestos salen en 48 horas» | Solo el 17 % |
| «Facturamos todo» | Casi cierto en París, no en Lyon |
| Lyon es «más rentable que París» | No respaldado (véase abajo) |
| «La mitad de las llamadas preguntan cuándo viene el técnico» | Alrededor de una cuarta parte, o un tercio de las llamadas con motivo |
| «Los lunes perdemos una llamada de cada tres» | Cierto: 32 % |

## Probado y no respaldado: no lo presentes

- Saltarse visitas preventivas provoca más averías.
- Las facturas tardías hacen que los clientes paguen más tarde.
- Las visitas de repetición hacen que los clientes se den de baja del contrato.
- Se abandonan trabajos. Casi todos se terminan; el desperdicio está en las reclamaciones.
- Se quedan instalaciones o ventas de equipos sin facturar. Los 906 proyectos aceptados hasta el 26 de septiembre de 2026 se facturaron.
- Un plan de contrato o una cadena de restaurantes pierde dinero en conjunto.

## Aún por saber

- El beneficio real por sede sigue sin conocerse, pero las pruebas disponibles no respaldan que Lyon sea más rentable. En reparaciones y contratos, tras salarios de técnicos y piezas, París se queda con cerca del 52 % y Lyon con cerca del 34 % (último año; excluye costes generales y servicios compartidos).
- Si las 48 visitas previstas son duplicados reales o un artefacto de la exportación. En la práctica: confirmar con el cliente antes de cancelar.
- Se desconoce el número de clientes perdidos por la espera de agosto.

## Corregido desde la versión 1

- El trabajo sin facturar de París estaba sobreestimado (92 k€ al año); ahora se han eliminado los duplicados y la cobertura por contrato.
- El ejemplo de una pieza «esperando en la estantería» era un trabajo ya hecho. De 15 trabajos así, 7 siguen vigentes.
