
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "audit_events": {
                  Row: {
                    "action": string,"actor_type": string,"actor_user_id": string | null,"business_id": string,"created_at": string,"details": NonNullable<Json>,"entity_id": string | null,"entity_type": string | null,"id": number
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_type": string,"actor_user_id"?: string | null,"business_id": string,"created_at"?: string,"details"?: NonNullable<Json>,"entity_id"?: string | null,"entity_type"?: string | null,"id"?: never
                  }
                  Update: {
                    "action"?: string,"actor_type"?: string,"actor_user_id"?: string | null,"business_id"?: string,"created_at"?: string,"details"?: NonNullable<Json>,"entity_id"?: string | null,"entity_type"?: string | null,"id"?: never
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_events_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"availability": {
                  Row: {
                    "business_id": string,"end_time": string,"id": string,"resource_id": string,"start_time": string,"weekday": number
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"end_time": string,"id"?: string,"resource_id": string,"start_time": string,"weekday": number
                  }
                  Update: {
                    "business_id"?: string,"end_time"?: string,"id"?: string,"resource_id"?: string,"start_time"?: string,"weekday"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "availability_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "availability_business_id_resource_id_fkey"
      columns: ["business_id","resource_id"]
isOneToOne: false
      referencedRelation: "resources"
      referencedColumns: ["business_id","id"]
    }
                  ]
                },"billing_accounts": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"owner_user_id": string | null,"stripe_customer_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name": string,"owner_user_id"?: string | null,"stripe_customer_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"owner_user_id"?: string | null,"stripe_customer_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"booking_deposits": {
                  Row: {
                    "amount_cents": number,"booking_id": string,"business_id": string,"checkout_session_id": string | null,"created_at": string,"currency": string,"expires_at": string,"id": string,"paid_at": string | null,"payment_intent_id": string | null,"status": string,"stripe_account_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"booking_id": string,"business_id": string,"checkout_session_id"?: string | null,"created_at"?: string,"currency"?: string,"expires_at": string,"id"?: string,"paid_at"?: string | null,"payment_intent_id"?: string | null,"status"?: string,"stripe_account_id": string,"updated_at"?: string
                  }
                  Update: {
                    "amount_cents"?: number,"booking_id"?: string,"business_id"?: string,"checkout_session_id"?: string | null,"created_at"?: string,"currency"?: string,"expires_at"?: string,"id"?: string,"paid_at"?: string | null,"payment_intent_id"?: string | null,"status"?: string,"stripe_account_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "booking_deposits_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: true
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "booking_deposits_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"bookings": {
                  Row: {
                    "business_id": string,"cancelled_at": string | null,"contact_id": string,"conversation_id": string | null,"created_at": string,"created_by": string,"ends_at": string,"exclusive": boolean,"external_event_id": string | null,"external_provider": string | null,"id": string,"idempotency_key": string,"is_test": boolean,"kind": string,"party_size": number,"reminder_at": string | null,"reminder_note": string | null,"reminder_status": string | null,"resource_id": string,"review_at": string | null,"review_status": string | null,"service_id": string,"starts_at": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"cancelled_at"?: string | null,"contact_id": string,"conversation_id"?: string | null,"created_at"?: string,"created_by": string,"ends_at": string,"exclusive"?: boolean,"external_event_id"?: string | null,"external_provider"?: string | null,"id"?: string,"idempotency_key": string,"is_test"?: boolean,"kind"?: string,"party_size"?: number,"reminder_at"?: string | null,"reminder_note"?: string | null,"reminder_status"?: string | null,"resource_id": string,"review_at"?: string | null,"review_status"?: string | null,"service_id": string,"starts_at": string,"status"?: string
                  }
                  Update: {
                    "business_id"?: string,"cancelled_at"?: string | null,"contact_id"?: string,"conversation_id"?: string | null,"created_at"?: string,"created_by"?: string,"ends_at"?: string,"exclusive"?: boolean,"external_event_id"?: string | null,"external_provider"?: string | null,"id"?: string,"idempotency_key"?: string,"is_test"?: boolean,"kind"?: string,"party_size"?: number,"reminder_at"?: string | null,"reminder_note"?: string | null,"reminder_status"?: string | null,"resource_id"?: string,"review_at"?: string | null,"review_status"?: string | null,"service_id"?: string,"starts_at"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bookings_business_id_contact_id_fkey"
      columns: ["business_id","contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["business_id","id"]
    },{
      foreignKeyName: "bookings_business_id_conversation_id_fkey"
      columns: ["business_id","conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["business_id","id"]
    },{
      foreignKeyName: "bookings_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bookings_business_id_resource_id_fkey"
      columns: ["business_id","resource_id"]
isOneToOne: false
      referencedRelation: "resources"
      referencedColumns: ["business_id","id"]
    },{
      foreignKeyName: "bookings_business_id_service_id_fkey"
      columns: ["business_id","service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["business_id","id"]
    }
                  ]
                },"branch_packages": {
                  Row: {
                    "active": boolean,"booking_model": string,"code": string,"created_at": string,"features": NonNullable<Json>,"group_code": string,"group_name": string,"icon": string,"keywords": (string)[],"kpis": NonNullable<Json>,"landing": Json | null,"landing_slug": string | null,"lead_fields": NonNullable<Json>,"name": string,"questionnaire": NonNullable<Json>,"resources": NonNullable<Json>,"services": NonNullable<Json>,"sort": number,"suggestions": NonNullable<Json>,"templates": NonNullable<Json>,"updated_at": string,"vocabulary": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"booking_model": string,"code": string,"created_at"?: string,"features"?: NonNullable<Json>,"group_code": string,"group_name": string,"icon"?: string,"keywords"?: (string)[],"kpis"?: NonNullable<Json>,"landing"?: Json | null,"landing_slug"?: string | null,"lead_fields"?: NonNullable<Json>,"name": string,"questionnaire"?: NonNullable<Json>,"resources"?: NonNullable<Json>,"services"?: NonNullable<Json>,"sort"?: number,"suggestions"?: NonNullable<Json>,"templates"?: NonNullable<Json>,"updated_at"?: string,"vocabulary": NonNullable<Json>
                  }
                  Update: {
                    "active"?: boolean,"booking_model"?: string,"code"?: string,"created_at"?: string,"features"?: NonNullable<Json>,"group_code"?: string,"group_name"?: string,"icon"?: string,"keywords"?: (string)[],"kpis"?: NonNullable<Json>,"landing"?: Json | null,"landing_slug"?: string | null,"lead_fields"?: NonNullable<Json>,"name"?: string,"questionnaire"?: NonNullable<Json>,"resources"?: NonNullable<Json>,"services"?: NonNullable<Json>,"sort"?: number,"suggestions"?: NonNullable<Json>,"templates"?: NonNullable<Json>,"updated_at"?: string,"vocabulary"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"budget_alerts": {
                  Row: {
                    "acknowledged_at": string | null,"budget_eur": number,"business_id": string,"created_at": string,"id": string,"period_start": string,"spent_eur": number,"threshold_percent": number
                  }
                  ComputedFields: never
                  Insert: {
                    "acknowledged_at"?: string | null,"budget_eur": number,"business_id": string,"created_at"?: string,"id"?: string,"period_start": string,"spent_eur": number,"threshold_percent": number
                  }
                  Update: {
                    "acknowledged_at"?: string | null,"budget_eur"?: number,"business_id"?: string,"created_at"?: string,"id"?: string,"period_start"?: string,"spent_eur"?: number,"threshold_percent"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "budget_alerts_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"business_deletions": {
                  Row: {
                    "business_id": string,"business_name": string,"cancelled_at": string | null,"cancelled_by": string | null,"deleted_user_count": number | null,"id": string,"purge_after": string,"purged_at": string | null,"requested_at": string,"requested_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"business_name": string,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"deleted_user_count"?: number | null,"id"?: string,"purge_after": string,"purged_at"?: string | null,"requested_at"?: string,"requested_by"?: string | null
                  }
                  Update: {
                    "business_id"?: string,"business_name"?: string,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"deleted_user_count"?: number | null,"id"?: string,"purge_after"?: string,"purged_at"?: string | null,"requested_at"?: string,"requested_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"business_subscriptions": {
                  Row: {
                    "billing_account_id": string | null,"business_id": string,"created_at": string,"current_period_end": string | null,"overage_policy": string,"plan_code": string,"status": string,"stripe_subscription_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "billing_account_id"?: string | null,"business_id": string,"created_at"?: string,"current_period_end"?: string | null,"overage_policy"?: string,"plan_code": string,"status"?: string,"stripe_subscription_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "billing_account_id"?: string | null,"business_id"?: string,"created_at"?: string,"current_period_end"?: string | null,"overage_policy"?: string,"plan_code"?: string,"status"?: string,"stripe_subscription_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "business_subscriptions_billing_account_id_fkey"
      columns: ["billing_account_id"]
isOneToOne: false
      referencedRelation: "billing_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "business_subscriptions_business_id_fkey"
      columns: ["business_id"]
isOneToOne: true
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "business_subscriptions_plan_code_fkey"
      columns: ["plan_code"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["code"]
    }
                  ]
                },"businesses": {
                  Row: {
                    "address_form": string,"assistant_enabled": boolean,"assistant_name": string,"assistant_provider": string | null,"booking_lead_minutes": number,"booking_reminder_hours": number | null,"branch_code": string,"closed_on_holidays": boolean,"created_at": string,"crm_provider": string,"deposit_hold_minutes": number,"external_booking_url": string | null,"federal_state": string | null,"followup_enabled": boolean,"id": string,"is_demo": boolean,"lead_contact_after_minutes": number | null,"marketing_broadcasts_enabled": boolean,"name": string,"onboarding_completed_at": string | null,"retention_days_closed_conversations": number | null,"review_request_enabled": boolean,"review_url": string | null,"savings_comparison_monthly_eur": number | null,"savings_hourly_rate_eur": number,"savings_minutes_per_reply": number,"slug": string | null,"stripe_account_checked_at": string | null,"stripe_account_id": string | null,"stripe_account_status": string,"timezone": string,"weekly_report_enabled": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "address_form"?: string,"assistant_enabled"?: boolean,"assistant_name"?: string,"assistant_provider"?: string | null,"booking_lead_minutes"?: number,"booking_reminder_hours"?: number | null,"branch_code"?: string,"closed_on_holidays"?: boolean,"created_at"?: string,"crm_provider"?: string,"deposit_hold_minutes"?: number,"external_booking_url"?: string | null,"federal_state"?: string | null,"followup_enabled"?: boolean,"id"?: string,"is_demo"?: boolean,"lead_contact_after_minutes"?: number | null,"marketing_broadcasts_enabled"?: boolean,"name": string,"onboarding_completed_at"?: string | null,"retention_days_closed_conversations"?: number | null,"review_request_enabled"?: boolean,"review_url"?: string | null,"savings_comparison_monthly_eur"?: number | null,"savings_hourly_rate_eur"?: number,"savings_minutes_per_reply"?: number,"slug"?: string | null,"stripe_account_checked_at"?: string | null,"stripe_account_id"?: string | null,"stripe_account_status"?: string,"timezone"?: string,"weekly_report_enabled"?: boolean
                  }
                  Update: {
                    "address_form"?: string,"assistant_enabled"?: boolean,"assistant_name"?: string,"assistant_provider"?: string | null,"booking_lead_minutes"?: number,"booking_reminder_hours"?: number | null,"branch_code"?: string,"closed_on_holidays"?: boolean,"created_at"?: string,"crm_provider"?: string,"deposit_hold_minutes"?: number,"external_booking_url"?: string | null,"federal_state"?: string | null,"followup_enabled"?: boolean,"id"?: string,"is_demo"?: boolean,"lead_contact_after_minutes"?: number | null,"marketing_broadcasts_enabled"?: boolean,"name"?: string,"onboarding_completed_at"?: string | null,"retention_days_closed_conversations"?: number | null,"review_request_enabled"?: boolean,"review_url"?: string | null,"savings_comparison_monthly_eur"?: number | null,"savings_hourly_rate_eur"?: number,"savings_minutes_per_reply"?: number,"slug"?: string | null,"stripe_account_checked_at"?: string | null,"stripe_account_id"?: string | null,"stripe_account_status"?: string,"timezone"?: string,"weekly_report_enabled"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "businesses_branch_code_fkey"
      columns: ["branch_code"]
isOneToOne: false
      referencedRelation: "branch_packages"
      referencedColumns: ["code"]
    }
                  ]
                },"calendar_feeds": {
                  Row: {
                    "business_id": string,"created_at": string,"id": string,"last_used_at": string | null,"resource_id": string | null,"revoked_at": string | null,"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"created_at"?: string,"id"?: string,"last_used_at"?: string | null,"resource_id"?: string | null,"revoked_at"?: string | null,"token_hash": string
                  }
                  Update: {
                    "business_id"?: string,"created_at"?: string,"id"?: string,"last_used_at"?: string | null,"resource_id"?: string | null,"revoked_at"?: string | null,"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "calendar_feeds_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "calendar_feeds_resource_id_fkey"
      columns: ["resource_id"]
isOneToOne: false
      referencedRelation: "resources"
      referencedColumns: ["id"]
    }
                  ]
                },"campaign_recipients": {
                  Row: {
                    "business_id": string,"campaign_id": string,"contact_id": string,"created_at": string,"id": string,"sent_at": string | null,"skip_reason": string | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"campaign_id": string,"contact_id": string,"created_at"?: string,"id"?: string,"sent_at"?: string | null,"skip_reason"?: string | null,"status"?: string
                  }
                  Update: {
                    "business_id"?: string,"campaign_id"?: string,"contact_id"?: string,"created_at"?: string,"id"?: string,"sent_at"?: string | null,"skip_reason"?: string | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "campaign_recipients_business_id_campaign_id_fkey"
      columns: ["business_id","campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["business_id","id"]
    },{
      foreignKeyName: "campaign_recipients_business_id_contact_id_fkey"
      columns: ["business_id","contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["business_id","id"]
    },{
      foreignKeyName: "campaign_recipients_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"campaigns": {
                  Row: {
                    "batch_size": number,"business_id": string,"completed_at": string | null,"created_at": string,"created_by": string | null,"daily_limit": number | null,"id": string,"inactive_days": number | null,"kind": string,"name": string,"started_at": string | null,"status": string,"template_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_size"?: number,"business_id": string,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"daily_limit"?: number | null,"id"?: string,"inactive_days"?: number | null,"kind": string,"name": string,"started_at"?: string | null,"status"?: string,"template_id": string,"updated_at"?: string
                  }
                  Update: {
                    "batch_size"?: number,"business_id"?: string,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"daily_limit"?: number | null,"id"?: string,"inactive_days"?: number | null,"kind"?: string,"name"?: string,"started_at"?: string | null,"status"?: string,"template_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "campaigns_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "campaigns_business_id_template_id_fkey"
      columns: ["business_id","template_id"]
isOneToOne: false
      referencedRelation: "message_templates"
      referencedColumns: ["business_id","id"]
    }
                  ]
                },"chatwoot_links": {
                  Row: {
                    "account_id": number,"agent_bot_id": number | null,"api_token_ciphertext": string | null,"bot_token_ciphertext": string | null,"business_id": string,"channel_accounts": NonNullable<Json>,"channels_synced_at": string | null,"connected_channels": (string)[],"created_at": string,"handoff_label": string,"handoff_team_id": number | null,"last_event_at": string | null,"status": string,"updated_at": string,"web_inbox_id": number | null,"web_live_at": string | null,"web_widget_token": string | null,"webhook_secret_ciphertext": string | null,"webhook_token_hash": string,"whatsapp_inbox_id": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": number,"agent_bot_id"?: number | null,"api_token_ciphertext"?: string | null,"bot_token_ciphertext"?: string | null,"business_id": string,"channel_accounts"?: NonNullable<Json>,"channels_synced_at"?: string | null,"connected_channels"?: (string)[],"created_at"?: string,"handoff_label"?: string,"handoff_team_id"?: number | null,"last_event_at"?: string | null,"status"?: string,"updated_at"?: string,"web_inbox_id"?: number | null,"web_live_at"?: string | null,"web_widget_token"?: string | null,"webhook_secret_ciphertext"?: string | null,"webhook_token_hash": string,"whatsapp_inbox_id"?: number | null
                  }
                  Update: {
                    "account_id"?: number,"agent_bot_id"?: number | null,"api_token_ciphertext"?: string | null,"bot_token_ciphertext"?: string | null,"business_id"?: string,"channel_accounts"?: NonNullable<Json>,"channels_synced_at"?: string | null,"connected_channels"?: (string)[],"created_at"?: string,"handoff_label"?: string,"handoff_team_id"?: number | null,"last_event_at"?: string | null,"status"?: string,"updated_at"?: string,"web_inbox_id"?: number | null,"web_live_at"?: string | null,"web_widget_token"?: string | null,"webhook_secret_ciphertext"?: string | null,"webhook_token_hash"?: string,"whatsapp_inbox_id"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "chatwoot_links_business_id_fkey"
      columns: ["business_id"]
isOneToOne: true
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"closures": {
                  Row: {
                    "business_id": string,"created_at": string,"date_from": string,"date_to": string,"id": string,"label": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"created_at"?: string,"date_from": string,"date_to": string,"id"?: string,"label"?: string
                  }
                  Update: {
                    "business_id"?: string,"created_at"?: string,"date_from"?: string,"date_to"?: string,"id"?: string,"label"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "closures_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"communication_permissions": {
                  Row: {
                    "business_id": string,"consent_at": string | null,"consent_method": string | null,"consent_note": string | null,"contact_id": string,"evidence_message_id": string | null,"id": string,"kind": string,"source": string,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"consent_at"?: string | null,"consent_method"?: string | null,"consent_note"?: string | null,"contact_id": string,"evidence_message_id"?: string | null,"id"?: string,"kind": string,"source": string,"status": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "business_id"?: string,"consent_at"?: string | null,"consent_method"?: string | null,"consent_note"?: string | null,"contact_id"?: string,"evidence_message_id"?: string | null,"id"?: string,"kind"?: string,"source"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "communication_permissions_business_id_contact_id_fkey"
      columns: ["business_id","contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["business_id","id"]
    },{
      foreignKeyName: "communication_permissions_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "communication_permissions_evidence_message_id_fkey"
      columns: ["evidence_message_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["id"]
    }
                  ]
                },"connections": {
                  Row: {
                    "account_label": string | null,"business_id": string,"config": NonNullable<Json>,"connected_at": string,"id": string,"last_error": string | null,"last_sync_at": string | null,"provider": string,"secret_ciphertext": string | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_label"?: string | null,"business_id": string,"config"?: NonNullable<Json>,"connected_at"?: string,"id"?: string,"last_error"?: string | null,"last_sync_at"?: string | null,"provider": string,"secret_ciphertext"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "account_label"?: string | null,"business_id"?: string,"config"?: NonNullable<Json>,"connected_at"?: string,"id"?: string,"last_error"?: string | null,"last_sync_at"?: string | null,"provider"?: string,"secret_ciphertext"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "connections_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"contacts": {
                  Row: {
                    "anonymized_at": string | null,"business_id": string,"chatwoot_contact_id": number | null,"created_at": string,"display_name": string,"id": string,"is_test": boolean,"last_visit_at": string | null,"lifecycle": string,"notes": string,"phone": string | null,"search_text": string | null,"source": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "anonymized_at"?: string | null,"business_id": string,"chatwoot_contact_id"?: number | null,"created_at"?: string,"display_name": string,"id"?: string,"is_test"?: boolean,"last_visit_at"?: string | null,"lifecycle"?: string,"notes"?: string,"phone"?: string | null,"search_text"?: never,"source": string,"updated_at"?: string
                  }
                  Update: {
                    "anonymized_at"?: string | null,"business_id"?: string,"chatwoot_contact_id"?: number | null,"created_at"?: string,"display_name"?: string,"id"?: string,"is_test"?: boolean,"last_visit_at"?: string | null,"lifecycle"?: string,"notes"?: string,"phone"?: string | null,"search_text"?: never,"source"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "contacts_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"conversations": {
                  Row: {
                    "ai_epoch": number,"assigned_user_id": string | null,"assistant_state": NonNullable<Json>,"business_id": string,"channel": string,"chatwoot_conversation_id": number | null,"contact_id": string,"created_at": string,"first_message_role": string | null,"handoff_reason": string | null,"id": string,"language": string,"last_message_at": string,"last_message_preview": string,"last_message_role": string,"status": string,"summary": string,"summary_upto": string | null,"summary_upto_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "ai_epoch"?: number,"assigned_user_id"?: string | null,"assistant_state"?: NonNullable<Json>,"business_id": string,"channel"?: string,"chatwoot_conversation_id"?: number | null,"contact_id": string,"created_at"?: string,"first_message_role"?: string | null,"handoff_reason"?: string | null,"id"?: string,"language"?: string,"last_message_at"?: string,"last_message_preview"?: string,"last_message_role"?: string,"status"?: string,"summary"?: string,"summary_upto"?: string | null,"summary_upto_id"?: string | null
                  }
                  Update: {
                    "ai_epoch"?: number,"assigned_user_id"?: string | null,"assistant_state"?: NonNullable<Json>,"business_id"?: string,"channel"?: string,"chatwoot_conversation_id"?: number | null,"contact_id"?: string,"created_at"?: string,"first_message_role"?: string | null,"handoff_reason"?: string | null,"id"?: string,"language"?: string,"last_message_at"?: string,"last_message_preview"?: string,"last_message_role"?: string,"status"?: string,"summary"?: string,"summary_upto"?: string | null,"summary_upto_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversations_business_id_contact_id_fkey"
      columns: ["business_id","contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["business_id","id"]
    },{
      foreignKeyName: "conversations_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"inbound_events": {
                  Row: {
                    "business_id": string | null,"external_id": string,"id": string,"provider": string,"received_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id"?: string | null,"external_id": string,"id"?: string,"provider": string,"received_at"?: string
                  }
                  Update: {
                    "business_id"?: string | null,"external_id"?: string,"id"?: string,"provider"?: string,"received_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inbound_events_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"inquiries": {
                  Row: {
                    "business_id": string,"contact_id": string,"conversation_id": string | null,"created_at": string,"fields": NonNullable<Json>,"id": string,"idempotency_key": string,"is_test": boolean,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"contact_id": string,"conversation_id"?: string | null,"created_at"?: string,"fields"?: NonNullable<Json>,"id"?: string,"idempotency_key": string,"is_test"?: boolean,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "business_id"?: string,"contact_id"?: string,"conversation_id"?: string | null,"created_at"?: string,"fields"?: NonNullable<Json>,"id"?: string,"idempotency_key"?: string,"is_test"?: boolean,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inquiries_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inquiries_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inquiries_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id"]
    }
                  ]
                },"knowledge_items": {
                  Row: {
                    "business_id": string,"content": string,"id": string,"key": string,"sort": number,"title": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"content": string,"id"?: string,"key": string,"sort"?: number,"title": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "business_id"?: string,"content"?: string,"id"?: string,"key"?: string,"sort"?: number,"title"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "knowledge_items_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"marketing_sends": {
                  Row: {
                    "business_id": string,"campaign_id": string | null,"contact_id": string,"id": string,"quarter": string,"sent_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"campaign_id"?: string | null,"contact_id": string,"id"?: string,"quarter": string,"sent_at"?: string
                  }
                  Update: {
                    "business_id"?: string,"campaign_id"?: string | null,"contact_id"?: string,"id"?: string,"quarter"?: string,"sent_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "marketing_sends_business_id_contact_id_fkey"
      columns: ["business_id","contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["business_id","id"]
    },{
      foreignKeyName: "marketing_sends_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"mcp_tokens": {
                  Row: {
                    "business_id": string,"created_at": string,"created_by": string | null,"id": string,"last_used_at": string | null,"name": string,"revoked_at": string | null,"scopes": (string)[],"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"last_used_at"?: string | null,"name": string,"revoked_at"?: string | null,"scopes"?: (string)[],"token_hash": string
                  }
                  Update: {
                    "business_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"last_used_at"?: string | null,"name"?: string,"revoked_at"?: string | null,"scopes"?: (string)[],"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mcp_tokens_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"membership_flows": {
                  Row: {
                    "business_id": string,"completed_at": string | null,"contact_id": string,"conversation_id": string | null,"created_at": string,"id": string,"link_sent_at": string | null,"opened_at": string | null,"plan_code": string | null,"status": string,"token": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"completed_at"?: string | null,"contact_id": string,"conversation_id"?: string | null,"created_at"?: string,"id"?: string,"link_sent_at"?: string | null,"opened_at"?: string | null,"plan_code"?: string | null,"status"?: string,"token"?: string,"updated_at"?: string
                  }
                  Update: {
                    "business_id"?: string,"completed_at"?: string | null,"contact_id"?: string,"conversation_id"?: string | null,"created_at"?: string,"id"?: string,"link_sent_at"?: string | null,"opened_at"?: string | null,"plan_code"?: string | null,"status"?: string,"token"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "membership_flows_business_id_contact_id_fkey"
      columns: ["business_id","contact_id"]
isOneToOne: true
      referencedRelation: "contacts"
      referencedColumns: ["business_id","id"]
    },{
      foreignKeyName: "membership_flows_business_id_conversation_id_fkey"
      columns: ["business_id","conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["business_id","id"]
    },{
      foreignKeyName: "membership_flows_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"message_templates": {
                  Row: {
                    "body": string,"business_id": string,"category": string,"created_at": string,"id": string,"language": string,"name": string,"status": string,"synced_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"business_id": string,"category"?: string,"created_at"?: string,"id"?: string,"language"?: string,"name": string,"status"?: string,"synced_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "body"?: string,"business_id"?: string,"category"?: string,"created_at"?: string,"id"?: string,"language"?: string,"name"?: string,"status"?: string,"synced_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "message_templates_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"messages": {
                  Row: {
                    "author_user_id": string | null,"body": string,"business_id": string,"conversation_id": string,"created_at": string,"delivery_attempts": number,"delivery_error": string | null,"delivery_status": string,"delivery_updated_at": string | null,"external_id": string | null,"id": string,"meta": NonNullable<Json>,"role": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_user_id"?: string | null,"body": string,"business_id": string,"conversation_id": string,"created_at"?: string,"delivery_attempts"?: number,"delivery_error"?: string | null,"delivery_status"?: string,"delivery_updated_at"?: string | null,"external_id"?: string | null,"id"?: string,"meta"?: NonNullable<Json>,"role": string
                  }
                  Update: {
                    "author_user_id"?: string | null,"body"?: string,"business_id"?: string,"conversation_id"?: string,"created_at"?: string,"delivery_attempts"?: number,"delivery_error"?: string | null,"delivery_status"?: string,"delivery_updated_at"?: string | null,"external_id"?: string | null,"id"?: string,"meta"?: NonNullable<Json>,"role"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "messages_business_id_conversation_id_fkey"
      columns: ["business_id","conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["business_id","id"]
    },{
      foreignKeyName: "messages_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"meta_lead_events": {
                  Row: {
                    "business_id": string,"consent": boolean,"contact_id": string | null,"created_at": string,"first_contact_at": string | null,"first_contact_note": string | null,"first_contact_status": string | null,"id": string,"leadgen_id": string,"outcome": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"consent"?: boolean,"contact_id"?: string | null,"created_at"?: string,"first_contact_at"?: string | null,"first_contact_note"?: string | null,"first_contact_status"?: string | null,"id"?: string,"leadgen_id": string,"outcome": string
                  }
                  Update: {
                    "business_id"?: string,"consent"?: boolean,"contact_id"?: string | null,"created_at"?: string,"first_contact_at"?: string | null,"first_contact_note"?: string | null,"first_contact_status"?: string | null,"id"?: string,"leadgen_id"?: string,"outcome"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "meta_lead_events_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "meta_lead_events_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    }
                  ]
                },"opening_hours": {
                  Row: {
                    "business_id": string,"closes": string,"id": string,"opens": string,"weekday": number
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"closes": string,"id"?: string,"opens": string,"weekday": number
                  }
                  Update: {
                    "business_id"?: string,"closes"?: string,"id"?: string,"opens"?: string,"weekday"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "opening_hours_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"outbound_actions": {
                  Row: {
                    "attempts": number,"business_id": string,"conversation_id": string,"created_at": string,"id": string,"kind": string,"last_error": string | null,"payload": NonNullable<Json>,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"business_id": string,"conversation_id": string,"created_at"?: string,"id"?: string,"kind": string,"last_error"?: string | null,"payload"?: NonNullable<Json>,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "attempts"?: number,"business_id"?: string,"conversation_id"?: string,"created_at"?: string,"id"?: string,"kind"?: string,"last_error"?: string | null,"payload"?: NonNullable<Json>,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "outbound_actions_business_id_conversation_id_fkey"
      columns: ["business_id","conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["business_id","id"]
    },{
      foreignKeyName: "outbound_actions_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"overage_charges": {
                  Row: {
                    "amount_cents": number,"business_id": string,"created_at": string,"id": string,"included_cents": number,"last_error": string | null,"period": string,"spent_cents": number,"status": string,"stripe_invoice_item_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"business_id": string,"created_at"?: string,"id"?: string,"included_cents": number,"last_error"?: string | null,"period": string,"spent_cents": number,"status"?: string,"stripe_invoice_item_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "amount_cents"?: number,"business_id"?: string,"created_at"?: string,"id"?: string,"included_cents"?: number,"last_error"?: string | null,"period"?: string,"spent_cents"?: number,"status"?: string,"stripe_invoice_item_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "overage_charges_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"plans": {
                  Row: {
                    "active": boolean,"chain_discount_percent": number,"code": string,"description": string,"features": (string)[],"included_budget_cents": number,"monthly_price_cents": number,"name": string,"sort": number,"stripe_price_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"chain_discount_percent"?: number,"code": string,"description"?: string,"features"?: (string)[],"included_budget_cents": number,"monthly_price_cents": number,"name": string,"sort"?: number,"stripe_price_id"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"chain_discount_percent"?: number,"code"?: string,"description"?: string,"features"?: (string)[],"included_budget_cents"?: number,"monthly_price_cents"?: number,"name"?: string,"sort"?: number,"stripe_price_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"resources": {
                  Row: {
                    "active": boolean,"business_id": string,"capacity": number,"color": string,"id": string,"kind": string,"name": string,"shared": boolean,"sort": number
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"business_id": string,"capacity"?: number,"color"?: string,"id"?: string,"kind"?: string,"name": string,"shared"?: boolean,"sort"?: number
                  }
                  Update: {
                    "active"?: boolean,"business_id"?: string,"capacity"?: number,"color"?: string,"id"?: string,"kind"?: string,"name"?: string,"shared"?: boolean,"sort"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "resources_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"scheduled_followups": {
                  Row: {
                    "business_id": string,"contact_id": string,"conversation_id": string,"created_at": string,"due_at": string,"id": string,"kind": string,"sent_at": string | null,"status": string,"status_reason": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"contact_id": string,"conversation_id": string,"created_at"?: string,"due_at": string,"id"?: string,"kind": string,"sent_at"?: string | null,"status"?: string,"status_reason"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "business_id"?: string,"contact_id"?: string,"conversation_id"?: string,"created_at"?: string,"due_at"?: string,"id"?: string,"kind"?: string,"sent_at"?: string | null,"status"?: string,"status_reason"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "scheduled_followups_business_id_contact_id_fkey"
      columns: ["business_id","contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["business_id","id"]
    },{
      foreignKeyName: "scheduled_followups_business_id_conversation_id_fkey"
      columns: ["business_id","conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["business_id","id"]
    },{
      foreignKeyName: "scheduled_followups_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"services": {
                  Row: {
                    "active": boolean,"business_id": string,"code": string,"deposit_cents": number | null,"duration_minutes": number,"id": string,"max_party": number,"name": string,"sort": number
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"business_id": string,"code": string,"deposit_cents"?: number | null,"duration_minutes": number,"id"?: string,"max_party"?: number,"name": string,"sort"?: number
                  }
                  Update: {
                    "active"?: boolean,"business_id"?: string,"code"?: string,"deposit_cents"?: number | null,"duration_minutes"?: number,"id"?: string,"max_party"?: number,"name"?: string,"sort"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "services_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"staff_invitations": {
                  Row: {
                    "accepted_at": string | null,"accepted_by": string | null,"business_id": string,"created_at": string,"email": string,"expires_at": string,"id": string,"invited_by": string | null,"revoked_at": string | null,"role": string,"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"business_id": string,"created_at"?: string,"email": string,"expires_at"?: string,"id"?: string,"invited_by"?: string | null,"revoked_at"?: string | null,"role": string,"token_hash": string
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"business_id"?: string,"created_at"?: string,"email"?: string,"expires_at"?: string,"id"?: string,"invited_by"?: string | null,"revoked_at"?: string | null,"role"?: string,"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_invitations_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"staff_memberships": {
                  Row: {
                    "business_id": string,"created_at": string,"display_name": string,"id": string,"role": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"created_at"?: string,"display_name": string,"id"?: string,"role": string,"user_id": string
                  }
                  Update: {
                    "business_id"?: string,"created_at"?: string,"display_name"?: string,"id"?: string,"role"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_memberships_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_events": {
                  Row: {
                    "business_id": string,"cached_units": number,"cost_eur": number,"created_at": string,"id": number,"kind": string,"units": number
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"cached_units"?: number,"cost_eur"?: number,"created_at"?: string,"id"?: never,"kind": string,"units"?: number
                  }
                  Update: {
                    "business_id"?: string,"cached_units"?: number,"cost_eur"?: number,"created_at"?: string,"id"?: never,"kind"?: string,"units"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_events_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"waitlist_entries": {
                  Row: {
                    "business_id": string,"contact_id": string,"conversation_id": string,"created_at": string,"date_from": string,"date_to": string,"held_ends_at": string | null,"held_resource_id": string | null,"held_starts_at": string | null,"hold_until": string | null,"id": string,"is_test": boolean,"note": string | null,"offered_at": string | null,"party_size": number,"service_id": string,"status": string,"time_of_day": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"contact_id": string,"conversation_id": string,"created_at"?: string,"date_from": string,"date_to": string,"held_ends_at"?: string | null,"held_resource_id"?: string | null,"held_starts_at"?: string | null,"hold_until"?: string | null,"id"?: string,"is_test"?: boolean,"note"?: string | null,"offered_at"?: string | null,"party_size"?: number,"service_id": string,"status"?: string,"time_of_day"?: string,"updated_at"?: string
                  }
                  Update: {
                    "business_id"?: string,"contact_id"?: string,"conversation_id"?: string,"created_at"?: string,"date_from"?: string,"date_to"?: string,"held_ends_at"?: string | null,"held_resource_id"?: string | null,"held_starts_at"?: string | null,"hold_until"?: string | null,"id"?: string,"is_test"?: boolean,"note"?: string | null,"offered_at"?: string | null,"party_size"?: number,"service_id"?: string,"status"?: string,"time_of_day"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "waitlist_entries_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "waitlist_entries_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "waitlist_entries_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "waitlist_entries_held_resource_id_fkey"
      columns: ["held_resource_id"]
isOneToOne: false
      referencedRelation: "resources"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "waitlist_entries_service_id_fkey"
      columns: ["service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    }
                  ]
                },"weekly_reports": {
                  Row: {
                    "business_id": string,"created_at": string,"status": string,"week_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"created_at"?: string,"status"?: string,"week_start": string
                  }
                  Update: {
                    "business_id"?: string,"created_at"?: string,"status"?: string,"week_start"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "weekly_reports_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_staff_invitation":
{ Args: { "p_display_name": string,"p_token": string }; Returns: string
                           },
"apply_retention":
{ Args: { "p_business_id": string,"p_now": string }; Returns: number
                           },
"assistant_append_message":
{ Args: { "p_body": string,"p_business_id": string,"p_conversation_id": string,"p_expected_epoch": number,"p_meta"?: Json }; Returns: string
                           },
"assistant_handoff":
{ Args: { "p_business_id": string,"p_conversation_id": string,"p_customer_text": string,"p_expected_epoch": number,"p_reason": string }; Returns: boolean
                           },
"assistant_set_state":
{ Args: { "p_business_id": string,"p_conversation_id": string,"p_expected_epoch": number,"p_state": Json }; Returns: boolean
                           },
"book_slot":
{ Args: { "p_business_id": string,"p_contact_id": string,"p_conversation_id": string,"p_created_by": string,"p_idempotency_key": string,"p_party_size": number,"p_resource_id": string,"p_service_id": string,"p_starts_at": string }; Returns: {
              "booking_id": string,"status": string
            }[]
                           },
"book_stay":
{ Args: { "p_business_id": string,"p_contact_id": string,"p_conversation_id": string,"p_created_by": string,"p_from": string,"p_idempotency_key": string,"p_party_size": number,"p_resource_id": string,"p_service_id": string,"p_to": string }; Returns: {
              "booking_id": string,"status": string
            }[]
                           },
"campaign_claim_batch":
{ Args: { "p_business_id": string,"p_campaign_id": string,"p_limit": number,"p_quarter": string }; Returns: {
              "chatwoot_contact_id": number,"contact_id": string,"display_name": string,"phone": string,"recipient_id": string
            }[]
                           },
"campaign_complete_recipient":
{ Args: { "p_business_id": string,"p_error": string,"p_ok": boolean,"p_quarter": string,"p_recipient_id": string }; Returns: undefined
                           },
"campaign_recipient_stats":
{ Args: { "p_business_id": string }; Returns: {
              "campaign_id": string,"n": number,"status": string
            }[]
                           },
"campaign_record_message":
{ Args: { "p_body": string,"p_business_id": string,"p_chatwoot_conversation_id"?: number,"p_contact_id": string,"p_simulated": boolean,"p_template": string }; Returns: string
                           },
"channel_apply_chatwoot_status":
{ Args: { "p_business_id": string,"p_chatwoot_status": string,"p_conversation_id": string }; Returns: string
                           },
"channel_prepare_membership_link":
{ Args: { "p_business_id": string,"p_contact_id": string,"p_conversation_id": string }; Returns: {
              "status": string,"token": string
            }[]
                           },
"channel_record_customer_message":
{ Args: { "p_body": string,"p_business_id": string,"p_conversation_id": string,"p_external_id": string,"p_provider": string }; Returns: {
              "ai_epoch": number,"duplicate": boolean,"message_id": string,"status": string
            }[]
                           },
"channel_record_opt_out":
{ Args: { "p_business_id": string,"p_contact_id": string,"p_conversation_id": string,"p_message_id": string }; Returns: boolean
                           },
"channel_record_staff_message":
{ Args: { "p_author_name": string,"p_body": string,"p_business_id": string,"p_conversation_id": string,"p_external_id": string }; Returns: boolean
                           },
"channel_upsert_chatwoot_conversation":
{ Args: { "p_business_id": string,"p_channel": string,"p_chatwoot_contact_id": number,"p_chatwoot_conversation_id": number,"p_display_name": string,"p_phone": string }; Returns: {
              "contact_id": string,"conversation_id": string,"created": boolean
            }[]
                           },
"claim_lead_first_contact":
{ Args: { "p_business_id": string,"p_event_id": string,"p_now": string,"p_quarter": string }; Returns: {
              "chatwoot_contact_id": number,"contact_id": string,"display_name": string,"outcome": string,"phone": string
            }[]
                           },
"complete_lead_first_contact":
{ Args: { "p_business_id": string,"p_error": string,"p_event_id": string,"p_ok": boolean,"p_quarter": string }; Returns: undefined
                           },
"confirm_email_change_step":
{ Args: { "p_token_hash": string }; Returns: Json
                           },
"contact_counts":
{ Args: { "p_business_id": string,"p_completed_since"?: string,"p_q"?: string }; Returns: Json
                           },
"create_inquiry":
{ Args: { "p_business_id": string,"p_contact_id": string,"p_conversation_id": string,"p_fields": Json,"p_idempotency_key": string }; Returns: {
              "inquiry_id": string,"status": string
            }[]
                           },
"customer_cancel_booking":
{ Args: { "p_booking_id": string,"p_business_id": string,"p_contact_id": string,"p_reason"?: string }; Returns: string
                           },
"deliver_proactive_message":
{ Args: { "p_body": string,"p_business_id": string,"p_contact_id": string,"p_conversation_id": string,"p_kind": string,"p_now": string,"p_template_body"?: string,"p_template_cost_eur"?: number,"p_template_meta"?: Json }; Returns: string
                           },
"expire_booking_deposit":
{ Args: { "p_deposit_id": string,"p_now": string }; Returns: {
              "booking_id": string,"business_id": string,"contact_id": string,"conversation_id": string,"outcome": string
            }[]
                           },
"expire_waitlist":
{ Args: { "p_now": string }; Returns: number
                           },
"followup_grant_consent":
{ Args: { "p_business_id": string,"p_contact_id": string,"p_conversation_id": string,"p_due_at": string,"p_message_id": string }; Returns: boolean
                           },
"inquiry_counts":
{ Args: { "p_business_id": string,"p_since7": string }; Returns: Json
                           },
"join_waitlist":
{ Args: { "p_business_id": string,"p_contact_id": string,"p_conversation_id": string,"p_date_from": string,"p_date_to": string,"p_party_size": number,"p_service_id": string,"p_time_of_day": string }; Returns: string
                           },
"membership_record_event":
{ Args: { "p_event": string,"p_external_id": string,"p_token": string }; Returns: string
                           },
"messages_after":
{ Args: { "p_after_created_at": string,"p_after_id": string,"p_conversation_id": string,"p_limit"?: number }; Returns: {
              "author_user_id": string | null,
"body": string,
"business_id": string,
"conversation_id": string,
"created_at": string,
"delivery_attempts": number,
"delivery_error": string | null,
"delivery_status": string,
"delivery_updated_at": string | null,
"external_id": string | null,
"id": string,
"meta": NonNullable<Json>,
"role": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "messages"
        isOneToOne: false
        isSetofReturn: true
      } },
"messages_page":
{ Args: { "p_before_created_at"?: string,"p_before_id"?: string,"p_conversation_id": string,"p_limit"?: number }; Returns: {
              "author_user_id": string | null,
"body": string,
"business_id": string,
"conversation_id": string,
"created_at": string,
"delivery_attempts": number,
"delivery_error": string | null,
"delivery_status": string,
"delivery_updated_at": string | null,
"external_id": string | null,
"id": string,
"meta": NonNullable<Json>,
"role": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "messages"
        isOneToOne: false
        isSetofReturn: true
      } },
"offer_waitlist_slot":
{ Args: { "p_body": string,"p_business_id": string,"p_ends_at": string,"p_entry_id": string,"p_hold_until": string,"p_now": string,"p_resource_id": string,"p_starts_at": string,"p_state": Json,"p_template_body"?: string,"p_template_cost_eur"?: number,"p_template_meta"?: Json }; Returns: string
                           },
"outbox_claim_actions":
{ Args: { "p_business_id": string,"p_limit"?: number }; Returns: {
              "action_id": string,"attempts": number,"chatwoot_conversation_id": number,"conversation_id": string,"kind": string,"payload": Json
            }[]
                           },
"outbox_claim_messages":
{ Args: { "p_business_id": string,"p_limit"?: number }; Returns: {
              "attempts": number,"body": string,"chatwoot_conversation_id": number,"conversation_id": string,"message_id": string,"meta": Json,"role": string
            }[]
                           },
"outbox_complete_action":
{ Args: { "p_action_id": string,"p_business_id": string,"p_error": string,"p_ok": boolean }; Returns: undefined
                           },
"outbox_complete_message":
{ Args: { "p_business_id": string,"p_error": string,"p_external_id": string,"p_message_id": string,"p_ok": boolean }; Returns: undefined
                           },
"overview_counts":
{ Args: { "p_business_id": string,"p_intro_service"?: string,"p_since_month": string,"p_since30": string,"p_since7": string }; Returns: Json
                           },
"process_due_followups":
{ Args: { "p_business_id": string,"p_now": string,"p_reminder_text": string }; Returns: Json
                           },
"purge_test_bookings":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"purge_test_inquiries":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"record_deposit_paid":
{ Args: { "p_account_id": string,"p_paid_at": string,"p_payment_intent_id": string,"p_session_id": string }; Returns: string
                           },
"record_lead_ad":
{ Args: { "p_business_id": string,"p_consent": boolean,"p_consent_note": string,"p_leadgen_id": string,"p_name": string,"p_phone": string }; Returns: {
              "contact_id": string,"outcome": string
            }[]
                           },
"review_record_consent":
{ Args: { "p_business_id": string,"p_contact_id": string,"p_conversation_id": string,"p_granted": boolean,"p_message_id": string }; Returns: undefined
                           },
"send_booking_reminder":
{ Args: { "p_body": string,"p_booking_id": string,"p_business_id": string,"p_now": string,"p_template_body"?: string,"p_template_cost_eur"?: number,"p_template_meta"?: Json }; Returns: string
                           },
"send_review_request":
{ Args: { "p_body": string,"p_booking_id": string,"p_business_id": string,"p_now": string,"p_template_body"?: string,"p_template_cost_eur"?: number,"p_template_meta"?: Json }; Returns: string
                           },
"staff_anonymize_contact":
{ Args: { "p_contact_id": string }; Returns: undefined
                           },
"staff_cancel_booking":
{ Args: { "p_booking_id": string }; Returns: undefined
                           },
"staff_close_conversation":
{ Args: { "p_conversation_id": string }; Returns: undefined
                           },
"staff_confirm_membership":
{ Args: { "p_flow_id": string }; Returns: undefined
                           },
"staff_export_contact":
{ Args: { "p_contact_id": string }; Returns: Json
                           },
"staff_grant_permission":
{ Args: { "p_contact_id": string,"p_kind": string,"p_method": string,"p_note"?: string }; Returns: undefined
                           },
"staff_invitation_account":
{ Args: { "p_token": string }; Returns: {
              "email": string,"has_signed_in": boolean,"user_id": string
            }[]
                           },
"staff_invitation_preview":
{ Args: { "p_token": string }; Returns: {
              "business_name": string,"email": string,"role": string,"state": string
            }[]
                           },
"staff_invite_member":
{ Args: { "p_business_id": string,"p_email": string,"p_role": string }; Returns: {
              "invitation_id": string,"token": string
            }[]
                           },
"staff_remove_member":
{ Args: { "p_business_id": string,"p_user_id": string }; Returns: undefined
                           },
"staff_remove_waitlist_entry":
{ Args: { "p_entry_id": string }; Returns: undefined
                           },
"staff_return_to_ai":
{ Args: { "p_conversation_id": string }; Returns: undefined
                           },
"staff_revoke_invitation":
{ Args: { "p_invitation_id": string }; Returns: undefined
                           },
"staff_revoke_permission":
{ Args: { "p_contact_id": string,"p_kind": string }; Returns: undefined
                           },
"staff_send_message":
{ Args: { "p_body": string,"p_conversation_id": string }; Returns: string
                           },
"staff_set_inquiry_status":
{ Args: { "p_inquiry_id": string,"p_status": string }; Returns: undefined
                           },
"staff_take_over":
{ Args: { "p_conversation_id": string }; Returns: undefined
                           },
"usage_cost_between":
{ Args: { "p_business_id": string,"p_from": string,"p_to": string }; Returns: number
                           },
"usage_summary":
{ Args: { "p_business_id": string,"p_since": string }; Returns: {
              "cost_eur": number,"kind": string,"n": number,"units": number
            }[]
                           },
"weekly_report_stats":
{ Args: { "p_business_id": string,"p_from": string,"p_to": string }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            
          }
        }
} as const
