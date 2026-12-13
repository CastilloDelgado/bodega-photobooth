// Elevar sombras sin recortar los blancos. Coincide con el filtro SVG de la cámara.
const shadowLift = Uint8ClampedArray.from({ length: 256 }, (_, value) =>
  Math.round(255 * (value / 255) ** 0.75));

export function liftShadows(imageData) {
  const pixels = imageData.data;
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = shadowLift[pixels[i]];
    pixels[i + 1] = shadowLift[pixels[i + 1]];
    pixels[i + 2] = shadowLift[pixels[i + 2]];
  }
  return imageData;
}

export function brightenCanvas(context, width, height) {
  context.putImageData(liftShadows(context.getImageData(0, 0, width, height)), 0, 0);
}
