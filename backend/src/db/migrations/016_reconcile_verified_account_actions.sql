-- Reconcile production drift in verified account-action token constraints.
-- Migration 014 already creates the table on fresh databases. Some existing
-- databases have the table with weaker email validation and no token-hash
-- format check. Add only the missing constraints; preserve all rows, indexes,
-- foreign keys, and the existing RLS configuration.

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.account_action_tokens'::regclass
      AND conname = 'account_action_tokens_email_length_check'
  ) THEN
    ALTER TABLE public.account_action_tokens
      ADD CONSTRAINT account_action_tokens_email_length_check
      CHECK (char_length(email) BETWEEN 3 AND 254)
      NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.account_action_tokens'::regclass
      AND conname = 'account_action_tokens_token_hash_format_check'
  ) THEN
    ALTER TABLE public.account_action_tokens
      ADD CONSTRAINT account_action_tokens_token_hash_format_check
      CHECK (token_hash ~ '^[a-f0-9]{64}$')
      NOT VALID;
  END IF;
END
$migration$;

-- Validate existing rows before considering the reconciliation complete.
ALTER TABLE public.account_action_tokens
  VALIDATE CONSTRAINT account_action_tokens_email_length_check;

ALTER TABLE public.account_action_tokens
  VALIDATE CONSTRAINT account_action_tokens_token_hash_format_check;
