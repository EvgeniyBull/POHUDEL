# POHUDEL development rules

- Use npm and strict TypeScript. Verify engine and peer compatibility before adding dependencies and commit the lockfile.
- Organize screens by feature. Keep reusable UI in components and shared business rules in services.
- Validate user input and external responses at their boundaries. Give units explicit names and reuse nutrition calculations.
- Keep fixtures inside their feature and visibly label sample data and unfinished features.
- Preserve the supplied palette and Manrope. Support touch, keyboard focus, safe areas, and reduced motion.
- Handle loading, empty, and error states when I/O can actually be pending or fail.
- Keep AI keys and privileged Supabase credentials server-side. Use typed contracts and validate provider JSON before using it.
- Preserve existing working behavior. Record important architecture decisions in the README.
- Test critical business logic. Run formatting, lint, type checking, tests, and the production build before handoff.
