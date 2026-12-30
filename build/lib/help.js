"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var help_exports = {};
__export(help_exports, {
  help: () => help
});
module.exports = __toCommonJS(help_exports);
const help = {
  help: `Applies time-of-day light profiles (brightness, color temperature or hue/saturation) when a lamp is turned on.

Commands (sendTo light-profiles.0):
- help {}: this text; answer {help, commands}
- cycleProfile {profile: string}: apply the next time slot to all lamps of the profile that are on;
  answer {result} or {error}
- discoverLamps, getProfileOptions, getStateUsages: for the settings and admin, not for agents

States (light-profiles.0.*):
- profiles.<profile>.next: button, write true to apply the next slot to all lamps of the profile that are on
- profiles.<profile>.lastSlot: start time of the slot last selected with the profile button
- lamps.<lamp>.next: button, write true to apply the next slot to one lamp that is on

How to talk to the user: ask which profile is meant before cycling; cycling changes real lamps.`,
  commands: [
    { command: "help", write: false },
    { command: "cycleProfile", write: true },
    { command: "discoverLamps", write: false },
    { command: "getProfileOptions", write: false },
    { command: "getStateUsages", write: false }
  ]
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  help
});
//# sourceMappingURL=help.js.map
