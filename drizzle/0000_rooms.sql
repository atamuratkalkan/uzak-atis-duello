CREATE TABLE `rooms` (
  `code` text PRIMARY KEY NOT NULL,
  `host_token` text NOT NULL,
  `guest_token` text,
  `offer` text,
  `answer` text,
  `created_at` integer NOT NULL
);
