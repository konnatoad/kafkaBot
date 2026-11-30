const { ReactionType, Routes } = require("discord.js");
const reactions = require("../schemas/reactions");

const queues = new Map();

function oneAtATime(key, task) {
  const previous = queues.get(key) ?? Promise.resolve();
  const next = previous.then(task, task).finally(() => {
    if (queues.get(key) === next) queues.delete(key);
  });
  queues.set(key, next);
  return next;
}

/**
 * The member and the role a reaction role gives, or null when the reaction
 * isn't one. Emoji are stored the way they're typed into /reaction-roles:
 * "<:name:id>", "<a:name:id>" or the character itself, which is what
 * emoji.toString() gives.
 */
async function reactionRole(reaction, user) {
  const { guildId, id: messageId } = reaction.message;
  if (!guildId || user.bot) return null;

  const setup = await reactions.findOne({
    Guild: guildId,
    Message: messageId,
    Emoji: reaction.emoji.toString(),
  });
  if (!setup?.Role) return null;

  const guild =
    reaction.message.guild ?? (await reaction.client.guilds.fetch(guildId));
  const member = await guild.members.fetch(user.id);
  return { member, roleId: setup.Role };
}

async function reactsWithAnother(reaction, user, roleId) {
  const { guildId, id: messageId } = reaction.message;
  const others = await reactions.find({
    Guild: guildId,
    Message: messageId,
    Role: roleId,
    Emoji: { $ne: reaction.emoji.toString() },
  });
  if (!others.length) return false;

  const emojis = new Set(others.map((setup) => setup.Emoji));
  const message = await reaction.message.fetch();
  const after = String(BigInt(user.id) - 1n);

  for (const other of message.reactions.cache.values()) {
    if (!emojis.has(other.emoji.toString())) continue;
    for (const type of [ReactionType.Normal, ReactionType.Super]) {
      const reacted = await reaction.client.rest.get(
        Routes.channelMessageReaction(
          message.channelId,
          message.id,
          other.emoji.identifier.replace(/^a:/, ""),
        ),
        { query: new URLSearchParams({ type, limit: 1, after }) },
      );
      if (reacted.some(({ id }) => id === user.id)) return true;
    }
  }
  return false;
}

module.exports = { oneAtATime, reactionRole, reactsWithAnother };
