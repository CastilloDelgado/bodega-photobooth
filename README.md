# Bodega Photobooth

Webcam a pantalla completa, selección de cámara (preferencia automática por Logitech), detección local de rostros, captura automática con cuenta regresiva e iluminación blanca de pantalla, guardado JPEG local y QR individual. Sin servicios externos ni necesidad de internet después de instalar dependencias.

## Ejecutar

Requiere Node.js 22.15 o posterior.

```sh
npm install
npm start
```

Abre **http://localhost:3000** en la laptop y permite el acceso a la cámara. Selecciona la Logitech si no se elige automáticamente. Usa el botón «Pantalla completa» para ocultar la interfaz del navegador. No abras el archivo HTML directamente ni la IP de red para operar la cámara: el navegador requiere localhost o HTTPS.

Al tomar la foto, el servidor confirma la escritura en `storage/photos/<identificador>.jpg` antes de mostrar el resultado. El nombre contiene 16 bytes criptográficamente aleatorios (128 bits). Las fotos se mantienen al reiniciar y no se incluyen en Git. Si falla el guardado, la captura permanece en memoria mientras la página siga abierta, con un botón para reintentar. Una interrupción justo después de guardar puede producir otra copia al reintentar.

La vista previa y la foto están en espejo. La vista previa llena la pantalla con `object-fit: cover`; el JPEG guarda el encuadre completo y la resolución que entregue la webcam, por lo que puede incluir bordes no visibles en una pantalla con otra proporción. Al pulsar «Tomar foto», la pantalla permanece completamente blanca durante al menos dos segundos para iluminar y permitir que la webcam ajuste su exposición. La captura usa un fotograma nuevo mientras la pantalla sigue blanca; después se restaura la vista previa. Activa pantalla completa y ajusta manualmente el brillo del monitor para aprovechar su iluminación. El resultado depende del brillo, la distancia y la luz del lugar.

## Captura automática

La cámara permanece en «EN ESPERA» hasta detectar al menos un rostro cercano en la zona central. Tras un segundo de presencia, muestra 3, 2, 1 y activa la pantalla blanca durante al menos dos segundos antes de capturar. Si la persona se va durante la cuenta, se cancela; pérdidas de detección de hasta 700 ms se toleran. También se comprueba la presencia al terminar la iluminación. El botón «Tomar foto» sigue disponible para disparar manualmente.

El resultado y el QR permanecen 25 segundos, y luego se vuelve al inicio. Al terminar ese tiempo, cerrar el resultado o pulsar «Tomar otra foto», se permite otro ciclo sin salir del encuadre: si la persona sigue enfrente durante un segundo, comienza una nueva cuenta 3, 2, 1. Si no hay nadie, permanece en espera. El análisis se pausa al ocultar la pestaña o mientras se muestra el QR; nunca se vuelve a disparar durante el guardado o si hay una captura pendiente de reintento.

Se usa MediaPipe Face Detector (BlazeFace short-range), ejecutado localmente con CPU/WebAssembly. El paquete, WASM y modelo se sirven desde la laptop: el video no se envía a servicios externos. El modelo está en `public/models/blaze_face_short_range.tflite`, descargado de [MediaPipe](https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite); [documentación oficial](https://developers.google.com/edge/mediapipe/solutions/vision/face_detector?tab=Web).

Se detecta presencia por el rostro; no se identifica a la persona ni se compara su identidad. Para activar el contador debe verse la cara con luz suficiente, mirando hacia la cámara. La zona y tamaño mínimo de activación se pueden ajustar en `hasNearbyFace` de `public/presence.js`; los tiempos están en `PresenceTrigger`. La detección toma una muestra cada 180 ms. Si el modelo falla, se informa y se mantiene disponible la captura manual.

## Escanear desde el celular

1. Conecta laptop y celular a la misma red Wi-Fi.
2. Deja el servidor encendido. Permite conexiones entrantes a Node si macOS las solicita.
3. Escanea el QR: abre `/f/<identificador>`, con vista de la imagen y botón de descarga.

El servidor detecta una IP de red y la muestra al arrancar. Si selecciona la interfaz equivocada, copia `.env.example` a `.env` y configura `PUBLIC_BASE_URL=http://IP-DE-LA-LAPTOP:3000`; reinicia el servidor y toma una foto nueva. Las redes de invitados con aislamiento entre dispositivos pueden impedir el acceso. Una VPN también puede interferir.

El QR funciona como llave: cualquiera con el enlace puede acceder a esa foto. No hay galería ni listado de archivos. Las fotos no caducan en esta versión. La descarga puede requerir confirmación; en iPhone guardar en Archivos y guardar en Fotos son acciones diferentes.

Esta versión está preparada para una red local de confianza. No publicarla directamente en internet: el endpoint de carga todavía no tiene autenticación ni cuotas. Para una siguiente etapa se puede añadir un servidor público HTTPS, autenticación del photobooth y caducidad de fotos; entonces los QR funcionarían también con datos móviles. La laptop debe seguir encendida para servir archivos en la versión actual.

## Verificación

```sh
npm test
```

Las pruebas de presencia comprueban espera, estabilidad, cuenta regresiva, cancelación, pérdidas breves, bloqueo de repeticiones y rearme. La prueba del servidor comprueba escritura real, nombres diferentes, lectura idéntica desde disco, descarga, decodificación del QR, rutas inexistentes, ausencia de listado y rechazo de imágenes inválidas y cargas desde otra web. Usa una carpeta temporal, sin fotos de la webcam.

Prueba manual con hardware: permitir cámara, seleccionar Logitech, dejar el encuadre vacío, entrar y comprobar la cuenta, salir antes de terminar para cancelar, volver a entrar y capturar; comprobar que no se repite mientras el QR esté visible y que, al cerrarlo o transcurrir 25 segundos, se puede tomar otra foto sin salir del encuadre. Además, comprobar el JPEG en `storage/photos`, escanear desde otro teléfono y descargar. Desconectar la webcam para comprobar el aviso y reconectarla usando «Activar cámara».
# bodega-photobooth
# bodega-photobooth
