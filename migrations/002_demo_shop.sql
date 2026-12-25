-- The pretend shop behind the live demo. Each demo workspace has its own orders.
CREATE TABLE demo_orders (
  workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
  id text NOT NULL,
  customer text NOT NULL,
  email text NOT NULL,
  item text NOT NULL,
  total numeric(10, 2) NOT NULL,
  refunded numeric(10, 2) NOT NULL DEFAULT 0,
  refunds int NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id, id)
);
ALTER TABLE workspaces ADD COLUMN demo_tampered boolean NOT NULL DEFAULT false;
