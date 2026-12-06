const logger = require("../../extra/logger");
const PatchNotesConfig = require("../../schemas/PatchNotesConfig");
const { getChangelog } = require("../../utils/changelog");
const { patchNotesEmbed } = require("../../utils/patchNotes");

const MAX_POSTS = 3;

const postPatchNotes = async (client, config, versions) => {
  const index = versions.findIndex((v) => v.version === config.lastVersion);
  let fresh;
  if (index === -1) {
    logger.warn(
      `patch notes: version ${config.lastVersion} not in the changelog, guild ${config.guildId}`,
    );
    fresh = [versions[0]];
  } else {
    fresh = versions.slice(0, index).slice(0, MAX_POSTS);
  }
  if (fresh.length === 0) return;

  const claimed = await PatchNotesConfig.findOneAndUpdate(
    { guildId: config.guildId, lastVersion: config.lastVersion },
    { lastVersion: versions[0].version },
  );
  if (!claimed) return;

  const channel = await client.channels.fetch(config.channelId);
  for (const entry of fresh.reverse()) {
    await channel.send({ embeds: [patchNotesEmbed(entry, client)] });
  }
};

module.exports = async (client) => {
  let versions;
  try {
    versions = await getChangelog();
  } catch (err) {
    logger.warn("patch notes: couldn't load the changelog:", err);
    return;
  }
  if (!versions.length) return;

  const configs = await PatchNotesConfig.find();
  for (const config of configs) {
    try {
      await postPatchNotes(client, config, versions);
    } catch (err) {
      logger.warn(`patch notes: failed for guild ${config.guildId}:`, err);
    }
  }
};
