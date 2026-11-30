const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags,
} = require("discord.js");

const LevelUpConfig = require("../../../schemas/LevelUpConfig");
const logger = require("../../../extra/logger");

const data = new SlashCommandBuilder()
  .setName("level-up")
  .setDescription("choose where level-up messages are posted")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((subcommand) =>
    subcommand
      .setName("setup")
      .setDescription("set the channel level-up messages are posted in")
      .addChannelOption((opt) =>
        opt
          .setName("channel")
          .setDescription("Channel to post level-up messages in")
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(true),
      ),
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("disable")
      .setDescription("post level-up messages where people level up again"),
  );

const reply = (interaction, content) =>
  interaction.reply({ content, flags: MessageFlags.Ephemeral });

const setup = async ({ interaction }) => {
  if (!interaction.inGuild()) {
    return reply(interaction, "Run this inside a server.");
  }

  const channel = interaction.options.getChannel("channel", true);
  try {
    const existing = await LevelUpConfig.findOne({
      guildId: interaction.guildId,
    });
    if (existing) {
      return reply(
        interaction,
        `Level-up messages already go to <#${existing.channelId}>.\n` +
          "Use `/level-up disable` first if you want to change the channel.",
      );
    }

    const canPost = channel
      .permissionsFor(interaction.guild.members.me)
      ?.has(["ViewChannel", "SendMessages", "EmbedLinks"]);
    if (!canPost) {
      return reply(
        interaction,
        `I can't post in ${channel}. Pick a channel I can send embeds in.`,
      );
    }

    await LevelUpConfig.create({
      guildId: interaction.guildId,
      channelId: channel.id,
    });
    return reply(
      interaction,
      `Level-up messages will be posted in ${channel}.`,
    );
  } catch (err) {
    if (err?.code === 11000) {
      return reply(
        interaction,
        "The level-up channel was just set up by someone else.\n" +
          "Use `/level-up disable` first if you want to change the channel.",
      );
    }

    logger.error("level-up setup error:", err);
    return reply(interaction, "Failed to save the level-up channel.");
  }
};

const disable = async ({ interaction }) => {
  if (!interaction.inGuild()) {
    return reply(interaction, "Run this inside a server.");
  }

  try {
    const removed = await LevelUpConfig.findOneAndDelete({
      guildId: interaction.guildId,
    });
    return reply(
      interaction,
      removed
        ? "Level-up messages are posted where people level up again."
        : "No level-up channel is set up in this server.",
    );
  } catch (err) {
    logger.error("level-up disable error:", err);
    return reply(interaction, "Failed to disable the level-up channel.");
  }
};

module.exports = { data, subcommands: { setup, disable } };
