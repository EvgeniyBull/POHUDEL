export class DomainError extends Error {
  readonly key: string

  constructor(key: string, message: string) {
    super(message)
    this.name = 'DomainError'
    this.key = key
  }
}
