ALTER TABLE "otp_challenges" ADD COLUMN "ip_hash" text;--> statement-breakpoint
CREATE INDEX "otp_challenges_ip_hash_idx" ON "otp_challenges" USING btree ("ip_hash","created_at");