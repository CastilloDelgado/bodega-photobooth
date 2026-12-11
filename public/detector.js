import { FilesetResolver, FaceDetector } from '/vendor/mediapipe/vision_bundle.mjs';

export async function createDetector() {
  const files = await FilesetResolver.forVisionTasks('/vendor/mediapipe/wasm');
  return FaceDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: '/models/blaze_face_short_range.tflite', delegate: 'CPU' },
    runningMode: 'VIDEO',
    minDetectionConfidence: 0.65,
  });
}
