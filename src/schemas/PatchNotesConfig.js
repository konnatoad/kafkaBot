const { Schema, model } = require("mongoose");

const patchNotesConfigSchema = new Schema({
  guildId: { type: String, required: true, unique: true },
  channelId: { type: String, required: true },
  lastVersion: { type: String, required: true },
});

module.exports = model("PatchNotesConfig", patchNotesConfigSchema);
