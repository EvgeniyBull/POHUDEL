import type { Recipe, RecipeInput } from '../../types/planner'
import { DomainError } from '../../utils/DomainError'

export function recipePhoto(recipe?: Recipe): RecipeInput['photo'] {
  return (
    recipe?.photo ??
    (recipe?.origin === 'starter'
      ? { kind: 'catalog', id: recipe.id }
      : undefined)
  )
}

export function photoSource(photo?: RecipeInput['photo']) {
  if (photo?.kind === 'upload') return photo.dataUrl
  if (photo?.kind === 'catalog' && /^starter-[a-z-]+$/.test(photo.id))
    return `/recipes/${photo.id}.jpg`
  return undefined
}

export async function readRecipePhoto(
  file: File,
): Promise<NonNullable<RecipeInput['photo']>> {
  if (file.size > 12 * 1024 * 1024) {
    throw new DomainError('planning.photoTooLarge', 'Photo exceeds 12 MB.')
  }
  if (
    file.type &&
    ![
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/avif',
      'image/heic',
      'image/heif',
    ].includes(file.type)
  ) {
    throw new DomainError('planning.photoInvalid', 'Unsupported photo format.')
  }

  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const scale = Math.min(
      1,
      960 / Math.max(image.naturalWidth, image.naturalHeight),
    )
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas unavailable.')
    context.fillStyle = '#181b18'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return { kind: 'upload', dataUrl: canvas.toDataURL('image/jpeg', 0.84) }
  } catch {
    throw new DomainError('planning.photoInvalid', 'Could not read the photo.')
  } finally {
    URL.revokeObjectURL(url)
  }
}
