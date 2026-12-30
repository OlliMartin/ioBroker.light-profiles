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
var profiles_exports = {};
__export(profiles_exports, {
  activeSlotIndex: () => activeSlotIndex,
  buildProfiles: () => buildProfiles,
  parseTime: () => parseTime
});
module.exports = __toCommonJS(profiles_exports);
function parseValue(value, min, max, label, errors) {
  if (value === void 0 || value === null || value === "") {
    return void 0;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    errors.push(`${label} must be between ${min} and ${max}, got "${JSON.stringify(value)}"`);
    return void 0;
  }
  return num;
}
function parseTime(time) {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(time).trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : void 0;
}
function buildProfiles(names, slots) {
  const profiles = /* @__PURE__ */ new Map();
  const errors = [];
  for (const { name } of names) {
    if (name) {
      profiles.set(name, []);
    }
  }
  for (const raw of slots) {
    const list = profiles.get(raw.profile);
    const label = `Slot "${raw.start}" of profile "${raw.profile}"`;
    const minutes = parseTime(raw.start);
    if (!list) {
      errors.push(`${label}: unknown profile`);
      continue;
    }
    if (minutes === void 0) {
      errors.push(`${label}: start time must be HH:MM`);
      continue;
    }
    if (list.some((slot) => slot.minutes === minutes)) {
      errors.push(`${label}: duplicate start time`);
      continue;
    }
    const temperature = parseValue(raw.temperature, 1e3, 2e4, `${label}: temperature`, errors);
    const color = temperature === void 0;
    list.push({
      start: raw.start,
      minutes,
      dimmer: parseValue(raw.dimmer, 1, 100, `${label}: dimmer`, errors),
      temperature,
      hue: color ? parseValue(raw.hue, 0, 360, `${label}: hue`, errors) : void 0,
      saturation: color ? parseValue(raw.saturation, 0, 100, `${label}: saturation`, errors) : void 0
    });
  }
  for (const list of profiles.values()) {
    list.sort((a, b) => a.minutes - b.minutes);
  }
  return { profiles, errors };
}
function activeSlotIndex(slots, date) {
  const now = date.getHours() * 60 + date.getMinutes();
  for (let i = slots.length - 1; i >= 0; i--) {
    if (slots[i].minutes <= now) {
      return i;
    }
  }
  return slots.length - 1;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  activeSlotIndex,
  buildProfiles,
  parseTime
});
//# sourceMappingURL=profiles.js.map
