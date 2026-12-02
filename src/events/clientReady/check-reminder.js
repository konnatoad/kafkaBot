const cron = require("node-cron");
const UserProfile = require("../../schemas/UserProfile");
const logger = require("../../extra/logger");
const { clockTime, calendarDate } = require("../../utils/timezones");

const sentOn = new Map();

const sentKey = ({ userId, Guild, reminderTime, reminderTimezone }) =>
  `${userId}:${Guild}:${reminderTime}:${reminderTimezone}`;

function isDue(profile, now) {
  try {
    const { reminderTime, reminderTimezone } = profile;
    return (
      reminderTime.padStart(5, "0") === clockTime(reminderTimezone, now) &&
      sentOn.get(sentKey(profile)) !== calendarDate(reminderTimezone, now)
    );
  } catch (error) {
    logger.warn(
      `reminder: bad reminder for ${profile.userId}, skipped:`,
      error,
    );
    return false;
  }
}

async function remind(client, { userId, Guild }) {
  const guild =
    client.guilds.cache.get(Guild) ||
    (await client.guilds.fetch(Guild).catch(() => null));
  if (!guild) {
    logger.warn(
      `reminder: bot is no longer in guild ${Guild}, skipped ${userId}`,
    );
    return;
  }
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) {
    logger.warn(`reminder: ${userId} has left guild ${Guild}, skipped`);
    return;
  }
  try {
    await member.send(
      `Hey <@${userId}>, it's time for your daily reminder to collect your dailies!`,
    );
    logger.info(`Reminder sent to ${member.user.tag} in ${guild.name}`);
  } catch (err) {
    // 50007: their DMs are closed, nothing to fix on our side
    if (err.code !== 50007)
      logger.error(`reminder: failed to DM ${userId}:`, err);
  }
}

module.exports = (client) => {
  // cron fires at second 0 of each minute; a 60s setInterval slowly drifts and
  // could step over a minute entirely, skipping everyone set for it
  cron.schedule(
    "* * * * *",
    async () => {
      const now = new Date();
      let due;
      try {
        const reminders = await UserProfile.find({
          reminderTime: { $ne: null },
        });
        due = reminders.filter((profile) => isDue(profile, now));
      } catch (error) {
        logger.error("reminder: failed to load reminders:", error);
        return;
      }
      for (const profile of due) {
        if (!isDue(profile, now)) continue;
        sentOn.set(
          sentKey(profile),
          calendarDate(profile.reminderTimezone, now),
        );
        await remind(client, profile).catch((error) =>
          logger.error(`reminder: failed for ${profile.userId}:`, error),
        );
      }
    },
    { timezone: "UTC" },
  );
};
