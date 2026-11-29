-- Bind every invitation, including historical grants, to its gallery's client.
-- Existing clients are not inferred from names/emails and no grants are merged.
ALTER TABLE gallery_access ADD COLUMN client_id UUID;
UPDATE gallery_access a SET client_id = g.client_id FROM galleries g WHERE g.id = a.gallery_id;
ALTER TABLE gallery_access ALTER COLUMN client_id SET NOT NULL;

ALTER TABLE galleries ADD CONSTRAINT uq_gallery_client_scope UNIQUE (id, client_id);
ALTER TABLE gallery_access ADD CONSTRAINT fk_access_gallery_client
  FOREIGN KEY (gallery_id, client_id) REFERENCES galleries (id, client_id) ON DELETE CASCADE;

-- Random generation is not a replacement for database-enforced identity.
-- Existing duplicates fail migration deliberately rather than choosing a client.
CREATE UNIQUE INDEX uq_gallery_access_secret_hash ON gallery_access (secret_token_hash);

-- Invitations are stable identities. Credential rotation creates a new row and
-- revokes the old one; it must not reassign a historical client's responses.
CREATE FUNCTION protect_gallery_access_identity() RETURNS TRIGGER AS $$
BEGIN
  IF NEW.gallery_id IS DISTINCT FROM OLD.gallery_id OR NEW.client_id IS DISTINCT FROM OLD.client_id THEN
    RAISE EXCEPTION 'Gallery access identity cannot be reassigned' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER gallery_access_identity_immutable
  BEFORE UPDATE OF gallery_id, client_id ON gallery_access
  FOR EACH ROW EXECUTE FUNCTION protect_gallery_access_identity();
