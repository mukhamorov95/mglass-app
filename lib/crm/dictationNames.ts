const words = (value: string) => value.match(/[\p{L}]+(?:[-’'][\p{L}]+)*/gu) ?? []

// Learn only a change of case in the same word. Ordinary rewrites stay in the draft.
export function learnDictationCase(before: string, after: string, names: Map<string, string>) {
  const previous = words(before)
  const next = words(after)
  if (previous.length !== next.length) return
  next.forEach((word, i) => {
    const key = word.toLocaleLowerCase('ru')
    if (word !== previous[i] && key === previous[i].toLocaleLowerCase('ru')) names.set(key, word)
  })
}

export function formatDictation(text: string, client: string, learned: Map<string, string>) {
  const names = new Map(words(client).filter(w => /^\p{Lu}/u.test(w)).map(w => [w.toLocaleLowerCase('ru'), w]))
  for (const [key, word] of learned) names.set(key, word)
  return text.replace(/[\p{L}]+(?:[-’'][\p{L}]+)*/gu, w => names.get(w.toLocaleLowerCase('ru')) ?? w)
}
