ALTER TABLE user_invitations
  ADD COLUMN IF NOT EXISTS email_status text NOT NULL DEFAULT 'Not sent',
  ADD COLUMN IF NOT EXISTS email_attempted_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_sent_at timestamptz;
