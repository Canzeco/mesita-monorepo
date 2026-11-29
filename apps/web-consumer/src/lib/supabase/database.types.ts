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
          detail: Json
          id: number
          outcome: string
          place_id: string | null
          source: string
          verb: string
        }
        Insert: {
          actor_user_id?: string | null
          created_at?: string
          detail?: Json
          id?: never
          outcome: string
          place_id?: string | null
          source: string
          verb: string
        }
        Update: {
          actor_user_id?: string | null
          created_at?: string
          detail?: Json
          id?: never
          outcome?: string
          place_id?: string | null
          source?: string
          verb?: string
        }
        Relationships: []
      }
      admin_reset_preserve: {
        Row: {
          reason: string
          table_name: string
        }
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
          agents_config: Json
          discovery_config: Json
          enrichment_config: Json
          enrichment_triggers: Json | null
          id: number
          memo_config: Json
          models_config: Json
          money_config: Json
          reservations_config: Json
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          agents_config?: Json
          discovery_config?: Json
          enrichment_config?: Json
          enrichment_triggers?: Json | null
          id?: number
          memo_config?: Json
          models_config?: Json
          money_config?: Json
          reservations_config?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          agents_config?: Json
          discovery_config?: Json
          enrichment_config?: Json
          enrichment_triggers?: Json | null
          id?: number
          memo_config?: Json
          models_config?: Json
          money_config?: Json
          reservations_config?: Json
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
      business_search_attempts: {
        Row: {
          account_id: string
          at: string
          id: number
        }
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
          id: boolean
          medium_bonus_bps: number
          preview_order: string[]
          returning_bps: number
          returning_vip_bps: number
          small_bonus_bps: number
          updated_at: string
          updated_by: string | null
          welcome_bonus_bps: number
          welcome_bps: number
          welcome_vip_bps: number
        }
        Insert: {
          big_bonus_bps?: number
          id?: boolean
          medium_bonus_bps?: number
          preview_order?: string[]
          returning_bps?: number
          returning_vip_bps?: number
          small_bonus_bps?: number
          updated_at?: string
          updated_by?: string | null
          welcome_bonus_bps?: number
          welcome_bps?: number
          welcome_vip_bps?: number
        }
        Update: {
          big_bonus_bps?: number
          id?: boolean
          medium_bonus_bps?: number
          preview_order?: string[]
          returning_bps?: number
          returning_vip_bps?: number
          small_bonus_bps?: number
          updated_at?: string
          updated_by?: string | null
          welcome_bonus_bps?: number
          welcome_bps?: number
          welcome_vip_bps?: number
        }
        Relationships: []
      }
      cashback_defaults_history: {
        Row: {
          changed_at: string
          changed_by: string | null
          id: number
          new_row: Json
          old_row: Json
        }
        Insert: {
          changed_at?: string
          changed_by?: string | null
          id?: never
          new_row: Json
          old_row: Json
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          id?: never
          new_row?: Json
          old_row?: Json
        }
        Relationships: []
      }
      catalog_membership: {
        Row: {
          enabled: boolean
          slug: string
        }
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
          payload: Json
        }
        Insert: {
          consumer_id?: string | null
          created_at?: string
          event: string
          id?: string
          payload?: Json
        }
        Update: {
          consumer_id?: string | null
          created_at?: string
          event?: string
          id?: string
          payload?: Json
        }
        Relationships: []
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
      consumer_code_counter: {
        Row: {
          id: number
          next_value: number
        }
        Insert: {
          id?: number
          next_value?: number
        }
        Update: {
          id?: number
          next_value?: number
        }
        Relationships: []
      }
      consumer_instagram_claims: {
        Row: {
          checked_at: string | null
          code: string
          consumer_id: string
          created_at: string
          failed_reason: string | null
          handle: string
          vip_check: boolean
        }
        Insert: {
          checked_at?: string | null
          code: string
          consumer_id: string
          created_at?: string
          failed_reason?: string | null
          handle: string
          vip_check?: boolean
        }
        Update: {
          checked_at?: string | null
          code?: string
          consumer_id?: string
          created_at?: string
          failed_reason?: string | null
          handle?: string
          vip_check?: boolean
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
          payload: Json
        }
        Insert: {
          consumer_id: string
          created_at?: string
          id?: string
          kind: string
          payload?: Json
        }
        Update: {
          consumer_id?: string
          created_at?: string
          id?: string
          kind?: string
          payload?: Json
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
          outcome: string
          reservation_id: string
          sent_at: string | null
        }
        Insert: {
          attempts?: number
          outcome: string
          reservation_id: string
          sent_at?: string | null
        }
        Update: {
          attempts?: number
          outcome?: string
          reservation_id?: string
          sent_at?: string | null
        }
        Relationships: []
      }
      consumer_push_tokens: {
        Row: {
          consumer_id: string
          install_id: string
          token: string
          updated_at: string
        }
        Insert: {
          consumer_id: string
          install_id: string
          token: string
          updated_at?: string
        }
        Update: {
          consumer_id?: string
          install_id?: string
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
      consumers: {
        Row: {
          avatar_url: string | null
          birth_year: number | null
          birthday: string | null
          code: string | null
          created_at: string
          deleted_at: string | null
          first_name: string | null
          full_name: string | null
          guest_class: string | null
          guest_class_note: string | null
          guest_class_set_at: string | null
          guest_class_set_by: string | null
          id: string
          instagram_followers_count: number | null
          instagram_followers_emulated: number | null
          instagram_handle: string | null
          instagram_handle_shown: boolean | null
          instagram_proved_at: string | null
          instagram_sync_attempted_at: string | null
          instagram_sync_count: number
          instagram_sync_day: string | null
          instagram_synced_at: string | null
          instagram_verified_at: string | null
          instagram_vip_checked_at: string | null
          instagram_vip_status: string | null
          is_test_guest: boolean
          last_name: string | null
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
          use_instagram_photo: boolean
          vip_invitation_code_id: string | null
          vip_invited_at: string | null
          vip_partner_id: string | null
        }
        Insert: {
          avatar_url?: string | null
          birth_year?: number | null
          birthday?: string | null
          code?: string | null
          created_at?: string
          deleted_at?: string | null
          first_name?: string | null
          full_name?: string | null
          guest_class?: string | null
          guest_class_note?: string | null
          guest_class_set_at?: string | null
          guest_class_set_by?: string | null
          id: string
          instagram_followers_count?: number | null
          instagram_followers_emulated?: number | null
          instagram_handle?: string | null
          instagram_handle_shown?: boolean | null
          instagram_proved_at?: string | null
          instagram_sync_attempted_at?: string | null
          instagram_sync_count?: number
          instagram_sync_day?: string | null
          instagram_synced_at?: string | null
          instagram_verified_at?: string | null
          instagram_vip_checked_at?: string | null
          instagram_vip_status?: string | null
          is_test_guest?: boolean
          last_name?: string | null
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
          use_instagram_photo?: boolean
          vip_invitation_code_id?: string | null
          vip_invited_at?: string | null
          vip_partner_id?: string | null
        }
        Update: {
          avatar_url?: string | null
          birth_year?: number | null
          birthday?: string | null
          code?: string | null
          created_at?: string
          deleted_at?: string | null
          first_name?: string | null
          full_name?: string | null
          guest_class?: string | null
          guest_class_note?: string | null
          guest_class_set_at?: string | null
          guest_class_set_by?: string | null
          id?: string
          instagram_followers_count?: number | null
          instagram_followers_emulated?: number | null
          instagram_handle?: string | null
          instagram_handle_shown?: boolean | null
          instagram_proved_at?: string | null
          instagram_sync_attempted_at?: string | null
          instagram_sync_count?: number
          instagram_sync_day?: string | null
          instagram_synced_at?: string | null
          instagram_verified_at?: string | null
          instagram_vip_checked_at?: string | null
          instagram_vip_status?: string | null
          is_test_guest?: boolean
          last_name?: string | null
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
          use_instagram_photo?: boolean
          vip_invitation_code_id?: string | null
          vip_invited_at?: string | null
          vip_partner_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "consumers_vip_invitation_code_id_fkey"
            columns: ["vip_invitation_code_id"]
            isOneToOne: false
            referencedRelation: "vip_invitation_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consumers_vip_partner_id_fkey"
            columns: ["vip_partner_id"]
            isOneToOne: false
            referencedRelation: "vip_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      credit_limit_defaults: {
        Row: {
          currency: string
          limit_cents: number
          updated_at: string
          updated_by: string | null
        }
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
      google_review_observations: {
        Row: {
          google_place_id: string
          observed_at: string
          place_id: string
          review_count: number
          stars: number | null
        }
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
      guest_pay_attempts: {
        Row: {
          bill_cents: number
          card_cents: number
          cash_cents: number
          cashback_bps: number | null
          cashback_line: string | null
          charging_at: string | null
          confirmed_key_hash: string | null
          consumer_id: string
          created_at: string
          credit_cents: number
          currency: string
          end_reason: string | null
          ending_at: string | null
          ending_reason: string | null
          expires_at: string
          guest_label: string
          held_at: string | null
          id: string
          livemode: boolean
          needs_review_at: string | null
          payment_id: string | null
          place_id: string
          prev_token_hash: string | null
          prev_token_until: string | null
          request_id: string
          status: string
          tab_id: string | null
          tender: string
          tip_cents: number
          token_hash: string
        }
        Insert: {
          bill_cents: number
          card_cents?: number
          cash_cents?: number
          cashback_bps?: number | null
          cashback_line?: string | null
          charging_at?: string | null
          confirmed_key_hash?: string | null
          consumer_id: string
          created_at?: string
          credit_cents?: number
          currency: string
          end_reason?: string | null
          ending_at?: string | null
          ending_reason?: string | null
          expires_at: string
          guest_label: string
          held_at?: string | null
          id?: string
          livemode: boolean
          needs_review_at?: string | null
          payment_id?: string | null
          place_id: string
          prev_token_hash?: string | null
          prev_token_until?: string | null
          request_id: string
          status: string
          tab_id?: string | null
          tender: string
          tip_cents?: number
          token_hash: string
        }
        Update: {
          bill_cents?: number
          card_cents?: number
          cash_cents?: number
          cashback_bps?: number | null
          cashback_line?: string | null
          charging_at?: string | null
          confirmed_key_hash?: string | null
          consumer_id?: string
          created_at?: string
          credit_cents?: number
          currency?: string
          end_reason?: string | null
          ending_at?: string | null
          ending_reason?: string | null
          expires_at?: string
          guest_label?: string
          held_at?: string | null
          id?: string
          livemode?: boolean
          needs_review_at?: string | null
          payment_id?: string | null
          place_id?: string
          prev_token_hash?: string | null
          prev_token_until?: string | null
          request_id?: string
          status?: string
          tab_id?: string | null
          tender?: string
          tip_cents?: number
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "guest_pay_attempts_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guest_pay_attempts_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "wallet_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guest_pay_attempts_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guest_pay_attempts_tab_id_fkey"
            columns: ["tab_id"]
            isOneToOne: false
            referencedRelation: "pay_tabs"
            referencedColumns: ["id"]
          },
        ]
      }
      guest_suspensions: {
        Row: {
          closures: number
          consumer_id: string
          id: string
          place_id: string | null
          reinstated_at: string | null
          reinstated_by: string | null
          suspended_at: string
        }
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
            foreignKeyName: "guest_suspensions_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guest_suspensions_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      guest_ticket_closures: {
        Row: {
          consumer_id: string
          created_at: string
          id: string
          place_id: string
        }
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
            foreignKeyName: "guest_ticket_closures_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guest_ticket_closures_place_id_fkey"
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
          access_token: string
          expires_at: string | null
          id: boolean
          refreshed_at: string
        }
        Insert: {
          access_token: string
          expires_at?: string | null
          id?: boolean
          refreshed_at?: string
        }
        Update: {
          access_token?: string
          expires_at?: string | null
          id?: boolean
          refreshed_at?: string
        }
        Relationships: []
      }
      pay_bills: {
        Row: {
          attempt_id: string | null
          bill_cents: number | null
          consumer_id: string
          created_at: string
          currency: string
          expires_at: string
          id: string
          livemode: boolean
          not_mine: boolean
          place_id: string
          quote: Json | null
          received_at: string | null
          received_key_hash: string | null
          received_version: number | null
          received_waiter_id: string | null
          staff_key_hash: string
          status: string
          tip_cents: number
          took_cents: number | null
          updated_at: string
          version: number
          waiter_id: string | null
          waiter_name: string | null
          wrong_codes: number
        }
        Insert: {
          attempt_id?: string | null
          bill_cents?: number | null
          consumer_id: string
          created_at?: string
          currency: string
          expires_at: string
          id?: string
          livemode: boolean
          not_mine?: boolean
          place_id: string
          quote?: Json | null
          received_at?: string | null
          received_key_hash?: string | null
          received_version?: number | null
          received_waiter_id?: string | null
          staff_key_hash: string
          status?: string
          tip_cents?: number
          took_cents?: number | null
          updated_at?: string
          version?: number
          waiter_id?: string | null
          waiter_name?: string | null
          wrong_codes?: number
        }
        Update: {
          attempt_id?: string | null
          bill_cents?: number | null
          consumer_id?: string
          created_at?: string
          currency?: string
          expires_at?: string
          id?: string
          livemode?: boolean
          not_mine?: boolean
          place_id?: string
          quote?: Json | null
          received_at?: string | null
          received_key_hash?: string | null
          received_version?: number | null
          received_waiter_id?: string | null
          staff_key_hash?: string
          status?: string
          tip_cents?: number
          took_cents?: number | null
          updated_at?: string
          version?: number
          waiter_id?: string | null
          waiter_name?: string | null
          wrong_codes?: number
        }
        Relationships: [
          {
            foreignKeyName: "pay_bills_attempt_id_fkey"
            columns: ["attempt_id"]
            isOneToOne: true
            referencedRelation: "guest_pay_attempts"
            referencedColumns: ["id"]
          },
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
            foreignKeyName: "pay_bills_received_waiter_id_fkey"
            columns: ["received_waiter_id"]
            isOneToOne: false
            referencedRelation: "place_waiters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pay_bills_waiter_id_fkey"
            columns: ["waiter_id"]
            isOneToOne: false
            referencedRelation: "place_waiters"
            referencedColumns: ["id"]
          },
        ]
      }
      pay_guest_codes: {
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
          token_hash: string
          updated_at: string
          wrong_codes: number
        }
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
          token_hash: string
          updated_at?: string
          wrong_codes?: number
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
          token_hash?: string
          updated_at?: string
          wrong_codes?: number
        }
        Relationships: [
          {
            foreignKeyName: "pay_guest_codes_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: true
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pay_guest_codes_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      pay_tabs: {
        Row: {
          bill_cents: number | null
          bill_version: number
          billed_at: string | null
          card_bill_cents: number
          card_tip_cents: number
          cash_bill_cents: number
          cash_received_cents: number | null
          cash_tip_cents: number
          cashback_bps: number | null
          cashback_line: string | null
          consumer_id: string | null
          created_at: string
          credit_cents: number
          currency: string
          end_reason: string | null
          expires_at: string
          id: string
          join_token_hash: string | null
          livemode: boolean
          origin: string
          paid_at: string | null
          parent_tab_id: string | null
          pay_request_id: string | null
          paying_at: string | null
          place_id: string
          signing_at: string | null
          split_at: string | null
          split_ways: number | null
          staff_key_hash: string | null
          status: string
          ticket: string | null
          tip_cents: number
          token_hash: string
          updated_at: string
          verified_at: string | null
          verified_key_hash: string | null
          waiter_id: string | null
          waiter_name: string | null
        }
        Insert: {
          bill_cents?: number | null
          bill_version?: number
          billed_at?: string | null
          card_bill_cents?: number
          card_tip_cents?: number
          cash_bill_cents?: number
          cash_received_cents?: number | null
          cash_tip_cents?: number
          cashback_bps?: number | null
          cashback_line?: string | null
          consumer_id?: string | null
          created_at?: string
          credit_cents?: number
          currency: string
          end_reason?: string | null
          expires_at: string
          id?: string
          join_token_hash?: string | null
          livemode?: boolean
          origin?: string
          paid_at?: string | null
          parent_tab_id?: string | null
          pay_request_id?: string | null
          paying_at?: string | null
          place_id: string
          signing_at?: string | null
          split_at?: string | null
          split_ways?: number | null
          staff_key_hash?: string | null
          status?: string
          ticket?: string | null
          tip_cents?: number
          token_hash: string
          updated_at?: string
          verified_at?: string | null
          verified_key_hash?: string | null
          waiter_id?: string | null
          waiter_name?: string | null
        }
        Update: {
          bill_cents?: number | null
          bill_version?: number
          billed_at?: string | null
          card_bill_cents?: number
          card_tip_cents?: number
          cash_bill_cents?: number
          cash_received_cents?: number | null
          cash_tip_cents?: number
          cashback_bps?: number | null
          cashback_line?: string | null
          consumer_id?: string | null
          created_at?: string
          credit_cents?: number
          currency?: string
          end_reason?: string | null
          expires_at?: string
          id?: string
          join_token_hash?: string | null
          livemode?: boolean
          origin?: string
          paid_at?: string | null
          parent_tab_id?: string | null
          pay_request_id?: string | null
          paying_at?: string | null
          place_id?: string
          signing_at?: string | null
          split_at?: string | null
          split_ways?: number | null
          staff_key_hash?: string | null
          status?: string
          ticket?: string | null
          tip_cents?: number
          token_hash?: string
          updated_at?: string
          verified_at?: string | null
          verified_key_hash?: string | null
          waiter_id?: string | null
          waiter_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pay_tabs_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pay_tabs_parent_tab_id_fkey"
            columns: ["parent_tab_id"]
            isOneToOne: false
            referencedRelation: "pay_tabs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pay_tabs_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pay_tabs_waiter_id_fkey"
            columns: ["waiter_id"]
            isOneToOne: false
            referencedRelation: "place_waiters"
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
      place_backings: {
        Row: {
          amount_cents: number
          billing_interval: string
          checkout_kind: string | null
          consumer_id: string | null
          created_at: string
          currency: string
          early_start: boolean
          ended_at: string | null
          ended_reason: string | null
          id: string
          livemode: boolean
          notice_dismissed_at: string | null
          pending_amount_cents: number | null
          pending_interval: string | null
          pending_tier: string | null
          place_id: string
          queued_at: string
          quoted_credit_cents: number
          quoted_period_id: string | null
          status: string
          stripe_checkout_session_id: string | null
          stripe_payment_method_id: string | null
          tier: string
          updated_at: string
        }
        Insert: {
          amount_cents: number
          billing_interval: string
          checkout_kind?: string | null
          consumer_id?: string | null
          created_at?: string
          currency?: string
          early_start?: boolean
          ended_at?: string | null
          ended_reason?: string | null
          id?: string
          livemode?: boolean
          notice_dismissed_at?: string | null
          pending_amount_cents?: number | null
          pending_interval?: string | null
          pending_tier?: string | null
          place_id: string
          queued_at?: string
          quoted_credit_cents?: number
          quoted_period_id?: string | null
          status?: string
          stripe_checkout_session_id?: string | null
          stripe_payment_method_id?: string | null
          tier: string
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          billing_interval?: string
          checkout_kind?: string | null
          consumer_id?: string | null
          created_at?: string
          currency?: string
          early_start?: boolean
          ended_at?: string | null
          ended_reason?: string | null
          id?: string
          livemode?: boolean
          notice_dismissed_at?: string | null
          pending_amount_cents?: number | null
          pending_interval?: string | null
          pending_tier?: string | null
          place_id?: string
          queued_at?: string
          quoted_credit_cents?: number
          quoted_period_id?: string | null
          status?: string
          stripe_checkout_session_id?: string | null
          stripe_payment_method_id?: string | null
          tier?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_backings_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_backings_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_cashback_settings: {
        Row: {
          big_bonus_bps: number
          medium_bonus_bps: number
          place_id: string
          returning_bps: number
          returning_vip_bps: number
          small_bonus_bps: number
          updated_at: string
          updated_by: string | null
          welcome_bonus_bps: number
          welcome_bps: number
          welcome_vip_bps: number
        }
        Insert: {
          big_bonus_bps?: number
          medium_bonus_bps?: number
          place_id: string
          returning_bps?: number
          returning_vip_bps?: number
          small_bonus_bps?: number
          updated_at?: string
          updated_by?: string | null
          welcome_bonus_bps?: number
          welcome_bps?: number
          welcome_vip_bps?: number
        }
        Update: {
          big_bonus_bps?: number
          medium_bonus_bps?: number
          place_id?: string
          returning_bps?: number
          returning_vip_bps?: number
          small_bonus_bps?: number
          updated_at?: string
          updated_by?: string | null
          welcome_bonus_bps?: number
          welcome_bps?: number
          welcome_vip_bps?: number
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
      place_charges: {
        Row: {
          amount_cents: number
          code_hash: string
          consumer_id: string | null
          created_at: string
          currency: string
          expires_at: string
          id: string
          paid_at: string | null
          payment_id: string | null
          place_id: string
          ticket: string | null
          tip_cents: number
          token_hash: string
        }
        Insert: {
          amount_cents: number
          code_hash: string
          consumer_id?: string | null
          created_at?: string
          currency: string
          expires_at: string
          id?: string
          paid_at?: string | null
          payment_id?: string | null
          place_id: string
          ticket?: string | null
          tip_cents?: number
          token_hash: string
        }
        Update: {
          amount_cents?: number
          code_hash?: string
          consumer_id?: string | null
          created_at?: string
          currency?: string
          expires_at?: string
          id?: string
          paid_at?: string | null
          payment_id?: string | null
          place_id?: string
          ticket?: string | null
          tip_cents?: number
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_charges_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_charges_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "wallet_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_charges_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_codes: {
        Row: {
          code_hash: string
          lookup_hash: string | null
          place_id: string
          staff_qr: string | null
          staff_qr_made_at: string | null
          staff_qr_used_at: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          code_hash: string
          lookup_hash?: string | null
          place_id: string
          staff_qr?: string | null
          staff_qr_made_at?: string | null
          staff_qr_used_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          code_hash?: string
          lookup_hash?: string | null
          place_id?: string
          staff_qr?: string | null
          staff_qr_made_at?: string | null
          staff_qr_used_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "place_codes_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: true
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
          consumer_id: string
          create_attempts: number
          created_at: string
          currency: string
          expires_at: string | null
          google_place_id: string
          id: string
          livemode: boolean
          name: string | null
          paid_at: string | null
          payment_intent_id: string | null
          place_id: string | null
          refund_attempts: number
          refund_reason: string | null
          refunded_at: string | null
          status: string
          stripe_charge_id: string | null
          stripe_refund_id: string | null
          updated_at: string
        }
        Insert: {
          amount_cents: number
          checkout_session_id?: string | null
          claimed_at?: string | null
          consumer_id: string
          create_attempts?: number
          created_at?: string
          currency?: string
          expires_at?: string | null
          google_place_id: string
          id?: string
          livemode: boolean
          name?: string | null
          paid_at?: string | null
          payment_intent_id?: string | null
          place_id?: string | null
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
          consumer_id?: string
          create_attempts?: number
          created_at?: string
          currency?: string
          expires_at?: string | null
          google_place_id?: string
          id?: string
          livemode?: boolean
          name?: string | null
          paid_at?: string | null
          payment_intent_id?: string | null
          place_id?: string | null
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
      place_enrichment_events: {
        Row: {
          created_at: string
          detail: string | null
          id: string
          meta: Json
          place_id: string
          state: string
          step: string
          step_name: string
        }
        Insert: {
          created_at?: string
          detail?: string | null
          id?: string
          meta?: Json
          place_id: string
          state?: string
          step: string
          step_name: string
        }
        Update: {
          created_at?: string
          detail?: string | null
          id?: string
          meta?: Json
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
            referencedRelation: "place_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_enrichment_events_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "profiles"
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
          meta: Json
          outcome: string | null
          place_id: string
          seeded_by: string
          stage_reached: string | null
          started_at: string
          subprocesses: Json | null
          trigger_key: string
        }
        Insert: {
          actor_user_id?: string | null
          cost_charges?: Json | null
          cost_usd?: number | null
          end_reason?: string | null
          ended_at?: string | null
          entry_stage?: string
          id?: string
          meta?: Json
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
          meta?: Json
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
            referencedRelation: "place_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_enrichment_runs_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      place_events: {
        Row: {
          consumer_id: string | null
          created_at: string
          id: number
          kind: string
          place_id: string
        }
        Insert: {
          consumer_id?: string | null
          created_at?: string
          id?: never
          kind: string
          place_id: string
        }
        Update: {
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
      place_fee_invoices: {
        Row: {
          amount_cents: number
          created_at: string
          currency: string
          due_at: string | null
          hosted_invoice_url: string | null
          id: string
          livemode: boolean
          paid_at: string | null
          place_id: string
          status: string
          stripe_customer_id: string | null
          stripe_error: string | null
          stripe_invoice_id: string | null
          updated_at: string
        }
        Insert: {
          amount_cents: number
          created_at?: string
          currency: string
          due_at?: string | null
          hosted_invoice_url?: string | null
          id?: string
          livemode: boolean
          paid_at?: string | null
          place_id: string
          status?: string
          stripe_customer_id?: string | null
          stripe_error?: string | null
          stripe_invoice_id?: string | null
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          currency?: string
          due_at?: string | null
          hosted_invoice_url?: string | null
          id?: string
          livemode?: boolean
          paid_at?: string | null
          place_id?: string
          status?: string
          stripe_customer_id?: string | null
          stripe_error?: string | null
          stripe_invoice_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_fee_invoices_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_fee_lines: {
        Row: {
          amount_cents: number
          created_at: string
          id: string
          invoice_id: string
          payment_id: string | null
          purchase_id: string | null
        }
        Insert: {
          amount_cents: number
          created_at?: string
          id?: string
          invoice_id: string
          payment_id?: string | null
          purchase_id?: string | null
        }
        Update: {
          amount_cents?: number
          created_at?: string
          id?: string
          invoice_id?: string
          payment_id?: string | null
          purchase_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "place_fee_lines_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "place_fee_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_fee_lines_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "wallet_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_fee_lines_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "wallet_purchases"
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
      place_managers: {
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
            foreignKeyName: "place_managers_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_managers_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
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
        }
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
            referencedRelation: "place_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_media_assets_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "profiles"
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
          fee_customer_id: string | null
          fee_hold: boolean
          fee_hold_at: string | null
          google_pay_domain_at: string | null
          last_event_created: number | null
          livemode: boolean
          payouts_enabled: boolean
          place_id: string
          pm_domains_checked_at: string | null
          requirements_due: Json
          stripe_account_id: string
          updated_at: string
        }
        Insert: {
          account_country?: string | null
          apple_pay_domain_at?: string | null
          charges_enabled?: boolean
          created_at?: string
          details_submitted?: boolean
          disabled_reason?: string | null
          fee_customer_id?: string | null
          fee_hold?: boolean
          fee_hold_at?: string | null
          google_pay_domain_at?: string | null
          last_event_created?: number | null
          livemode?: boolean
          payouts_enabled?: boolean
          place_id: string
          pm_domains_checked_at?: string | null
          requirements_due?: Json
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
          fee_customer_id?: string | null
          fee_hold?: boolean
          fee_hold_at?: string | null
          google_pay_domain_at?: string | null
          last_event_created?: number | null
          livemode?: boolean
          payouts_enabled?: boolean
          place_id?: string
          pm_domains_checked_at?: string | null
          requirements_due?: Json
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
      place_payment_settings: {
        Row: {
          cash_payments: boolean
          loyalty_cards: boolean
          pay_cards: boolean
          place_id: string
          prepayments: boolean
          stripe_payments: boolean
          updated_at: string
          updated_by: string | null
          voucher_1000: boolean
          voucher_200: boolean
          voucher_5000: boolean
          voucher_vip: boolean
          voucher_welcome: boolean
        }
        Insert: {
          cash_payments?: boolean
          loyalty_cards?: boolean
          pay_cards?: boolean
          place_id: string
          prepayments?: boolean
          stripe_payments?: boolean
          updated_at?: string
          updated_by?: string | null
          voucher_1000?: boolean
          voucher_200?: boolean
          voucher_5000?: boolean
          voucher_vip?: boolean
          voucher_welcome?: boolean
        }
        Update: {
          cash_payments?: boolean
          loyalty_cards?: boolean
          pay_cards?: boolean
          place_id?: string
          prepayments?: boolean
          stripe_payments?: boolean
          updated_at?: string
          updated_by?: string | null
          voucher_1000?: boolean
          voucher_200?: boolean
          voucher_5000?: boolean
          voucher_vip?: boolean
          voucher_welcome?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "place_payment_settings_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: true
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_premier_periods: {
        Row: {
          backing_id: string | null
          billing_interval: string
          charged_cents: number
          covered_until: string | null
          created_at: string
          credit_cents: number
          cut_from: string | null
          ends_at: string
          extra_days: number
          granted_by: string | null
          id: string
          livemode: boolean
          place_id: string
          price_cents: number
          remaining_at_cover_sec: number | null
          starts_at: string
          status: string
          stripe_checkout_session_id: string | null
          stripe_payment_intent_id: string | null
          tier: number
          updated_at: string
        }
        Insert: {
          backing_id?: string | null
          billing_interval: string
          charged_cents?: number
          covered_until?: string | null
          created_at?: string
          credit_cents?: number
          cut_from?: string | null
          ends_at: string
          extra_days?: number
          granted_by?: string | null
          id?: string
          livemode?: boolean
          place_id: string
          price_cents?: number
          remaining_at_cover_sec?: number | null
          starts_at: string
          status: string
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          tier: number
          updated_at?: string
        }
        Update: {
          backing_id?: string | null
          billing_interval?: string
          charged_cents?: number
          covered_until?: string | null
          created_at?: string
          credit_cents?: number
          cut_from?: string | null
          ends_at?: string
          extra_days?: number
          granted_by?: string | null
          id?: string
          livemode?: boolean
          place_id?: string
          price_cents?: number
          remaining_at_cover_sec?: number | null
          starts_at?: string
          status?: string
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          tier?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_premier_periods_backing_id_fkey"
            columns: ["backing_id"]
            isOneToOne: false
            referencedRelation: "place_backings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_premier_periods_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      place_profiles: {
        Row: {
          address: string | null
          business_state: string | null
          business_state_at: string | null
          category: string | null
          category_label: string | null
          city: string | null
          closes_at: string | null
          created_at: string
          description: string | null
          embedding: string | null
          embedding_source_text: string | null
          enriched_at: string | null
          enrichment: Json
          enrichment_sources: Json | null
          facebook_followers: number | null
          facebook_found: boolean
          facebook_url: string | null
          family_keys: string[] | null
          foursquare_details: Json | null
          foursquare_details_at: string | null
          foursquare_place_id: string | null
          foursquare_popularity: number | null
          foursquare_popularity_at: string | null
          foursquare_url: string | null
          google_address: Json | null
          google_found: boolean
          google_maps_url: string | null
          google_name: string | null
          google_place_id: string | null
          google_review_count: number | null
          google_reviews: Json | null
          google_source_types: Json
          google_stars_overall: number | null
          google_tags: string[]
          google_types: Json
          hours: Json | null
          id: string
          instagram_followers_count: number | null
          instagram_found: boolean
          instagram_url: string | null
          lat: number | null
          lng: number | null
          menu_pdf_name: string | null
          menu_pdf_url: string | null
          menus: Json | null
          name: string
          opentable_url: string | null
          payments_enabled: boolean
          phone: string | null
          photos: string[]
          pitch: string | null
          popular_times: Json | null
          prepay_enabled: boolean
          price_level: number | null
          products: Json | null
          profile_photo: string | null
          request_count: number
          reservation_channel: string | null
          reservation_target: string | null
          reservations_enabled: boolean
          source_sync: Json | null
          story: string | null
          tags: string[]
          timezone: string | null
          uber_eats_url: string | null
          updated_at: string
          website_url: string | null
          whatsapp_url: string | null
          zone: string | null
        }
        Insert: {
          address?: string | null
          business_state?: string | null
          business_state_at?: string | null
          category?: string | null
          category_label?: string | null
          city?: string | null
          closes_at?: string | null
          created_at?: string
          description?: string | null
          embedding?: string | null
          embedding_source_text?: string | null
          enriched_at?: string | null
          enrichment?: Json
          enrichment_sources?: Json | null
          facebook_followers?: number | null
          facebook_found?: boolean
          facebook_url?: string | null
          family_keys?: string[] | null
          foursquare_details?: Json | null
          foursquare_details_at?: string | null
          foursquare_place_id?: string | null
          foursquare_popularity?: number | null
          foursquare_popularity_at?: string | null
          foursquare_url?: string | null
          google_address?: Json | null
          google_found?: boolean
          google_maps_url?: string | null
          google_name?: string | null
          google_place_id?: string | null
          google_review_count?: number | null
          google_reviews?: Json | null
          google_source_types?: Json
          google_stars_overall?: number | null
          google_tags?: string[]
          google_types?: Json
          hours?: Json | null
          id?: string
          instagram_followers_count?: number | null
          instagram_found?: boolean
          instagram_url?: string | null
          lat?: number | null
          lng?: number | null
          menu_pdf_name?: string | null
          menu_pdf_url?: string | null
          menus?: Json | null
          name: string
          opentable_url?: string | null
          payments_enabled?: boolean
          phone?: string | null
          photos?: string[]
          pitch?: string | null
          popular_times?: Json | null
          prepay_enabled?: boolean
          price_level?: number | null
          products?: Json | null
          profile_photo?: string | null
          request_count?: number
          reservation_channel?: string | null
          reservation_target?: string | null
          reservations_enabled?: boolean
          source_sync?: Json | null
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
          business_state?: string | null
          business_state_at?: string | null
          category?: string | null
          category_label?: string | null
          city?: string | null
          closes_at?: string | null
          created_at?: string
          description?: string | null
          embedding?: string | null
          embedding_source_text?: string | null
          enriched_at?: string | null
          enrichment?: Json
          enrichment_sources?: Json | null
          facebook_followers?: number | null
          facebook_found?: boolean
          facebook_url?: string | null
          family_keys?: string[] | null
          foursquare_details?: Json | null
          foursquare_details_at?: string | null
          foursquare_place_id?: string | null
          foursquare_popularity?: number | null
          foursquare_popularity_at?: string | null
          foursquare_url?: string | null
          google_address?: Json | null
          google_found?: boolean
          google_maps_url?: string | null
          google_name?: string | null
          google_place_id?: string | null
          google_review_count?: number | null
          google_reviews?: Json | null
          google_source_types?: Json
          google_stars_overall?: number | null
          google_tags?: string[]
          google_types?: Json
          hours?: Json | null
          id?: string
          instagram_followers_count?: number | null
          instagram_found?: boolean
          instagram_url?: string | null
          lat?: number | null
          lng?: number | null
          menu_pdf_name?: string | null
          menu_pdf_url?: string | null
          menus?: Json | null
          name?: string
          opentable_url?: string | null
          payments_enabled?: boolean
          phone?: string | null
          photos?: string[]
          pitch?: string | null
          popular_times?: Json | null
          prepay_enabled?: boolean
          price_level?: number | null
          products?: Json | null
          profile_photo?: string | null
          request_count?: number
          reservation_channel?: string | null
          reservation_target?: string | null
          reservations_enabled?: boolean
          source_sync?: Json | null
          story?: string | null
          tags?: string[]
          timezone?: string | null
          uber_eats_url?: string | null
          updated_at?: string
          website_url?: string | null
          whatsapp_url?: string | null
          zone?: string | null
        }
        Relationships: []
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
            referencedRelation: "place_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_requests_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "profiles"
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
            referencedRelation: "place_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_reservation_notes_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: true
            referencedRelation: "profiles"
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
      place_waiters: {
        Row: {
          code: string | null
          created_at: string
          id: string
          lookup_hash: string | null
          name: string
          name_required: boolean
          place_id: string
          removed_at: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          code?: string | null
          created_at?: string
          id?: string
          lookup_hash?: string | null
          name: string
          name_required?: boolean
          place_id: string
          removed_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          code?: string | null
          created_at?: string
          id?: string
          lookup_hash?: string | null
          name?: string
          name_required?: boolean
          place_id?: string
          removed_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "place_waiters_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      places: {
        Row: {
          boost_tier: number
          content_state: Database["public"]["Enums"]["content_state"]
          created_at: string
          creation_payment_id: string | null
          credit_limit_cents: number | null
          currency: string
          id: string
          is_test_place: boolean
          slug: string
          state: Database["public"]["Enums"]["place_state"]
          updated_at: string
        }
        Insert: {
          boost_tier?: number
          content_state?: Database["public"]["Enums"]["content_state"]
          created_at?: string
          creation_payment_id?: string | null
          credit_limit_cents?: number | null
          currency?: string
          id: string
          is_test_place?: boolean
          slug: string
          state?: Database["public"]["Enums"]["place_state"]
          updated_at?: string
        }
        Update: {
          boost_tier?: number
          content_state?: Database["public"]["Enums"]["content_state"]
          created_at?: string
          creation_payment_id?: string | null
          credit_limit_cents?: number | null
          currency?: string
          id?: string
          is_test_place?: boolean
          slug?: string
          state?: Database["public"]["Enums"]["place_state"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "places_creation_payment_id_fkey"
            columns: ["creation_payment_id"]
            isOneToOne: false
            referencedRelation: "place_creation_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "places_place_fk"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "place_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "places_place_fk"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "profiles"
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
      premier_customers: {
        Row: {
          consumer_id: string
          created_at: string
          livemode: boolean
          stripe_customer: string
        }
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
            foreignKeyName: "premier_customers_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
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
          ends_at: string | null
          id: string
          livemode: boolean
          paid_at: string | null
          place_id: string
          refusal_code: string | null
          status: string
          stripe_checkout_session_id: string | null
          stripe_payment_intent_id: string | null
          tier: number
          updated_at: string
        }
        Insert: {
          amount_cents: number
          consumer_id?: string | null
          created_at?: string
          currency?: string
          days: number
          ends_at?: string | null
          id?: string
          livemode?: boolean
          paid_at?: string | null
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
          ends_at?: string | null
          id?: string
          livemode?: boolean
          paid_at?: string | null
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
        Relationships: []
      }
      reservation_tickets: {
        Row: {
          alternatives: Json
          attempts: Json
          attempts_planned: number
          attempts_state: string
          call_attempts: number
          callback_at: string | null
          callback_attempts: number
          callback_conversation_id: string | null
          callback_next_attempt_at: string | null
          callback_state: string
          cancelled_at: string | null
          cancelled_by: string | null
          change_answered_at: string | null
          change_expires_at: string | null
          change_note: string | null
          change_party_size: number | null
          change_proposed_at: string | null
          change_reserved_at: string | null
          change_state: string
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
          last_call_state: string | null
          last_called_at: string | null
          last_conversation_id: string | null
          modification_of: string | null
          negotiation_rounds: number
          next_attempt_at: string | null
          notes: string | null
          notice_attempts: number
          notice_conversation_id: string | null
          notice_kind: string | null
          notice_next_at: string | null
          notice_state: string
          outage_retries: number
          outcome_note: string | null
          party_size: number
          place_id: string
          place_phone: string | null
          reference_code: string | null
          reminder_at: string | null
          reminder_attempts: number
          reminder_conversation_id: string | null
          reminder_state: string
          reported_time: string | null
          reported_verdict: string | null
          request_id: string | null
          reschedules_day: string | null
          reschedules_today: number
          reserved_at: string
          run_id: string | null
          seating: string
          state: Database["public"]["Enums"]["reservation_state"]
          time_window_minutes: number
          updated_at: string
        }
        Insert: {
          alternatives?: Json
          attempts?: Json
          attempts_planned?: number
          attempts_state?: string
          call_attempts?: number
          callback_at?: string | null
          callback_attempts?: number
          callback_conversation_id?: string | null
          callback_next_attempt_at?: string | null
          callback_state?: string
          cancelled_at?: string | null
          cancelled_by?: string | null
          change_answered_at?: string | null
          change_expires_at?: string | null
          change_note?: string | null
          change_party_size?: number | null
          change_proposed_at?: string | null
          change_reserved_at?: string | null
          change_state?: string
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
          last_call_state?: string | null
          last_called_at?: string | null
          last_conversation_id?: string | null
          modification_of?: string | null
          negotiation_rounds?: number
          next_attempt_at?: string | null
          notes?: string | null
          notice_attempts?: number
          notice_conversation_id?: string | null
          notice_kind?: string | null
          notice_next_at?: string | null
          notice_state?: string
          outage_retries?: number
          outcome_note?: string | null
          party_size: number
          place_id: string
          place_phone?: string | null
          reference_code?: string | null
          reminder_at?: string | null
          reminder_attempts?: number
          reminder_conversation_id?: string | null
          reminder_state?: string
          reported_time?: string | null
          reported_verdict?: string | null
          request_id?: string | null
          reschedules_day?: string | null
          reschedules_today?: number
          reserved_at: string
          run_id?: string | null
          seating?: string
          state?: Database["public"]["Enums"]["reservation_state"]
          time_window_minutes?: number
          updated_at?: string
        }
        Update: {
          alternatives?: Json
          attempts?: Json
          attempts_planned?: number
          attempts_state?: string
          call_attempts?: number
          callback_at?: string | null
          callback_attempts?: number
          callback_conversation_id?: string | null
          callback_next_attempt_at?: string | null
          callback_state?: string
          cancelled_at?: string | null
          cancelled_by?: string | null
          change_answered_at?: string | null
          change_expires_at?: string | null
          change_note?: string | null
          change_party_size?: number | null
          change_proposed_at?: string | null
          change_reserved_at?: string | null
          change_state?: string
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
          last_call_state?: string | null
          last_called_at?: string | null
          last_conversation_id?: string | null
          modification_of?: string | null
          negotiation_rounds?: number
          next_attempt_at?: string | null
          notes?: string | null
          notice_attempts?: number
          notice_conversation_id?: string | null
          notice_kind?: string | null
          notice_next_at?: string | null
          notice_state?: string
          outage_retries?: number
          outcome_note?: string | null
          party_size?: number
          place_id?: string
          place_phone?: string | null
          reference_code?: string | null
          reminder_at?: string | null
          reminder_attempts?: number
          reminder_conversation_id?: string | null
          reminder_state?: string
          reported_time?: string | null
          reported_verdict?: string | null
          request_id?: string | null
          reschedules_day?: string | null
          reschedules_today?: number
          reserved_at?: string
          run_id?: string | null
          seating?: string
          state?: Database["public"]["Enums"]["reservation_state"]
          time_window_minutes?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reservation_tickets_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_tickets_place_id_fkey"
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
      social_blocks: {
        Row: {
          blocked_id: string
          consumer_id: string
          created_at: string
        }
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
      super_admins: {
        Row: {
          added_by: string | null
          created_at: string
          email: string
          note: string | null
          user_id: string | null
        }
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
      vip_invitation_attempts: {
        Row: {
          code_last4: string | null
          consumer_id: string
          created_at: string
          id: number
          outcome: string
        }
        Insert: {
          code_last4?: string | null
          consumer_id: string
          created_at?: string
          id?: never
          outcome: string
        }
        Update: {
          code_last4?: string | null
          consumer_id?: string
          created_at?: string
          id?: never
          outcome?: string
        }
        Relationships: [
          {
            foreignKeyName: "vip_invitation_attempts_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
        ]
      }
      vip_invitation_codes: {
        Row: {
          code_hash: string
          code_last4: string
          created_at: string
          created_by: string | null
          id: string
          label: string | null
          revoked_at: string | null
          used_at: string | null
          used_by: string | null
          vip_partner_id: string | null
        }
        Insert: {
          code_hash: string
          code_last4: string
          created_at?: string
          created_by?: string | null
          id?: string
          label?: string | null
          revoked_at?: string | null
          used_at?: string | null
          used_by?: string | null
          vip_partner_id?: string | null
        }
        Update: {
          code_hash?: string
          code_last4?: string
          created_at?: string
          created_by?: string | null
          id?: string
          label?: string | null
          revoked_at?: string | null
          used_at?: string | null
          used_by?: string | null
          vip_partner_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "vip_invitation_codes_used_by_fkey"
            columns: ["used_by"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vip_invitation_codes_vip_partner_id_fkey"
            columns: ["vip_partner_id"]
            isOneToOne: false
            referencedRelation: "vip_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      vip_partners: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          name: string
          place_id: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          place_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          place_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "vip_partners_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: true
            referencedRelation: "places"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_entries: {
        Row: {
          amount_cents: number
          available_at: string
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
          tab_id: string | null
        }
        Insert: {
          amount_cents: number
          available_at?: string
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
          tab_id?: string | null
        }
        Update: {
          amount_cents?: number
          available_at?: string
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
          tab_id?: string | null
        }
        Relationships: [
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
          {
            foreignKeyName: "wallet_entries_tab_id_fkey"
            columns: ["tab_id"]
            isOneToOne: false
            referencedRelation: "pay_tabs"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_gift_code_tries: {
        Row: {
          consumer_id: string
          id: number
          tried_at: string
        }
        Insert: {
          consumer_id: string
          id?: never
          tried_at?: string
        }
        Update: {
          consumer_id?: string
          id?: never
          tried_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_gift_code_tries_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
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
      wallet_payments: {
        Row: {
          amount_cents: number
          application_fee_cents: number
          card_cents: number
          charge_amount_cents: number | null
          confirmed_by: string | null
          consumer_id: string | null
          created_at: string
          credit_cents: number
          credit_refunded_cents: number
          currency: string
          expires_at: string | null
          fee_billed_cents: number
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
          tab_id: string | null
          ticket: string | null
          tip_cents: number
          tip_refunded_cents: number
          uncovered_cents: number
          updated_at: string
        }
        Insert: {
          amount_cents: number
          application_fee_cents?: number
          card_cents?: number
          charge_amount_cents?: number | null
          confirmed_by?: string | null
          consumer_id?: string | null
          created_at?: string
          credit_cents?: number
          credit_refunded_cents?: number
          currency: string
          expires_at?: string | null
          fee_billed_cents?: number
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
          tab_id?: string | null
          ticket?: string | null
          tip_cents?: number
          tip_refunded_cents?: number
          uncovered_cents?: number
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          application_fee_cents?: number
          card_cents?: number
          charge_amount_cents?: number | null
          confirmed_by?: string | null
          consumer_id?: string | null
          created_at?: string
          credit_cents?: number
          credit_refunded_cents?: number
          currency?: string
          expires_at?: string | null
          fee_billed_cents?: number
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
          tab_id?: string | null
          ticket?: string | null
          tip_cents?: number
          tip_refunded_cents?: number
          uncovered_cents?: number
          updated_at?: string
        }
        Relationships: [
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
          {
            foreignKeyName: "wallet_payments_tab_id_fkey"
            columns: ["tab_id"]
            isOneToOne: false
            referencedRelation: "pay_tabs"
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
          fee_billed_cents: number
          fee_collected: string
          fee_refunded_cents: number
          id: string
          livemode: boolean
          origin: string | null
          paid_at: string | null
          pay_source: string
          pay_with: string | null
          place_id: string
          refunded_cents: number
          request_id: string | null
          settle_tries: number
          status: string
          stripe_account_id: string
          stripe_checkout_session_id: string | null
          stripe_error: string | null
          stripe_payment_intent_id: string | null
          uncovered_cents: number
          updated_at: string
          voucher: string | null
        }
        Insert: {
          amount_cents: number
          application_fee_cents?: number
          basket_lead_id?: string | null
          bonus_cents?: number
          consumer_id?: string | null
          created_at?: string
          currency: string
          fee_billed_cents?: number
          fee_collected?: string
          fee_refunded_cents?: number
          id?: string
          livemode?: boolean
          origin?: string | null
          paid_at?: string | null
          pay_source?: string
          pay_with?: string | null
          place_id: string
          refunded_cents?: number
          request_id?: string | null
          settle_tries?: number
          status?: string
          stripe_account_id: string
          stripe_checkout_session_id?: string | null
          stripe_error?: string | null
          stripe_payment_intent_id?: string | null
          uncovered_cents?: number
          updated_at?: string
          voucher?: string | null
        }
        Update: {
          amount_cents?: number
          application_fee_cents?: number
          basket_lead_id?: string | null
          bonus_cents?: number
          consumer_id?: string | null
          created_at?: string
          currency?: string
          fee_billed_cents?: number
          fee_collected?: string
          fee_refunded_cents?: number
          id?: string
          livemode?: boolean
          origin?: string | null
          paid_at?: string | null
          pay_source?: string
          pay_with?: string | null
          place_id?: string
          refunded_cents?: number
          request_id?: string | null
          settle_tries?: number
          status?: string
          stripe_account_id?: string
          stripe_checkout_session_id?: string | null
          stripe_error?: string | null
          stripe_payment_intent_id?: string | null
          uncovered_cents?: number
          updated_at?: string
          voucher?: string | null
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
          updated_at: string
        }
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
    }
    Views: {
      profiles: {
        Row: {
          address: string | null
          boost_tier: number | null
          business_state: string | null
          business_state_at: string | null
          category: string | null
          category_label: string | null
          city: string | null
          closes_at: string | null
          content_state: Database["public"]["Enums"]["content_state"] | null
          created_at: string | null
          currency: string | null
          description: string | null
          embedding: string | null
          embedding_source_text: string | null
          enriched_at: string | null
          enrichment_sources: Json | null
          facebook_followers: number | null
          facebook_url: string | null
          family_keys: string[] | null
          foursquare_place_id: string | null
          foursquare_popularity: number | null
          foursquare_popularity_at: string | null
          foursquare_url: string | null
          google_address: Json | null
          google_maps_url: string | null
          google_name: string | null
          google_place_id: string | null
          google_review_count: number | null
          google_reviews: Json | null
          google_source_types: Json | null
          google_stars_overall: number | null
          google_tags: string[] | null
          google_types: Json | null
          hours: Json | null
          id: string | null
          instagram_followers_count: number | null
          instagram_url: string | null
          lat: number | null
          lng: number | null
          menu_pdf_name: string | null
          menu_pdf_url: string | null
          menus: Json | null
          name: string | null
          opentable_url: string | null
          payments_enabled: boolean | null
          phone: string | null
          photos: string[] | null
          pitch: string | null
          popular_times: Json | null
          prepay_enabled: boolean | null
          price_level: number | null
          products: Json | null
          profile_photo: string | null
          request_count: number | null
          reservation_channel: string | null
          reservation_target: string | null
          reservations_enabled: boolean | null
          slug: string | null
          source_sync: Json | null
          state: Database["public"]["Enums"]["place_state"] | null
          story: string | null
          tags: string[] | null
          timezone: string | null
          uber_eats_url: string | null
          updated_at: string | null
          website_url: string | null
          whatsapp_url: string | null
          zone: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      admin_connected_places: {
        Args: { p_before?: string; p_before_id?: string; p_livemode: boolean }
        Returns: Json
      }
      admin_credit_limits: { Args: { p_livemode: boolean }; Returns: Json }
      admin_remove_vip: { Args: { p_consumer: string }; Returns: string }
      admin_repick_family_keys: {
        Args: {
          p_actor: string
          p_after: string[]
          p_before: string[]
          p_place: string
          p_run_id: string
          p_source: string
        }
        Returns: string
      }
      admin_reset_database: { Args: never; Returns: Json }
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
      admin_set_guest_reservation_cap: {
        Args: { p_cap: number; p_consumer: string }
        Returns: {
          avatar_url: string | null
          birth_year: number | null
          birthday: string | null
          code: string | null
          created_at: string
          deleted_at: string | null
          first_name: string | null
          full_name: string | null
          guest_class: string | null
          guest_class_note: string | null
          guest_class_set_at: string | null
          guest_class_set_by: string | null
          id: string
          instagram_followers_count: number | null
          instagram_followers_emulated: number | null
          instagram_handle: string | null
          instagram_handle_shown: boolean | null
          instagram_proved_at: string | null
          instagram_sync_attempted_at: string | null
          instagram_sync_count: number
          instagram_sync_day: string | null
          instagram_synced_at: string | null
          instagram_verified_at: string | null
          instagram_vip_checked_at: string | null
          instagram_vip_status: string | null
          is_test_guest: boolean
          last_name: string | null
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
          use_instagram_photo: boolean
          vip_invitation_code_id: string | null
          vip_invited_at: string | null
          vip_partner_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "consumers"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      admin_set_place_credit_limit: {
        Args: { p_limit_cents: number; p_place_id: string }
        Returns: boolean
      }
      apply_place_request: {
        Args: { p_consumer_id: string; p_place_id: string }
        Returns: {
          inserted: boolean
          request_count: number
        }[]
      }
      atlas_family_slugs_valid: { Args: { slugs: string[] }; Returns: boolean }
      bump_reservation_call_counter:
        | { Args: { pid: string }; Returns: number }
        | { Args: { local_day: string; pid: string }; Returns: number }
      business_search_take: {
        Args: { p_account_id: string; p_cap: number }
        Returns: boolean
      }
      catalog_rank_lanes: {
        Args: {
          p_ad_distance_exp: number
          p_ad_fsq_exp?: number
          p_ad_fsq_factor?: number
          p_ad_google_exp: number
          p_ad_half_km: number
          p_ad_offers_exp?: number
          p_ad_premier_exp: number
          p_ad_stars_exp: number
          p_families: string[]
          p_known_families: string[]
          p_lat: number
          p_lng: number
          p_organic_distance_exp: number
          p_organic_fsq_exp?: number
          p_organic_fsq_factor?: number
          p_organic_google_exp: number
          p_organic_half_km: number
          p_organic_offers_exp?: number
          p_organic_premier_exp: number
          p_organic_stars_exp: number
          p_premier_1: number
          p_premier_2: number
          p_require_active: boolean
        }
        Returns: Json
      }
      close_place_enrichment_run: {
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
      close_stale_place_enrichment_runs: { Args: never; Returns: number }
      consumer_instagram_prove: {
        Args: {
          p_code: string
          p_followers?: number
          p_handle: string
          p_private?: boolean
        }
        Returns: string
      }
      consumer_instagram_set_handle: {
        Args: { p_consumer_id: string; p_handle: string; p_show?: boolean }
        Returns: boolean
      }
      consumer_is_vip_for_money: {
        Args: { p_consumer: string; p_livemode: boolean }
        Returns: boolean
      }
      consumer_plan_sync: {
        Args: {
          p_cancel_at_period_end: boolean
          p_consumer: string
          p_livemode: boolean
          p_paid_until: string
          p_plan: string
          p_subscription: string
        }
        Returns: {
          plan: string
          plan_cancel_at_period_end: boolean
          plan_livemode: boolean
          plan_paid_until: string
          plan_stripe_subscription: string
          reservation_cap_override: number
        }[]
      }
      consumer_redeem_vip_invitation: {
        Args: { p_code: string; p_consumer: string; p_livemode: boolean }
        Returns: Json
      }
      consumer_set_pay_method: {
        Args: { p_consumer_id: string; p_method: string }
        Returns: Json
      }
      consumer_social_level: {
        Args: { c: Database["public"]["Tables"]["consumers"]["Row"] }
        Returns: string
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
      expire_saved_location_names: { Args: never; Returns: number }
      generate_consumer_code: { Args: never; Returns: string }
      guest_pay_phase: {
        Args: { a: Database["public"]["Tables"]["guest_pay_attempts"]["Row"] }
        Returns: string
      }
      guest_ticket_closed: {
        Args: { p_consumer_id: string; p_now?: string; p_place_id: string }
        Returns: boolean
      }
      is_super_admin: { Args: never; Returns: boolean }
      jsonb_fill_absent: {
        Args: { p_defaults: Json; p_target: Json }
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
      open_place_enrichment_run: {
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
      pay_bill_cancel: {
        Args: { p_bill_id: string; p_now?: string; p_place_id: string }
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
          p_waiter_id: string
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
          p_waiter_id?: string
          p_waiter_name?: string
          p_window_minutes?: number
        }
        Returns: Json
      }
      pay_bill_unreceive: {
        Args: { p_bill_id: string; p_now?: string; p_place_id: string }
        Returns: Json
      }
      pay_guest_begin: {
        Args: {
          p_bill_cents: number
          p_card_bill_cents: number
          p_card_fee_cents: number
          p_card_tip_cents: number
          p_cash_bill_cents: number
          p_cash_tip_cents: number
          p_consumer_id: string
          p_credit_cents: number
          p_currency: string
          p_livemode: boolean
          p_now?: string
          p_place_id: string
          p_request_id: string
          p_stripe_account_id: string
          p_token_hash: string
          p_window_minutes?: number
        }
        Returns: Json
      }
      pay_guest_claim_confirm: {
        Args: {
          p_attempt_id: string
          p_key_hash: string
          p_now?: string
          p_place_id: string
        }
        Returns: Json
      }
      pay_guest_claim_end: {
        Args: {
          p_attempt_id: string
          p_consumer_id?: string
          p_now?: string
          p_place_id?: string
          p_reason: string
        }
        Returns: Json
      }
      pay_guest_close: {
        Args: { p_attempt_id: string; p_now?: string }
        Returns: Json
      }
      pay_guest_code_set: {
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
      pay_guest_draft_set: {
        Args: {
          p_bill_cents: number
          p_now?: string
          p_step: string
          p_tip_cents: number
          p_token_hash: string
        }
        Returns: Json
      }
      pay_guest_finish_release: {
        Args: { p_attempt_id: string; p_now?: string; p_reason: string }
        Returns: Json
      }
      pay_guest_insert_closed: {
        Args: {
          p_attempt: Database["public"]["Tables"]["guest_pay_attempts"]["Row"]
          p_now: string
        }
        Returns: string
      }
      pay_guest_lock: { Args: { p_consumer_id: string }; Returns: undefined }
      pay_guest_mark_held: {
        Args: { p_attempt_id: string; p_now?: string }
        Returns: Json
      }
      pay_guest_mark_review: {
        Args: { p_attempt_id: string; p_now?: string }
        Returns: undefined
      }
      pay_guest_receive: {
        Args: {
          p_amount_cents: number
          p_attempt_id: string
          p_now?: string
          p_place_id: string
        }
        Returns: Json
      }
      pay_guest_reissue_token: {
        Args: {
          p_attempt_id: string
          p_consumer_id: string
          p_now?: string
          p_token_hash: string
        }
        Returns: Json
      }
      pay_guest_release: {
        Args: { p_consumer_id: string; p_reason?: string; p_request_id: string }
        Returns: Json
      }
      pay_guest_sweep_list: {
        Args: { p_limit?: number; p_now?: string }
        Returns: {
          attempt_id: string
          charging_at: string
          ending_reason: string
          needs_review_at: string
          payment_id: string
          payment_intent: string
          payment_status: string
          phase: string
          stripe_account_id: string
          tender: string
        }[]
      }
      pay_tab_begin_capture: {
        Args: {
          p_now?: string
          p_place_id: string
          p_staff_key_hash: string
          p_tab_id: string
        }
        Returns: Json
      }
      pay_tab_bill: {
        Args: {
          p_bill_cents: number
          p_bill_version: number
          p_now?: string
          p_rekey: boolean
          p_staff_key_hash: string
          p_ticket: string
          p_tip_cents: number
          p_token_hash: string
          p_ttl?: string
          p_waiter_name: string
        }
        Returns: Json
      }
      pay_tab_capture_failed: {
        Args: { p_error?: string; p_tab_id: string }
        Returns: Json
      }
      pay_tab_cash: {
        Args: {
          p_now?: string
          p_received_cents: number
          p_staff_key_hash: string
          p_token_hash: string
        }
        Returns: Json
      }
      pay_tab_change: {
        Args: { p_consumer_id: string; p_mode: string; p_tab_id: string }
        Returns: Json
      }
      pay_tab_finish_signing: { Args: { p_payment_id: string }; Returns: Json }
      pay_tab_grant_cashback: {
        Args: { p_now?: string; p_tab_id: string }
        Returns: number
      }
      pay_tab_guest_end: {
        Args: { p_now?: string; p_tab_id: string }
        Returns: boolean
      }
      pay_tab_guest_pay: {
        Args: {
          p_bill_cents: number
          p_card_bill_cents: number
          p_card_expires_at?: string
          p_card_fee_cents?: number
          p_card_proof_token?: string
          p_card_tip_cents: number
          p_cash_bill_cents: number
          p_cash_tip_cents: number
          p_consumer_id: string
          p_credit_cents: number
          p_currency: string
          p_livemode: boolean
          p_max_open?: number
          p_now?: string
          p_place_id: string
          p_proof_token: string
          p_repeat_ok?: boolean
          p_request_id: string
          p_stripe_account_id?: string
          p_ticket?: string
          p_token_hash: string
          p_window?: string
        }
        Returns: Json
      }
      pay_tab_guest_remint: {
        Args: {
          p_consumer_id: string
          p_now?: string
          p_tab_id: string
          p_token_hash: string
        }
        Returns: Json
      }
      pay_tab_guest_settle: {
        Args: { p_now?: string; p_tab_id: string }
        Returns: Json
      }
      pay_tab_join: {
        Args: {
          p_consumer_id: string
          p_join_token_hash: string
          p_now?: string
          p_share_token_hash: string
        }
        Returns: Json
      }
      pay_tab_left: {
        Args: { p_except?: string; p_reserving: boolean; p_table_id: string }
        Returns: number
      }
      pay_tab_new_share: {
        Args: {
          p_consumer_id: string
          p_now: string
          p_share_cents: number
          p_token_hash: string
          t: Database["public"]["Tables"]["pay_tabs"]["Row"]
        }
        Returns: string
      }
      pay_tab_open: {
        Args: {
          p_consumer_id: string
          p_currency: string
          p_livemode: boolean
          p_now?: string
          p_place_id: string
          p_token_hash: string
          p_ttl?: string
        }
        Returns: Json
      }
      pay_tab_open_parts: {
        Args: {
          p_bill_version: number
          p_card_bill_cents: number
          p_card_expires_at?: string
          p_card_fee_cents?: number
          p_card_proof_token?: string
          p_card_tip_cents: number
          p_cash_bill_cents: number
          p_cash_tip_cents: number
          p_consumer_id: string
          p_credit_cents: number
          p_max_outside_per_day: number
          p_now?: string
          p_proof_token: string
          p_request_id: string
          p_stripe_account_id?: string
          p_tab_id: string
        }
        Returns: Json
      }
      pay_tab_reject: {
        Args: {
          p_now?: string
          p_place_id: string
          p_staff_key_hash: string
          p_tab_id: string
        }
        Returns: Json
      }
      pay_tab_set_share: {
        Args: {
          p_consumer_id: string
          p_now?: string
          p_share_cents: number
          p_share_tab_id: string
        }
        Returns: Json
      }
      pay_tab_share_tip: {
        Args: {
          p_bill_cents: number
          p_share_cents: number
          p_tip_cents: number
        }
        Returns: number
      }
      pay_tab_split: {
        Args: {
          p_consumer_id: string
          p_join_token_hash: string
          p_now?: string
          p_share_cents: number
          p_share_token_hash: string
          p_tab_id: string
          p_ways: number
        }
        Returns: Json
      }
      pay_tab_verify: {
        Args: {
          p_now?: string
          p_place_id: string
          p_received_cents?: number
          p_staff_key_hash: string
          p_tab_id: string
        }
        Returns: Json
      }
      pay_tabs_close_guest: {
        Args: { p_limit?: number; p_now?: string }
        Returns: number
      }
      pay_ticket_norm: { Args: { p: string }; Returns: string }
      place_activity_feed: {
        Args: { p_before?: string; p_limit?: number; p_place_id?: string }
        Returns: {
          anonymous: boolean
          avatar_url: string
          birth_year: number
          consumer_id: string
          created_at: string
          first_name: string
          guest_class: string
          instagram: boolean
          instagram_followers_count: number
          instagram_handle: string
          kind: string
          lat: number
          lng: number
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
          guest_class: string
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
          guest_class: string
          instagram_followers_count: number
          instagram_handle: string
          kind: string
          plan: string
          total: number
        }[]
      }
      place_activity_visible: {
        Args: { c: Database["public"]["Tables"]["consumers"]["Row"] }
        Returns: boolean
      }
      place_cashback_rates: {
        Args: { p_place_id: string }
        Returns: {
          returning_bps: number
          returning_vip_bps: number
          welcome_bps: number
          welcome_vip_bps: number
        }[]
      }
      place_charges_sweep: { Args: never; Returns: number }
      place_code_check: {
        Args: { p_hash: string; p_place_id: string }
        Returns: boolean
      }
      place_country: { Args: { p_place_id: string }; Returns: string }
      place_country_from_address: { Args: { p_address: Json }; Returns: string }
      place_create_ip_take: {
        Args: { p_ip: string; p_limit: number }
        Returns: boolean
      }
      place_create_open: {
        Args: {
          p_amount_cents: number
          p_consumer_id: string
          p_google_place_id: string
          p_livemode: boolean
          p_max_open?: number
          p_name: string
        }
        Returns: Json
      }
      place_credit_limit: { Args: { p_place_id: string }; Returns: number }
      place_credit_limit_info: {
        Args: { p_livemode: boolean; p_place_id: string }
        Returns: Json
      }
      place_credit_limit_tier: {
        Args: { p_livemode: boolean; p_place_id: string }
        Returns: Json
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
      place_family_keys: {
        Args: { fallback: string; google_types: Json; stored: string[] }
        Returns: string[]
      }
      place_fee_claim: {
        Args: {
          p_currency: string
          p_livemode: boolean
          p_min_cents: number
          p_period: string
          p_place_id: string
          p_threshold_cents: number
        }
        Returns: Json
      }
      place_fee_invoice_set: {
        Args: {
          p_customer_id?: string
          p_due_at?: string
          p_error?: string
          p_invoice_id: string
          p_paid_at?: string
          p_status: string
          p_stripe_invoice_id?: string
          p_url?: string
        }
        Returns: Json
      }
      place_guest_face: { Args: { p_consumer_id: string }; Returns: Json }
      place_invite_accept: {
        Args: { p_consumer_id: string; p_email: string }
        Returns: number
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
      place_shown_handle: {
        Args: { c: Database["public"]["Tables"]["consumers"]["Row"] }
        Returns: string
      }
      place_staff_code_start: {
        Args: { p_place_id: string }
        Returns: undefined
      }
      place_take_code_try: {
        Args: { p_consumer_id: string; p_max: number; p_place_id: string }
        Returns: string
      }
      place_take_verification_send: {
        Args: { p_channel: string; p_consumer_id: string; p_place_id: string }
        Returns: string
      }
      place_transfer_owner: {
        Args: { p_place_id: string; p_to_manager_id: string }
        Returns: boolean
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
          p_customer?: string
          p_limit?: number
          p_place_id: string
        }
        Returns: {
          anonymous: boolean
          avatar_url: string
          consumer_id: string
          created_at: string
          customer: string
          first_name: string
          guest_class: string
          instagram: boolean
          instagram_followers_count: number
          instagram_handle: string
          kind: string
          plan: string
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
          parent_tab_id: string
          refunded_cents: number
          shares: number
          shares_total_cents: number
          split_at: string
          status: string
          ticket: string
          tip_cents: number
          waiter_name: string
        }[]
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
      premier_begin_renewal: { Args: { p_place_id: string }; Returns: Json }
      premier_claim: {
        Args: {
          p_backing_id: string
          p_charged_cents: number
          p_checkout_session_id: string
          p_credit_cents: number
          p_extra_days: number
          p_interval: string
          p_livemode: boolean
          p_payment_intent_id: string
          p_price_cents: number
          p_quoted_period_id: string
          p_status: string
          p_tier: string
        }
        Returns: Json
      }
      premier_cover_paid: { Args: { p_place_id: string }; Returns: undefined }
      premier_early_window: {
        Args: { p_place_id: string; p_tier: number }
        Returns: boolean
      }
      premier_end_mesita_days: {
        Args: { p_by: string; p_place_id: string }
        Returns: Json
      }
      premier_interval_end: {
        Args: { p_extra_days: number; p_interval: string; p_start: string }
        Returns: string
      }
      premier_make_payer: {
        Args: { p_backing_id: string; p_payment_method: string }
        Returns: Json
      }
      premier_manual_tier: { Args: { p_place_id: string }; Returns: number }
      premier_refill_check: {
        Args: { p_days: number; p_place_id: string; p_tier: number }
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
      premier_run_end: {
        Args: { p_place_id: string; p_tier: number }
        Returns: string
      }
      premier_settle: {
        Args: {
          p_outcome: string
          p_payment_intent_id: string
          p_period_id: string
        }
        Returns: Json
      }
      premier_tier_rank: { Args: { p_tier: string }; Returns: number }
      recompute_due_place_boosts: { Args: never; Returns: number }
      recompute_place_boost: { Args: { p_place_id: string }; Returns: number }
      record_premier_ad: {
        Args: { p_kind: string; p_place: string }
        Returns: undefined
      }
      reservation_insert_capped: {
        Args: {
          p_cap: number
          p_confirm_notify: string
          p_consumer_id: string
          p_consumer_notify: string
          p_guest_first_name: string
          p_guest_last_name: string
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
      seed_place_categories: { Args: never; Returns: undefined }
      seed_place_families: { Args: never; Returns: undefined }
      seed_place_tags: { Args: never; Returns: undefined }
      service_elevenlabs_api_key: { Args: never; Returns: string }
      unstick_enriching_places: {
        Args: { older_than?: string }
        Returns: number
      }
      visit_cashback_cap_cents: { Args: never; Returns: number }
      waiter_code_try: {
        Args: {
          p_addr_hash: string
          p_bill_id: string
          p_code: string
          p_now?: string
          p_token_hash: string
        }
        Returns: Json
      }
      waiter_name_required: {
        Args: { p_bill_id: string; p_now?: string; p_token_hash: string }
        Returns: boolean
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
      wallet_card_held: {
        Args: { p_now?: string; p_payment_id: string; p_window?: string }
        Returns: Json
      }
      wallet_claim_gift: {
        Args: {
          p_livemode: boolean
          p_recipient_id: string
          p_token_hash: string
        }
        Returns: Json
      }
      wallet_claim_gift_code: {
        Args: {
          p_code_hash: string
          p_livemode: boolean
          p_max_misses?: number
          p_recipient_id: string
        }
        Returns: Json
      }
      wallet_confirm_outside: {
        Args: { p_now?: string; p_payment_id: string }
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
      wallet_expire_outside: { Args: { p_now?: string }; Returns: number }
      wallet_gift_link_guard: {
        Args: { p_bucket: string; p_max: number; p_miss?: boolean }
        Returns: boolean
      }
      wallet_give_up: {
        Args: { p_error: string; p_kind: string; p_row_id: string }
        Returns: Json
      }
      wallet_hold_cancelled: {
        Args: { p_payment_id: string }
        Returns: undefined
      }
      wallet_hold_payment: {
        Args: {
          p_application_fee_cents: number
          p_card_cents: number
          p_consumer_id: string
          p_credit_cents: number
          p_currency: string
          p_expires_at: string
          p_livemode: boolean
          p_place_id: string
          p_proof_token: string
          p_request_id: string
          p_stripe_account_id: string
          p_ticket: string
          p_tip_cents: number
        }
        Returns: Json
      }
      wallet_lock: {
        Args: { p_consumer_id: string; p_place_id: string }
        Returns: undefined
      }
      wallet_needs_review_list: {
        Args: { p_before?: string; p_before_id?: string }
        Returns: Json
      }
      wallet_notify_ready_credit: {
        Args: { p_livemode: boolean; p_now?: string; p_window?: string }
        Returns: number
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
      wallet_open_payment: {
        Args: { p_payment_id: string; p_session_id: string }
        Returns: Json
      }
      wallet_open_payment_pi: {
        Args: { p_payment_id: string; p_payment_intent: string }
        Returns: Json
      }
      wallet_open_purchase: {
        Args: { p_followers: Json; p_lead: Json; p_limit_cents: number }
        Returns: Json
      }
      wallet_pay_credit: {
        Args: {
          p_amount_cents: number
          p_consumer_id: string
          p_currency: string
          p_livemode: boolean
          p_place_id: string
          p_proof_token: string
          p_request_id: string
          p_ticket?: string
        }
        Returns: Json
      }
      wallet_place_outstanding: {
        Args: { p_currency: string; p_livemode: boolean; p_place_id: string }
        Returns: number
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
        Args: { p_limit?: number; p_tab_id?: string }
        Returns: {
          id: string
          stripe_account_id: string
          stripe_payment_intent_id: string
        }[]
      }
      wallet_reopen_settle: {
        Args: { p_kind: string; p_row_id: string }
        Returns: Json
      }
      wallet_send_credit: {
        Args: {
          p_amount_cents: number
          p_code_hash?: string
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
