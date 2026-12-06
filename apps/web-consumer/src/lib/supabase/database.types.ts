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
    PostgrestVersion: "14.5"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      admin_operator_events: {
        Row: {
          actor_user_id: string | null
          created_at: string
          detail: NonNullable<Json>
          id: number
          outcome: string
          place_id: string | null
          source: string
          verb: string
        }
        ComputedFields: never
        Insert: {
          actor_user_id?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          id?: never
          outcome: string
          place_id?: string | null
          source: string
          verb: string
        }
        Update: {
          actor_user_id?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          id?: never
          outcome?: string
          place_id?: string | null
          source?: string
          verb?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_operator_events_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_reset_history: {
        Row: {
          actor_email: string
          actor_user_id: string | null
          created_at: string
          id: number
          result: NonNullable<Json>
          storage_only: boolean
        }
        ComputedFields: never
        Insert: {
          actor_email: string
          actor_user_id?: string | null
          created_at?: string
          id?: never
          result?: NonNullable<Json>
          storage_only?: boolean
        }
        Update: {
          actor_email?: string
          actor_user_id?: string | null
          created_at?: string
          id?: never
          result?: NonNullable<Json>
          storage_only?: boolean
        }
        Relationships: []
      }
      admin_reset_preserve: {
        Row: {
          reason: string
          table_name: string
        }
        ComputedFields: never
        Insert: {
          reason: string
          table_name: string
        }
        Update: {
          reason?: string
          table_name?: string
        }
        Relationships: []
      }
      app_config: {
        Row: {
          agents_config: NonNullable<Json>
          discovery_config: NonNullable<Json>
          enrichment_config: NonNullable<Json>
          enrichment_triggers: Json | null
          feature_flags: NonNullable<Json>
          id: number
          memo_config: NonNullable<Json>
          models_config: NonNullable<Json>
          money_config: NonNullable<Json>
          notifications_config: NonNullable<Json>
          reservations_config: NonNullable<Json>
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          agents_config?: NonNullable<Json>
          discovery_config?: NonNullable<Json>
          enrichment_config?: NonNullable<Json>
          enrichment_triggers?: Json | null
          feature_flags?: NonNullable<Json>
          id?: number
          memo_config?: NonNullable<Json>
          models_config?: NonNullable<Json>
          money_config?: NonNullable<Json>
          notifications_config?: NonNullable<Json>
          reservations_config?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          agents_config?: NonNullable<Json>
          discovery_config?: NonNullable<Json>
          enrichment_config?: NonNullable<Json>
          enrichment_triggers?: Json | null
          feature_flags?: NonNullable<Json>
          id?: number
          memo_config?: NonNullable<Json>
          models_config?: NonNullable<Json>
          money_config?: NonNullable<Json>
          notifications_config?: NonNullable<Json>
          reservations_config?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      app_feedback: {
        Row: {
          consumer_id: string
          created_at: string
          id: string
          note: string
        }
        ComputedFields: never
        Insert: {
          consumer_id: string
          created_at?: string
          id?: string
          note: string
        }
        Update: {
          consumer_id?: string
          created_at?: string
          id?: string
          note?: string
        }
        Relationships: [
          {
            foreignKeyName: "app_feedback_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
        ]
      }
      app_limit_hits: {
        Row: {
          at: string
          id: number
          key: string
          subject: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          id?: never
          key: string
          subject: string
        }
        Update: {
          at?: string
          id?: never
          key?: string
          subject?: string
        }
        Relationships: []
      }
      app_limit_takes: {
        Row: {
          at: string
          id: number
          key: string
          ref: string | null
          subject: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          id?: never
          key: string
          ref?: string | null
          subject: string
        }
        Update: {
          at?: string
          id?: never
          key?: string
          ref?: string | null
          subject?: string
        }
        Relationships: []
      }
      app_limits: {
        Row: {
          enabled: boolean
          key: string
          max: number
          updated_at: string
          window_seconds: number
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          key: string
          max: number
          updated_at?: string
          window_seconds: number
        }
        Update: {
          enabled?: boolean
          key?: string
          max?: number
          updated_at?: string
          window_seconds?: number
        }
        Relationships: []
      }
      business_search_attempts: {
        Row: {
          account_id: string
          at: string
          id: number
        }
        ComputedFields: never
        Insert: {
          account_id: string
          at?: string
          id?: never
        }
        Update: {
          account_id?: string
          at?: string
          id?: never
        }
        Relationships: []
      }
      cashback_defaults: {
        Row: {
          big_bonus_bps: number
          big_price_mult: number
          id: boolean
          medium_bonus_bps: number
          medium_price_mult: number
          preview_order: string[]
          returning_bps: number
          small_bonus_bps: number
          small_price_mult: number
          updated_at: string
          updated_by: string | null
          voucher_base_cents: NonNullable<Json>
          voucher_fee_bps: number
          voucher_fee_max_bps: number
          voucher_fee_min_bps: number
          welcome_bonus_bps: number
          welcome_bps: number
          welcome_price_mult: number
        }
        ComputedFields: never
        Insert: {
          big_bonus_bps?: number
          big_price_mult?: number
          id?: boolean
          medium_bonus_bps?: number
          medium_price_mult?: number
          preview_order?: string[]
          returning_bps?: number
          small_bonus_bps?: number
          small_price_mult?: number
          updated_at?: string
          updated_by?: string | null
          voucher_base_cents?: NonNullable<Json>
          voucher_fee_bps?: number
          voucher_fee_max_bps?: number
          voucher_fee_min_bps?: number
          welcome_bonus_bps?: number
          welcome_bps?: number
          welcome_price_mult?: number
        }
        Update: {
          big_bonus_bps?: number
          big_price_mult?: number
          id?: boolean
          medium_bonus_bps?: number
          medium_price_mult?: number
          preview_order?: string[]
          returning_bps?: number
          small_bonus_bps?: number
          small_price_mult?: number
          updated_at?: string
          updated_by?: string | null
          voucher_base_cents?: NonNullable<Json>
          voucher_fee_bps?: number
          voucher_fee_max_bps?: number
          voucher_fee_min_bps?: number
          welcome_bonus_bps?: number
          welcome_bps?: number
          welcome_price_mult?: number
        }
        Relationships: []
      }
      cashback_defaults_history: {
        Row: {
          changed_at: string
          changed_by: string | null
          id: number
          new_row: NonNullable<Json>
          old_row: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          id?: never
          new_row: NonNullable<Json>
          old_row: NonNullable<Json>
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          id?: never
          new_row?: NonNullable<Json>
          old_row?: NonNullable<Json>
        }
        Relationships: []
      }
      catalog_membership: {
        Row: {
          enabled: boolean
          slug: string
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          slug: string
        }
        Update: {
          enabled?: boolean
          slug?: string
        }
        Relationships: []
      }
      consumer_analytics_events: {
        Row: {
          consumer_id: string | null
          created_at: string
          event: string
          id: string
          payload: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          consumer_id?: string | null
          created_at?: string
          event: string
          id?: string
          payload?: NonNullable<Json>
        }
        Update: {
          consumer_id?: string | null
          created_at?: string
          event?: string
          id?: string
          payload?: NonNullable<Json>
        }
        Relationships: []
      }
      consumer_bill_closures: {
        Row: {
          consumer_id: string
          created_at: string
          id: string
          place_id: string
        }
        ComputedFields: never
        Insert: {
          consumer_id: string
          created_at?: string
          id?: string
          place_id: string
        }
        Update: {
          consumer_id?: string
          created_at?: string
          id?: string
          place_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "consumer_bill_closures_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consumer_bill_closures_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      consumer_calendar_feeds: {
        Row: {
          calendar: string
          consumer_id: string
          created_at: string
          last_read_at: string | null
          off: boolean
          token: string
        }
        ComputedFields: never
        Insert: {
          calendar: string
          consumer_id: string
          created_at?: string
          last_read_at?: string | null
          off?: boolean
          token: string
        }
        Update: {
          calendar?: string
          consumer_id?: string
          created_at?: string
          last_read_at?: string | null
          off?: boolean
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "consumer_calendar_feeds_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
        ]
      }
      consumer_instagram: {
        Row: {
          consumer_id: string
          instagram_followers_count: number | null
          instagram_followers_emulated: number | null
          instagram_handle: string | null
          instagram_handle_shown: boolean | null
          instagram_photo_asked_at: string | null
          instagram_proved_at: string | null
          instagram_synced_at: string | null
          instagram_verified_at: string | null
          use_instagram_photo: boolean
        }
        ComputedFields: never
        Insert: {
          consumer_id: string
          instagram_followers_count?: number | null
          instagram_followers_emulated?: number | null
          instagram_handle?: string | null
          instagram_handle_shown?: boolean | null
          instagram_photo_asked_at?: string | null
          instagram_proved_at?: string | null
          instagram_synced_at?: string | null
          instagram_verified_at?: string | null
          use_instagram_photo?: boolean
        }
        Update: {
          consumer_id?: string
          instagram_followers_count?: number | null
          instagram_followers_emulated?: number | null
          instagram_handle?: string | null
          instagram_handle_shown?: boolean | null
          instagram_photo_asked_at?: string | null
          instagram_proved_at?: string | null
          instagram_synced_at?: string | null
          instagram_verified_at?: string | null
          use_instagram_photo?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "consumer_instagram_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: true
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
        ]
      }
      consumer_instagram_claims: {
        Row: {
          checked_at: string | null
          code: string
          consumer_id: string
          created_at: string
          failed_reason: string | null
          handle: string
        }
        ComputedFields: never
        Insert: {
          checked_at?: string | null
          code: string
          consumer_id: string
          created_at?: string
          failed_reason?: string | null
          handle: string
        }
        Update: {
          checked_at?: string | null
          code?: string
          consumer_id?: string
          created_at?: string
          failed_reason?: string | null
          handle?: string
        }
        Relationships: [
          {
            foreignKeyName: "consumer_instagram_claims_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: true
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
        ]
      }
      consumer_notifications: {
        Row: {
          consumer_id: string
          created_at: string
          id: string
          kind: string
          payload: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          consumer_id: string
          created_at?: string
          id?: string
          kind: string
          payload?: NonNullable<Json>
        }
        Update: {
          consumer_id?: string
          created_at?: string
          id?: string
          kind?: string
          payload?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "consumer_notifications_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
        ]
      }
      consumer_push_sends: {
        Row: {
          attempts: number
          claimed_at: string | null
          event_type: string | null
          id: string
          notification_id: string | null
          outcome: string | null
          reservation_id: string | null
          sent_at: string | null
          subject_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claimed_at?: string | null
          event_type?: string | null
          id?: string
          notification_id?: string | null
          outcome?: string | null
          reservation_id?: string | null
          sent_at?: string | null
          subject_id?: string | null
        }
        Update: {
          attempts?: number
          claimed_at?: string | null
          event_type?: string | null
          id?: string
          notification_id?: string | null
          outcome?: string | null
          reservation_id?: string | null
          sent_at?: string | null
          subject_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "consumer_push_sends_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "consumer_notifications"
            referencedColumns: ["id"]
          },
        ]
      }
      consumer_push_tokens: {
        Row: {
          consumer_id: string
          install_id: string
          locale: string | null
          token: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          consumer_id: string
          install_id: string
          locale?: string | null
          token: string
          updated_at?: string
        }
        Update: {
          consumer_id?: string
          install_id?: string
          locale?: string | null
          token?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "consumer_push_tokens_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
        ]
      }
      consumer_stripe_customers: {
        Row: {
          consumer_id: string
          created_at: string
          livemode: boolean
          stripe_customer: string
        }
        ComputedFields: never
        Insert: {
          consumer_id: string
          created_at?: string
          livemode?: boolean
          stripe_customer: string
        }
        Update: {
          consumer_id?: string
          created_at?: string
          livemode?: boolean
          stripe_customer?: string
        }
        Relationships: [
          {
            foreignKeyName: "consumer_stripe_customers_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
        ]
      }
      consumer_suspensions: {
        Row: {
          closures: number
          consumer_id: string
          id: string
          place_id: string | null
          reinstated_at: string | null
          reinstated_by: string | null
          suspended_at: string
        }
        ComputedFields: never
        Insert: {
          closures: number
          consumer_id: string
          id?: string
          place_id?: string | null
          reinstated_at?: string | null
          reinstated_by?: string | null
          suspended_at?: string
        }
        Update: {
          closures?: number
          consumer_id?: string
          id?: string
          place_id?: string | null
          reinstated_at?: string | null
          reinstated_by?: string | null
          suspended_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "consumer_suspensions_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consumer_suspensions_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      consumers: {
        Row: {
          avatar_key: string | null
          avatar_url: string | null
          birth_year: number | null
          birthday: string | null
          code: string | null
          created_at: string
          deleted_at: string | null
          first_name: string | null
          full_name: string | null
          id: string
          is_test_guest: boolean
          last_name: string | null
          locale: string | null
          pay_method: string | null
          phone: string | null
          plan: string
          plan_cancel_at_period_end: boolean
          plan_livemode: boolean | null
          plan_paid_until: string | null
          plan_stripe_subscription: string | null
          reservation_cap_override: number | null
          sex: string | null
          social_private: boolean
          consumer_social_level: string | null
          place_activity_visible: boolean | null
          place_like_shown: boolean | null
          place_shown_handle: string | null
        }
        ComputedFields:
          | "consumer_social_level"
          | "place_activity_visible"
          | "place_like_shown"
          | "place_shown_handle"
        Insert: {
          avatar_key?: string | null
          avatar_url?: string | null
          birth_year?: number | null
          birthday?: string | null
          code?: string | null
          created_at?: string
          deleted_at?: string | null
          first_name?: string | null
          full_name?: string | null
          id: string
          is_test_guest?: boolean
          last_name?: string | null
          locale?: string | null
          pay_method?: string | null
          phone?: string | null
          plan?: string
          plan_cancel_at_period_end?: boolean
          plan_livemode?: boolean | null
          plan_paid_until?: string | null
          plan_stripe_subscription?: string | null
          reservation_cap_override?: number | null
          sex?: string | null
          social_private?: boolean
        }
        Update: {
          avatar_key?: string | null
          avatar_url?: string | null
          birth_year?: number | null
          birthday?: string | null
          code?: string | null
          created_at?: string
          deleted_at?: string | null
          first_name?: string | null
          full_name?: string | null
          id?: string
          is_test_guest?: boolean
          last_name?: string | null
          locale?: string | null
          pay_method?: string | null
          phone?: string | null
          plan?: string
          plan_cancel_at_period_end?: boolean
          plan_livemode?: boolean | null
          plan_paid_until?: string | null
          plan_stripe_subscription?: string | null
          reservation_cap_override?: number | null
          sex?: string | null
          social_private?: boolean
        }
        Relationships: []
      }
      credit_account_terms: {
        Row: {
          created_at: string
          created_by: string
          seq: number
          sha256: string
          text: string
          version: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          seq?: never
          sha256: string
          text: string
          version: string
        }
        Update: {
          created_at?: string
          created_by?: string
          seq?: never
          sha256?: string
          text?: string
          version?: string
        }
        Relationships: []
      }
      credit_limit_defaults: {
        Row: {
          currency: string
          limit_cents: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          currency: string
          limit_cents: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          currency?: string
          limit_cents?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      credit_terms: {
        Row: {
          created_at: string
          sha256: string
          text: string
          version: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          sha256: string
          text: string
          version: string
        }
        Update: {
          created_at?: string
          sha256?: string
          text?: string
          version?: string
        }
        Relationships: []
      }
      fx_daily_rates: {
        Row: {
          base: string
          fetched_at: string
          quote: string
          rate: number
          rate_date: string
          source: string
        }
        ComputedFields: never
        Insert: {
          base?: string
          fetched_at?: string
          quote: string
          rate: number
          rate_date: string
          source: string
        }
        Update: {
          base?: string
          fetched_at?: string
          quote?: string
          rate?: number
          rate_date?: string
          source?: string
        }
        Relationships: []
      }
      google_review_observations: {
        Row: {
          google_place_id: string
          observed_at: string
          place_id: string
          review_count: number
          stars: number | null
        }
        ComputedFields: never
        Insert: {
          google_place_id: string
          observed_at: string
          place_id: string
          review_count: number
          stars?: number | null
        }
        Update: {
          google_place_id?: string
          observed_at?: string
          place_id?: string
          review_count?: number
          stars?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "google_review_observations_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_cards_contracts: {
        Row: {
          created_at: string
          currency: string | null
          end_reason: string | null
          ended_at: string | null
          ended_by: string | null
          id: string
          ip: string | null
          place_id: string
          signed_at: string
          signed_by: string
          signed_by_email: string | null
          signer_role: string
          terms_version: string
          text_sha256: string
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          currency?: string | null
          end_reason?: string | null
          ended_at?: string | null
          ended_by?: string | null
          id?: string
          ip?: string | null
          place_id: string
          signed_at?: string
          signed_by: string
          signed_by_email?: string | null
          signer_role: string
          terms_version: string
          text_sha256: string
          user_agent?: string | null
        }
        Update: {
          created_at?: string
          currency?: string | null
          end_reason?: string | null
          ended_at?: string | null
          ended_by?: string | null
          id?: string
          ip?: string | null
          place_id?: string
          signed_at?: string
          signed_by?: string
          signed_by_email?: string | null
          signer_role?: string
          terms_version?: string
          text_sha256?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_cards_contracts_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      meta_instagram_token: {
        Row: {
          access_token: string | null
          expires_at: string | null
          id: boolean
          refreshed_at: string
        }
        ComputedFields: never
        Insert: {
          access_token?: string | null
          expires_at?: string | null
          id?: boolean
          refreshed_at?: string
        }
        Update: {
          access_token?: string | null
          expires_at?: string | null
          id?: boolean
          refreshed_at?: string
        }
        Relationships: []
      }
      partner_codes: {
        Row: {
          code: string
          created_at: string
          deactivated_at: string | null
          deactivated_by: string | null
          expires_at: string
          id: string
          partner_id: string
          renewed_at: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          deactivated_at?: string | null
          deactivated_by?: string | null
          expires_at: string
          id?: string
          partner_id: string
          renewed_at?: string | null
        }
        Update: {
          code?: string
          created_at?: string
          deactivated_at?: string | null
          deactivated_by?: string | null
          expires_at?: string
          id?: string
          partner_id?: string
          renewed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "partner_codes_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "partners"
            referencedColumns: ["id"]
          },
        ]
      }
      partner_commissions: {
        Row: {
          amount_paid_cents: number
          code: string
          commission_cents: number
          created_at: string
          currency: string
          id: string
          livemode: boolean
          netted_cents: number | null
          netted_from: Json | null
          owed_back_cents: number
          partner_id: string
          purchase_id: string
          purchase_kind: string
          recovered_cents: number
          reversed_at: string | null
          reversed_cents: number
          status: string
          stripe_charge_id: string | null
          stripe_transfer_id: string | null
          take_back_open_since: string | null
          taken_back_cents: number
          transferred_at: string | null
          updated_at: string
          working_until: string | null
        }
        ComputedFields: never
        Insert: {
          amount_paid_cents: number
          code: string
          commission_cents: number
          created_at?: string
          currency: string
          id?: string
          livemode?: boolean
          netted_cents?: number | null
          netted_from?: Json | null
          owed_back_cents?: number
          partner_id: string
          purchase_id: string
          purchase_kind: string
          recovered_cents?: number
          reversed_at?: string | null
          reversed_cents?: number
          status?: string
          stripe_charge_id?: string | null
          stripe_transfer_id?: string | null
          take_back_open_since?: string | null
          taken_back_cents?: number
          transferred_at?: string | null
          updated_at?: string
          working_until?: string | null
        }
        Update: {
          amount_paid_cents?: number
          code?: string
          commission_cents?: number
          created_at?: string
          currency?: string
          id?: string
          livemode?: boolean
          netted_cents?: number | null
          netted_from?: Json | null
          owed_back_cents?: number
          partner_id?: string
          purchase_id?: string
          purchase_kind?: string
          recovered_cents?: number
          reversed_at?: string | null
          reversed_cents?: number
          status?: string
          stripe_charge_id?: string | null
          stripe_transfer_id?: string | null
          take_back_open_since?: string | null
          taken_back_cents?: number
          transferred_at?: string | null
          updated_at?: string
          working_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "partner_commissions_partner_code_fkey"
            columns: ["partner_id", "code"]
            isOneToOne: false
            referencedRelation: "partner_codes"
            referencedColumns: ["partner_id", "code"]
          },
        ]
      }
      partners: {
        Row: {
          consumer_id: string | null
          created_at: string
          deactivated_at: string | null
          id: string
          payouts_ready: boolean
          stripe_account_id: string | null
          stripe_livemode: boolean
        }
        ComputedFields: never
        Insert: {
          consumer_id?: string | null
          created_at?: string
          deactivated_at?: string | null
          id?: string
          payouts_ready?: boolean
          stripe_account_id?: string | null
          stripe_livemode?: boolean
        }
        Update: {
          consumer_id?: string | null
          created_at?: string
          deactivated_at?: string | null
          id?: string
          payouts_ready?: boolean
          stripe_account_id?: string | null
          stripe_livemode?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "partners_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: true
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
        ]
      }
      pay_bills: {
        Row: {
          bill_cents: number | null
          cancel_note: string | null
          cancel_reason: string | null
          card_cents: number | null
          cash_cents: number | null
          cashback_bps: number | null
          cashback_line: string | null
          channel_key: string
          charging_at: string | null
          code_tries: number
          confirmed_key_hash: string | null
          consumer_id: string
          created_at: string
          credit_cents: number | null
          currency: string
          deadline_at: string
          end_reason: string | null
          ended_by: string | null
          ending_at: string | null
          expires_at: string
          guest_away_until: string | null
          guest_label: string | null
          guest_seen_at: string | null
          held_at: string | null
          id: string
          left_by: string | null
          livemode: boolean
          needs_review_at: string | null
          not_mine: boolean
          paid_at: string | null
          place_id: string
          prev_token_hash: string | null
          prev_token_until: string | null
          quote: Json | null
          received_at: string | null
          received_key_hash: string | null
          received_version: number | null
          staff_key_hash: string
          status: string
          tender: string | null
          ticket: string | null
          tip_cents: number
          token_hash: string | null
          took_cents: number | null
          updated_at: string
          version: number
          waiter_away_until: string | null
          waiter_code_id: string | null
          waiter_seen_at: string | null
        }
        ComputedFields: never
        Insert: {
          bill_cents?: number | null
          cancel_note?: string | null
          cancel_reason?: string | null
          card_cents?: number | null
          cash_cents?: number | null
          cashback_bps?: number | null
          cashback_line?: string | null
          channel_key?: string
          charging_at?: string | null
          code_tries?: number
          confirmed_key_hash?: string | null
          consumer_id: string
          created_at?: string
          credit_cents?: number | null
          currency: string
          deadline_at?: string
          end_reason?: string | null
          ended_by?: string | null
          ending_at?: string | null
          expires_at: string
          guest_away_until?: string | null
          guest_label?: string | null
          guest_seen_at?: string | null
          held_at?: string | null
          id?: string
          left_by?: string | null
          livemode: boolean
          needs_review_at?: string | null
          not_mine?: boolean
          paid_at?: string | null
          place_id: string
          prev_token_hash?: string | null
          prev_token_until?: string | null
          quote?: Json | null
          received_at?: string | null
          received_key_hash?: string | null
          received_version?: number | null
          staff_key_hash: string
          status?: string
          tender?: string | null
          ticket?: string | null
          tip_cents?: number
          token_hash?: string | null
          took_cents?: number | null
          updated_at?: string
          version?: number
          waiter_away_until?: string | null
          waiter_code_id?: string | null
          waiter_seen_at?: string | null
        }
        Update: {
          bill_cents?: number | null
          cancel_note?: string | null
          cancel_reason?: string | null
          card_cents?: number | null
          cash_cents?: number | null
          cashback_bps?: number | null
          cashback_line?: string | null
          channel_key?: string
          charging_at?: string | null
          code_tries?: number
          confirmed_key_hash?: string | null
          consumer_id?: string
          created_at?: string
          credit_cents?: number | null
          currency?: string
          deadline_at?: string
          end_reason?: string | null
          ended_by?: string | null
          ending_at?: string | null
          expires_at?: string
          guest_away_until?: string | null
          guest_label?: string | null
          guest_seen_at?: string | null
          held_at?: string | null
          id?: string
          left_by?: string | null
          livemode?: boolean
          needs_review_at?: string | null
          not_mine?: boolean
          paid_at?: string | null
          place_id?: string
          prev_token_hash?: string | null
          prev_token_until?: string | null
          quote?: Json | null
          received_at?: string | null
          received_key_hash?: string | null
          received_version?: number | null
          staff_key_hash?: string
          status?: string
          tender?: string | null
          ticket?: string | null
          tip_cents?: number
          token_hash?: string | null
          took_cents?: number | null
          updated_at?: string
          version?: number
          waiter_away_until?: string | null
          waiter_code_id?: string | null
          waiter_seen_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pay_bills_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pay_bills_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pay_bills_waiter_code_id_fkey"
            columns: ["waiter_code_id"]
            isOneToOne: false
            referencedRelation: "place_waiter_codes"
            referencedColumns: ["id"]
          },
        ]
      }
      pay_codes: {
        Row: {
          closed_at: string | null
          consumer_id: string
          draft_at: string | null
          draft_bill_cents: number | null
          draft_step: string | null
          draft_tip_cents: number | null
          expires_at: string
          place_id: string | null
          prev_token_hash: string | null
          prev_until: string | null
          scanned_at: string | null
          token_hash: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          consumer_id: string
          draft_at?: string | null
          draft_bill_cents?: number | null
          draft_step?: string | null
          draft_tip_cents?: number | null
          expires_at: string
          place_id?: string | null
          prev_token_hash?: string | null
          prev_until?: string | null
          scanned_at?: string | null
          token_hash: string
          updated_at?: string
        }
        Update: {
          closed_at?: string | null
          consumer_id?: string
          draft_at?: string | null
          draft_bill_cents?: number | null
          draft_step?: string | null
          draft_tip_cents?: number | null
          expires_at?: string
          place_id?: string | null
          prev_token_hash?: string | null
          prev_until?: string | null
          scanned_at?: string | null
          token_hash?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pay_codes_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: true
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pay_codes_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_activity: {
        Row: {
          consumer_id: string
          created_at: string
          kind: string
          lat: number | null
          lng: number | null
          place_id: string
          quiet: boolean
        }
        ComputedFields: never
        Insert: {
          consumer_id: string
          created_at?: string
          kind: string
          lat?: number | null
          lng?: number | null
          place_id: string
          quiet?: boolean
        }
        Update: {
          consumer_id?: string
          created_at?: string
          kind?: string
          lat?: number | null
          lng?: number | null
          place_id?: string
          quiet?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "place_activity_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_activity_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_cashback_settings: {
        Row: {
          place_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          place_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          place_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "place_cashback_settings_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: true
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_categories: {
        Row: {
          created_at: string
          label: string
          section: string
          slug: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          label: string
          section: string
          slug: string
          sort_order: number
        }
        Update: {
          created_at?: string
          label?: string
          section?: string
          slug?: string
          sort_order?: number
        }
        Relationships: []
      }
      place_charge_tries: {
        Row: {
          addr_hash: string
          id: number
          kind: string
          place_id: string | null
          tried_at: string
        }
        ComputedFields: never
        Insert: {
          addr_hash: string
          id?: never
          kind: string
          place_id?: string | null
          tried_at?: string
        }
        Update: {
          addr_hash?: string
          id?: never
          kind?: string
          place_id?: string | null
          tried_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_charge_tries_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_create_ip_hits: {
        Row: {
          count: number
          hour: string
          ip: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          hour: string
          ip: string
        }
        Update: {
          count?: number
          hour?: string
          ip?: string
        }
        Relationships: []
      }
      place_creation_attempts: {
        Row: {
          caller: string
          consumer_id: string
          created_at: string
          google_place_id: string
          id: number
        }
        ComputedFields: never
        Insert: {
          caller: string
          consumer_id: string
          created_at?: string
          google_place_id: string
          id?: never
        }
        Update: {
          caller?: string
          consumer_id?: string
          created_at?: string
          google_place_id?: string
          id?: never
        }
        Relationships: [
          {
            foreignKeyName: "place_creation_attempts_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
        ]
      }
      place_creation_payments: {
        Row: {
          amount_cents: number
          checkout_session_id: string | null
          claimed_at: string | null
          consumer_id: string | null
          create_attempts: number
          created_at: string
          currency: string
          discount_cents: number
          expires_at: string | null
          google_place_id: string
          id: string
          list_amount_cents: number | null
          livemode: boolean
          name: string | null
          paid_at: string | null
          partner_code: string | null
          payment_intent_id: string | null
          place_amount_cents: number | null
          place_id: string | null
          plan_amount_cents: number
          plan_grant_attempts: number
          plan_granted_at: string | null
          plan_refund_code: string | null
          plan_refund_id: string | null
          plan_refunded_at: string | null
          plan_status: string
          plan_tier: number
          refund_attempts: number
          refund_reason: string | null
          refunded_at: string | null
          status: string
          stripe_charge_id: string | null
          stripe_refund_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          checkout_session_id?: string | null
          claimed_at?: string | null
          consumer_id?: string | null
          create_attempts?: number
          created_at?: string
          currency?: string
          discount_cents?: number
          expires_at?: string | null
          google_place_id: string
          id?: string
          list_amount_cents?: number | null
          livemode: boolean
          name?: string | null
          paid_at?: string | null
          partner_code?: string | null
          payment_intent_id?: string | null
          place_amount_cents?: number | null
          place_id?: string | null
          plan_amount_cents?: number
          plan_grant_attempts?: number
          plan_granted_at?: string | null
          plan_refund_code?: string | null
          plan_refund_id?: string | null
          plan_refunded_at?: string | null
          plan_status?: string
          plan_tier?: number
          refund_attempts?: number
          refund_reason?: string | null
          refunded_at?: string | null
          status?: string
          stripe_charge_id?: string | null
          stripe_refund_id?: string | null
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          checkout_session_id?: string | null
          claimed_at?: string | null
          consumer_id?: string | null
          create_attempts?: number
          created_at?: string
          currency?: string
          discount_cents?: number
          expires_at?: string | null
          google_place_id?: string
          id?: string
          list_amount_cents?: number | null
          livemode?: boolean
          name?: string | null
          paid_at?: string | null
          partner_code?: string | null
          payment_intent_id?: string | null
          place_amount_cents?: number | null
          place_id?: string | null
          plan_amount_cents?: number
          plan_grant_attempts?: number
          plan_granted_at?: string | null
          plan_refund_code?: string | null
          plan_refund_id?: string | null
          plan_refunded_at?: string | null
          plan_status?: string
          plan_tier?: number
          refund_attempts?: number
          refund_reason?: string | null
          refunded_at?: string | null
          status?: string
          stripe_charge_id?: string | null
          stripe_refund_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_creation_payments_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_creation_payments_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_credit_lines: {
        Row: {
          created_at: string
          currency: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          decision_seen_at: string | null
          end_note: string | null
          ended_at: string | null
          ended_by: string | null
          fee_bps: number
          fee_max_bps: number
          fee_min_bps: number
          fx_date: string | null
          fx_rate: number | null
          fx_source: string
          id: string
          livemode: boolean
          local_cents: number
          place_id: string
          questionnaire: Json | null
          request_id: string
          signed_at: string
          signed_by: string | null
          signed_by_email: string | null
          status: string
          terms_version: string
          text_sha256: string
          usd_cents: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          currency: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          decision_seen_at?: string | null
          end_note?: string | null
          ended_at?: string | null
          ended_by?: string | null
          fee_bps: number
          fee_max_bps: number
          fee_min_bps: number
          fx_date?: string | null
          fx_rate?: number | null
          fx_source: string
          id?: string
          livemode: boolean
          local_cents: number
          place_id: string
          questionnaire?: Json | null
          request_id: string
          signed_at?: string
          signed_by?: string | null
          signed_by_email?: string | null
          status: string
          terms_version: string
          text_sha256: string
          usd_cents?: number | null
        }
        Update: {
          created_at?: string
          currency?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          decision_seen_at?: string | null
          end_note?: string | null
          ended_at?: string | null
          ended_by?: string | null
          fee_bps?: number
          fee_max_bps?: number
          fee_min_bps?: number
          fx_date?: string | null
          fx_rate?: number | null
          fx_source?: string
          id?: string
          livemode?: boolean
          local_cents?: number
          place_id?: string
          questionnaire?: Json | null
          request_id?: string
          signed_at?: string
          signed_by?: string | null
          signed_by_email?: string | null
          status?: string
          terms_version?: string
          text_sha256?: string
          usd_cents?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "place_credit_lines_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_credit_lines_terms_version_fkey"
            columns: ["terms_version"]
            isOneToOne: false
            referencedRelation: "credit_terms"
            referencedColumns: ["version"]
          },
        ]
      }
      place_enrichment: {
        Row: {
          embedding: string | null
          embedding_source_text: string | null
          enriched_at: string | null
          enrichment: NonNullable<Json>
          enrichment_sources: Json | null
          facebook_followers: number | null
          facebook_found: boolean
          instagram_followers_count: number | null
          instagram_found: boolean
          place_id: string
          source_sync: Json | null
          visiting_hours: Json | null
          visiting_hours_attempted_at: string | null
          visiting_weights: number[] | null
        }
        ComputedFields: never
        Insert: {
          embedding?: string | null
          embedding_source_text?: string | null
          enriched_at?: string | null
          enrichment?: NonNullable<Json>
          enrichment_sources?: Json | null
          facebook_followers?: number | null
          facebook_found?: boolean
          instagram_followers_count?: number | null
          instagram_found?: boolean
          place_id: string
          source_sync?: Json | null
          visiting_hours?: Json | null
          visiting_hours_attempted_at?: string | null
          visiting_weights?: number[] | null
        }
        Update: {
          embedding?: string | null
          embedding_source_text?: string | null
          enriched_at?: string | null
          enrichment?: NonNullable<Json>
          enrichment_sources?: Json | null
          facebook_followers?: number | null
          facebook_found?: boolean
          instagram_followers_count?: number | null
          instagram_found?: boolean
          place_id?: string
          source_sync?: Json | null
          visiting_hours?: Json | null
          visiting_hours_attempted_at?: string | null
          visiting_weights?: number[] | null
        }
        Relationships: [
          {
            foreignKeyName: "place_enrichment_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: true
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_enrichment_events: {
        Row: {
          created_at: string
          detail: string | null
          id: string
          meta: NonNullable<Json>
          place_id: string
          state: string
          step: string
          step_name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: string | null
          id?: string
          meta?: NonNullable<Json>
          place_id: string
          state?: string
          step: string
          step_name: string
        }
        Update: {
          created_at?: string
          detail?: string | null
          id?: string
          meta?: NonNullable<Json>
          place_id?: string
          state?: string
          step?: string
          step_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_enrichment_events_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_enrichment_runs: {
        Row: {
          actor_user_id: string | null
          cost_charges: Json | null
          cost_usd: number | null
          end_reason: string | null
          ended_at: string | null
          entry_stage: string
          id: string
          meta: NonNullable<Json>
          outcome: string | null
          place_id: string
          seeded_by: string
          stage_reached: string | null
          started_at: string
          subprocesses: Json | null
          trigger_key: string
        }
        ComputedFields: never
        Insert: {
          actor_user_id?: string | null
          cost_charges?: Json | null
          cost_usd?: number | null
          end_reason?: string | null
          ended_at?: string | null
          entry_stage?: string
          id?: string
          meta?: NonNullable<Json>
          outcome?: string | null
          place_id: string
          seeded_by: string
          stage_reached?: string | null
          started_at?: string
          subprocesses?: Json | null
          trigger_key: string
        }
        Update: {
          actor_user_id?: string | null
          cost_charges?: Json | null
          cost_usd?: number | null
          end_reason?: string | null
          ended_at?: string | null
          entry_stage?: string
          id?: string
          meta?: NonNullable<Json>
          outcome?: string | null
          place_id?: string
          seeded_by?: string
          stage_reached?: string | null
          started_at?: string
          subprocesses?: Json | null
          trigger_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_enrichment_runs_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_events: {
        Row: {
          anonymous_id: string | null
          consumer_id: string | null
          created_at: string
          id: number
          kind: string
          place_id: string
        }
        ComputedFields: never
        Insert: {
          anonymous_id?: string | null
          consumer_id?: string | null
          created_at?: string
          id?: never
          kind: string
          place_id: string
        }
        Update: {
          anonymous_id?: string | null
          consumer_id?: string | null
          created_at?: string
          id?: never
          kind?: string
          place_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_events_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_events_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_families: {
        Row: {
          created_at: string
          emoji: string
          label: string
          slug: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          emoji: string
          label: string
          slug: string
          sort_order: number
        }
        Update: {
          created_at?: string
          emoji?: string
          label?: string
          slug?: string
          sort_order?: number
        }
        Relationships: []
      }
      place_foursquare: {
        Row: {
          foursquare_details: Json | null
          foursquare_details_at: string | null
          foursquare_place_id: string | null
          foursquare_popularity: number | null
          foursquare_popularity_at: string | null
          foursquare_url: string | null
          place_id: string
        }
        ComputedFields: never
        Insert: {
          foursquare_details?: Json | null
          foursquare_details_at?: string | null
          foursquare_place_id?: string | null
          foursquare_popularity?: number | null
          foursquare_popularity_at?: string | null
          foursquare_url?: string | null
          place_id: string
        }
        Update: {
          foursquare_details?: Json | null
          foursquare_details_at?: string | null
          foursquare_place_id?: string | null
          foursquare_popularity?: number | null
          foursquare_popularity_at?: string | null
          foursquare_url?: string | null
          place_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_foursquare_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: true
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_google: {
        Row: {
          google_address: Json | null
          google_found: boolean
          google_maps_url: string | null
          google_name: string | null
          google_place_id: string | null
          google_review_count: number | null
          google_reviews: Json | null
          google_source_types: NonNullable<Json>
          google_stars_overall: number | null
          google_tags: string[]
          google_types: NonNullable<Json>
          place_id: string
          popular_times: Json | null
        }
        ComputedFields: never
        Insert: {
          google_address?: Json | null
          google_found?: boolean
          google_maps_url?: string | null
          google_name?: string | null
          google_place_id?: string | null
          google_review_count?: number | null
          google_reviews?: Json | null
          google_source_types?: NonNullable<Json>
          google_stars_overall?: number | null
          google_tags?: string[]
          google_types?: NonNullable<Json>
          place_id: string
          popular_times?: Json | null
        }
        Update: {
          google_address?: Json | null
          google_found?: boolean
          google_maps_url?: string | null
          google_name?: string | null
          google_place_id?: string | null
          google_review_count?: number | null
          google_reviews?: Json | null
          google_source_types?: NonNullable<Json>
          google_stars_overall?: number | null
          google_tags?: string[]
          google_types?: NonNullable<Json>
          place_id?: string
          popular_times?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "place_google_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: true
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_invites: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          created_at: string
          email: string
          id: string
          invited_by: string | null
          place_id: string
          revoked_at: string | null
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          email: string
          id?: string
          invited_by?: string | null
          place_id: string
          revoked_at?: string | null
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          email?: string
          id?: string
          invited_by?: string | null
          place_id?: string
          revoked_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "place_invites_accepted_by_fkey"
            columns: ["accepted_by"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_invites_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_invites_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_like_counts: {
        Row: {
          likes: number
          place_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          likes?: number
          place_id: string
          updated_at?: string
        }
        Update: {
          likes?: number
          place_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_like_counts_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: true
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_like_preview: {
        Row: {
          consumer_ids: string[]
          liked_ats: string[]
          place_id: string
          refreshed_at: string
        }
        ComputedFields: never
        Insert: {
          consumer_ids?: string[]
          liked_ats?: string[]
          place_id: string
          refreshed_at?: string
        }
        Update: {
          consumer_ids?: string[]
          liked_ats?: string[]
          place_id?: string
          refreshed_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_like_preview_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: true
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_manual_premier: {
        Row: {
          created_at: string
          ended_by: string | null
          ends_at: string
          granted_by: string | null
          id: string
          place_id: string
          request_id: string | null
          source: string
          starts_at: string
          tier: number
          updated_at: string
          upgrade_request_id: string | null
          upgraded_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          ended_by?: string | null
          ends_at: string
          granted_by?: string | null
          id?: string
          place_id: string
          request_id?: string | null
          source?: string
          starts_at?: string
          tier: number
          updated_at?: string
          upgrade_request_id?: string | null
          upgraded_at?: string | null
        }
        Update: {
          created_at?: string
          ended_by?: string | null
          ends_at?: string
          granted_by?: string | null
          id?: string
          place_id?: string
          request_id?: string | null
          source?: string
          starts_at?: string
          tier?: number
          updated_at?: string
          upgrade_request_id?: string | null
          upgraded_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "place_manual_premier_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_media_assets: {
        Row: {
          analysis_text: string | null
          bytes: number | null
          caption: string | null
          created_at: string
          id: string
          last_error: string | null
          likes_count: number | null
          mime_type: string | null
          place_id: string
          public_url: string | null
          source: string
          source_metadata: Json | null
          source_url: string
          state: string
          storage_path: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          analysis_text?: string | null
          bytes?: number | null
          caption?: string | null
          created_at?: string
          id?: string
          last_error?: string | null
          likes_count?: number | null
          mime_type?: string | null
          place_id: string
          public_url?: string | null
          source: string
          source_metadata?: Json | null
          source_url: string
          state?: string
          storage_path?: string | null
          updated_at?: string
        }
        Update: {
          analysis_text?: string | null
          bytes?: number | null
          caption?: string | null
          created_at?: string
          id?: string
          last_error?: string | null
          likes_count?: number | null
          mime_type?: string | null
          place_id?: string
          public_url?: string | null
          source?: string
          source_metadata?: Json | null
          source_url?: string
          state?: string
          storage_path?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_media_assets_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_members: {
        Row: {
          consumer_id: string
          created_at: string
          expires_at: string
          id: string
          method: string
          note: string | null
          place_id: string
          revoked_at: string | null
          revoked_by: string | null
          role: string
          updated_at: string
          verified_at: string
        }
        ComputedFields: never
        Insert: {
          consumer_id: string
          created_at?: string
          expires_at?: string
          id?: string
          method: string
          note?: string | null
          place_id: string
          revoked_at?: string | null
          revoked_by?: string | null
          role?: string
          updated_at?: string
          verified_at?: string
        }
        Update: {
          consumer_id?: string
          created_at?: string
          expires_at?: string
          id?: string
          method?: string
          note?: string | null
          place_id?: string
          revoked_at?: string | null
          revoked_by?: string | null
          role?: string
          updated_at?: string
          verified_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_members_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_members_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_open_events: {
        Row: {
          caller: string
          code: string | null
          consumer_id: string | null
          created_at: string
          google_place_id: string
          id: number
          outcome: string
          place_id: string | null
        }
        ComputedFields: never
        Insert: {
          caller: string
          code?: string | null
          consumer_id?: string | null
          created_at?: string
          google_place_id: string
          id?: never
          outcome: string
          place_id?: string | null
        }
        Update: {
          caller?: string
          code?: string | null
          consumer_id?: string | null
          created_at?: string
          google_place_id?: string
          id?: never
          outcome?: string
          place_id?: string | null
        }
        Relationships: []
      }
      place_payment_accounts: {
        Row: {
          account_country: string | null
          apple_pay_domain_at: string | null
          charges_enabled: boolean
          created_at: string
          details_submitted: boolean
          disabled_reason: string | null
          google_pay_domain_at: string | null
          last_event_created: number | null
          livemode: boolean
          payouts_enabled: boolean
          place_id: string
          pm_domains_checked_at: string | null
          requirements_due: NonNullable<Json>
          stripe_account_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_country?: string | null
          apple_pay_domain_at?: string | null
          charges_enabled?: boolean
          created_at?: string
          details_submitted?: boolean
          disabled_reason?: string | null
          google_pay_domain_at?: string | null
          last_event_created?: number | null
          livemode?: boolean
          payouts_enabled?: boolean
          place_id: string
          pm_domains_checked_at?: string | null
          requirements_due?: NonNullable<Json>
          stripe_account_id: string
          updated_at?: string
        }
        Update: {
          account_country?: string | null
          apple_pay_domain_at?: string | null
          charges_enabled?: boolean
          created_at?: string
          details_submitted?: boolean
          disabled_reason?: string | null
          google_pay_domain_at?: string | null
          last_event_created?: number | null
          livemode?: boolean
          payouts_enabled?: boolean
          place_id?: string
          pm_domains_checked_at?: string | null
          requirements_due?: NonNullable<Json>
          stripe_account_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_payment_accounts_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: true
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_reports: {
        Row: {
          consumer_id: string
          created_at: string
          id: string
          note: string | null
          place_id: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          consumer_id: string
          created_at?: string
          id?: string
          note?: string | null
          place_id: string
          reason: string
        }
        Update: {
          consumer_id?: string
          created_at?: string
          id?: string
          note?: string | null
          place_id?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_reports_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_reports_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_requests: {
        Row: {
          consumer_id: string
          created_at: string
          place_id: string
        }
        ComputedFields: never
        Insert: {
          consumer_id: string
          created_at?: string
          place_id: string
        }
        Update: {
          consumer_id?: string
          created_at?: string
          place_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_requests_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_requests_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_reservation_notes: {
        Row: {
          calls: number
          last_conversation_id: string | null
          notes: string
          place_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          calls?: number
          last_conversation_id?: string | null
          notes?: string
          place_id: string
          updated_at?: string
        }
        Update: {
          calls?: number
          last_conversation_id?: string | null
          notes?: string
          place_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_reservation_notes_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: true
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_scan_epochs: {
        Row: {
          bumped_at: string
          bumped_by: string | null
          epoch: number
          place_id: string
        }
        ComputedFields: never
        Insert: {
          bumped_at?: string
          bumped_by?: string | null
          epoch?: number
          place_id: string
        }
        Update: {
          bumped_at?: string
          bumped_by?: string | null
          epoch?: number
          place_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_scan_epochs_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: true
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_settings: {
        Row: {
          admin_offers_at: string | null
          admin_offers_by: string | null
          admin_offers_note: string | null
          admin_pay_off: boolean
          admin_vouchers_off: boolean
          cash_payments: boolean
          guest_check: boolean
          loyalty_cards: boolean
          pay_cards: boolean
          payments_enabled: boolean
          place_id: string
          prepay_enabled: boolean
          prepayments: boolean
          reservation_channel: string | null
          reservation_target: string | null
          reservations_enabled: boolean
          stripe_payments: boolean
          updated_at: string
          updated_by: string | null
          voucher_1000: boolean
          voucher_200: boolean
          voucher_5000: boolean
          voucher_welcome: boolean
        }
        ComputedFields: never
        Insert: {
          admin_offers_at?: string | null
          admin_offers_by?: string | null
          admin_offers_note?: string | null
          admin_pay_off?: boolean
          admin_vouchers_off?: boolean
          cash_payments?: boolean
          guest_check?: boolean
          loyalty_cards?: boolean
          pay_cards?: boolean
          payments_enabled?: boolean
          place_id: string
          prepay_enabled?: boolean
          prepayments?: boolean
          reservation_channel?: string | null
          reservation_target?: string | null
          reservations_enabled?: boolean
          stripe_payments?: boolean
          updated_at?: string
          updated_by?: string | null
          voucher_1000?: boolean
          voucher_200?: boolean
          voucher_5000?: boolean
          voucher_welcome?: boolean
        }
        Update: {
          admin_offers_at?: string | null
          admin_offers_by?: string | null
          admin_offers_note?: string | null
          admin_pay_off?: boolean
          admin_vouchers_off?: boolean
          cash_payments?: boolean
          guest_check?: boolean
          loyalty_cards?: boolean
          pay_cards?: boolean
          payments_enabled?: boolean
          place_id?: string
          prepay_enabled?: boolean
          prepayments?: boolean
          reservation_channel?: string | null
          reservation_target?: string | null
          reservations_enabled?: boolean
          stripe_payments?: boolean
          updated_at?: string
          updated_by?: string | null
          voucher_1000?: boolean
          voucher_200?: boolean
          voucher_5000?: boolean
          voucher_welcome?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "place_settings_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: true
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_shares: {
        Row: {
          consumer_id: string
          place_id: string
          shared_at: string
        }
        ComputedFields: never
        Insert: {
          consumer_id: string
          place_id: string
          shared_at?: string
        }
        Update: {
          consumer_id?: string
          place_id?: string
          shared_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_shares_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_shares_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_tags: {
        Row: {
          created_at: string
          facet: string
          label_en: string
          label_es: string
          slug: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          facet: string
          label_en: string
          label_es: string
          slug: string
          sort_order: number
        }
        Update: {
          created_at?: string
          facet?: string
          label_en?: string
          label_es?: string
          slug?: string
          sort_order?: number
        }
        Relationships: []
      }
      place_verification_codes: {
        Row: {
          attempts: number
          code_hash: string
          consumer_id: string
          created_at: string
          expires_at: string
          place_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          code_hash: string
          consumer_id: string
          created_at?: string
          expires_at: string
          place_id: string
        }
        Update: {
          attempts?: number
          code_hash?: string
          consumer_id?: string
          created_at?: string
          expires_at?: string
          place_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_verification_codes_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_verification_codes_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_verification_requests: {
        Row: {
          consumer_id: string
          contact: string | null
          created_at: string
          decided_at: string | null
          decision_note: string | null
          id: string
          name: string
          note: string | null
          place_id: string
          reviewer_email: string | null
          role: string
          status: string
        }
        ComputedFields: never
        Insert: {
          consumer_id: string
          contact?: string | null
          created_at?: string
          decided_at?: string | null
          decision_note?: string | null
          id?: string
          name: string
          note?: string | null
          place_id: string
          reviewer_email?: string | null
          role: string
          status?: string
        }
        Update: {
          consumer_id?: string
          contact?: string | null
          created_at?: string
          decided_at?: string | null
          decision_note?: string | null
          id?: string
          name?: string
          note?: string | null
          place_id?: string
          reviewer_email?: string | null
          role?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_verification_requests_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_verification_requests_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_verification_sends: {
        Row: {
          channel: string
          consumer_id: string
          id: number
          place_id: string
          sent_at: string
        }
        ComputedFields: never
        Insert: {
          channel: string
          consumer_id: string
          id?: never
          place_id: string
          sent_at?: string
        }
        Update: {
          channel?: string
          consumer_id?: string
          id?: never
          place_id?: string
          sent_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_verification_sends_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_verification_sends_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_waiter_codes: {
        Row: {
          code_hash: string
          created_at: string
          created_by: string | null
          disabled_at: string | null
          id: string
          name: string
          place_id: string
        }
        ComputedFields: never
        Insert: {
          code_hash: string
          created_at?: string
          created_by?: string | null
          disabled_at?: string | null
          id?: string
          name: string
          place_id: string
        }
        Update: {
          code_hash?: string
          created_at?: string
          created_by?: string | null
          disabled_at?: string | null
          id?: string
          name?: string
          place_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_waiter_codes_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      places: {
        Row: {
          address: string | null
          boost_tier: number
          business_state_at: string | null
          business_status: string | null
          category: string | null
          category_label: string | null
          city: string | null
          closed_at: string | null
          closed_by: string | null
          closed_note: string | null
          closes_at: string | null
          content_status: Database["public"]["Enums"]["content_state"]
          created_at: string
          creation_payment_id: string | null
          credit_limit_cents: number | null
          currency: string
          description: string | null
          facebook_url: string | null
          family_keys: string[] | null
          hours: Json | null
          id: string
          instagram_url: string | null
          is_test_place: boolean
          lat: number | null
          lng: number | null
          menu_pdf_name: string | null
          menu_pdf_url: string | null
          menus: Json | null
          name: string
          opentable_url: string | null
          phone: string | null
          photos: string[]
          pitch: string | null
          price_level: number | null
          products: Json | null
          profile_photo: string | null
          request_count: number
          slug: string
          status: Database["public"]["Enums"]["place_state"]
          story: string | null
          tags: string[]
          timezone: string | null
          uber_eats_url: string | null
          updated_at: string
          website_url: string | null
          whatsapp_url: string | null
          zone: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          boost_tier?: number
          business_state_at?: string | null
          business_status?: string | null
          category?: string | null
          category_label?: string | null
          city?: string | null
          closed_at?: string | null
          closed_by?: string | null
          closed_note?: string | null
          closes_at?: string | null
          content_status?: Database["public"]["Enums"]["content_state"]
          created_at?: string
          creation_payment_id?: string | null
          credit_limit_cents?: number | null
          currency?: string
          description?: string | null
          facebook_url?: string | null
          family_keys?: string[] | null
          hours?: Json | null
          id?: string
          instagram_url?: string | null
          is_test_place?: boolean
          lat?: number | null
          lng?: number | null
          menu_pdf_name?: string | null
          menu_pdf_url?: string | null
          menus?: Json | null
          name: string
          opentable_url?: string | null
          phone?: string | null
          photos?: string[]
          pitch?: string | null
          price_level?: number | null
          products?: Json | null
          profile_photo?: string | null
          request_count?: number
          slug: string
          status?: Database["public"]["Enums"]["place_state"]
          story?: string | null
          tags?: string[]
          timezone?: string | null
          uber_eats_url?: string | null
          updated_at?: string
          website_url?: string | null
          whatsapp_url?: string | null
          zone?: string | null
        }
        Update: {
          address?: string | null
          boost_tier?: number
          business_state_at?: string | null
          business_status?: string | null
          category?: string | null
          category_label?: string | null
          city?: string | null
          closed_at?: string | null
          closed_by?: string | null
          closed_note?: string | null
          closes_at?: string | null
          content_status?: Database["public"]["Enums"]["content_state"]
          created_at?: string
          creation_payment_id?: string | null
          credit_limit_cents?: number | null
          currency?: string
          description?: string | null
          facebook_url?: string | null
          family_keys?: string[] | null
          hours?: Json | null
          id?: string
          instagram_url?: string | null
          is_test_place?: boolean
          lat?: number | null
          lng?: number | null
          menu_pdf_name?: string | null
          menu_pdf_url?: string | null
          menus?: Json | null
          name?: string
          opentable_url?: string | null
          phone?: string | null
          photos?: string[]
          pitch?: string | null
          price_level?: number | null
          products?: Json | null
          profile_photo?: string | null
          request_count?: number
          slug?: string
          status?: Database["public"]["Enums"]["place_state"]
          story?: string | null
          tags?: string[]
          timezone?: string | null
          uber_eats_url?: string | null
          updated_at?: string
          website_url?: string | null
          whatsapp_url?: string | null
          zone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "places_creation_payment_id_fkey"
            columns: ["creation_payment_id"]
            isOneToOne: false
            referencedRelation: "place_creation_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      premier_ad_counts: {
        Row: {
          impressions: number
          place_id: string
          taps: number
        }
        ComputedFields: never
        Insert: {
          impressions?: number
          place_id: string
          taps?: number
        }
        Update: {
          impressions?: number
          place_id?: string
          taps?: number
        }
        Relationships: [
          {
            foreignKeyName: "premier_ad_counts_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: true
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      premier_refill_purchases: {
        Row: {
          amount_cents: number
          consumer_id: string | null
          created_at: string
          currency: string
          days: number
          discount_cents: number
          ends_at: string | null
          id: string
          kind: string
          list_amount_cents: number | null
          livemode: boolean
          paid_at: string | null
          partner_code: string | null
          place_id: string
          refusal_code: string | null
          status: string
          stripe_checkout_session_id: string | null
          stripe_payment_intent_id: string | null
          tier: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          consumer_id?: string | null
          created_at?: string
          currency?: string
          days: number
          discount_cents?: number
          ends_at?: string | null
          id?: string
          kind?: string
          list_amount_cents?: number | null
          livemode?: boolean
          paid_at?: string | null
          partner_code?: string | null
          place_id: string
          refusal_code?: string | null
          status?: string
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          tier: number
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          consumer_id?: string | null
          created_at?: string
          currency?: string
          days?: number
          discount_cents?: number
          ends_at?: string | null
          id?: string
          kind?: string
          list_amount_cents?: number | null
          livemode?: boolean
          paid_at?: string | null
          partner_code?: string | null
          place_id?: string
          refusal_code?: string | null
          status?: string
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          tier?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "premier_refill_purchases_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "premier_refill_purchases_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      reservation_call_counters: {
        Row: {
          calls: number
          day: string
          place_id: string
        }
        ComputedFields: never
        Insert: {
          calls?: number
          day: string
          place_id: string
        }
        Update: {
          calls?: number
          day?: string
          place_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reservation_call_counters_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      reservation_calls: {
        Row: {
          attempts: number
          conversation_id: string | null
          kind: string
          last_at: string | null
          log: NonNullable<Json>
          next_at: string | null
          note: string | null
          planned: number
          reservation_id: string
          status: string
          subkind: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          conversation_id?: string | null
          kind: string
          last_at?: string | null
          log?: NonNullable<Json>
          next_at?: string | null
          note?: string | null
          planned?: number
          reservation_id: string
          status: string
          subkind?: string | null
          updated_at?: string
        }
        Update: {
          attempts?: number
          conversation_id?: string | null
          kind?: string
          last_at?: string | null
          log?: NonNullable<Json>
          next_at?: string | null
          note?: string | null
          planned?: number
          reservation_id?: string
          status?: string
          subkind?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reservation_calls_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
        ]
      }
      reservation_changes: {
        Row: {
          answered_at: string | null
          expires_at: string | null
          id: string
          note: string | null
          party_size: number | null
          proposed_at: string
          reservation_id: string
          reserved_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          answered_at?: string | null
          expires_at?: string | null
          id?: string
          note?: string | null
          party_size?: number | null
          proposed_at?: string
          reservation_id: string
          reserved_at?: string | null
          status: string
        }
        Update: {
          answered_at?: string | null
          expires_at?: string | null
          id?: string
          note?: string | null
          party_size?: number | null
          proposed_at?: string
          reservation_id?: string
          reserved_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "reservation_changes_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
        ]
      }
      reservations: {
        Row: {
          alternatives: NonNullable<Json>
          cancelled_at: string | null
          cancelled_by: string | null
          claimed_at: string | null
          confirm_notify: string
          confirmed_at: string | null
          confirmed_terms: string | null
          consumer_confirmed_at: string | null
          consumer_id: string
          consumer_notify: string
          consumer_phone: string | null
          created_at: string
          guest_first_name: string | null
          guest_last_name: string | null
          id: string
          is_test: boolean
          modification_of: string | null
          negotiation_rounds: number
          notes: string | null
          outage_retries: number
          outcome_note: string | null
          party_size: number
          place_id: string
          place_phone: string | null
          reference_code: string | null
          reported_time: string | null
          reported_verdict: string | null
          request_id: string | null
          reschedules_day: string | null
          reschedules_today: number
          reserved_at: string
          run_id: string | null
          seating: string
          status: Database["public"]["Enums"]["reservation_state"]
          time_window_minutes: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alternatives?: NonNullable<Json>
          cancelled_at?: string | null
          cancelled_by?: string | null
          claimed_at?: string | null
          confirm_notify?: string
          confirmed_at?: string | null
          confirmed_terms?: string | null
          consumer_confirmed_at?: string | null
          consumer_id: string
          consumer_notify?: string
          consumer_phone?: string | null
          created_at?: string
          guest_first_name?: string | null
          guest_last_name?: string | null
          id?: string
          is_test?: boolean
          modification_of?: string | null
          negotiation_rounds?: number
          notes?: string | null
          outage_retries?: number
          outcome_note?: string | null
          party_size: number
          place_id: string
          place_phone?: string | null
          reference_code?: string | null
          reported_time?: string | null
          reported_verdict?: string | null
          request_id?: string | null
          reschedules_day?: string | null
          reschedules_today?: number
          reserved_at: string
          run_id?: string | null
          seating?: string
          status?: Database["public"]["Enums"]["reservation_state"]
          time_window_minutes?: number
          updated_at?: string
        }
        Update: {
          alternatives?: NonNullable<Json>
          cancelled_at?: string | null
          cancelled_by?: string | null
          claimed_at?: string | null
          confirm_notify?: string
          confirmed_at?: string | null
          confirmed_terms?: string | null
          consumer_confirmed_at?: string | null
          consumer_id?: string
          consumer_notify?: string
          consumer_phone?: string | null
          created_at?: string
          guest_first_name?: string | null
          guest_last_name?: string | null
          id?: string
          is_test?: boolean
          modification_of?: string | null
          negotiation_rounds?: number
          notes?: string | null
          outage_retries?: number
          outcome_note?: string | null
          party_size?: number
          place_id?: string
          place_phone?: string | null
          reference_code?: string | null
          reported_time?: string | null
          reported_verdict?: string | null
          request_id?: string | null
          reschedules_day?: string | null
          reschedules_today?: number
          reserved_at?: string
          run_id?: string | null
          seating?: string
          status?: Database["public"]["Enums"]["reservation_state"]
          time_window_minutes?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reservations_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_locations: {
        Row: {
          consumer_id: string
          created_at: string
          custom_name: string | null
          formatted_address: string | null
          id: string
          lat: number
          legacy_name: string | null
          lng: number
          location_kind: string
          name_edited: boolean
          named_at: string | null
          needs_name: boolean
          ordered_at: string
          suggested_name: string | null
          unconfirmed: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          consumer_id: string
          created_at?: string
          custom_name?: string | null
          formatted_address?: string | null
          id: string
          lat: number
          legacy_name?: string | null
          lng: number
          location_kind?: string
          name_edited?: boolean
          named_at?: string | null
          needs_name?: boolean
          ordered_at?: string
          suggested_name?: string | null
          unconfirmed?: boolean
          updated_at?: string
        }
        Update: {
          consumer_id?: string
          created_at?: string
          custom_name?: string | null
          formatted_address?: string | null
          id?: string
          lat?: number
          legacy_name?: string | null
          lng?: number
          location_kind?: string
          name_edited?: boolean
          named_at?: string | null
          needs_name?: boolean
          ordered_at?: string
          suggested_name?: string | null
          unconfirmed?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_locations_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
        ]
      }
      share_codes: {
        Row: {
          code: string
          consumer_id: string
          created_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          consumer_id: string
          created_at?: string
        }
        Update: {
          code?: string
          consumer_id?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "share_codes_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: true
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
        ]
      }
      share_opens: {
        Row: {
          code: string
          id: number
          opened_at: string
          place_id: string | null
          visitor: string
        }
        ComputedFields: never
        Insert: {
          code: string
          id?: never
          opened_at?: string
          place_id?: string | null
          visitor: string
        }
        Update: {
          code?: string
          id?: never
          opened_at?: string
          place_id?: string | null
          visitor?: string
        }
        Relationships: [
          {
            foreignKeyName: "share_opens_code_fkey"
            columns: ["code"]
            isOneToOne: false
            referencedRelation: "share_codes"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "share_opens_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      share_signups: {
        Row: {
          consumer_id: string
          created_at: string
          opened_at: string | null
          place_id: string | null
          sharer_id: string
        }
        ComputedFields: never
        Insert: {
          consumer_id: string
          created_at?: string
          opened_at?: string | null
          place_id?: string | null
          sharer_id: string
        }
        Update: {
          consumer_id?: string
          created_at?: string
          opened_at?: string | null
          place_id?: string | null
          sharer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "share_signups_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: true
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "share_signups_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "share_signups_sharer_id_fkey"
            columns: ["sharer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
        ]
      }
      sign_in_hook_replays: {
        Row: {
          seen_at: string
          webhook_id: string
        }
        ComputedFields: never
        Insert: {
          seen_at?: string
          webhook_id: string
        }
        Update: {
          seen_at?: string
          webhook_id?: string
        }
        Relationships: []
      }
      sign_in_sms_deliveries: {
        Row: {
          country_code: string
          created_at: string
          error_code: string | null
          sender: string
          sid: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          country_code: string
          created_at?: string
          error_code?: string | null
          sender: string
          sid: string
          status?: string
          updated_at?: string
        }
        Update: {
          country_code?: string
          created_at?: string
          error_code?: string | null
          sender?: string
          sid?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      social_blocks: {
        Row: {
          blocked_id: string
          consumer_id: string
          created_at: string
        }
        ComputedFields: never
        Insert: {
          blocked_id: string
          consumer_id: string
          created_at?: string
        }
        Update: {
          blocked_id?: string
          consumer_id?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "social_blocks_blocked_id_fkey"
            columns: ["blocked_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_blocks_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
        ]
      }
      social_reports: {
        Row: {
          consumer_id: string
          created_at: string
          id: string
          note: string | null
          reason: string
          reported_id: string
        }
        ComputedFields: never
        Insert: {
          consumer_id: string
          created_at?: string
          id?: string
          note?: string | null
          reason: string
          reported_id: string
        }
        Update: {
          consumer_id?: string
          created_at?: string
          id?: string
          note?: string | null
          reason?: string
          reported_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "social_reports_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_reports_reported_id_fkey"
            columns: ["reported_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
        ]
      }
      stripe_connect_events: {
        Row: {
          account: string | null
          created: number
          id: string
          processed_at: string | null
          received_at: string
          type: string
        }
        ComputedFields: never
        Insert: {
          account?: string | null
          created: number
          id: string
          processed_at?: string | null
          received_at?: string
          type: string
        }
        Update: {
          account?: string | null
          created?: number
          id?: string
          processed_at?: string | null
          received_at?: string
          type?: string
        }
        Relationships: []
      }
      stripe_platform_events: {
        Row: {
          created: number
          id: string
          last_error: string | null
          processed_at: string | null
          received_at: string
          type: string
        }
        ComputedFields: never
        Insert: {
          created: number
          id: string
          last_error?: string | null
          processed_at?: string | null
          received_at?: string
          type: string
        }
        Update: {
          created?: number
          id?: string
          last_error?: string | null
          processed_at?: string | null
          received_at?: string
          type?: string
        }
        Relationships: []
      }
      super_admins: {
        Row: {
          added_by: string | null
          created_at: string
          email: string
          note: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          added_by?: string | null
          created_at?: string
          email: string
          note?: string | null
          user_id?: string | null
        }
        Update: {
          added_by?: string | null
          created_at?: string
          email?: string
          note?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      wallet_dispute_holds: {
        Row: {
          amount_cents: number
          closed_at: string | null
          consumer_id: string | null
          created_at: string
          currency: string
          id: string
          livemode: boolean
          place_id: string
          purchase_id: string
          status: string
          stripe_dispute_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          closed_at?: string | null
          consumer_id?: string | null
          created_at?: string
          currency: string
          id?: string
          livemode?: boolean
          place_id: string
          purchase_id: string
          status?: string
          stripe_dispute_id: string
        }
        Update: {
          amount_cents?: number
          closed_at?: string | null
          consumer_id?: string | null
          created_at?: string
          currency?: string
          id?: string
          livemode?: boolean
          place_id?: string
          purchase_id?: string
          status?: string
          stripe_dispute_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_dispute_holds_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_dispute_holds_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_dispute_holds_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "wallet_purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_entries: {
        Row: {
          amount_cents: number
          available_at: string
          bill_id: string | null
          consumer_id: string | null
          created_at: string
          currency: string
          gift_id: string | null
          id: string
          kind: string
          livemode: boolean
          payment_id: string | null
          place_id: string
          purchase_id: string | null
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          available_at?: string
          bill_id?: string | null
          consumer_id?: string | null
          created_at?: string
          currency: string
          gift_id?: string | null
          id?: string
          kind: string
          livemode?: boolean
          payment_id?: string | null
          place_id: string
          purchase_id?: string | null
          reason?: string | null
        }
        Update: {
          amount_cents?: number
          available_at?: string
          bill_id?: string | null
          consumer_id?: string | null
          created_at?: string
          currency?: string
          gift_id?: string | null
          id?: string
          kind?: string
          livemode?: boolean
          payment_id?: string | null
          place_id?: string
          purchase_id?: string | null
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "wallet_entries_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "pay_bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_entries_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_entries_gift_id_fkey"
            columns: ["gift_id"]
            isOneToOne: false
            referencedRelation: "wallet_gifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_entries_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "wallet_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_entries_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_entries_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "wallet_purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_entry_lines: {
        Row: {
          amount_cents: number
          created_at: string
          entry_id: string
          id: number
          line_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          entry_id: string
          id?: never
          line_id?: string | null
        }
        Update: {
          amount_cents?: number
          created_at?: string
          entry_id?: string
          id?: never
          line_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "wallet_entry_lines_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "wallet_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_entry_lines_line_id_fkey"
            columns: ["line_id"]
            isOneToOne: false
            referencedRelation: "place_credit_lines"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_gift_link_misses: {
        Row: {
          bucket: string
          id: number
          tried_at: string
        }
        ComputedFields: never
        Insert: {
          bucket: string
          id?: never
          tried_at?: string
        }
        Update: {
          bucket?: string
          id?: never
          tried_at?: string
        }
        Relationships: []
      }
      wallet_gifts: {
        Row: {
          amount_cents: number
          claimed_at: string | null
          code_hash: string | null
          created_at: string
          currency: string
          id: string
          livemode: boolean
          place_id: string
          recipient_id: string | null
          request_id: string
          sender_id: string | null
          status: string
          taken_back_at: string | null
          token_hash: string
          token_sealed: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          claimed_at?: string | null
          code_hash?: string | null
          created_at?: string
          currency: string
          id?: string
          livemode?: boolean
          place_id: string
          recipient_id?: string | null
          request_id: string
          sender_id?: string | null
          status?: string
          taken_back_at?: string | null
          token_hash: string
          token_sealed?: string | null
        }
        Update: {
          amount_cents?: number
          claimed_at?: string | null
          code_hash?: string | null
          created_at?: string
          currency?: string
          id?: string
          livemode?: boolean
          place_id?: string
          recipient_id?: string | null
          request_id?: string
          sender_id?: string | null
          status?: string
          taken_back_at?: string | null
          token_hash?: string
          token_sealed?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "wallet_gifts_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_gifts_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_gifts_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_loyalty_cards: {
        Row: {
          added_at: string
          consumer_id: string
          place_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          consumer_id: string
          place_id: string
        }
        Update: {
          added_at?: string
          consumer_id?: string
          place_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_loyalty_cards_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_loyalty_cards_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_money_issue_resolutions: {
        Row: {
          id: string
          note: string
          resolved_at: string
          resolved_by: string | null
          subject_id: string
          subject_kind: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          note: string
          resolved_at?: string
          resolved_by?: string | null
          subject_id: string
          subject_kind: string
        }
        Update: {
          id?: string
          note?: string
          resolved_at?: string
          resolved_by?: string | null
          subject_id?: string
          subject_kind?: string
        }
        Relationships: []
      }
      wallet_payments: {
        Row: {
          amount_cents: number
          application_fee_cents: number
          bill_id: string | null
          card_cents: number
          charge_amount_cents: number | null
          confirmed_by: string | null
          consumer_id: string | null
          created_at: string
          credit_cents: number
          credit_refunded_cents: number
          currency: string
          expires_at: string | null
          fee_collected: string
          fee_refunded_cents: number
          held_at: string | null
          hold_cancelled_at: string | null
          id: string
          livemode: boolean
          outside_cents: number
          paid_at: string | null
          part: string | null
          pay_source: string
          pay_with: string | null
          place_id: string
          proof_seen_at: string | null
          proof_token: string | null
          refunded_cents: number
          request_id: string | null
          settle_tries: number
          status: string
          stripe_account_id: string | null
          stripe_checkout_session_id: string | null
          stripe_error: string | null
          stripe_payment_intent_id: string | null
          ticket: string | null
          tip_cents: number
          tip_refunded_cents: number
          uncovered_cents: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          application_fee_cents?: number
          bill_id?: string | null
          card_cents?: number
          charge_amount_cents?: number | null
          confirmed_by?: string | null
          consumer_id?: string | null
          created_at?: string
          credit_cents?: number
          credit_refunded_cents?: number
          currency: string
          expires_at?: string | null
          fee_collected?: string
          fee_refunded_cents?: number
          held_at?: string | null
          hold_cancelled_at?: string | null
          id?: string
          livemode?: boolean
          outside_cents?: number
          paid_at?: string | null
          part?: string | null
          pay_source?: string
          pay_with?: string | null
          place_id: string
          proof_seen_at?: string | null
          proof_token?: string | null
          refunded_cents?: number
          request_id?: string | null
          settle_tries?: number
          status?: string
          stripe_account_id?: string | null
          stripe_checkout_session_id?: string | null
          stripe_error?: string | null
          stripe_payment_intent_id?: string | null
          ticket?: string | null
          tip_cents?: number
          tip_refunded_cents?: number
          uncovered_cents?: number
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          application_fee_cents?: number
          bill_id?: string | null
          card_cents?: number
          charge_amount_cents?: number | null
          confirmed_by?: string | null
          consumer_id?: string | null
          created_at?: string
          credit_cents?: number
          credit_refunded_cents?: number
          currency?: string
          expires_at?: string | null
          fee_collected?: string
          fee_refunded_cents?: number
          held_at?: string | null
          hold_cancelled_at?: string | null
          id?: string
          livemode?: boolean
          outside_cents?: number
          paid_at?: string | null
          part?: string | null
          pay_source?: string
          pay_with?: string | null
          place_id?: string
          proof_seen_at?: string | null
          proof_token?: string | null
          refunded_cents?: number
          request_id?: string | null
          settle_tries?: number
          status?: string
          stripe_account_id?: string | null
          stripe_checkout_session_id?: string | null
          stripe_error?: string | null
          stripe_payment_intent_id?: string | null
          ticket?: string | null
          tip_cents?: number
          tip_refunded_cents?: number
          uncovered_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_payments_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "pay_bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_payments_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_payments_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_purchases: {
        Row: {
          amount_cents: number
          application_fee_cents: number
          basket_lead_id: string | null
          bonus_cents: number
          consumer_id: string | null
          created_at: string
          currency: string
          dispute_status: string | null
          disputed_at: string | null
          fee_collected: string
          fee_refunded_cents: number
          id: string
          livemode: boolean
          origin: string | null
          paid_at: string | null
          pay_source: string
          pay_window_minutes: number | null
          pay_with: string | null
          place_id: string
          refunded_cents: number
          request_id: string | null
          settle_tries: number
          status: string
          stripe_account_id: string
          stripe_checkout_session_id: string | null
          stripe_error: string | null
          stripe_fee_cents: number | null
          stripe_fee_currency: string | null
          stripe_fee_payer: string | null
          stripe_payment_intent_id: string | null
          uncovered_cents: number
          updated_at: string
          voucher: string | null
          welcome_phone_hash: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          application_fee_cents?: number
          basket_lead_id?: string | null
          bonus_cents?: number
          consumer_id?: string | null
          created_at?: string
          currency: string
          dispute_status?: string | null
          disputed_at?: string | null
          fee_collected?: string
          fee_refunded_cents?: number
          id?: string
          livemode?: boolean
          origin?: string | null
          paid_at?: string | null
          pay_source?: string
          pay_window_minutes?: number | null
          pay_with?: string | null
          place_id: string
          refunded_cents?: number
          request_id?: string | null
          settle_tries?: number
          status?: string
          stripe_account_id: string
          stripe_checkout_session_id?: string | null
          stripe_error?: string | null
          stripe_fee_cents?: number | null
          stripe_fee_currency?: string | null
          stripe_fee_payer?: string | null
          stripe_payment_intent_id?: string | null
          uncovered_cents?: number
          updated_at?: string
          voucher?: string | null
          welcome_phone_hash?: string | null
        }
        Update: {
          amount_cents?: number
          application_fee_cents?: number
          basket_lead_id?: string | null
          bonus_cents?: number
          consumer_id?: string | null
          created_at?: string
          currency?: string
          dispute_status?: string | null
          disputed_at?: string | null
          fee_collected?: string
          fee_refunded_cents?: number
          id?: string
          livemode?: boolean
          origin?: string | null
          paid_at?: string | null
          pay_source?: string
          pay_window_minutes?: number | null
          pay_with?: string | null
          place_id?: string
          refunded_cents?: number
          request_id?: string | null
          settle_tries?: number
          status?: string
          stripe_account_id?: string
          stripe_checkout_session_id?: string | null
          stripe_error?: string | null
          stripe_fee_cents?: number | null
          stripe_fee_currency?: string | null
          stripe_fee_payer?: string | null
          stripe_payment_intent_id?: string | null
          uncovered_cents?: number
          updated_at?: string
          voucher?: string | null
          welcome_phone_hash?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "wallet_purchases_basket_lead_fk"
            columns: ["basket_lead_id"]
            isOneToOne: false
            referencedRelation: "wallet_purchases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_purchases_basket_payment_intent_fk"
            columns: ["basket_lead_id", "stripe_payment_intent_id"]
            isOneToOne: false
            referencedRelation: "wallet_purchases"
            referencedColumns: ["id", "stripe_payment_intent_id"]
          },
          {
            foreignKeyName: "wallet_purchases_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_purchases_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_reconcile_findings: {
        Row: {
          check_key: string
          detail: NonNullable<Json>
          first_seen_at: string
          id: string
          last_seen_at: string
          livemode: boolean | null
          subject_id: string
          subject_kind: string
        }
        ComputedFields: never
        Insert: {
          check_key: string
          detail?: NonNullable<Json>
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          livemode?: boolean | null
          subject_id: string
          subject_kind: string
        }
        Update: {
          check_key?: string
          detail?: NonNullable<Json>
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          livemode?: boolean | null
          subject_id?: string
          subject_kind?: string
        }
        Relationships: []
      }
      wallet_reconcile_runs: {
        Row: {
          check_key: string
          error: string | null
          found: number
          id: string
          ok: boolean
          ran_at: string
        }
        ComputedFields: never
        Insert: {
          check_key: string
          error?: string | null
          found?: number
          id?: string
          ok: boolean
          ran_at?: string
        }
        Update: {
          check_key?: string
          error?: string | null
          found?: number
          id?: string
          ok?: boolean
          ran_at?: string
        }
        Relationships: []
      }
      wallet_refund_attempts: {
        Row: {
          amount_cents: number
          created_at: string
          created_by: string | null
          error_code: string | null
          id: string
          payment_id: string | null
          purchase_id: string | null
          status: string
          stripe_refund_id: string | null
          target_refunded_cents: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          created_by?: string | null
          error_code?: string | null
          id?: string
          payment_id?: string | null
          purchase_id?: string | null
          status?: string
          stripe_refund_id?: string | null
          target_refunded_cents?: number | null
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          created_by?: string | null
          error_code?: string | null
          id?: string
          payment_id?: string | null
          purchase_id?: string | null
          status?: string
          stripe_refund_id?: string | null
          target_refunded_cents?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_refund_attempts_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "wallet_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_refund_attempts_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "wallet_purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_receipts: {
        Row: {
          count: number
          hour: string
          last_at: string
          outcome: string
          webhook: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          hour: string
          last_at?: string
          outcome: string
          webhook: string
        }
        Update: {
          count?: number
          hour?: string
          last_at?: string
          outcome?: string
          webhook?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_close_place: {
        Args: { p_admin: string; p_note: string; p_place_id: string }
        Returns: Json
      }
      admin_credit_lines: { Args: { p_livemode: boolean }; Returns: Json }
      admin_decide_credit_line: {
        Args: {
          p_action: string
          p_admin: string
          p_line_id: string
          p_note: string
        }
        Returns: Json
      }
      admin_grant_credit_line: {
        Args: {
          p_admin: string
          p_admin_email: string
          p_livemode: boolean
          p_local_cents: number
          p_note: string
          p_place_id: string
        }
        Returns: Json
      }
      admin_place_closure_statement: {
        Args: { p_livemode: boolean; p_place_id: string }
        Returns: Json
      }
      admin_reopen_place: {
        Args: { p_admin: string; p_note: string; p_place_id: string }
        Returns: Json
      }
      admin_repick_family_keys: {
        Args: {
          p_actor: string
          p_after: string[]
          p_before: string[]
          p_place: string
          p_run_id: string
          p_source: string
        }
        Returns: Json
      }
      admin_reset_database: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_reset_storage_count: {
        Args: { p_keep_buckets?: string[] }
        Returns: number
      }
      admin_reset_storage_paths: {
        Args: { p_keep_buckets?: string[]; p_limit?: number }
        Returns: {
          bucket_id: string
          name: string
        }[]
      }
      admin_revoke_admin: { Args: { p_email: string }; Returns: number }
      atlas_family_slugs_valid: { Args: { slugs: string[] }; Returns: boolean }
      business_search_take: {
        Args: { p_account_id: string; p_cap: number }
        Returns: Json
      }
      catalog_rank_lanes: {
        Args: {
          p_config: Json
          p_families: string[]
          p_known_families: string[]
          p_lat: number
          p_lng: number
          p_require_active: boolean
        }
        Returns: Json
      }
      consumer_auth_identities_delete: {
        Args: { p_user: string }
        Returns: number
      }
      consumer_avatar_folder_ok: {
        Args: { p_folder: string }
        Returns: boolean
      }
      consumer_bill_closed: {
        Args: { p_consumer_id: string; p_now?: string; p_place_id: string }
        Returns: boolean
      }
      consumer_code_generate: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      consumer_instagram_prove: {
        Args: {
          p_code: string
          p_followers?: number
          p_handle: string
          p_private?: boolean
        }
        Returns: Json
      }
      consumer_instagram_set_handle: {
        Args: { p_consumer_id: string; p_handle: string; p_show?: boolean }
        Returns: boolean
      }
      consumer_push_event_claim: {
        Args: {
          p_event_type: string
          p_notification_id: string
          p_subject_id: string
        }
        Returns: boolean
      }
      consumer_push_reservation_event: {
        Args: { p_outcome: string }
        Returns: string
      }
      consumer_push_send_claim: {
        Args: {
          p_notification_id: string
          p_outcome: string
          p_reservation_id: string
        }
        Returns: boolean
      }
      consumer_social_level: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["consumers"]["Row"],
            Database["public"]["Tables"]["consumers"]["ComputedFields"]
          >
        }
        Returns: string
      }
      consumer_write: {
        Args: {
          p_consumer?: Json
          p_id: string
          p_instagram?: Json
          p_match?: Json
          p_mode: string
        }
        Returns: number
      }
      currency_for_country: { Args: { p_country: string }; Returns: string }
      deep_knn: {
        Args: {
          p_limit: number
          p_min_similarity: number
          p_query: string
          p_require_active: boolean
        }
        Returns: {
          address: string
          description: string
          embedding: string
          family_keys: string[]
          google_review_count: number
          google_stars_overall: number
          id: string
          name: string
          slug: string
        }[]
      }
      discovery_availability: {
        Args: {
          p_at?: string
          p_hours: Json
          p_lng: number
          p_weights?: number[]
          p_zone: string
        }
        Returns: number
      }
      discovery_foursquare_boost: {
        Args: { p_exponent: number; p_factor: number; p_raw: number }
        Returns: number
      }
      discovery_growth_bases: {
        Args: {
          p_known_families: string[]
          p_now?: string
          p_require_active: boolean
        }
        Returns: {
          elapsed_days: number
          growth_base: number
          kind: string
          place_id: string
        }[]
      }
      discovery_growth_weight: {
        Args: { p_cap: number; p_elapsed: number; p_kind: string }
        Returns: number
      }
      discovery_hhmm: { Args: { p: string }; Returns: number }
      discovery_timing_periods: {
        Args: Record<PropertyKey, never>
        Returns: number[]
      }
      discovery_visit_weights: {
        Args: { p_hours: Json; p_visits: Json }
        Returns: number[]
      }
      is_super_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_timezone_name: { Args: { p_name: string }; Returns: boolean }
      limit_take:
        | { Args: { p_key: string; p_subject: string }; Returns: Json }
        | {
            Args: { p_key: string; p_ref: string; p_subject: string }
            Returns: Json
          }
      loyalty_cards_contract_resign: {
        Args: {
          p_currency: string
          p_ip: string
          p_place_id: string
          p_signed_by: string
          p_signed_by_email: string
          p_signer_role: string
          p_terms_version: string
          p_text_sha256: string
          p_user_agent: string
        }
        Returns: string
      }
      partner_code_renews: { Args: { p_code: string }; Returns: boolean }
      partner_codes_roll: { Args: Record<PropertyKey, never>; Returns: Json }
      partner_commission_net: {
        Args: { p_commission: string }
        Returns: number
      }
      partner_commission_status_after: {
        Args: {
          p_commission: number
          p_owed: number
          p_recovered: number
          p_reversed: number
          p_status: string
          p_taken_back: number
        }
        Returns: string
      }
      partner_commission_take_backs_open: {
        Args: { p_limit: number; p_livemode: boolean }
        Returns: {
          amount_paid_cents: number
          code: string
          commission_cents: number
          created_at: string
          currency: string
          id: string
          livemode: boolean
          netted_cents: number | null
          netted_from: Json | null
          owed_back_cents: number
          partner_id: string
          purchase_id: string
          purchase_kind: string
          recovered_cents: number
          reversed_at: string | null
          reversed_cents: number
          status: string
          stripe_charge_id: string | null
          stripe_transfer_id: string | null
          take_back_open_since: string | null
          taken_back_cents: number
          transferred_at: string | null
          updated_at: string
          working_until: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "partner_commissions"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      partner_commission_unnet: {
        Args: { p_commission: string }
        Returns: number
      }
      partner_commissions_missing: {
        Args: { p_limit: number; p_livemode: boolean; p_since: string }
        Returns: {
          charge_id: string
          created_at: string
          id: string
          kind: string
          livemode: boolean
          partner_code: string
          payment_intent_id: string
          plan_status: string
          status: string
        }[]
      }
      pay_bill_accept: {
        Args: {
          p_bill_id: string
          p_consumer_id: string
          p_now?: string
          p_token_hash: string
          p_version: number
          p_window_minutes?: number
        }
        Returns: Json
      }
      pay_bill_away: {
        Args: {
          p_bill_id: string
          p_now?: string
          p_seconds: number
          p_side: string
        }
        Returns: Json
      }
      pay_bill_cash_receive: {
        Args: {
          p_amount_cents: number
          p_bill_id: string
          p_now?: string
          p_place_id: string
        }
        Returns: Json
      }
      pay_bill_decline: {
        Args: {
          p_bill_id: string
          p_consumer_id: string
          p_not_mine?: boolean
          p_now?: string
          p_version: number
        }
        Returns: Json
      }
      pay_bill_end: {
        Args: {
          p_bill_id: string
          p_by: string
          p_consumer_id?: string
          p_note?: string
          p_now?: string
          p_place_id?: string
          p_reason?: string
        }
        Returns: Json
      }
      pay_bill_lock: { Args: { p_consumer_id: string }; Returns: undefined }
      pay_bill_notify_paid: { Args: { p_bill_id: string }; Returns: string }
      pay_bill_open: {
        Args: {
          p_again_bill_id: string
          p_code_hash: string
          p_currency: string
          p_key_hash: string
          p_livemode: boolean
          p_now?: string
          p_place_id: string
        }
        Returns: Json
      }
      pay_bill_pay: {
        Args: { p_bill_id: string; p_now?: string }
        Returns: Json
      }
      pay_bill_quote: {
        Args: {
          p_bill_cents: number
          p_consumer_id: string
          p_currency: string
          p_livemode: boolean
          p_now?: string
          p_place_id: string
          p_tip_cents: number
        }
        Returns: Json
      }
      pay_bill_receive: {
        Args: {
          p_bill_id: string
          p_key_hash: string
          p_now?: string
          p_place_id: string
          p_version: number
        }
        Returns: Json
      }
      pay_bill_reissue_token: {
        Args: {
          p_bill_id: string
          p_consumer_id: string
          p_now?: string
          p_token_hash: string
        }
        Returns: Json
      }
      pay_bill_requote: {
        Args: { p_consumer_id: string; p_now?: string; p_place_id: string }
        Returns: number
      }
      pay_bill_seen: {
        Args: {
          p_bill_id: string
          p_gone_seconds?: number
          p_now?: string
          p_side: string
        }
        Returns: Json
      }
      pay_bill_send: {
        Args: {
          p_bill_cents: number
          p_bill_id: string
          p_key_hash: string
          p_now?: string
          p_place_id: string
          p_tip_cents: number
          p_version: number
          p_window_minutes?: number
        }
        Returns: Json
      }
      pay_bill_unreceive: {
        Args: { p_bill_id: string; p_now?: string; p_place_id: string }
        Returns: Json
      }
      pay_code_draft: {
        Args: {
          p_bill_cents: number
          p_now?: string
          p_step: string
          p_tip_cents: number
          p_token_hash: string
        }
        Returns: Json
      }
      pay_code_place: {
        Args: { p_bill_id: string; p_now?: string; p_token_hash: string }
        Returns: Json
      }
      pay_code_set: {
        Args: {
          p_consumer_id: string
          p_now?: string
          p_place_id?: string
          p_short_hash?: string
          p_token_hash: string
          p_ttl?: string
        }
        Returns: Json
      }
      place_activity_feed: {
        Args: {
          p_before?: string
          p_before_consumer?: string
          p_before_kind?: string
          p_before_place?: string
          p_limit?: number
          p_place_id?: string
        }
        Returns: {
          anonymous: boolean
          avatar_url: string
          birth_year: number
          consumer_id: string
          created_at: string
          first_name: string
          instagram: boolean
          instagram_followers_count: number
          instagram_handle: string
          kind: string
          place_id: string
          plan: string
          sex: string
        }[]
      }
      place_activity_history_by: {
        Args: {
          p_at: string
          p_kind: string
          p_limit?: number
          p_place_id: string
        }
        Returns: {
          anonymous: boolean
          avatar_url: string
          birth_year: number
          consumer_id: string
          created_at: string
          first_name: string
          instagram: boolean
          instagram_followers_count: number
          instagram_handle: string
          kind: string
          place_id: string
          plan: string
          sex: string
        }[]
      }
      place_activity_people: {
        Args: { p_limit?: number; p_place_id: string }
        Returns: {
          avatar_url: string
          consumer_id: string
          created_at: string
          first_name: string
          instagram_followers_count: number
          instagram_handle: string
          kind: string
          plan: string
          total: number
        }[]
      }
      place_activity_visible: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["consumers"]["Row"],
            Database["public"]["Tables"]["consumers"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      place_boost_recompute: { Args: { p_place_id: string }; Returns: number }
      place_boosts_recompute_due: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      place_cashback_rates: {
        Args: { p_place_id: string }
        Returns: {
          returning_bps: number
          welcome_bps: number
        }[]
      }
      place_code_spend_and_approve: {
        Args: {
          p_code_hash: string
          p_consumer_id: string
          p_days: number
          p_place_id: string
        }
        Returns: Json
      }
      place_country: { Args: { p_place_id: string }; Returns: string }
      place_country_from_address: { Args: { p_address: Json }; Returns: string }
      place_create_ip_take: {
        Args: { p_ip: string; p_limit: number }
        Returns: Json
      }
      place_create_open: {
        Args: {
          p_amount_cents: number
          p_consumer_id: string
          p_discount_cents?: number
          p_google_place_id: string
          p_list_amount_cents?: number
          p_livemode: boolean
          p_max_open?: number
          p_name: string
          p_partner_code?: string
          p_place_amount_cents?: number
          p_plan_amount_cents?: number
          p_plan_tier?: number
        }
        Returns: Json
      }
      place_credit_limit:
        | { Args: { p_place_id: string }; Returns: number }
        | { Args: { p_livemode: boolean; p_place_id: string }; Returns: number }
      place_credit_limit_info: {
        Args: { p_livemode: boolean; p_place_id: string }
        Returns: Json
      }
      place_credit_line_chain: {
        Args: { p_livemode: boolean; p_place_id: string }
        Returns: {
          line_id: string
          local_cents: number
          remaining_cents: number
          seq: number
          used_cents: number
        }[]
      }
      place_credit_lines_live: {
        Args: { p_livemode: boolean; p_place_id: string }
        Returns: {
          created_at: string
          currency: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          decision_seen_at: string | null
          end_note: string | null
          ended_at: string | null
          ended_by: string | null
          fee_bps: number
          fee_max_bps: number
          fee_min_bps: number
          fx_date: string | null
          fx_rate: number | null
          fx_source: string
          id: string
          livemode: boolean
          local_cents: number
          place_id: string
          questionnaire: Json | null
          request_id: string
          signed_at: string
          signed_by: string | null
          signed_by_email: string | null
          status: string
          terms_version: string
          text_sha256: string
          usd_cents: number | null
        }[]
        SetofOptions: {
          from: "*"
          to: "place_credit_lines"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      place_credit_room_batch: {
        Args: { p_livemode: boolean; p_place_ids: string[] }
        Returns: {
          currency: string
          limit_cents: number
          outstanding_cents: number
          place_id: string
        }[]
      }
      place_currency_open: { Args: { p_place_id: string }; Returns: boolean }
      place_customer_key: {
        Args: { p_consumer_id: string; p_place_id: string }
        Returns: string
      }
      place_customers: {
        Args: {
          p_before?: Json
          p_customer?: string
          p_livemode: boolean
          p_place_id: string
        }
        Returns: Json
      }
      place_enrichment_pins_merge: {
        Args: { p_pins: Json; p_place: string }
        Returns: Json
      }
      place_enrichment_run_close: {
        Args: {
          p_charges?: Json
          p_cost_usd?: number
          p_meta?: Json
          p_outcome: string
          p_reason?: string
          p_run_id: string
          p_stage?: string
        }
        Returns: boolean
      }
      place_enrichment_run_open: {
        Args: {
          p_actor_user_id?: string
          p_cooldown_hours?: number
          p_entry_stage?: string
          p_meta?: Json
          p_place_id: string
          p_seeded_by: string
          p_subprocesses?: Json
          p_trigger: string
        }
        Returns: {
          blocked: string
          retry_after: string
          run_id: string
        }[]
      }
      place_enrichment_runs_close_stale: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      place_enrichment_unstick: {
        Args: { older_than?: string }
        Returns: number
      }
      place_family_keys: { Args: { stored: string[] }; Returns: string[] }
      place_guest_face: { Args: { p_consumer_id: string }; Returns: Json }
      place_invite_accept: {
        Args: { p_consumer_id: string; p_email: string }
        Returns: number
      }
      place_like_counts_recount: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      place_like_shown: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["consumers"]["Row"],
            Database["public"]["Tables"]["consumers"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      place_member_leave: {
        Args: { p_consumer_id: string; p_place_id: string }
        Returns: string
      }
      place_money_summary: {
        Args: {
          p_before?: string
          p_before_id?: string
          p_from: string
          p_livemode: boolean
          p_place_id: string
          p_to: string
        }
        Returns: Json
      }
      place_monitor_list: {
        Args: {
          p_before?: Json
          p_customer?: string
          p_id?: string
          p_kind: string
          p_livemode: boolean
          p_place_id: string
        }
        Returns: Json
      }
      place_operator_fields_apply: {
        Args: { p_clear: string[]; p_mark: string[]; p_place: string }
        Returns: Json
      }
      place_recent_likers: {
        Args: { p_limit?: number; p_place_ids: string[]; p_viewer?: string }
        Returns: {
          avatar_url: string
          birth_year: number
          created_at: string
          first_name: string
          initials: string
          place_id: string
          sex: string
          total: number
        }[]
      }
      place_request_apply: {
        Args: { p_consumer_id: string; p_place_id: string }
        Returns: {
          inserted: boolean
          request_count: number
        }[]
      }
      place_scan_epoch_bump: {
        Args: { p_by: string; p_place_id: string }
        Returns: number
      }
      place_shown_handle: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["consumers"]["Row"],
            Database["public"]["Tables"]["consumers"]["ComputedFields"]
          >
        }
        Returns: string
      }
      place_take_code_try: {
        Args: { p_consumer_id: string; p_max: number; p_place_id: string }
        Returns: string
      }
      place_take_verification_send: {
        Args: { p_channel: string; p_consumer_id: string; p_place_id: string }
        Returns: Json
      }
      place_transfer_owner: {
        Args: { p_place_id: string; p_to_manager_id: string }
        Returns: Json
      }
      place_verification_approve: {
        Args: {
          p_consumer_id: string
          p_days: number
          p_method: string
          p_note?: string
          p_place_id: string
          p_request_id?: string
          p_reviewer?: string
        }
        Returns: string
      }
      place_verification_decide: {
        Args: {
          p_actor: string
          p_days?: number
          p_decision: string
          p_manager_id: string
          p_note: string
          p_request_id: string
          p_reviewer: string
          p_successor_id: string
        }
        Returns: Json
      }
      place_verification_request_create: {
        Args: {
          p_consumer_id: string
          p_contact: string
          p_max: number
          p_name: string
          p_note: string
          p_place_id: string
          p_role: string
        }
        Returns: Json
      }
      place_view_counts: {
        Args: { p_place_ids: string[] }
        Returns: {
          place_id: string
          views: number
        }[]
      }
      place_views_days: {
        Args: { p_days?: number; p_place_id: string; p_timezone: string }
        Returns: {
          day: string
          likes: number
          shares: number
          views: number
        }[]
      }
      place_views_events: {
        Args: { p_place_id: string }
        Returns: {
          consumer_id: string
          created_at: string
          kind: string
        }[]
      }
      place_views_log: {
        Args: {
          p_before?: string
          p_before_id?: number
          p_before_kind?: string
          p_customer?: string
          p_limit?: number
          p_place_id: string
        }
        Returns: {
          anonymous: boolean
          anonymous_id: string
          avatar_url: string
          consumer_id: string
          created_at: string
          customer: string
          event_id: number
          first_name: string
          instagram: boolean
          instagram_followers_count: number
          instagram_handle: string
          kind: string
          plan: string
        }[]
      }
      place_views_summary: {
        Args: { p_place_id: string }
        Returns: {
          anonymous: number
          returning_viewers: number
          viewers: number
          viewers_30d: number
          views: number
          views_30d: number
          views_7d: number
        }[]
      }
      place_visit_rows: {
        Args: { p_livemode: boolean; p_place_id: string }
        Returns: {
          at: string
          bill_cents: number
          card_bill_cents: number
          card_tip_cents: number
          cash_bill_cents: number
          cash_tip_cents: number
          consumer_id: string
          credit_cents: number
          id: string
          refunded_cents: number
          status: string
          ticket: string
          ticket_status: string
          tip_cents: number
          waiter_name: string
        }[]
      }
      place_vouchers_on: {
        Args: {
          p_1000: boolean
          p_200: boolean
          p_5000: boolean
          p_admin_off: boolean
          p_welcome: boolean
        }
        Returns: number
      }
      place_write: { Args: { p_id: string; p_parts: Json }; Returns: Json }
      premier_ad_record: {
        Args: { p_kind: string; p_place: string }
        Returns: undefined
      }
      premier_add_days: {
        Args: {
          p_by: string
          p_days: number
          p_place_id: string
          p_request_id: string
          p_source: string
          p_tier: number
        }
        Returns: Json
      }
      premier_manual_tier: { Args: { p_place_id: string }; Returns: number }
      premier_refill_check: {
        Args: {
          p_days: number
          p_place_id: string
          p_tier: number
          p_upgrade_ok?: boolean
        }
        Returns: Json
      }
      premier_refill_ends: { Args: { p_place_id: string }; Returns: Json }
      premier_refill_settle: {
        Args: { p_payment_intent: string; p_purchase_id: string }
        Returns: Json
      }
      premier_restack: {
        Args: { p_new_id: string; p_new_len: string; p_place_id: string }
        Returns: undefined
      }
      premier_upgrade_apply: {
        Args: { p_paid_days: number; p_place_id: string; p_request_id: string }
        Returns: Json
      }
      premier_upgrade_quote: {
        Args: { p_max_cents: number; p_place_id: string; p_pro_cents: number }
        Returns: Json
      }
      realtime_place_listener: { Args: { p_topic: string }; Returns: boolean }
      reservation_call_counter_bump: {
        Args: { local_day: string; pid: string }
        Returns: number
      }
      reservation_call_counter_release: {
        Args: { local_day: string; pid: string }
        Returns: number
      }
      reservation_guard_holds: {
        Args: { p_col: string; p_doc: Json; p_op: string; p_v: Json }
        Returns: boolean
      }
      reservation_insert_capped: {
        Args: {
          p_cap: number
          p_confirm_notify: string
          p_consumer_id: string
          p_consumer_notify: string
          p_consumer_phone?: string
          p_guest_first_name: string
          p_guest_last_name: string
          p_is_test?: boolean
          p_live_since: string
          p_month_start: string
          p_notes: string
          p_party_size: number
          p_place_id: string
          p_reference_code: string
          p_request_id: string
          p_reserved_at: string
          p_seating: string
          p_time_window_minutes: number
        }
        Returns: Json
      }
      reservation_release_idle_claims: {
        Args: { p_in_flight: Json; p_limit: number }
        Returns: string[]
      }
      reservation_write: {
        Args: {
          p_calls: Json
          p_change: Json
          p_guards: Json
          p_id: string
          p_row: Json
        }
        Returns: boolean
      }
      saved_location_names_expire: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      seed_place_categories: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      seed_place_families: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      seed_place_tags: { Args: Record<PropertyKey, never>; Returns: undefined }
      service_agent_secret: { Args: { p_name: string }; Returns: Json }
      service_agent_secret_set: {
        Args: { p_name: string; p_ref?: string; p_secret: string }
        Returns: undefined
      }
      service_agent_secrets_to_vault: {
        Args: { p_remove?: boolean }
        Returns: Json
      }
      service_elevenlabs_api_key: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      service_instagram_token: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      service_instagram_token_set: {
        Args: { p_expires_at: string; p_token: string }
        Returns: undefined
      }
      sign_in_hook_first_seen: {
        Args: { p_webhook_id: string }
        Returns: boolean
      }
      sign_in_sms_delivery_status: {
        Args: { p_error: string; p_sid: string; p_status: string }
        Returns: boolean
      }
      ticket_gift_status: { Args: { p_status: string }; Returns: string }
      ticket_visit_cancel_reason:
        | {
            Args: {
              p_ended_by: string
              p_left_by: string
              p_not_mine: boolean
              p_status: string
            }
            Returns: string
          }
        | {
            Args: {
              p_ended_by: string
              p_left_by: string
              p_not_mine: boolean
              p_status: string
              p_stored: string
            }
            Returns: string
          }
      ticket_visit_cancel_reasons: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      ticket_visit_status: { Args: { p_status: string }; Returns: string }
      ticket_voucher_status: {
        Args: {
          p_bonus_available_at: string
          p_dispute_status: string
          p_now: string
          p_paid_at: string
          p_status: string
        }
        Returns: string
      }
      visit_cashback_cap_cents: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      waiter_code_bills: {
        Args: { p_ids: string[]; p_place_id: string; p_since: string }
        Returns: Json
      }
      waiter_code_check: {
        Args: {
          p_bill_id: string
          p_code_hash: string
          p_max_tries: number
          p_now?: string
          p_place_id: string
        }
        Returns: Json
      }
      waiter_code_save: {
        Args: {
          p_by: string
          p_code_hash: string
          p_disabled: boolean
          p_id: string
          p_name: string
          p_place_id: string
        }
        Returns: Json
      }
      wallet_balance: {
        Args: {
          p_consumer_id: string
          p_currency: string
          p_livemode: boolean
          p_now?: string
          p_place_id: string
        }
        Returns: {
          available_cents: number
          held_cents: number
          pending_cents: number
          spendable_cents: number
        }[]
      }
      wallet_balances: {
        Args: { p_consumer_id: string; p_livemode: boolean; p_now?: string }
        Returns: {
          available_cents: number
          currency: string
          held_cents: number
          pending_cents: number
          place_id: string
          spendable_cents: number
        }[]
      }
      wallet_claim_gift: {
        Args: {
          p_livemode: boolean
          p_recipient_id: string
          p_token_hash: string
        }
        Returns: Json
      }
      wallet_credit_purchase: {
        Args: {
          p_available_at?: string
          p_bonus_available_at?: string
          p_payment_intent: string
          p_purchase_id: string
        }
        Returns: Json
      }
      wallet_dispute_claims: {
        Args: {
          p_consumer_id: string
          p_currency?: string
          p_livemode: boolean
          p_now?: string
          p_place_id?: string
        }
        Returns: {
          currency: string
          face_cents: number
          face_pending_cents: number
          place_id: string
        }[]
      }
      wallet_dispute_held: {
        Args: {
          p_consumer_id: string
          p_currency: string
          p_livemode: boolean
          p_now?: string
          p_place_id: string
        }
        Returns: number
      }
      wallet_dispute_hold_close: {
        Args: {
          p_dispute_id: string
          p_now?: string
          p_outcome: string
          p_payment_intent: string
        }
        Returns: Json
      }
      wallet_dispute_hold_open: {
        Args: { p_dispute_id: string; p_now?: string; p_payment_intent: string }
        Returns: Json
      }
      wallet_expire_outside: { Args: { p_now?: string }; Returns: number }
      wallet_fee_returned: {
        Args: { p_fee_returned: number; p_purchase_id: string }
        Returns: Json
      }
      wallet_gift_link_guard: {
        Args: {
          p_bucket: string
          p_hit?: boolean
          p_max: number
          p_miss?: boolean
        }
        Returns: Json
      }
      wallet_give_up: {
        Args: { p_error: string; p_kind: string; p_row_id: string }
        Returns: Json
      }
      wallet_lock: {
        Args: { p_consumer_id: string; p_place_id: string }
        Returns: undefined
      }
      wallet_note_finding: {
        Args: {
          p_check: string
          p_detail: Json
          p_subject_id: string
          p_subject_kind: string
        }
        Returns: string
      }
      wallet_notify_purchase_credited: {
        Args: { p_bonus_at: string; p_purchase_id: string }
        Returns: string
      }
      wallet_notify_ready_credit: {
        Args: { p_livemode: boolean; p_now?: string; p_window?: string }
        Returns: number
      }
      wallet_notify_ready_credit_rows: {
        Args: { p_livemode: boolean; p_now?: string; p_window?: string }
        Returns: {
          amount_cents: number
          consumer_id: string
          currency: string
          notification_id: string
          place_id: string
          place_name: string
        }[]
      }
      wallet_open_outside: {
        Args: {
          p_consumer_id: string
          p_credit_cents: number
          p_currency: string
          p_expires_at: string
          p_livemode: boolean
          p_outside_cents: number
          p_place_id: string
          p_proof_token: string
          p_request_id: string
          p_ticket: string
          p_tip_cents: number
        }
        Returns: Json
      }
      wallet_open_outside_capped: {
        Args: {
          p_bill_cents: number
          p_consumer_id: string
          p_currency: string
          p_expires_at: string
          p_livemode: boolean
          p_max_per_day: number
          p_place_id: string
          p_proof_token: string
          p_request_id: string
          p_ticket: string
          p_tip_cents: number
        }
        Returns: Json
      }
      wallet_open_purchase: {
        Args: { p_followers: Json; p_lead: Json; p_limit_cents: number }
        Returns: Json
      }
      wallet_place_outstanding: {
        Args: { p_currency: string; p_livemode: boolean; p_place_id: string }
        Returns: number
      }
      wallet_reconcile_run: {
        Args: Record<PropertyKey, never>
        Returns: {
          run_check: string
          run_error: string
          run_found: number
          run_ok: boolean
        }[]
      }
      wallet_refund_begin: {
        Args: {
          p_amount_cents: number
          p_check_spent?: boolean
          p_created_by: string
          p_payment_id: string
          p_purchase_id: string
          p_target_cents: number
        }
        Returns: Json
      }
      wallet_refund_credit: { Args: { p_attempt_id: string }; Returns: Json }
      wallet_refund_outside: { Args: { p_payment_id: string }; Returns: Json }
      wallet_refund_payment: {
        Args: {
          p_amount_refunded: number
          p_payment_id: string
          p_reason?: string
        }
        Returns: Json
      }
      wallet_refund_purchase: {
        Args: {
          p_amount_refunded: number
          p_purchase_id: string
          p_reason?: string
        }
        Returns: Json
      }
      wallet_release_payment: {
        Args: { p_error?: string; p_payment_id: string; p_status: string }
        Returns: Json
      }
      wallet_released_holds: {
        Args: { p_limit?: number }
        Returns: {
          id: string
          stripe_account_id: string
          stripe_payment_intent_id: string
        }[]
      }
      wallet_send_credit: {
        Args: {
          p_amount_cents: number
          p_currency: string
          p_livemode: boolean
          p_max_open?: number
          p_place_id: string
          p_request_id: string
          p_sender_id: string
          p_token_hash: string
          p_token_sealed?: string
        }
        Returns: Json
      }
      wallet_settle_batch: {
        Args: { p_limit: number }
        Returns: {
          consumer_id: string
          created_at: string
          expires_at: string
          id: string
          kind: string
          livemode: boolean
          place_id: string
          settle_tries: number
          status: string
          stripe_account_id: string
          stripe_checkout_session_id: string
          voucher: string
        }[]
      }
      wallet_settle_payment: {
        Args: { p_payment_id: string; p_payment_intent: string }
        Returns: Json
      }
      wallet_take_back_gift: {
        Args: { p_gift_id: string; p_sender_id: string }
        Returns: Json
      }
      webhook_receipt_record: {
        Args: { p_outcome: string; p_webhook: string }
        Returns: undefined
      }
    }
    Enums: {
      content_state: "generating" | "ready" | "failed"
      place_state: "active" | "paused" | "archived"
      reservation_state:
        | "pending"
        | "confirmed"
        | "declined"
        | "cancelled"
        | "unreachable"
        | "unresolved"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      content_state: ["generating", "ready", "failed"],
      place_state: ["active", "paused", "archived"],
      reservation_state: [
        "pending",
        "confirmed",
        "declined",
        "cancelled",
        "unreachable",
        "unresolved",
      ],
    },
  },
} as const
