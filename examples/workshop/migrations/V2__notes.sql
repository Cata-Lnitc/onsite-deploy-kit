ALTER TABLE tickets ADD COLUMN notes VARCHAR(96) NULL;
CREATE INDEX ix_ticket_description ON tickets (description);
