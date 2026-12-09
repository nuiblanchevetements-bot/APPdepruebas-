# Labo.nuiblanche

App de mostrador de nuiblanche reorganizada en módulos, en un solo `index.html` (ES5, pensada para iPad).

- **1.1 Stock**: nuevo artículo, stock disponible y artículos.
- **1.2 Ventas**: Mostrador (venta), Encargos, informes, Histórico, resumen de hoy, movimientos de hoy y cierre de caja.
- **Histórico** (dentro de Ventas): todo lo vendido, agrupado por artículo, con foto, tipo, talla, color, estampado, precio, margen y fechas de venta. Se puede buscar (pana, verde, leopardo…), filtrar por tipo y ordenar por más recientes o más vendidos. Al borrar un artículo que ya se vendió, su foto y su ficha se guardan en el Histórico.
- **Encargos** (dentro de Ventas): cliente, teléfono, correo electrónico, origen (WhatsApp, web, Instagram, tienda…), fecha de entrega, notas y estado (pendiente, en preparación, listo). Las piezas pueden venir del stock (quedan reservadas: se restan de la tienda al guardar y vuelven si se quitan o se cancela el encargo) o ser a medida (con tipo, descripción, precio y hasta 4 fotos; se pueden modificar). Al cobrar se crea la venta y entra en caja e informes. «Avisar por WhatsApp» y «Avisar por correo» abren WhatsApp o el correo con el mensaje escrito; el mensaje habitual se puede cambiar ({cliente}, {piezas} y {total} se rellenan solos).
- **1.3 Laboratorio**: materias primas (Pana, Borrego, Cintas… con su unidad; m2 con largo × ancho), productos con su coste y calculadora de escenarios. Fabricar un producto crea las piezas en Stock y descuenta las materias primas.
- **Ajustes**: copia de seguridad (descarga versión 3; carga copias versión 2 y 3), PIN e instalación en el iPad.

## Estilo

Estilo «Calma»: fondo beige, turquesa solo en lo que se toca (lleno para la acción principal, claro para la secundaria), tarjetas sin bordes con sombra suave, botones en píldora, títulos en Cormorant Garamond y texto en Inter. Los colores están en las variables de `:root` y el resto en el bloque «Estilo Calma» al final del `<style>`.

## Móvil

En pantallas de hasta 640 px: barra fija abajo (Inicio · Stock · + Nuevo artículo · Ventas · Laboratorio) en las pantallas principales, nunca en mitad de un alta o una venta; resumen de hoy en Inicio; cabecera fija para volver atrás; botón de seguir siempre visible al dar de alta o editar un artículo; pestañas del Laboratorio en una fila. El iPad no cambia.

## Cuentas y datos en la nube (Supabase)

Rama `cuentas-supabase`. Para entrar hay que tener una cuenta (correo y contraseña). Cada cuenta guarda sus datos y sus fotos en Supabase y los ve igual en cualquier dispositivo; una cuenta nunca ve los datos de otra.

