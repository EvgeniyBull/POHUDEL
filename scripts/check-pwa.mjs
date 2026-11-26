import assert from 'node:assert/strict'
import console from 'node:console'
import { readFile, readdir } from 'node:fs/promises'
import { URL } from 'node:url'
import { runInNewContext } from 'node:vm'

const dist = new URL('../dist/', import.meta.url)
const routes = []
const precached = new Set()
const self = {
  addEventListener() {},
  define(_dependencies, register) {
    register({
      clientsClaim() {},
      cleanupOutdatedCaches() {},
      precacheAndRoute(entries) {
        for (const { url } of entries) precached.add(url)
      },
      createHandlerBoundToURL: (url) => url,
      NavigationRoute: class {
        constructor(shell, { denylist }) {
          this.shell = shell
          this.denylist = denylist
        }
      },
      registerRoute(route) {
        routes.push(route)
      },
    })
  },
}

const source = await readFile(new URL('sw.js', dist), 'utf8')
runInNewContext(source, { self, define: self.define })
assert.ok(precached.has('index.html'), 'Application shell must be precached')
for (const file of await readdir(new URL('assets/', dist))) {
  assert.ok(
    precached.has('assets/' + file),
    `Missing precache entry for ${file}`,
  )
}
assert.equal(
  routes.length,
  1,
  'Only the application navigation route is expected',
)
const [route] = routes
assert.equal(route.shell, 'index.html')
for (const url of [
  '/welcome',
  '/auth/login',
  '/onboarding',
  '/diary',
  '/profile',
]) {
  assert.ok(
    !route.denylist.some((pattern) => pattern.test(url)),
    `Offline navigation blocked for ${url}`,
  )
}
for (const url of [
  '/api/user',
  '/rest/v1/diary_entries',
  '/auth/v1/user',
  '/functions/v1/private',
  '/storage/v1/object',
]) {
  assert.ok(
    route.denylist.some((pattern) => pattern.test(url)),
    `Application fallback must exclude ${url}`,
  )
}
assert.ok([...precached].every((url) => !/^(?:https?:|\/\/)/.test(url)))
console.log(
  `PWA precache verified: ${precached.size} static resources, one navigation fallback, no runtime API cache`,
)
