const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// Watch all files within the monorepo (packages/domain, packages/supabase, packages/ui-tokens)
config.watchFolders = [monorepoRoot];

// Resolve packages from both apps/mobile/node_modules and root node_modules
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(monorepoRoot, 'node_modules'),
];

// Prevent Metro from walking up directories inconsistently with hoisted pnpm
config.resolver.disableHierarchicalLookup = true;

// Bundle pre-built SQLite food library asset
config.resolver.assetExts = [...(config.resolver.assetExts || []), 'db'];

module.exports = config;