- **Tablas y cerraduras**: `supabase/001_cuentas.sql` y después `supabase/002_endurecer.sql` (ya aplicados en el proyecto «APP Nuiblanche»). Se pegan en Supabase → SQL Editor → Run, en ese orden; se pueden repetir sin romper nada. Crean la tabla `docs` (un documento por fila: artículo, venta, producto…, cada uno con su `user_id`), la cerradura por cuenta (Row Level Security), límites de tamaño y el almacén de fotos `fotos` (una carpeta por cuenta, solo imágenes de hasta 5 MB).
- **Auth**: Supabase → Authentication → URL Configuration: *Site URL* = `https://nuiblanchevetements-bot.github.io/Labo.nuiblanche/` y en *Redirect URLs* esa misma dirección y `https://nuiblanchevetements-bot.github.io/Labo.nuiblanche/**`. La dirección tiene que coincidir exactamente (mayúsculas incluidas) con la que se abre en el navegador; si no, los enlaces de confirmación y de «He olvidado mi contraseña» llevan a otra página.
- **Claves**: en `index.html` solo va la *publishable key* (pública por diseño; solo llega a lo que permite RLS). La *secret key* y la contraseña de la base de datos no se ponen nunca aquí.
- **Librería**: `supabase-js` 2.120.0 fijada desde jsDelivr con comprobación de integridad (SRI). Necesita Safari de iPadOS/iOS 14 o más reciente; en un navegador más antiguo la app lo dice y deja descargar los datos del dispositivo.
- **Cómo guarda**: la app habla con un pequeño adaptador (`db` y `assets`) que reproduce lo que ya usaba la cuenta de Claude, así que el resto de la app no cambia. Las escrituras se ven al instante y se confirman en el servidor; si una falla, avisa y se vuelve a lo guardado. Cambiar unos campos (p. ej. el stock) nunca vuelve a crear un documento que otro dispositivo haya borrado.
- **Varios dispositivos**: cada 15 s, al volver a la app y al recuperar la conexión hace una consulta pequeña; si algo ha cambiado, baja solo lo cambiado (y lo lee todo solo si se ha borrado algo en otro dispositivo). Si dos dispositivos cambian el mismo artículo casi a la vez, gana el último.
- **Sin internet**: no funciona (decisión de diseño por ahora). La pantalla «Sin conexión» deja reintentar.
- **Cerrar sesión** (Ajustes): solo en ese dispositivo; los demás siguen dentro. Al cerrar se recarga la página y no queda ningún dato de la cuenta en memoria.
- **Tus datos de antes**:
  - Ajustes → **Traer los datos de la versión anterior guardados en este dispositivo**: en el iPad/móvil donde usabas la app sin cuentas, lee lo que había guardado y lo sube a tu cuenta (enseña antes un resumen). El PIN no se copia.
  - Ajustes → **Cargar copia de seguridad** (v2 o v3): sube una copia descargada. Las fotos van a Storage; cargar la misma copia dos veces no duplica nada. Las fotos de una copia hecha en la cuenta de Claude no se pueden recuperar: se usa la miniatura si la hay.
  - Si no hay internet o el navegador es antiguo, la pantalla de entrada deja **descargar los datos de este dispositivo** para no perderlos.
- **Fotos**: todas (artículos, histórico, productos, encargos y ventas) van al almacén `fotos`, en la carpeta de la cuenta. Los artículos guardan la ruta de la foto grande (`foto`) y de una miniatura de 320 px (`fm`) que es la que se usa en listas y rejillas; productos, encargos y ventas guardan la dirección completa. Antes de subir una foto de una copia, si pesa más de 1,5 MB o no es JPEG/PNG/WebP, se reduce y pasa a JPEG. Las imágenes se cargan solo cuando se van a ver.
  - Ajustes → **Mover las fotos a la nube** (solo sale si hay fichas con fotos dentro de los datos): sube esas fotos y cambia **solo** los campos de fotos de cada ficha, así que no pisa una venta o un cambio de stock hecho mientras tanto en otro dispositivo, ni vuelve a crear algo borrado. Si una foto no se puede subir, se queda dentro de su ficha y se puede volver a intentar.
  - **Copia de seguridad**: lleva los datos y la *ruta* de cada foto, no la foto en sí. Se puede volver a cargar en la misma cuenta o en otra y las fotos se siguen viendo, mientras sigan en el almacén de Supabase. Si se perdiera el proyecto de Supabase, la copia no bastaría para recuperar las fotos.
- **Pruebas**: `tests/` (ver `tests/README.md`).
- **Pendiente**: opción de descargar una copia *con* las fotos dentro (para no depender de Supabase); poner en Supabase → Authentication la longitud mínima de contraseña en 8 (la app ya lo pide, pero el servidor por defecto acepta 6); borrar de Storage las fotos de artículos eliminados o cambiados; correo propio (SMTP) cuando haya muchas cuentas, porque el de Supabase tiene un límite bajo de envíos; política de privacidad para otros artesanos; las fotos del almacén son públicas para quien tenga el enlace exacto (no se pueden listar ni adivinar).

## Datos (versión sin cuentas)

Abierta como página normal (por ejemplo con GitHub Pages), la app guarda los datos solo en el navegador del dispositivo, en un almacén propio llamado `labo-nuiblanche`. No lee ni modifica los datos del Mostrador del iPad (`mostrador-tienda`), aunque las dos se sirvan desde la misma dirección.

Para pasar los artículos de la app antigua: en la app antigua, Ajustes → Descargar copia de seguridad; en esta, Ajustes → Cargar copia de seguridad.

## Instalarla en el móvil

Con GitHub Pages activado, abre `https://nuiblanchevetements-bot.github.io/Labo.nuiblanche/` en Chrome, toca el menú ⋮ y elige **Instalar aplicación** (o **Añadir a pantalla de inicio**). Se instala como **nuiblanche** con el icono del ojo y la montaña, se abre a pantalla completa (`manifest.json`, iconos `icon-*.png` y `sw.js`). Con cuentas, para usarla hace falta internet.
