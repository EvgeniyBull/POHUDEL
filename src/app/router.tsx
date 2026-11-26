import { createBrowserRouter } from 'react-router'
import { AppShell } from '../components/layout/AppShell'
import { NotFound, RouteError } from '../components/shared/RouteError'
import { Skeleton } from '../components/ui/Skeleton'
import { ProfileGate } from './ProfileGate'
import { AccountGate } from './AccountGate'
import { paths } from './routes'
import { Welcome } from '../features/auth/Welcome'

export const router = createBrowserRouter([
  {
    Component: AccountGate,
    ErrorBoundary: RouteError,
    HydrateFallback: () => (
      <main className="main-content">
        <Skeleton />
      </main>
    ),
    children: [
      { path: paths.welcome, Component: Welcome },
      ...[
        paths.login,
        paths.register,
        paths.forgot,
        paths.reset,
        paths.callback,
      ].map((path) => ({
        path,
        lazy: () => import('../features/auth/AuthScreen'),
      })),
      {
        Component: ProfileGate,
        children: [
          {
            path: paths.onboarding,
            lazy: () => import('../features/onboarding/Onboarding'),
          },
          {
            Component: AppShell,
            children: [
              {
                index: true,
                lazy: () => import('../features/dashboard/Dashboard'),
              },
              {
                path: paths.diary,
                lazy: () => import('../features/diary/Diary'),
              },
              {
                path: paths.scanner,
                lazy: () => import('../features/scanner/Scanner'),
              },
              {
                path: paths.planner,
                lazy: () => import('../features/meal-planner/MealPlanner'),
              },
              {
                path: paths.progress,
                lazy: () => import('../features/progress/Progress'),
              },
              {
                path: paths.profile,
                lazy: () => import('../features/profile/Profile'),
              },
              { path: '*', Component: NotFound },
            ],
          },
        ],
      },
    ],
  },
])
