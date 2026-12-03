/**
 * WhatsApp Settings Controller
 * Handles CRUD for per-tenant WhatsApp Business Cloud API credentials
 * and dispatches test messages.
 */

const crypto = require('crypto');
const db = require('../config/db');
const accessScopeService = require('../services/accessScopeService');
const notificationService = require('../services/notificationService');
const {
  sendTestMessage,
  sendDirectTextMessage,
  downloadAndStoreMedia,
  syncWabaPhoneNumbers,
  resolveActualPhoneNumberId,
  diagnoseWhatsAppConnection,
  fetchApprovedTemplates,
  broadcastWhatsAppCampaign,
  normalisePhone,
  callWhatsAppApi
} = require('../services/whatsappService');

// ---------------------------------------------------------------------------
// Ensure the settings and campaigns tables exist (lazy migration)
// ---------------------------------------------------------------------------
let tableReady = false;
let tableEnsuringPromise = null;

async function ensureWhatsAppTable() {
  // Verified path has explicit migration, never request-time DDL.
  if(process.env.WHATSAPP_VERIFIED_ONBOARDING==='true')return;
  if (tableReady) return;
  if (tableEnsuringPromise) return tableEnsuringPromise;

  tableEnsuringPromise = (async () => {
    const safeExec = async (sql, label) => {
      try {
        await db.query(sql);
      } catch (e) {
        console.warn(`[WhatsApp Schema ${label || ''}]:`, e.message);
      }
    };

    // 0. UUID extensions & compatibility polyfill
    await safeExec(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp";`, 'uuid-ossp extension');
    await safeExec(`CREATE EXTENSION IF NOT EXISTS "pgcrypto";`, 'pgcrypto extension');

    // Universal polyfill: Ensure gen_random_uuid() is always available on any Postgres version
    await safeExec(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'gen_random_uuid') THEN
          IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'uuid_generate_v4') THEN
            CREATE OR REPLACE FUNCTION gen_random_uuid() RETURNS uuid AS 'SELECT uuid_generate_v4();' LANGUAGE sql;
          ELSE
            CREATE OR REPLACE FUNCTION gen_random_uuid() RETURNS uuid AS 'SELECT md5(random()::text || clock_timestamp()::text)::uuid;' LANGUAGE sql;
          END IF;
        END IF;
      END $$;
    `, 'gen_random_uuid polyfill');

    // 1. WhatsApp Settings Table
    await safeExec(`
      CREATE TABLE IF NOT EXISTS whatsapp_settings (
        tenant_id             UUID        PRIMARY KEY,
        phone_number_id       VARCHAR(255) NOT NULL DEFAULT '',
        waba_id               VARCHAR(255) NOT NULL DEFAULT '',
        access_token          TEXT         NOT NULL DEFAULT '',
        template_name         VARCHAR(100) NOT NULL DEFAULT '',
        template_language_ar  VARCHAR(20)  NOT NULL DEFAULT 'ar',
        template_language_en  VARCHAR(20)  NOT NULL DEFAULT 'en_US',
        send_arabic           BOOLEAN      NOT NULL DEFAULT TRUE,
        send_english          BOOLEAN      NOT NULL DEFAULT FALSE,
        default_country_code  VARCHAR(10)  NOT NULL DEFAULT '20',
        is_active             BOOLEAN      NOT NULL DEFAULT FALSE,
        created_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `, 'create whatsapp_settings');

    await safeExec(`ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS waba_id VARCHAR(255) DEFAULT '';`, 'alter settings waba_id');
    await safeExec(`ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS meta_app_secret TEXT;`, 'alter settings meta_app_secret');
    await safeExec(`ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS meta_webhook_verify_token TEXT;`, 'alter settings meta_webhook_verify_token');
    await safeExec(`ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS connection_type VARCHAR(30) NOT NULL DEFAULT 'cloud_api';`, 'settings col connection_type');
    await safeExec(`ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS coexistence_status VARCHAR(50) DEFAULT 'unlinked';`, 'settings col coexistence_status');
    await safeExec(`ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS coexistence_metadata JSONB DEFAULT '{}'::jsonb;`, 'settings col coexistence_metadata');
    await safeExec(`CREATE INDEX IF NOT EXISTS idx_whatsapp_settings_tenant_id ON whatsapp_settings(tenant_id);`, 'index settings tenant');

    // 2. WhatsApp Campaigns Table
    await safeExec(`
      CREATE TABLE IF NOT EXISTS whatsapp_campaigns (
        id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id         UUID,
        name              VARCHAR(255) NOT NULL,
        template_name     VARCHAR(100) NOT NULL,
        language_code     VARCHAR(20) NOT NULL DEFAULT 'en',
        filter_criteria   JSONB DEFAULT '{}',
        total_recipients  INTEGER DEFAULT 0,
        successful_count  INTEGER DEFAULT 0,
        failed_count      INTEGER DEFAULT 0,
        status            VARCHAR(50) DEFAULT 'completed',
        created_by        INTEGER,
        created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `, 'create whatsapp_campaigns');
    await safeExec(`CREATE INDEX IF NOT EXISTS idx_whatsapp_campaigns_tenant_id ON whatsapp_campaigns(tenant_id);`, 'index campaigns tenant');

    // 3. WhatsApp Campaign Recipients Table
    await safeExec(`
      CREATE TABLE IF NOT EXISTS whatsapp_campaign_recipients (
        id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        campaign_id   UUID,
        customer_id   INTEGER,
        customer_name VARCHAR(255) DEFAULT '',
        phone         VARCHAR(50) NOT NULL,
        status        VARCHAR(50) DEFAULT 'pending',
        message_id    VARCHAR(255),
        error_message TEXT,
        sent_at       TIMESTAMPTZ
      );
    `, 'create whatsapp_campaign_recipients');
    await safeExec(`CREATE INDEX IF NOT EXISTS idx_whatsapp_recipients_campaign_id ON whatsapp_campaign_recipients(campaign_id);`, 'index recipients campaign');

    // 4. WhatsApp Accounts Table (Multi-number support)
    await safeExec(`
      CREATE TABLE IF NOT EXISTS whatsapp_accounts (
        id SERIAL PRIMARY KEY,
        tenant_id UUID,
        branch_id VARCHAR(255),
        phone_number_id VARCHAR(100) NOT NULL,
        display_phone_number VARCHAR(50) NOT NULL,
        verified_name VARCHAR(255),
        label VARCHAR(100),
        access_token TEXT,
        is_default BOOLEAN DEFAULT FALSE,
        is_active BOOLEAN DEFAULT TRUE,
        quality_rating VARCHAR(50),
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `, 'create whatsapp_accounts');

    await safeExec(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'unique_tenant_whatsapp_phone_number'
        ) THEN
          ALTER TABLE whatsapp_accounts ADD CONSTRAINT unique_tenant_whatsapp_phone_number UNIQUE (tenant_id, phone_number_id);
        END IF;
      END $$;
    `, 'unique constraint whatsapp_accounts');

    await safeExec(`ALTER TABLE whatsapp_accounts ADD COLUMN IF NOT EXISTS connection_type VARCHAR(30) NOT NULL DEFAULT 'cloud_api';`, 'accounts col connection_type');
    await safeExec(`ALTER TABLE whatsapp_accounts ADD COLUMN IF NOT EXISTS coexistence_status VARCHAR(50) DEFAULT 'unlinked';`, 'accounts col coexistence_status');
    await safeExec(`ALTER TABLE whatsapp_accounts ADD COLUMN IF NOT EXISTS coexistence_metadata JSONB DEFAULT '{}'::jsonb;`, 'accounts col coexistence_metadata');
    await safeExec(`CREATE INDEX IF NOT EXISTS idx_whatsapp_accounts_phone_id ON whatsapp_accounts(phone_number_id);`, 'index accounts phone_id');
    await safeExec(`CREATE INDEX IF NOT EXISTS idx_whatsapp_accounts_tenant ON whatsapp_accounts(tenant_id);`, 'index accounts tenant');
    await safeExec(`CREATE INDEX IF NOT EXISTS idx_whatsapp_accounts_connection_type ON whatsapp_accounts(tenant_id, connection_type);`, 'index accounts connection_type');

    // 5. WhatsApp Conversations Table
    await safeExec(`
      CREATE TABLE IF NOT EXISTS whatsapp_conversations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID,
        branch_id VARCHAR(255),
        account_id INTEGER,
        assigned_user_id INTEGER,
        phone_number VARCHAR(50) NOT NULL,
        contact_name VARCHAR(255),
        customer_id INTEGER,
        last_message_body TEXT,
        last_message_at TIMESTAMPTZ DEFAULT NOW(),
        last_message_direction VARCHAR(10) DEFAULT 'inbound',
        unread_count INTEGER DEFAULT 0,
        window_expires_at TIMESTAMPTZ,
        is_archived BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `, 'create whatsapp_conversations');

    await safeExec(`ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS branch_id VARCHAR(255);`, 'conv col branch_id');
    await safeExec(`ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS account_id INTEGER;`, 'conv col account_id');
    await safeExec(`ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS assigned_user_id INTEGER;`, 'conv col assigned_user_id');
    await safeExec(`ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS phone_number VARCHAR(50);`, 'conv col phone_number');
    await safeExec(`ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS contact_name VARCHAR(255);`, 'conv col contact_name');
    await safeExec(`ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS customer_id INTEGER;`, 'conv col customer_id');
    await safeExec(`ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS last_message_body TEXT;`, 'conv col last_msg_body');
    await safeExec(`ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS last_message_at TIMESTAMPTZ DEFAULT NOW();`, 'conv col last_msg_at');
    await safeExec(`ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS last_message_direction VARCHAR(10) DEFAULT 'inbound';`, 'conv col direction');
    await safeExec(`ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS unread_count INTEGER DEFAULT 0;`, 'conv col unread');
    await safeExec(`ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS window_expires_at TIMESTAMPTZ;`, 'conv col window');
    await safeExec(`ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS is_archived BOOLEAN DEFAULT FALSE;`, 'conv col archived');

    // Unique constraint required for ON CONFLICT (tenant_id, phone_number, account_id)
    await safeExec(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'unique_tenant_account_chat'
        ) THEN
          ALTER TABLE whatsapp_conversations ADD CONSTRAINT unique_tenant_account_chat UNIQUE (tenant_id, phone_number, account_id);
        END IF;
      END $$;
    `, 'conv unique constraint');

    await safeExec(`CREATE INDEX IF NOT EXISTS idx_wa_conv_tenant ON whatsapp_conversations(tenant_id, account_id);`, 'index conv tenant_account');
    await safeExec(`CREATE INDEX IF NOT EXISTS idx_wa_conv_assigned ON whatsapp_conversations(assigned_user_id);`, 'index conv assigned');
    await safeExec(`CREATE INDEX IF NOT EXISTS idx_wa_conv_phone ON whatsapp_conversations(phone_number);`, 'index conv phone');
    await safeExec(`CREATE INDEX IF NOT EXISTS idx_wa_conv_last_msg ON whatsapp_conversations(last_message_at DESC);`, 'index conv last_msg');

    // 6. WhatsApp Messages Table
    await safeExec(`
      CREATE TABLE IF NOT EXISTS whatsapp_messages (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        conversation_id UUID,
        tenant_id UUID,
        account_id INTEGER,
        meta_message_id VARCHAR(255),
        direction VARCHAR(10) NOT NULL DEFAULT 'inbound',
        sender_type VARCHAR(20) NOT NULL DEFAULT 'agent',
        sender_id INTEGER,
        message_type VARCHAR(30) NOT NULL DEFAULT 'text',
        body TEXT,
        template_name VARCHAR(100),
        media_url TEXT,
        status VARCHAR(20) DEFAULT 'sent',
        error_message TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `, 'create whatsapp_messages');

    await safeExec(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS conversation_id UUID;`, 'msg col conv_id');
    await safeExec(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS tenant_id UUID;`, 'msg col tenant_id');
    await safeExec(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS account_id INTEGER;`, 'msg col account_id');
    await safeExec(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS meta_message_id VARCHAR(255);`, 'msg col meta_id');
    await safeExec(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS direction VARCHAR(10) DEFAULT 'inbound';`, 'msg col direction');
    await safeExec(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS sender_type VARCHAR(20) DEFAULT 'agent';`, 'msg col sender_type');
    await safeExec(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS sender_id INTEGER;`, 'msg col sender_id');
    await safeExec(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS message_type VARCHAR(30) DEFAULT 'text';`, 'msg col msg_type');
    await safeExec(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS body TEXT;`, 'msg col body');
    await safeExec(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS template_name VARCHAR(100);`, 'msg col template_name');
    await safeExec(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS media_url TEXT;`, 'msg col media_url');
    await safeExec(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'sent';`, 'msg col status');
    await safeExec(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS error_message TEXT;`, 'msg col error_msg');

    await safeExec(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'unique_meta_message_id'
        ) THEN
          ALTER TABLE whatsapp_messages ADD CONSTRAINT unique_meta_message_id UNIQUE (meta_message_id);
        END IF;
      END $$;
    `, 'msg meta_id unique');

    await safeExec(`CREATE INDEX IF NOT EXISTS idx_wa_msgs_conv ON whatsapp_messages(conversation_id, created_at ASC);`, 'index msgs conv');
    await safeExec(`CREATE INDEX IF NOT EXISTS idx_wa_msgs_meta_id ON whatsapp_messages(meta_message_id);`, 'index msgs meta_id');

    // 7. WhatsApp Automated Greeting in whatsapp_settings
    await safeExec(`ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS auto_greeting_enabled BOOLEAN DEFAULT FALSE;`, 'col auto_greeting_enabled');
    await safeExec(`ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS auto_greeting_triggers TEXT[] DEFAULT ARRAY['meta_lead'];`, 'col auto_greeting_triggers');
    await safeExec(`ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS auto_greeting_template VARCHAR(100);`, 'col auto_greeting_template');
    await safeExec(`ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS auto_greeting_language VARCHAR(10) DEFAULT 'ar';`, 'col auto_greeting_language');
    await safeExec(`ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS variable_mapping JSONB DEFAULT '[]'::jsonb;`, 'col variable_mapping');

    // 8. Bot State in whatsapp_conversations
    await safeExec(`ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS bot_id UUID;`, 'conv col bot_id');
    await safeExec(`ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS bot_session_id UUID;`, 'conv col bot_session_id');
    await safeExec(`ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS bot_status VARCHAR(30) DEFAULT 'idle';`, 'conv col bot_status');

    // 9. WhatsApp Chatbots Table
    await safeExec(`
      CREATE TABLE IF NOT EXISTS whatsapp_chatbots (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL,
        account_id INTEGER REFERENCES whatsapp_accounts(id) ON DELETE SET NULL,
        name VARCHAR(255) NOT NULL,
        description TEXT,
        target_role_key VARCHAR(100) DEFAULT 'sales',
        trigger_type VARCHAR(50) DEFAULT 'keyword',
        trigger_keywords TEXT[] DEFAULT '{}',
        version INTEGER DEFAULT 1,
        is_active BOOLEAN DEFAULT TRUE,
        scenario_nodes JSONB DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `, 'create whatsapp_chatbots');

    await safeExec(`ALTER TABLE whatsapp_chatbots ADD COLUMN IF NOT EXISTS account_id INTEGER REFERENCES whatsapp_accounts(id) ON DELETE SET NULL;`, 'bot col account_id');
    await safeExec(`ALTER TABLE whatsapp_chatbots ADD COLUMN IF NOT EXISTS target_role_key VARCHAR(100) DEFAULT 'sales';`, 'bot col target_role_key');
    await safeExec(`ALTER TABLE whatsapp_chatbots ADD COLUMN IF NOT EXISTS trigger_type VARCHAR(50) DEFAULT 'keyword';`, 'bot col trigger_type');
    await safeExec(`ALTER TABLE whatsapp_chatbots ADD COLUMN IF NOT EXISTS trigger_keywords TEXT[] DEFAULT '{}';`, 'bot col trigger_keywords');
    await safeExec(`ALTER TABLE whatsapp_chatbots ADD COLUMN IF NOT EXISTS version INTEGER DEFAULT 1;`, 'bot col version');
    await safeExec(`ALTER TABLE whatsapp_chatbots ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;`, 'bot col is_active');
    await safeExec(`ALTER TABLE whatsapp_chatbots ADD COLUMN IF NOT EXISTS scenario_nodes JSONB DEFAULT '[]'::jsonb;`, 'bot col scenario_nodes');
    await safeExec(`CREATE INDEX IF NOT EXISTS idx_chatbots_tenant ON whatsapp_chatbots(tenant_id, is_active);`, 'index chatbots tenant');

    // 10. WhatsApp Bot Sessions Table
    await safeExec(`
      CREATE TABLE IF NOT EXISTS whatsapp_bot_sessions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL,
        account_id INTEGER REFERENCES whatsapp_accounts(id) ON DELETE SET NULL,
        bot_id UUID REFERENCES whatsapp_chatbots(id) ON DELETE CASCADE,
        bot_version INTEGER NOT NULL DEFAULT 1,
        conversation_id UUID REFERENCES whatsapp_conversations(id) ON DELETE CASCADE,
        phone_number VARCHAR(50) NOT NULL,
        current_node_id VARCHAR(100),
        collected_data JSONB DEFAULT '{}'::jsonb,
        status VARCHAR(30) DEFAULT 'active',
        last_interaction_at TIMESTAMPTZ DEFAULT NOW(),
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `, 'create whatsapp_bot_sessions');

    await safeExec(`ALTER TABLE whatsapp_bot_sessions ADD COLUMN IF NOT EXISTS account_id INTEGER REFERENCES whatsapp_accounts(id) ON DELETE SET NULL;`, 'session col account_id');
    await safeExec(`ALTER TABLE whatsapp_bot_sessions ADD COLUMN IF NOT EXISTS bot_version INTEGER NOT NULL DEFAULT 1;`, 'session col bot_version');
    await safeExec(`ALTER TABLE whatsapp_bot_sessions ADD COLUMN IF NOT EXISTS status VARCHAR(30) DEFAULT 'active';`, 'session col status');
    await safeExec(`ALTER TABLE whatsapp_bot_sessions ADD COLUMN IF NOT EXISTS collected_data JSONB DEFAULT '{}'::jsonb;`, 'session col collected_data');
    await safeExec(`CREATE INDEX IF NOT EXISTS idx_bot_sessions_lookup ON whatsapp_bot_sessions(tenant_id, phone_number, account_id, status);`, 'index bot sessions');

    tableReady = true;
  })();

  try {
    await tableEnsuringPromise;
  } finally {
    tableEnsuringPromise = null;
  }
}

// ---------------------------------------------------------------------------
// GET /api/whatsapp/settings
// ---------------------------------------------------------------------------
exports.getWhatsAppSettings = async (req, res) => {
  await ensureWhatsAppTable();
  const tenantId = req.user.tenant_id;

  try {
    const result = await db.query(
      `SELECT
         phone_number_id,
         waba_id,
         template_name,
         template_language_ar,
         template_language_en,
         send_arabic,
         send_english,
         default_country_code,
         is_active,
         access_token,
         meta_webhook_verify_token,
         auto_greeting_enabled,
         auto_greeting_triggers,
         auto_greeting_template,
         auto_greeting_language,
         COALESCE(connection_type, 'cloud_api') AS connection_type,
         coexistence_status,
         coexistence_metadata,
         (access_token IS NOT NULL AND access_token <> '') AS has_access_token
       FROM whatsapp_settings
       WHERE tenant_id::text = $1::text`,
      [tenantId]
    );

    if (result.rows.length === 0) {
      return res.json({
        status: 'success',
        data: {
          phone_number_id: '',
          waba_id: '',
          template_name: '',
          template_language_ar: 'ar',
          template_language_en: 'en_US',
          send_arabic: true,
          send_english: false,
          default_country_code: '20',
          is_active: false,
          has_access_token: false,
          token_preview: '',
          connection_type: 'cloud_api',
          coexistence_status: 'unlinked',
          coexistence_metadata: {},
          auto_greeting_enabled: false,
          auto_greeting_triggers: ['meta_lead'],
          auto_greeting_template: '',
          auto_greeting_language: 'ar'
        }
      });
    }

    const row = result.rows[0];
    const rawToken = row.access_token || '';
    const tokenPreview = rawToken.length > 10
      ? `${rawToken.slice(0, 6)}••••••••${rawToken.slice(-4)}`
      : (rawToken ? '••••••••' : '');

    delete row.access_token; // Mask full token from API responses

    // Resolve public Meta App ID & Config ID for Embedded Signup SDK initialization
    let metaAppId = process.env.META_APP_ID || '';
    if (!metaAppId) {
      try {
        const metaRes = await db.query(
          `SELECT meta_app_id FROM meta_integration_settings WHERE tenant_id::text = $1::text LIMIT 1`,
          [tenantId]
        );
        metaAppId = metaRes.rows[0]?.meta_app_id || '';
      } catch (mErr) {
        // non-fatal
      }
    }
    const embeddedSignupConfigId = process.env.META_EMBEDDED_SIGNUP_CONFIG_ID || '';
    const coexistenceFeatureEnabled = process.env.ENABLE_WHATSAPP_COEXISTENCE === 'true';

    res.json({
      status: 'success',
      data: {
        ...row,
        token_preview: tokenPreview,
        meta_app_id: metaAppId,
        embedded_signup_config_id: embeddedSignupConfigId,
        coexistence_feature_enabled: coexistenceFeatureEnabled && process.env.WHATSAPP_VERIFIED_ONBOARDING === 'true'
      }
    });
  } catch (err) {
    console.error('[WhatsApp getSettings]', err.message);
    res.status(500).json({ status: 'error', message: err.message });
  }
};

// ---------------------------------------------------------------------------
// POST /api/whatsapp/settings
// ---------------------------------------------------------------------------
exports.updateWhatsAppSettings = async (req, res) => {
  if(process.env.WHATSAPP_VERIFIED_ONBOARDING==='true')return res.status(409).json({status:'error',code:'USE_VERIFIED_ONBOARDING_ATTEMPT',message:'Identity changes require verified onboarding.'});
  await ensureWhatsAppTable();
  const tenantId = req.user.tenant_id;

  const {
    phone_number_id,
    waba_id,
    access_token,
    template_name,
    template_language_ar,
    template_language_en,
    send_arabic,
    send_english,
    default_country_code,
    is_active,
    auto_greeting_enabled = false,
    auto_greeting_triggers = ['meta_lead'],
    auto_greeting_template = '',
    auto_greeting_language = 'ar',
    variable_mapping = []
  } = req.body;

  if (!phone_number_id || !phone_number_id.trim()) {
    return res.status(400).json({ status: 'error', message: 'Phone Number ID is required' });
  }
  if (!template_name || !template_name.trim()) {
    return res.status(400).json({ status: 'error', message: 'Template Name is required' });
  }

  const cleanToken = (access_token || '').trim();

  try {
    let cleanLangAr = (template_language_ar || 'ar').trim();
    if (!cleanLangAr || cleanLangAr.length > 7 || !/^[a-z]{2}(_[A-Z]{2})?$/.test(cleanLangAr)) {
      cleanLangAr = 'ar';
    }
    let cleanLangEn = (template_language_en || 'en_US').trim();
    if (!cleanLangEn || cleanLangEn.length > 7 || !/^[a-z]{2}(_[A-Z]{2})?$/.test(cleanLangEn)) {
      cleanLangEn = 'en_US';
    }

    await db.query(
      `INSERT INTO whatsapp_settings (
         tenant_id, phone_number_id, waba_id, access_token,
         template_name, template_language_ar, template_language_en,
         send_arabic, send_english, default_country_code, is_active,
         auto_greeting_enabled, auto_greeting_triggers, auto_greeting_template, auto_greeting_language,
         variable_mapping, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW())
       ON CONFLICT (tenant_id) DO UPDATE SET
         phone_number_id        = EXCLUDED.phone_number_id,
         waba_id                = EXCLUDED.waba_id,
         access_token           = CASE 
                                    WHEN EXCLUDED.access_token <> '' THEN EXCLUDED.access_token 
                                    ELSE whatsapp_settings.access_token 
                                  END,
         template_name          = EXCLUDED.template_name,
         template_language_ar   = EXCLUDED.template_language_ar,
         template_language_en   = EXCLUDED.template_language_en,
         send_arabic            = EXCLUDED.send_arabic,
         send_english           = EXCLUDED.send_english,
         default_country_code   = EXCLUDED.default_country_code,
         is_active              = EXCLUDED.is_active,
         auto_greeting_enabled  = EXCLUDED.auto_greeting_enabled,
         auto_greeting_triggers = EXCLUDED.auto_greeting_triggers,
         auto_greeting_template = EXCLUDED.auto_greeting_template,
         auto_greeting_language = EXCLUDED.auto_greeting_language,
         variable_mapping       = COALESCE(EXCLUDED.variable_mapping, whatsapp_settings.variable_mapping),
         updated_at             = NOW()`,
      [
        tenantId,
        phone_number_id.trim(),
        (waba_id || '').trim(),
        cleanToken,
        template_name.trim(),
        cleanLangAr,
        cleanLangEn,
        send_arabic !== false,
        send_english === true,
        (default_country_code || '20').trim(),
        is_active === true,
        Boolean(auto_greeting_enabled),
        Array.isArray(auto_greeting_triggers) ? auto_greeting_triggers : ['meta_lead'],
        (auto_greeting_template || '').trim(),
        (auto_greeting_language || 'ar').trim(),
        JSON.stringify(Array.isArray(variable_mapping) ? variable_mapping : [])
      ]
    );

    const tokenPreview = cleanToken.length > 10
      ? `${cleanToken.slice(0, 6)}••••••••${cleanToken.slice(-4)}`
      : (cleanToken ? '••••••••' : '');

    res.json({
      status: 'success',
      message: 'WhatsApp settings saved successfully',
      data: {
        has_access_token: true,
        token_preview: tokenPreview
      }
    });
  } catch (err) {
    console.error('[WhatsApp updateSettings]', err.message);
    res.status(500).json({ status: 'error', message: err.message });
  }
};

// ---------------------------------------------------------------------------
// POST /api/whatsapp/test
// Sends a real test message so the admin can verify everything is wired up
// ---------------------------------------------------------------------------
exports.sendTestWhatsApp = async (req, res) => {
  await ensureWhatsAppTable();
  const tenantId = req.user.tenant_id;

  const { to_phone, language, language_code, template_name } = req.body;

  if (!to_phone) {
    return res.status(400).json({ status: 'error', message: 'Recipient phone number is required' });
  }

  try {
    // Load stored settings (we'll use whatever is saved for this tenant)
    const settingsRes = await db.query(
      `SELECT phone_number_id, access_token, template_name,
              template_language_ar, template_language_en, default_country_code
       FROM whatsapp_settings
       WHERE tenant_id::text = $1::text`,
      [tenantId]
    );

    if (settingsRes.rows.length === 0) {
      return res.status(400).json({ status: 'error', message: 'WhatsApp is not configured yet. Please save your settings first.' });
    }

    const s = settingsRes.rows[0];

    const targetTemplate = (template_name || s.template_name || '').trim();
    if (!s.phone_number_id || !s.access_token || !targetTemplate) {
      return res.status(400).json({ status: 'error', message: 'Phone Number ID, Access Token and Template Name are all required.' });
    }

    let langCode = (language_code || '').trim() || (language === 'en' ? (s.template_language_en || 'en') : (s.template_language_ar || 'ar'));
    if (!langCode || langCode.length > 7 || !/^[a-z]{2}(_[A-Z]{2})?$/.test(langCode)) {
      langCode = language === 'en' ? 'en' : 'ar';
    }

    // Lookup customer name in CRM if to_phone is a registered customer
    const cleanPhone = to_phone.replace(/[\s\-().]/g, '');
    const last9 = cleanPhone.slice(-9);

    let customerName = '';
    let foundInCrm = false;
    try {
      const custRes = await db.query(
        `SELECT name, phone FROM customers 
         WHERE tenant_id::text = $1::text 
           AND (
             phone = $2 
             OR phone = $3 
             OR phone LIKE $4
           )
         ORDER BY updated_at DESC
         LIMIT 1`,
        [tenantId, to_phone, cleanPhone, `%${last9}`]
      );
      if (custRes.rows.length > 0 && custRes.rows[0].name && custRes.rows[0].name.trim() && custRes.rows[0].name.trim() !== 'Meta Lead') {
        customerName = custRes.rows[0].name.trim();
        foundInCrm = true;
      }
    } catch (cErr) {
      console.warn('[WhatsApp sendTest] Customer lookup warning:', cErr.message);
    }

    // "لو العميل مش مسجل يتكتب رقم تليفونه"
    if (!customerName) {
      customerName = to_phone;
    }

    const result = await sendTestMessage({
      branchId: req.branchId,
      phoneNumberId: s.phone_number_id,
      accessToken: s.access_token,
      templateName: targetTemplate,
      languageCode: langCode,
      toPhone: to_phone,
      customerName,
      defaultCountryCode: s.default_country_code || '20',
      tenantId
    });

    if (result.success) {
      let msg = `تم إرسال الرسالة التجريبية بنجاح إلى ${to_phone}!`;
      if (foundInCrm) {
        msg += ` (الاسم المستخدم في الرسالة من النظام: "${customerName}")`;
      } else {
        msg += ` (الرقم غير مسجل كعميل، تم استخدام رقم الهاتف "${customerName}" في الرسالة)`;
      }
      if (result.resolvedPhoneId && result.resolvedPhoneId !== s.phone_number_id) {
        msg += ` (ملاحظة: تم تصحيح معرّف الهاتف تلقائياً من ${s.phone_number_id} إلى ${result.resolvedPhoneId} وحفظه في الإعدادات)`;
      }
      res.json({
        status: 'success',
        message: msg,
        data: {
          resolvedPhoneId: result.resolvedPhoneId || s.phone_number_id,
          customerName,
          foundInCrm
        }
      });
    } else {
      res.status(400).json({ status: 'error', message: `WhatsApp API Error: ${result.error}` });
    }
  } catch (err) {
    console.error('[WhatsApp sendTest]', err.message);
    res.status(500).json({ status: 'error', message: err.message });
  }
};

// ---------------------------------------------------------------------------
// GET /api/whatsapp/phone-numbers
// Discovers real Phone Number IDs attached to a WABA account from Meta Graph API
// ---------------------------------------------------------------------------
exports.fetchPhoneNumbersFromMeta = async (req, res) => {
  await ensureWhatsAppTable();
  const tenantId = req.user.tenant_id;
  const wabaIdInput = req.query.waba_id;

  try {
    const sRes = await db.query(
      `SELECT phone_number_id, access_token FROM whatsapp_settings WHERE tenant_id::text = $1::text`,
      [tenantId]
    );

    if (sRes.rows.length === 0 || !sRes.rows[0].access_token) {
      return res.status(400).json({ status: 'error', message: 'يرجى إدخال وحفظ Access Token أولاً' });
    }

    const token = sRes.rows[0].access_token;
    const searchId = (wabaIdInput || sRes.rows[0].phone_number_id || '').trim();

    if (!searchId) {
      return res.status(400).json({ status: 'error', message: 'يرجى إدخال معرّف الحساب WABA ID أولاً' });
    }

    const resolved = await resolveActualPhoneNumberId(searchId, token);
    if (resolved && resolved.allNumbers && resolved.allNumbers.length > 0) {
      return res.json({
        status: 'success',
        data: resolved.allNumbers,
        message: `تم العثور على ${resolved.allNumbers.length} رقم مسجل في حساب واتساب`
      });
    }

    res.status(404).json({
      status: 'error',
      message: 'لم يتم العثور على أرقام هواتف لهذا المعرّف. تأكد من أن المعرّف هو WhatsApp Business Account ID وأن التوكن يملك صلاحيات كافية.'
    });
  } catch (err) {
    console.error('[WhatsApp fetchPhoneNumbers]', err.message);
    res.status(500).json({ status: 'error', message: err.message });
  }
};

// ---------------------------------------------------------------------------
// GET /api/whatsapp/diagnose
// Deep diagnostic check of token validity and phone number access
// ---------------------------------------------------------------------------
exports.diagnoseWhatsApp = async (req, res) => {
  await ensureWhatsAppTable();
  const tenantId = req.user.tenant_id;

  try {
    const result = await diagnoseWhatsAppConnection(tenantId);
    res.json(result);
  } catch (err) {
    console.error('[WhatsApp diagnose]', err.message);
    res.status(500).json({ status: 'error', message: err.message });
  }
};

// ---------------------------------------------------------------------------
// GET /api/whatsapp/templates
// Discovers approved message templates attached to the tenant's WABA account
// ---------------------------------------------------------------------------
exports.fetchTemplatesFromMeta = async (req, res) => {
  await ensureWhatsAppTable();
  const tenantId = req.user.tenant_id;

  try {
    const sRes = await db.query(
      `SELECT phone_number_id, waba_id, access_token FROM whatsapp_settings WHERE tenant_id::text = $1::text`,
      [tenantId]
    );

    if (sRes.rows.length === 0 || !sRes.rows[0].access_token) {
      return res.status(400).json({ status: 'error', message: 'يرجى إدخال وحفظ Access Token أولاً' });
    }

    const token = sRes.rows[0].access_token;
    const phoneId = (sRes.rows[0].phone_number_id || '').trim();
    const wabaIdInput = (req.query.waba_id || sRes.rows[0].waba_id || '').trim();

    if (!phoneId && !wabaIdInput) {
      return res.status(400).json({ status: 'error', message: 'يرجى إدخال وحفظ Phone Number ID أولاً' });
    }

    const result = await fetchApprovedTemplates({ phoneNumberId: phoneId, accessToken: token, wabaIdInput });
    if (result.success) {
      return res.json({
        status: 'success',
        data: result.templates,
        wabaId: result.wabaId,
        message: `تم العثور على ${result.templates.length} قالب في حسابك على Meta`
      });
    }

    res.status(400).json({
      status: 'error',
      message: result.error || 'تعذر جلب القوالب من Meta'
    });
  } catch (err) {
    console.error('[WhatsApp fetchTemplates]', err.message);
    res.status(500).json({ status: 'error', message: err.message });
  }
};
exports.fetchApprovedTemplates = exports.fetchTemplatesFromMeta;

// ---------------------------------------------------------------------------
// GET /api/whatsapp/campaigns
// List all WhatsApp campaigns for the tenant
// ---------------------------------------------------------------------------
exports.getCampaigns = async (req, res) => {
  await ensureWhatsAppTable();
  const tenantId = req.user.tenant_id;

  try {
    const result = await db.query(
      `SELECT c.*, u.name as creator_name
       FROM whatsapp_campaigns c
       LEFT JOIN users u ON c.created_by = u.id
       WHERE c.tenant_id::text = $1::text
       ORDER BY c.created_at DESC`,
      [tenantId]
    );

    res.json({
      status: 'success',
      data: result.rows
    });
  } catch (err) {
    console.error('[WhatsApp getCampaigns]', err.message);
    res.status(500).json({ status: 'error', message: err.message });
  }
};

// ---------------------------------------------------------------------------
// GET /api/whatsapp/campaigns/:id
// Get details and recipient delivery logs for a specific campaign
// ---------------------------------------------------------------------------
exports.getCampaignDetails = async (req, res) => {
  await ensureWhatsAppTable();
  const tenantId = req.user.tenant_id;
  const { id } = req.params;

  try {
    const campRes = await db.query(
      `SELECT c.*, u.name as creator_name
       FROM whatsapp_campaigns c
       LEFT JOIN users u ON c.created_by = u.id
       WHERE c.id::text = $1::text AND c.tenant_id::text = $2::text`,
      [id, tenantId]
    );

    if (campRes.rows.length === 0) {
      return res.status(404).json({ status: 'error', message: 'Campaign not found' });
    }

    const recipientsRes = await db.query(
      `SELECT * FROM whatsapp_campaign_recipients
       WHERE campaign_id::text = $1::text
       ORDER BY sent_at DESC NULLS LAST, id ASC`,
      [id]
    );

    res.json({
      status: 'success',
      data: {
        campaign: campRes.rows[0],
        recipients: recipientsRes.rows
      }
    });
  } catch (err) {
    console.error('[WhatsApp getCampaignDetails]', err.message);
    res.status(500).json({ status: 'error', message: err.message });
  }
};

// ---------------------------------------------------------------------------
// POST /api/whatsapp/campaigns/send
// Broadcast a WhatsApp template to selected customers
// ---------------------------------------------------------------------------
exports.sendCampaign = async (req, res) => {
  await ensureWhatsAppTable();
  const tenantId = req.user.tenant_id;
  const userId = req.user.id;

  const {
    name,
    template_name,
    language_code = 'en',
    customer_ids = [],
    filter_criteria = {},
    custom_param = null
  } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ status: 'error', message: 'Campaign name is required' });
  }

  if (!template_name || !template_name.trim()) {
    return res.status(400).json({ status: 'error', message: 'Template name is required' });
  }

  if (!customer_ids || customer_ids.length === 0) {
    return res.status(400).json({ status: 'error', message: 'At least one customer must be selected' });
  }

  try {
    // 1. Fetch the selected customers and their phone numbers
    const custRes = await db.query(
      `SELECT id, name, phone, classification_id, area_id 
       FROM customers 
       WHERE tenant_id::text = $1::text AND id = ANY($2::int[])`,
      [tenantId, customer_ids]
    );

    const customers = custRes.rows;
    if (customers.length === 0) {
      return res.status(400).json({ status: 'error', message: 'No valid customers found for the specified IDs' });
    }

    // 2. Create the campaign record
    const insertRes = await db.query(
      `INSERT INTO whatsapp_campaigns 
        (tenant_id, name, template_name, language_code, filter_criteria, total_recipients, status, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, 'processing', $7)
       RETURNING id`,
      [tenantId, name.trim(), template_name.trim(), language_code.trim(), JSON.stringify(filter_criteria), customers.length, userId]
    );

    const campaignId = insertRes.rows[0].id;

    // 3. Trigger broadcast (supports async response with broadcastWhatsAppCampaign)
    const recipients = customers.map(c => ({
      customerId: c.id,
      name: c.name,
      phone: c.phone
    }));

    const broadcastResult = await broadcastWhatsAppCampaign({
      tenantId,
      branchId:req.branchId,
      campaignId,
      templateName: template_name.trim(),
      languageCode: language_code.trim(),
      recipients,
      customParam: custom_param,
      userId
    });

    res.json({
      status: 'success',
      message: `Campaign executed successfully: ${broadcastResult.successfulCount} sent, ${broadcastResult.failedCount} failed`,
      data: {
        campaignId,
        ...broadcastResult
      }
    });

  } catch (err) {
    console.error('[WhatsApp sendCampaign]', err.message);
    res.status(500).json({ status: 'error', message: err.message });
  }
};

// ===========================================================================
// MULTI-NUMBER ACCOUNTS MANAGEMENT
// ===========================================================================

// @desc    Get all connected WhatsApp accounts for tenant
// @route   GET /api/whatsapp/accounts
exports.getWhatsAppAccounts = async (req, res) => {
  await ensureQrOwnerSchema();
  const tenantId = req.user.tenant_id;
  await ensureWhatsAppTable();

  try {
    const result = await db.query(`
      SELECT id, tenant_id, branch_id, phone_number_id, display_phone_number,
             verified_name, label, is_default, is_active, quality_rating,
             COALESCE(connection_type, 'cloud_api') AS connection_type,
             coexistence_status, coexistence_metadata,
             created_at, updated_at
      FROM whatsapp_accounts
      WHERE tenant_id::text = $1::text
        AND ($2::boolean OR COALESCE(connection_type, 'cloud_api') <> 'qr_link' OR id::text IN (SELECT account_id::text FROM whatsapp_qr_sessions WHERE owner_user_id::text = $3::text))
      ORDER BY is_default DESC, id ASC
    `, [tenantId, isAdminUser(req), String(req.user.id)]);

    res.json({ status: 'success', data: result.rows || [] });
  } catch (err) {
    console.error('[WhatsApp getWhatsAppAccounts]', err);
    res.status(500).json({ status: 'error', message: err.message || 'Failed to retrieve WhatsApp accounts' });
  }
};

// @desc    Sync phone numbers from Meta WABA for tenant
// @route   POST /api/whatsapp/accounts/sync
exports.syncWhatsAppAccounts = async (req, res) => {
  if(process.env.WHATSAPP_VERIFIED_ONBOARDING==='true')return res.status(409).json({status:'error',code:'USE_VERIFIED_ONBOARDING_ATTEMPT',message:'Identity changes require verified onboarding.'});
  const tenantId = req.user.tenant_id;
  await ensureWhatsAppTable();

  try {
    const accounts = await syncWabaPhoneNumbers({ tenantId });
    res.json({
      status: 'success',
      message: `Successfully synchronized ${accounts.length} WhatsApp numbers from Meta`,
      data: accounts
    });
  } catch (err) {
    console.error('[WhatsApp syncWhatsAppAccounts]', err.message);
    res.status(500).json({ status: 'error', message: err.message || 'Failed to sync WhatsApp numbers' });
  }
};

// @desc    Set primary default WhatsApp account
// @route   POST /api/whatsapp/accounts/:id/default
exports.setDefaultWhatsAppAccount = async (req, res) => {
  if(process.env.WHATSAPP_VERIFIED_ONBOARDING==='true'){
    if(req.user?.role!=='admin')return res.status(403).json({code:'INTEGRATION_ADMIN_REQUIRED'});
    try{const data=await require('../services/whatsappVerifiedAccountManagement').createVerifiedAccountManagement({pool:db.pool})({tenantId:String(req.user.tenant_id),branchId:req.branchId,accountId:req.params.id,operation:'default'});return res.json({status:'success',data});}
    catch{return res.status(409).json({code:'VERIFIED_ACCOUNT_NOT_MANAGEABLE'});}
  }
  const tenantId = req.user.tenant_id;
  const accountId = req.params.id;
  await ensureWhatsAppTable();

  try {
    // Guard: a disconnected coexistence number cannot serve as the default sender
    const accRes = await db.query(`
      SELECT COALESCE(connection_type, 'cloud_api') AS connection_type, coexistence_status
      FROM whatsapp_accounts
      WHERE id::text = $1::text AND tenant_id::text = $2::text
    `, [accountId, tenantId]);
    const accRow = accRes.rows[0];
    if (accRow && accRow.connection_type === 'coexistence' && accRow.coexistence_status === 'disconnected') {
      return res.status(400).json({
        status: 'error',
        code: 'COEXISTENCE_ACCOUNT_DISCONNECTED',
        message: 'A disconnected WhatsApp Business app number cannot be set as the default sender. Reconnect it from the app first.'
      });
    }

    await db.query('BEGIN');
    await db.query(`
      UPDATE whatsapp_accounts 
      SET is_default = (id::text = $1::text)
      WHERE tenant_id::text = $2::text
    `, [accountId, tenantId]);
    await db.query('COMMIT');

    res.json({ status: 'success', message: 'Default WhatsApp number updated' });
  } catch (err) {
    await db.query('ROLLBACK');
    console.error('[WhatsApp setDefaultWhatsAppAccount]', err.message);
    res.status(500).json({ status: 'error', message: err.message || 'Failed to set default WhatsApp account' });
  }
};

// @desc    Toggle account active status (soft-disable/enable)
// @route   PATCH /api/whatsapp/accounts/:id/toggle
exports.toggleWhatsAppAccount = async (req, res) => {
  if(process.env.WHATSAPP_VERIFIED_ONBOARDING==='true'){
    if(req.user?.role!=='admin')return res.status(403).json({code:'INTEGRATION_ADMIN_REQUIRED'});
    try{const data=await require('../services/whatsappVerifiedAccountManagement').createVerifiedAccountManagement({pool:db.pool})({tenantId:String(req.user.tenant_id),branchId:req.branchId,accountId:req.params.id,operation:'toggle'});return res.json({status:'success',data});}
    catch{return res.status(409).json({code:'VERIFIED_ACCOUNT_NOT_MANAGEABLE'});}
  }
  const tenantId = req.user.tenant_id;
  const accountId = req.params.id;
  await ensureWhatsAppTable();

  try {
    const result = await db.query(`
      UPDATE whatsapp_accounts
      SET is_active = NOT is_active, updated_at = NOW()
      WHERE id::text = $1::text AND tenant_id::text = $2::text
      RETURNING *
    `, [accountId, tenantId]);

    if (result.rows.length === 0) {
      return res.status(404).json({ status: 'error', message: 'Account not found' });
    }

    res.json({ status: 'success', data: result.rows[0] });
  } catch (err) {
    console.error('[WhatsApp toggleWhatsAppAccount]', err.message);
    res.status(500).json({ status: 'error', message: err.message || 'Failed to update account status' });
  }
};

// ===========================================================================
// WHATSAPP CHAT & CONVERSATIONS
// ===========================================================================

// QR-linked numbers are private to the user who linked them. Admin sees every number.
// Non-admin: a QR account is visible only when owner_user_id matches. Other types unchanged.
async function ensureQrOwnerSchema() { try { await require('../services/whatsappQrGateway').ensureSchema(); } catch (e) { console.warn('[WhatsApp] QR owner schema ensure failed', e.message); } }
function isAdminUser(req) { return req.user && req.user.role === 'admin'; }
function qrOwnerSql(alias, paramIdx) {
  return ` AND (COALESCE(${alias}.connection_type, 'cloud_api') <> 'qr_link' OR qs.owner_user_id::text = $${paramIdx}::text)`;
}

// @desc    Get conversations with search and assignment filtering
// @route   GET /api/whatsapp/conversations
exports.getConversations = async (req, res) => {
  await ensureQrOwnerSchema();
  const tenantId = req.user.tenant_id;
  const userId = req.user.id;
  const { accountId, scope, search } = req.query;
  await ensureWhatsAppTable();

  try {
    let query = `
      SELECT 
        c.id, c.tenant_id, c.branch_id, c.account_id, c.assigned_user_id,
        c.phone_number, c.contact_name, c.customer_id, c.last_message_body,
        c.last_message_at, c.last_message_direction, c.unread_count,
        c.window_expires_at, c.is_archived, c.created_at, c.updated_at,
        u.name AS assigned_user_name,
        a.display_phone_number AS account_phone_number,
        a.label AS account_label,
        COALESCE(a.connection_type, 'cloud_api') AS account_connection_type,
        qs.owner_user_id AS account_owner_user_id,
        ou.name AS account_owner_name,
        cust.name AS customer_actual_name,
        cust.email AS customer_email
      FROM whatsapp_conversations c
      LEFT JOIN whatsapp_accounts a ON c.account_id::text = a.id::text
      LEFT JOIN whatsapp_qr_sessions qs ON qs.account_id::text = a.id::text
      LEFT JOIN users u ON c.assigned_user_id::text = u.id::text
      LEFT JOIN users ou ON qs.owner_user_id::text = ou.id::text
      LEFT JOIN customers cust ON c.customer_id::text = cust.id::text
      WHERE c.tenant_id::text = $1::text
    `;
    const params = [tenantId];
    if (!isAdminUser(req)) {
      params.push(userId);
      query += qrOwnerSql('a', params.length);
    }

    if (accountId && accountId !== 'all') {
      params.push(accountId);
      query += ` AND c.account_id::text = $${params.length}::text`;
    }

    if (scope === 'my') {
      params.push(userId);
      query += ` AND c.assigned_user_id::text = $${params.length}::text`;
    } else if (scope === 'unassigned') {
      query += ` AND c.assigned_user_id IS NULL`;
    } else {
      // 'all' scope: apply enterprise role & department hierarchy scoping
      if (req.user.role !== 'admin') {
        const accessibleDeptIds = await accessScopeService.getAccessibleDepartmentIds(req.user);
        if (accessibleDeptIds && accessibleDeptIds.length > 0) {
          params.push(userId, accessibleDeptIds, tenantId);
          const p1 = params.length - 2;
          const p2 = params.length - 1;
          const p3 = params.length;
          query += ` AND (c.assigned_user_id IS NULL OR c.assigned_user_id::text = $${p1}::text OR c.assigned_user_id IN (
            SELECT id FROM users WHERE department_id = ANY($${p2}::int[]) AND tenant_id::text = $${p3}::text
          ))`;
        } else {
          // Regular employee in 'all' view: sees own chats + unassigned queue
          params.push(userId);
          query += ` AND (c.assigned_user_id IS NULL OR c.assigned_user_id::text = $${params.length}::text)`;
        }
      }
    }

    if (search && String(search).trim()) {
      params.push(`%${String(search).trim()}%`);
      const sIdx = params.length;
      const _priv = require('../services/ownerPhonePrivacyService');
      const _limited = (await _priv.isEnabled(tenantId)) && !(await _priv.isApprover(req.user));
      query += _limited
        ? ` AND (c.contact_name ILIKE $${sIdx} OR c.last_message_body ILIKE $${sIdx} OR cust.name ILIKE $${sIdx})`
        : ` AND (c.contact_name ILIKE $${sIdx} OR c.phone_number ILIKE $${sIdx} OR c.last_message_body ILIKE $${sIdx} OR cust.name ILIKE $${sIdx})`;
    }

    query += ` ORDER BY c.last_message_at DESC NULLS LAST LIMIT 100`;

    const result = await db.query(query, params);
    const convRows = await require('../services/ownerPhonePrivacyService').maskConversations(req.user, result.rows || []);
    res.json({ status: 'success', data: convRows });
  } catch (err) {
    console.error('[WhatsApp getConversations]', err);
    res.status(500).json({ status: 'error', message: err.message || 'Failed to retrieve conversations' });
  }
};

// @desc    Get chronological messages for a conversation
// @route   GET /api/whatsapp/conversations/:id/messages
exports.getMessages = async (req, res) => {
  await ensureQrOwnerSchema();
  const tenantId = req.user.tenant_id;
  const conversationId = req.params.id;
  await ensureWhatsAppTable();

  try {
    const convRes = await db.query(`
      SELECT 
        c.*,
        u.name AS assigned_user_name,
        a.display_phone_number AS account_phone_number,
        a.label AS account_label,
        COALESCE(a.connection_type, 'cloud_api') AS account_connection_type,
        qs.owner_user_id AS account_owner_user_id,
        ou.name AS account_owner_name,
        cust.name AS customer_actual_name,
        cust.email AS customer_email
      FROM whatsapp_conversations c
      LEFT JOIN whatsapp_accounts a ON c.account_id::text = a.id::text
      LEFT JOIN whatsapp_qr_sessions qs ON qs.account_id::text = a.id::text
      LEFT JOIN users u ON c.assigned_user_id::text = u.id::text
      LEFT JOIN users ou ON qs.owner_user_id::text = ou.id::text
      LEFT JOIN customers cust ON c.customer_id::text = cust.id::text
      WHERE c.id::text = $1::text AND c.tenant_id::text = $2::text AND ($3::boolean=false OR c.branch_id IS NOT DISTINCT FROM $4)
        AND ($5::boolean OR COALESCE(a.connection_type, 'cloud_api') <> 'qr_link' OR qs.owner_user_id::text = $6::text)
    `, [conversationId, tenantId,process.env.WHATSAPP_VERIFIED_ONBOARDING==='true',req.branchId?String(req.branchId):null, isAdminUser(req), String(req.user.id)]);

    if (convRes.rows.length === 0) {
      return res.status(404).json({ status: 'error', message: 'Conversation not found' });
    }

    const messagesRes = await db.query(`
      SELECT m.*, 
             CASE 
               WHEN m.sender_type = 'system' THEN '📢 Campaign' 
               ELSE COALESCE(u.name, 'Admin') 
             END AS sender_name
      FROM whatsapp_messages m
      LEFT JOIN users u ON m.sender_id::text = u.id::text
      WHERE m.conversation_id::text = $1::text AND m.tenant_id::text = $2::text
      ORDER BY m.created_at ASC
    `, [conversationId, tenantId]);

    // Reset unread count
    await db.query(`
      UPDATE whatsapp_conversations 
      SET unread_count = 0 
      WHERE id::text = $1::text AND tenant_id::text = $2::text
    `, [conversationId, tenantId]);

    await require('../services/ownerPhonePrivacyService').maskConversations(req.user, [convRes.rows[0]]);
    res.json({
      status: 'success',
      data: {
        conversation: convRes.rows[0],
        messages: messagesRes.rows || []
      }
    });
  } catch (err) {
    console.error('[WhatsApp getMessages]', err);
    res.status(500).json({ status: 'error', message: err.message || 'Failed to retrieve messages' });
  }
};

// @desc    Send direct message or template in conversation
// @route   POST /api/whatsapp/conversations/:id/messages
exports.sendMessage = async (req, res) => {
  await ensureQrOwnerSchema();
  const tenantId = req.user.tenant_id;
  const userId = req.user.id;
  const conversationId = req.params.id;
  const { body, message_type = 'text', template_name, language_code = 'ar' } = req.body;
  await ensureWhatsAppTable();

  try {
    // 1. Fetch conversation details and resolve tokens with COALESCE override
    const convRes = await db.query(`
      SELECT 
        c.*,
        a.phone_number_id AS account_phone_number_id,
        a.connection_type AS account_connection_type,
        a.coexistence_status AS account_coexistence_status,
        COALESCE(a.access_token, s.access_token) AS access_token,
        s.phone_number_id AS default_phone_id
      FROM whatsapp_conversations c
      LEFT JOIN whatsapp_accounts a ON c.account_id::text = a.id::text
      LEFT JOIN whatsapp_qr_sessions qs ON qs.account_id::text = a.id::text
      LEFT JOIN whatsapp_settings s ON c.tenant_id::text = s.tenant_id::text
      WHERE c.id::text = $1::text AND c.tenant_id::text = $2::text
        AND ($3::boolean OR COALESCE(a.connection_type, 'cloud_api') <> 'qr_link' OR qs.owner_user_id::text = $4::text)
    `, [conversationId, tenantId, isAdminUser(req), String(userId)]);

    if (convRes.rows.length === 0) {
      return res.status(404).json({ status: 'error', message: 'Conversation not found' });
    }

    const conv = convRes.rows[0];
    const phoneNumberId = conv.account_phone_number_id || conv.default_phone_id;
    const accessToken = conv.access_token;
    const isQrLinked = conv.account_connection_type === 'qr_link';

    if (!isQrLinked && (!phoneNumberId || !accessToken)) {
      return res.status(400).json({ status: 'error', message: 'WhatsApp sender number or credentials not configured' });
    }

    // --- QR-linked (unofficial pairing) numbers: send through the QR gateway ---
    if (isQrLinked) {
      if (!conv.account_id) {
        return res.status(400).json({ status: 'error', code: 'QR_ACCOUNT_MISSING', message: 'This conversation is not bound to a linked WhatsApp number.' });
      }
      if (message_type === 'template') {
        return res.status(400).json({
          status: 'error',
          code: 'QR_TEMPLATE_UNSUPPORTED',
          message: 'Message templates belong to the official Cloud API numbers. On a QR-linked number send a normal text message.'
        });
      }
      const qrText = body ? String(body).trim() : '';
      if (!qrText) {
        return res.status(400).json({ status: 'error', message: 'Message text cannot be empty' });
      }
      let qrSend;
      try {
        qrSend = await require('../services/whatsappQrGateway').sendText({
          accountId: conv.account_id,
          toPhone: conv.phone_number,
          text: qrText
        });
      } catch (qrErr) {
        return res.status(400).json({
          status: 'error',
          code: qrErr.code || 'QR_SEND_FAILED',
          message: qrErr.message || 'Failed to send through the linked WhatsApp number'
        });
      }
      const qrInsert = await db.query(`
        INSERT INTO whatsapp_messages (
          conversation_id, tenant_id, account_id, meta_message_id,
          direction, sender_type, sender_id, message_type, body, status, created_at
        )
        VALUES ($1, $2, $3, $4, 'outbound', 'agent', $5, 'text', $6, 'sent', NOW())
        ON CONFLICT (meta_message_id) DO NOTHING
        RETURNING *
      `, [conversationId, tenantId, conv.account_id, qrSend.id, userId, qrText]);

      await db.query(`
        UPDATE whatsapp_conversations
        SET last_message_body = $1,
            last_message_at = NOW(),
            last_message_direction = 'outbound'
        WHERE id::text = $2::text
      `, [qrText, conversationId]);

      return res.json({ status: 'success', data: qrInsert.rows[0] || { body: qrText, direction: 'outbound', status: 'sent' } });
    }

    // A disconnected coexistence number can no longer use the Cloud API; fail
    // clearly instead of letting the send die at Meta with an opaque error.
    if (conv.account_connection_type === 'coexistence' && conv.account_coexistence_status === 'disconnected') {
      return res.status(400).json({
        status: 'error',
        code: 'COEXISTENCE_ACCOUNT_DISCONNECTED',
        message: 'This WhatsApp number was disconnected from the Cloud API inside the WhatsApp Business app. Reconnect it from the app or choose another sender number.'
      });
    }

    let sendResult = null;

    if (message_type === 'template') {
      if (!template_name) {
        return res.status(400).json({ status: 'error', message: 'Template name is required' });
      }

      sendResult = await callWhatsAppApi({
        branchId: req.branchId,
        phoneNumberId,
        accessToken,
        toPhone: conv.phone_number,
        templateName: template_name.trim(),
        languageCode: (language_code || 'ar').trim(),
        components: [
          {
            type: 'body',
            parameters: [{ type: 'text', text: conv.contact_name || conv.phone_number }]
          }
        ],
        tenantId
      });
    } else {
      if (!body || !String(body).trim()) {
        return res.status(400).json({ status: 'error', message: 'Message text cannot be empty' });
      }

      sendResult = await sendDirectTextMessage({
        branchId: req.branchId,
        tenantId,
        phoneNumberId,
        accessToken,
        toPhone: conv.phone_number,
        text: String(body).trim()
      });
    }

    // 2. Authoritative check on Meta Error #131047 (Customer service window closed)
    if (!sendResult.success) {
      if (sendResult.code === 'WINDOW_EXPIRED' || sendResult.code === 131047) {
        await db.query(`
          UPDATE whatsapp_conversations
          SET window_expires_at = NOW()
          WHERE id::text = $1::text
        `, [conversationId]);

        return res.status(400).json({
          status: 'error',
          code: 'WINDOW_EXPIRED',
          message: 'The 24-hour customer service window has expired. Please send an approved template to continue conversation.'
        });
      }

      return res.status(400).json({
        status: 'error',
        message: sendResult.error || 'Failed to dispatch WhatsApp message'
      });
    }

    // 3. Outbound Message Insertion with Meta's wamid
    const wamid = sendResult.messageId;
    const msgText = message_type === 'template' ? `[Template: ${template_name}]` : String(body).trim();

    const insertRes = await db.query(`
      INSERT INTO whatsapp_messages (
        conversation_id, tenant_id, account_id, meta_message_id,
        direction, sender_type, sender_id, message_type, body, template_name, status, created_at
      )
      VALUES ($1, $2, $3, $4, 'outbound', 'agent', $5, $6, $7, $8, 'sent', NOW())
      RETURNING *
    `, [
      conversationId,
      tenantId,
      conv.account_id || null,
      wamid,
      userId,
      message_type,
      msgText,
      message_type === 'template' ? template_name : null
    ]);

    // 4. Update conversation summary
    await db.query(`
      UPDATE whatsapp_conversations
      SET last_message_body = $1,
          last_message_at = NOW(),
          last_message_direction = 'outbound'
      WHERE id::text = $2::text
    `, [msgText, conversationId]);

    res.json({
      status: 'success',
      data: insertRes.rows[0]
    });

  } catch (err) {
    console.error('[WhatsApp sendMessage]', err.message);
    res.status(500).json({ status: 'error', message: err.message });
  }
};

// @desc    Start a new chat thread (creates conversation & optionally dispatches first message)
// @route   POST /api/whatsapp/conversations/start
exports.startNewChat = async (req, res) => {
  await ensureQrOwnerSchema();
  const tenantId = req.user.tenant_id;
  const userId = req.user.id;
  const {
    account_id,
    phone_number,
    customer_id,
    contact_name,
    initial_message,
    message_type = 'template',
    template_name,
    language_code = 'ar'
  } = req.body;
  await ensureWhatsAppTable();

  try {
    const normPhone = normalisePhone(phone_number);
    if (!normPhone) {
      return res.status(400).json({ status: 'error', message: 'Valid recipient phone number is required' });
    }

    // 1. Resolve Account ID
    let resolvedAccountId = account_id;
    if (!resolvedAccountId) {
      const aRes = await db.query(`
        SELECT id FROM whatsapp_accounts
        WHERE tenant_id::text = $1::text AND is_active = TRUE
          AND NOT (COALESCE(connection_type, 'cloud_api') = 'coexistence' AND coexistence_status = 'disconnected')
          AND (COALESCE(connection_type, 'cloud_api') <> 'qr_link')
        ORDER BY is_default DESC, id ASC LIMIT 1
      `, [tenantId]);
      if (aRes.rows.length > 0) resolvedAccountId = aRes.rows[0].id;
    }

    // Guard: never route a new chat through a disconnected coexistence number
    if (resolvedAccountId) {
      const stRes = await db.query(`
        SELECT COALESCE(connection_type, 'cloud_api') AS connection_type, coexistence_status
        FROM whatsapp_accounts
        WHERE id = $1 AND tenant_id::text = $2::text
      `, [resolvedAccountId, tenantId]);
      const stRow = stRes.rows[0];
      if (stRow && stRow.connection_type === 'qr_link' && !isAdminUser(req)) {
        const own = await db.query('SELECT 1 FROM whatsapp_qr_sessions WHERE account_id::text = $1::text AND owner_user_id::text = $2::text', [String(resolvedAccountId), String(userId)]);
        if (own.rows.length === 0) return res.status(403).json({ status: 'error', code: 'QR_NOT_OWNER', message: 'This WhatsApp number belongs to another user.' });
      }
      if (stRow && stRow.connection_type === 'coexistence' && stRow.coexistence_status === 'disconnected') {
        return res.status(400).json({
          status: 'error',
          code: 'COEXISTENCE_ACCOUNT_DISCONNECTED',
          message: 'This WhatsApp number was disconnected from the Cloud API inside the WhatsApp Business app. Reconnect it from the app or choose another sender number.'
        });
      }
    }

    // 2. Resolve Customer Info if matching customer exists
    let effectiveName = contact_name;
    let effectiveCustomerId = customer_id || null;
    if (!effectiveCustomerId) {
      const cRes = await db.query(`
        SELECT id, name FROM customers
        WHERE tenant_id::text = $1::text AND (phone = $2 OR phone = $3)
        LIMIT 1
      `, [tenantId, phone_number, normPhone]);
      if (cRes.rows.length > 0) {
        effectiveCustomerId = cRes.rows[0].id;
        effectiveName = effectiveName || cRes.rows[0].name;
      }
    }

    // 3. Idempotent conversation upsert
    let conversation = null;
    try {
      const upsertRes = await db.query(`
        INSERT INTO whatsapp_conversations (
          tenant_id, account_id, assigned_user_id, phone_number, contact_name, customer_id
        )
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (tenant_id, phone_number, account_id)
        DO UPDATE SET
          contact_name = COALESCE(EXCLUDED.contact_name, whatsapp_conversations.contact_name),
          customer_id = COALESCE(EXCLUDED.customer_id, whatsapp_conversations.customer_id)
        RETURNING *
      `, [
        tenantId,
        resolvedAccountId || null,
        userId,
        normPhone,
        effectiveName || normPhone,
        effectiveCustomerId
      ]);
      conversation = upsertRes.rows[0];
    } catch (upsertErr) {
      // Resilient fallback if constraint conflict target differs
      const existing = await db.query(`
        SELECT * FROM whatsapp_conversations
        WHERE tenant_id::text = $1::text AND phone_number = $2
        ORDER BY last_message_at DESC NULLS LAST
        LIMIT 1
      `, [tenantId, normPhone]);

      if (existing.rows.length > 0) {
        conversation = existing.rows[0];
      } else {
        const insertRes = await db.query(`
          INSERT INTO whatsapp_conversations (
            tenant_id, account_id, assigned_user_id, phone_number, contact_name, customer_id
          )
          VALUES ($1, $2, $3, $4, $5, $6)
          RETURNING *
        `, [
          tenantId,
          resolvedAccountId || null,
          userId,
          normPhone,
          effectiveName || normPhone,
          effectiveCustomerId
        ]);
        conversation = insertRes.rows[0];
      }
    }

    // 4. Send initial message if requested
    let messageRow = null;
    if (template_name || initial_message) {
      // QR-linked numbers have no Meta templates: a plain first text message is the only option.
      let effectiveMessageType = message_type;
      if (resolvedAccountId && !template_name) {
        const typeRes = await db.query(
          'SELECT COALESCE(connection_type, \'cloud_api\') AS connection_type FROM whatsapp_accounts WHERE id = $1',
          [resolvedAccountId]
        );
        if (typeRes.rows[0] && typeRes.rows[0].connection_type === 'qr_link') effectiveMessageType = 'text';
      }
      const mockReq = {
        user: req.user,
        params: { id: conversation.id },
        body: {
          message_type: template_name ? 'template' : (effectiveMessageType || 'text'),
          template_name,
          language_code,
          body: initial_message || `Hello`
        }
      };
      // Internal invoke
      const mockRes = {
        json: (data) => { messageRow = data.data; },
        status: () => ({ json: (d) => { messageRow = null; } })
      };
      try {
        await exports.sendMessage(mockReq, mockRes);
      } catch (e) {
        console.warn('[startNewChat initial message warning]:', e.message);
      }
    }

    res.json({
      status: 'success',
      data: {
        conversation,
        initialMessage: messageRow
      }
    });

  } catch (err) {
    console.error('[WhatsApp startNewChat]', err.message);
    res.status(500).json({ status: 'error', message: err.message || 'Failed to start conversation' });
  }
};

// @desc    Assign conversation to agent
// @route   PATCH /api/whatsapp/conversations/:id/assign
exports.assignConversation = async (req, res) => {
  const tenantId = req.user.tenant_id;
  const conversationId = req.params.id;
  const { assigned_user_id } = req.body;
  await ensureWhatsAppTable();

  try {
    const result = await db.query(`
      UPDATE whatsapp_conversations
      SET assigned_user_id = $1, updated_at = NOW()
      WHERE id::text = $2::text AND tenant_id::text = $3::text
      RETURNING *
    `, [assigned_user_id ? parseInt(assigned_user_id, 10) : null, conversationId, tenantId]);

    if (result.rows.length === 0) {
      return res.status(404).json({ status: 'error', message: 'Conversation not found' });
    }

    // Trigger assignment notification if assigned to another user
    if (assigned_user_id && String(assigned_user_id) !== String(req.user.id)) {
      notificationService.notifyAssignment({
        tenantId,
        branchId: result.rows[0]?.branch_id,
        recipientUserId: assigned_user_id,
        assignedByUserId: req.user.id,
        assignedByName: req.user.name,
        entityType: 'WhatsApp Chat',
        entityName: result.rows[0]?.contact_name || result.rows[0]?.phone_number,
        link: '/whatsapp-chat'
      }).catch(e => console.warn('[WhatsApp Assignment Notification Warning]:', e.message));
    }

    res.json({
      status: 'success',
      message: 'Conversation assigned successfully',
      data: result.rows[0]
    });
  } catch (err) {
    console.error('[WhatsApp assignConversation]', err.message);
    res.status(500).json({ status: 'error', message: err.message || 'Failed to assign conversation' });
  }
};

// ===========================================================================
// WEBHOOK VERIFICATION & EVENT RECEIVER
// ===========================================================================

// Helper for defensive HMAC SHA-256 signature verification
function verifyMetaSignature(req, appSecret) {
  const signatureHeader = req.headers['x-hub-signature-256'];
  const secret = String(appSecret || '').trim();
  if (!signatureHeader || !signatureHeader.startsWith('sha256=') || !secret) {
    return false;
  }
  try {
    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body));
    const signatureHash = signatureHeader.slice(7);
    const expectedHash = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    const sigBuf = Buffer.from(signatureHash, 'utf8');
    const expBuf = Buffer.from(expectedHash, 'utf8');
    if (sigBuf.length !== expBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(sigBuf, expBuf);
  } catch (err) {
    console.error('[WhatsApp verifyMetaSignature error]', err.message);
    return false;
  }
}

// @desc    Meta Webhook Verification (Handshake)
// @route   GET /api/whatsapp/webhook
exports.handleWebhookVerification = async (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (!mode || !token) {
    return res.status(400).send('Missing webhook verification parameters');
  }

  if (mode === 'subscribe') {
    const trimmedToken = String(token).trim();
    const configuredToken = (process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || process.env.META_WEBHOOK_VERIFY_TOKEN || '').trim();
    if (configuredToken && trimmedToken === configuredToken) {
      console.log('✅ [WhatsApp Webhook] Global verification token matched');
      return res.status(200).send(challenge);
    }

    try {
      await ensureWhatsAppTable();
      const sRes = await db.query(`
        SELECT tenant_id FROM whatsapp_settings
        WHERE TRIM(meta_webhook_verify_token) = $1
        LIMIT 1
      `, [trimmedToken]);

      if (sRes.rows.length > 0) {
        console.log(`✅ [WhatsApp Webhook] Tenant ${sRes.rows[0].tenant_id} verification token matched`);
        return res.status(200).send(challenge);
      }
    } catch (err) {
      console.error('[WhatsApp Webhook Verification DB Error]', err.message);
    }

    console.warn(`⚠️ [WhatsApp Webhook] Verification token mismatch. Received: "${trimmedToken}"`);
    return res.status(403).send('Verification token mismatch');
  }

  res.status(400).send('Invalid mode');
};

// @desc    Meta Webhook Event Ingestion (Real-Time Inbound Messages & Monotonic Statuses)
// @route   POST /api/whatsapp/webhook
exports.handleWebhookEvent = async (req, res) => {
  // Emergency containment: do not acknowledge or process deliveries while paused.
  if (process.env.WHATSAPP_WEBHOOK_PROCESSING_SUSPENDED === 'true') {
    res.set('Retry-After', '300');
    return res.status(503).send('WEBHOOK_PROCESSING_SUSPENDED');
  }

  if(process.env.WHATSAPP_VERIFIED_ONBOARDING==='true'){
    return require('../services/whatsappVerifiedWebhookHandler').createVerifiedWebhookHandler({pool:db.pool,env:process.env})(req,res);
  }

  await ensureWhatsAppTable();

  // Acknowledge Meta immediately with 200 OK to prevent duplicate retries
  res.status(200).send('EVENT_RECEIVED');

  try {
    const body = req.body;
    console.log('📥 [WhatsApp Webhook POST]', JSON.stringify({
      object: body?.object,
      entriesCount: body?.entry?.length || 0,
      hasSignature: !!req.headers['x-hub-signature-256']
    }));

    if (body.object !== 'whatsapp_business_account' || !body.entry) {
      return;
    }

    for (const entry of body.entry) {
      const changes = entry.changes || [];
      for (const change of changes) {
        const SUPPORTED_FIELDS = ['messages', 'smb_message_echoes', 'history', 'smb_app_state_sync', 'account_update'];
        if (!SUPPORTED_FIELDS.includes(change.field)) continue;
        const value = change.value || {};
        const metadata = value.metadata || {};
        const phoneNumberId = metadata.phone_number_id ? String(metadata.phone_number_id).trim() : null;

        if (!phoneNumberId) continue;

        // 1. Multi-Tenant Routing via phone_number_id with COALESCE token resolution
        let tenantRow = null;
        const accountRes = await db.query(`
          SELECT 
            a.id AS account_id,
            COALESCE(a.tenant_id, s.tenant_id) AS tenant_id,
            a.branch_id,
            COALESCE(a.access_token, s.access_token) AS access_token,
            s.meta_app_secret,
            COALESCE(a.connection_type, s.connection_type, 'cloud_api') AS connection_type,
            a.display_phone_number
          FROM whatsapp_accounts a
          FULL OUTER JOIN whatsapp_settings s ON a.tenant_id::text = s.tenant_id::text
          WHERE (TRIM(COALESCE(a.phone_number_id, '')) = TRIM($1) OR TRIM(COALESCE(s.phone_number_id, '')) = TRIM($1))
            AND (a.is_active IS NOT FALSE OR s.is_active IS NOT FALSE)
          ORDER BY a.is_default DESC NULLS LAST, a.id ASC NULLS LAST
          LIMIT 1
        `, [phoneNumberId]);

        if (accountRes.rows.length > 0) {
          tenantRow = accountRes.rows[0];
        } else {
          // Fallback to active tenant in settings if phone_number_id not directly matched
          const sRes = await db.query(`
            SELECT NULL AS account_id, tenant_id, NULL AS branch_id, access_token, meta_app_secret,
                   COALESCE(connection_type, 'cloud_api') AS connection_type,
                   NULL AS display_phone_number
            FROM whatsapp_settings
            WHERE access_token IS NOT NULL
            LIMIT 1
          `);
          if (sRes.rows.length > 0) {
            tenantRow = sRes.rows[0];
            console.log(`[WhatsApp Webhook] Fallback to primary tenant ${tenantRow.tenant_id} for phone_number_id ${phoneNumberId}`);
          }
        }

        if (!tenantRow) {
          console.warn(`[WhatsApp Webhook] Unrecognized phone_number_id: ${phoneNumberId}`);
          continue;
        }

        const { account_id, tenant_id, branch_id, access_token, meta_app_secret, connection_type } = tenantRow;
        // Camel-case alias used by the coexistence ingestion branches below.
        const tenantId = tenant_id;

        // 2. Defensive HMAC Signature verification if secret configured
        if (meta_app_secret && String(meta_app_secret).trim()) {
          const isValid = verifyMetaSignature(req, meta_app_secret);
          if (!isValid) {
            console.warn(`⚠️ [WhatsApp Webhook] Signature check failed for tenant ${tenant_id}. Header: ${req.headers['x-hub-signature-256']}`);
            if (process.env.STRICT_WEBHOOK_SIGNATURE === 'true') {
              continue;
            }
          }
        }

        // 2.1 Coexistence Historical Batch Processing (History Sync)
        if (change.field === 'history') {
          try {
            const historyMessages = value.history || value.messages || [];
            const { recordCoexistenceHistoryBatch, recordCoexistenceHistoryDeclined } = require('../services/whatsappCoexistenceService');
            if (historyMessages.length > 0) {
              await recordCoexistenceHistoryBatch({
                tenantId,
                account: tenantRow,
                historyMessages
              });
            } else {
              // Business declined history sharing: Meta signals this with error code 2593109.
              const declineCode = value?.errors?.[0]?.code
                || value?.error?.code
                || value?.statuses?.[0]?.errors?.[0]?.code
                || null;
              if (String(declineCode) === '2593109') {
                await recordCoexistenceHistoryDeclined({
                  tenantId,
                  account: tenantRow,
                  errorCode: declineCode
                });
              } else {
                console.log('[WhatsApp Coexistence History] Empty history payload received; nothing to ingest.');
              }
            }
          } catch (histErr) {
            console.warn('[WhatsApp Coexistence History Error]', histErr.message);
          }
          continue;
        }

        // 2.2 Coexistence App State Sync
        if (change.field === 'smb_app_state_sync') {
          try {
            const { recordCoexistenceAppStateSync } = require('../services/whatsappCoexistenceService');
            await recordCoexistenceAppStateSync({
              tenantId,
              account: tenantRow,
              stateSyncData: value
            });
          } catch (syncErr) {
            console.warn('[WhatsApp Coexistence State Sync Error]', syncErr.message);
          }
          continue;
        }

        // 2.2b Coexistence Account Lifecycle Updates (account_update)
        if (change.field === 'account_update') {
          try {
            const { recordCoexistenceAccountUpdate } = require('../services/whatsappCoexistenceService');
            await recordCoexistenceAccountUpdate({
              tenantId,
              account: tenantRow,
              accountUpdateData: value
            });
          } catch (auErr) {
            console.warn('[WhatsApp Coexistence Account Update Error]', auErr.message);
          }
          continue;
        }

        // 2.3 Coexistence Dedicated Echoes Channel (smb_message_echoes)
        if (change.field === 'smb_message_echoes') {
          try {
            const echoMessages = value.messages || value.echoes || [];
            const { recordCoexistenceAppEcho } = require('../services/whatsappCoexistenceService');
            for (const echoMsg of echoMessages) {
              await recordCoexistenceAppEcho({
                tenantId,
                account: tenantRow,
                message: echoMsg,
                rawToPhone: echoMsg.recipient_id || echoMsg.to || echoMsg.from,
                bodyText: echoMsg.text?.body || (echoMsg.type ? `[${echoMsg.type} message]` : '[Mobile App Message]')
              });
            }
          } catch (echoErr) {
            console.warn('[WhatsApp Coexistence Echo Channel Error]', echoErr.message);
          }
          continue;
        }

        // 3. Inbound Messages Pipeline
        const messages = value.messages || [];
        const contacts = value.contacts || [];

        for (const msg of messages) {
          const wamid = msg.id;
          const rawFrom = String(msg.from || '').trim();

          // 2.5 Coexistence App Echo Interception
          // In Coexistence, messages sent via the WhatsApp Business mobile app fire webhook echoes.
          // Ingest as outbound message without triggering bot or customer lead auto-creation.
          if (connection_type === 'coexistence') {
            try {
              const { isCoexistenceAppEcho, recordCoexistenceAppEcho } = require('../services/whatsappCoexistenceService');
              if (isCoexistenceAppEcho({ message: msg, account: tenantRow })) {
                const echoBody = msg.text?.body || (msg.type ? `[${msg.type} message]` : '[Mobile App Message]');
                await recordCoexistenceAppEcho({
                  tenantId,
                  account: tenantRow,
                  message: msg,
                  rawToPhone: msg.recipient_id || msg.to || rawFrom,
                  bodyText: echoBody
                });
                console.log(`📱 [WhatsApp Coexistence Webhook] Handled mobile app echo for account #${account_id}`);
                continue;
              }
            } catch (echoErr) {
              console.warn('[WhatsApp Coexistence Echo Handling Warning]', echoErr.message);
            }
          }

          const fromPhone = normalisePhone(rawFrom) || `+${rawFrom}`;
          const profileContact = contacts.find(c => c.wa_id === rawFrom);
          const contactProfileName = profileContact?.profile?.name;

          // Variants of the sender's phone number to match any existing format in DB
          const phoneVariants = Array.from(new Set([
            fromPhone,
            `+${rawFrom}`,
            rawFrom,
            rawFrom.startsWith('20') ? `0${rawFrom.slice(2)}` : null,
            fromPhone.replace(/^\+/, ''),
            fromPhone.startsWith('+20') ? `0${fromPhone.slice(3)}` : null
          ].filter(Boolean)));

          // Resolve existing customer in CRM
          let customerId = null;
          let customerName = contactProfileName || fromPhone;
          try {
            const cFind = await db.query(`
              SELECT id, name FROM customers
              WHERE tenant_id::text = $1::text AND phone = ANY($2::text[])
              LIMIT 1
            `, [tenant_id, phoneVariants]);

            if (cFind.rows.length > 0) {
              customerId = cFind.rows[0].id;
              customerName = cFind.rows[0].name || customerName;
            }
          } catch (cErr) {
            console.warn('[WhatsApp customer lookup warning]', cErr.message);
          }

          // Auto-create CRM lead if unknown phone number
          if (!customerId) {
            try {
              const leadName = contactProfileName || `WhatsApp Lead ${fromPhone}`;
              const newLead = await db.query(`
                INSERT INTO customers (
                  name, phone, source, status, tenant_id, branch_id,
                  entity_type, is_active, notes
                ) VALUES ($1, $2, 'WhatsApp', 'lead', $3, $4, 'customer', true, $5)
                RETURNING id, name
              `, [
                leadName,
                fromPhone,
                tenant_id,
                branch_id || null,
                'Auto-created lead from inbound WhatsApp message.'
              ]);
              if (newLead.rows.length > 0) {
                customerId = newLead.rows[0].id;
                customerName = newLead.rows[0].name;
                console.log(`[WhatsApp Inbound] Auto-created new CRM lead #${customerId} for phone ${fromPhone}`);
              }
            } catch (leadErr) {
              console.warn('[WhatsApp Lead Auto-Creation Error]', leadErr.message);
            }
          }

          // Inbound Message Body & Media extraction
          const msgType = msg.type || 'text';
          let bodyText = '';
          let mediaUrl = null;
          let interactiveData = null;

          if (msgType === 'text') {
            bodyText = msg.text?.body || '';
          } else if (msgType === 'image') {
            bodyText = msg.image?.caption || '[Image]';
            if (msg.image?.id) {
              mediaUrl = await downloadAndStoreMedia({ mediaId: msg.image.id, accessToken: access_token, tenantId: tenant_id });
            }
          } else if (msgType === 'document') {
            bodyText = msg.document?.filename || '[Document]';
            if (msg.document?.id) {
              mediaUrl = await downloadAndStoreMedia({ mediaId: msg.document.id, accessToken: access_token, tenantId: tenant_id });
            }
          } else if (msgType === 'audio') {
            bodyText = '[Audio Message]';
            if (msg.audio?.id) {
              mediaUrl = await downloadAndStoreMedia({ mediaId: msg.audio.id, accessToken: access_token, tenantId: tenant_id });
            }
          } else if (msgType === 'video') {
            bodyText = msg.video?.caption || '[Video]';
            if (msg.video?.id) {
              mediaUrl = await downloadAndStoreMedia({ mediaId: msg.video.id, accessToken: access_token, tenantId: tenant_id });
            }
          } else if (msgType === 'button') {
            bodyText = msg.button?.text || '[Button Click]';
            interactiveData = {
              type: 'button',
              id: msg.button?.payload || null,
              title: bodyText
            };
          } else if (msgType === 'interactive') {
            const btn = msg.interactive?.button_reply;
            const lst = msg.interactive?.list_reply;
            bodyText = btn?.title || lst?.title || '[Interactive Reply]';
            interactiveData = {
              type: btn ? 'button' : 'list',
              id: btn?.id || lst?.id || null,
              title: bodyText
            };
          } else {
            bodyText = `[${msgType} message]`;
          }

          // 4. Match or Upsert Conversation & Open 24h Customer Service Window
          let conversationId = null;

          // Find existing conversation using phone variants
          const existingConv = await db.query(`
            SELECT id, account_id, contact_name, customer_id
            FROM whatsapp_conversations
            WHERE tenant_id::text = $1::text 
              AND phone_number = ANY($2::text[])
            ORDER BY last_message_at DESC NULLS LAST
            LIMIT 1
          `, [tenant_id, phoneVariants]);

          if (existingConv.rows.length > 0) {
            conversationId = existingConv.rows[0].id;
            await db.query(`
              UPDATE whatsapp_conversations
              SET 
                last_message_body = $1,
                last_message_at = NOW(),
                last_message_direction = 'inbound',
                unread_count = COALESCE(unread_count, 0) + 1,
                window_expires_at = NOW() + INTERVAL '24 hours',
                account_id = COALESCE(whatsapp_conversations.account_id, $2),
                contact_name = COALESCE(whatsapp_conversations.contact_name, $3),
                customer_id = COALESCE(whatsapp_conversations.customer_id, $4),
                updated_at = NOW()
              WHERE id = $5
            `, [
              bodyText,
              account_id || null,
              customerName,
              customerId,
              conversationId
            ]);
          } else {
            const newConv = await db.query(`
              INSERT INTO whatsapp_conversations (
                tenant_id, account_id, phone_number, contact_name, customer_id,
                last_message_body, last_message_at, last_message_direction,
                unread_count, window_expires_at, branch_id
              )
              VALUES ($1, $2, $3, $4, $5, $6, NOW(), 'inbound', 1, NOW() + INTERVAL '24 hours', $7)
              RETURNING id
            `, [
              tenant_id,
              account_id || null,
              fromPhone,
              customerName,
              customerId,
              bodyText,
              branch_id || null
            ]);
            conversationId = newConv.rows[0]?.id;
          }

          // 5. Idempotent Message Insertion (ON CONFLICT meta_message_id DO NOTHING)
          if (conversationId && wamid) {
            await db.query(`
              INSERT INTO whatsapp_messages (
                conversation_id, tenant_id, account_id, meta_message_id,
                direction, sender_type, message_type, body, media_url, status, created_at
              )
              VALUES ($1, $2, $3, $4, 'inbound', 'customer', $5, $6, $7, 'delivered', NOW())
              ON CONFLICT (meta_message_id) DO NOTHING
            `, [
              conversationId,
              tenant_id,
              account_id || null,
              wamid,
              msgType,
              bodyText,
              mediaUrl
            ]);
            console.log(`✅ [WhatsApp Inbound] Ingested message from ${fromPhone} in conv ${conversationId} (24h window OPEN until 24h from now)`);

            // 6. ChatBot Scenario Engine Evaluation
            if (bodyText) {
              try {
                const { handleInboundBotInteraction } = require('../services/chatbotRunnerService');
                await handleInboundBotInteraction({
                  tenantId: tenant_id,
                  accountId: account_id || null,
                  conversationId,
                  fromPhone,
                  messageText: bodyText,
                  interactiveData,
                  contactProfileName: customerName
                });
              } catch (botErr) {
                console.warn('[WhatsApp Bot Inbound Warning]:', botErr.message);
              }
            }
          }
        }

        // 6. Independent Status Webhook Pipeline (Monotonic Status Transitions)
        const statuses = value.statuses || [];
        for (const st of statuses) {
          const wamid = st.id;
          const status = st.status; // 'sent', 'delivered', 'read', 'failed'
          const errors = st.errors || [];
          const errorMsg = errors.length > 0 ? `${errors[0].code}: ${errors[0].message || errors[0].title}` : null;

          if (!wamid || !status) continue;

          console.log(`📊 [WhatsApp Webhook Status] ${status} for wamid: ${wamid}`);

          // Monotonic guard: status can only advance forward (e.g. read cannot be downgraded to delivered)
          await db.query(`
            UPDATE whatsapp_messages
            SET status = $1,
                error_message = COALESCE($2, error_message)
            WHERE meta_message_id = $3
              AND (
                status = 'pending'
                OR (status = 'sent' AND $1 IN ('delivered', 'read', 'failed'))
                OR (status = 'delivered' AND $1 IN ('read', 'failed'))
                OR (status = 'read' AND $1 = 'read')
              )
          `, [status, errorMsg, wamid]);

          // Monotonic status update for notification_logs (Messaging & Notification Layer)
          try {
            await db.query(`
              UPDATE notification_logs
              SET delivery_status = $1,
                  error_message = COALESCE($2, error_message),
                  delivered_at = CASE WHEN $1 = 'delivered' AND delivered_at IS NULL THEN NOW() ELSE delivered_at END,
                  read_at = CASE WHEN $1 = 'read' AND read_at IS NULL THEN NOW() ELSE read_at END,
                  failed_at = CASE WHEN $1 = 'failed' AND failed_at IS NULL THEN NOW() ELSE failed_at END,
                  updated_at = NOW()
              WHERE meta_message_id = $3
                AND (
                  delivery_status = 'queued'
                  OR (delivery_status = 'sent' AND $1 IN ('delivered', 'read', 'failed'))
                  OR (delivery_status = 'delivered' AND $1 IN ('read', 'failed'))
                  OR (delivery_status = 'read' AND $1 = 'read')
                )
            `, [status, errorMsg, wamid]);
          } catch (notifLogErr) {
            console.warn('[WhatsApp Webhook] notification_logs status update notice:', notifLogErr.message);
          }
        }
      }
    }
  } catch (err) {
    console.error('[WhatsApp Webhook Event Error]', err.message);
  }
};

