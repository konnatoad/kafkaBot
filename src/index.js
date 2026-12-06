const path = require("path");
// before anything else: the logger reads LOG_WEBHOOK_URL when it's first required
require("dotenv").config({ path: path.join(__dirname, "../.env") });
const logger = require("./extra/logger");
const { Client, IntentsBitField, Partials } = require("discord.js");
const mongoose = require("mongoose");
const { CommandHandler } = require("djs-commander");
// axios waits forever by default; a hung YouTube or Twitch check would overlap the next one
// and post the same alert twice. Calls that set their own timeout keep it.
require("axios").defaults.timeout = 15_000;

const client = new Client({
  intents: [
    IntentsBitField.Flags.Guilds,
    IntentsBitField.Flags.GuildMembers,
    IntentsBitField.Flags.GuildMessages,
    IntentsBitField.Flags.MessageContent,
    IntentsBitField.Flags.GuildMessageReactions,
    IntentsBitField.Flags.GuildModeration,
    IntentsBitField.Flags.AutoModerationExecution,
  ],
  partials: [
    Partials.Channel,
    Partials.GuildMember,
    Partials.Message,
    Partials.Reaction,
  ],
});

new CommandHandler({
  client,
  commandsPath: path.join(__dirname, "commands"),
  eventsPath: path.join(__dirname, "events"),
  validationsPath: path.join(__dirname, "validations"),
  testServer: process.env.TESTSERVER,
});

// Resolve the guild from the channel ID in a Discord API error URL so errors say which server they came from
function describeErr(err) {
  const channelId = err?.url?.match(/channels\/(\d+)/)?.[1];
  const guild = channelId && client.channels.cache.get(channelId)?.guild;
  return `${guild ? `[guild "${guild.name}" ${guild.id}] ` : ""}${err?.stack || err}`;
}

// discord.js re-emits rejected async listeners as "error"; with no listener that throws and kills the process
client.on("error", (err) => logger.error(describeErr(err)));
process.on("unhandledRejection", (err) => logger.error(describeErr(err)));

const REQUIRED_ENV = ["TOKEN", "MONGODB_URI", "DEV_ID", "TESTSERVER"];
const missingEnv = REQUIRED_ENV.filter((key) => !process.env[key]);
if (missingEnv.length) {
  logger.error(
    `❌ Missing required environment variables: ${missingEnv.join(", ")}`,
  );
  process.exit(1);
}

const OPTIONAL_ENV = [
  "BUG",
  "FEEDBACK",
  "TWITCH_CLIENT_ID",
  "TWITCH_CLIENT_SECRET",
  "YOUTUBE_API_KEY",
];
const missingOpt = OPTIONAL_ENV.filter((key) => !process.env[key]);
if (missingOpt.length)
  logger.warn(
    `Optional env vars not set (features may be disabled): ${missingOpt.join(", ")}`,
  );

(async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    logger.info("✅ Successfully connected to MongoDB!");
  } catch (error) {
    logger.error("❌ MongoDB Connection Error:", error);
    process.exit(1);
  }

  client.login(process.env.TOKEN);
})();

async function shutdown(signal) {
  logger.info(`\n${signal} received, shutting down...`);
  client.destroy();
  await mongoose.disconnect();
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
