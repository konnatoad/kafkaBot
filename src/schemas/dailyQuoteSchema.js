const mongoose = require("mongoose");

const dailyQuoteSchema = new mongoose.Schema({
  guildId: { type: String, required: true, unique: true },
  channelId: { type: String, required: true },
  quoteCount: { type: Number, default: 0 },
  recentQuotes: { type: [String], default: [] },
  emptyNotified: { type: Boolean, default: false },
  time: { type: String, default: "09:00" },
  timezone: { type: String, default: "Europe/Helsinki" },
  lastSentDate: { type: String, default: null },
});

module.exports = mongoose.model("DailyQuote", dailyQuoteSchema);
