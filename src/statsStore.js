// Persists a lifetime read/written total across relay restarts. Tor's own
// traffic/read+written counters reset to 0 every time the process starts, so
// we track deltas ourselves and accumulate them into a file that survives
// restarts (and app restarts).
const fs = require('fs');

function load(statsPath) {
  try {
    const raw = JSON.parse(fs.readFileSync(statsPath, 'utf8'));
    return {
      lifetimeRead: raw.lifetimeRead || 0,
      lifetimeWritten: raw.lifetimeWritten || 0,
      lastRawRead: raw.lastRawRead || 0,
      lastRawWritten: raw.lastRawWritten || 0,
    };
  } catch {
    return { lifetimeRead: 0, lifetimeWritten: 0, lastRawRead: 0, lastRawWritten: 0 };
  }
}

function save(statsPath, stats) {
  fs.writeFileSync(statsPath, JSON.stringify(stats), 'utf8');
}

// Feeds a fresh (read, written) sample from Tor's control port into the
// persisted totals, handling the counter reset that happens on every Tor
// process restart (a raw value lower than what we last saw means it restarted,
// so the whole new raw value is itself the delta).
function accumulate(statsPath, rawRead, rawWritten) {
  const stats = load(statsPath);

  const deltaRead = rawRead >= stats.lastRawRead ? rawRead - stats.lastRawRead : rawRead;
  const deltaWritten = rawWritten >= stats.lastRawWritten ? rawWritten - stats.lastRawWritten : rawWritten;

  stats.lifetimeRead += deltaRead;
  stats.lifetimeWritten += deltaWritten;
  stats.lastRawRead = rawRead;
  stats.lastRawWritten = rawWritten;

  save(statsPath, stats);
  return stats;
}

module.exports = { load, accumulate };
