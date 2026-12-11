-- How a client first found the studio, chosen by the photographer from a fixed
-- list. One value per client; it is a business record, not client tracking.
ALTER TABLE clients ADD COLUMN inquiry_source TEXT
  CHECK (inquiry_source IS NULL OR inquiry_source IN (
    'client_referral', 'partner_referral', 'whatsapp', 'instagram',
    'facebook', 'walk_in', 'website', 'other'
  ));
