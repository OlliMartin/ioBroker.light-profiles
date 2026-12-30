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
var lamps_exports = {};
__export(lamps_exports, {
  findLamps: () => findLamps,
  mergeLampConfig: () => mergeLampConfig
});
module.exports = __toCommonJS(lamps_exports);
var import_type_detector = require("@iobroker/type-detector");
const LAMP_TYPES = [
  import_type_detector.Types.light,
  import_type_detector.Types.dimmer,
  import_type_detector.Types.ct,
  import_type_detector.Types.hue,
  import_type_detector.Types.rgb,
  import_type_detector.Types.rgbSingle,
  import_type_detector.Types.rgbwSingle,
  import_type_detector.Types.cie
];
function findLamps(objects, ownNamespace) {
  const catalog = (0, import_type_detector.detectDevices)(objects, { candidates: "all", allowedTypes: LAMP_TYPES });
  return catalog.devices.filter((device) => !device.id.startsWith(`${ownNamespace}.`)).map((device) => {
    const states = device.states;
    const isSwitch = device.type === import_type_detector.Types.light;
    const target = (stateId) => {
      if (!stateId) {
        return void 0;
      }
      const common = objects[stateId]?.common;
      return { id: stateId, min: common?.min, max: common?.max, unit: common?.unit };
    };
    const onIds = isSwitch ? [states.ON_ACTUAL, states.SET] : [states.ON_ACTUAL, states.ON, states.ON_SET];
    const all = {
      dimmer: target(
        states.DIMMER || states.BRIGHTNESS || (device.type === import_type_detector.Types.dimmer ? states.SET : void 0)
      ),
      temperature: target(states.TEMPERATURE),
      hue: target(states.HUE),
      saturation: target(states.SATURATION)
    };
    return {
      id: device.id,
      name: device.name || device.id,
      type: device.type,
      onIds: onIds.filter((id) => !!id),
      targets: Object.fromEntries(Object.entries(all).filter(([, value]) => value))
    };
  }).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
function mergeLampConfig(lamps, existing) {
  const old = new Map(existing.map((row) => [row.id, row]));
  const rows = lamps.map((lamp) => ({
    id: lamp.id,
    name: lamp.name,
    type: lamp.type,
    capabilities: Object.keys(lamp.targets).join(", ") || "on/off",
    profile: old.get(lamp.id)?.profile ?? "",
    keepExplicit: old.get(lamp.id)?.keepExplicit ?? false
  }));
  const found = new Set(lamps.map((lamp) => lamp.id));
  return rows.concat(existing.filter((row) => row.profile && !found.has(row.id)));
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  findLamps,
  mergeLampConfig
});
//# sourceMappingURL=lamps.js.map
