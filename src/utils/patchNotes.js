const { EmbedBuilder, Colors } = require("discord.js");
const { writtenDate } = require("./changelog");

const DESCRIPTION_MAX = 4096;
const CUT_NOTE = "Full list: /changelog";

function patchNotesEmbed(entry, client) {
  const blocks = entry.sections.map(
    (section) =>
      `## ${section.name}\n${section.items.map((item) => `- ${item}`).join("\n")}`,
  );
  const head = entry.date ? `Released ${writtenDate(entry.date)}` : "";

  let text = [head, ...blocks].filter(Boolean).join("\n\n");
  if (text.length > DESCRIPTION_MAX) {
    const kept = [];
    let length = head.length;
    for (const block of blocks) {
      const next = length + 2 + block.length;
      if (next + 2 + CUT_NOTE.length > DESCRIPTION_MAX) break;
      kept.push(block);
      length = next;
    }
    text = [head, ...kept, CUT_NOTE].filter(Boolean).join("\n\n");
  }

  const embed = new EmbedBuilder()
    .setColor(Colors.DarkPurple)
    .setTitle(`kafkaBot ${entry.version}`.slice(0, 256))
    .setThumbnail(client.user.displayAvatarURL())
    .setFooter({ text: "Older versions: /changelog" });
  if (text) embed.setDescription(text);
  return embed;
}

module.exports = { patchNotesEmbed };
