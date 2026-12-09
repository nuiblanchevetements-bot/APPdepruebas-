# Pruebas de la app

Prueban `../index.html` de verdad (en un navegador simulado, jsdom) contra un **Supabase de mentira en memoria**.
No usan internet ni tocan la base de datos real.

```
cd tests
npm install     # solo la primera vez (jsdom y fake-indexeddb, quedan dentro de tests/)
npm test
```

Al final sale `TODO OK (n comprobaciones)` o la lista de lo que falla.

Qué prueban: entrar / crear cuenta / contraseña olvidada y enlace de recuperación; cargar copias v2 y v3 (fotos a Storage,
sin duplicar si se repite); venta con ticket, devolución, cierre de caja; encargo y cobro; fabricar en el Laboratorio;
borrar un artículo vendido (pasa al Histórico); tipos de artículo; fallo de red al guardar (vuelve a lo guardado);
dos dispositivos con la misma cuenta; una segunda cuenta que no ve nada de la primera; más de 1000 ventas en la copia;
traer los datos de la versión anterior guardados en el dispositivo; sin internet / navegador antiguo; cerrar sesión;
fotos: «Mover las fotos a la nube» sin pisar cambios de otro dispositivo ni resucitar borrados, sin perder nada si falla la subida,
doble toque; editar la foto de un artículo; fotos grandes, PNG y SVG; ventas con fotos dentro; copia exportada que se vuelve a cargar
(misma cuenta y otra) sin perder fotos; carga diferida también en la búsqueda del Histórico.

Qué **no** pueden probar: los correos reales de Supabase, Safari de un iPad de verdad, la cerradura (RLS) y el Storage reales
(eso se ha comprobado aparte en el proyecto de Supabase con consultas de prueba que se deshacen solas).
