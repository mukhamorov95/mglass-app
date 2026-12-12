export type Origin = 'all' | 'app' | 'amo'

export function OriginFilter({ value, onChange }: { value: Origin; onChange: (v: Origin) => void }) {
  return (
    <select aria-label="Источник данных" value={value}
      onChange={e => onChange(e.target.value as Origin)}
      className="h-8 rounded-lg border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-2 text-[12px] font-medium text-[var(--mg-label)]">
      <option value="all">MGlass + amoCRM</option>
      <option value="app">Только MGlass</option>
      <option value="amo">Снимок amoCRM</option>
    </select>
  )
}
