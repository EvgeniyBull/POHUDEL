import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { IndexedDbNutritionRepository } from '../src/services/storage/indexeddb.ts'

test('the guest recipe editor renders new and starter-copy forms without crypto.randomUUID', async (t) => {
  const repo = new IndexedDbNutritionRepository(
    'editor-http-' + crypto.randomUUID(),
  )
  t.after(() => repo.deleteDatabase())
  const original = Object.getOwnPropertyDescriptor(crypto, 'randomUUID')
  Object.defineProperty(crypto, 'randomUUID', {
    configurable: true,
    value: undefined,
  })
  t.after(() => {
    Reflect.deleteProperty(crypto, 'randomUUID')
    if (original) Object.defineProperty(crypto, 'randomUUID', original)
  })

  // Use Vite's existing JSX transform without starting a listening server.
  const vite = await createServer({
    configFile: false,
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false },
  })
  t.after(() => vite.close())
  const { RecipeEditor } = (await vite.ssrLoadModule(
    '/src/features/meal-planner/RecipeEditor.tsx',
  )) as typeof import('../src/features/meal-planner/RecipeEditor.tsx')
  const { NutritionContext } = (await vite.ssrLoadModule(
    '/src/app/nutrition-context.ts',
  )) as typeof import('../src/app/nutrition-context.ts')
  const [starter] = await repo.planner.listRecipes()
  assert.equal(starter?.origin, 'starter')
  for (const recipe of [undefined, starter]) {
    const markup = renderToStaticMarkup(
      createElement(
        NutritionContext.Provider,
        { value: repo },
        createElement(RecipeEditor, { recipe, onCancel() {}, onSaved() {} }),
      ),
    )
    assert.match(markup, /<form class="data-form"/)
    assert.match(markup, /name="name-[0-9a-f-]{36}"/)
  }
})
