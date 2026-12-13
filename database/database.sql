--
-- PostgreSQL database dump
--

\restrict 2YD3ARKEGmhpaMYShI66eVMAkvLYvQy4iWjQd7e40EQ3vbHnbgG9hkhXMkS87zl

-- Dumped from database version 16.16
-- Dumped by pg_dump version 16.16

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: billing; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA billing;


--
-- Name: identity; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA identity;


--
-- Name: ops; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA ops;


--
-- Name: telemetry; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA telemetry;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: plans; Type: TABLE; Schema: billing; Owner: -
--

CREATE TABLE billing.plans (
    code character varying(24) NOT NULL,
    name character varying(60) NOT NULL,
    price_idr_monthly integer DEFAULT 0 NOT NULL,
    price_usd_monthly integer DEFAULT 0 NOT NULL,
    yearly_discount_pct smallint DEFAULT 20 NOT NULL,
    rate_limit_per_min integer NOT NULL,
    daily_quota integer NOT NULL,
    is_public boolean DEFAULT true NOT NULL,
    sort_order smallint DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT plans_daily_quota_check CHECK ((daily_quota >= 1)),
    CONSTRAINT plans_price_idr_monthly_check CHECK ((price_idr_monthly >= 0)),
    CONSTRAINT plans_price_usd_monthly_check CHECK ((price_usd_monthly >= 0)),
    CONSTRAINT plans_rate_limit_per_min_check CHECK ((rate_limit_per_min >= 1)),
    CONSTRAINT plans_yearly_discount_pct_check CHECK (((yearly_discount_pct >= 0) AND (yearly_discount_pct <= 90)))
);


--
-- Name: subscriptions; Type: TABLE; Schema: billing; Owner: -
--

CREATE TABLE billing.subscriptions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    plan_code character varying(24) NOT NULL,
    billing_cycle character varying(16) DEFAULT 'monthly'::character varying NOT NULL,
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    current_period_start timestamp with time zone DEFAULT now() NOT NULL,
    current_period_end timestamp with time zone,
    payment_provider character varying(40),
    external_ref character varying(120),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT subscriptions_billing_cycle_check CHECK (((billing_cycle)::text = ANY ((ARRAY['monthly'::character varying, 'yearly'::character varying, 'custom'::character varying])::text[]))),
    CONSTRAINT subscriptions_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'past_due'::character varying, 'canceled'::character varying, 'expired'::character varying])::text[])))
);


--
-- Name: api_keys; Type: TABLE; Schema: identity; Owner: -
--

CREATE TABLE identity.api_keys (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name character varying(100) NOT NULL,
    key_prefix character varying(24) NOT NULL,
    key_hash character(64) NOT NULL,
    status character varying(16) DEFAULT 'enabled'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    last_used_at timestamp with time zone,
    revoked_at timestamp with time zone,
    owner_user_id uuid,
    CONSTRAINT api_keys_status_check CHECK (((status)::text = ANY ((ARRAY['enabled'::character varying, 'disabled'::character varying, 'revoked'::character varying])::text[])))
);


--
-- Name: user_sessions; Type: TABLE; Schema: identity; Owner: -
--

CREATE TABLE identity.user_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    token_hash character(64) NOT NULL,
    csrf_token_hash character(64) NOT NULL,
    user_agent character varying(512),
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone
);


--
-- Name: users; Type: TABLE; Schema: identity; Owner: -
--

CREATE TABLE identity.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email character varying(160) NOT NULL,
    username character varying(80) NOT NULL,
    password_hash text NOT NULL,
    role character varying(24) DEFAULT 'free'::character varying NOT NULL,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    max_keys integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    last_login_at timestamp with time zone,
    rate_limit_per_min integer DEFAULT 60 NOT NULL,
    daily_quota integer DEFAULT 1000 NOT NULL,
    CONSTRAINT users_daily_quota_check CHECK ((daily_quota >= 1)),
    CONSTRAINT users_max_keys_check CHECK (((max_keys >= 1) AND (max_keys <= 500))),
    CONSTRAINT users_rate_limit_per_min_check CHECK ((rate_limit_per_min >= 1)),
    CONSTRAINT users_role_check CHECK (((role)::text = ANY ((ARRAY['free'::character varying, 'pro'::character varying, 'team'::character varying, 'admin'::character varying])::text[]))),
    CONSTRAINT users_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'suspended'::character varying])::text[])))
);


