const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push("html"); // assets/app.html, made by web/build.mjs
module.exports = config;
