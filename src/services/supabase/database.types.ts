export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: '14.18'
  }
  public: {
    Tables: {
      diary_entries: {
        Row: {
          change_seq: number
          copied_from: string | null
          created_at: string
          day: string
          deleted_at: string | null
          food_id: string | null
          food_snapshot: Json
          id: string
          linked_plan_id: string | null
          owner_id: string
          plan_entry_id: string | null
          portion_grams: number
          revision: number
          slot: Database['public']['Enums']['pohudel_meal_slot']
          updated_at: string
        }
        Insert: {
          change_seq?: number
          copied_from?: string | null
          created_at?: string
          day: string
          deleted_at?: string | null
          food_id?: string | null
          food_snapshot: Json
          id: string
          linked_plan_id?: string | null
          owner_id: string
          plan_entry_id?: string | null
          portion_grams: number
          revision?: number
          slot: Database['public']['Enums']['pohudel_meal_slot']
          updated_at?: string
        }
        Update: {
          change_seq?: number
          copied_from?: string | null
          created_at?: string
          day?: string
          deleted_at?: string | null
          food_id?: string | null
          food_snapshot?: Json
          id?: string
          linked_plan_id?: string | null
          owner_id?: string
          plan_entry_id?: string | null
          portion_grams?: number
          revision?: number
          slot?: Database['public']['Enums']['pohudel_meal_slot']
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'diary_entries_owner_id_food_id_fkey'
            columns: ['owner_id', 'food_id']
            isOneToOne: false
            referencedRelation: 'food_records'
            referencedColumns: ['owner_id', 'id']
          },
          {
            foreignKeyName: 'diary_entries_owner_id_linked_plan_id_fkey'
            columns: ['owner_id', 'linked_plan_id']
            isOneToOne: false
            referencedRelation: 'planned_meals'
            referencedColumns: ['owner_id', 'id']
          },
        ]
      }
      food_records: {
        Row: {
          change_seq: number
          calories_per_100g: number
          carbohydrate_grams_per_100g: number
          created_at: string
          deleted_at: string | null
          fat_grams_per_100g: number
          favorite: boolean
          id: string
          last_used_at: string | null
          localized_name: Json | null
          name: string
          owner_id: string
          protein_grams_per_100g: number
          revision: number
          signature: string | null
          source: string
          updated_at: string
        }
        Insert: {
          change_seq?: number
          calories_per_100g: number
          carbohydrate_grams_per_100g: number
          created_at?: string
          deleted_at?: string | null
          fat_grams_per_100g: number
          favorite?: boolean
          id: string
          last_used_at?: string | null
          localized_name?: Json | null
          name: string
          owner_id: string
          protein_grams_per_100g: number
          revision?: number
          signature?: string | null
          source: string
          updated_at?: string
        }
        Update: {
          change_seq?: number
          calories_per_100g?: number
          carbohydrate_grams_per_100g?: number
          created_at?: string
          deleted_at?: string | null
          fat_grams_per_100g?: number
          favorite?: boolean
          id?: string
          last_used_at?: string | null
          localized_name?: Json | null
          name?: string
          owner_id?: string
          protein_grams_per_100g?: number
          revision?: number
          signature?: string | null
          source?: string
          updated_at?: string
        }
        Relationships: []
      }
      meal_plans: {
        Row: {
          change_seq: number
          created_at: string
          day: string
          deleted_at: string | null
          owner_id: string
          revision: number
          updated_at: string
        }
        Insert: {
          change_seq?: number
          created_at?: string
          day: string
          deleted_at?: string | null
          owner_id: string
          revision?: number
          updated_at?: string
        }
        Update: {
          change_seq?: number
          created_at?: string
          day?: string
          deleted_at?: string | null
          owner_id?: string
          revision?: number
          updated_at?: string
        }
        Relationships: []
      }
      nutrition_profiles: {
        Row: {
          change_seq: number
          activity: string
          age: number
          created_at: string
          deleted_at: string | null
          goal: string
          height_cm: number
          owner_id: string
          revision: number
          sex: string
          target_preference: string
          updated_at: string
          weekly_rate_kg: number
          weight_kg: number
        }
        Insert: {
          change_seq?: number
          activity: string
          age: number
          created_at?: string
          deleted_at?: string | null
          goal: string
          height_cm: number
          owner_id: string
          revision?: number
          sex: string
          target_preference: string
          updated_at?: string
          weekly_rate_kg: number
          weight_kg: number
        }
        Update: {
          change_seq?: number
          activity?: string
          age?: number
          created_at?: string
          deleted_at?: string | null
          goal?: string
          height_cm?: number
          owner_id?: string
          revision?: number
          sex?: string
          target_preference?: string
          updated_at?: string
          weekly_rate_kg?: number
          weight_kg?: number
        }
        Relationships: []
      }
      nutrition_targets: {
        Row: {
          change_seq: number
          bmr: number | null
          calories: number | null
          carbohydrate_grams: number | null
          created_at: string
          deleted_at: string | null
          fat_grams: number | null
          kind: string
          owner_id: string
          protein_grams: number | null
          rate_limited: boolean | null
          reason: string | null
          revision: number
          tdee: number | null
          updated_at: string
        }
        Insert: {
          change_seq?: number
          bmr?: number | null
          calories?: number | null
          carbohydrate_grams?: number | null
          created_at?: string
          deleted_at?: string | null
          fat_grams?: number | null
          kind: string
          owner_id: string
          protein_grams?: number | null
          rate_limited?: boolean | null
          reason?: string | null
          revision?: number
          tdee?: number | null
          updated_at?: string
        }
        Update: {
          change_seq?: number
          bmr?: number | null
          calories?: number | null
          carbohydrate_grams?: number | null
          created_at?: string
          deleted_at?: string | null
          fat_grams?: number | null
          kind?: string
          owner_id?: string
          protein_grams?: number | null
          rate_limited?: boolean | null
          reason?: string | null
          revision?: number
          tdee?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'nutrition_targets_owner_id_fkey1'
            columns: ['owner_id']
            isOneToOne: true
            referencedRelation: 'nutrition_profiles'
            referencedColumns: ['owner_id']
          },
        ]
      }
      planned_meals: {
        Row: {
          change_seq: number
          created_at: string
          day: string
          deleted_at: string | null
          id: string
          locked: boolean
          owner_id: string
          recipe_id: string | null
          recipe_key: string
          recipe_snapshot: Json
          revision: number
          servings: number
          slot: Database['public']['Enums']['pohudel_meal_slot']
          updated_at: string
        }
        Insert: {
          change_seq?: number
          created_at?: string
          day: string
          deleted_at?: string | null
          id: string
          locked?: boolean
          owner_id: string
          recipe_id?: string | null
          recipe_key: string
          recipe_snapshot: Json
          revision?: number
          servings: number
          slot: Database['public']['Enums']['pohudel_meal_slot']
          updated_at?: string
        }
        Update: {
          change_seq?: number
          created_at?: string
          day?: string
          deleted_at?: string | null
          id?: string
          locked?: boolean
          owner_id?: string
          recipe_id?: string | null
          recipe_key?: string
          recipe_snapshot?: Json
          revision?: number
          servings?: number
          slot?: Database['public']['Enums']['pohudel_meal_slot']
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'planned_meals_owner_id_day_fkey'
            columns: ['owner_id', 'day']
            isOneToOne: false
            referencedRelation: 'meal_plans'
            referencedColumns: ['owner_id', 'day']
          },
          {
            foreignKeyName: 'planned_meals_owner_id_recipe_id_fkey'
            columns: ['owner_id', 'recipe_id']
            isOneToOne: false
            referencedRelation: 'recipes'
            referencedColumns: ['owner_id', 'id']
          },
        ]
      }
      planner_preferences: {
        Row: {
          change_seq: number
          created_at: string
          deleted_at: string | null
          difficulty: string
          excluded: string[]
          owner_id: string
          preferred: string[]
          revision: number
          slots: Database['public']['Enums']['pohudel_meal_slot'][]
          updated_at: string
          variety: string
        }
        Insert: {
          change_seq?: number
          created_at?: string
          deleted_at?: string | null
          difficulty: string
          excluded?: string[]
          owner_id: string
          preferred?: string[]
          revision?: number
          slots: Database['public']['Enums']['pohudel_meal_slot'][]
          updated_at?: string
          variety: string
        }
        Update: {
          change_seq?: number
          created_at?: string
          deleted_at?: string | null
          difficulty?: string
          excluded?: string[]
          owner_id?: string
          preferred?: string[]
          revision?: number
          slots?: Database['public']['Enums']['pohudel_meal_slot'][]
          updated_at?: string
          variety?: string
        }
        Relationships: []
      }
      recipe_favorites: {
        Row: {
          change_seq: number
          created_at: string
          deleted_at: string | null
          owner_id: string
          recipe_id: string | null
          recipe_key: string
          revision: number
          updated_at: string
        }
        Insert: {
          change_seq?: number
          created_at?: string
          deleted_at?: string | null
          owner_id: string
          recipe_id?: string | null
          recipe_key: string
          revision?: number
          updated_at?: string
        }
        Update: {
          change_seq?: number
          created_at?: string
          deleted_at?: string | null
          owner_id?: string
          recipe_id?: string | null
          recipe_key?: string
          revision?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'recipe_favorites_owner_id_recipe_id_fkey'
            columns: ['owner_id', 'recipe_id']
            isOneToOne: false
            referencedRelation: 'recipes'
            referencedColumns: ['owner_id', 'id']
          },
        ]
      }
      recipe_ingredients: {
        Row: {
          change_seq: number
          amount: number
          created_at: string
          deleted_at: string | null
          name: Json
          owner_id: string
          position: number
          recipe_id: string
          revision: number
          unit: Database['public']['Enums']['pohudel_ingredient_unit']
          updated_at: string
        }
        Insert: {
          change_seq?: number
          amount: number
          created_at?: string
          deleted_at?: string | null
          name: Json
          owner_id: string
          position: number
          recipe_id: string
          revision?: number
          unit: Database['public']['Enums']['pohudel_ingredient_unit']
          updated_at?: string
        }
        Update: {
          change_seq?: number
          amount?: number
          created_at?: string
          deleted_at?: string | null
          name?: Json
          owner_id?: string
          position?: number
          recipe_id?: string
          revision?: number
          unit?: Database['public']['Enums']['pohudel_ingredient_unit']
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'recipe_ingredients_owner_id_recipe_id_fkey'
            columns: ['owner_id', 'recipe_id']
            isOneToOne: false
            referencedRelation: 'recipes'
            referencedColumns: ['owner_id', 'id']
          },
        ]
      }
      recipes: {
        Row: {
          change_seq: number
          calories_per_serving: number
          carbohydrate_grams_per_serving: number
          catalog_photo_id: string | null
          client_created_at: string | null
          created_at: string
          deleted_at: string | null
          description: Json
          difficulty: string | null
          fat_grams_per_serving: number
          grams_per_serving: number
          id: string
          minutes: number | null
          name: Json
          notes: Json
          owner_id: string
          private_photo_path: string | null
          protein_grams_per_serving: number
          revision: number
          servings: number
          slots: Database['public']['Enums']['pohudel_meal_slot'][]
          steps: Json
          tags: string[]
          updated_at: string
        }
        Insert: {
          change_seq?: number
          calories_per_serving: number
          carbohydrate_grams_per_serving: number
          catalog_photo_id?: string | null
          client_created_at?: string | null
          created_at?: string
          deleted_at?: string | null
          description: Json
          difficulty?: string | null
          fat_grams_per_serving: number
          grams_per_serving: number
          id: string
          minutes?: number | null
          name: Json
          notes?: Json
          owner_id: string
          private_photo_path?: string | null
          protein_grams_per_serving: number
          revision?: number
          servings: number
          slots: Database['public']['Enums']['pohudel_meal_slot'][]
          steps: Json
          tags?: string[]
          updated_at?: string
        }
        Update: {
          change_seq?: number
          calories_per_serving?: number
          carbohydrate_grams_per_serving?: number
          catalog_photo_id?: string | null
          client_created_at?: string | null
          created_at?: string
          deleted_at?: string | null
          description?: Json
          difficulty?: string | null
          fat_grams_per_serving?: number
          grams_per_serving?: number
          id?: string
          minutes?: number | null
          name?: Json
          notes?: Json
          owner_id?: string
          private_photo_path?: string | null
          protein_grams_per_serving?: number
          revision?: number
          servings?: number
          slots?: Database['public']['Enums']['pohudel_meal_slot'][]
          steps?: Json
          tags?: string[]
          updated_at?: string
        }
        Relationships: []
      }
      shopping_items: {
        Row: {
          change_seq: number
          amount: number
          checked: boolean
          created_at: string
          deleted_at: string | null
          id: string
          list_key: string
          name: Json
          owner_id: string
          revision: number
          unit: Database['public']['Enums']['pohudel_ingredient_unit']
          updated_at: string
        }
        Insert: {
          change_seq?: number
          amount: number
          checked?: boolean
          created_at?: string
          deleted_at?: string | null
          id: string
          list_key?: string
          name: Json
          owner_id: string
          revision?: number
          unit: Database['public']['Enums']['pohudel_ingredient_unit']
          updated_at?: string
        }
        Update: {
          change_seq?: number
          amount?: number
          checked?: boolean
          created_at?: string
          deleted_at?: string | null
          id?: string
          list_key?: string
          name?: Json
          owner_id?: string
          revision?: number
          unit?: Database['public']['Enums']['pohudel_ingredient_unit']
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'shopping_items_owner_id_list_key_fkey'
            columns: ['owner_id', 'list_key']
            isOneToOne: false
            referencedRelation: 'shopping_lists'
            referencedColumns: ['owner_id', 'list_key']
          },
        ]
      }
      shopping_lists: {
        Row: {
          change_seq: number
          created_at: string
          deleted_at: string | null
          list_key: string
          owner_id: string
          revision: number
          updated_at: string
        }
        Insert: {
          change_seq?: number
          created_at?: string
          deleted_at?: string | null
          list_key?: string
          owner_id: string
          revision?: number
          updated_at?: string
        }
        Update: {
          change_seq?: number
          created_at?: string
          deleted_at?: string | null
          list_key?: string
          owner_id?: string
          revision?: number
          updated_at?: string
        }
        Relationships: []
      }
      user_preferences: {
        Row: {
          goal_configuration: Json | null
          change_seq: number
          created_at: string
          deleted_at: string | null
          language: string | null
          owner_id: string
          revision: number
          updated_at: string
        }
        Insert: {
          change_seq?: number
          created_at?: string
          deleted_at?: string | null
          goal_configuration?: Json | null
          language?: string | null
          owner_id: string
          revision?: number
          updated_at?: string
        }
        Update: {
          goal_configuration?: Json | null
          change_seq?: number
          created_at?: string
          deleted_at?: string | null
          language?: string | null
          owner_id?: string
          revision?: number
          updated_at?: string
        }
        Relationships: []
      }
      weight_measurements: {
        Row: {
          change_seq: number
          created_at: string
          day: string
          deleted_at: string | null
          note: string | null
          owner_id: string
          revision: number
          updated_at: string
          weight_kg: number
        }
        Insert: {
          change_seq?: number
          created_at?: string
          day: string
          deleted_at?: string | null
          note?: string | null
          owner_id: string
          revision?: number
          updated_at?: string
          weight_kg: number
        }
        Update: {
          change_seq?: number
          created_at?: string
          day?: string
          deleted_at?: string | null
          note?: string | null
          owner_id?: string
          revision?: number
          updated_at?: string
          weight_kg?: number
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      pohudel_cloud_keys: {
        Args: { relation: string }
        Returns: string[] | null
      }
      pohudel_cloud_owner: { Args: { expected_owner: string }; Returns: string }
      pohudel_cloud_read: {
        Args: {
          expected_owner: string
          relation: string
          lookup?: Json
          after_key?: Json
          after_change?: string
          page_size?: number
          from_day?: string
          through_day?: string
          parent_key?: string
          include_deleted?: boolean
        }
        Returns: Json
      }
      pohudel_cloud_write: {
        Args: {
          expected_owner: string
          operations: Json
          ingredient_guard?: Json
        }
        Returns: Json
      }
      pohudel_cloud_settings: {
        Args: { expected_owner: string }
        Returns: Json
      }
      pohudel_log_planned_meal: {
        Args: {
          expected_owner: string
          planned_id: string
          expected_revision: string
          diary_id: string
          snapshot: Json
          grams: number
        }
        Returns: Json
      }
      pohudel_cloud_logged_meals: {
        Args: { expected_owner: string; planned_ids: string[] }
        Returns: Json
      }
    }
    Enums: {
      pohudel_ingredient_unit:
        'g' | 'kg' | 'ml' | 'l' | 'piece' | 'tsp' | 'tbsp' | 'none'
      pohudel_meal_slot: 'breakfast' | 'lunch' | 'dinner' | 'snacks'
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] &
        DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] &
        DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema['CompositeTypes']
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      pohudel_ingredient_unit: [
        'g',
        'kg',
        'ml',
        'l',
        'piece',
        'tsp',
        'tbsp',
        'none',
      ],
      pohudel_meal_slot: ['breakfast', 'lunch', 'dinner', 'snacks'],
    },
  },
} as const