--
-- Name: admin_audit_events; Type: TABLE; Schema: ops; Owner: -
--

CREATE TABLE ops.admin_audit_events (
    id bigint NOT NULL,
    admin_id uuid,
    event_type character varying(80) NOT NULL,
    ip_address inet,
    user_agent character varying(512),
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: admin_audit_events_id_seq; Type: SEQUENCE; Schema: ops; Owner: -
--

CREATE SEQUENCE ops.admin_audit_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: admin_audit_events_id_seq; Type: SEQUENCE OWNED BY; Schema: ops; Owner: -
--

ALTER SEQUENCE ops.admin_audit_events_id_seq OWNED BY ops.admin_audit_events.id;


--
-- Name: admin_sessions; Type: TABLE; Schema: ops; Owner: -
--

CREATE TABLE ops.admin_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    admin_id uuid NOT NULL,
    token_hash character(64) NOT NULL,
    csrf_hash character(64) NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    ip_address inet,
    user_agent character varying(512)
);


--
-- Name: admin_users; Type: TABLE; Schema: ops; Owner: -
--

CREATE TABLE ops.admin_users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    username character varying(80) NOT NULL,
    password_hash text NOT NULL,
    role character varying(32) DEFAULT 'admin'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    last_login_at timestamp with time zone,
    CONSTRAINT admin_users_role_check CHECK (((role)::text = 'admin'::text))
);


--
-- Name: resources; Type: TABLE; Schema: ops; Owner: -
--

