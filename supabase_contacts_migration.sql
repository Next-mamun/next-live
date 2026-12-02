-- ============================================================================
-- Next App: Contacts Friend Discovery Migration (Safe & Idempotent)
-- Run this in Supabase SQL Editor if your base tables already exist.
-- ============================================================================

-- 1. Add SHA-256 phone_hash & opt-in discoverable flag to public.profiles
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone_hash TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS discoverable_by_phone BOOLEAN DEFAULT TRUE;

CREATE INDEX IF NOT EXISTS profiles_phone_hash_idx
    ON public.profiles (phone_hash)
    WHERE phone_hash IS NOT NULL;

-- 2. Create user_contacts table (stores ONLY SHA-256 phone hashes & encrypted contact labels)
CREATE TABLE IF NOT EXISTS public.user_contacts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL,
    phone_hash TEXT NOT NULL,
    contact_name_encrypted TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS user_contacts_user_phone_hash_unique_idx
    ON public.user_contacts (user_id, phone_hash);

CREATE INDEX IF NOT EXISTS user_contacts_user_id_idx ON public.user_contacts (user_id);
CREATE INDEX IF NOT EXISTS user_contacts_phone_hash_idx ON public.user_contacts (phone_hash);

-- 3. Strict Row Level Security on user_contacts
ALTER TABLE public.user_contacts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_contacts_owner_access" ON public.user_contacts;
DROP POLICY IF EXISTS "user_contacts_owner_read" ON public.user_contacts;
DROP POLICY IF EXISTS "user_contacts_owner_insert" ON public.user_contacts;
DROP POLICY IF EXISTS "user_contacts_owner_update" ON public.user_contacts;
DROP POLICY IF EXISTS "user_contacts_service_delete" ON public.user_contacts;
CREATE POLICY "user_contacts_owner_read" ON public.user_contacts
    FOR SELECT
    USING (auth.role() = 'service_role' OR user_id = (auth.uid())::text);
CREATE POLICY "user_contacts_owner_insert" ON public.user_contacts
    FOR INSERT
    WITH CHECK (auth.role() = 'service_role' OR user_id = (auth.uid())::text);
CREATE POLICY "user_contacts_owner_update" ON public.user_contacts
    FOR UPDATE
    USING (auth.role() = 'service_role' OR user_id = (auth.uid())::text)
    WITH CHECK (auth.role() = 'service_role' OR user_id = (auth.uid())::text);
CREATE POLICY "user_contacts_service_delete" ON public.user_contacts
    FOR DELETE
    USING (auth.role() = 'service_role');

-- 4. Privacy-preserving friend suggestion matching RPC
CREATE OR REPLACE FUNCTION public.match_contact_friends(p_user_id TEXT, p_phone_hashes TEXT[])
RETURNS TABLE (
    id TEXT,
    display_name TEXT,
    username TEXT,
    avatar_url TEXT,
    is_verified BOOLEAN,
    phone_hash TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF p_user_id IS NULL OR length(trim(p_user_id)) = 0 OR length(p_user_id) > 128 THEN
        RAISE EXCEPTION 'Invalid user id';
    END IF;

    IF p_phone_hashes IS NULL OR array_length(p_phone_hashes, 1) IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        p.id,
        p.display_name,
        p.username,
        p.avatar_url,
        COALESCE(p.is_verified, FALSE) AS is_verified,
        p.phone_hash
    FROM public.profiles p
    WHERE p.phone_hash = ANY(p_phone_hashes[1:2000])
      AND COALESCE(p.discoverable_by_phone, TRUE) = TRUE
      AND COALESCE(p.is_group, FALSE) = FALSE
      AND p.id <> p_user_id
      AND NOT EXISTS (
          SELECT 1
          FROM public.friendships f
          WHERE (f.sender_id = p_user_id AND f.receiver_id = p.id)
             OR (f.receiver_id = p_user_id AND f.sender_id = p.id)
      )
    LIMIT 100;
END;
$$;

-- 5. Batch upsert & deletion RPCs scoped to user_id
CREATE OR REPLACE FUNCTION public.upsert_user_contacts(p_user_id TEXT, p_contacts JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    affected_count INTEGER := 0;
BEGIN
    IF p_user_id IS NULL OR length(trim(p_user_id)) = 0 OR length(p_user_id) > 128 THEN
        RAISE EXCEPTION 'Invalid user id';
    END IF;

    IF p_contacts IS NULL OR jsonb_typeof(p_contacts) <> 'array' THEN
        RETURN 0;
    END IF;

    WITH parsed AS (
        SELECT
            NULLIF(trim(item->>'phone_hash'), '') AS phone_hash,
            NULLIF(item->>'contact_name_encrypted', '') AS contact_name_encrypted
        FROM jsonb_array_elements(p_contacts) AS item
        LIMIT 1500
    ),
    upserted AS (
        INSERT INTO public.user_contacts (user_id, phone_hash, contact_name_encrypted, updated_at)
        SELECT p_user_id, parsed.phone_hash, parsed.contact_name_encrypted, NOW()
        FROM parsed
        WHERE parsed.phone_hash IS NOT NULL
          AND length(parsed.phone_hash) = 64
        ON CONFLICT (user_id, phone_hash)
        DO UPDATE SET
            contact_name_encrypted = COALESCE(EXCLUDED.contact_name_encrypted, public.user_contacts.contact_name_encrypted),
            updated_at = NOW()
        RETURNING 1
    )
    SELECT count(*) INTO affected_count FROM upserted;

    RETURN affected_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_user_contacts(p_user_id TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF p_user_id IS NULL OR length(trim(p_user_id)) = 0 OR length(p_user_id) > 128 THEN
        RAISE EXCEPTION 'Invalid user id';
    END IF;

    DELETE FROM public.user_contacts
    WHERE user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.match_contact_friends(TEXT, TEXT[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.upsert_user_contacts(TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_user_contacts(TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.match_contact_friends(TEXT, TEXT[]) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.upsert_user_contacts(TEXT, JSONB) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_user_contacts(TEXT) TO service_role;
