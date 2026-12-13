# Bodega Photobooth

Webcam a pantalla completa, selección de cámara (preferencia automática por Logitech), detección local de rostros, captura automática con cuenta regresiva e iluminación blanca de pantalla, guardado JPEG local y QR individual. El modo de red local funciona sin internet después de instalar dependencias. El modo de descargas con datos móviles usa un túnel HTTPS y requiere internet.

## Ejecutar

En esta computadora, `.env` selecciona **Pinggy en modalidad de prueba**: es el proveedor que descargó la imagen sintética de 580 KB en aproximadamente 0,9 s. Su plan gratuito termina la conexión a los **60 minutos**; para operar un evento sin esa interrupción hay que usar una modalidad sin ese límite. El cambio se puede revertir con `TUNNEL_PROVIDER=localhost-run` o `cloudflare`.

Requiere Node.js 22.15 o posterior.

```sh
npm install
npm start
```

`npm start` inicia la captura local y el túnel de descargas con datos móviles. Mantén el proceso abierto; al reiniciarlo hay que usar QR nuevos.

Abre **http://localhost:3000** en la laptop y permite el acceso a la cámara. La interfaz muestra únicamente el marco y controles pequeños con iconos en la esquina inferior derecha: captura manual, pausa automática, selección de cámara y pantalla completa. Si necesitas elegir la Logitech, abre el menú de ajustes. El resultado muestra la foto, la indicación «Descarga tu foto con el QR» en Sewstain y una barra debajo del QR que se vacía en 15 segundos; la página de descarga también usa un icono. Los controles conservan nombres accesibles y los avisos se anuncian a lectores de pantalla. No abras el archivo HTML directamente ni la IP de red para operar la cámara: el navegador requiere localhost o HTTPS.

La cuenta regresiva muestra números negros con borde blanco y fondo transparente con **Sacra Spina**, conservando visible la cámara y el marco. La fuente se carga mediante la URL `/fonts/SacraSpina-Regular.ttf`, enlazada con `@font-face` y precargada en el HTML; no depende de fuentes instaladas ni de servicios externos. El archivo y su licencia están en `public/fonts`.

Al tomar la foto, el servidor confirma la escritura en `storage/photos/<identificador>.jpg` antes de mostrar el resultado. El nombre contiene 16 bytes criptográficamente aleatorios (128 bits). Las fotos se mantienen al reiniciar y no se incluyen en Git. Si falla el guardado, la captura permanece en memoria mientras la página siga abierta, con un botón para reintentar. Una interrupción justo después de guardar puede producir otra copia al reintentar.

La vista previa y el JPEG usan el marco vertical de rosas en **1080 × 1920**. La cámara se recorta al centro para llenar ese formato, con el mismo encuadre en la vista previa y la foto guardada. Solo la cámara está en espejo: el diseño y el texto del marco conservan su orientación. El PNG transparente está en `public/frames/marco-rosas.png`, exportado del PSD proporcionado; se incorpora al JPEG antes de guardarlo, de modo que también aparece en la descarga por QR. La detección de presencia usa el encuadre vertical visible.

La cámara, el análisis de rostros y la foto guardada aclaran las sombras mediante una curva gamma de 0,75, conservando los extremos blanco y negro. La corrección se aplica antes del marco y del logo, de modo que sus colores no cambian. Esto mejora una imagen oscura, pero la distancia y la iluminación del lugar siguen influyendo en el resultado.

Al pulsar «Tomar foto», la pantalla se ilumina de blanco durante un segundo para permitir que la webcam ajuste su exposición. El control de pausa sigue accesible durante la iluminación. La captura usa un fotograma nuevo mientras la pantalla sigue blanca; después se restaura la vista previa. Activa pantalla completa y ajusta manualmente el brillo del monitor para aprovechar su iluminación. El resultado depende del brillo, la distancia y la luz del lugar.

## Pausar las fotos automáticas

El control de pausa automática está junto a los demás iconos y también en la pantalla del QR. Mientras esté activo, el icono cambia a reanudar, se detiene la detección para capturar automáticamente y se cancela cualquier cuenta o iluminación automática en curso. La cámara sigue mostrando imagen y el botón de captura permite tomar fotos manualmente, con iluminación, marco, guardado y QR. Después de cada foto manual, la captura automática sigue pausada. También puedes tomar otra foto y reintentar un guardado fallido durante la pausa. Una captura manual en curso termina aunque actives la pausa; los QR y descargas existentes siguen funcionando.

Pulsa «Reanudar automático» para volver a empezar con una detección y cuenta nuevas; no continúa la cuenta que se canceló. La pausa dura hasta reanudar o recargar la página.

