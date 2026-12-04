// On-device image model (MobileNet v2, ImageNet labels) — loaded only when someone adds a place.
// The photo never leaves the phone for this check; only the model's weights are downloaded (from Google's storage).
let model = null

export function loadPhotoModel() {
  if (!model) {
    model = (async () => {
      const tf = await import('@tensorflow/tfjs-core')
      await import('@tensorflow/tfjs-converter')
      await import('@tensorflow/tfjs-backend-cpu')
      try { await import('@tensorflow/tfjs-backend-webgl'); await tf.setBackend('webgl') } catch { await tf.setBackend('cpu') }
      await tf.ready()
      const mobilenet = await import('@tensorflow-models/mobilenet')
      return mobilenet.load({ version: 2, alpha: 1.0 })
    })().catch((e) => { model = null; throw e })
  }
  return model
}

/** Top `k` labels for an image (img, canvas or ImageBitmap): [{ className, probability }]. */
export async function classifyPhoto(image, k = 5) {
  const m = await loadPhotoModel()
  return m.classify(image, k)
}
