CREATE EXTENSION IF NOT EXISTS "pgcrypto";--> statement-breakpoint
CREATE TYPE "public"."game_phase" AS ENUM('LOBBY', 'MISSION', 'DISCUSSION', 'ROUND_TABLE', 'REVEAL', 'NIGHT', 'ENDGAME', 'FINISHED');--> statement-breakpoint
CREATE TYPE "public"."player_role" AS ENUM('FAITHFUL', 'TRAITOR');--> statement-breakpoint
CREATE TYPE "public"."player_status" AS ENUM('ALIVE', 'MURDERED', 'BANISHED', 'WITHDRAWN');--> statement-breakpoint
CREATE TABLE "events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"game_id" uuid NOT NULL,
	"round_no" integer,
	"type" text NOT NULL,
	"visibility" text DEFAULT 'PUBLIC' NOT NULL,
	"actor_id" uuid,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"delivered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "games" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"phase" "game_phase" DEFAULT 'LOBBY' NOT NULL,
	"round_no" integer DEFAULT 0 NOT NULL,
	"pot" integer DEFAULT 0 NOT NULL,
	"host_token" text NOT NULL,
	"invite_token" text,
	"test_mode" boolean DEFAULT false NOT NULL,
	"outcome" text,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"host_discord_id" text,
	"guild_id" text,
	"channel_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "games_host_token_unique" UNIQUE("host_token"),
	CONSTRAINT "games_invite_token_unique" UNIQUE("invite_token")
);
--> statement-breakpoint
CREATE TABLE "missions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"round_id" uuid NOT NULL,
	"title" text NOT NULL,
	"pot_delta" integer DEFAULT 0 NOT NULL,
	"shield_to" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "murders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"round_id" uuid NOT NULL,
	"target_id" uuid NOT NULL,
	"blocked" boolean DEFAULT false NOT NULL,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "murders_round_id_unique" UNIQUE("round_id")
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"game_id" uuid NOT NULL,
	"display_name" text NOT NULL,
	"token" text NOT NULL,
	"role" "player_role",
	"status" "player_status" DEFAULT 'ALIVE' NOT NULL,
	"seat_no" integer NOT NULL,
	"discord_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "players_token_unique" UNIQUE("token"),
	CONSTRAINT "players_game_id_seat_no_key" UNIQUE("game_id","seat_no"),
	CONSTRAINT "players_game_id_discord_user_id_key" UNIQUE("game_id","discord_user_id")
);
--> statement-breakpoint
CREATE TABLE "rounds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"game_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	CONSTRAINT "rounds_game_id_number_key" UNIQUE("game_id","number")
);
--> statement-breakpoint
CREATE TABLE "shields" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"round_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"consumed_at" timestamp with time zone,
	CONSTRAINT "shields_round_id_player_id_key" UNIQUE("round_id","player_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"discord_user_id" text PRIMARY KEY NOT NULL,
	"username" text,
	"avatar" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "votes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"round_id" uuid NOT NULL,
	"voter_id" uuid NOT NULL,
	"target_id" uuid NOT NULL,
	"cast_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "votes_round_id_voter_id_key" UNIQUE("round_id","voter_id")
);
--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_actor_id_players_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."players"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "missions" ADD CONSTRAINT "missions_round_id_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "missions" ADD CONSTRAINT "missions_shield_to_players_id_fk" FOREIGN KEY ("shield_to") REFERENCES "public"."players"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "murders" ADD CONSTRAINT "murders_round_id_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "murders" ADD CONSTRAINT "murders_target_id_players_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rounds" ADD CONSTRAINT "rounds_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shields" ADD CONSTRAINT "shields_round_id_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shields" ADD CONSTRAINT "shields_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "votes" ADD CONSTRAINT "votes_round_id_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "votes" ADD CONSTRAINT "votes_voter_id_players_id_fk" FOREIGN KEY ("voter_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "votes" ADD CONSTRAINT "votes_target_id_players_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "events_game_idx" ON "events" USING btree ("game_id","id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "events_undelivered_idx" ON "events" USING btree ("game_id","id") WHERE "events"."delivered_at" is null;--> statement-breakpoint
CREATE INDEX "games_host_idx" ON "games" USING btree ("host_discord_id");--> statement-breakpoint
CREATE INDEX "players_game_idx" ON "players" USING btree ("game_id");--> statement-breakpoint
CREATE INDEX "rounds_game_idx" ON "rounds" USING btree ("game_id","number" DESC NULLS LAST);