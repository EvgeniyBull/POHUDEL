import { Image } from 'lucide-react'
import { useState } from 'react'
import { useLocale } from '../../i18n/useLocale'

export function RecipePhoto({
  src,
  alt,
  thumbnail = false,
}: {
  src?: string
  alt: string
  thumbnail?: boolean
}) {
  const { t } = useLocale()
  const [failed, setFailed] = useState<string>()

  if (!src || failed === src) {
    if (thumbnail) return null
    return (
      <div className="recipe-media">
        <Image size={26} aria-hidden="true" />
        <span>{t('planning.noPhoto')}</span>
      </div>
    )
  }

  return (
    <img
      className={thumbnail ? 'recipe-photo recipe-thumbnail' : 'recipe-photo'}
      src={src}
      alt={thumbnail ? '' : alt}
      loading={thumbnail ? 'lazy' : 'eager'}
      decoding="async"
      onError={() => setFailed(src)}
    />
  )
}
