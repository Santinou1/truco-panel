# La Pulpería — Panel de administración

El ingreso por contraseña permite hasta tres fallos por correo en 15 minutos; el tercero bloquea durante 15 minutos. La API persiste y aplica el límite también desde el juego y otras IPs; recargar no elimina el bloqueo. El formulario muestra siempre «No se pudo iniciar sesión.» ante cualquier fallo del ingreso, sin exponer intentos, motivos, límites ni tiempos de espera. Además se limitan las solicitudes por IP (15 operaciones sensibles/minuto y 30 logins/15 minutos). El acceso Google mantiene su flujo habitual.

`npm run test:browser -- verify-login-limit` comprueba el recorrido de bloqueo con API/PostgreSQL reales y correo simulado. Para verificar en otra base aislada, definir `PANEL_BROWSER_DATABASE_NAME` con formato `pulperia_panel_browser_*_test`; por defecto conserva `pulperia_panel_browser_test`. No cambia el esquema ni elimina datos de una base existente para reparar diferencias locales.

Aplicación React/TypeScript independiente del juego. Usa el mismo `truco-back` para sesiones, permisos y precios. Conserva fuentes Rye/Bree Serif locales, paleta verde/dorada e imágenes publicadas de La Pulpería.

## Desarrollo

Requiere Node 22+. Con PostgreSQL y `npm start` activos en `../truco-back`:

```powershell
npm ci
Copy-Item .env.example .env
npm start
```

