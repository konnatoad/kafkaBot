const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  SlashCommandBuilder,
  MessageFlags,
  EmbedBuilder,
} = require("discord.js");
const StoreItem = require("../../../schemas/Store");
const logger = require("../../../extra/logger");

const ROLES_PER_PAGE = 10;
const OPEN_FOR = 5 * 60 * 1000;

function pageButtons(page, totalPages) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`store_${page - 1}`)
      .setLabel("Previous")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(page === 1),
    new ButtonBuilder()
      .setCustomId(`store_${page + 1}`)
      .setLabel("Next")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(page === totalPages),
  );
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName("store")
    .setDescription("roles you can buy with rice grains"),
  run: async ({ interaction }) => {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const guildName = interaction.guild.name;
      const guildId = interaction.guild.id;

      const storeItems = await StoreItem.find({ guildId });

      const fields = [];
      for (const item of storeItems) {
        const role = interaction.guild.roles.cache.get(item.roleId);
        if (role) {
          fields.push({
            name: `• **${role.name}**`,
            value: `Cost: **${item.cost}** rice grains\nRole ID: **${item.roleId}**`,
            inline: false,
          });
        } else {
          logger.warn(
            `store: role ${item.roleId} is in the store but gone from guild ${guildId}`,
          );
        }
      }

      if (fields.length === 0) {
        return await interaction.editReply(
          "There are no roles available for purchase in the store.",
        );
      }

      const totalPages = Math.ceil(fields.length / ROLES_PER_PAGE);
      const view = (page) => ({
        embeds: [
          new EmbedBuilder()
            .setTitle(`**${guildName}'s Store**`)
            .setDescription("**Here are the roles available for purchase:**")
            .setColor("#FF0000")
            .setTimestamp()
            .setFooter({
              text: totalPages > 1 ? `Store · ${page}/${totalPages}` : "Store",
              iconURL: "https://vou.s-ul.eu/ts9RQjxl",
            })
            .addFields(
              fields.slice((page - 1) * ROLES_PER_PAGE, page * ROLES_PER_PAGE),
            ),
        ],
        components: totalPages > 1 ? [pageButtons(page, totalPages)] : [],
      });

      const message = await interaction.editReply(view(1));
      if (totalPages === 1) return;

      const collector = message.createMessageComponentCollector({
        filter: (i) => i.user.id === interaction.user.id,
        time: OPEN_FOR,
      });
      let updates = Promise.resolve();
      collector.on("collect", (button) => {
        const page = Number(button.customId.replace("store_", ""));
        const answered = button
          .deferUpdate()
          .catch((error) =>
            logger.error("/store: failed to answer a button:", error),
          );
        updates = Promise.all([updates, answered])
          .then(() => interaction.editReply(view(page)))
          .catch((error) =>
            logger.error("/store: failed to change page:", error),
          );
      });
      collector.on("end", async () => {
        await updates;
        interaction.editReply({ components: [] }).catch((error) => {
          if (![10008, 50027].includes(error.code)) {
            logger.error("/store: failed to remove the buttons:", error);
          }
        });
      });
    } catch (error) {
      logger.error("Error fetching store items:", error);
      return interaction.editReply(
        "An error occurred while fetching store items.",
      );
    }
  },
};
