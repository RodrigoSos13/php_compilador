import type { PointerEvent } from 'react'

export function ResizeHandle({ axis, value, min, max, label, onChange }: {
  axis: 'x' | 'y'; value: number; min: number; max: number; label: string; onChange: (value: number) => void
}) {
  const sign = axis === 'x' ? 1 : -1
  const coordinate = (event: PointerEvent) => axis === 'x' ? event.clientX : event.clientY
  function apply(next: number) {
    onChange(Math.round(Math.max(min, Math.min(max, next))))
  }
  return <div className={`resize resize-${axis}`} role="separator" aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
    aria-label={label} aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} tabIndex={0}
    onPointerDown={event => {
      const element = event.currentTarget
      element.dataset.origin = String(coordinate(event))
      element.dataset.initial = String(value)
      element.setPointerCapture(event.pointerId)
    }}
    onPointerMove={event => {
      const element = event.currentTarget
      if (element.hasPointerCapture(event.pointerId)) {
        apply(Number(element.dataset.initial) + sign * (coordinate(event) - Number(element.dataset.origin)))
      }
    }}
    onKeyDown={event => {
      const direction = axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
      if (direction.includes(event.key)) {
        event.preventDefault()
        apply(value + (event.key === direction[0] ? -1 : 1) * sign * 16)
      }
    }} />
}
