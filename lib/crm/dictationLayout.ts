export function dictatedLayout(text: string) {
  return text.replace(/(?<!\p{L})(?:новый абзац|с нового абзаца)(?!\p{L})/giu, '\n\n')
    .replace(/(?<!\p{L})новая строка(?!\p{L})/giu, '\n')
    .replace(/[^\S\n]*\n[^\S\n]*/g, '\n').trim()
}

// Formatting must preserve words, their order, and numeric expressions.
export function sameDictatedWords(original: string, formatted: string) {
  const tokens = (s: string) => s.toLocaleLowerCase('ru').match(/\d+(?:[.,:/-]\d+)*|[\p{L}]+/gu)?.join('|')
  return !!formatted.trim() && tokens(original) === tokens(formatted)
}