// ===========================================================================
// COEXISTENCE INTEGRATION HANDLERS (Feature Flag Guarded)
// ===========================================================================

// @desc    Onboard a WhatsApp Coexistence Account
// @route   POST /api/whatsapp/coexistence/onboard
// @access  Private (Admin)
exports.onboardCoexistenceAccount = async (req, res) => {
  if(process.env.WHATSAPP_VERIFIED_ONBOARDING==='true')return res.status(409).json({status:'error',code:'USE_VERIFIED_ONBOARDING_ATTEMPT',message:'Identity changes require verified onboarding.'});
  await ensureWhatsAppTable();
  const tenantId = req.user.tenant_id;
  const { isCoexistenceEnabled, onboardCoexistenceAccount } = require('../services/whatsappCoexistenceService');

  if (!isCoexistenceEnabled()) {
    return res.status(403).json({
      status: 'error',
      code: 'COEXISTENCE_FEATURE_DISABLED',
      message: 'WhatsApp Coexistence feature is currently disabled. Please enable ENABLE_WHATSAPP_COEXISTENCE.'
    });
  }

  const {
    code,
    access_token,
    phone_number_id,
    waba_id,
    display_phone_number,
    verified_name,
    label,
    branch_id,
    metadata,
    sync_contacts = false,
    sync_history = false,
    skip_meta_verification = false
  } = req.body;

  if (!phone_number_id) {
    return res.status(400).json({
      status: 'error',
      message: 'phone_number_id is required'
    });
  }

  const { processEmbeddedSignupAuthorization } = require('../services/whatsappCoexistenceService');

  try {
    const account = await processEmbeddedSignupAuthorization({
      tenantId,
      branchId: branch_id || req.user.branch_id || null,
      code,
      accessToken: access_token,
      phoneNumberId: phone_number_id,
      wabaId: waba_id,
      label: label || 'Coexistence WhatsApp',
      metadata,
      syncContacts: sync_contacts === true,
      syncHistory: sync_history === true,
      skipMetaVerification: skip_meta_verification
    });

    res.json({
      status: 'success',
      message: 'WhatsApp Coexistence account onboarded successfully',
      data: account
    });
  } catch (err) {
    console.error('[WhatsApp onboardCoexistenceAccount]', err.message);
    res.status(400).json({ status: 'error', message: err.message });
  }
};

// @desc    Get Coexistence Account Status
// @route   GET /api/whatsapp/coexistence/status/:id
// @access  Private (Admin)
exports.getCoexistenceStatus = async (req, res) => {
  await ensureWhatsAppTable();
  const tenantId = req.user.tenant_id;
  const accountId = req.params.id;
  const { getCoexistenceAccountStatus } = require('../services/whatsappCoexistenceService');

  try {
    const status = await getCoexistenceAccountStatus(tenantId, accountId);
    if (!status) {
      return res.status(404).json({ status: 'error', message: 'WhatsApp account not found' });
    }
    res.json({ status: 'success', data: status });
  } catch (err) {
    console.error('[WhatsApp getCoexistenceStatus]', err.message);
    res.status(500).json({ status: 'error', message: err.message });
  }
};

