-- Restrict anonymous Auth sessions even when they assume the authenticated role.
begin;

revoke execute on function public.pohudel_revision() from public, anon, authenticated;

do $$
declare
  relation text;
begin
  foreach relation in array array[
    'nutrition_profiles',
    'nutrition_targets',
    'user_preferences',
    'weight_measurements',
    'food_records',
    'recipes',
    'recipe_ingredients',
    'recipe_favorites',
    'meal_plans',
    'planned_meals',
    'diary_entries',
    'planner_preferences',
    'shopping_lists',
    'shopping_items'
  ] loop
    execute format(
      $policy$create policy permanent_account_only on public.%I
        as restrictive for all to authenticated
        using ((select auth.jwt() -> 'is_anonymous') = 'false'::jsonb)
        with check ((select auth.jwt() -> 'is_anonymous') = 'false'::jsonb)$policy$,
      relation
    );
  end loop;
end;
$$;

commit;
