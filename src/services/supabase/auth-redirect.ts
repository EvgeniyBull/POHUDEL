import { paths } from '../../app/routes.ts'

function isLocalHttp(hostname: string) {
  return (
    hostname === 'localhost' ||
    hostname === '[::1]' ||
    /\.(?:local|test)$/.test(hostname) ||
    /^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)\d+(?:\.\d+)*$/.test(
      hostname,
    )
  )
}

function parseOrigin(value: string) {
  // Require a bare origin. URL normalization alone can hide a supplied path.
  if (!/^https?:\/\/[^\s/\\?#@]+\/?$/i.test(value)) return null
  try {
    const url = new URL(value)
    if (
      url.username ||
      url.password ||
      (url.protocol !== 'https:' && !isLocalHttp(url.hostname))
    )
      return null
    return url.origin
  } catch {
    return null
  }
}

export function authRedirectOptions(
  browserOrigin: string,
  configuredOrigin: string | undefined = import.meta.env?.VITE_APP_ORIGIN,
) {
  const current = parseOrigin(browserOrigin)
  const configured = configuredOrigin?.trim()
  // PKCE verifier and session storage belong to the origin that starts auth.
  if (!current || (configured && parseOrigin(configured) !== current)) {
    throw Object.assign(new Error('Invalid application origin for auth'), {
      code: 'invalid_app_origin',
    })
  }
  const callback = new URL(paths.callback, current).href
  return {
    email: { emailRedirectTo: callback },
    redirect: { redirectTo: callback },
  }
}