CREATE TABLE ops.resources (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name character varying(160) NOT NULL,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: system_settings; Type: TABLE; Schema: ops; Owner: -
--

CREATE TABLE ops.system_settings (
    setting_key character varying(120) NOT NULL,
    setting_value jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid
);


--
-- Name: api_usage_daily; Type: TABLE; Schema: telemetry; Owner: -
--

CREATE TABLE telemetry.api_usage_daily (
    user_id uuid NOT NULL,
    usage_date date DEFAULT ((now() AT TIME ZONE 'UTC'::text))::date NOT NULL,
    service character varying(48) NOT NULL,
    request_count bigint DEFAULT 0 NOT NULL,
    error_count bigint DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT api_usage_daily_error_count_check CHECK ((error_count >= 0)),
    CONSTRAINT api_usage_daily_request_count_check CHECK ((request_count >= 0))
);


--
-- Name: admin_audit_events id; Type: DEFAULT; Schema: ops; Owner: -
--

ALTER TABLE ONLY ops.admin_audit_events ALTER COLUMN id SET DEFAULT nextval('ops.admin_audit_events_id_seq'::regclass);


--
-- Name: plans plans_pkey; Type: CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.plans
    ADD CONSTRAINT plans_pkey PRIMARY KEY (code);


--
-- Name: subscriptions subscriptions_pkey; Type: CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.subscriptions
    ADD CONSTRAINT subscriptions_pkey PRIMARY KEY (id);


--
-- Name: api_keys api_keys_key_hash_key; Type: CONSTRAINT; Schema: identity; Owner: -
--

ALTER TABLE ONLY identity.api_keys
    ADD CONSTRAINT api_keys_key_hash_key UNIQUE (key_hash);


--
-- Name: api_keys api_keys_pkey; Type: CONSTRAINT; Schema: identity; Owner: -
--

ALTER TABLE ONLY identity.api_keys
    ADD CONSTRAINT api_keys_pkey PRIMARY KEY (id);


--
-- Name: user_sessions user_sessions_pkey; Type: CONSTRAINT; Schema: identity; Owner: -
--

ALTER TABLE ONLY identity.user_sessions
    ADD CONSTRAINT user_sessions_pkey PRIMARY KEY (id);


--
-- Name: user_sessions user_sessions_token_hash_key; Type: CONSTRAINT; Schema: identity; Owner: -
--

ALTER TABLE ONLY identity.user_sessions
    ADD CONSTRAINT user_sessions_token_hash_key UNIQUE (token_hash);


--
-- Name: users users_email_key; Type: CONSTRAINT; Schema: identity; Owner: -
--

ALTER TABLE ONLY identity.users
    ADD CONSTRAINT users_email_key UNIQUE (email);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: identity; Owner: -
--

ALTER TABLE ONLY identity.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: users users_username_key; Type: CONSTRAINT; Schema: identity; Owner: -
--

ALTER TABLE ONLY identity.users
    ADD CONSTRAINT users_username_key UNIQUE (username);


--
-- Name: admin_audit_events admin_audit_events_pkey; Type: CONSTRAINT; Schema: ops; Owner: -
--

ALTER TABLE ONLY ops.admin_audit_events
    ADD CONSTRAINT admin_audit_events_pkey PRIMARY KEY (id);


--
-- Name: admin_sessions admin_sessions_pkey; Type: CONSTRAINT; Schema: ops; Owner: -
--

ALTER TABLE ONLY ops.admin_sessions
    ADD CONSTRAINT admin_sessions_pkey PRIMARY KEY (id);


--
-- Name: admin_sessions admin_sessions_token_hash_key; Type: CONSTRAINT; Schema: ops; Owner: -
--

ALTER TABLE ONLY ops.admin_sessions
    ADD CONSTRAINT admin_sessions_token_hash_key UNIQUE (token_hash);


--
-- Name: admin_users admin_users_pkey; Type: CONSTRAINT; Schema: ops; Owner: -
--

ALTER TABLE ONLY ops.admin_users
    ADD CONSTRAINT admin_users_pkey PRIMARY KEY (id);


--
-- Name: admin_users admin_users_username_key; Type: CONSTRAINT; Schema: ops; Owner: -
--

ALTER TABLE ONLY ops.admin_users
    ADD CONSTRAINT admin_users_username_key UNIQUE (username);


--
-- Name: resources resources_pkey; Type: CONSTRAINT; Schema: ops; Owner: -
--

ALTER TABLE ONLY ops.resources
    ADD CONSTRAINT resources_pkey PRIMARY KEY (id);


--
-- Name: system_settings system_settings_pkey; Type: CONSTRAINT; Schema: ops; Owner: -
--

ALTER TABLE ONLY ops.system_settings
    ADD CONSTRAINT system_settings_pkey PRIMARY KEY (setting_key);


--
-- Name: api_usage_daily pk_api_usage_daily; Type: CONSTRAINT; Schema: telemetry; Owner: -
--

ALTER TABLE ONLY telemetry.api_usage_daily
    ADD CONSTRAINT pk_api_usage_daily PRIMARY KEY (user_id, usage_date, service);


--
-- Name: idx_subscriptions_user_id; Type: INDEX; Schema: billing; Owner: -
--

CREATE INDEX idx_subscriptions_user_id ON billing.subscriptions USING btree (user_id);


--
-- Name: uq_subscriptions_one_active_per_user; Type: INDEX; Schema: billing; Owner: -
--

CREATE UNIQUE INDEX uq_subscriptions_one_active_per_user ON billing.subscriptions USING btree (user_id) WHERE ((status)::text = 'active'::text);


--
-- Name: api_keys_created_at_idx; Type: INDEX; Schema: identity; Owner: -
--

CREATE INDEX api_keys_created_at_idx ON identity.api_keys USING btree (created_at DESC);


--
-- Name: api_keys_owner_user_id_idx; Type: INDEX; Schema: identity; Owner: -
--

CREATE INDEX api_keys_owner_user_id_idx ON identity.api_keys USING btree (owner_user_id);


--
-- Name: api_keys_status_idx; Type: INDEX; Schema: identity; Owner: -
--

CREATE INDEX api_keys_status_idx ON identity.api_keys USING btree (status);


--
-- Name: uq_api_keys_one_active_per_user; Type: INDEX; Schema: identity; Owner: -
--

CREATE UNIQUE INDEX uq_api_keys_one_active_per_user ON identity.api_keys USING btree (owner_user_id) WHERE ((owner_user_id IS NOT NULL) AND ((status)::text <> 'revoked'::text));


--
-- Name: user_sessions_expires_at_idx; Type: INDEX; Schema: identity; Owner: -
--

CREATE INDEX user_sessions_expires_at_idx ON identity.user_sessions USING btree (expires_at);


--
-- Name: user_sessions_user_id_idx; Type: INDEX; Schema: identity; Owner: -
--

CREATE INDEX user_sessions_user_id_idx ON identity.user_sessions USING btree (user_id);


--
-- Name: users_created_at_idx; Type: INDEX; Schema: identity; Owner: -
--

CREATE INDEX users_created_at_idx ON identity.users USING btree (created_at DESC);


--
-- Name: users_role_idx; Type: INDEX; Schema: identity; Owner: -
--

CREATE INDEX users_role_idx ON identity.users USING btree (role);


--
-- Name: admin_audit_events_created_at_id_idx; Type: INDEX; Schema: ops; Owner: -
--

CREATE INDEX admin_audit_events_created_at_id_idx ON ops.admin_audit_events USING btree (created_at DESC, id DESC);


--
-- Name: admin_audit_events_type_created_idx; Type: INDEX; Schema: ops; Owner: -
--

CREATE INDEX admin_audit_events_type_created_idx ON ops.admin_audit_events USING btree (event_type, created_at DESC);


--
-- Name: admin_sessions_admin_created_idx; Type: INDEX; Schema: ops; Owner: -
--

CREATE INDEX admin_sessions_admin_created_idx ON ops.admin_sessions USING btree (admin_id, created_at DESC, id DESC);


--
-- Name: admin_sessions_expires_at_idx; Type: INDEX; Schema: ops; Owner: -
--

CREATE INDEX admin_sessions_expires_at_idx ON ops.admin_sessions USING btree (expires_at);


--
-- Name: resources_created_at_id_idx; Type: INDEX; Schema: ops; Owner: -
--

CREATE INDEX resources_created_at_id_idx ON ops.resources USING btree (created_at DESC, id DESC);


--
-- Name: resources_name_id_idx; Type: INDEX; Schema: ops; Owner: -
--

CREATE INDEX resources_name_id_idx ON ops.resources USING btree (name, id);


--
-- Name: resources_name_prefix_idx; Type: INDEX; Schema: ops; Owner: -
--

CREATE INDEX resources_name_prefix_idx ON ops.resources USING btree (lower((name)::text) text_pattern_ops);


--
-- Name: idx_api_usage_daily_date; Type: INDEX; Schema: telemetry; Owner: -
--

CREATE INDEX idx_api_usage_daily_date ON telemetry.api_usage_daily USING btree (usage_date DESC);


--
-- Name: subscriptions subscriptions_plan_code_fkey; Type: FK CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.subscriptions
    ADD CONSTRAINT subscriptions_plan_code_fkey FOREIGN KEY (plan_code) REFERENCES billing.plans(code);


--
-- Name: subscriptions subscriptions_user_id_fkey; Type: FK CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.subscriptions
    ADD CONSTRAINT subscriptions_user_id_fkey FOREIGN KEY (user_id) REFERENCES identity.users(id) ON DELETE CASCADE;


--
-- Name: api_keys api_keys_owner_user_id_fkey; Type: FK CONSTRAINT; Schema: identity; Owner: -
--

ALTER TABLE ONLY identity.api_keys
    ADD CONSTRAINT api_keys_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES identity.users(id) ON DELETE CASCADE;


--
-- Name: user_sessions user_sessions_user_id_fkey; Type: FK CONSTRAINT; Schema: identity; Owner: -
--

ALTER TABLE ONLY identity.user_sessions
    ADD CONSTRAINT user_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES identity.users(id) ON DELETE CASCADE;


--
-- Name: admin_audit_events admin_audit_events_admin_id_fkey; Type: FK CONSTRAINT; Schema: ops; Owner: -
--

ALTER TABLE ONLY ops.admin_audit_events
    ADD CONSTRAINT admin_audit_events_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES ops.admin_users(id) ON DELETE SET NULL;


--
-- Name: admin_sessions admin_sessions_admin_id_fkey; Type: FK CONSTRAINT; Schema: ops; Owner: -
--

ALTER TABLE ONLY ops.admin_sessions
    ADD CONSTRAINT admin_sessions_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES ops.admin_users(id) ON DELETE CASCADE;


--
-- Name: system_settings system_settings_updated_by_fkey; Type: FK CONSTRAINT; Schema: ops; Owner: -
--

ALTER TABLE ONLY ops.system_settings
    ADD CONSTRAINT system_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES ops.admin_users(id) ON DELETE SET NULL;


--
-- Name: api_usage_daily api_usage_daily_user_id_fkey; Type: FK CONSTRAINT; Schema: telemetry; Owner: -
--

ALTER TABLE ONLY telemetry.api_usage_daily
    ADD CONSTRAINT api_usage_daily_user_id_fkey FOREIGN KEY (user_id) REFERENCES identity.users(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--

\unrestrict 2YD3ARKEGmhpaMYShI66eVMAkvLYvQy4iWjQd7e40EQ3vbHnbgG9hkhXMkS87zl

