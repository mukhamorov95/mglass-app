'use client'

import { createClient } from '@/lib/supabase-browser'

// Keep PDFs as PDFs. qpdf recompresses streams without rasterizing pages or images.
export async function compactDrawing(file: File): Promise<File> {
  if (file.size > 24 * 1024 * 1024) return file
  try {
    if (/\.png$/i.test(file.name)) {
      const { compactDrawingPng } = await import('./compactDrawingPng')
      return await compactDrawingPng(file)
    }
    if (!/\.pdf$/i.test(file.name)) return file
    const bytes = await file.arrayBuffer()
    // Rewriting a signed PDF invalidates its signature. Keep protected files intact.
    if (/\/ByteRange\b|\/Encrypt\b/.test(new TextDecoder('latin1').decode(bytes))) return file
    const { createQpdfRunner } = await import('qpdf-run')
    // Turbopack emits root-relative asset paths. The classic worker imports
    // the runtime separately and needs absolute HTTP URLs for both assets.
    const runner = await createQpdfRunner({
      workerUrl: new URL(new URL('qpdf-run/worker', import.meta.url).href, location.origin),
      qpdfJsUrl: new URL(new URL('qpdf-run/qpdf.js', import.meta.url).href, location.origin),
      wasmUrl: new URL(new URL('qpdf-run/qpdf.wasm', import.meta.url).href, location.origin),
    })
    try {
      const result = await runner.run({
        inputs: { 'drawing.pdf': bytes },
        args: ['--object-streams=generate', '--recompress-flate', '--compression-level=9', '--', 'drawing.pdf', 'compact.pdf'],
        outputs: ['compact.pdf'],
      })
      const output = result.outputs['compact.pdf']
      if (result.exitCode === 0 && output?.length && output.length < file.size) {
        return new File([new Uint8Array(output)], file.name, { type: 'application/pdf', lastModified: file.lastModified })
      }
    } finally {
      await runner.destroy()
    }
  } catch {
    // Older browsers and unusual PDFs still use the standard upload path.
  }
  return file
}

export async function uploadOrderDrawing(orderId: number, original: File) {
  const file = await compactDrawing(original)
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase()
  const path = `order-drawings/${orderId}.${ext}`
  const { error } = await createClient().storage.from('b2b-attachments').upload(path, file, { upsert: true })
  return { path, error }
}

export async function attachOrderDrawing(orderId: number, file: File) {
  const { path, error } = await uploadOrderDrawing(orderId, file)
  if (error) throw error
  const { error: saveError } = await createClient().rpc('patch_order_notes_shallow', {
    p_order_id: orderId, p_patch: { drawing_url: path },
  })
  if (saveError) throw saveError
  return path
}
