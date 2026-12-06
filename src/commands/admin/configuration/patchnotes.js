const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags,
} = require("discord.js");

const PatchNotesConfig = require("../../../schemas/PatchNotesConfig");
const { getChangelog } = require("../../../utils/changelog");
const logger = require("../../../extra/logger");

const data = new SlashCommandBuilder()
  .setName("patchnotes")
  .setDescription("choose where new kafkaBot versions are posted")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((subcommand) =>
    subcommand
      .setName("setup")
      .setDescription("set the channel patch notes are posted in")
      .addChannelOption((opt) =>
        opt
          .setName("channel")
          .setDescription("Channel to post patch notes in")
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(true),
      ),
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("disable")
      .setDescription("stop posting patch notes in this server"),
  );

const reply = (interaction, content) =>
  interaction.reply({ content, flags: MessageFlags.Ephemeral });

const setup = async ({ interaction }) => {
  if (!interaction.inGuild()) {
    return reply(interaction, "Run this inside a server.");
  }

  const channel = interaction.options.getChannel("channel", true);
  try {
    const existing = await PatchNotesConfig.findOne({
      guildId: interaction.guildId,
    });
    if (existing) {
      return reply(
        interaction,
        `Patch notes already go to <#${existing.channelId}>.\n` +
          "Use `/patchnotes disable` first if you want to change the channel.",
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

    let versions;
    try {
      versions = await getChangelog();
    } catch (err) {
      logger.warn("patchnotes setup: couldn't load the changelog:", err);
      return reply(
        interaction,
        "I couldn't load the changelog right now. Try again in a bit.",
      );
    }
    if (!versions?.length) {
      return reply(
        interaction,
        "The changelog has no versions yet. Try again later.",
      );
    }

    await PatchNotesConfig.create({
      guildId: interaction.guildId,
      channelId: channel.id,
      lastVersion: versions[0].version,
    });
    return reply(interaction, `New versions will be posted in ${channel}.`);
  } catch (err) {
    if (err?.code === 11000) {
      return reply(
        interaction,
        "The patch notes channel was just set up by someone else.\n" +
          "Use `/patchnotes disable` first if you want to change the channel.",
      );
    }

    logger.error("patchnotes setup error:", err);
    return reply(interaction, "Failed to save the patch notes channel.");
  }
};

const disable = async ({ interaction }) => {
  if (!interaction.inGuild()) {
    return reply(interaction, "Run this inside a server.");
  }

  try {
    const removed = await PatchNotesConfig.findOneAndDelete({
      guildId: interaction.guildId,
    });
    return reply(
      interaction,
      removed
        ? "Patch notes are no longer posted in this server."
        : "No patch notes channel is set up in this server.",
    );
  } catch (err) {
    logger.error("patchnotes disable error:", err);
    return reply(interaction, "Failed to disable the patch notes channel.");
  }
};

module.exports = { data, subcommands: { setup, disable } };