Abrir [el panel local](http://localhost:5176). `npm start` utiliza 5176 estricto; el juego continúa en 5174. `API_PROXY_TARGET` configura el destino privado del proxy `/api` (3002 por defecto). `VITE_GAME_URL` configura el enlace al juego y se incorpora durante el build. No colocar secretos en variables Vite.

En `.env` del backend:

```dotenv
ADMIN_PANEL_URL=http://localhost:5176
ALLOWED_ORIGINS=http://localhost:3002,http://127.0.0.1:3002,http://localhost:5174,http://127.0.0.1:5174,http://localhost:5176,http://127.0.0.1:5176
```

Conservar `FRONTEND_URL` y `GOOGLE_REDIRECT_URI` del juego. Reiniciar el backend después de configurar los orígenes.

## Ingreso y permisos

La raíz `/` muestra el ingreso o el catálogo según la sesión. Acepta email/contraseña y verificación OTP para cuentas existentes, y Google si está configurado. La cuenta verificada `soporte@lapulperia.cloud` recibe el rol `super_admin` según la política existente del backend. No hay registro, invitado ni asignación de permisos desde este panel. Otras cuentas ven acceso restringido y pueden cerrar sesión para cambiar de cuenta.

Para Google, además del callback del juego, registrar exactamente:

```text
http://localhost:5176/api/auth/google/panel/callback
```

El enlace `/api/auth/google?app=panel` usa ese callback fijo y termina en `ADMIN_PANEL_URL/auth/callback`. El backend genera la URI desde `ADMIN_PANEL_URL`; nunca recibe una URL de retorno del navegador. Usar siempre el mismo hostname durante el flujo. Registrar el callback y completar el consentimiento real de Google es una verificación externa a los tests.

Se usan cookies HttpOnly y permisos consultados en cada operación. En local las cookies de `localhost` se comparten entre puertos: cerrar sesión puede afectar la sesión del juego en ese hostname. Con subdominios distintos y proxies propios, las cookies son independientes por host.

## Avisos y novedades

La sección **Avisos y novedades** permite editar y activar por separado la franja de servicio y el anuncio modal del juego. Incluye vista previa antes de guardar. El título admite 120 caracteres y cada mensaje 1000, como texto plano. Se confirma el guardado únicamente después de la respuesta del servidor; ante un conflicto de edición, se conserva el borrador y se puede recargar la configuración vigente.

Al publicar un cambio o reactivar el modal, se presenta de nuevo una vez en cada navegador, con Entendido/X/Escape y reapertura desde **Ver aviso**. No interrumpe partidas. Cambiar solo la franja de servicio conserva la revisión del modal. La API revalida superadministración en cada lectura y guardado. La prueba conjunta `npm run test:announcements:browser` se ejecuta desde `../truco-back` con PostgreSQL y correo simulado.

## Catálogo

Búsqueda y filtro por personajes, marcos, mesas y reversos; edición individual de precios enteros entre 0 y 2147483647. Los borradores se conservan al filtrar o fallar el guardado. Solo se confirma después de la respuesta de `POST /api/admin/assets`. `GET /api/catalog` publica el precio para el juego; las compras comparan nuevamente el precio vigente en el backend.

Los indicadores se calculan del catálogo real. Los saldos e inventarios no se modifican al editar precios. Las imágenes del catálogo, el cofre y el favicon se cargan directamente desde `https://lapulperia.cloud/media/`, usando las URLs con hash publicadas por el juego. `src/asset-manifest.json` contiene solo referencias: no se copian ni descargan imágenes al repositorio o durante el build. El build no depende del repositorio del juego. Fuentes y licencias OFL en `public/fonts`.

Al agregar diseños o cambiar imágenes publicadas, actualizar las URLs en `src/asset-manifest.json` y el catálogo en `src/catalog.json`; si cambia la moneda, actualizar también el favicon en `index.html`. Verificar primero que cada URL exista en el sitio publicado. Las imágenes requieren conexión con `lapulperia.cloud`; las URLs con hash deben seguir disponibles mientras estén referenciadas por el panel.

## Partidas por usuario

En **Partidas por usuario**, escribí parte del nombre o del usuario, o el correo completo. Elegí dos cuentas verificadas distintas de las sugerencias que aparecen al escribir. Configurá una partida a 15 o 30 puntos y elegí con o sin flor. Cargá los puntos que suma el ganador y los que se descuentan al perdedor en el ranking diario de Patacones reales. El formulario admite enteros entre 0 y 1000. Copiá el enlace y compartilo con ambos jugadores. Tienen 24 horas para iniciar la mesa gratuita.

## Auditoría de transferencias

Buscá cargas y retiros por nombre, usuario, correo o referencia desde **Auditoría de transferencias**. Filtrá por tipo, estado o errores y abrí **Ver detalle** para revisar importes y actividad de Cresium. En las cargas, **Bruto recibido** muestra las transferencias registradas y **Neto acreditado** el importe asentado en el saldo. En los retiros, el detalle muestra si falta aprobación y confirma el neto cuando se registra el pago. Disponible para la cuenta superadministradora.

## Validación

```powershell
npm test
npm run build
npm run test:browser
```

La integración compila `../truco-back`, inicia API 3004 y Vite 5177, y usa exclusivamente `pulperia_panel_browser_test`. Requiere dependencias del backend y conexión PostgreSQL de su `.env`; no cambia la base de desarrollo. Correo simulado en memoria, sesión y precios reales. Cubre OTP/login, recarga, errores/reintento, borradores, catálogo público, permisos revocados, sesión vencida, invitados, teclado y escritorio/móvil. Evidencia en `docs/evidence`, ignorada por Git.

## Producción

CI/CD listo en [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml): PR a `main` valida y push a `main` despliega por SSH a la misma VPS. Usa Docker/Nginx, puerto propio `8081` y el backend compartido. Ver [secrets y preparación de la VPS](deploy/README.md).

`npm run build` genera `dist/` autónomo. Servirlo con fallback de rutas a `index.html` y proxy `/api` al mismo backend del juego, conservando cookies, `Origin` y cabeceras. El proxy de Vite solo funciona en desarrollo; `npm run preview` sirve para revisar el build, no reemplaza ese proxy.

Configurar `ADMIN_PANEL_URL` con el origen HTTPS del panel y agregarlo a `ALLOWED_ORIGINS`. Registrar `ADMIN_PANEL_URL/api/auth/google/panel/callback` en Google. El backend mantiene su `FRONTEND_URL` y callback del juego. En el despliegue del backend por GitHub Actions, definir el secret opcional `ADMIN_PANEL_URL` y actualizar `ALLOWED_ORIGINS`. No requiere migraciones de base de datos adicionales.

## Torneos

En **Torneos → Crear torneo → Participantes** podés elegir 4, 8, 16 o 32 jugadores. El formulario inicia con 16. Con 4 jugadores se disputan dos semifinales y una final, siempre uno contra uno. Podés iniciar el torneo al completar el cupo o programarlo para una fecha, incluso con repetición automática.

En **Descripción** podés escribir hasta 1500 caracteres de texto simple o Markdown. La vista previa se actualiza mientras escribís. Usá Enter para separar líneas y resaltá el texto con `**negrita**` o `*cursiva*`. Empezá una línea con `# ` para un título o con `- ` para una lista. Al editar un borrador o duplicar un torneo recuperás el texto con sus marcas.

```md
🏆 **¡Torneo especial de La Pulpería!**
🪙 **Inscripción:** 5.000 patacones reales.
💰 **Premio:** 40.000 patacones reales.

¡Demostrá tu habilidad en el truco y quedate con el gran premio! 🃏
```

Si pegás un anuncio de una sola línea que empieza con un emoji, la vista previa separa los apartados marcados con emojis. Para elegir los cortes, agregá tus propios saltos de línea. Los enlaces y las imágenes de Markdown se muestran solo como texto.

Revisá que los importes del aviso coincidan con los campos de entrada, premio y comisión. El juego usa los valores configurados para hacer los cobros y acreditar el premio.

La API requiere una cuenta superadministradora verificada para crear, editar, duplicar y publicar torneos. El panel también permite reprogramar pospuestos, cancelar, resolver cruces sin ganador y registrar pagos manuales con referencia. Podés configurar la entrada y la comisión. El premio se acredita al campeón y los torneos históricos conservan sus pagos manuales. El juego usa `/torneos` en truco-front. Para la prueba conjunta, ejecutá `npm run test:tournaments:browser` desde truco-back con base y puertos de prueba.

En **Torneos → Crear torneo → Fecha y hora programadas**, activá **Repetir automáticamente** e indicá cada cuántos días se juega. Usá **1** para todos los días o **7** para una vez por semana. El intervalo admite enteros de 1 a 365 días. Ingresá la fecha en hora local y revisá la hora argentina que muestra el formulario. La repetición comienza al publicar el borrador.

Cada edición conserva la hora argentina original, las condiciones y la anticipación de la apertura de inscripciones. Los jugadores se inscriben por separado en cada edición. La lista indica si la repetición está activa y el detalle muestra la próxima fecha por publicar. Cancelar o reprogramar afecta solo a la edición elegida. Para que dejen de generarse torneos, abrí cualquier edición de la serie y elegí **Detener repetición → Confirmar detención**. Las fechas ya publicadas se mantienen. **Duplicar** crea una copia manual con la repetición desactivada.

El panel envía `repeatEveryDays` como entero o `null` y consulta `recurrenceActive` y `nextOccurrenceAt` en la API. La detención usa `POST /api/admin/tournaments/:id/stop-recurrence` con cuerpo `{}` y clave idempotente. Verificación en navegador con API y PostgreSQL de prueba mediante `npm run test:browser -- verify-tournament-recurrence`.

Los programados comienzan a la hora publicada con cupo completo de inscriptos, aunque no confirmen presencia. Solo faltantes de inscripción posponen. Una ausencia durante 60 segundos clasifica al rival; doble ausencia sortea el pase y queda registrada en auditoría. La reserva anticipada es opcional; no disponer de mesa al comienzo implica perder el cruce.

Para un torneo entre personas, dejá los bots en 0. Para una simulación podés agregar hasta tantos bots como cupos haya. Al reducir el cupo se ajusta la cantidad de bots si lo supera. Los bots se incorporan al publicar y juegan automáticamente. Los lugares restantes son para personas. Las simulaciones se juegan sin cobros, premios ni ELO. Guía técnica y ejemplos en `../truco-back/TOURNAMENTS.md`.

## Ranking diario

El ranking administrativo comparte la identidad plata/verde para Freeroll y oro para Reales. Usa iconografía de código, Roboto local licenciado para datos y los títulos del sistema visual; no depende de ilustraciones nuevas sin publicar. El selector, calendario, estadísticas y tablas conservan teclado y diseño desde 320 px.

La sección **Ranking diario** permite elegir **Freeroll · gratis** (premio diario de $20.000 ARS) o **Patacones reales** (mesas reales e invitaciones gratuitas asignadas a ese ranking). En Patacones reales, el calendario y la clasificación muestran los $60.000 ARS diarios que informa la API, con $30.000 para el primer puesto, $20.000 para el segundo y $10.000 para el tercero. La aplicación no acredita estos premios automáticamente.

El calendario, líderes, totales, clasificación, historial y detalle se consultan por ranking. Al cambiar el selector se vuelve al calendario y se reinician los filtros. Elegí una fecha para consultar la jornada. **Ver partidas** abre el historial del jugador y permite buscar por nombre, correo del rival o ID de partida y filtrar por resultado. En **Mesas con patacones reales** se editan los puntos por resultado y tramo. Si el abandono o el vencimiento de la reconexión define un ganador, se aplican los puntos de victoria y derrota en ambos rankings.

El detalle muestra los equipos, el marcador, las horas de inicio y final en Argentina y la duración. En **Manos de la partida** podés abrir cada mano y ver las cartas jugadas en primera, segunda y tercera con las imágenes publicadas del mazo. Cada baza muestra sus cantos, respuestas y puntos. La API comprueba el rol de superadministrador vigente en cada consulta. La prueba conjunta `npm run test:ranking:browser` se ejecuta desde `truco-back`.

## Integración de testing — 2026-11-08

El juego en `development` incorpora **Guardar usuario** y alertas compactas cerrables. Esta entrega conserva el acceso, los permisos y la edición de precios del panel; comparte la API vigente con el juego.

El [informe y las nueve capturas del juego](https://github.com/Santinou1/truco-front/releases/tag/testing-2026-11-08-guardar-usuario-alertas) se adjuntan fuera de Git. Destino del panel: [testingpanel.lapulperia.cloud](https://testingpanel.lapulperia.cloud), publicado por el workflow de `development` después del backend.

Verificación local de esta integración: `npm test` (4 pruebas), `npm run build` y `npm run test:browser` aprobados. La suite de navegador usa API/PostgreSQL reales y OTP simulado; comprueba borradores, reintentos, permisos, sesión y pantallas desde 320 px.

Las cargas recibidas y retenidas por revisión de origen tienen **Acreditar**. En el detalle, revisá cuenta, referencia e importe total (neto más la cobertura de Cresium informada), escribí el motivo y confirmá. El saldo se acredita inmediatamente al confirmar la API y queda registrado el administrador, motivo y fecha en el historial. Los reintentos no duplican el crédito. Una orden sin movimiento recibido o con neto cero no permite acreditar; los retiros mantienen su circuito propio.
# Torneos con entrada y premio

En Torneos → Crear torneo, elegir la moneda y el valor de entrada: patacones ficticios o reales (ARS). Con 0 es gratuito. El importe real se ingresa en pesos y se envía en centavos. La inscripción cobra una sola vez; retirarse antes del inicio o cancelar devuelve la entrada. Una posposición conserva el cobro y la inscripción.

El premio total se ingresa en pesos: se acredita automáticamente al campeón en patacones reales después de descontar la comisión elegida (20% por defecto). Los torneos históricos conservan el pago manual 70/30; editar un borrador lo actualiza al contrato nuevo. Duplicar conserva entrada y moneda. Las simulaciones con bots requieren entrada y premio cero.

En el borrador, **Destinatarios del torneo → Exclusivo por referido** permite elegir un código o alias existente mediante búsqueda y páginas. Podrán verlo e inscribirse los referidos vinculados y el dueño. **Comisión (%)** admite 0–100 con dos decimales para cualquier torneo; muestra los importes antes de guardar. Duplicar conserva ambos valores. Al publicar se fijan el destino y el porcentaje.

## Accesos de referidos premium

Cada acceso tiene **Ir al panel**: abre su tablero en otra pestaña con la sesión de `soporte@lapulperia.cloud`. La vista de superadministrador permite consultar usuarios, partidas, filtros, páginas, comisiones y saldo, incluso si el acceso está pendiente o revocado. Cada consulta valida los permisos vigentes. No hace falta la contraseña del referido y la consulta no modifica su sesión, credenciales ni premium. **Volver a la administración** regresa al panel principal.

En Referidos → Accesos y códigos premium, seleccionar código o alias, email y si se habilita premium. El destinatario registra credenciales propias desde un enlace de uso único de 24 horas; luego ingresa en /referidos o solicita un enlace de 10 minutos. No accede a soporte. El tablero incluye todos sus usuarios paginados, partidas por tipo, importes y comisiones/saldo. Soporte puede revocar acceso y premium de inmediato. Contrato y pruebas: [REFERRAL_PORTAL.md](../truco-back/REFERRAL_PORTAL.md).

Las nuevas mesas de patacones reales tienen comisión fija del 10%. La comisión de torneos sigue siendo configurable.

Los torneos admiten una apertura de inscripciones independiente del inicio (`registrationOpensAt`). En el panel se configura en hora local; vacío abre al publicar. Los publicados se anuncian antes de abrir, mostrando ambas fechas, para patacones ficticios y reales. La API bloquea las inscripciones anticipadas sin cobrar ni reservar mesa.

## Ranking diario por entrada — 30/11/2026

Las mesas ARS requieren al menos $1.000 por jugador. El ranking diario suma 2 puntos al ganador y 1 al perdedor por cada $1.000 completos de entrada por mesa: $1.500 y $1.900 suman 2/1; $5.000 suma 10/5. La entrada y el multiplicador se fijan al iniciar; las partidas anteriores a esta versión conservan su puntaje. Los restos no se acumulan. El tope de $10.000 sigue aplicando solo a ELO; Freeroll y partidas gratuitas asignadas conservan sus reglas. Abandono y desconexión con ganador también suman por entrada a ambos equipos; cancelaciones sin ganador devuelven entradas y no puntúan. La migración recalcula la jornada argentina 2026-11-30 (09:00 a 03:00 del día siguiente), conservando resultados, ELO, saldos, exclusiones y jornadas anteriores.

El torneo puede exigir una partida previa por patacones reales (`requiresRealMoneyMatch`). El panel lo configura con un checkbox independiente del referido y lo conserva al editar o duplicar. El juego muestra el requisito; la API valida una partida ARS finalizada y liquidada del jugador, ganada o perdida. Código de referido o saldo sin jugar no alcanzan.

## Truco Flash

La sección **Truco Flash**, exclusiva del superadministrador, muestra jugadores esperando, partidas por entrada y el historial de partidas del proveedor actual. Los importes provienen de liquidaciones reales: entradas, premios brutos, comisión, pagos netos y diferencia entre entradas y premios antes de otros costos. Esa diferencia no representa un saldo bancario.

En **Configuración de las próximas partidas** se editan los cinco bonus (×1.5, ×2, ×3, ×5 y ×10), con hasta dos decimales y suma exacta de 100%. Un 0% desactiva un bonus. Buscá usuarios reales para incluirlos en la lista de exclusión mutua: no podrán enfrentarse entre sí en Flash, pero sí contra usuarios que estén fuera. No bloquea sus cuentas ni modifica partidas del salón. **Guardar cambios** aplica porcentajes y lista en una sola operación; los nuevos sorteos, incluidas búsquedas todavía en espera, usan la configuración nueva. Las partidas iniciadas conservan sus condiciones.

**Disponibilidad de Truco Flash** permite activar o desactivar el modo con un switch independiente. Al desactivar, las búsquedas que esperan rival se cancelan sin cobrar entradas; las partidas ya creadas, incluida la ruleta, continúan. El cambio se confirma con el servidor y conserva cualquier borrador de porcentajes o usuarios, incluso si está incompleto. Si otro administrador cambió esa política, el borrador queda protegido hasta revisarlo. Ante una respuesta incierta, **Reintentar cambio de estado** confirma la misma operación; mientras tanto se bloquean otros guardados. **Estado no disponible** permite actualizar sin asumir si Flash está activo o en mantenimiento.

**Actualizar resumen** conserva el borrador. Un conflicto de versión también lo conserva y ofrece **Descartar borrador y recargar**. Ante una respuesta incierta, **Reintentar guardado** confirma la misma operación con su clave y contenido originales en memoria, sin duplicarla ni guardar secretos en el navegador. La API valida permisos vigentes en consultas y guardados.

## Historial de Truco Flash

**Historial de Truco Flash** muestra ambos participantes con sus nombres históricos, la entrada por jugador, el multiplicador guardado, el estado, el ganador y el premio neto confirmado en la liquidación. Un pago pendiente aparece como —; un multiplicador ausente aparece como **No registrado**. No se estima un pago a partir del premio potencial.

Las cinco tarjetas cuentan sorteos de todas las partidas del proveedor actual, incluidas activas, finalizadas y canceladas; excluyen búsquedas en espera. **Frecuencia observada** usa ese total, también cuando hay sorteos sin multiplicador registrado, cuyo conteo se informa aparte. Es información histórica; los porcentajes para próximos sorteos se siguen editando en Configuración. Los conteos y sus porcentajes se procesan como enteros BigInt, sin perder precisión. Sin sorteos se muestran conteos0 y frecuencia—; sin proveedor configurado el historial figura como no disponible.

**Siguiente** y **Anterior** recorren páginas mediante un cursor estable. **Actualizar historial** vuelve a la primera página y conserva el borrador de configuración. Las consultas requieren el rol vigente de superadministrador y no modifican saldos, premios ni partidas.


Desde **Crear partida gratis** en la sidebar, o el botón del mismo nombre en **Referidos**, elegí jugador 1, jugador 2, 15/30 puntos y con/sin flor. La búsqueda admite cuentas verificadas e invitados por nombre, usuario, correo completo o ID. La entrada es siempre **0 patacones ficticios**, sin saldo mínimo ni requisitos de Patacones reales. Copiá el enlace generado y compartilo con ambos jugadores: cada uno ingresa con su propia sesión y marca Listo. Tienen 24 horas para iniciar. No se solicitan importes ni puntos de ranking.

El recorrido de partidas gratis también abre el juego real en Vite 5178 usando la API aislada 3004: requiere `../truco-front` instalado y sus assets preparados (`npm run assets` desde el juego). Comprueba una cuenta y un invitado con saldo cero, reintento tras respuesta perdida, enlace compartido y ambos Listo. Para ejecutar solo ese recorrido: `npm run test:browser -- verify-free-matches`. No ejecutarlo a la vez que los runners de torneos que usan 5178. `PANEL_BROWSER_DATABASE_NAME` permite elegir otra base aislada con formato `pulperia_panel_browser_*_test` cuando la base histórica no corresponde al esquema actual.


Al entrar como soporte en **Referidos → Accesos y códigos premium → Ir al panel**, la vista de ese referido incluye arriba **Resumen del referido** y **Crear partida gratis**. El formulario abre dentro de la misma vista, usa la sesión de soporte y permite seleccionar los dos jugadores, 15/30 puntos y con/sin flor; genera el enlace de entrada 0 patacones ficticios.

## Accesos limitados para crear partidas

En **Referidos → Ir al panel → Crear usuario**, soporte puede crear un acceso con email y contraseña para ese código. El administrador del referido dispone de la misma sección en su propio `/referidos`. El rol **Creador de partidas** ingresa en `/referidos` y puede crear partidas gratis y de ranking. En **Crear partida gratis** elige 15 o 30 puntos y con o sin flor. Entran los dos primeros jugadores vinculados al código del administrador. El servidor fija la entrada en 0 PLAY_CHIP y el puntaje de ranking en 0/0. Revocar al creador cierra su sesión sin cambiar premium. Ver el [contrato del portal](../truco-back/REFERRAL_PORTAL.md).

`npm run test:browser -- verify-portal-creators` verifica alta con reintento incierto, ingreso/restauración, aislamiento por código, denegación de informes, enlace gratuito y revocación con API/PostgreSQL reales y correo simulado.

El formulario general de soporte **Crear partida gratis** usa enlaces restringidos a TrucoGold. Las salas anteriores asignadas a dos cuentas conservan su acceso; la nueva pantalla no incluye selectores de participantes. La suite de navegador verifica una cuenta sin código rechazada en el juego, dos afiliados jugando con saldo cero y un tercero rechazado por cupo.

En Referidos → Accesos y códigos premium se configura la comisión por jugador de cada código (0–5%). El panel muestra el porcentaje guardado con uno y con dos del mismo código. Guardar afecta próximas partidas; cada código conserva su propio porcentaje.

## Ranking exclusivo por código de referido

En **Referidos → Rankings exclusivos**, el administrador general habilita cada código y edita título, imagen y premio semanal. La imagen admite una URL HTTPS/ruta publicada o un archivo PNG/JPG/WebP preparado por el navegador. Los resultados actuales y las semanas anteriores se consultan desde **Ver posiciones**. El cierre es los sábados a las 23:59, hora argentina.

En `/referidos`, los administradores y creadores de partidas pueden elegir **Crear partida de ranking**. Soporte dispone del mismo formulario desde **Ir al panel**. En **Jugadores** podés elegir **2 jugadores** (predeterminado), **4 jugadores** (dos parejas) o **ALF · A la falta**. El enlace dura 24 horas y los lugares se ocupan por orden de llegada, sin exigir cuenta ni código de referido. Cada partida es gratuita, sin entrada en ARS ni fichas, perfil bancario, depósito o saldo.

En **ALF** juegan dos personas. El mano canta Falta envido y el rival responde Quiero. El tanto define la partida y, si empatan, gana el mano. Elegí 15 o 30 puntos y los puntos del ranking por victoria y derrota. La opción **Flor** queda en gris y siempre indica **Sin flor**. Al volver al modo clásico se recupera la elección anterior. El enlace generado conserva la variante y los puntos confirmados aunque cambies las opciones para la próxima partida.

Al abrir el enlace sin sesión, el juego asigna un nombre como `Guest_1234`. Al terminar, el invitado puede registrarse con Google o por correo para sumar los puntos. Las cuentas nuevas quedan vinculadas al código del administrador que creó la partida. Quien ya tiene cuenta en ese ranking puede iniciar sesión y sumar el resultado a sus puntos anteriores.

El formulario define **Puntos al ganar** y **Puntos al perder** con enteros de 0 a 1000 (por defecto 2 y 1). Cada jugador suma los puntos que corresponden al resultado de su equipo solo en el ranking exclusivo. El cupo y los puntos se fijan al crear la partida y se muestran junto al enlace. Si la respuesta es incierta, el reintento conserva el cupo, las reglas y los puntos y recupera el mismo enlace. La opción separada **Crear partida gratis** continúa sin puntaje exclusivo y requiere el referido. Si se recupera un recibo anterior ARS, el panel muestra el enlace con sus condiciones originales ($1.000 y 2/1). Las respuestas gratuitas nuevas deben confirmar los puntos antes de mostrar éxito. El premio anunciado se administra por fuera de la aplicación.

Con los tres repositorios instalados y el backend compilado, ejecutá `node scripts/verify-referral-ranking-release.mjs`. El recorrido usa exclusivamente `pulperia_panel_browser_referral_release_test`, API 3004, panel 5177 y juego 5178. Comprueba el nombre de la base antes de crear sesiones y bloquea el proveedor bancario. Abre el enlace de soporte con tres invitados y una cuenta sin el referido. Juega una partida por parejas hasta 15 y comprueba que cada jugador recibe los puntos de su equipo. También verifica una mesa de dos con puntos 7/3. Consulta la semana inaugural por fecha y la vigente según el calendario de Buenos Aires. Comprueba que los puntos pertenezcan a la semana en que se inició la partida y que la API rechace el siguiente domingo. Para probar también un duelo ALF completo, repetí el comando con `--alf`. Verifica saldos y movimientos intactos, ausencia de puntos diarios y acceso restringido al enlace de **Crear partida gratis**. No crea cuentas ni dinero públicos. Ejecutalo por separado de las pruebas que usen esos puertos.
