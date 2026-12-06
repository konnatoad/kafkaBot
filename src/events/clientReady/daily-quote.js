const cron = require("node-cron");
const logger = require("../../extra/logger");
const {
  sendDailyQuote,
} = require("../../commands/admin/configuration/misc/dailyQuote");

module.exports = (client) => {
  cron.schedule(
    "* * * * *",
    async () => {
      await sendDailyQuote(client);
    },
    { timezone: "UTC" },
  );
  logger.info("Daily quotes are checked every minute");
};
