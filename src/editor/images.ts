/** Shrinks an image in the browser before upload: max 2000px, WebP (JPEG if WebP is unavailable). */
import { slug } from "../content"

const MAX_EDGE = 2000

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("falha ao converter"))), type, quality),
  )

export type PreparedImage = { blob: Blob; width: number; height: number; path: string }

export async function prepareImage(file: File): Promise<PreparedImage> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" })
  } catch {
    throw new Error(
      /\.hei[cf]$/i.test(file.name)
        ? `“${file.name}” é HEIC: exporta em JPG e tenta de novo`
        : `não deu pra abrir “${file.name}”`,
    )
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
  const width = Math.round(bitmap.width * scale)
  const height = Math.round(bitmap.height * scale)
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()

  let blob = await toBlob(canvas, "image/webp", 0.82)
  // Older Safari silently returns PNG for WebP.
  if (blob.type !== "image/webp") blob = await toBlob(canvas, "image/jpeg", 0.86)
  const ext = blob.type === "image/webp" ? "webp" : "jpg"
  const name = slug(file.name).slice(0, 48) || "foto"
  const suffix = Math.random().toString(36).slice(2, 7)
  return { blob, width, height, path: `/images/uploads/${name}-${suffix}.${ext}` }
}