## Captura automática

La cámara espera hasta detectar al menos un rostro en la zona central del encuadre vertical. Se admiten rostros desde un 4 % de la altura visible (antes, 6 %), para iniciar la cuenta con personas más alejadas. Tras un segundo de presencia, muestra 3, 2, 1 y activa la pantalla blanca durante un segundo antes de capturar. Si la persona se va durante la cuenta, se cancela; pérdidas de detección de hasta 1200 ms se toleran. También se comprueba la presencia al terminar la iluminación. El botón de captura sigue disponible para disparar manualmente.

El resultado y el QR permanecen 15 segundos, y luego se vuelve al inicio automáticamente, sin necesidad de pulsar botones. El cierre de esta pantalla no elimina la foto guardada ni invalida su enlace. Al terminar ese tiempo, cerrar el resultado o pulsar «Tomar otra foto», se permite otro ciclo sin salir del encuadre: si la persona sigue enfrente durante un segundo, comienza una nueva cuenta 3, 2, 1. Si no hay nadie, permanece en espera. El análisis se pausa al ocultar la pestaña o mientras se muestra el QR; nunca se vuelve a disparar durante el guardado o si hay una captura pendiente de reintento.

Se usa MediaPipe Face Detector (BlazeFace short-range), ejecutado localmente con CPU/WebAssembly. El paquete, WASM y modelo se sirven desde la laptop: el video no se envía a servicios externos. El modelo está en `public/models/blaze_face_short_range.tflite`, descargado de [MediaPipe](https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite); [documentación oficial](https://developers.google.com/edge/mediapipe/solutions/vision/face_detector?tab=Web).

Se detecta presencia por el rostro; no se identifica a la persona ni se compara su identidad. Para activar el contador debe verse la cara con luz suficiente, mirando hacia la cámara. El detector recibe el recorte vertical aclarado a 256 × 455 píxeles, en lugar del video horizontal completo, con confianza mínima de 0,5. La zona y tamaño mínimo de activación se pueden ajustar en `hasNearbyFace` de `public/presence.js`; los tiempos están en `PresenceTrigger`. La detección toma una muestra cada 180 ms. Si el modelo falla, se informa y se mantiene disponible la captura manual.

## Descargas con datos móviles (sin VPS)

Las fotos se guardan en la misma carpeta local `storage/photos`. La página del celular carga una vista previa JPEG de hasta 640 píxeles para mostrarla con menos transferencia; el botón descarga el archivo original intacto. El proveedor del túnel transmite las descargas desde la laptop a los celulares; no se usa un alojamiento de fotos ni un VPS.

El proveedor predeterminado es **localhost.run**: no necesitas dominio, cuenta ni comprar alojamiento. Usa el cliente OpenSSH (`ssh`), incluido en macOS. La conexión utiliza el usuario anónimo `nokey`, sin leer tus claves personales. La clave del servidor está fijada en `scripts/localhost-run-known-hosts` y su huella ED25519 se verificó contra la [documentación oficial de seguridad](https://localhost.run/docs/security). Si el proveedor cambia su clave, hay que verificar y actualizar ese archivo; no se desactiva la comprobación SSH.

Detén cualquier instancia previa de la aplicación y ejecuta:

```sh
npm start
```

`npm run start:online` es un alias del mismo modo. `npm run start:local` queda disponible para pruebas sin túnel.

El comando inicia un servidor de descargas en `127.0.0.1:3001`, abre el túnel y arranca el photobooth en **http://localhost:3000**. Los nuevos QR usan automáticamente la URL pública HTTPS, sin editar `.env`. La pantalla de resultados indica que se puede descargar con datos móviles. El puerto del túnel se puede cambiar con `PUBLIC_PORT`.

Solo se publican las páginas individuales `/f/<id>`, sus imágenes y descargas, los estilos y el script de descarga. El túnel no sirve la pantalla de cámara, la API de carga, los modelos ni un listado de fotos. Ambos procesos escuchan solo en loopback en este modo. No apuntes otro túnel al puerto 3000, que es el servidor de captura.

La dirección gratuita es temporal, puede cambiar al reiniciar el comando y también rotar tras unas horas según el proveedor; deja de funcionar al cerrar el túnel. Cuando el proveedor anuncia una nueva URL, la aplicación actualiza automáticamente los QR de las fotos nuevas. Los QR de sesiones anteriores conservan la dirección anterior y ya no funcionarán; las imágenes permanecen en el disco. Los QR locales creados antes de activar este modo tampoco cambian. La laptop, la aplicación y el túnel deben seguir encendidos y conectados a internet para descargar. Que la vista del QR se cierre a los 15 segundos no desactiva el enlace.

localhost.run comparte el ancho de banda entre túneles gratuitos y rota sus dominios. Sirve para probar el flujo sin cuenta ni dominio, pero no ofrece una dirección permanente para un evento. El proveedor ofrece también subdominios estables de pago sin necesidad de comprar tu propio dominio. [Límites gratuitos](https://localhost.run/docs/free-tier) y [dominios estables](https://localhost.run/docs/custom-domains).

Alternativamente, configura `TUNNEL_PROVIDER=cloudflare` en `.env` para usar Cloudflare Quick Tunnel. En ese caso instala `cloudflared` con `brew install cloudflared`, coloca el binario oficial en `.tools/cloudflared` (`.exe` en Windows) o establece `CLOUDFLARED_BIN`. En esta computadora el binario oficial ya está en `.tools` y se verificó su SHA256. La carpeta `.tools` no se incluye en Git. Los Quick Tunnels generan direcciones temporales `trycloudflare.com` sin cuenta ni dominio, y están destinados a pruebas/desarrollo sin garantía de disponibilidad. [Documentación](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).

También está disponible `TUNNEL_PROVIDER=pinggy` en `.env`. No requiere cuenta ni dominio en su modalidad de prueba. La clave RSA está fijada y verificada en `scripts/pinggy-known-hosts`. El plan gratuito termina la conexión a los **60 minutos** y muestra una confirmación inicial al visitante; no está pensado para dejar una cabina operando toda la noche sin supervisión. El programa avisa de ese límite al arrancar. [Límite oficial](https://pinggy.io/) y [confirmación del navegador](https://pinggy.io/docs/http_tunnels/screening/).

Prueba desde un celular: desactiva Wi-Fi, toma una foto nueva, escanea el QR y pulsa «Descargar foto». Mantén la terminal abierta. Ctrl+C cierra ambos servidores y el túnel. Si el cliente no conecta en 60 segundos, el comando informa el error y se detiene. Si el proceso del túnel termina inesperadamente, también se cierra la app para evitar generar QR inaccesibles.

Si el proveedor rechaza la creación del túnel o agota el tiempo de espera, no se puede generar una dirección pública en ese intento. Las fotos locales permanecen intactas. Puedes reintentar más tarde o volver a la captura local con `npm run start:local`; esta última opción sigue requiriendo la misma red Wi-Fi para descargar.

## Alternativa: solo red local

Con `npm run start:local`, laptop y celular necesitan estar en la misma red Wi-Fi. El servidor detecta una IP de red y la muestra al arrancar; puedes establecer `PUBLIC_BASE_URL=http://IP-DE-LA-LAPTOP:3000` en `.env` si detecta otra interfaz. Las redes de invitados con aislamiento pueden impedir el acceso. Este modo no funciona con datos móviles.

El QR funciona como llave: cualquiera con el enlace puede acceder a esa foto. No hay galería ni listado de archivos. Las fotos no caducan en esta versión. La descarga puede requerir confirmación; en iPhone guardar en Archivos y guardar en Fotos son acciones diferentes.

## Verificación

```sh
npm test
```

La prueba de arranque online verifica ambos servidores y su cierre usando un cliente simulado, sin crear túneles reales. Las pruebas de presencia comprueban espera, estabilidad, cuenta regresiva, cancelación, pérdidas breves, bloqueo de repeticiones y rearme. La prueba del servidor comprueba escritura real, nombres diferentes, lectura idéntica desde disco, descarga, decodificación del QR, rutas inexistentes, ausencia de listado y rechazo de imágenes inválidas y cargas desde otra web. También verifica el QR HTTPS, descarga pública desde disco y bloqueo de la API y del panel en el servidor público. Usa una carpeta temporal, sin fotos de la webcam.

Prueba manual con hardware: permitir cámara, seleccionar Logitech, dejar el encuadre vacío, entrar y comprobar la cuenta, salir antes de terminar para cancelar, volver a entrar y capturar; comprobar que no se repite mientras el QR esté visible y que, al cerrarlo o transcurrir 15 segundos, se puede tomar otra foto sin salir del encuadre. Además, comprobar el JPEG en `storage/photos`, escanear desde otro teléfono y descargar. Desconectar la webcam para comprobar el aviso y reconectarla usando «Activar cámara».

## Siguientes pasos

- Cambiar los marcos de las fotos.
- Agregar elementos y efectos visuales a la experiencia del photobooth.
