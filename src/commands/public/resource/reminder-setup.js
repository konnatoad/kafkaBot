const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const UserProfile = require("../../../schemas/UserProfile");
const logger = require("../../../extra/logger");
const { isTimezone, suggestTimezones } = require("../../../utils/timezones");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("remind")
    .setDescription("your daily reminders")
    .addSubcommand((subcommand) =>
      subcommand
        .setName("set")
        .setDescription("remind you to collect your dailies")
        .addStringOption((option) =>
          option
            .setName("time")
            .setDescription("Time to remind you to do dailies (HH:MM, 24h).")
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName("timezone")
            .setDescription(
              "Your timezone, start typing to search (e.g. London, New_York)",
            )
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("disable")
        .setDescription("turn off your daily reminder"),
    ),

  run: async ({ interaction }) => {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "This command can only be executed inside a server.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const subcommand = interaction.options.getSubcommand();

    try {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const owner = {
        userId: interaction.user.id,
        Guild: interaction.guild.id,
      };

      if (subcommand === "set") {
        const typed = interaction.options.getString("time").trim();
        const match = typed.match(/^([01]?[0-9]|2[0-3]):([0-5][0-9])$/);
        if (!match) {
          await interaction.editReply("Invalid time format. Please use HH:MM.");
          return;
        }
        // saved as "08:30" because that's what the reminder check compares to
        const reminderTime = `${match[1].padStart(2, "0")}:${match[2]}`;

        const reminderTimezone = interaction.options.getString(
          "timezone",
          true,
        );
        if (!isTimezone(reminderTimezone)) {
          await interaction.editReply(
            "Invalid timezone. Please use the autocomplete suggestions.",
          );
          return;
        }

        await UserProfile.updateOne(
          owner,
          { $set: { reminderTime, reminderTimezone } },
          { upsert: true },
        );

        await interaction.editReply(
          `Reminder set for ${reminderTime} (${reminderTimezone}).`,
        );
      } else if (subcommand === "disable") {
        const cleared = await UserProfile.findOneAndUpdate(
          { ...owner, reminderTime: { $ne: null } },
          { $set: { reminderTime: null } },
        );
        if (!cleared) {
          await interaction.editReply("You don't have a daily reminder set.");
          return;
        }

        await interaction.editReply({
          content: "Your daily reminder has been disabled.",
        });
      }
    } catch (error) {
      logger.error(
        `/remind ${subcommand} failed for ${interaction.user.id}:`,
        error,
      );
      await interaction.editReply({
        content:
          "An error occurred while managing your reminder. Please try again later.",
      });
    }
  },
  async autocomplete({ interaction }) {
    const names = suggestTimezones(interaction.options.getFocused());
    await interaction
      .respond(names.map((name) => ({ name, value: name })))
      .catch(() => {});
  },
};
