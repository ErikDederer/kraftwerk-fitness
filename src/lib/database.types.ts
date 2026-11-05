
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
            "appointments": {
                  Row: {
                    "cancelled_at": string | null,"contact_id": string,"conversation_id": string | null,"created_at": string,"created_by": string,"ends_at": string,"id": string,"idempotency_key": string,"is_test": boolean,"service_id": string,"starts_at": string,"status": string,"studio_id": string,"trainer_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancelled_at"?: string | null,"contact_id": string,"conversation_id"?: string | null,"created_at"?: string,"created_by": string,"ends_at": string,"id"?: string,"idempotency_key": string,"is_test"?: boolean,"service_id": string,"starts_at": string,"status"?: string,"studio_id": string,"trainer_id": string
                  }
                  Update: {
                    "cancelled_at"?: string | null,"contact_id"?: string,"conversation_id"?: string | null,"created_at"?: string,"created_by"?: string,"ends_at"?: string,"id"?: string,"idempotency_key"?: string,"is_test"?: boolean,"service_id"?: string,"starts_at"?: string,"status"?: string,"studio_id"?: string,"trainer_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "appointments_studio_id_contact_id_fkey"
      columns: ["studio_id","contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["studio_id","id"]
    },{
      foreignKeyName: "appointments_studio_id_conversation_id_fkey"
      columns: ["studio_id","conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["studio_id","id"]
    },{
      foreignKeyName: "appointments_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "appointments_studio_id_service_id_fkey"
      columns: ["studio_id","service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["studio_id","id"]
    },{
      foreignKeyName: "appointments_studio_id_trainer_id_fkey"
      columns: ["studio_id","trainer_id"]
isOneToOne: false
      referencedRelation: "trainers"
      referencedColumns: ["studio_id","id"]
    }
                  ]
                },"audit_events": {
                  Row: {
                    "action": string,"actor_type": string,"actor_user_id": string | null,"created_at": string,"details": NonNullable<Json>,"entity_id": string | null,"entity_type": string | null,"id": number,"studio_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_type": string,"actor_user_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"entity_id"?: string | null,"entity_type"?: string | null,"id"?: never,"studio_id": string
                  }
                  Update: {
                    "action"?: string,"actor_type"?: string,"actor_user_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"entity_id"?: string | null,"entity_type"?: string | null,"id"?: never,"studio_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_events_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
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
                },"budget_alerts": {
                  Row: {
                    "acknowledged_at": string | null,"budget_eur": number,"created_at": string,"id": string,"period_start": string,"spent_eur": number,"studio_id": string,"threshold_percent": number
                  }
                  ComputedFields: never
                  Insert: {
                    "acknowledged_at"?: string | null,"budget_eur": number,"created_at"?: string,"id"?: string,"period_start": string,"spent_eur": number,"studio_id": string,"threshold_percent": number
                  }
                  Update: {
                    "acknowledged_at"?: string | null,"budget_eur"?: number,"created_at"?: string,"id"?: string,"period_start"?: string,"spent_eur"?: number,"studio_id"?: string,"threshold_percent"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "budget_alerts_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    }
                  ]
                },"campaign_recipients": {
                  Row: {
                    "campaign_id": string,"contact_id": string,"created_at": string,"id": string,"sent_at": string | null,"skip_reason": string | null,"status": string,"studio_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "campaign_id": string,"contact_id": string,"created_at"?: string,"id"?: string,"sent_at"?: string | null,"skip_reason"?: string | null,"status"?: string,"studio_id": string
                  }
                  Update: {
                    "campaign_id"?: string,"contact_id"?: string,"created_at"?: string,"id"?: string,"sent_at"?: string | null,"skip_reason"?: string | null,"status"?: string,"studio_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "campaign_recipients_studio_id_campaign_id_fkey"
      columns: ["studio_id","campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["studio_id","id"]
    },{
      foreignKeyName: "campaign_recipients_studio_id_contact_id_fkey"
      columns: ["studio_id","contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["studio_id","id"]
    },{
      foreignKeyName: "campaign_recipients_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    }
                  ]
                },"campaigns": {
                  Row: {
                    "batch_size": number,"completed_at": string | null,"created_at": string,"created_by": string | null,"daily_limit": number | null,"id": string,"inactive_days": number | null,"kind": string,"name": string,"started_at": string | null,"status": string,"studio_id": string,"template_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_size"?: number,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"daily_limit"?: number | null,"id"?: string,"inactive_days"?: number | null,"kind": string,"name": string,"started_at"?: string | null,"status"?: string,"studio_id": string,"template_id": string,"updated_at"?: string
                  }
                  Update: {
                    "batch_size"?: number,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"daily_limit"?: number | null,"id"?: string,"inactive_days"?: number | null,"kind"?: string,"name"?: string,"started_at"?: string | null,"status"?: string,"studio_id"?: string,"template_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "campaigns_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "campaigns_studio_id_template_id_fkey"
      columns: ["studio_id","template_id"]
isOneToOne: false
      referencedRelation: "message_templates"
      referencedColumns: ["studio_id","id"]
    }
                  ]
                },"chatwoot_links": {
                  Row: {
                    "account_id": number,"agent_bot_id": number | null,"api_token_ciphertext": string | null,"bot_token_ciphertext": string | null,"channel_accounts": NonNullable<Json>,"channels_synced_at": string | null,"connected_channels": (string)[],"created_at": string,"handoff_label": string,"handoff_team_id": number | null,"last_event_at": string | null,"status": string,"studio_id": string,"updated_at": string,"web_inbox_id": number | null,"web_live_at": string | null,"web_widget_token": string | null,"webhook_secret_ciphertext": string | null,"webhook_token_hash": string,"whatsapp_inbox_id": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": number,"agent_bot_id"?: number | null,"api_token_ciphertext"?: string | null,"bot_token_ciphertext"?: string | null,"channel_accounts"?: NonNullable<Json>,"channels_synced_at"?: string | null,"connected_channels"?: (string)[],"created_at"?: string,"handoff_label"?: string,"handoff_team_id"?: number | null,"last_event_at"?: string | null,"status"?: string,"studio_id": string,"updated_at"?: string,"web_inbox_id"?: number | null,"web_live_at"?: string | null,"web_widget_token"?: string | null,"webhook_secret_ciphertext"?: string | null,"webhook_token_hash": string,"whatsapp_inbox_id"?: number | null
                  }
                  Update: {
                    "account_id"?: number,"agent_bot_id"?: number | null,"api_token_ciphertext"?: string | null,"bot_token_ciphertext"?: string | null,"channel_accounts"?: NonNullable<Json>,"channels_synced_at"?: string | null,"connected_channels"?: (string)[],"created_at"?: string,"handoff_label"?: string,"handoff_team_id"?: number | null,"last_event_at"?: string | null,"status"?: string,"studio_id"?: string,"updated_at"?: string,"web_inbox_id"?: number | null,"web_live_at"?: string | null,"web_widget_token"?: string | null,"webhook_secret_ciphertext"?: string | null,"webhook_token_hash"?: string,"whatsapp_inbox_id"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "chatwoot_links_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: true
      referencedRelation: "studios"
      referencedColumns: ["id"]
    }
                  ]
                },"communication_permissions": {
                  Row: {
                    "consent_at": string | null,"consent_method": string | null,"consent_note": string | null,"contact_id": string,"evidence_message_id": string | null,"id": string,"kind": string,"source": string,"status": string,"studio_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "consent_at"?: string | null,"consent_method"?: string | null,"consent_note"?: string | null,"contact_id": string,"evidence_message_id"?: string | null,"id"?: string,"kind": string,"source": string,"status": string,"studio_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "consent_at"?: string | null,"consent_method"?: string | null,"consent_note"?: string | null,"contact_id"?: string,"evidence_message_id"?: string | null,"id"?: string,"kind"?: string,"source"?: string,"status"?: string,"studio_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "communication_permissions_evidence_message_id_fkey"
      columns: ["evidence_message_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "communication_permissions_studio_id_contact_id_fkey"
      columns: ["studio_id","contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["studio_id","id"]
    },{
      foreignKeyName: "communication_permissions_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    }
                  ]
                },"contacts": {
                  Row: {
                    "anonymized_at": string | null,"chatwoot_contact_id": number | null,"created_at": string,"display_name": string,"id": string,"is_test": boolean,"last_visit_at": string | null,"lifecycle": string,"notes": string,"phone": string | null,"source": string,"studio_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "anonymized_at"?: string | null,"chatwoot_contact_id"?: number | null,"created_at"?: string,"display_name": string,"id"?: string,"is_test"?: boolean,"last_visit_at"?: string | null,"lifecycle"?: string,"notes"?: string,"phone"?: string | null,"source": string,"studio_id": string,"updated_at"?: string
                  }
                  Update: {
                    "anonymized_at"?: string | null,"chatwoot_contact_id"?: number | null,"created_at"?: string,"display_name"?: string,"id"?: string,"is_test"?: boolean,"last_visit_at"?: string | null,"lifecycle"?: string,"notes"?: string,"phone"?: string | null,"source"?: string,"studio_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "contacts_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    }
                  ]
                },"conversations": {
                  Row: {
                    "ai_epoch": number,"assigned_user_id": string | null,"assistant_state": NonNullable<Json>,"channel": string,"chatwoot_conversation_id": number | null,"contact_id": string,"created_at": string,"handoff_reason": string | null,"id": string,"last_message_at": string,"status": string,"studio_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ai_epoch"?: number,"assigned_user_id"?: string | null,"assistant_state"?: NonNullable<Json>,"channel"?: string,"chatwoot_conversation_id"?: number | null,"contact_id": string,"created_at"?: string,"handoff_reason"?: string | null,"id"?: string,"last_message_at"?: string,"status"?: string,"studio_id": string
                  }
                  Update: {
                    "ai_epoch"?: number,"assigned_user_id"?: string | null,"assistant_state"?: NonNullable<Json>,"channel"?: string,"chatwoot_conversation_id"?: number | null,"contact_id"?: string,"created_at"?: string,"handoff_reason"?: string | null,"id"?: string,"last_message_at"?: string,"status"?: string,"studio_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversations_studio_id_contact_id_fkey"
      columns: ["studio_id","contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["studio_id","id"]
    },{
      foreignKeyName: "conversations_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    }
                  ]
                },"inbound_events": {
                  Row: {
                    "external_id": string,"id": string,"provider": string,"received_at": string,"studio_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "external_id": string,"id"?: string,"provider": string,"received_at"?: string,"studio_id"?: string | null
                  }
                  Update: {
                    "external_id"?: string,"id"?: string,"provider"?: string,"received_at"?: string,"studio_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "inbound_events_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    }
                  ]
                },"knowledge_items": {
                  Row: {
                    "content": string,"id": string,"key": string,"sort": number,"studio_id": string,"title": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "content": string,"id"?: string,"key": string,"sort"?: number,"studio_id": string,"title": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "content"?: string,"id"?: string,"key"?: string,"sort"?: number,"studio_id"?: string,"title"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "knowledge_items_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    }
                  ]
                },"marketing_sends": {
                  Row: {
                    "campaign_id": string | null,"contact_id": string,"id": string,"quarter": string,"sent_at": string,"studio_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "campaign_id"?: string | null,"contact_id": string,"id"?: string,"quarter": string,"sent_at"?: string,"studio_id": string
                  }
                  Update: {
                    "campaign_id"?: string | null,"contact_id"?: string,"id"?: string,"quarter"?: string,"sent_at"?: string,"studio_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "marketing_sends_studio_id_contact_id_fkey"
      columns: ["studio_id","contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["studio_id","id"]
    },{
      foreignKeyName: "marketing_sends_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    }
                  ]
                },"mcp_tokens": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"last_used_at": string | null,"name": string,"revoked_at": string | null,"scopes": (string)[],"studio_id": string,"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"last_used_at"?: string | null,"name": string,"revoked_at"?: string | null,"scopes"?: (string)[],"studio_id": string,"token_hash": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"last_used_at"?: string | null,"name"?: string,"revoked_at"?: string | null,"scopes"?: (string)[],"studio_id"?: string,"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mcp_tokens_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    }
                  ]
                },"membership_flows": {
                  Row: {
                    "completed_at": string | null,"contact_id": string,"conversation_id": string | null,"created_at": string,"id": string,"link_sent_at": string | null,"opened_at": string | null,"plan_code": string | null,"status": string,"studio_id": string,"token": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "completed_at"?: string | null,"contact_id": string,"conversation_id"?: string | null,"created_at"?: string,"id"?: string,"link_sent_at"?: string | null,"opened_at"?: string | null,"plan_code"?: string | null,"status"?: string,"studio_id": string,"token"?: string,"updated_at"?: string
                  }
                  Update: {
                    "completed_at"?: string | null,"contact_id"?: string,"conversation_id"?: string | null,"created_at"?: string,"id"?: string,"link_sent_at"?: string | null,"opened_at"?: string | null,"plan_code"?: string | null,"status"?: string,"studio_id"?: string,"token"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "membership_flows_studio_id_contact_id_fkey"
      columns: ["studio_id","contact_id"]
isOneToOne: true
      referencedRelation: "contacts"
      referencedColumns: ["studio_id","id"]
    },{
      foreignKeyName: "membership_flows_studio_id_conversation_id_fkey"
      columns: ["studio_id","conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["studio_id","id"]
    },{
      foreignKeyName: "membership_flows_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    }
                  ]
                },"message_templates": {
                  Row: {
                    "body": string,"category": string,"created_at": string,"id": string,"language": string,"name": string,"status": string,"studio_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"category"?: string,"created_at"?: string,"id"?: string,"language"?: string,"name": string,"status"?: string,"studio_id": string,"updated_at"?: string
                  }
                  Update: {
                    "body"?: string,"category"?: string,"created_at"?: string,"id"?: string,"language"?: string,"name"?: string,"status"?: string,"studio_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "message_templates_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    }
                  ]
                },"messages": {
                  Row: {
                    "author_user_id": string | null,"body": string,"conversation_id": string,"created_at": string,"delivery_attempts": number,"delivery_error": string | null,"delivery_status": string,"delivery_updated_at": string | null,"external_id": string | null,"id": string,"meta": NonNullable<Json>,"role": string,"studio_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_user_id"?: string | null,"body": string,"conversation_id": string,"created_at"?: string,"delivery_attempts"?: number,"delivery_error"?: string | null,"delivery_status"?: string,"delivery_updated_at"?: string | null,"external_id"?: string | null,"id"?: string,"meta"?: NonNullable<Json>,"role": string,"studio_id": string
                  }
                  Update: {
                    "author_user_id"?: string | null,"body"?: string,"conversation_id"?: string,"created_at"?: string,"delivery_attempts"?: number,"delivery_error"?: string | null,"delivery_status"?: string,"delivery_updated_at"?: string | null,"external_id"?: string | null,"id"?: string,"meta"?: NonNullable<Json>,"role"?: string,"studio_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "messages_studio_id_conversation_id_fkey"
      columns: ["studio_id","conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["studio_id","id"]
    },{
      foreignKeyName: "messages_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    }
                  ]
                },"outbound_actions": {
                  Row: {
                    "attempts": number,"conversation_id": string,"created_at": string,"id": string,"kind": string,"last_error": string | null,"payload": NonNullable<Json>,"status": string,"studio_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"conversation_id": string,"created_at"?: string,"id"?: string,"kind": string,"last_error"?: string | null,"payload"?: NonNullable<Json>,"status"?: string,"studio_id": string,"updated_at"?: string
                  }
                  Update: {
                    "attempts"?: number,"conversation_id"?: string,"created_at"?: string,"id"?: string,"kind"?: string,"last_error"?: string | null,"payload"?: NonNullable<Json>,"status"?: string,"studio_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "outbound_actions_studio_id_conversation_id_fkey"
      columns: ["studio_id","conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["studio_id","id"]
    },{
      foreignKeyName: "outbound_actions_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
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
                },"scheduled_followups": {
                  Row: {
                    "contact_id": string,"conversation_id": string,"created_at": string,"due_at": string,"id": string,"kind": string,"sent_at": string | null,"status": string,"status_reason": string | null,"studio_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "contact_id": string,"conversation_id": string,"created_at"?: string,"due_at": string,"id"?: string,"kind": string,"sent_at"?: string | null,"status"?: string,"status_reason"?: string | null,"studio_id": string,"updated_at"?: string
                  }
                  Update: {
                    "contact_id"?: string,"conversation_id"?: string,"created_at"?: string,"due_at"?: string,"id"?: string,"kind"?: string,"sent_at"?: string | null,"status"?: string,"status_reason"?: string | null,"studio_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "scheduled_followups_studio_id_contact_id_fkey"
      columns: ["studio_id","contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["studio_id","id"]
    },{
      foreignKeyName: "scheduled_followups_studio_id_conversation_id_fkey"
      columns: ["studio_id","conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["studio_id","id"]
    },{
      foreignKeyName: "scheduled_followups_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    }
                  ]
                },"services": {
                  Row: {
                    "active": boolean,"code": string,"duration_minutes": number,"id": string,"name": string,"studio_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"code": string,"duration_minutes": number,"id"?: string,"name": string,"studio_id": string
                  }
                  Update: {
                    "active"?: boolean,"code"?: string,"duration_minutes"?: number,"id"?: string,"name"?: string,"studio_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "services_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    }
                  ]
                },"staff_invitations": {
                  Row: {
                    "accepted_at": string | null,"accepted_by": string | null,"created_at": string,"email": string,"expires_at": string,"id": string,"invited_by": string | null,"revoked_at": string | null,"role": string,"studio_id": string,"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"created_at"?: string,"email": string,"expires_at"?: string,"id"?: string,"invited_by"?: string | null,"revoked_at"?: string | null,"role": string,"studio_id": string,"token_hash": string
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"created_at"?: string,"email"?: string,"expires_at"?: string,"id"?: string,"invited_by"?: string | null,"revoked_at"?: string | null,"role"?: string,"studio_id"?: string,"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_invitations_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    }
                  ]
                },"staff_memberships": {
                  Row: {
                    "created_at": string,"display_name": string,"id": string,"role": string,"studio_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_name": string,"id"?: string,"role": string,"studio_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"display_name"?: string,"id"?: string,"role"?: string,"studio_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_memberships_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    }
                  ]
                },"studio_subscriptions": {
                  Row: {
                    "billing_account_id": string | null,"created_at": string,"current_period_end": string | null,"overage_policy": string,"plan_code": string,"status": string,"stripe_subscription_id": string | null,"studio_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "billing_account_id"?: string | null,"created_at"?: string,"current_period_end"?: string | null,"overage_policy"?: string,"plan_code": string,"status"?: string,"stripe_subscription_id"?: string | null,"studio_id": string,"updated_at"?: string
                  }
                  Update: {
                    "billing_account_id"?: string | null,"created_at"?: string,"current_period_end"?: string | null,"overage_policy"?: string,"plan_code"?: string,"status"?: string,"stripe_subscription_id"?: string | null,"studio_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "studio_subscriptions_billing_account_id_fkey"
      columns: ["billing_account_id"]
isOneToOne: false
      referencedRelation: "billing_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "studio_subscriptions_plan_code_fkey"
      columns: ["plan_code"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "studio_subscriptions_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: true
      referencedRelation: "studios"
      referencedColumns: ["id"]
    }
                  ]
                },"studios": {
                  Row: {
                    "address_form": string,"assistant_enabled": boolean,"assistant_name": string,"booking_lead_minutes": number,"created_at": string,"crm_provider": string,"followup_enabled": boolean,"id": string,"marketing_broadcasts_enabled": boolean,"name": string,"onboarding_completed_at": string | null,"retention_days_closed_conversations": number | null,"savings_hourly_rate_eur": number,"savings_minutes_per_reply": number,"slug": string | null,"timezone": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_form"?: string,"assistant_enabled"?: boolean,"assistant_name"?: string,"booking_lead_minutes"?: number,"created_at"?: string,"crm_provider"?: string,"followup_enabled"?: boolean,"id"?: string,"marketing_broadcasts_enabled"?: boolean,"name": string,"onboarding_completed_at"?: string | null,"retention_days_closed_conversations"?: number | null,"savings_hourly_rate_eur"?: number,"savings_minutes_per_reply"?: number,"slug"?: string | null,"timezone"?: string
                  }
                  Update: {
                    "address_form"?: string,"assistant_enabled"?: boolean,"assistant_name"?: string,"booking_lead_minutes"?: number,"created_at"?: string,"crm_provider"?: string,"followup_enabled"?: boolean,"id"?: string,"marketing_broadcasts_enabled"?: boolean,"name"?: string,"onboarding_completed_at"?: string | null,"retention_days_closed_conversations"?: number | null,"savings_hourly_rate_eur"?: number,"savings_minutes_per_reply"?: number,"slug"?: string | null,"timezone"?: string
                  }
                  Relationships: [
                    
                  ]
                },"trainer_availability": {
                  Row: {
                    "end_time": string,"id": string,"start_time": string,"studio_id": string,"trainer_id": string,"weekday": number
                  }
                  ComputedFields: never
                  Insert: {
                    "end_time": string,"id"?: string,"start_time": string,"studio_id": string,"trainer_id": string,"weekday": number
                  }
                  Update: {
                    "end_time"?: string,"id"?: string,"start_time"?: string,"studio_id"?: string,"trainer_id"?: string,"weekday"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "trainer_availability_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "trainer_availability_studio_id_trainer_id_fkey"
      columns: ["studio_id","trainer_id"]
isOneToOne: false
      referencedRelation: "trainers"
      referencedColumns: ["studio_id","id"]
    }
                  ]
                },"trainers": {
                  Row: {
                    "active": boolean,"color": string,"id": string,"name": string,"studio_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"color"?: string,"id"?: string,"name": string,"studio_id": string
                  }
                  Update: {
                    "active"?: boolean,"color"?: string,"id"?: string,"name"?: string,"studio_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "trainers_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_events": {
                  Row: {
                    "cost_eur": number,"created_at": string,"id": number,"kind": string,"studio_id": string,"units": number
                  }
                  ComputedFields: never
                  Insert: {
                    "cost_eur"?: number,"created_at"?: string,"id"?: never,"kind": string,"studio_id": string,"units"?: number
                  }
                  Update: {
                    "cost_eur"?: number,"created_at"?: string,"id"?: never,"kind"?: string,"studio_id"?: string,"units"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_events_studio_id_fkey"
      columns: ["studio_id"]
isOneToOne: false
      referencedRelation: "studios"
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
{ Args: { "p_now": string,"p_studio_id": string }; Returns: number
                           },
"assistant_append_message":
{ Args: { "p_body": string,"p_conversation_id": string,"p_expected_epoch": number,"p_meta"?: Json,"p_studio_id": string }; Returns: string
                           },
"assistant_handoff":
{ Args: { "p_conversation_id": string,"p_customer_text": string,"p_expected_epoch": number,"p_reason": string,"p_studio_id": string }; Returns: boolean
                           },
"assistant_set_state":
{ Args: { "p_conversation_id": string,"p_expected_epoch": number,"p_state": Json,"p_studio_id": string }; Returns: boolean
                           },
"book_appointment":
{ Args: { "p_contact_id": string,"p_conversation_id": string,"p_created_by": string,"p_idempotency_key": string,"p_service_id": string,"p_starts_at": string,"p_studio_id": string,"p_trainer_id": string }; Returns: {
              "appointment_id": string,"status": string
            }[]
                           },
"campaign_claim_batch":
{ Args: { "p_campaign_id": string,"p_limit": number,"p_quarter": string,"p_studio_id": string }; Returns: {
              "chatwoot_contact_id": number,"contact_id": string,"display_name": string,"phone": string,"recipient_id": string
            }[]
                           },
"campaign_complete_recipient":
{ Args: { "p_error": string,"p_ok": boolean,"p_quarter": string,"p_recipient_id": string,"p_studio_id": string }; Returns: undefined
                           },
"campaign_record_message":
{ Args: { "p_body": string,"p_chatwoot_conversation_id"?: number,"p_contact_id": string,"p_simulated": boolean,"p_studio_id": string,"p_template": string }; Returns: string
                           },
"channel_apply_chatwoot_status":
{ Args: { "p_chatwoot_status": string,"p_conversation_id": string,"p_studio_id": string }; Returns: string
                           },
"channel_prepare_membership_link":
{ Args: { "p_contact_id": string,"p_conversation_id": string,"p_studio_id": string }; Returns: {
              "status": string,"token": string
            }[]
                           },
"channel_record_customer_message":
{ Args: { "p_body": string,"p_conversation_id": string,"p_external_id": string,"p_provider": string,"p_studio_id": string }; Returns: {
              "ai_epoch": number,"duplicate": boolean,"message_id": string,"status": string
            }[]
                           },
"channel_record_opt_out":
{ Args: { "p_contact_id": string,"p_conversation_id": string,"p_message_id": string,"p_studio_id": string }; Returns: boolean
                           },
"channel_record_staff_message":
{ Args: { "p_author_name": string,"p_body": string,"p_conversation_id": string,"p_external_id": string,"p_studio_id": string }; Returns: boolean
                           },
"channel_upsert_chatwoot_conversation":
{ Args: { "p_channel": string,"p_chatwoot_contact_id": number,"p_chatwoot_conversation_id": number,"p_display_name": string,"p_phone": string,"p_studio_id": string }; Returns: {
              "contact_id": string,"conversation_id": string,"created": boolean
            }[]
                           },
"followup_grant_consent":
{ Args: { "p_contact_id": string,"p_conversation_id": string,"p_due_at": string,"p_message_id": string,"p_studio_id": string }; Returns: boolean
                           },
"membership_record_event":
{ Args: { "p_event": string,"p_external_id": string,"p_token": string }; Returns: string
                           },
"outbox_claim_actions":
{ Args: { "p_limit"?: number,"p_studio_id": string }; Returns: {
              "action_id": string,"attempts": number,"chatwoot_conversation_id": number,"conversation_id": string,"kind": string,"payload": Json
            }[]
                           },
"outbox_claim_messages":
{ Args: { "p_limit"?: number,"p_studio_id": string }; Returns: {
              "attempts": number,"body": string,"chatwoot_conversation_id": number,"conversation_id": string,"message_id": string,"meta": Json,"role": string
            }[]
                           },
"outbox_complete_action":
{ Args: { "p_action_id": string,"p_error": string,"p_ok": boolean,"p_studio_id": string }; Returns: undefined
                           },
"outbox_complete_message":
{ Args: { "p_error": string,"p_external_id": string,"p_message_id": string,"p_ok": boolean,"p_studio_id": string }; Returns: undefined
                           },
"process_due_followups":
{ Args: { "p_now": string,"p_reminder_text": string,"p_studio_id": string }; Returns: Json
                           },
"purge_test_appointments":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"staff_anonymize_contact":
{ Args: { "p_contact_id": string }; Returns: undefined
                           },
"staff_cancel_appointment":
{ Args: { "p_appointment_id": string }; Returns: undefined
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
              "email": string,"role": string,"state": string,"studio_name": string
            }[]
                           },
"staff_invite_member":
{ Args: { "p_email": string,"p_role": string,"p_studio_id": string }; Returns: {
              "invitation_id": string,"token": string
            }[]
                           },
"staff_remove_member":
{ Args: { "p_studio_id": string,"p_user_id": string }; Returns: undefined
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
"staff_take_over":
{ Args: { "p_conversation_id": string }; Returns: undefined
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
