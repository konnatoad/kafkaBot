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

const MAX_EMOJI_BYTES = 262_144;
const OPEN_FOR = 5 * 60 * 1000;
// Discord's answers that are the server's to fix, not a bug
const EMOJI_ERRORS = {
  30008: "This server has no emoji slots left.",
  50013: "I need the **Create Expressions** permission to add emojis.",
};

// Discord emoji names are 2-32 letters, digits or underscores
const emojiName = (text) => text.replace(/[^a-z0-9_]/gi, "_").slice(0, 32);

const kib = (bytes) => (bytes / 1024).toFixed(1);

const addId = (name, revision) => `add7tv_add:${name}:${revision}`;

const emojiFile = (state) =>
  new AttachmentBuilder(state.bytes, { name: `emote.${state.extension}` });

/** emoji slots per kind, static and animated are counted apart */
function emojiLimit(guild) {
  const tierLimit = [50, 100, 150, 250][guild.premiumTier];
  return guild.features.includes("MORE_EMOJI")
    ? Math.max(200, tierLimit)
    : tierLimit;
}

function buttons(name, tooBig, wide, mode, revision) {
  const reshape = (id, label) =>
    new ButtonBuilder()
      .setCustomId(`add7tv_${id}`)
      .setLabel(label)
      .setStyle(mode === id ? ButtonStyle.Primary : ButtonStyle.Secondary);
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("add7tv_rename")
      .setLabel("Rename")
      .setStyle(ButtonStyle.Secondary),
    ...(wide ? [reshape("crop", "Crop"), reshape("stretch", "Stretch")] : []),
    new ButtonBuilder()
      .setCustomId(addId(name, revision))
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
      const original = Buffer.from(await download.arrayBuffer());

      const source = await sharp(original, { animated: true }).metadata();
      const animated = source.pages > 1;
      const height = source.pageHeight ?? source.height;
      const wide = Math.max(source.width / height, height / source.width) > 2;

      const encode = async (picked) => {
        if (picked === "fit" && original.length <= MAX_EMOJI_BYTES) {
          return { bytes: original, extension: source.format, mode: picked };
        }
        const resized = sharp(original, { animated: true }).resize(128, 128, {
          fit: { fit: "inside", crop: "cover", stretch: "fill" }[picked],
        });
        return {
          bytes: await (animated ? resized.gif() : resized.png()).toBuffer(),
          extension: animated ? "gif" : "png",
          mode: picked,
        };
      };

      let slots = null;
      try {
        const emojis = await interaction.guild.emojis.fetch();
        await interaction.guild.roles.fetch();
        const integrations = await interaction.guild.fetchIntegrations();
        const subscriptionIds = new Set(
          integrations
            .filter((i) => i.type === "guild_subscription")
            .map((i) => i.id),
        );
        const used = emojis.filter(
          (e) =>
            Boolean(e.animated) === animated &&
            !e.roles.cache.some((r) =>
              subscriptionIds.has(r.tags?.integrationId),
            ),
        ).size;
        const kind = animated ? "animated" : "static";
        const slotsLeft = emojiLimit(interaction.guild) - used;
        slots =
          slotsLeft > 0
            ? `${kind} slots left: ${slotsLeft}`
            : `no ${kind} slots left`;
      } catch (error) {
        logger.error("/add7tv: failed to count the emoji slots:", error);
      }

      const view = (state, shownName, revision) => {
        const tooBig = state.bytes.length > MAX_EMOJI_BYTES;
        const smaller = state.bytes.length < original.length;
        const verb = smaller ? "shrunk" : "resized";
        let size = `${kib(original.length)} KiB`;
        if (state.bytes !== original) {
          if (original.length > MAX_EMOJI_BYTES) {
            const over = kib(original.length - MAX_EMOJI_BYTES);
            size += `, ${over} KiB over the 256 KiB limit`;
          }
          size += `, ${verb} to ${kib(state.bytes.length)} KiB`;
          if (tooBig) size += ", still over the limit";
        }
        if (wide && state.mode === "fit") {
          size += "\nVery wide or tall, Discord shows it small in chat.";
        }
        const embed = new EmbedBuilder()
          .setColor("Blurple")
          .setTitle(`:${shownName}:`)
          .setImage(`attachment://emote.${state.extension}`)
          .setDescription(size);
        if (slots) embed.setFooter({ text: slots });
        return {
          embeds: [embed],
          components: [buttons(shownName, tooBig, wide, state.mode, revision)],
        };
      };

      let shown = await encode("fit");
      let revision = 0;
      const message = await interaction.editReply({
        ...view(shown, name, revision),
        files: [emojiFile(shown)],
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
            button.customId !== addId(name, revision))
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
          if (collector.ended) {
            busy = false;
            return;
          }
          const next = emojiName(submit.fields.getTextInputValue("name"));
          renaming = interaction
            .editReply(view(shown, next, revision + 1))
            .then(() => {
              name = next;
              revision += 1;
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

        if (["add7tv_crop", "add7tv_stretch"].includes(button.customId)) {
          busy = true;
          try {
            await button.deferUpdate();
          } catch (error) {
            logger.error("/add7tv: failed to defer:", error);
            busy = false;
            return;
          }
          const picked = button.customId.slice("add7tv_".length);
          let next;
          try {
            next = await encode(picked === shown.mode ? "fit" : picked);
          } catch (error) {
            logger.error("/add7tv: failed to resize:", error);
            busy = false;
            return;
          }
          if (collector.ended) {
            busy = false;
            return;
          }
          renaming = interaction
            .editReply({
              ...view(next, name, revision + 1),
              files: [emojiFile(next)],
            })
            .then(() => {
              shown = next;
              revision += 1;
            })
            .catch((error) =>
              logger.error("/add7tv: failed to resize:", error),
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
        const bytes = shown.bytes;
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
        if (bytes.length > MAX_EMOJI_BYTES) {
          await interaction
            .editReply({
              content: "That file is over the 256 KiB limit.",
              embeds: [],
              files: [],
              components: [],
            })
            .catch((error) =>
              logger.error("/add7tv: failed to show the error:", error),
            );
          return collector.stop("closed");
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
