import { useState } from 'react'
import { useLocale } from '../../i18n/useLocale'

export function PasswordField({
  name = 'password',
  confirmation,
  existing,
  newPassword,
}: {
  name?: string
  confirmation?: boolean
  existing?: boolean
  newPassword?: boolean
}) {
  const { t } = useLocale()
  const [visible, setVisible] = useState(false)
  return (
    <div className="form-field">
      <label htmlFor={name}>
        {t(
          confirmation
            ? 'auth.confirmPassword'
            : newPassword
              ? 'auth.newPassword'
              : 'auth.password',
        )}
      </label>
      <div className="auth-password">
        <input
          id={name}
          name={name}
          type={visible ? 'text' : 'password'}
          autoComplete={existing ? 'current-password' : 'new-password'}
          autoCapitalize="none"
          spellCheck={false}
          required
        />
        <button
          type="button"
          className="action action-secondary"
          aria-controls={name}
          onClick={() => setVisible(!visible)}
        >
          {t(visible ? 'auth.hide' : 'auth.show')}
        </button>
      </div>
    </div>
  )
}
