ALTER TABLE `serial_atproto_connections` ADD `storage_location` text DEFAULT 'public' NOT NULL;--> statement-breakpoint
ALTER TABLE `serial_atproto_connections` ADD `storage_move` text;