"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var utils = __toESM(require("@iobroker/adapter-core"));
var import_controller = require("./lib/controller");
var import_help = require("./lib/help");
var import_lamps = require("./lib/lamps");
var import_profiles = require("./lib/profiles");
class LightProfiles extends utils.Adapter {
  controller;
  /** Object ID of a button => action */
  buttons = /* @__PURE__ */ new Map();
  constructor(options = {}) {
    super({ ...options, name: "light-profiles" });
    this.on("ready", this.onReady.bind(this));
    this.on("stateChange", this.onStateChange.bind(this));
    this.on("message", this.onMessage.bind(this));
    this.on("unload", this.onUnload.bind(this));
  }
  async onReady() {
    const { profiles, errors } = (0, import_profiles.buildProfiles)(this.config.profiles || [], this.config.slots || []);
    errors.forEach((error) => this.log.warn(error));
    const assigned = (this.config.lamps || []).filter((row) => row.profile);
    const lamps = new Map((assigned.length ? await this.detectLamps() : []).map((lamp) => [lamp.id, lamp]));
    const assignments = [];
    for (const row of assigned) {
      const lamp = lamps.get(row.id);
      if (!lamp) {
        this.log.warn(`Lamp "${row.name}" (${row.id}) was not found`);
      } else if (!profiles.has(row.profile)) {
        this.log.warn(`Lamp "${row.name}": profile "${row.profile}" does not exist`);
      } else {
        assignments.push({ lamp, profile: row.profile, keepExplicit: !!row.keepExplicit });
      }
    }
    this.controller = new import_controller.Controller(
      {
        write: async (id, value) => {
          await this.setForeignStateAsync(id, value, false);
        },
        log: (level, message) => this.log[level](message),
        delay: (callback, ms) => this.setTimeout(callback, ms),
        cancel: (timer) => this.clearTimeout(timer),
        now: () => Date.now()
      },
      profiles,
      assignments,
      Math.min(1e4, Math.max(0, Number(this.config.settleMs) || 0))
    );
    await this.createObjects([...profiles.keys()], assignments);
    const values = /* @__PURE__ */ new Map();
    for (const id of this.controller.stateIds()) {
      const state = await this.getForeignStateAsync(id);
      if (state) {
        values.set(id, state.val);
      }
    }
    this.controller.initialize(values);
    for (const id of this.controller.stateIds()) {
      await this.subscribeForeignStatesAsync(id);
    }
    await this.subscribeStatesAsync("*.next");
    this.log.info(`Watching ${assignments.length} lamp(s) in ${profiles.size} profile(s)`);
  }
  async detectLamps() {
    const objects = {};
    for (const type of ["state", "channel", "device", "folder", "enum"]) {
      Object.assign(objects, await this.getForeignObjectsAsync("*", type));
    }
    return (0, import_lamps.findLamps)(objects, this.namespace);
  }
  safeId(value) {
    return value.replace(this.FORBIDDEN_CHARS, "_").replace(/[.\s]/g, "_");
  }
  async createObjects(profiles, assignments) {
    const wanted = /* @__PURE__ */ new Set();
    await this.setObjectNotExistsAsync("profiles", { type: "folder", common: { name: "Profiles" }, native: {} });
    await this.setObjectNotExistsAsync("lamps", { type: "folder", common: { name: "Lamps" }, native: {} });
    const addChannel = async (id, name, action) => {
      if (wanted.has(id)) {
        this.log.warn(`"${name}" results in the same object ID as another entry: ${id}. Please rename it.`);
        return;
      }
      wanted.add(id);
      await this.extendObjectAsync(id, { type: "channel", common: { name }, native: {} });
      await this.setObjectNotExistsAsync(`${id}.next`, {
        type: "state",
        common: { name: "Next slot", type: "boolean", role: "button", read: false, write: true },
        native: {}
      });
      this.buttons.set(`${this.namespace}.${id}.next`, action);
    };
    for (const profile of profiles) {
      const id = `profiles.${this.safeId(profile)}`;
      await addChannel(id, profile, () => this.cycleProfile(profile));
      await this.setObjectNotExistsAsync(`${id}.lastSlot`, {
        type: "state",
        common: { name: "Last selected slot", type: "string", role: "text", read: true, write: false },
        native: {}
      });
    }
    for (const { lamp } of assignments) {
      await addChannel(
        `lamps.${this.safeId(lamp.id)}`,
        lamp.name,
        async () => this.controller?.cycleLamp(lamp.id)
      );
    }
    const channels = await this.getForeignObjectsAsync(`${this.namespace}.*`, "channel");
    for (const fullId of Object.keys(channels)) {
      const id = fullId.substring(this.namespace.length + 1);
      if (/^(profiles|lamps)\./.test(id) && !wanted.has(id)) {
        await this.delObjectAsync(id, { recursive: true });
      }
    }
  }
  async cycleProfile(profile) {
    const slot = await this.controller?.cycleProfile(profile);
    if (slot) {
      await this.setStateAsync(`profiles.${this.safeId(profile)}.lastSlot`, slot.start, true);
    }
    return !!slot;
  }
  async onStateChange(id, state) {
    if (!state) {
      return;
    }
    try {
      const action = this.buttons.get(id);
      if (action) {
        if (!state.ack) {
          await action();
          await this.setStateAsync(id, state.val, true);
        }
        return;
      }
      this.controller?.onState(id, state, state.from === `system.adapter.${this.namespace}`);
    } catch (error) {
      this.log.warn(`Cannot handle change of ${id}: ${error.message}`);
    }
  }
  async onMessage(obj) {
    const data = typeof obj.message === "object" && obj.message ? obj.message : {};
    let answer;
    try {
      switch (obj.command) {
        case "help":
          answer = import_help.help;
          break;
        case "discoverLamps": {
          const rows = Array.isArray(data.lamps) ? data.lamps : this.config.lamps || [];
          answer = { native: { lamps: (0, import_lamps.mergeLampConfig)(await this.detectLamps(), rows) } };
          break;
        }
        case "getProfileOptions": {
          const names = Array.isArray(data.names) ? data.names.filter((name) => !!name) : [];
          answer = [{ value: "", label: "-" }, ...names.map((name) => ({ value: name, label: name }))];
          break;
        }
        case "cycleProfile":
          answer = await this.cycleProfile(String(data.profile)) ? { result: "Next slot applied" } : { error: "Nothing applied: save the settings and switch on a lamp of this profile" };
          break;
        case "getStateUsages":
          answer = this.getStateUsages(data.ids);
          break;
        default:
          answer = { error: `Unknown command: ${obj.command}` };
      }
    } catch (error) {
      this.log.warn(`Command ${obj.command} failed: ${error.message}`);
      answer = { error: error.message };
    }
    if (obj.callback) {
      this.sendTo(obj.from, obj.command, answer, obj.callback);
    }
  }
  getStateUsages(ids) {
    const usages = (this.controller?.stateIds() || []).filter((id) => !ids?.length || ids.includes(id)).map((id) => ({ id, access: ["read", "write", "trigger"], where: ["Light profiles"] }));
    return { version: 1, usages };
  }
  onUnload(callback) {
    try {
      this.controller?.stop();
    } finally {
      callback();
    }
  }
}
if (require.main !== module) {
  module.exports = (options) => new LightProfiles(options);
} else {
  (() => new LightProfiles())();
}
//# sourceMappingURL=main.js.map
