const { EmbedBuilder, RESTJSONErrorCodes } = require("discord.js");
const levelSchema = require("../../schemas/level");
const UserProfile = require("../../schemas/UserProfile");
const LevelUpConfig = require("../../schemas/LevelUpConfig");
const logger = require("../../extra/logger");
const { xpIgnoredChannels } = require("../../../config.json");
const { xpForNextLevel } = require("../../utils/levels");
const { alertMissingPermissions } = require("../../utils/permissionAlert");

const XP_PER_MESSAGE = 1;
const LEVEL_UP_REWARD = 50;
/** Balance someone starts with the first time they talk. */
const STARTING_BALANCE = 25;

module.exports = async (message) => {
  const { guild, author, channel } = message;

  if (!guild || author.bot || xpIgnoredChannels.includes(message.channelId))
    return;

  try {
    // creates the profile on someone's first message, leaves it alone after
    await UserProfile.updateOne(
      { userId: author.id, Guild: guild.id },
      { $setOnInsert: { balance: STARTING_BALANCE } },
      { upsert: true },
    ).catch((err) => {
      // two first messages at once: the other one created it
      if (err.code !== 11000) throw err;
    });

    const data = await levelSchema.findOneAndUpdate(
      { Guild: guild.id, User: author.id },
      { $inc: { XP: XP_PER_MESSAGE }, $setOnInsert: { Level: 0 } },
      { upsert: true, returnDocument: "after" },
    );
    if (data.XP < xpForNextLevel(data.Level)) return;

    // only one of two racing messages gets to move Level on
    const levelled = await levelSchema.findOneAndUpdate(
      { _id: data._id, Level: data.Level },
      { $inc: { Level: 1 } },
      { returnDocument: "after" },
    );
    if (!levelled) return;
    await UserProfile.updateOne(
      { userId: author.id, Guild: guild.id },
      { $inc: { balance: LEVEL_UP_REWARD } },
    );

    const config = await LevelUpConfig.findOne({ guildId: guild.id });
    const target = config
      ? guild.channels.cache.get(config.channelId)
      : channel;
    const warnGone = () =>
      logger.warn(
        `level: level-up channel ${config.channelId} is gone in guild "${guild.name}" (${guild.id})`,
      );
    if (!target) {
      warnGone();
      return;
    }

    const needed = target.isThread()
      ? ["ViewChannel", "SendMessagesInThreads", "EmbedLinks"]
      : ["ViewChannel", "SendMessages", "EmbedLinks"];
    const missing =
      target.permissionsFor(guild.members.me)?.missing(needed) ?? needed;
    if (missing.length) {
      if (config) {
        await alertMissingPermissions(guild, target, missing, "level-up");
      }
      return;
    }

    const embed = new EmbedBuilder()
      .setColor("Blurple")
      .setDescription(
        `**${author}, you have reached level ${levelled.Level}!**`,
      );
    await target.send({ embeds: [embed] }).catch(async (err) => {
      if (!config) throw err;
      switch (err.code) {
        case RESTJSONErrorCodes.UnknownChannel:
          warnGone();
          break;
        case RESTJSONErrorCodes.MissingAccess:
        case RESTJSONErrorCodes.MissingPermissions:
          await alertMissingPermissions(guild, target, needed, "level-up");
          break;
        default:
          throw err;
      }
    });
  } catch (error) {
    logger.error(
      `level: failed in guild "${guild.name}" (${guild.id}), channel ${message.channelId}: ${error}`,
    );
  }
};
