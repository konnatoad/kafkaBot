const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  EmbedBuilder,
} = require("discord.js");
const Quote = require("../../../../schemas/quoteSchema");
const DailyQuote = require("../../../../schemas/dailyQuoteSchema");
const logger = require("../../../../extra/logger");
const { pickOne } = require("../../../../utils/random");
const {
  isTimezone,
  suggestTimezones,
  clockTime,
  calendarDate,
  parseClockTime,
} = require("../../../../utils/timezones");

// how many past daily quotes a server won't see again
const RECENT_LIMIT = 20;

const sendDailyQuote = async (client, now = new Date()) => {
  const guilds = await DailyQuote.find();

  for (const guild of guilds) {
    try {
      const today = calendarDate(guild.timezone, now);
      if (clockTime(guild.timezone, now) !== guild.time) continue;
      if (guild.lastSentDate === today) continue;

      const channel = await client.channels
        .fetch(guild.channelId)
        .catch(() => null);
      if (!channel) {
        logger.warn(`Channel not found for guild ${guild.guildId}. Skipping.`);
        continue;
      }

      const permissions = channel.permissionsFor(client.user);
      if (!permissions || !permissions.has("SendMessages")) {
        logger.warn(
          `Missing permissions to send messages in channel ${channel.id}.`,
        );
        continue;
      }

      const claimed = await DailyQuote.updateOne(
        { _id: guild._id, lastSentDate: { $ne: today } },
        { $set: { lastSentDate: today } },
      );
      if (claimed.modifiedCount === 0) continue;

      const quotes = await Quote.find({ guildId: guild.guildId });
      if (quotes.length === 0) {
        if (guild.emptyNotified) {
          logger.warn(`No quotes found for guild ${guild.guildId}. Skipping.`);
          continue;
        }
        await channel.send("There are no quotes on this server yet.");
        await DailyQuote.updateOne(
          { _id: guild._id },
          { $set: { emptyNotified: true } },
        );
        logger.info(`No-quotes notice sent in guild ${guild.guildId}.`);
        continue;
      }

      const recent = guild.recentQuotes || [];
      const fresh = quotes.filter(
        (quote) => !recent.includes(quote._id.toString()),
      );
      if (!fresh.length) {
        logger.info(
          `All quotes used in guild ${guild.guildId}, starting over.`,
        );
      }
      const randomQuote = pickOne(fresh.length ? fresh : quotes);
      const formattedDate = randomQuote.date.toLocaleDateString("fi-FI");

      const quoteNumber = guild.quoteCount + 1;
      const currentDate = now.toLocaleDateString("fi-FI", {
        timeZone: guild.timezone,
      });

      const embed = new EmbedBuilder()
        .setTitle(`**Quote of the Day #${quoteNumber}** \n${currentDate}`)
        .setDescription(`*${randomQuote.content}*`)
        .setColor("Blurple")
        .addFields(
          { name: "Author", value: randomQuote.author, inline: true },
          { name: "Date", value: formattedDate, inline: true },
        );

      await channel.send({ embeds: [embed] });
      await DailyQuote.updateOne(
        { _id: guild._id },
        {
          $set: {
            recentQuotes: [
              ...(fresh.length ? recent : []),
              randomQuote._id.toString(),
            ].slice(-RECENT_LIMIT),
            emptyNotified: false,
          },
          $inc: { quoteCount: 1 },
        },
      );
      logger.info(
        `Quote sent to channel ${channel.id} in guild ${guild.guildId}.`,
      );
    } catch (error) {
      logger.error(
        `An error occurred while sending a quote to guild ${guild.guildId}:`,
        error,
      );
    }
  }
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName("dailyquote")
    .setDescription("post a saved quote every day")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((subcommand) =>
      subcommand
        .setName("enable")
        .setDescription("turn on daily quotes in a channel")
        .addChannelOption((option) =>
          option
            .setName("channel")
            .setDescription("Channel to send quotes to")
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName("time")
            .setDescription("Time to post, HH:MM 24h. Default 09:00"),
        )
        .addStringOption((option) =>
          option
            .setName("timezone")
            .setDescription(
              "Your timezone, start typing to search. Default Europe/Helsinki",
            )
            .setAutocomplete(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName("disable").setDescription("turn off daily quotes"),
    ),

  async run({ interaction }) {
    try {
      const subcommand = interaction.options.getSubcommand();

      if (subcommand === "enable") {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const channel = interaction.options.getChannel("channel");
        const typedTime = interaction.options.getString("time");
        const time = typedTime && parseClockTime(typedTime);
        if (typedTime && !time) {
          await interaction.editReply("Invalid time format. Please use HH:MM.");
          return;
        }

        const timezone = interaction.options.getString("timezone");
        if (timezone && !isTimezone(timezone)) {
          await interaction.editReply(
            "Invalid timezone. Please use the autocomplete suggestions.",
          );
          return;
        }

        const saved = await DailyQuote.findOneAndUpdate(
          { guildId: interaction.guildId },
          {
            channelId: channel.id,
            ...(time && { time }),
            ...(timezone && { timezone }),
            $setOnInsert: { quoteCount: 0, recentQuotes: [] },
          },
          { upsert: true, new: true },
        );

        await interaction.editReply({
          content: `Daily quotes enabled! Quotes will be sent to ${channel} at ${saved.time} (${saved.timezone}).`,
        });
      } else if (subcommand === "disable") {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        await DailyQuote.findOneAndDelete({ guildId: interaction.guildId });

        await interaction.editReply({
          content: "Daily quotes have been disabled.",
        });
      }
    } catch (error) {
      logger.error("An error occurred:", error);

      if (interaction.deferred || interaction.replied) {
        await interaction.editReply({
          content: "An error occurred while processing the command.",
        });
      } else {
        await interaction.reply({
          content: "An error occurred while processing the command.",
          flags: MessageFlags.Ephemeral,
        });
      }
    }
  },

  async autocomplete({ interaction }) {
    const names = suggestTimezones(interaction.options.getFocused());
    await interaction
      .respond(names.map((name) => ({ name, value: name })))
      .catch(() => {});
  },

  sendDailyQuote,
};
