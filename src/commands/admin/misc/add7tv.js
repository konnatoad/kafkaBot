const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require("discord.js");
const sharp = require("sharp");
const logger = require("../../../extra/logger");

const MAX_EMOJI_BYTES = 256_000;
const OPEN_FOR = 5 * 60 * 1000;
// Discord's answers that are the server's to fix, not a bug
const EMOJI_ERRORS = {
  30008: "This server has no emoji slots left.",
  50013: "I need the **Create Expressions** permission to add emojis.",
};

// Discord emoji names are 2-32 letters, digits or underscores
const emojiName = (text) => text.replace(/[^a-z0-9_]/gi, "_").slice(0, 32);

function buttons(name, tooBig) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("add7tv_rename")
      .setLabel("Rename")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`add7tv_add:${name}`)
      .setLabel(`Add as ${name}`)
      .setStyle(ButtonStyle.Success)
      .setDisabled(name.length < 2 || tooBig),
    new ButtonBuilder()
      .setCustomId("add7tv_cancel")
      .setLabel("Cancel")
      .setStyle(ButtonStyle.Danger),
  );
}

module.exports = {
  run: async ({ interaction }) => {
    if (!interaction.inGuild()) {
      return interaction.reply("Run this inside a server.");
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const match = interaction.options
      .getString("link", true)
      .trim()
      .match(/\/emotes\/([a-zA-Z0-9]{24,})/);
    if (!match) {
      return interaction.editReply(
        "That doesn’t look like a valid 7TV emote link.",
      );
    }

    try {
      const res = await fetch(`https://7tv.io/v3/emotes/${match[1]}`);
      if (!res.ok) return interaction.editReply("Couldn’t reach the 7TV API");
      const emote = await res.json();
      let name = emojiName(emote.name);

      const file = emote.host.files
        .filter((f) => f.format === "WEBP")
        .sort((a, b) => b.width - a.width)[0];
      if (!file) {
        return interaction.editReply(
          "Couldn’t find a usable image for that emote.",
        );
      }
      const download = await fetch(`https:${emote.host.url}/${file.name}`);
      if (!download.ok)
        return interaction.editReply("Couldn’t download that emote from 7TV.");
      let image = Buffer.from(await download.arrayBuffer());

      const source = await sharp(image, { animated: true }).metadata();
      let extension = source.format;
      if (image.length > MAX_EMOJI_BYTES) {
        const animated = source.pages > 1;
        const resized = sharp(image, { animated: true }).resize(128, 128, {
          fit: "inside",
        });
        image = await (animated ? resized.gif() : resized.png()).toBuffer();
        extension = animated ? "gif" : "png";
      }
      const tooBig = image.length > MAX_EMOJI_BYTES;

      const view = (shown) => {
        const embed = new EmbedBuilder()
          .setColor("Blurple")
          .setTitle(`:${shown}:`)
          .setImage(`attachment://emote.${extension}`)
          .setDescription(
            tooBig
              ? `${(image.length / 1000).toFixed(1)} kB, over the 256 kB limit`
              : `${(image.length / 1000).toFixed(1)} kB`,
          );
        return { embeds: [embed], components: [buttons(shown, tooBig)] };
      };
      const message = await interaction.editReply({
        ...view(name),
        files: [new AttachmentBuilder(image, { name: `emote.${extension}` })],
      });

      let busy = false;
      let renaming = Promise.resolve();
      const collector = message.createMessageComponentCollector({
        filter: (i) => i.user.id === interaction.user.id,
        time: OPEN_FOR,
      });
      collector.on("collect", async (button) => {
        if (!button.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
          await button
            .update({
              content: "You need the Administrator permission to do that.",
              embeds: [],
              files: [],
              components: [],
            })
            .catch((error) =>
              logger.error("/add7tv: failed to refuse:", error),
            );
          return collector.stop("closed");
        }

        if (
          busy ||
          (button.customId.startsWith("add7tv_add:") &&
            button.customId !== `add7tv_add:${name}`)
        ) {
          return button
            .deferUpdate()
            .catch((error) => logger.error("/add7tv: failed to defer:", error));
        }

        if (button.customId === "add7tv_cancel") {
          busy = true;
          try {
            await button.update({
              content: "Cancelled.",
              embeds: [],
              files: [],
              components: [],
            });
          } catch (error) {
            logger.error("/add7tv: failed to cancel:", error);
            busy = false;
            return;
          }
          return collector.stop("closed");
        }

        if (button.customId === "add7tv_rename") {
          const formId = `add7tv_name_${button.id}`;
          const submitted = button
            .awaitModalSubmit({
              filter: (i) =>
                i.customId === formId && i.user.id === interaction.user.id,
              time: OPEN_FOR,
            })
            .catch(() => null);
          try {
            await button.showModal(
              new ModalBuilder()
                .setCustomId(formId)
                .setTitle("Rename emoji")
                .addComponents(
                  new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                      .setCustomId("name")
                      .setLabel("Emoji name")
                      .setStyle(TextInputStyle.Short)
                      .setValue(name)
                      .setMinLength(2)
                      .setMaxLength(32),
                  ),
                ),
            );
          } catch (error) {
            logger.error("/add7tv: failed to open the rename form:", error);
            return;
          }
          const submit = await submitted;
          if (!submit) return;
          if (busy || collector.ended) {
            return submit
              .deferUpdate()
              .catch((error) =>
                logger.error("/add7tv: failed to defer:", error),
              );
          }
          busy = true;
          try {
            await submit.deferUpdate();
          } catch (error) {
            logger.error("/add7tv: failed to rename:", error);
            busy = false;
            return;
          }
          const next = emojiName(submit.fields.getTextInputValue("name"));
          renaming = interaction
            .editReply(view(next))
            .then(() => {
              name = next;
            })
            .catch((error) =>
              logger.error("/add7tv: failed to rename:", error),
            );
          try {
            await renaming;
          } finally {
            busy = false;
          }
          return;
        }

        busy = true;
        const chosen = name;
        const bytes = image;
        try {
          await button.deferUpdate();
        } catch (error) {
          busy = false;
          logger.error("/add7tv: failed to defer:", error);
          return;
        }
        try {
          await interaction.editReply({ components: [] });
        } catch (error) {
          busy = false;
          logger.error("/add7tv: failed to lock the preview:", error);
          return;
        }
        let emoji;
        try {
          emoji = await interaction.guild.emojis.create({
            attachment: bytes,
            name: chosen,
          });
        } catch (err) {
          let content = "Something went wrong trying to add that emote.";
          if (EMOJI_ERRORS[err.code]) content = EMOJI_ERRORS[err.code];
          else logger.error("Error adding 7TV emote:", err);
          await interaction
            .editReply({ content, embeds: [], files: [], components: [] })
            .catch((error) =>
              logger.error("/add7tv: failed to show the error:", error),
            );
          return collector.stop("closed");
        }
        await interaction
          .editReply({
            content: `Added ${emoji}  \`:${emoji.name}:\``,
            embeds: [],
            files: [],
            components: [],
          })
          .catch((error) =>
            logger.error("/add7tv: failed to show the result:", error),
          );
        collector.stop("closed");
      });
      collector.on("end", async (_, reason) => {
        if (reason !== "time") return;
        await renaming;
        await interaction.editReply({ components: [] }).catch((error) => {
          if (![10008, 50027].includes(error.code)) {
            logger.error("/add7tv: failed to remove the buttons:", error);
          }
        });
      });
    } catch (err) {
      logger.error("Error adding 7TV emote:", err);
      return interaction.editReply(
        "Something went wrong trying to add that emote.",
      );
    }
  },

  data: new SlashCommandBuilder()
    .setName("add7tv")
    .setDescription("add a 7TV emote to this server")
    .addStringOption((option) =>
      option
        .setName("link")
        .setDescription("Full 7TV emote URL")
        .setRequired(true),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
};
