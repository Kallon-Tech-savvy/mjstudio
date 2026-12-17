-- Email change: a signed-in user asks to move their account to a new address.
-- The token is bound to that user (user_id) and the NEW address (email), is
-- hashed like every other account token, and expires. The new address becomes
-- the sign-in only after its owner opens the link.
ALTER TABLE public.account_action_tokens
  DROP CONSTRAINT IF EXISTS account_action_tokens_purpose_check;
ALTER TABLE public.account_action_tokens
  ADD CONSTRAINT account_action_tokens_purpose_check
  CHECK (purpose IN ('signup', 'password_reset', 'email_change'));
ALTER TABLE public.account_action_tokens
  ADD CONSTRAINT account_action_tokens_email_change_user_check
  CHECK (purpose <> 'email_change' OR user_id IS NOT NULL);
