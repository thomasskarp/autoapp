-- ============================================================================
-- AUTOAPP v1.0 — ESQUEMA DEFINITIVO MULTI-TENANT Y GOBERNANZA DE DATOS (RLS)
-- ============================================================================
-- Ejecutar UNA SOLA VEZ en:
-- Supabase Dashboard > SQL Editor > New Query > Run
--
-- Características:
-- 1. Idempotente (seguro para re-ejecutar sin romper datos existentes).
-- 2. Crea tablas relacionales: agencies, user_profiles, agency_integrations.
-- 3. Agrega agency_id a DB_STOCK, DB_STOCK_OKM, DB_LEADS, DB_INTERACCIONES.
-- 4. Agrega columnas ARM/IA faltantes en DB_LEADS (Temperatura, Next_Best_Action, etc.).
-- 5. Migra automáticamente tus usuarios actuales (auth.users) y asigna vehículos
--    existentes desde el índice legado APP_ENVIOS hacia la columna real agency_id.
-- 6. Reemplaza las políticas permisivas USING (true) por aislamiento estricto RLS.
-- ============================================================================

-- 1. Tablas núcleo de Multi-Tenancy
CREATE TABLE IF NOT EXISTS public.agencies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  logo_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  agency_id TEXT REFERENCES public.agencies(id) ON DELETE SET NULL,
  full_name TEXT,
  role TEXT DEFAULT 'vendedor' CHECK (role IN ('owner', 'admin', 'vendedor', 'seller', 'superadmin')),
  avatar_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.agency_integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id TEXT NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  access_token TEXT NOT NULL,
  refresh_token TEXT,
  expires_at TIMESTAMPTZ,
  user_id TEXT,
  nickname TEXT,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT unique_agency_provider UNIQUE (agency_id, provider)
);

-- 2. Asegurar columnas relacionales y de ARM en tablas operativas
ALTER TABLE public."DB_STOCK"
  ADD COLUMN IF NOT EXISTS agency_id TEXT REFERENCES public.agencies(id) ON DELETE SET NULL;

ALTER TABLE public."DB_STOCK_OKM"
  ADD COLUMN IF NOT EXISTS agency_id TEXT REFERENCES public.agencies(id) ON DELETE SET NULL;

ALTER TABLE public."DB_LEADS"
  ADD COLUMN IF NOT EXISTS "Email" TEXT,
  ADD COLUMN IF NOT EXISTS "Presupuesto" TEXT,
  ADD COLUMN IF NOT EXISTS "Moneda" TEXT DEFAULT 'ARS',
  ADD COLUMN IF NOT EXISTS "Vendedor_Asignado" TEXT,
  ADD COLUMN IF NOT EXISTS "Proximo_Recordatorio" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "Temperatura" TEXT DEFAULT 'TIBIO',
  ADD COLUMN IF NOT EXISTS "Next_Best_Action" TEXT,
  ADD COLUMN IF NOT EXISTS "AI_Summary" TEXT,
  ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS agency_id TEXT REFERENCES public.agencies(id) ON DELETE SET NULL;

ALTER TABLE public."DB_INTERACCIONES"
  ADD COLUMN IF NOT EXISTS "ID_LEAD" TEXT,
  ADD COLUMN IF NOT EXISTS "Patente" TEXT,
  ADD COLUMN IF NOT EXISTS "Tipo_Interaccion" TEXT DEFAULT 'WHATSAPP',
  ADD COLUMN IF NOT EXISTS "Remitente" TEXT DEFAULT 'CLIENTE',
  ADD COLUMN IF NOT EXISTS "Fecha" TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS "Vendedor" TEXT,
  ADD COLUMN IF NOT EXISTS "Detalle_Conversacion" TEXT,
  ADD COLUMN IF NOT EXISTS agency_id TEXT REFERENCES public.agencies(id) ON DELETE SET NULL;

-- Índices de rendimiento
CREATE INDEX IF NOT EXISTS idx_stock_agency ON public."DB_STOCK"(agency_id);
CREATE INDEX IF NOT EXISTS idx_stock_okm_agency ON public."DB_STOCK_OKM"(agency_id);
CREATE INDEX IF NOT EXISTS idx_leads_agency_stage ON public."DB_LEADS"(agency_id, "Etapa");
CREATE INDEX IF NOT EXISTS idx_interacciones_lead ON public."DB_INTERACCIONES"("ID_LEAD");

-- 3. Migración automática de agencias, perfiles de usuario y stock existente
INSERT INTO public.agencies (id, name, slug)
VALUES ('okm_motors', 'OKM Motors', 'okm-motors')
ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE
  u RECORD;
  raw_role TEXT;
  is_indep BOOLEAN;
  target_agency_id TEXT;
  target_agency_name TEXT;
  rec RECORD;
  vid TEXT;
