// Re-draws a photo before upload. This:
//  - removes hidden metadata (EXIF), including GPS location of the home
//  - shrinks it (4 MB phone photo -> ~200-400 KB), faster on mobile data
//  - always outputs JPEG
export async function cleanPhoto(file, maxSize = 1280, quality = 0.8) {
  let bitmap
  try {
    // 'from-image' keeps the photo the right way up
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error('unsupported-image') // e.g. a format this browser cannot read
  }

  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
  if (!blob) throw new Error('unsupported-image')
  return blob // a fresh image: none of the original's metadata comes with it
}
