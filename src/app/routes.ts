import {
  BookOpen,
  Camera,
  ChartNoAxesCombined,
  House,
  Utensils,
} from 'lucide-react'

export const paths = {
  welcome: '/welcome',
  onboarding: '/onboarding',
  home: '/',
  diary: '/diary',
  scanner: '/scanner',
  planner: '/meal-planner',
  progress: '/progress',
  profile: '/profile',
  targets: '/profile#nutrition-targets',
  login: '/auth/login',
  register: '/auth/register',
  forgot: '/auth/forgot-password',
  reset: '/auth/reset-password',
  callback: '/auth/callback',
}

export const primaryNavigation = [
  { to: paths.home, label: 'navigation.home', icon: House },
  { to: paths.diary, label: 'navigation.diary', icon: BookOpen },
  { to: paths.scanner, label: 'navigation.scanner', icon: Camera },
  { to: paths.planner, label: 'navigation.mealPlanner', icon: Utensils },
  {
    to: paths.progress,
    label: 'navigation.progress',
    icon: ChartNoAxesCombined,
  },
]