BEGIN
  -- 3A. Crear agencias independientes y perfiles desde auth.users
  FOR u IN SELECT id, email, raw_user_meta_data FROM auth.users LOOP
    raw_role := LOWER(COALESCE(u.raw_user_meta_data->>'role', 'vendedor'));
    is_indep := COALESCE((u.raw_user_meta_data->>'is_independent')::boolean, false)
                OR (
                  LOWER(COALESCE(u.email, '')) NOT IN (
                    'okmmotorschaco@gmail.com',
                    'tomas.skarp@gmail.com',
                    'juanpablonu07@gmail.com',
                    'tomas.skarp@homail.com'
                  )
                  AND COALESCE(u.raw_user_meta_data->>'admin_id', '') = ''
                  AND COALESCE(u.raw_user_meta_data->>'admin_email', '') = ''
                );

    IF is_indep THEN
      target_agency_id := COALESCE(NULLIF(u.raw_user_meta_data->>'agency_id', ''), u.id::text);
      target_agency_name := COALESCE(NULLIF(u.raw_user_meta_data->>'agency_name', ''), NULLIF(u.raw_user_meta_data->>'name', ''), split_part(u.email, '@', 1));
      INSERT INTO public.agencies (id, name, slug)
      VALUES (target_agency_id, target_agency_name, 'agency-' || LEFT(target_agency_id, 12))
      ON CONFLICT (id) DO NOTHING;
    ELSE
      target_agency_id := COALESCE(
        NULLIF(u.raw_user_meta_data->>'admin_id', ''),
        NULLIF(u.raw_user_meta_data->>'agency_id', ''),
        'okm_motors'
      );
      -- Asegurar existencia si venía referenciado por admin_id
      INSERT INTO public.agencies (id, name, slug)
      VALUES (target_agency_id, 'Agencia ' || LEFT(target_agency_id, 8), 'agency-' || LEFT(target_agency_id, 12))
      ON CONFLICT (id) DO NOTHING;
    END IF;

    INSERT INTO public.user_profiles (id, agency_id, full_name, role)
    VALUES (
      u.id,
      target_agency_id,
      COALESCE(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', split_part(u.email, '@', 1)),
      CASE
        WHEN raw_role IN ('owner', 'admin', 'vendedor', 'seller', 'superadmin') THEN raw_role
        WHEN raw_role = 'administrador' THEN 'admin'
        ELSE 'vendedor'
      END
    )
    ON CONFLICT (id) DO UPDATE SET
      agency_id = EXCLUDED.agency_id,
      full_name = EXCLUDED.full_name,
      role = EXCLUDED.role;
  END LOOP;

  -- 3B. Migrar pertenencia de vehículos de agencias independientes desde APP_ENVIOS
  FOR rec IN
    SELECT "Cliente_Nombre" AS ag_id, "Observaciones" AS obs
    FROM public."APP_ENVIOS"
    WHERE "ID" LIKE 'CONFIG_AGENCY_STOCK_%'
      AND "Observaciones" IS NOT NULL
      AND "Observaciones" LIKE '[%'
  LOOP
    INSERT INTO public.agencies (id, name, slug)
    VALUES (rec.ag_id, 'Agencia ' || LEFT(rec.ag_id, 8), 'agency-' || LEFT(rec.ag_id, 12))
    ON CONFLICT (id) DO NOTHING;

    FOR vid IN SELECT jsonb_array_elements_text(rec.obs::jsonb) LOOP
      UPDATE public."DB_STOCK" SET agency_id = rec.ag_id WHERE "ID"::text = vid;
      UPDATE public."DB_STOCK_OKM" SET agency_id = rec.ag_id WHERE "ID"::text = vid;
    END LOOP;
  END LOOP;
END $$;

-- 3C. Asignar filas sin agencia al pool principal okm_motors
UPDATE public."DB_STOCK" SET agency_id = 'okm_motors' WHERE agency_id IS NULL;
UPDATE public."DB_STOCK_OKM" SET agency_id = 'okm_motors' WHERE agency_id IS NULL;
UPDATE public."DB_LEADS" SET agency_id = 'okm_motors' WHERE agency_id IS NULL;
UPDATE public."DB_INTERACCIONES" SET agency_id = 'okm_motors' WHERE agency_id IS NULL;

-- 4. Función helper segura para RLS multi-tenant
CREATE OR REPLACE FUNCTION public.current_user_agency_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT agency_id FROM public.user_profiles WHERE id = auth.uid() LIMIT 1;
$$;

-- 5. Endurecer políticas RLS por agencia (reemplaza USING (true))
ALTER TABLE public.agencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."DB_STOCK" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."DB_STOCK_OKM" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."DB_LEADS" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."DB_INTERACCIONES" ENABLE ROW LEVEL SECURITY;

-- Agencies: cada usuario ve su propia agencia
DROP POLICY IF EXISTS "agencies_own_select" ON public.agencies;
CREATE POLICY "agencies_own_select" ON public.agencies
  FOR SELECT TO authenticated
  USING (id = public.current_user_agency_id());

-- User Profiles: cada usuario ve perfiles de su misma agencia
DROP POLICY IF EXISTS "profiles_same_agency_select" ON public.user_profiles;
CREATE POLICY "profiles_same_agency_select" ON public.user_profiles
  FOR SELECT TO authenticated
  USING (agency_id = public.current_user_agency_id() OR id = auth.uid());

-- Agency Integrations: estricto por agency_id
DROP POLICY IF EXISTS "AutoApp_Integrations_Policy" ON public.agency_integrations;
DROP POLICY IF EXISTS "AutoApp_agency_integrations_Policy" ON public.agency_integrations;
DROP POLICY IF EXISTS "AutoApp_agency_integrations_Auth" ON public.agency_integrations;
DROP POLICY IF EXISTS "integrations_tenant_all" ON public.agency_integrations;
CREATE POLICY "integrations_tenant_all" ON public.agency_integrations
  FOR ALL TO authenticated
  USING (agency_id = public.current_user_agency_id())
  WITH CHECK (agency_id = public.current_user_agency_id());

-- DB_STOCK: estricto por agency_id para usuarios autenticados
DROP POLICY IF EXISTS "AutoApp_DB_STOCK_Policy" ON public."DB_STOCK";
DROP POLICY IF EXISTS "AutoApp_DB_STOCK_Select" ON public."DB_STOCK";
DROP POLICY IF EXISTS "AutoApp_DB_STOCK_Modify" ON public."DB_STOCK";
DROP POLICY IF EXISTS "stock_tenant_all" ON public."DB_STOCK";
CREATE POLICY "stock_tenant_all" ON public."DB_STOCK"
  FOR ALL TO authenticated
  USING (agency_id = public.current_user_agency_id())
  WITH CHECK (agency_id = public.current_user_agency_id());

-- DB_STOCK_OKM: estricto por agency_id para usuarios autenticados
DROP POLICY IF EXISTS "AutoApp_DB_STOCK_OKM_Policy" ON public."DB_STOCK_OKM";
DROP POLICY IF EXISTS "AutoApp_DB_STOCK_OKM_Select" ON public."DB_STOCK_OKM";
DROP POLICY IF EXISTS "AutoApp_DB_STOCK_OKM_Modify" ON public."DB_STOCK_OKM";
DROP POLICY IF EXISTS "stock_okm_tenant_all" ON public."DB_STOCK_OKM";
CREATE POLICY "stock_okm_tenant_all" ON public."DB_STOCK_OKM"
  FOR ALL TO authenticated
  USING (agency_id = public.current_user_agency_id())
  WITH CHECK (agency_id = public.current_user_agency_id());

-- DB_LEADS: estricto por agency_id
DROP POLICY IF EXISTS "AutoApp_DB_LEADS_Policy" ON public."DB_LEADS";
DROP POLICY IF EXISTS "AutoApp_DB_LEADS_Auth" ON public."DB_LEADS";
DROP POLICY IF EXISTS "AutoApp_DB_LEADS_Insert_Public" ON public."DB_LEADS";
DROP POLICY IF EXISTS "leads_tenant_all" ON public."DB_LEADS";
CREATE POLICY "leads_tenant_all" ON public."DB_LEADS"
  FOR ALL TO authenticated
  USING (agency_id = public.current_user_agency_id())
  WITH CHECK (agency_id = public.current_user_agency_id());

-- DB_INTERACCIONES: estricto por agency_id
DROP POLICY IF EXISTS "AutoApp_DB_INTERACCIONES_Policy" ON public."DB_INTERACCIONES";
DROP POLICY IF EXISTS "AutoApp_DB_INTERACCIONES_Auth" ON public."DB_INTERACCIONES";
DROP POLICY IF EXISTS "interacciones_tenant_all" ON public."DB_INTERACCIONES";
CREATE POLICY "interacciones_tenant_all" ON public."DB_INTERACCIONES"
  FOR ALL TO authenticated
  USING (agency_id = public.current_user_agency_id())
  WITH CHECK (agency_id = public.current_user_agency_id());

-- 6. Habilitar Realtime en DB_LEADS y DB_INTERACCIONES
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'DB_LEADS'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public."DB_LEADS";
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'DB_INTERACCIONES'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public."DB_INTERACCIONES";
  END IF;
END $$;
