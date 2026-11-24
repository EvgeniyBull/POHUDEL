import { useId } from 'react'

export function BrandMark() {
  const filterId = useId()

  return (
    <svg width="42" height="42" viewBox="0 0 128 128" aria-hidden="true">
      <defs>
        <filter
          id={filterId}
          x="16%"
          y="23%"
          width="68%"
          height="54%"
          colorInterpolationFilters="sRGB"
        >
          {/* Limit the filter to the mark and use its green channel as alpha. */}
          <feColorMatrix
            values="0 0 0 0 0
                    0 0 0 0 0
                    0 0 0 0 0
                    0 3.07 0 0 -0.87"
            result="mark-alpha"
          />
          <feComposite in="SourceGraphic" in2="mark-alpha" operator="in" />
        </filter>
      </defs>
      <image
        href="/icons/brand-128.png"
        width="128"
        height="128"
        filter={`url(#${filterId})`}
      />
    </svg>
  )
}
