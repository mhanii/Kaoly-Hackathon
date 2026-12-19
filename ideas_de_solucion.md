Versión en español de solution_ideas.md

# Ideas de solución

Primeras ideas para debatir, basadas en [`problemas_encontrados.md`](problemas_encontrados.md). Nada está decidido.

## Recomendada: un hilo vivo por avería

**En una frase:** cada avería tiene un único registro vivo desde la llamada hasta el cobro, y un agente hace el siguiente paso en cuanto alguien habla.

**Quién lo usa el lunes:** el técnico envía una nota de voz en francés («compresseur changé, c'est bon» [compresor cambiado, todo listo]). Sin formulario y sin pantalla nueva.

**Qué ocurre después, automáticamente:**
1. El trabajo se cierra y cualquier visita duplicada prevista se señala al despachador.
2. Se comprueba el contrato, de modo que se redacta el importe correcto para la factura.
3. El cliente recibe un mensaje con el resultado o la hora de la próxima visita.
4. Una observación de «prever sustitución» se convierte en un borrador de presupuesto el mismo día.
5. Una pieza en garantía se convierte en una reclamación preparada.

Una persona aprueba todo lo que implique dinero, una cancelación o un compromiso con el cliente. Las reglas en código deciden la cobertura del contrato, los umbrales y los duplicados; la IA solo lee y redacta.

**Por qué esta:** ataca la causa (A y C más arriba), no un solo síntoma. Además funciona con datos vivos: el plan de la semana que viene contiene 48 visitas por comprobar.

**Demo:** Pizzeria Fratelli, París 15e. El compresor se montó el 26 de noviembre y se facturó por 718,11 €. La planificación sigue enviando a un técnico el 1 de diciembre para montarlo otra vez. El sistema lo detecta en el escenario.

## Segunda parte fuerte: el calendario puesto del derecho

Un agente propone un plan anual: las visitas preventivas y los controles legales de fugas pasan al invierno, que está tranquilo, y la cobertura de agosto se planifica con antelación. Aporta ingresos con el personal existente y responde al problema B, que otros equipos pueden pasar por alto. Las fechas de vacaciones siguen siendo una decisión humana.

## Otras opciones

| Idea | A favor | En contra |
|---|---|---|
| Presupuesto en 48 horas a partir de las notas del técnico | Mayor margen potencial | Solo un departamento; ganancia no demostrada |
| Agente de recordatorios para facturas vencidas | Tesorería rápida | Idea común; poco efecto sorpresa |
| Asesor del kit de furgoneta | Claro para los técnicos | Herramienta de stock, estrecha |
| Chat con los datos de la empresa | Fácil | Los organizadores dicen que rara vez gana |

## Cómo lo haríamos

1. Acordar la idea y el usuario.
2. Poner pronto una primera página en línea: una aplicación que solo funciona en un portátil queda descalificada.
3. Construir una avería de principio a fin con registros reales, París y Lyon.
4. Añadir el paso de aprobación y un caso que deba bloquearse.
5. Congelar a las 16:30, grabar la demo y entregar antes de las **17:30**.
