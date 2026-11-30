const logger = require("../../extra/logger");
const {
  oneAtATime,
  reactionRole,
  reactsWithAnother,
} = require("../../utils/reactionRoles");

module.exports = (reaction, user) =>
  oneAtATime(`${reaction.message.guildId}:${user.id}`, async () => {
    try {
      const found = await reactionRole(reaction, user);
      if (!found) return;
      if (await reactsWithAnother(reaction, user, found.roleId)) return;
      await found.member.roles.remove(found.roleId);
    } catch (error) {
      logger.error(
        `reaction roles: failed to remove a role in guild ${reaction.message.guildId}:`,
        error,
      );
    }
  });
