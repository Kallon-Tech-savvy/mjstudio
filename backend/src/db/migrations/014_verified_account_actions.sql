-- Existing identities remain intact. New owners verify email before provisioning.
ALTER TABLE public.users ADD COLUMN email_verified_at timestamptz;
CREATE TABLE public.account_action_tokens (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 254),
  purpose TEXT NOT NULL CHECK (purpose IN ('signup','password_reset')),
  user_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  CHECK (expires_at > created_at),
  CHECK (consumed_at IS NULL OR consumed_at >= created_at),
  CHECK (purpose <> 'signup' OR user_id IS NULL)
);
CREATE INDEX account_actions_email ON public.account_action_tokens(email,purpose);
CREATE INDEX account_actions_expiry ON public.account_action_tokens(expires_at);
ALTER TABLE public.account_action_tokens ENABLE ROW LEVEL SECURITY;
