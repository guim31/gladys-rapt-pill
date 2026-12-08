# RAPT Pill

Integra sus densímetros flotantes **RAPT Pill** (KegLand) en Gladys: densidad, densidad inicial, alcohol estimado, atenuación aparente, temperatura, batería, señal y antigüedad de la última lectura, leídos con la API en la nube oficial de RAPT. Los disparadores de escena le avisan cuando la fermentación ha terminado (densidad estable), cuando el fermentador está demasiado frío o caliente, y cuando una Pill necesita una pila nueva. Un widget del panel muestra en qué punto está cada lote.

> **Developed without the hardware: feedback welcome.** Desarrollada sin el hardware: sus comentarios son bienvenidos. Esta integración se escribió a partir de la descripción Swagger oficial de la API de RAPT y de las unidades de los clientes de la comunidad, sin Pill ni cuenta RAPT. Si algo le parece incorrecto, abra una incidencia: https://github.com/guim31/gladys-rapt-pill/issues

Esta integración no está afiliada a KegLand. RAPT y RAPT Pill son marcas de KegLand.

## Requisitos

- Gladys Assistant **5.1.0** o más reciente, con acceso a Internet: los valores vienen de la nube RAPT, no directamente de la Pill.
- Una o varias RAPT Pill registradas en la aplicación RAPT (https://app.rapt.io), que envían por Wi-Fi o mediante un puente Bluetooth RAPT (Fermentation Chamber, Temperature Controller, BrewZilla…).
- Un **secreto de API** de su cuenta RAPT. KegLand ofrece la API sin soporte y puede cambiarla sin previo aviso.

## Configuración

1. En la aplicación RAPT, abra **Mi cuenta → API Secrets** y cree un secreto. Cópielo enseguida: solo se muestra una vez.
2. En Gladys, abra **Integraciones**, instale **RAPT Pill** (Integraciones → Instalar desde GitHub, dirección `https://github.com/guim31/gladys-rapt-pill`, o desde la tienda), y rellene su configuración:
   - **Correo de la cuenta RAPT** y **Secreto de API** (el secreto, no su contraseña);
   - **Unidad de densidad**: SG (1,050), grados Plato o grados Brix. Elíjala antes de añadir las Pills: otra unidad crea después nuevas funciones de densidad, con la unidad en el nombre, y Gladys propone «Actualizar»;
   - **Unidad de temperatura**: °C o °F, para la función de temperatura, el widget y el rango de abajo;
   - **Intervalo de actualización**: de 5 a 60 minutos (15 por defecto, el intervalo de envío por defecto de una Pill);
   - **Temperatura de fermentación mínima / máxima**: el rango del disparador «Temperatura fuera de rango», en la unidad de arriba;
   - **Umbral de batería baja**: 10, 20 o 30 %;
   - **Idioma de los nombres de las funciones**: francés por defecto.
3. Pulse **Probar la conexión**: el mensaje indica las Pills encontradas y las solicitudes de API de la hora.
4. Abra la pestaña **Descubrimiento** de la integración y añada las Pills a Gladys.

## Dispositivos y funciones

Un dispositivo de Gladys por cada Pill de la cuenta, con el nombre de la aplicación RAPT:

| Función (nombres en español)    | Unidad       | Qué es                                                                                        |
| ------------------------------- | ------------ | --------------------------------------------------------------------------------------------- |
| Densidad                        | SG, °P o °Bx | la última densidad enviada por la Pill                                                        |
| Densidad inicial                | SG, °P o °Bx | la de la sesión de perfil RAPT en curso, si no la densidad más alta del lote (ver abajo)      |
| Alcohol estimado                | %            | (DI − D) × 131,25                                                                             |
| Atenuación aparente             | %            | (DI − D) / (DI − 1)                                                                           |
| Temperatura                     | °C o °F      | la temperatura del líquido                                                                    |
| Batería                         | %            |                                                                                               |
| Señal (dBm)                     | dBm          | señal Wi-Fi o Bluetooth de la Pill                                                            |
| Antigüedad de la última lectura | minutos      | una Pill que deja de enviar (pila agotada, fuera de alcance) muestra una antigüedad que crece |

Sin sesión de perfil en la aplicación RAPT, la integración aprende por sí misma la densidad inicial: la densidad más alta del lote; un nuevo lote empieza cuando la densidad sube 0,010 o más (la Pill ha pasado a un mosto nuevo). La primera vez que ve una Pill, lee su telemetría de los últimos cuatro días.

Una Pill en silencio durante más de seis horas aparece como inaccesible, y sus valores dejan de publicarse.

## Widget

El widget **Fermentación** muestra, para una Pill, la densidad, el alcohol estimado, la atenuación aparente y la temperatura, la curva de densidad de la semana (una vez añadida la Pill a Gladys) y los detalles: densidad inicial, «Estable desde hace 30 h» cuando la densidad ya no se mueve, batería, señal, última lectura. Sin Pill elegida, muestra una línea por Pill. La curva y los detalles se pueden ocultar en la configuración del widget.

## Disparadores y acciones

Tres disparadores de escena, cada uno una vez por evento:

- **Densidad estable (fin de fermentación)**: la densidad de un lote en fermentación no varía (±0,001) desde hace 12, 24, 48 o 72 horas. Elija la duración en el disparador; la densidad, el alcohol y la atenuación son variables de la escena. Una Pill en agua nunca lo activa: la densidad debe haber bajado al menos 0,005. Una meseta ya alcanzada cuando se añade la Pill a Gladys no se anuncia: solo las duraciones siguientes.
- **Temperatura fuera de rango**: la temperatura ha salido del rango de la configuración, demasiado frío o demasiado caliente (filtro por el sentido). Solo se vuelve a activar tras volver 0,5° dentro del rango.
- **Batería baja**: la batería ha bajado al umbral de la configuración; se vuelve a activar cuando una batería ha subido 10 puntos por encima.

Una acción de escena, **Leer la fermentación**: pasa la última densidad, la densidad inicial, el alcohol, la atenuación, la temperatura, la batería y las horas de densidad estable de una Pill a las siguientes acciones de la escena (para componer un mensaje, por ejemplo). Falla cuando la Pill no tiene lectura reciente.

## Ejemplos de escenas

- «Densidad estable (fin de fermentación)» desde hace 48 horas → enviar un mensaje «Pale ale: {{gravity}}, {{abv}} %, lista para embotellar».
- «Temperatura fuera de rango», demasiado caliente → encender el ventilador de la sala de fermentación y enviar un mensaje.
- Cada mañana a las 8:00 → **Leer la fermentación** → enviar un mensaje con la densidad y las horas de densidad estable.

## Actualización y cuota de la API

La integración lee la nube RAPT con su propio temporizador: una solicitud por lectura para todas las Pills de la cuenta, más un token cada 55 minutos (la wiki de RAPT pide reutilizar los tokens hasta que caduquen) y, una vez por cada Pill nueva, su telemetría de los últimos cuatro días. A 15 minutos son unas cinco solicitudes por hora. KegLand no publica una cuota pero registra las solicitudes de API y puede retirar un acceso abusivo: la integración nunca envía más de 60 solicitudes por hora, y espera el tiempo pedido tras un HTTP 429. Leer más rápido de lo que la Pill envía no aporta nada.

La Pill también puede enviar sus lecturas en local, por MQTT o por webhook (ajustes de la Pill en la aplicación RAPT). Esta integración no los usa; la integración MQTT de Gladys puede recibirlos.

## Solución de problemas

- «correo o secreto de API rechazado»: compruebe el correo de la cuenta y cree un secreto nuevo (un secreto de API no se puede volver a mostrar).
- «demasiadas solicitudes a la nube RAPT»: la lectura se reanuda sola; alargue el intervalo si otra herramienta lee la misma cuenta.
- Ninguna Pill: compruebe que la Pill está registrada en la aplicación RAPT con la misma cuenta.
- Para ver el detalle, ponga `LOG_LEVEL=debug` en los ajustes de la integración: los registros nunca muestran el secreto ni el token.

## Límites

- Los valores vienen de la nube: sin Internet no hay lectura, y solo al ritmo de envío de la Pill.
- Las unidades de la API no están documentadas: la integración lee la densidad en puntos (1012,4 para 1,0124), como los clientes de la comunidad, y acepta SG o Plato; la temperatura en °C.
- El alcohol y la atenuación son estimaciones; la densidad inicial aprendida de las lecturas ignora lo que pasó antes de que la Pill estuviera en el mosto.
- Los demás dispositivos RAPT (BrewZilla, Fermentation Chamber, Temperature Controller…) no están soportados.
