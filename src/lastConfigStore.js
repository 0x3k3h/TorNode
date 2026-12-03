// Persists the last relay configuration that successfully started.
const fs = require('fs');
const path = require('path');

const FILE_NAME = 'last-config.json';

function filePath(dataDir) {
  return path.join(dataDir, FILE_NAME);
}

function load(dataDir) {
  try {
    return JSON.parse(fs.readFileSync(filePath(dataDir), 'utf8'));
  } catch {
    return null;
  }
}

function save(dataDir, config) {
  fs.writeFileSync(filePath(dataDir), JSON.stringify(config, null, 2) + '\n', 'utf8');
}

module.exports = { load, save };
