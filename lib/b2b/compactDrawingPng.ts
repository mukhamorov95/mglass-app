import { buf as crc32 } from 'crc-32'
import { zlib } from 'fflate'

// Repack only the filtered scanlines. All ancillary chunks (including print density,
// orientation and colour profiles) remain byte-for-byte identical.
export async function compactDrawingPng(file: File): Promise<File> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const view = new DataView(bytes.buffer)
  if (view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a) return file
  const parts: Uint8Array<ArrayBuffer>[] = []
  let start = 0, end = 0
  for (let at = 8; at + 12 <= bytes.length;) {
    const length = view.getUint32(at)
    const next = at + length + 12
    if (next > bytes.length) return file
    if (view.getUint32(at + 4) === 0x49444154) {
      if (end && end !== at) return file
      if ((crc32(bytes.subarray(at + 4, next - 4)) >>> 0) !== view.getUint32(next - 4)) return file
      if (!parts.length) start = at
      end = next
      parts.push(bytes.subarray(at + 8, next - 4))
    }
    at = next
  }
  if (!parts.length) return file
  const reader = new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate')).getReader()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > 32 * 1024 * 1024) { await reader.cancel(); return file }
    chunks.push(new Uint8Array(value))
  }
  const raw = new Uint8Array(await new Blob(chunks).arrayBuffer())
  const packed = await new Promise<Uint8Array>((resolve, reject) => {
    zlib(raw, { level: 9 }, (err, data) => err ? reject(err) : resolve(data))
  })
  if (packed.length + 12 >= end - start) return file
  const idat = new Uint8Array(packed.length + 12)
  const header = new DataView(idat.buffer)
  header.setUint32(0, packed.length)
  header.setUint32(4, 0x49444154)
  idat.set(packed, 8)
  header.setUint32(idat.length - 4, crc32(idat.subarray(4, -4)) >>> 0)
  return new File([bytes.subarray(0, start), idat, bytes.subarray(end)], file.name,
    { type: 'image/png', lastModified: file.lastModified })
}
